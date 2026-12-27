import * as THREE from 'three';
import {SURFACE_HEIGHT} from '../shared/surface-relief.js';
import {plantGeometry} from './garden-plants.js';

const CELL=96;
const cedar=[0xa66942,0xb57a4e,0xbc8053,0xa96e48];
const finishes={
  cedar:[0x835035,...cedar],
  cream:[0xbbaa90,0xf3ead5,0xece1c7,0xf5edd9,0xf1e5cc],
  walnut:[0x563827,0x775240,0x906047,0x814a39,0x8b5b44],
  sage:[0x436052,0x74957b,0x7b9983,0x88a88b,0x7b9c7c],
  blue:[0x325461,0x56838d,0x50808d,0x628d9b,0x5b8897]
};
const limestone=[0xdbc6a1,0xd2ba99,0xe2caa5,0xd4c2a3];

// All the detail stays inside the compiled rectangle. Rotate the whole
// screen, including its two end posts, when it runs along a side boundary.
function hardscape(item,box){
  const {kind,width:w,depth:d,height:h}=item;
  if(kind==='screen'){
    const length=Math.max(w,d),bays=Math.ceil(length/2.05),step=(length-.12)/bays;
    const [post,...boards]=finishes[item.finish];
    for(let i=0;i<=bays;i++)box(-length/2+.06+i*step,h/2,0,.12,h,.14,post);
    if(item.style==='slats'){
      for(let i=0;i<8;i++)box(0,.14+i*.164,0,length-.18,.148,.068,boards[i%4]);
      box(0,h-.074,0,length-.04,.068,.118,boards[1]);
    }else if(item.style==='rails'){
      for(let i=0;i<3;i++)box(0,.22+i*.36,0,length-.18,.132,.09,boards[i]);
    }else{
      for(const y of [.15,.96])box(0,y,0,length-.18,.09,.1,boards[0]);
      const run=step-.14,rise=.71;
      for(let i=0;i<bays;i++)for(const sign of [-1,1]){
        box((i+.5-bays/2)*step,.555,sign*.021,Math.hypot(run,rise),.076,.04,boards[2],sign*Math.atan2(rise,run));
      }
    }
  }else if(kind==='bench'||kind==='chair'){
    const [frame,...boards]=finishes[item.finish];
    for(const side of [-1,1]){
      const x=side*(w/2-.046);
      box(x,h/2,.245,.075,h,.08,frame);
      box(x,.30,-.225,.075,.60,.08,frame);
      box(x,.62,0,.092,.05,.58,boards[2]);
      box(x,.39,0,.07,.08,.52,frame);
    }
    for(let i=0;i<3;i++)box(0,.56+i*.131,.24,w-.14,.115,.052,boards[i]);
    if(kind==='bench'){
      for(let i=0;i<4;i++)box(0,.45,-.22+i*.12,w-.06,.05,.11,boards[i]);
    }else{
      box(0,.425,-.035,w-.07,.05,.49,frame);
      box(0,.481,-.035,w-.164,.075,.48,0xf3c17c);
    }
  }else if(kind==='trough'){
    box(0,h/2,0,w-.04,h-.06,d-.04,0x5d412a);
    for(let i=0;i<3;i++)box(0,.10+i*.108,0,w,.10,d,cedar[i]);
    box(0,h-.026,0,w-.075,.048,d-.075,0x50322a);
    for(const side of [-1,1]){
      box(0,h-.024,side*(d-.05)/2,w,.048,.05,0x985430);
      box(side*(w-.05)/2,h-.024,0,.05,.048,d-.10,0x985430);
    }
  }else if(kind==='mulch'){
    box(0,h/2,0,w,h,d,0x654632);
    for(const side of [-1,1]){
      box(0,h,side*(d-.044)/2,w,.04,.044,0xa67954);
      box(side*(w-.044)/2,h,0,.044,.04,d-.088,0xa67954);
    }
  }else if(kind==='step'){
    box(0,h/2,0,w,h,d,limestone[1]);
  }else{
    const deck=kind==='deck',cols=deck?1:Math.round(w/.75),rows=Math.round(d/(deck ? .23 : .65));
    box(0,.012,0,w,.024,d,deck?0x5b3926:0x897461);
    const dx=w/cols,dz=d/rows;
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      box((i+.5)*dx-w/2,.024+(h-.024)/2,(j+.5)*dz-d/2,dx-.012,h-.024,dz-.012,
        deck?cedar[j%4]:limestone[(i+3*j)%4]);
    }
  }
}

