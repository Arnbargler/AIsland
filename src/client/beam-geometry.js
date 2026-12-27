// Two soft low beams share one draw. Clip parallel strips of the diverging
// footprint against real vehicle and building outlines, independent of
// camera orientation, network ordering and the static street light index.
import * as THREE from 'three';
import {VEHICLE_PROFILES} from '../shared/mobility.js';
import {MAX_SNAPSHOT_VEHICLES} from '../shared/protocol.js';
import {lampLayout} from './vehicle-lamps.js';

export const BEAM_BASE=.34,BEAM_SPREAD=.135;
const RAYS=17,STRIDE=9,CELL=12,NEAR=60,FAR=100;
const profiles=[null,VEHICLE_PROFILES.car,VEHICLE_PROFILES.bus];
const key=(x,z)=>x*65536+z;

// Use the first edge as the local X direction for a rotated rectangle.
// Axis-aligned bounds are stored without corners in the shared compiler.
function shell(b){
  const {minX,minZ,maxX,maxZ,points}=b.bounds;
  let dx=1,dz=0,hx=(maxX-minX)*.5,hz=(maxZ-minZ)*.5;
  if(points){
    const [p,q,r]=points;
    hx=Math.hypot(q.x-p.x,q.z-p.z)*.5;hz=Math.hypot(r.x-q.x,r.z-q.z)*.5;
    dx=(q.x-p.x)/(2*hx);dz=(q.z-p.z)/(2*hx);
  }
  return {x:(minX+maxX)*.5,z:(minZ+maxZ)*.5,dx,dz,hx,hz,pad:.36};
}

// Ray in the blocker's local frame, parameterized by forward metres along
// the headlamp axis. Let the illuminated face sit slightly inside the mask
// so bilinear filtering doesn't turn the point of impact dark.
function stop(x,z,dx,dz,b,limit){
  let near=0,far=limit;
  if(Math.abs(dx)<1e-8){if(Math.abs(x)>b.hx)return limit;}
  else{
    const a=(-b.hx-x)/dx,c=(b.hx-x)/dx;
    near=Math.max(near,Math.min(a,c));far=Math.min(far,Math.max(a,c));
    if(near>far)return limit;
  }
  if(Math.abs(dz)<1e-8){if(Math.abs(z)>b.hz)return limit;}
  else{
    const a=(-b.hz-z)/dz,c=(b.hz-z)/dz;
    near=Math.max(near,Math.min(a,c));far=Math.min(far,Math.max(a,c));
    if(near>far)return limit;
  }
  return Math.min(limit,near+b.pad);
}

