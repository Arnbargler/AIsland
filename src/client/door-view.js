import * as THREE from 'three';
import {DOOR_REACH,crossesDoor,DOOR_SWING_SECONDS,DOOR_HALF_DEPTH,doorLeafWidth,doorSwingSign,doorPivotZ,doorExtent} from '../shared/doors.js';
import {WALK_RADIUS} from './walk-camera.js';
import {makeDoorMesh} from './door-mesh.js';

// The inspection camera has no simulation body. Shop approach and
// clearance for the observer are local. Explicit clicks are shared.
const CELL=8;
const key=(x,z)=>Math.floor(x/CELL)+65536*Math.floor(z/CELL);
const ease=t=>t*t*(3-2*t);

// Wait for the observer to leave the remaining travel of the leaf. They
// can still move through the opening while the panel is paused locally.
function obstructsMotion(b,from,next,to,{x,z}){
  const {front,right,door}=b;
  if(door.sliding){
    // Sweep the observer oppositely along the track against a fixed leaf.
    const travel=(to-from)*door.slide;
    return crossesDoor(b,from,x,z,x-travel*right.x,z-travel*right.z,WALK_RADIUS);
  }
  const dx=x-door.center.x,dz=z-door.center.z;
  const d=(dx*front.x+dz*front.z-doorPivotZ(b))*doorSwingSign(b);
  const margin=(WALK_RADIUS+DOOR_HALF_DEPTH)*Math.SQRT2;
  if(d< -margin||d>doorLeafWidth(door)+margin||Math.abs(dx*right.x+dz*right.z)>door.width/2+margin)return false;
  if(crossesDoor(b,next,x,z,x,z,WALK_RADIUS))return true;
  const steps=Math.ceil(Math.abs(to-from)*24);
  for(let i=1;i<=steps;i++)if(crossesDoor(b,from+(to-from)*i/steps,x,z,x,z,WALK_RADIUS))return true;
  return false;
}

// From inside, an open slider can sit behind the fixed pane beside it.
// The visible leaf gets the click there. A closed blind is still picked
// first, as are any intervening walls, frames or unrelated windows.
function behindClearPane({door,right},pane){
  if(!pane||pane.closed)return false;
  const w=pane.descriptor;
  if(w.unit!==door.unit||w.axis!=='z'||w.outward!==1)return false;
  const offset=(w.center.x-door.center.x)*right.x+(w.center.z-door.center.z)*right.z;
  return offset*door.slide>0;
}

