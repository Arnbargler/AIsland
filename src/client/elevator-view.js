import {STOREY_HEIGHT as H} from '../shared/storeys.js';
import {SURFACE_HEIGHT} from '../shared/surface-relief.js';
import {span} from '../shared/planar.js';
import {WALK_RADIUS} from './walk-camera.js';
import {makeElevatorMesh,controls} from './elevator-mesh.js';

const cell=(x,z)=>Math.floor(x/8)+65536*Math.floor(z/8);
const leafRadius=.01;
const along=(e,x,z)=>(x-e.center.x)*e.right.x+(z-e.center.z)*e.right.z;
const depth=(e,x,z)=>(x-e.center.x)*e.front.x+(z-e.center.z)*e.front.z;
const inCar=(e,x,z)=>{
  const d=depth(e,x,z);
  return d< -e.wall/2-WALK_RADIUS-leafRadius&&d> -e.wall-e.depth&&Math.abs(along(e,x,z))<e.carWidth/2;
};
const opening=(s,t)=>s.phase==='open'?1:s.phase==='opening'?t:s.phase==='closing'?1-t:0;

// The server decides every stop. Only moving indicators, door panels
// and the local walk camera need work between state changes.
export function makeElevatorView(buildings,send,notify=()=>{}){
  const cars=new Map(),near=new Map(),active=new Set();
  for(const b of buildings)if(b.elevator){
    const e=b.elevator,car={e,panel:controls(e),level:0,indicator:0,open:0,stops:[],walls:b.walls};
    cars.set(e.building,car);
    for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++){
      const key=cell(e.center.x,e.center.z)+x+65536*z;
      if(!near.has(key))near.set(key,[]);
      near.get(key).push(car);
    }
  }
  const mesh=makeElevatorMesh([...cars.values()]);
  let aboard=null,visible=Infinity;
  function change(car,open){
    if(open===car.open)return;
    mesh.slide(car,car.level,open);car.open=open;
  }
  function animate(car,seconds,walk,observer){
    const {e,state:s}=car;
    car.remaining=Math.max(0,car.remaining-seconds);
    const t=s.duration>0?1-Math.min(1,car.remaining/s.duration):1;
    const indicator=s.phase==='moving'?Math.round(s.level+(s.target-s.level)*t):s.level;
    if(car.indicator!==indicator){
      mesh.display(car,indicator);car.indicator=indicator;
    }
    const open=opening(s,t);
    // As with residential doors, the observer does not occupy a Sim
    // slot. Pause the local panels if a crossing straddles a door seam.
    // Never transfer a camera which has not fully entered the car.
    if(walk&&car.open>0&&(car.open>open||car.level!==s.level)&&car.level===walk.level&&
        Math.abs(depth(e,observer.x,observer.z)+e.wall/2)<=WALK_RADIUS+leafRadius&&
        Math.abs(along(e,observer.x,observer.z))<e.width/2){
      if(!car.held)notify('Step into the elevator or clear the doors');
      car.held=true;return;
    }
    car.held=false;
    if(car.level!==s.level){
      change(car,0);car.level=s.level;mesh.move(car,car.level);
      if(car===aboard)notify('Floor '+(car.level+1));
    }
    change(car,open);
    if(!car.remaining||s.phase==='open'||s.phase==='closed')active.delete(car);
  }
  function apply(changes){
    for(const s of changes){
      const car=cars.get(s.building);if(!car)continue;
      car.state=s;car.remaining=s.remaining;
      const stops=s.calls??[];
      if(car.stops.length!==stops.length||car.stops.some((v,i)=>v!==stops[i])){
        car.stops=stops;mesh.buttons(car,stops);
      }
      active.add(car);
    }
  }
  function snapshot(all){
    apply(all);update(0,null,null);
  }
  function currentCar(x,z){return near.get(cell(x,z))?.find(car=>inCar(car.e,x,z));}
  function update(seconds,walk,observer,cut=Infinity){
    visible=cut;
    const rider=walk&&currentCar(observer.x,observer.z);
    if(rider!==aboard){
      aboard=rider;
      if(aboard)notify('Choose a floor on the panel or press 1–'+aboard.e.storeys);
    }
    for(const car of active)animate(car,seconds,walk,observer);
    mesh.flush(visible);
  }
  function blocked(x,z,nx,nz,radius,level){
    const entries=near.get(cell(x,z));if(!entries)return false;
    for(const {e,level:floor,open} of entries){
      if(level>=e.storeys)continue;
      const a=depth(e,x,z)+e.wall/2,b=depth(e,nx,nz)+e.wall/2;
      if(Math.min(a,b)>radius+leafRadius||Math.max(a,b)<-radius-leafRadius)continue;
      const u=along(e,x,z),v=along(e,nx,nz),half=e.width/2;
      if(Math.min(u,v)>half+radius||Math.max(u,v)<-half-radius)continue;
      const gap=level===floor?open*half:0;
      if(gap===half)continue;
      for(const sign of [-1,1]){
        if(span({minX:gap,minZ:-leafRadius,maxX:half,maxZ:leafRadius},sign*u,a,sign*v,b,radius))return true;
      }
    }
    return false;
  }
  function request(car,level,action){
    notify(action==='call'?'Elevator called to floor '+(level+1):'Selected floor '+(level+1));
    send({building:car.e.building,level,action});
  }
  function keydown(event){
    if(!aboard||event.repeat||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||
        !/^[1-9]$/.test(event.key)||event.target?.matches?.('input,select,textarea,[contenteditable]'))return;
    const level=Number(event.key)-1;
    if(level<aboard.e.storeys)request(aboard,level,'ride');
  }
  if(cars.size)globalThis.addEventListener?.('keydown',keydown);
  function click(ray,walk,level){
    if(!walk)return false;
    const {origin:o,direction:d}=ray,entries=near.get(cell(o.x,o.z));if(!entries)return false;
    for(const car of entries){
      const {e,panel,open}=car;
      if(level>=e.storeys||level>visible)continue;
      const z=depth(e,o.x,o.z),dz=d.x*e.front.x+d.z*e.front.z;
      if(Math.abs(dz)<1e-7)continue;
      const inside=inCar(e,o.x,o.z);
      const reach=(plane)=>{ // Point at a panel, in its local frame.
        const t=(plane-z)/dz;if(t<0||t>3)return null;
        const x=o.x+t*d.x,y=o.y+t*d.y-SURFACE_HEIGHT.floor-level*H,w=o.z+t*d.z;
        return {u:along(e,x,w),y,x,z:w};
      };
      if(inside&&car.level===level&&dz<0){
        const p=reach(panel.panelZ);
        if(p)for(const button of panel.buttons){
          if(Math.abs(p.u-button.x)<=panel.step*.5&&Math.abs(p.y-button.y)<.095){
            request(car,button.level,'ride');return true;
          }
        }
        return true;
      }
      if(!inside&&z>0&&dz<0){
        const p=reach(.018);
        if(!p||Math.hypot(p.x-o.x,p.z-o.z)>2.1)continue;
        const button=Math.abs(p.u-panel.callX)<.16&&Math.abs(p.y-panel.callY)<.22;
        // Avoid calling across a partition in a neighbouring apartment.
        if(car.walls.some(r=>(r.level??0)===level&&span(r,o.x,o.z,p.x,p.z)))continue;
        if(button){request(car,level,'call');return true;}
      }
      const leaf=reach(-e.wall/2);
      if(leaf&&Math.abs(leaf.u)<=e.width/2&&leaf.y>0&&leaf.y<e.height&&
          (level!==car.level||Math.abs(leaf.u)>=open*e.width/2)){
        if(inside){
          if(car.state?.phase!=='moving')request(car,level,'ride');
        }
        else if(z>0&&z<2.1&&Math.abs(along(e,o.x,o.z))<e.carWidth/2)request(car,level,'call');
        else return false;
        return true;
      }
    }
    return false;
  }
  function dispose(){
    globalThis.removeEventListener?.('keydown',keydown);
    mesh.dispose();
  }
  return {group:mesh.group,apply,snapshot,update,blocked,click,dispose,
    cabinLevel:(x,z)=>currentCar(x,z)?.level};
}