// One opaque draw per occupied cell, including the foliage. Pack normals
// and colours once at world install. No per-frame traversal of plants.
function merge(parts,material){
  let vertices=0,indices=0;
  for(const {geometry:g} of parts){
    vertices+=g.attributes.position.count;
    indices+=g.index?.count??g.attributes.position.count;
  }
  const xyz=new Float32Array(vertices*3),normal=new Int8Array(vertices*3),rgb=new Uint8Array(vertices*3);
  const index=vertices>65535?new Uint32Array(indices):new Uint16Array(indices);
  const v=new THREE.Vector3(),n=new THREE.Matrix3(),colour=new THREE.Color();
  let at=0,next=0;
  for(const {geometry:g,transform,tint} of parts){
    const {position:p,normal:a,color:c}=g.attributes;
    n.getNormalMatrix(transform);
    if(!c)colour.setHex(tint);
    for(let i=0;i<(g.index?.count??p.count);i++)index[next++]=at+(g.index?g.index.array[i]:i);
    for(let i=0;i<p.count;i++,at++){
      v.fromBufferAttribute(p,i).applyMatrix4(transform).toArray(xyz,at*3);
      v.fromBufferAttribute(a,i).applyNormalMatrix(n).multiplyScalar(127).round().toArray(normal,at*3);
      if(c)colour.fromBufferAttribute(c,i);
      rgb[at*3]=Math.round(255*Math.min(1,colour.r));
      rgb[at*3+1]=Math.round(255*Math.min(1,colour.g));
      rgb[at*3+2]=Math.round(255*Math.min(1,colour.b));
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  g.setAttribute('normal',new THREE.BufferAttribute(normal,3,true));
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3,true));
  g.setIndex(new THREE.BufferAttribute(index,1));
  g.computeBoundingSphere();
  return new THREE.Mesh(g,material);
}

export function backyardMeshes(buildings){
  const cells=new Map(),plants=new Map(),scale=new THREE.Vector3();
  const cube=new THREE.BoxGeometry();
  for(const {yard,front} of buildings){
    if(!yard?.items.length)continue;
    const key=Math.floor(yard.center.x/CELL)+','+Math.floor(yard.center.z/CELL);
    if(!cells.has(key))cells.set(key,[]);
    const parts=cells.get(key),angle=Math.atan2(front.x,front.z);
    for(const item of yard.items){
      const {kind,variant,width,height,depth}=item;
      const side=kind==='screen'&&depth>width;
      const base=new THREE.Matrix4().makeRotationY(angle+(side?Math.PI/2:item.yaw??0))
        .setPosition(item.x,SURFACE_HEIGHT.grass+(item.base??0),item.z);
      if(variant!==undefined){
        const id=kind+variant;
        if(!plants.has(id))plants.set(id,plantGeometry(kind,variant));
        parts.push({geometry:plants.get(id),transform:base.scale(scale.set(width,height,depth))});
      }else hardscape(item,(x,y,z,w,h,d,tint,tilt=0)=>{
        const transform=new THREE.Matrix4().makeRotationZ(tilt).setPosition(x,y,z).scale(scale.set(w,h,d)).premultiply(base);
        parts.push({geometry:cube,transform,tint});
      });
    }
  }
  if(!cells.size)return [];
  const material=new THREE.MeshLambertMaterial({name:'backyards',vertexColors:true});
  return Array.from(cells.values(),parts=>merge(parts,material));
}
