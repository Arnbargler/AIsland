import * as THREE from 'three';
import {BUILDING_MATERIALS,transformPoint} from '../shared/buildings.js';
import {FURNITURE_MATERIALS,FURNITURE_TEXTURES} from '../shared/furniture.js';
import {makeAtlasLoader,atlasMaterial} from './street-view.js';
import {makeWindowView} from './window-view.js';
const loadAtlas=makeAtlasLoader('/buildings/manifest.json','/buildings/building-atlas.png');
const textured=new Set(['wall-brick','cream-stone','shop-floor','grocer-sign',...FURNITURE_TEXTURES]);
const REGION=256;
// A generated 1 km city's block spacing averages about 118 m. Keep
// storefront lettering detailed for a full block, then fade to tile mean.
const readableMaterials=new Map([['grocer-sign',Object.freeze([130,170])]]);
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
// A pitched roof uses only two slope quads and two end triangles.
// Winding is oriented by the intended outward normal before batching.
function polygon(batch,b,points,out,uv){
  const [a,c,d]=points,v=c.map((n,i)=>n-a[i]),w=d.map((n,i)=>n-a[i]);
  let n=[v[1]*w[2]-v[2]*w[1],v[2]*w[0]-v[0]*w[2],v[0]*w[1]-v[1]*w[0]];
  if(n.reduce((sum,x,i)=>sum+x*out[i],0)<0){points=[...points].reverse();n=n.map(x=>-x);}
  const len=Math.hypot(...n);n=n.map(x=>x/len);
  if(points.length===4){quad(batch,b,points,n,uv);return;}
  const base=batch.positions.length/3;
  for(const p of points){const q=transformPoint(b,p[0],p[2]);batch.positions.push(q.x,p[1],q.z);
    batch.normals.push(n[0]*b.right.x+n[2]*b.front.x,n[1],n[0]*b.right.z+n[2]*b.front.z);batch.uv.push(...uv(p));}
  batch.indices.push(base,base+1,base+2);
}
function addPart(batch,b,p){
  const {minX:a,minY:c,minZ:e,maxX:d,maxY:f,maxZ:g}=p;
  if(p.kind==='gable'||p.kind==='gable-end'){
    const mx=(a+d)/2,mz=(e+g)/2,alongZ=p.axis==='z';
    const lowA=alongZ?[[a,c,e],[a,c,g]]:[[a,c,e],[d,c,e]];
    const lowB=alongZ?[[d,c,e],[d,c,g]]:[[a,c,g],[d,c,g]];
    const ridge=alongZ?[[mx,f,e],[mx,f,g]]:[[a,f,mz],[d,f,mz]];
    if(p.kind==='gable'){
      for(const edge of [lowA,lowB])polygon(batch,b,[edge[0],edge[1],ridge[1],ridge[0]],[0,1,0],([x,,z])=>[x,z]);
    }else{
      const i=p.end===1?1:0;
      polygon(batch,b,[lowA[i],lowB[i],ridge[i]],alongZ?[0,0,p.end]:[p.end,0,0],([x,y,z])=>[alongZ?x:z,y]);
    }
    return;
  }
  const front=[[a,c,g],[d,c,g],[d,f,g],[a,f,g]];
  if(p.kind==='sign'){quad(batch,b,front,[0,0,1],([x,y])=>[x-a,y-c]);return;}
  if(p.kind==='top'){quad(batch,b,[[a,f,g],[d,f,g],[d,f,e],[a,f,e]],[0,1,0],([x,,z])=>[x,z]);return;}
  const xy=([x,y])=>[x,y],zy=([,y,z])=>[z,y],xz=([x,,z])=>[x,z];
  quad(batch,b,front,[0,0,1],xy);
  quad(batch,b,[[d,c,e],[a,c,e],[a,f,e],[d,f,e]],[0,0,-1],xy);
  quad(batch,b,[[d,c,g],[d,c,e],[d,f,e],[d,f,g]],[1,0,0],zy);
  quad(batch,b,[[a,c,e],[a,c,g],[a,f,g],[a,f,e]],[-1,0,0],zy);
  quad(batch,b,[[a,f,g],[d,f,g],[d,f,e],[a,f,e]],[0,1,0],xz);
  quad(batch,b,[[a,c,e],[d,c,e],[d,c,g],[a,c,g]],[0,-1,0],xz);
}
export function makeBuildingView(buildings,onStatus=()=>{},atlasLoader=loadAtlas,options={}){
  const group=new THREE.Group(),batches=new Map(),materials=new Map(),roofs=[],furnitureBatches=new Map(),furnitureInstances=new Map();
  let disposed=false;
  function material(id){
    if(!materials.has(id)){
      const m=new THREE.MeshLambertMaterial({color:BUILDING_MATERIALS[id]??FURNITURE_MATERIALS[id]});
      // Analytic siding lines fade at distance; no individual planks/texture.
      if(id==='house-siding'){
        m.onBeforeCompile=shader=>{
          shader.vertexShader='varying float sidingHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsidingHeight = position.y;');
          shader.fragmentShader='varying float sidingHeight;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat board = sidingHeight / 0.18; float footprint = fwidth(board); float seam = 1.0-smoothstep(0.02,0.08+footprint,abs(fract(board+0.5)-0.5)); diffuseColor.rgb *= 1.0-0.16*seam*(1.0-smoothstep(0.1,0.7,footprint));');
        };
        m.customProgramCacheKey=()=> 'house-siding-v1';
      }
      materials.set(id,m);
    }
    return materials.get(id);
  }
  function geometry(batch){
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(batch.positions,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(batch.normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(batch.uv,2));g.setIndex(batch.indices);
    g.computeBoundingSphere();return g;
  }
  const identity={origin:{x:0,z:0},right:{x:1,z:0},front:{x:0,z:1}};
  for(const b of buildings){
    const region=Math.floor(b.origin.x/REGION)+':'+Math.floor(b.origin.z/REGION);
    for(const p of b.parts){
      if(p.material==='glass')continue;
      const key=region+':'+p.material+':'+Number(p.roof);
      if(!batches.has(key))batches.set(key,{id:p.material,roof:p.roof,positions:[],normals:[],uv:[],indices:[]});
      addPart(batches.get(key),b,p);
    }
    for(const f of b.furniture??[]){
      const perMaterial=new Map();
      for(const p of f.parts){
        const key=region+':'+f.model+':'+p.material;
        if(!perMaterial.has(key))perMaterial.set(key,[]);
        perMaterial.get(key).push(p);
      }
      for(const [key,parts] of perMaterial){
        if(!furnitureBatches.has(key)){
          const batch={id:parts[0].material,positions:[],normals:[],uv:[],indices:[],items:[]};
          for(const p of parts)addPart(batch,identity,p);
          furnitureBatches.set(key,batch);
        }
        furnitureBatches.get(key).items.push(f);
      }
    }
  }
  for(const batch of batches.values()){
    const mesh=new THREE.Mesh(geometry(batch),material(batch.id));group.add(mesh);if(batch.roof)roofs.push(mesh);
  }
  // Furniture has separate instance transforms and a stable ID index. The
  // same catalogue can be reused on every lot and eventually updated by the
  // authoritative movable-object state instead of rebuilding the shell.
  const matrix=new THREE.Matrix4();
  for(const batch of furnitureBatches.values()){
    const mesh=new THREE.InstancedMesh(geometry(batch),material(batch.id),batch.items.length);
    batch.items.forEach((f,i)=>{
      matrix.set(f.right.x,0,f.front.x,f.origin.x,0,1,0,0,f.right.z,0,f.front.z,f.origin.z,0,0,0,1);
      mesh.setMatrixAt(i,matrix);
      if(!furnitureInstances.has(f.id))furnitureInstances.set(f.id,[]);
      furnitureInstances.get(f.id).push({mesh,index:i});
    });
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);
  }
  const opaque=group.children.slice(),windows=makeWindowView(buildings,{onStatus:options.onCurtainStatus,loader:options.curtainLoader,regionSize:REGION});
  if(windows.meshes.length)group.add(...windows.meshes);
  if(buildings.length)atlasLoader().then(atlas=>{
    if(disposed)return;for(const [id,m] of materials)if(textured.has(id))atlasMaterial(m,atlas,id,readableMaterials.get(id));onStatus('loaded');
  }).catch(e=>{if(!disposed)onStatus('Building texture fallback: '+e.message);});
  function hideRoofs(hidden){for(const roof of roofs)roof.visible=!hidden;}
  function night(enabled){windows.night(enabled);}
  function dispose(){disposed=true;for(const m of opaque){m.geometry.dispose();if(m.isInstancedMesh)m.dispose();}for(const m of materials.values())m.dispose();windows.dispose();group.removeFromParent();}
  return {group,furnitureInstances,windows,hideRoofs,night,dispose,
    pickWindow:ray=>windows.pick(ray,opaque),setCurtain:windows.set,applyCurtainSnapshot:windows.snapshot};
}
