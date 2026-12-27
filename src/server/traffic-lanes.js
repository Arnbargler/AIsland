// Immutable compiler geometry -> ordinary directed driving chains. A two-arm
// node supplies validated lane poses, not a traffic reservation. Concatenate
// only at deterministic one-in/one-out continuation links. True junctions
// and dead-end turnarounds remain separate maneuvers.
import {motionPose} from '../shared/road-path.js';
import {rotate} from '../shared/planar.js';
const EPS=1e-7;
export function lanePose(l,s){
  return l.motion?motionPose(l.motion,s):{x:l.from.x+l.dx*s,z:l.from.z+l.dz*s,dx:l.dx,dz:l.dz};
}
export function aheadPose(l,s){return lanePose(l,l.loop?((s%l.length)+l.length)%l.length:Math.min(l.length,s));}
export function laneSegment(l,s){
  let lo=0,hi=l.segments.length;
  while(hi-lo>1){const m=(lo+hi)>>1;if(l.segments[m].start<=s)lo=m;else hi=m;}
  return l.segments[lo];
}
export function curvedAhead(l,s,end){
  const overlaps=(a,b)=>l.curves.some(p=>p.start<b+EPS&&p.end>a-EPS);
  return overlaps(s,Math.min(end,l.length))||!!(l.loop&&end>l.length&&overlaps(0,end-l.length));
}
function makeMotion(poses){
  const cumulative=[0];for(let i=1;i<poses.length;i++)cumulative.push(cumulative.at(-1)+Math.hypot(poses[i].x-poses[i-1].x,poses[i].z-poses[i-1].z));
  return {poses,cumulative,length:cumulative.at(-1)};
}
function baseLane(l){
  const chord=Math.hypot(l.to.x-l.from.x,l.to.z-l.from.z),length=l.motion?.length??chord;
  const dx=(l.to.x-l.from.x)/chord,dz=(l.to.z-l.from.z)/chord;
  const stops=Object.fromEntries(Object.entries(l.stopAxle).map(([name,p])=>[name,l.motion?length-Math.hypot(p.x-l.to.x,p.z-l.to.z):(p.x-l.from.x)*dx+(p.z-l.from.z)*dz]));
  return {...l,length,dx,dz,stops};
}
export function buildDrivingLanes(c){
  const raw=c.lanes.map(baseLane),next=new Map(),incoming=new Set();
  for(const j of c.vehicle.junctions){
    if(!j.continuation)continue;
    for(const record of j.turns){
      if(next.has(record.fromLane)||incoming.has(record.toLane))throw Error('Ambiguous road continuation '+j.id);
      const p=c.vehicle.templates[j.template??j.mask].paths[record.index];
      const poses=p.poses.map(p=>{
        const q=j.angle?rotate(p,j.angle):p,d=j.angle?rotate({x:p.dx,z:p.dz},j.angle):{x:p.dx,z:p.dz};
        return {x:j.x+q.x,z:j.z+q.z,dx:d.x,dz:d.z};
      });
      next.set(record.fromLane,{id:record.id,node:j.id,kind:p.kind==='bend'?'bend':'straight-join',to:record.toLane,motion:makeMotion(poses)});
      incoming.add(record.toLane);
    }
  }
  const byRaw=new Map(raw.map(l=>[l.id,l])),lanes=[],bySegment=new Map(),visited=new Set();
  function chain(first){
    const segments=[],poses=[],curves=[];let length=0,l=first,last=first,loop=false;
    function append(id,kind,road,node,part){
      const p=part.poses??[part.from,part.to],path=part.poses?p:[{...p[0],dx:part.dx,dz:part.dz},{...p[1],dx:part.dx,dz:part.dz}];
      if(poses.length){
        const a=poses.at(-1),b=path[0];
        if(Math.hypot(a.x-b.x,a.z-b.z)>1e-5||Math.hypot(a.dx-b.dx,a.dz-b.dz)>1e-5)throw Error('Discontinuous driving lane '+id);
      }
      poses.push(...(poses.length?path.slice(1):path));
      const segment={id,kind,road,node,start:length,end:length+part.length};segments.push(segment);
      length+=part.length;
      if(kind==='bend'||kind==='curve')curves.push(segment);
    }
    for(;;){
      if(!l||visited.has(l.id))throw Error('Invalid driving chain '+first.id);
      visited.add(l.id);last=l;
      append(l.id,l.motion?'curve':'road',l.road,null,l.motion??l);
      const join=next.get(l.id);if(!join)break;
      append(join.id,join.kind,null,join.node,join.motion);
      if(join.to===first.id){loop=true;break;}
      l=byRaw.get(join.to);
    }
    if(loop){const a=poses[0],b=poses.at(-1);if(Math.hypot(a.x-b.x,a.z-b.z)>1e-5||Math.hypot(a.dx-b.dx,a.dz-b.dz)>1e-5)throw Error('Discontinuous driving loop '+first.id);}
    // Single authored lanes retain exactly the old fast path and stations.
    // Chain poses use the same cumulative chord distances as their parts.
    const motion=segments.length===1?first.motion:makeMotion(poses);
    if(motion&&Math.abs(motion.length-length)>1e-5)throw Error('Driving chain station mismatch '+first.id);
    const offset=segments.find(s=>s.id===last.id).start;
    const lane={...first,i:0,to:last.to,stopLine:last.stopLine,stopAxle:last.stopAxle,length:motion?.length??length,
      motion,segments,curves,loop,stops:loop?null:Object.fromEntries(Object.entries(last.stops).map(([name,s])=>[name,offset+s])),
      turns:[],occupants:new Set()};
    for(const s of segments)if(s.road!==null)bySegment.set(s.id,lane);
    lanes.push(lane);
  }
  // Open chains start at a true intersection/terminal; closed circuits
  // have no such start, so choose the first stable authored lane as seam.
  for(const l of raw)if(!incoming.has(l.id))chain(l);
  for(const l of raw)if(!visited.has(l.id))chain(l);
  // Preserve original lane ordering for isolated lanes and deterministic
  // legacy fixtures. Chain IDs are the first directed authored lane ID.
  const order=new Map(raw.map((l,i)=>[l.id,i]));lanes.sort((a,b)=>order.get(a.id)-order.get(b.id));
  lanes.forEach((l,i)=>l.i=i);
  return {lanes,bySegment};
}