export function makeDoorView(buildings,lighting,windows){
  const batch=makeDoorMesh(buildings,lighting),{entries,meshes}=batch,group=new THREE.Group();
  group.name='doors';
  // Exclude moving leaves from the permanent static depth tiles.
  for(const m of meshes)group.add(m);
  const byId=new Map(),cells=new Map(),active=new Set(),raycaster=new THREE.Raycaster();
  let sequence=0,obstructed=false;
  const states=entries.map((b,i)=>{
    const {id,center}=b.door;
    const reach=doorExtent(b);
    const state={id,b,i,reach,automatic:b.kind==='shop',open:false,held:false,t:0,assist:0};
    byId.set(id,state);
    // At most a handful of candidates per camera step. Include neighbouring
    // cells so the entire approach and travel fit even on a rotated parcel.
    for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++){
      const cell=key(center.x,center.z)+x+65536*z;
      if(!cells.has(cell))cells.set(cell,[]);
      cells.get(cell).push(state);
    }
    return state;
  });
  function snapshot(data){
    sequence=data.sequence;
    const open=new Set(data.open),held=new Set(data.held);
    active.clear();
    for(const s of states){
      s.open=open.has(s.id);s.held=held.has(s.id);s.assist=0;
      const t=Number(s.open);
      if(s.t!==t)batch.setOpen(s.i,t);
      s.t=t;
    }
    batch.flush();
  }
  function apply(data){
    if(data.sequence<=sequence)return;
    sequence=data.sequence;
    for(const change of data.changes){
      const s=byId.get(change.id);if(!s)continue;
      s.open=change.open;s.held=change.held;
      active.add(s);
    }
  }
  function blocked(x,z,nx,nz,radius,level=0){
    const near=cells.get(key(x,z));if(!near)return false;
    for(const {b,t,reach,automatic,assist,open} of near){
      if((b.door.level??0)!==level)continue;
      const p=b.door.center,margin=Math.SQRT2*(radius+DOOR_HALF_DEPTH),limit=reach+margin;
      if(Math.abs(p.x-x)>limit+Math.abs(nx-x)||Math.abs(p.z-z)>limit+Math.abs(nz-z))continue;
      // At sprint speed one long frame can carry the camera into the
      // remaining sweep of an opening shop door. Hold at the outer edge
      // until clear. Anyone already in the swing can still back away.
      if(automatic&&t<1&&(assist||open)){
        const {front,right}=b,edge=doorPivotZ(b)+doorLeafWidth(b.door)+margin;
        if((x-p.x)*front.x+(z-p.z)*front.z>=edge&&(nx-p.x)*front.x+(nz-p.z)*front.z<edge&&
          Math.abs((nx-p.x)*right.x+(nz-p.z)*right.z)<b.door.width/2+margin)return true;
      }
      if(crossesDoor(b,ease(t),x,z,nx,nz,radius))return true;
    }
    return false;
  }
  // Only automatic entrances respond to the observer's movement.
  function approach(x,z,vx,vz){
    const near=cells.get(key(x,z));if(!near)return;
    for(const s of near){
      if(!s.automatic)continue;
      const {front,right,door}=s.b,dx=x-door.center.x,dz=z-door.center.z;
      const d=dx*front.x+dz*front.z,velocity=vx*front.x+vz*front.z;
      if(d*velocity>=0||Math.abs(velocity)<.05)continue;
      const side=dx*right.x+dz*right.z;
      if(Math.abs(side)>door.width/2+.12)continue;
      const lead=.3+Math.abs(velocity)*(DOOR_SWING_SECONDS+.08);
      if(Math.abs(d)>lead+(d>0?doorLeafWidth(door):0))continue;
      s.assist=.85;active.add(s);
    }
  }
  function update(seconds,observer,level=0){
    let changed=false;obstructed=false;
    for(const s of active){
      s.assist=observer?Math.max(0,s.assist-seconds):0;
      const opening=s.open||s.assist>0;
      const t=THREE.MathUtils.clamp(s.t+(opening?1:-1)*seconds/DOOR_SWING_SECONDS,0,1);
      if(observer&&t!==s.t&&(s.b.door.level??0)===level&&obstructsMotion(s.b,ease(s.t),ease(t),Number(opening),observer)){
        obstructed=true;continue;
      }
      if(t!==s.t){
        s.t=t;batch.setOpen(s.i,ease(t));changed=true;
      }
      if(!s.assist&&s.t===Number(s.open))active.delete(s);
    }
    if(changed)batch.flush();
    return changed;
  }
  function pick(ray,blockers,walking=false,level=0){
    raycaster.ray.copy(ray);raycaster.far=Infinity;
    const hit=raycaster.intersectObjects(meshes,false)[0];
    if(!hit)return null;
    const s=states[batch.entranceIndex(hit.object,hit.instanceId)];
    if(walking&&(s.b.door.level??0)!==level)return null;
    raycaster.far=Math.max(0,hit.distance-.002);
    const intervening=raycaster.intersectObjects(blockers.filter(m=>m.visible),false);
    if(intervening.some(block=>!s.b.door.sliding||!s.t||!behindClearPane(s.b,windows?.windowAt(block))))return null;
    // Measure to the visible panel rather than the centre of the doorway.
    // A click on the top or bottom of a panel has the same horizontal reach.
    const tooFar=walking&&!s.automatic&&Math.hypot(hit.point.x-ray.origin.x,hit.point.z-ray.origin.z)>DOOR_REACH;
    return {id:s.id,held:s.held,open:s.open,requested:s.automatic?!s.held:!s.open,tooFar};
  }
  function shadows(enabled){
    for(const m of meshes){
      m.castShadow=m.receiveShadow=enabled;
      m.material.shadowSide=THREE.DoubleSide;
    }
  }
  // Shadows are culled from the moving leaf origin, including the full
  // reach of a single panel or either half of a paired door.
  const radius=entries.reduce((r,b)=>Math.max(r,doorLeafWidth(b.door)+DOOR_HALF_DEPTH),0);
  return {group,meshes,shadowBatches:batch.shadowParts.map(parts=>({root:parts[0],parts,radius,trackVersion:true})),
    snapshot,apply,pick,blocked,approach,update,shadows,showStoreysThrough:batch.showStoreysThrough,state:id=>byId.get(id),
    get obstructed(){return obstructed;},
    dispose(){batch.dispose();group.removeFromParent();}};
}
