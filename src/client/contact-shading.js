import {floorIndices,mergeFloorIndices,showThrough} from './cutaway.js';
import * as THREE from 'three';
import {oriented,rect,vertices} from '../shared/planar.js';
import {STOREY_HEIGHT} from '../shared/storeys.js';
import {FLOOR_THICKNESS,elevation} from '../shared/surface-relief.js';

// Static presentation detail. Each distinct furnished floor plan shares a
// single-channel contact mask, even across differently rotated/tinted lots.
// Draw after opaque scenery but before glazing. These meshes never enter the
// shadow, navigation, interaction or furniture instance indexes.
const MARGIN=.62,FADE_START=45,FADE_END=100;
const project=(b,p)=>({x:b.origin.x+b.right.x*p.x+b.front.x*p.z,z:b.origin.z+b.right.z*p.x+b.front.z*p.z});
const dot=(a,b)=>a.x*b.x+a.z*b.z;
function local(b,p){
  const d={x:p.x-b.origin.x,z:p.z-b.origin.z};
  return {x:dot(d,b.right),z:dot(d,b.front)};
}
function floorPlan(b,level){
  const slab=b.parts.find(p=>p.id==='floor');
  if(!slab)return null;
  // Willow's main slab ends behind the recessed shopfront. Include its
  // separate entrance threshold when sizing the mask and lawn apron.
  const threshold=b.parts.find(p=>p.id==='threshold');
  const floor=threshold?{...slab,maxZ:Math.max(slab.maxZ,threshold.maxZ)}:slab;
  const placements=[];
  for(const f of b.furniture??[]){
    if((f.level??0)!==level)continue;
    const p=local(b,f.origin);
    // Catalogue furniture is placed with quarter turns. Strip harmless
    // world-space rotation roundoff before using the local pose as a key.
    placements.push([f.model,Math.round(p.x*10000)/10000,Math.round(p.z*10000)/10000,
      Math.round(dot(f.right,b.right)),Math.round(dot(f.right,b.front))]);
  }
  const key=JSON.stringify([b.recipe,level,placements]);
  return {key,level,floor,placements,b};
}
function bake(plan,data,size,stride,col,row){
  const {b,floor,level,placements}=plan;
  const minX=floor.minX-MARGIN,minZ=floor.minZ-MARGIN;
  const dx=(floor.maxX+MARGIN-minX)/size,dz=(floor.maxZ+MARGIN-minZ)/size;
  const ix=col*size,iz=row*size;
  // A compact, continuous falloff at each rectangular support. Take the
  // strongest coverage so overlapping cabinet parts can't blacken a room.
  function stamp(a,c,d,e,radius,power,furniture=false){
    const left=Math.max(0,Math.floor((a-radius-minX)/dx)),right=Math.min(size-1,Math.ceil((d+radius-minX)/dx));
    const back=Math.max(0,Math.floor((c-radius-minZ)/dz)),front=Math.min(size-1,Math.ceil((e+radius-minZ)/dz));
    for(let j=back;j<=front;j++){
      const z=minZ+(j+.5)*dz,v=Math.max(0,c-z,z-e);
      if(furniture&&(z<floor.minZ||z>floor.maxZ))continue;
      for(let i=left;i<=right;i++){
        const x=minX+(i+.5)*dx,u=Math.max(0,a-x,x-d);
        if(furniture&&(x<floor.minX||x>floor.maxX))continue;
        const t=1-Math.sqrt(u*u+v*v)/radius;
        if(t<=0)continue;
        const address=(iz+j)*stride+ix+i;
        data[address]=Math.max(data[address],Math.round(255*power*t*t));
      }
    }
  }
  const y=level*STOREY_HEIGHT+FLOOR_THICKNESS;
  for(const p of b.parts){
    if(!p.solid||p.material==='glass'||p.minY>y+.06||p.maxY<y+.08||(p.level??0)!==level)continue;
    stamp(p.minX,p.minZ,p.maxX,p.maxZ,.35,.36);
  }
  let count=0;
  for(const f of b.furniture??[]){
    if((f.level??0)!==level)continue;
    const [,x,z,rx,rz]=placements[count++];
    for(const p of f.parts){
      if(p.minY>.8||p.kind==='decal')continue;
      const x0=x+rx*p.minX-rz*p.minZ,x1=x+rx*p.maxX-rz*p.maxZ;
      const z0=z+rz*p.minX+rx*p.minZ,z1=z+rz*p.maxX+rx*p.maxZ;
      const width=Math.min(p.maxX-p.minX,p.maxZ-p.minZ);
      const lift=Math.max(0,p.minY-FLOOR_THICKNESS);
      // Feet and plinths make a compact dark contact, raised seats and
      // tabletops leave a broader, much lighter penumbra underneath.
      const radius=.14+Math.min(.18,width*.55)+lift*.24;
      stamp(Math.min(x0,x1),Math.min(z0,z1),Math.max(x0,x1),Math.max(z0,z1),radius,.43/(1+lift*7),true);
    }
  }
  return {minX,minZ,dx,dz,ix,iz};
}

