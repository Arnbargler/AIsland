// A logical road connects junction ports. Curved spans have authored cubic
// Bezier controls between straight junction lead-ins. The same sampled
// centerline drives strip geometry, offset lanes, frontage and walk anchors.
import {point,unit,rotate,polygon,rect} from './planar.js';
const EPS=1e-7,STEP=2,ANGLE=.035,MAX_DEPTH=15;
export const ARM_DIRS=[[1,0],[0,1],[-1,0],[0,-1]];
export function arm(n,d){const [x,z]=n.headings?[Math.cos(n.headings[d]),Math.sin(n.headings[d])]:ARM_DIRS[d];return n.angle?rotate({x,z},n.angle):{x,z};}
export const portCount=n=>n.headings?.length??4;
export function junctionReach(n,P){
  if(n.headings&&n.reach===undefined)throw Error('Uncompiled junction reach '+n.id);
  return n.reach??(P.lane+P.curb+P.verge+P.walk);
}
const add=(p,d,s)=>point(p.x+d.x*s,p.z+d.z*s);
const dot=(a,b)=>a.x*b.x+a.z*b.z;
const distance=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
const good=p=>p&&Object.keys(p).length===2&&Number.isFinite(p.x)&&Number.isFinite(p.z);
function aligned(a,b){return dot(a,b)>0&&Math.abs(a.x*b.z-a.z*b.x)<EPS;}
export function roadPorts(raw,a,b){
  const dir=unit(b.x-a.x,b.z-a.z);
  function port(n,v){return Array.from({length:portCount(n)},(_,d)=>d).findIndex(d=>aligned(arm(n,d),v));}
  const ports=Object.hasOwn(raw,'ports')?raw.ports:[port(a,dir),port(b,{x:-dir.x,z:-dir.z})];
  if(!Array.isArray(ports)||ports.length!==2||ports.some((d,i)=>!Number.isInteger(d)||d<0||d>=portCount(i?b:a)))throw Error('Invalid streets: non-orthogonal port alignment '+raw.id);
  return ports;
}
export function roadPath(raw,a,b,P){
  const startReach=junctionReach(a,P),endReach=junctionReach(b,P),dir=unit(b.x-a.x,b.z-a.z),ports=roadPorts(raw,a,b);
  const u=arm(a,ports[0]),v=arm(b,ports[1]),endDir={x:-v.x,z:-v.z};
  const samples=[];let length=0;
  function append(p,d){
    if(samples.length){const step=distance(samples.at(-1),p);if(step<EPS)return;length+=step;}
    samples.push({...point(p.x,p.z),dx:d.x,dz:d.z,s:length});
  }
  append(a,u);
  if(!Object.hasOwn(raw,'curve')){
    if(distance(a,b)<startReach+endReach+8||!aligned(dir,u)||!aligned(dir,endDir))throw Error('Invalid streets: non-orthogonal or short edge '+raw.id);
    append(b,u);
  }else{
    if(!Array.isArray(raw.curve)||!raw.curve.length||raw.curve.length>12)throw Error('Invalid streets: curve controls '+raw.id);
    let start=add(a,u,startReach+8),finish=add(b,v,endReach+8),previous=u;
    append(start,u);
    for(let i=0;i<raw.curve.length;i++){
      const c=raw.curve[i],last=i===raw.curve.length-1;
      if(!c||Object.keys(c).length!==(last?2:3)||!good(c.c1)||!good(c.c2)||(!last&&!good(c.end)))throw Error('Invalid streets: curve controls '+raw.id);
      const end=last?finish:c.end,first=unit(c.c1.x-start.x,c.c1.z-start.z),lastDir=unit(end.x-c.c2.x,end.z-c.c2.z);
      if(!aligned(previous,first)||!Number.isFinite(lastDir.x)||last&&!aligned(lastDir,endDir))throw Error('Invalid streets: discontinuous curve tangent '+raw.id);
      const evalAt=t=>{
        const s=1-t,x=s*s*s*start.x+3*s*s*t*c.c1.x+3*s*t*t*c.c2.x+t*t*t*end.x,z=s*s*s*start.z+3*s*s*t*c.c1.z+3*s*t*t*c.c2.z+t*t*t*end.z;
        const dx=3*(s*s*(c.c1.x-start.x)+2*s*t*(c.c2.x-c.c1.x)+t*t*(end.x-c.c2.x)),dz=3*(s*s*(c.c1.z-start.z)+2*s*t*(c.c2.z-c.c1.z)+t*t*(end.z-c.c2.z));
        const ddx=6*(s*(c.c2.x-2*c.c1.x+start.x)+t*(end.x-2*c.c2.x+c.c1.x)),ddz=6*(s*(c.c2.z-2*c.c1.z+start.z)+t*(end.z-2*c.c2.z+c.c1.z));
        const speed=Math.hypot(dx,dz),curvature=Math.abs(dx*ddz-dz*ddx)/speed**3;
        // Offset strips must not fold through their centre of curvature.
        // Actual padded vehicle clearance is checked by the shared lane compiler.
        const half=P.lane+P.curb+P.verge+P.walk;
        if(!(speed>EPS&&curvature<1/half))throw Error('Invalid streets: curve offsets fold '+raw.id);
        return {x,z,dir:unit(dx,dz)};
      };
      function subdiv(t0,p,t1,q,depth){
        const tm=(t0+t1)/2,m=evalAt(tm);
        if(distance(p,q)<=STEP&&dot(p.dir,m.dir)>Math.cos(ANGLE)&&dot(m.dir,q.dir)>Math.cos(ANGLE)&&distance(p,m)+distance(m,q)-distance(p,q)<.002){append(q,q.dir);return;}
        if(depth>=MAX_DEPTH)throw Error('Invalid streets: curve complexity '+raw.id);
        subdiv(t0,p,tm,m,depth+1);subdiv(tm,m,t1,q,depth+1);
      }
      subdiv(0,evalAt(0),1,evalAt(1),0);start=end;previous=lastDir;
      if(samples.length>2048)throw Error('Invalid streets: curve complexity '+raw.id);
    }
    append(b,endDir);
  }
  return {...sampledRoad(samples,!!raw.curve),startReach,endReach,ports};
}
// One station/offset/strip implementation for authored cubic curves,
// straight roads, and the fillets generated at two occupied ports.
export function sampledRoad(samples,curved=true){
  const a=samples[0],u={x:a.dx,z:a.dz},length=samples.at(-1).s;
  function at(s,t=0){
    s=Math.max(0,Math.min(length,s));
    if(!curved)return {x:a.x+u.x*s-u.z*t,z:a.z+u.z*s+u.x*t,dx:u.x,dz:u.z};
    let lo=0,hi=samples.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(samples[m].s<=s)lo=m;else hi=m;}
    const p=samples[lo],q=samples[hi],f=(s-p.s)/(q.s-p.s),d=unit(p.dx+(q.dx-p.dx)*f,p.dz+(q.dz-p.dz)*f);
    // Interpolate the *offset endpoints* so sub-strips share exactly the
    // same edge, including lot/marking samples between tessellation knots.
    const x=p.x+(q.x-p.x)*f-t*(p.dz+(q.dz-p.dz)*f),z=p.z+(q.z-p.z)*f+t*(p.dx+(q.dx-p.dx)*f);
    return {x,z,dx:d.x,dz:d.z};
  }
  const stations=(s,e)=>[s,...samples.filter(p=>p.s>s+EPS&&p.s<e-EPS).map(p=>p.s),e];
  function strips(s,t,e,w){
    if(e<=s+EPS)return [];
    const st=stations(s,e);
    if(!curved&&(Math.abs(u.x)<EPS||Math.abs(u.z)<EPS)){
      const p=at(s,t),q=at(e,w);return [rect(p.x,p.z,q.x,q.z)];
    }
    return st.slice(1).map((b,i)=>polygon([at(st[i],t),at(b,t),at(b,w),at(st[i],w)]));
  }
  return {length,samples,at,stations,strips,curved,dx:u.x,dz:u.z};
}
export function laneSamples(e,s,t,end){
  const st=e.stations(Math.min(s,end),Math.max(s,end));if(s>end)st.reverse();
  const poses=st.map(a=>{const p=e.at(a,t),sign=s<end?1:-1;return {...p,dx:p.dx*sign,dz:p.dz*sign};});
  const cumulative=[0];for(let i=1;i<poses.length;i++)cumulative.push(cumulative.at(-1)+distance(poses[i-1],poses[i]));
  return {poses,cumulative,length:cumulative.at(-1)};
}
export function motionPose(m,s){
  const cs=m.cumulative;let lo=0,hi=cs.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(cs[mid]<=s)lo=mid;else hi=mid;}
  const a=m.poses[lo],b=m.poses[hi],t=Math.max(0,Math.min(1,(s-cs[lo])/(cs[hi]-cs[lo]))),d=unit(a.dx+(b.dx-a.dx)*t,a.dz+(b.dz-a.dz)*t);
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,dx:d.x,dz:d.z};
}

