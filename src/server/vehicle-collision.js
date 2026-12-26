import {expanded,span} from '../shared/planar.js';
import {vehicleBody,WALK_RADIUS} from '../shared/mobility.js';

export function boundsOf(poly,pad=0){
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
  for(const [x,z] of poly){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);}
  return {minX:minX-pad,maxX:maxX+pad,minZ:minZ-pad,maxZ:maxZ+pad};
}
export const expand=expanded;
// Visit broad-phase candidates without building temporary arrays.
export function anyNearby(grid,r,fn){
  const x0=grid.col(r.minX),x1=grid.col(r.maxX),z0=grid.row(r.minZ),z1=grid.row(r.maxZ);
  for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)
    for(let i=grid.head[z*grid.width+x];i!==-1;i=grid.next[i])if(fn(i))return true;
  return false;
}
export function overlaps(a,b){
  for(const poly of [a,b])for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],x=q[1]-p[1],z=p[0]-q[0];
    let alo=Infinity,ahi=-Infinity,blo=Infinity,bhi=-Infinity;
    for(const v of a){const d=v[0]*x+v[1]*z;alo=Math.min(alo,d);ahi=Math.max(ahi,d);}
    for(const v of b){const d=v[0]*x+v[1]*z;blo=Math.min(blo,d);bhi=Math.max(bhi,d);}
    if(ahi<blo-1e-9||bhi<alo-1e-9)return false;
  }
  return true;
}
function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function hull(points){
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const low=[],high=[];
  for(const p of points){while(low.length>=2&&cross(low.at(-2),low.at(-1),p)<=0)low.pop();low.push(p);}
  for(let i=points.length-1;i>=0;i--){const p=points[i];while(high.length>=2&&cross(high.at(-2),high.at(-1),p)<=0)high.pop();high.push(p);}
  low.pop();high.pop();return low.concat(high);
}
// A substep is at most .08 m along a validated path. The padded hull of
// endpoint boxes conservatively covers translation and the small intervening
// rotation (at radius >=3.6 m the corner chord error is <.001 m).
export function sweptBody(a,b,v){return hull([...vehicleBody(a,v,.02),...vehicleBody(b,v,.02)]);}
export function circleOverlaps(poly,x,z,r=WALK_RADIUS){
  let plus=false,minus=false;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],dx=b[0]-a[0],dz=b[1]-a[1],px=x-a[0],pz=z-a[1],c=dx*pz-dz*px;
    plus||=c>1e-9;minus||=c< -1e-9;
    const l2=dx*dx+dz*dz,t=l2?Math.max(0,Math.min(1,(px*dx+pz*dz)/l2)):0;
    if((px-t*dx)**2+(pz-t*dz)**2<=r*r+1e-12)return true;
  }
  return !(plus&&minus);
}
// Conservative segment-vs-AABB; also used in local vehicle coordinates,
// expanding by pedestrian radius (square corners are deliberately safe).
export function segmentRectRange(x,z,nx,nz,r){
  if(r.points)return span(r,x,z,nx,nz);
  let lo=0,hi=1;
  for(const [p,d,min,max] of [[x,nx-x,r.minX,r.maxX],[z,nz-z,r.minZ,r.maxZ]]){
    if(Math.abs(d)<1e-12){if(p<min||p>max)return null;}
    else{const a=(min-p)/d,b=(max-p)/d;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));if(lo>hi)return null;}
  }
  return [lo,hi];
}
export function segmentRect(x,z,nx,nz,r){
  if(r.points)return !!span(r,x,z,nx,nz);
  let lo=0,hi=1;
  for(const [p,d,min,max] of [[x,nx-x,r.minX,r.maxX],[z,nz-z,r.minZ,r.maxZ]]){
    if(Math.abs(d)<1e-12){if(p<min||p>max)return false;}
    else{const a=(min-p)/d,b=(max-p)/d;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));if(lo>hi)return false;}
  }
  return true;
}
// Clip a pedestrian centre segment against radius-expanded halfplanes of
// a CCW swept convex hull. Square expanded corners are conservative.
export function segmentHitsHull(x,z,nx,nz,poly,r=WALK_RADIUS){
  let lo=0,hi=1;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],dx=b[0]-a[0],dz=b[1]-a[1];
    const u=dx*(z-a[1])-dz*(x-a[0])+r*Math.hypot(dx,dz),v=dx*(nz-z)-dz*(nx-x);
    if(Math.abs(v)<1e-12){if(u<0)return false;continue;}
    const t=-u/v;if(v>0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;
  }
  return true;
}
// Exact circle sweep against the current oriented vehicle rectangle.
// The radius expansion of a rectangle is two strips and four round
// corners, not a larger square-cornered rectangle. Match the .02 m
// body padding used by sweptBody; keep the broad-phase rejection cheap.
function roundedRectHit(a,b,radius,minX,maxX,minZ,maxZ){
  const [x,z]=a,[nx,nz]=b,dx=nx-x,dz=nz-z,r=radius;
  if(!segmentRect(x,z,nx,nz,{minX:minX-r,maxX:maxX+r,minZ:minZ-r,maxZ:maxZ+r}))return false;
  if(segmentRect(x,z,nx,nz,{minX:minX-r,maxX:maxX+r,minZ,maxZ})||
     segmentRect(x,z,nx,nz,{minX,maxX,minZ:minZ-r,maxZ:maxZ+r}))return true;
  const l2=dx*dx+dz*dz;
  for(const cx of [minX,maxX])for(const cz of [minZ,maxZ]){
    const ax=x-cx,az=z-cz,t=l2?Math.max(0,Math.min(1,-(ax*dx+az*dz)/l2)):0;
    if((ax+t*dx)**2+(az+t*dz)**2<=r*r+1e-12)return true;
  }
  return false;
}
export function walkerHitsVehicle(x,z,nx,nz,pose,profile){
  const local=(x,z)=>[(x-pose.x)*pose.dx+(z-pose.z)*pose.dz,-(x-pose.x)*pose.dz+(z-pose.z)*pose.dx];
  const a=local(x,z),b=local(nx,nz),r=WALK_RADIUS,pad=.02,w=profile.width/2;
  if(!roundedRectHit(a,b,r,-profile.rear-pad,profile.front+pad,-w-pad,w+pad))return false;
  // If a vehicle has stopped with a walker in its *extra* safety margin
  // (but not touching the actual body), permit only strictly separating
  // motion. The distance to a convex box is convex along a segment:
  // a nonnegative initial derivative and increasing final distance mean
  // there is no intervening approach. Never exempt real body contact,
  // entry into the margin from outside, or a non-separating step.
  const separation=([u,v])=>[u-Math.max(-profile.rear,Math.min(profile.front,u)),v-Math.max(-w,Math.min(w,v))];
  const [ax,az]=separation(a),d2=ax*ax+az*az;
  if(d2<=r*r+1e-12)return true;
  const [px,pz]=[a[0]-Math.max(-profile.rear-pad,Math.min(profile.front+pad,a[0])),
    a[1]-Math.max(-w-pad,Math.min(w+pad,a[1]))];
  if(px*px+pz*pz>r*r+1e-12)return true;
  const [bx,bz]=separation(b);
  return !(ax*(b[0]-a[0])+az*(b[1]-a[1])>=0&&bx*bx+bz*bz>d2);
}
