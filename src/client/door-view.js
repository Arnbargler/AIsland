import * as THREE from 'three';
import {crossesDoor,DOOR_SWING_SECONDS,DOOR_HALF_DEPTH,doorLeafWidth} from '../shared/doors.js';
import {WALK_RADIUS} from './walk-camera.js';
import {makeDoorMesh} from './door-mesh.js';

// A server opening and a local walk-through share a single animation.
// The inspection camera has no simulation body. Its temporary clearance
// only affects this viewer, while explicit holds are shared by everyone.
const CELL=8;
const key=(x,z)=>Math.floor(x/CELL)+65536*Math.floor(z/CELL);
const ease=t=>t*t*(3-2*t);
export function makeDoorView(buildings,lighting){
  const entries=buildings.filter(b=>b.door);
  const batch=makeDoorMesh(entries,lighting),{meshes}=batch,group=new THREE.Group();
  group.name='exterior-doors';
  // Exclude moving leaves from the permanent static depth tiles.
  for(const m of meshes)group.add(m);
  const byId=new Map(),cells=new Map(),active=new Set(),raycaster=new THREE.Raycaster();
  let sequence=0,obstructed=false;
  const states=entries.map((b,i)=>{
    const {id,center}=b.door;
    const state={id,b,i,open:false,held:false,t:0,assist:0};
    byId.set(id,state);
    // At most a handful of candidates per camera step. Include neighbouring
    // cells so the entire approach and swing fit even on a rotated parcel.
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
  function blocked(x,z,nx,nz,radius){
    const near=cells.get(key(x,z));if(!near)return false;
    for(const {b,t} of near){
      const p=b.door.center;
      if(Math.abs(p.x-x)>2+Math.abs(nx-x)||Math.abs(p.z-z)>2+Math.abs(nz-z))continue;
      if(crossesDoor(b,ease(t),x,z,nx,nz,radius))return true;
    }
    return false;
  }
  // Moving toward an entrance opens it. Standing next to a porch switch,
  // walking past a house and flying the orbit camera don't trigger it.
  function approach(x,z,vx,vz){
    const near=cells.get(key(x,z));if(!near)return;
    for(const s of near){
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
  function update(seconds,observer){
    let changed=false;obstructed=false;
    for(const s of active){
      s.assist=observer?Math.max(0,s.assist-seconds):0;
      const opening=s.open||s.assist>0;
      const t=THREE.MathUtils.clamp(s.t+(opening?1:-1)*seconds/DOOR_SWING_SECONDS,0,1);
      if(observer&&t!==s.t){
        const {front,right,door}=s.b,dx=observer.x-door.center.x,dz=observer.z-door.center.z;
        const d=dx*front.x+dz*front.z;
        if(d>=-.32&&d<=doorLeafWidth(door)+.32&&Math.abs(dx*right.x+dz*right.z)<=door.width/2+.32){
          // A stationary observer must never be trapped in a moving leaf.
          // Keep the whole aperture clear on closing. When opening, probe
          // the short arc between frames too (a dropped frame can span it).
          if(!opening)continue;
          const from=ease(s.t),to=ease(t),steps=Math.ceil((to-from)*24);
          let blocked=false;
          for(let i=1;i<=steps;i++){
            const {x,z}=observer;
            if(crossesDoor(s.b,from+(to-from)*i/steps,x,z,x,z,WALK_RADIUS)){blocked=true;break;}
          }
          if(blocked){obstructed=true;continue;}
        }
      }
      if(t!==s.t){
        s.t=t;batch.setOpen(s.i,ease(t));changed=true;
      }
      if(!s.assist&&s.t===Number(s.open))active.delete(s);
    }
    if(changed)batch.flush();
    return changed;
  }
  function pick(ray,blockers){
    raycaster.ray.copy(ray);raycaster.far=Infinity;
    const hit=raycaster.intersectObjects(meshes,false)[0];
    if(!hit)return null;
    raycaster.far=Math.max(0,hit.distance-.002);
    if(raycaster.intersectObjects(blockers.filter(m=>m.visible),false).length)return null;
    const s=states[batch.buildingIndex(hit.instanceId)];
    return {id:s.id,held:s.held};
  }
  function shadows(enabled){
    for(const m of meshes){
      m.castShadow=m.receiveShadow=enabled;
      m.material.shadowSide=THREE.DoubleSide;
    }
  }
  // Shadows are culled from the hinge position. A single panel reaches
  // farther from that pivot than either half of a paired door.
  const radius=entries.reduce((r,b)=>Math.max(r,doorLeafWidth(b.door)+DOOR_HALF_DEPTH),0);
  return {group,meshes,shadowBatches:meshes.map(m=>({root:m,parts:[m],radius,trackVersion:true})),
    snapshot,apply,pick,blocked,approach,update,shadows,state:id=>byId.get(id),
    get obstructed(){return obstructed;},
    dispose(){batch.dispose();group.removeFromParent();}};
}
