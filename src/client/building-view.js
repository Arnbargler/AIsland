import * as THREE from 'three';
import {BUILDING_MATERIALS,transformPoint} from '../shared/buildings.js';
import {makeAtlasLoader,atlasMaterial} from './street-view.js';
const loadAtlas=makeAtlasLoader('/buildings/manifest.json','/buildings/building-atlas.png');
const textured=new Set(['wall-brick','cream-stone','shop-floor','grocer-sign']);
const REGION=256;
// Static, indexed box/plane batches by material and geographic region.
// No individual brick, letter, window or per-building mesh object.
function quad(batch,b,points,normal,uv){
  const base=batch.positions.length/3;
  for(let i=0;i<4;i++){
    const [x,y,z]=points[i],p=transformPoint(b,x,z);
    batch.positions.push(p.x,y,p.z);
    batch.normals.push(normal[0]*b.right.x+normal[2]*b.front.x,normal[1],normal[0]*b.right.z+normal[2]*b.front.z);
    batch.uv.push(...uv(points[i]));
  }
  batch.indices.push(base,base+1,base+2,base,base+2,base+3);
}
function addPart(batch,b,p){
  const {minX:a,minY:c,minZ:e,maxX:d,maxY:f,maxZ:g}=p;
  const front=[[a,c,g],[d,c,g],[d,f,g],[a,f,g]];
  if(p.kind==='sign'){quad(batch,b,front,[0,0,1],([x,y])=>[x-a,y-c]);return;}
  const xy=([x,y])=>[x,y],zy=([,y,z])=>[z,y],xz=([x,,z])=>[x,z];
  quad(batch,b,front,[0,0,1],xy);
  quad(batch,b,[[d,c,e],[a,c,e],[a,f,e],[d,f,e]],[0,0,-1],xy);
  quad(batch,b,[[d,c,g],[d,c,e],[d,f,e],[d,f,g]],[1,0,0],zy);
  quad(batch,b,[[a,c,e],[a,c,g],[a,f,g],[a,f,e]],[-1,0,0],zy);
  quad(batch,b,[[a,f,g],[d,f,g],[d,f,e],[a,f,e]],[0,1,0],xz);
  quad(batch,b,[[a,c,e],[d,c,e],[d,c,g],[a,c,g]],[0,-1,0],xz);
}
export function makeBuildingView(buildings,onStatus=()=>{},atlasLoader=loadAtlas){
  const group=new THREE.Group(),batches=new Map(),materials=new Map(),roofs=[];
  let disposed=false;
  for(const b of buildings){
    const region=Math.floor(b.origin.x/REGION)+':'+Math.floor(b.origin.z/REGION);
    for(const p of b.parts){
      const key=region+':'+p.material+':'+Number(p.roof);
      if(!batches.has(key))batches.set(key,{id:p.material,roof:p.roof,positions:[],normals:[],uv:[],indices:[]});
      addPart(batches.get(key),b,p);
    }
  }
  for(const batch of batches.values()){
    if(!materials.has(batch.id))materials.set(batch.id,new THREE.MeshLambertMaterial({color:BUILDING_MATERIALS[batch.id]}));
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(batch.positions,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(batch.normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(batch.uv,2));g.setIndex(batch.indices);
    g.computeBoundingSphere();const mesh=new THREE.Mesh(g,materials.get(batch.id));group.add(mesh);if(batch.roof)roofs.push(mesh);
  }
  if(buildings.length)atlasLoader().then(atlas=>{
    if(disposed)return;for(const [id,m] of materials)if(textured.has(id))atlasMaterial(m,atlas,id);onStatus('loaded');
  }).catch(e=>{if(!disposed)onStatus('Building texture fallback: '+e.message);});
  function hideRoofs(hidden){for(const roof of roofs)roof.visible=!hidden;}
  function night(enabled){
    // Cheap local-preview emissive glazing; no additional lights or shadows.
    const m=materials.get('glass');if(m){m.emissive.set(0xe6bc79);m.emissiveIntensity=enabled?.26:0;}
  }
  function dispose(){disposed=true;for(const m of group.children)m.geometry.dispose();for(const m of materials.values())m.dispose();group.removeFromParent();}
  return {group,hideRoofs,night,dispose};
}
