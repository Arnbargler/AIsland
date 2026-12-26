// Editor-facing junction geometry. All coordinates here are local to the
// junction, but use world-oriented headings. No rendering or tick-time work.
import {arm} from './road-path.js';
import {polygon,vertices,expanded,oriented,rect,rotate} from './planar.js';
const EPS=1e-7;
const dot=(a,b)=>a.x*b.x+a.z*b.z;
const normal=u=>({x:-u.z,z:u.x});
// Classify by occupied road ports, never by bend angle or curve samples.
export const hasMarkedCrossings=degree=>degree>=3;
export const cross=(a,b)=>a.x*b.z-a.z*b.x;
export const plus=(a,b,s=1)=>({x:a.x+b.x*s,z:a.z+b.z*s});
export const scale=(a,s)=>({x:a.x*s,z:a.z*s});
export const portPoint=(u,s,t)=>plus(scale(u,s),normal(u),t);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function hull(points){
  const p=[...points].sort((a,b)=>a.x-b.x||a.z-b.z),half=ps=>{
    const h=[];for(const q of ps){while(h.length>1&&cross(plus(h.at(-1),h.at(-2),-1),plus(q,h.at(-1),-1))<=EPS)h.pop();h.push(q);}return h.slice(0,-1);
  };
  return polygon([...half(p),...half([...p].reverse())]);
}
function clip(p,signed){
  const out=[];for(let i=0;i<p.length;i++){
    const a=p[i],b=p[(i+1)%p.length],u=signed(a),v=signed(b),inside=u>=-EPS,other=v>=-EPS;
    if(inside)out.push(a);
    if(inside!==other)out.push(plus(a,plus(b,a,-1),u/(u-v)));
  }
  return out.filter((q,i)=>dist(q,out[(i+out.length-1)%out.length])>EPS);
}
function valid(p){return p.length>=3&&Math.abs(p.reduce((s,a,i)=>s+cross(a,p[(i+1)%p.length]),0))>EPS;}
function ring(outer,inner){
  let p=vertices(outer);const q=vertices(inner),parts=[];
  for(let i=0;i<q.length&&valid(p);i++){
    const a=q[i],d=plus(q[(i+1)%q.length],a,-1),side=b=>cross(d,plus(b,a,-1));
    const outside=clip(p,b=>-side(b));if(valid(outside))parts.push(polygon(outside));p=clip(p,side);
  }
  return parts;
}
export function junctionGeometry(n,P,{core,reach,rad}){
  const A=P.lane,B=A+P.apron,R=A+P.curb+P.verge+P.walk,W=R-P.walk/2;
  const ports=[...n.arms.keys()].map(d=>({d,u:arm(n,d)})).sort((a,b)=>Math.atan2(a.u.z,a.u.x)-Math.atan2(b.u.z,b.u.x));
  const terminal=ports.length===1;
  const disk=Array.from({length:24},(_,i)=>({x:rad*Math.cos(i*Math.PI/12),z:rad*Math.sin(i*Math.PI/12)}));
  const asphalt=hull([...disk,...ports.flatMap(({u})=>[portPoint(u,core,-B),portPoint(u,core,B)])]);
  // Clip the expanded core at each throat. Widened sidewalk corners may
  // extend beyond the throat width but never project into the carriageway.
  const offset=pad=>{
    let p=vertices(expanded(asphalt,pad));
    for(const {u} of ports)p=clip(p,q=>core-dot(u,q));
    return polygon(p);
  };
  const outer=offset(R-B),curb=offset(P.curb),walk=offset(W-B);
  const box=(u,s,t,e,w)=>oriented({x:0,z:0},u,normal(u),rect(s,t,e,w));
  const envelopes=[outer],road=[asphalt],surfaces=[{material:'asphalt',...asphalt},...ring(curb,asphalt).map(r=>({material:'curb-concrete',...r})),...ring(outer,curb).map(r=>({material:'sidewalk-concrete',...r}))],crossings=[],markings=[],perimeter=[];
  for(const {d,u} of ports){
    envelopes.push(box(u,core,-R,reach,R));const throat=box(u,core,-B,reach,B);road.push(throat);surfaces.push({material:'asphalt',...throat});
    for(const side of [-1,1]){
      surfaces.push({material:'curb-concrete',...box(u,core,B*side,reach,(B+P.curb)*side)},
        {material:'sidewalk-concrete',...box(u,core,(B+P.curb)*side,reach,R*side)});
    }
    if(hasMarkedCrossings(ports.length)){
      crossings.push({d,shape:box(u,reach-P.crossing,-B,reach,B),heading:u,center:portPoint(u,reach-P.crossing/2,0)});
      for(let t=-B+.28;t<B-.25;t+=.85)markings.push(box(u,reach-P.crossing+.2,t,reach-.2,t+.42));
    }
    // A bus can overhang the junction into the real adjoining straight lane.
    road.push(box(u,reach,-A,reach+8,A));
  }
  const v=vertices(walk);
  const indices=ports.map(({u})=>{
    const on=v.map((q,i)=>({i,t:dot(q,normal(u))})).filter(({i})=>Math.abs(dot(v[i],u)-core)<1e-5).sort((a,b)=>a.t-b.t);
    if(on.length<2)throw Error('Invalid streets: junction throat '+n.id);
    return {minus:on[0].i,plus:on.at(-1).i};
  });
  for(let i=0;i<ports.length;i++){
    const a=ports[i],j=(i+1)%ports.length,b=ports[j],path=[portPoint(a.u,core,W)];
    let k=indices[i].plus;for(let count=0;count<=v.length;count++){
      path.push(v[k]);if(k===indices[j].minus)break;k=(k+1)%v.length;
      if(count===v.length)throw Error('Invalid streets: walk perimeter '+n.id);
    }
    path.push(portPoint(b.u,core,-W));perimeter.push({from:a.d,to:b.d,points:path.filter((q,i)=>!i||dist(q,path[i-1])>EPS)});
  }
  return {terminal,reach,core,ports,envelopes,road,surfaces,crossings,markings,perimeter};
}
export function translated(r,n){
  const p=vertices(r).map(q=>plus(q,n));return polygon(p);
}

// Shared planar road-facing chamfers for legacy junctions. The relief
// builder adds heights; outdoor perception uses the exact same cut.
export const ROAD_CORNER_CHAMFER=2;
export function roadCornerChamfers(c){
  const B=c.profile.lane+c.profile.apron,available=c.profile.lane+c.profile.curb+c.profile.verge+c.profile.walk-B;
  const leg=Math.min(ROAD_CORNER_CHAMFER,available-.4),out=[];
  if(leg<=0)return out;
  for(const j of c.vehicle.junctions)for(const sx of [-1,1])for(const sz of [-1,1]){
    const xArm=sx>0?0:2,zArm=sz>0?1:3;
    if(j.generic||!(j.mask&(1<<xArm))||!(j.mask&(1<<zArm)))continue;
    const du=j.angle?rotate({x:sx,z:0},j.angle):{x:sx,z:0},dv=j.angle?rotate({x:0,z:sz},j.angle):{x:0,z:sz};
    const origin={x:j.x+(du.x+dv.x)*B,z:j.z+(du.z+dv.z)*B},at=(u,v)=>({x:origin.x+du.x*u+dv.x*v,z:origin.z+du.z*u+dv.z*v});
    out.push({id:j.id+':road-corner:'+sx+':'+sz,origin,sx,sz,du,dv,leg,available,...polygon([at(0,0),at(leg,0),at(0,leg)]),
      region:polygon([at(0,0),at(available,0),at(available,available),at(0,available)]).points});
  }
  return out;
}