// Build a tangent circular fillet at a two-port design knot. The original
// node is the tangent intersection, not an extra asphalt square.
export function bendRoad(u,v,radius,reach,lead=0){
  const f={x:-u.x,z:-u.z},theta=Math.atan2(f.x*v.z-f.z*v.x,f.x*v.x+f.z*v.z),tangent=radius===null?0:radius*Math.tan(Math.abs(theta)/2);
  const samples=[];let length=0;
  function append(p,d){if(samples.length){const step=distance(samples.at(-1),p);if(step<EPS)return;length+=step;}samples.push({...p,dx:d.x,dz:d.z,s:length});}
  append(add({x:0,z:0},u,reach+lead),f);
  if(radius!==null){
    const start=add({x:0,z:0},u,tangent),sign=Math.sign(theta),center=add(start,{x:-f.z,z:f.x},radius*sign);
    append(start,f);
    const count=Math.max(1,Math.ceil(Math.abs(theta)/(2*ANGLE)),Math.ceil(radius*Math.abs(theta)/STEP));
    for(let i=1;i<count;i++){const d=rotate(f,theta*i/count);append(add(center,{x:-d.z,z:d.x},-radius*sign),d);}
    append(add({x:0,z:0},v,tangent),v);
  }
  append(add({x:0,z:0},v,reach+lead),v);
  return sampledRoad(samples,radius!==null);
}
