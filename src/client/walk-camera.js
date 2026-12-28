import {STOREY_HEIGHT,stairHeight,straightRise} from '../shared/storeys.js';
import {span,expanded,contains} from '../shared/planar.js';
export const WALK_EYE_HEIGHT=1.65,WALK_RADIUS=.24;
const CELL=8,EPS=.00001,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const key=(x,z)=>x+':'+z;
function intersects(x,z,nx,nz,r){
  if(r.points)return !!span(r,x,z,nx,nz);
  let lo=0,hi=1;
  for(const [a,b,min,max] of [[x,nx,r.minX,r.maxX],[z,nz,r.minZ,r.maxZ]]){
    const d=b-a;
    if(d===0){if(a<min||a>max)return false;continue;}
    const t=(min-a)/d,u=(max-a)/d;
    lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
    if(lo>hi)return false;
  }
  return lo<=hi;
}
// Index once per world or first entry; grid entries contain radius-expanded
// conservative rectangles. Sweeps never pass through walls/furniture.
export function createWalkSpace(bounds,rectangles,radius=WALK_RADIUS,doors=null,buildings=[],elevators=null){
  const b={minX:bounds.minX+radius,maxX:bounds.maxX-radius,minZ:bounds.minZ+radius,maxZ:bounds.maxZ-radius},cells=new Map();
  const within=(x,z)=>x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ;
  function visit(x,z,nx,nz,fn){
    for(let ix=Math.floor(Math.min(x,nx)/CELL);ix<=Math.floor(Math.max(x,nx)/CELL);ix++)
      for(let iz=Math.floor(Math.min(z,nz)/CELL);iz<=Math.floor(Math.max(z,nz)/CELL);iz++)
        if(fn(ix,iz))return true;
    return false;
  }
  function indexSolid(r){
    const p=expanded(r,radius);p.level=r.level??0;
    visit(p.minX,p.minZ,p.maxX,p.maxZ,(x,z)=>{const k=key(x,z);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(p);});
  }
  for(const r of rectangles)indexSolid(r);
  // Index stairwells alongside walls so looking up a grade stays local.
  const stairCells=new Map();
  for(const {stairs:s,bounds:r,yard,cameraSolids} of buildings){
    // A Sim can approach the centre of a chair to sit. A walking camera
    // should stop at its front edge.
    if(cameraSolids)for(const part of cameraSolids)indexSolid(part);
    if(yard)for(const part of yard.solids)indexSolid(part);
    if(!s)continue;
    visit(r.minX,r.minZ,r.maxX,r.maxZ,(x,z)=>{
      const k=key(x,z);
      if(!stairCells.has(k))stairCells.set(k,[]);
      stairCells.get(k).push(s);
    });
  }
  let level=0,elevation=0;
  function surface(x,z){
    const stairs=stairCells.get(key(Math.floor(x/CELL),Math.floor(z/CELL)));
    if(stairs)for(const s of stairs){
      const dx=x-s.origin.x,dz=z-s.origin.z;
      const u=dx*s.right.x+dz*s.right.z,v=dx*s.front.x+dz*s.front.z;
      if(u<s.minX||u>s.maxX||v<s.minZ||v>s.maxZ)continue;
      if(s.straight){
        // Stacked runs share a footprint. Continue on the grade nearest
        // the previous foot height, both climbing and descending.
        const rise=straightRise(s,v);
        const flight=clamp(Math.round((elevation-rise)/STOREY_HEIGHT),0,s.flights-1);
        elevation=flight*STOREY_HEIGHT+rise;
        level=Math.round(elevation/STOREY_HEIGHT);
        return;
      }
      level=Number(u>(s.minX+s.maxX)/2);
      elevation=stairHeight(s,v,level);
      return;
    }
    elevation=level*STOREY_HEIGHT;
  }
  function clear(x,z,nx=x,nz=z){
    if(!within(x,z)||!within(nx,nz)||doors?.blocked(x,z,nx,nz,radius,level)||elevators?.blocked(x,z,nx,nz,radius,level))return false;
    return !visit(x,z,nx,nz,(ix,iz)=>cells.get(key(ix,iz))?.some(r=>r.level===level&&intersects(x,z,nx,nz,r)));
  }
  function drop(x,z,inspectionLevel=0){
    // A cutaway can open directly on the inspected floor, but only over
    // an existing slab. Orbit views outside the shell still drop to grade.
    const floor=inspectionLevel>0&&Number.isFinite(inspectionLevel)&&
      buildings.find(b=>b.storeys>inspectionLevel&&contains(b.bounds,x,z));
    level=floor?inspectionLevel:0;elevation=level*STOREY_HEIGHT;
    const result=nearest(x,z,floor?.bounds);
    if(result)surface(result.x,result.z);
    return result;
  }
  function nearest(x,z,footprint){
    const available=(x,z)=>(!footprint||contains(footprint,x,z,-radius))&&clear(x,z)&&
      (elevators?.cabinLevel(x,z)??level)===level;
    x=clamp(x,b.minX,b.maxX);z=clamp(z,b.minZ,b.maxZ);
    if(available(x,z))return {x,z};
    // Preserve the camera's ground projection when clear; otherwise try
    // nearby free points at progressively increasing radial distances.
    for(let r=.25;r<=24;r+=.25){
      const n=Math.max(16,Math.ceil(2*Math.PI*r/.25));
      for(let i=0;i<n;i++){
        const a=2*Math.PI*i/n,nx=x+Math.cos(a)*r,nz=z+Math.sin(a)*r;
        if(available(nx,nz))return {x:nx,z:nz};
      }
    }
    return null;
  }
  function step(x,z,dx,dz){
    const p=sweep(x,z,dx,dz);
    surface(p.x,p.z);
    return p;
  }
  function sweep(x,z,dx,dz){
    let nx=clamp(x+dx,b.minX,b.maxX),nz=clamp(z+dz,b.minZ,b.maxZ);
    if(clear(x,z,nx,nz))return {x:nx,z:nz};
    // Slide along a wall. Prefer preserving the larger movement component.
    for(const axis of Math.abs(dx)>=Math.abs(dz)?['x','z']:['z','x']){
      const tx=axis==='x'?nx:x,tz=axis==='z'?nz:z;
      if(clear(x,z,tx,tz)){x=tx;z=tz;}
      else{
        // Approach collision closely without entering expanded footprint.
        let lo=0,hi=1;
        for(let i=0;i<12;i++){
          const m=(lo+hi)/2;
          if(clear(x,z,x+(tx-x)*m,z+(tz-z)*m))lo=m;else hi=m;
        }
        const fraction=Math.max(0,lo-EPS);x+=(tx-x)*fraction;z+=(tz-z)*fraction;
      }
    }
    return {x,z};
  }
  // The cabin has the same protected footprint on every storey. The
  // virtual ride completes in one step only when the actual car arrives.
  function ride(x,z){
    const floor=elevators?.cabinLevel(x,z);
    if(floor===undefined||floor===level)return false;
    level=floor;elevation=level*STOREY_HEIGHT;
    return true;
  }
  return {clear,drop,step,ride,get elevation(){return elevation;},get level(){return level;},approach:doors?.approach};
}
export function createWalkCamera(space,origin,direction,heightAt=()=>0,inspectionLevel=0){
  const p=space.drop(origin.x,origin.z,inspectionLevel);if(!p)return null;
  let x=p.x,z=p.z,baseY=heightAt(p.x,p.z)+(space.elevation??0),yaw=Math.hypot(direction.x,direction.z)>1e-8?Math.atan2(direction.x,-direction.z):0,pitch=0;
  function look(dx,dy){yaw+=dx*.004;pitch=clamp(pitch-dy*.004,-Math.PI*.475,Math.PI*.475);}
  // Moving the mouse right turns right; positive pitch looks up. Walking is level
  // irrespective of pitch, with normalized diagonal speed.
  function move(keys,dt){
    const forward=Number(keys.has('w'))-Number(keys.has('s')),side=Number(keys.has('d'))-Number(keys.has('a')),length=Math.hypot(forward,side);
    if(space.ride?.(x,z))baseY=heightAt(x,z)+space.elevation;
    if(dt<=0)return;
    if(length){
      const speed=(keys.has('shift')?4.5:1.8)*Math.min(.1,dt)/length;
      const dx=(Math.sin(yaw)*forward+Math.cos(yaw)*side)*speed,dz=(-Math.cos(yaw)*forward+Math.sin(yaw)*side)*speed;
      const seconds=Math.min(.1,dt);
      if(!space.level)space.approach?.(x,z,dx/seconds,dz/seconds);
      const next=space.step(x,z,dx,dz);x=next.x;z=next.z;
    }
    // Smooth the small vertical changes without changing horizontal speed
    // or treating a curb as a collision obstacle. Continue easing at rest.
    const target=heightAt(x,z)+(space.elevation??0);
    baseY+=(target-baseY)*(1-Math.exp(-Math.min(.1,dt)*18));
    if(Math.abs(baseY-target)<.0001)baseY=target;
  }
  function pose(){return {x,y:baseY+WALK_EYE_HEIGHT,z,dx:Math.sin(yaw)*Math.cos(pitch),dy:Math.sin(pitch),dz:-Math.cos(yaw)*Math.cos(pitch)};}
  return {look,move,pose,get level(){return space.level;}};
}