export function makeBeamGeometry(buildings=[],capacity=MAX_SNAPSHOT_VEHICLES){
  const geometry=new THREE.BufferGeometry(),n=4*RAYS*capacity;
  const index=n>65535?new Uint32Array(12*(RAYS-1)*capacity):new Uint16Array(12*(RAYS-1)*capacity);
  for(let i=0,k=0;i<n;i+=RAYS*2)for(let j=i;j<i+(RAYS-1)*2;j+=2){
    index[k++]=j;index[k++]=j+1;index[k++]=j+2;
    index[k++]=j+2;index[k++]=j+1;index[k++]=j+3;
  }
  geometry.setIndex(new THREE.BufferAttribute(index,1));
  const data=new Float32Array(n*STRIDE);
  const buffer=new THREE.InterleavedBuffer(data,STRIDE).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(buffer,3,0));
  geometry.setAttribute('beam',new THREE.InterleavedBufferAttribute(buffer,4,3));
  geometry.setAttribute('axis',new THREE.InterleavedBufferAttribute(buffer,2,7));
  geometry.setDrawRange(0,0);

  // Each blocker has exactly one bucket by centre. Expand queries by the
  // largest radius. Static entries survive between frames. Dynamic entries
  // use pooled objects and only the current frame's prefix is active.
  const bins=new Map(),vehicles=[],ends=new Float32Array(2*RAYS);
  let frame=0,radius=0;
  for(const p of Object.values(VEHICLE_PROFILES))radius=Math.max(radius,Math.hypot(p.front+p.rear,p.width)/2);
  function insert(b){
    const id=key(Math.floor(b.x/CELL),Math.floor(b.z/CELL));
    let bin=bins.get(id);
    if(!bin){bin={boxes:[],fixed:0,frame:0,count:0};bins.set(id,bin);}
    if(bin.frame!==frame){bin.count=bin.fixed;bin.frame=frame;}
    bin.boxes[bin.count++]=b;
    if(!frame)bin.fixed=bin.count;
  }
  for(const b of buildings){
    const box=shell(b);radius=Math.max(radius,Math.hypot(box.hx,box.hz));insert(box);
  }
  function indexFleet(poses,focus,range){
    for(let i=0;i<poses.length;i++){
      const p=poses[i],x=p.x-focus.x,z=p.z-focus.z;
      // Include unlit vehicles and cars just outside the projection LOD.
      if(x*x+z*z>(FAR+range+12)**2)continue;
      const v=profiles[p.type],c=(v.front-v.rear)*.5;
      const b=vehicles[i]??(vehicles[i]={pad:.24});
      b.id=p.id;b.dx=Math.cos(p.heading);b.dz=Math.sin(p.heading);
      b.x=p.x+b.dx*c;b.z=p.z+b.dz*c;
      b.hx=(v.front+v.rear)*.5;b.hz=v.width*.5;
      insert(b);
    }
  }

  let projectedVehicles=0,blockedBeams=0,beamCandidates=0,cursor=0;
  function obstruct(id,x,z,dx,dz,gap,range){
    const reach=gap+BEAM_BASE+BEAM_SPREAD*range;
    const ex=x+dx*range,ez=z+dz*range,px=radius+Math.abs(dz)*reach,pz=radius+Math.abs(dx)*reach;
    const x0=Math.floor((Math.min(x,ex)-px)/CELL),x1=Math.floor((Math.max(x,ex)+px)/CELL);
    const z0=Math.floor((Math.min(z,ez)-pz)/CELL),z1=Math.floor((Math.max(z,ez)+pz)/CELL);
    for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
      const bin=bins.get(key(i,j));if(!bin)continue;
      const count=bin.frame===frame?bin.count:bin.fixed;
      for(let k=0;k<count;k++){
        const b=bin.boxes[k];if(b.id===id)continue;
        const rx=x-b.x,rz=z-b.z,cos=dx*b.dx+dz*b.dz,sin=dx*b.dz-dz*b.dx;
        const along=-(rx*dx+rz*dz),across=rx*dz-rz*dx;
        const length=Math.abs(cos)*b.hx+Math.abs(sin)*b.hz;
        const width=Math.abs(sin)*b.hx+Math.abs(cos)*b.hz;
        if(along+length<0||along-length>=range||Math.abs(across)>width+reach)continue;
        beamCandidates++;
        const bx=rx*b.dx+rz*b.dz,bz=rz*b.dx-rx*b.dz;
        for(let ray=0;ray<2*RAYS;ray++){
          if(ends[ray]<=along-length)continue;
          const t=2*(ray%RAYS)/(RAYS-1)-1;
          const side=(ray<RAYS?-gap:gap)+t*BEAM_BASE,slope=t*BEAM_SPREAD;
          ends[ray]=stop(bx+side*sin,bz+side*cos,cos+slope*sin,-sin+slope*cos,b,ends[ray]);
        }
      }
    }
  }

  function vertex(x,z,dx,dz,d,offset,power,limit){
    data[cursor++]=x+dx*d-dz*offset;data[cursor++]=0;data[cursor++]=z+dz*d+dx*offset;
    data[cursor++]=d;data[cursor++]=offset;data[cursor++]=power;data[cursor++]=limit;
    data[cursor++]=dx;data[cursor++]=dz;
  }
  function update(poses,eye,focus,settings){
    projectedVehicles=blockedBeams=beamCandidates=cursor=0;
    geometry.setDrawRange(0,0);
    if(settings.mode!=='full'||!poses.length)return;
    if(poses.length>capacity)throw Error('Fleet exceeds beam geometry capacity');
    frame++;
    const range=settings.range;
    let indexed=false;
    for(const p of poses){
      if(!p.power)continue;
      const dx=Math.cos(p.heading),dz=Math.sin(p.heading),{front,halfGap}=lampLayout(p.type);
      const x=p.x+dx*front,z=p.z+dz*front;
      const target=(x-focus.x)**2+(z-focus.z)**2;
      // Keep the orbit target lit from high above. In first person the
      // camera and its local map centre coincide.
      const d2=Math.min(target,(x-eye.x)**2+eye.y**2+(z-eye.z)**2);
      if(d2>=FAR*FAR||target>(FAR+range+2)**2)continue;
      const power=p.power*(1-THREE.MathUtils.smoothstep(Math.sqrt(d2),NEAR,FAR));
      ends.fill(range);
      if(settings.obstruction){
        if(!indexed){indexFleet(poses,focus,range);indexed=true;}
        obstruct(p.id,x,z,dx,dz,halfGap,range);
      }
      projectedVehicles++;
      for(let side=0;side<2;side++){
        const shift=side?halfGap:-halfGap,lx=x-dz*shift,lz=z+dx*shift;
        let blocked=false;
        for(let i=0;i<RAYS;i++){
          const t=2*i/(RAYS-1)-1,limit=ends[side*RAYS+i];
          if(limit<range)blocked=true;
          vertex(lx,lz,dx,dz,0,t*BEAM_BASE,power,limit);
          vertex(lx,lz,dx,dz,limit,t*(BEAM_BASE+BEAM_SPREAD*limit),power,limit);
        }
        if(blocked)blockedBeams++;
      }
    }
    if(!cursor)return;
    geometry.setDrawRange(0,projectedVehicles*12*(RAYS-1));
    buffer.clearUpdateRanges();buffer.addUpdateRange(0,cursor);buffer.needsUpdate=true;
  }
  function stats(){
    return {projectedVehicles,projectedBeams:2*projectedVehicles,blockedBeams,
      beamTriangles:geometry.drawRange.count/3,beamCandidates,beamBytes:data.byteLength+index.byteLength,
      beamUploadBytes:cursor*4};
  }
  return {geometry,update,stats,dispose:()=>geometry.dispose()};
}