// Adjacent facade pieces and wall panels share one strip at each junction.
// The edge follows the actual opening, so a door has no dark stripe across it.
function wallBands(plan){
  const {b,level,floor}=plan,base=level*STOREY_HEIGHT;
  const head=base+(floor.ceilingHeight??b.parts.find(p=>p.id==='roof-slab')?.minY??STOREY_HEIGHT);
  const rows=new Map();
  function add(p,axis,side,y,height,alpha){
    const onX=axis==='x',edge=onX?(side>0?p.maxX:p.minX):(side>0?p.maxZ:p.minZ);
    const key=[onX,edge,side,y,height,alpha].join(',');
    let row=rows.get(key);
    if(!row)rows.set(key,row={onX,edge,side,y,height,alpha,spans:[]});
    row.spans.push(onX?[p.minZ,p.maxZ]:[p.minX,p.maxX]);
  }
  for(const p of b.parts){
    if((p.level??0)!==level||p.kind!=='box'||p.material==='glass'||p.stair||p.roof)continue;
    if(!p.wallSide&&!(p.solid&&p.maxY-p.minY>.28))continue;
    const axis=p.wallSide?(p.wallSide==='left'||p.wallSide==='right'?'x':'z'):p.maxX-p.minX<p.maxZ-p.minZ?'x':'z';
    const out=p.wallSide==='front'||p.wallSide==='right'?1:-1;
    for(const side of [-1,1]){
      const outside=p.wallSide&&side===out;
      if(p.minY<=base+.03&&p.maxY>=base+.28&&(!outside||!level))
        add(p,axis,side,base+FLOOR_THICKNESS,outside?.35:.25,outside?.29:.19);
      if(Math.abs(p.maxY-head)<.01&&p.minY<head-.15&&(!outside||level===(b.storeys??1)-1))
        add(p,axis,side,head,-Math.min(head-p.minY,outside?.39:.23),outside?.23:.15);
      if(outside&&p.insideSill)add(p,axis,side,p.maxY,-.24,.24);
    }
  }
  const bands=[];
  for(const row of rows.values()){
    let previous;
    for(const [a,d] of row.spans.sort((s,t)=>s[0]-t[0])){
      if(previous&&a<=previous.end+1e-6)previous.end=Math.max(previous.end,d);
      else{previous={...row,start:a,end:d};bands.push(previous);}
    }
  }
  return bands;
}
export function makeContactShading(buildings,{baseY=0,relief}={}){
  const group=new THREE.Group(),layouts=new Map(),copies=[],regions=new Map();
  group.name='building-contact-shading';
  let furniture=0;
  for(const b of buildings)for(let level=0;level<(b.storeys??1);level++){
    const next=floorPlan(b,level);if(!next)continue;
    furniture+=next.placements.length;
    if(!layouts.has(next.key))layouts.set(next.key,next);
    copies.push({b,plan:layouts.get(next.key)});
  }
  // Manual maps may have many unique edited placements. Keep the texture
  // within a 2048-square budget even when no two floor plans match.
  const layoutCount=layouts.size,buildingCount=buildings.length;
  const cols=Math.max(1,Math.ceil(Math.sqrt(layoutCount))),rows=Math.max(1,Math.ceil(layoutCount/cols));
  const size=layoutCount?Math.min(192,Math.floor(2048/cols)):1,width=cols*size,height=rows*size;
  const data=new Uint8Array(width*height);
  let n=0;
  for(const plan of layouts.values()){
    plan.tile=bake(plan,data,size,width,n%cols,Math.floor(n/cols));
    plan.bands=wallBands(plan);n++;
  }
  const mask=new THREE.DataTexture(data,width,height,THREE.RedFormat);
  mask.minFilter=mask.magFilter=THREE.LinearFilter;mask.needsUpdate=true;
  const intensity={value:.8};
  const material=new THREE.ShaderMaterial({
    uniforms:{contactMap:{value:mask},strength:intensity},transparent:true,depthWrite:false,toneMapped:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`
      varying vec2 vContact;
      varying float vFade;
      void main(){
        vec4 view=modelViewMatrix*vec4(position,1.0);
        gl_Position=projectionMatrix*view;
        vContact=uv;
        vFade=1.0-smoothstep(${FADE_START}.0,${FADE_END}.0,length(view.xyz));
      }`,
    fragmentShader:`
      uniform sampler2D contactMap;
      uniform float strength;
      varying vec2 vContact;
      varying float vFade;
      void main(){
        if(vFade<=0.0)discard;
        float opacity=vContact.x<0.0?vContact.y*vContact.y:texture2D(contactMap,vContact).r;
        gl_FragColor=vec4(0.0,0.0,0.0,opacity*strength*vFade);
      }`
  });
  for(const {b,plan} of copies){
    const key=Math.floor(b.origin.x/128)+':'+Math.floor(b.origin.z/128);
    let batch=regions.get(key);
    if(!batch)regions.set(key,batch={positions:[],uv:[],layers:[]});
    const {positions,uv}=batch,{tile,level,floor}=plan,indices=floorIndices(batch.layers,level);
    function surface(points,heightAt){
      const start=positions.length/3;
      for(const p of points){
        const {x,z}=local(b,p);
        positions.push(p.x,heightAt(p),p.z);
        uv.push((tile.ix+(x-tile.minX)/tile.dx)/width,(tile.iz+(z-tile.minZ)/tile.dz)/height);
      }
      for(let i=1;i<points.length-1;i++)indices.push(start,start+i+1,start+i);
    }
    for(const slab of b.parts)if((slab.id==='floor'||slab.slab||slab.id==='threshold')&&(slab.level??0)===level)
      surface(vertices(slab).map(p=>project(b,p)),()=>slab.maxY);
    if(!level&&relief){
      // Clip to actual local paving/lawn/ramp triangles. Skip the relief's
      // solid foundation top (the floor slab already receives contact).
      const rim=oriented(b.origin,b.right,b.front,rect(floor.minX-.42,floor.minZ-.42,floor.maxX+.42,floor.maxZ+.42));
      for(const patch of relief.clipRect(rim))if(!patch.walkOffset)
        surface(patch.points,p=>elevation(patch,p.x,p.z)-baseY);
    }
    for(const {onX,edge,side,start,end,y,height,alpha} of plan.bands){
      const at=t=>project(b,onX?{x:edge,z:t}:{x:t,z:edge});
      const a=at(start),d=at(end),i=positions.length/3;
      positions.push(a.x,y,a.z,d.x,y,d.z,d.x,y+height,d.z,a.x,y+height,a.z);
      const value=Math.sqrt(alpha);
      uv.push(-1,value,-1,value,-1,0,-1,0);
      if((onX?-1:1)*side*height>0)indices.push(i,i+1,i+2,i,i+2,i+3);
      else indices.push(i,i+2,i+1,i,i+3,i+2);
    }
  }
  for(const batch of regions.values()){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(batch.positions,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(batch.uv,2));
    const {indices,counts}=mergeFloorIndices(batch.layers);
    g.setIndex(indices);g.computeBoundingSphere();
    const m=new THREE.Mesh(g,material);m.renderOrder=-100;m.userData.floorCounts=counts;
    m.raycast=()=>{};group.add(m);
  }
  function showStoreysThrough(level){for(const m of group.children)showThrough(m,level);}
  const eye=new THREE.Vector3();
  function updateVisibility(position){
    if(!group.visible)return;
    // The building group includes the world's floor height. Stay in the
    // same local frame as the static bounding spheres, without allocations.
    group.worldToLocal(eye.copy(position));
    for(const m of group.children){
      const {center,radius}=m.geometry.boundingSphere;
      m.visible=center.distanceToSquared(eye)<(FADE_END+radius)**2;
    }
  }
  function setStrength(value){
    intensity.value=Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
    group.visible=intensity.value>0;
  }
  function stats(){
    let triangles=0,batches=0;
    if(group.visible)for(const m of group.children)if(m.visible){
      batches++;
      triangles+=Math.min(m.geometry.drawRange.count,m.geometry.index.count)/3;
    }
    return {strength:intensity.value,buildings:buildingCount,layouts:layoutCount,furniture,triangles,
      batches,totalBatches:group.children.length,atlasBytes:data.byteLength,fadeStart:FADE_START,fadeEnd:FADE_END};
  }
  function dispose(){for(const m of group.children)m.geometry.dispose();material.dispose();mask.dispose();group.removeFromParent();}
  return {group,showStoreysThrough,setStrength,updateVisibility,stats,dispose};
}