// Browser-only input adapter, independently testable with a small document
// stub. Capture the stable viewport rather than a replaceable WebGL canvas.
export function createWalkMouseLook(doc,viewport,{onChange,onLook}){
  let mode='idle',wanted=false,serial=0;
  const set=value=>{if(mode!==value){mode=value;onChange(mode);}};
  const locked=()=>doc.pointerLockElement===viewport;
  function release(){
    wanted=false;serial++;set('idle');
    if(locked())doc.exitPointerLock?.();
  }
  function capture(){
    if(locked()||mode==='requesting')return;
    wanted=true;const request=++serial;
    if(!viewport.requestPointerLock){set('fallback');return;}
    set('requesting');
    const failed=()=>{if(wanted&&serial===request&&!locked())set('fallback');};
    try{viewport.requestPointerLock()?.catch(failed);}catch{failed();}
  }
  doc.addEventListener('pointerlockchange',()=>{
    if(locked()){
      if(wanted)set('locked');
      else doc.exitPointerLock?.(); // late success after leaving walk mode
    }else if(mode==='locked'){
      wanted=false;serial++;set('idle'); // native Esc, focus loss, etc.
    }
  });
  doc.addEventListener('pointerlockerror',()=>{if(wanted&&mode==='requesting'&&!locked())set('fallback');});
  doc.addEventListener('mousemove',e=>{if(wanted&&locked())onLook(e.movementX,e.movementY);});
  return {capture,release,locked:()=>wanted&&locked(),mode:()=>mode};
}
