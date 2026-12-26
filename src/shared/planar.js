// Shared convex X/Z geometry. Ordinary axis-aligned rectangles keep their
// original compact representation; rotated rectangles and strips carry
// exact CCW vertices plus a broad-phase AABB.
const EPS=1e-7;
export const point=(x,z)=>({x,z});
export const rect=(x1,z1,x2,z2)=>({minX:Math.min(x1,x2),minZ:Math.min(z1,z2),maxX:Math.max(x1,x2),maxZ:Math.max(z1,z2)});
export const vertices=r=>r.points??[point(r.minX,r.minZ),point(r.maxX,r.minZ),point(r.maxX,r.maxZ),point(r.minX,r.maxZ)];
export function polygon(points){
  const a=points[0],area=points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+(p.x-a.x)*(q.z-a.z)-(p.z-a.z)*(q.x-a.x)},0);
  return {minX:Math.min(...points.map(p=>p.x)),minZ:Math.min(...points.map(p=>p.z)),maxX:Math.max(...points.map(p=>p.x)),maxZ:Math.max(...points.map(p=>p.z)),points:area<0?[...points].reverse():points};
}
export function oriented(origin,right,front,r){
  const p=(x,z)=>point(origin.x+right.x*x+front.x*z,origin.z+right.z*x+front.z*z);
  if(Math.abs(right.x)<EPS||Math.abs(right.z)<EPS){const a=p(r.minX,r.minZ),b=p(r.maxX,r.maxZ);return rect(a.x,a.z,b.x,b.z);}
  return polygon([p(r.minX,r.minZ),p(r.maxX,r.minZ),p(r.maxX,r.maxZ),p(r.minX,r.maxZ)]);
}
export const inAabb=(r,x,z,pad=0)=>x>=r.minX-pad-EPS&&x<=r.maxX+pad+EPS&&z>=r.minZ-pad-EPS&&z<=r.maxZ+pad+EPS;
export function contains(r,x,z,pad=0){
  if(!r.points)return inAabb(r,x,z,pad);
  if(!inAabb(r,x,z,pad*Math.SQRT2))return false;
  for(let i=0;i<r.points.length;i++){
    const a=r.points[i],b=r.points[(i+1)%r.points.length],dx=b.x-a.x,dz=b.z-a.z;
    if(dx*(z-a.z)-dz*(x-a.x)<-pad*Math.hypot(dx,dz)-EPS)return false;
  }
  return true;
}
export function span(r,x,z,nx,nz,pad=0){
  let lo=0,hi=1;
  if(!r.points){
    for(const [a,d,min,max] of [[x,nx-x,r.minX-pad,r.maxX+pad],[z,nz-z,r.minZ-pad,r.maxZ+pad]]){
      if(Math.abs(d)<EPS){if(a<min-EPS||a>max+EPS)return null;continue;}
      const t=(min-a)/d,u=(max-a)/d;
      lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));if(lo>hi+EPS)return null;
    }
  }else for(let i=0;i<r.points.length;i++){
    const a=r.points[i],b=r.points[(i+1)%r.points.length],dx=b.x-a.x,dz=b.z-a.z;
    const u=dx*(z-a.z)-dz*(x-a.x)+pad*Math.hypot(dx,dz),v=dx*(nz-z)-dz*(nx-x);
    if(Math.abs(v)<EPS){if(u< -EPS)return null;continue;}
    const t=-u/v;if(v>0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi+EPS)return null;
  }
  return [lo,hi];
}
export const fits=(a,b)=>a.minX>=b.minX-EPS&&a.maxX<=b.maxX+EPS&&a.minZ>=b.minZ-EPS&&a.maxZ<=b.maxZ+EPS&&(!b.points||vertices(a).every(p=>contains(b,p.x,p.z)));
export function overlap(a,b,pad=0,touch=false){
  const e=touch?-EPS:EPS;
  if(a.minX>b.maxX+pad-e||a.maxX<b.minX-pad+e||a.minZ>b.maxZ+pad-e||a.maxZ<b.minZ-pad+e)return false;
  if(!a.points&&!b.points)return true;
  const pa=vertices(a),pb=vertices(b);
  for(const p of [pa,pb])for(let i=0;i<p.length;i++){
    const u=p[i],v=p[(i+1)%p.length],dx=v.z-u.z,dz=u.x-v.x,len=Math.hypot(dx,dz);
    if(len<EPS)continue;
    let al=Infinity,ah=-Infinity,bl=Infinity,bh=-Infinity;
    for(const q of pa){const k=(q.x*dx+q.z*dz)/len;al=Math.min(al,k);ah=Math.max(ah,k);}
    for(const q of pb){const k=(q.x*dx+q.z*dz)/len;bl=Math.min(bl,k);bh=Math.max(bh,k);}
    if(ah+pad<bl+e||bh+pad<al+e)return false;
  }
  return true;
}
export const unit=(x,z)=>{const d=Math.hypot(x,z);return {x:x/d,z:z/d};};
export const rotate=(p,angle)=>({x:p.x*Math.cos(angle)-p.z*Math.sin(angle),z:p.x*Math.sin(angle)+p.z*Math.cos(angle)});
export const worldPoint=(n,x,z)=>{const o=n.angle?rotate({x,z},n.angle):{x,z};return point(n.x+o.x,n.z+o.z);};
export function corridor(a,b,half){
  if(a.x===b.x||a.z===b.z)return {minX:Math.min(a.x,b.x)-half,maxX:Math.max(a.x,b.x)+half,minZ:Math.min(a.z,b.z)-half,maxZ:Math.max(a.z,b.z)+half};
  const d=unit(b.x-a.x,b.z-a.z),right={x:-d.z,z:d.x};
  return oriented(a,d,right,{minX:-half,maxX:Math.hypot(b.x-a.x,b.z-a.z)+half,minZ:-half,maxZ:half});
}
export function expanded(r,pad){
  if(!r.points)return {minX:r.minX-pad,maxX:r.maxX+pad,minZ:r.minZ-pad,maxZ:r.maxZ+pad};
  // All callers expand convex rectangles; intersect neighboring offset lines.
  const p=r.points,lines=p.map((a,i)=>{const b=p[(i+1)%p.length],d=unit(b.z-a.z,a.x-b.x);return {x:d.x,z:d.z,c:d.x*a.x+d.z*a.z+pad};});
  return polygon(lines.map((b,i)=>{const a=lines[(i+p.length-1)%p.length],det=a.x*b.z-a.z*b.x;return point((a.c*b.z-a.z*b.c)/det,(a.x*b.c-a.c*b.x)/det);}));
}

export function convex(r){
  const p=vertices(r);
  return p.length>=3&&p.every((a,i)=>{const b=p[(i+1)%p.length],c=p[(i+2)%p.length];return (b.x-a.x)*(c.z-b.z)-(b.z-a.z)*(c.x-b.x)>=-EPS;})&&p.some((a,i)=>{const b=p[(i+1)%p.length],c=p[(i+2)%p.length];return (b.x-a.x)*(c.z-b.z)-(b.z-a.z)*(c.x-b.x)>EPS;});
}
export function coveredSegment(shapes,a,b){
  const spans=[];
  for(const r of shapes){
    if(Math.max(a.x,b.x)<r.minX-EPS||Math.min(a.x,b.x)>r.maxX+EPS||Math.max(a.z,b.z)<r.minZ-EPS||Math.min(a.z,b.z)>r.maxZ+EPS)continue;
    const hit=span(r,a.x,a.z,b.x,b.z);if(hit)spans.push(hit);
  }
  spans.sort((a,b)=>a[0]-b[0]);let end=0;
  for(const [lo,hi] of spans){if(lo>end+EPS)return false;end=Math.max(hi,end);if(end>=1-EPS)return true;}return false;
}
