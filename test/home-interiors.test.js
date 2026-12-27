import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {compileWorld} from '../src/shared/world.js';
import {generateWorld} from './legacy-homes.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {HOME_ROOMS,INTERIOR_SURFACES,INTERIOR_FINISHES,compileRoomFinishes} from '../src/shared/home-interiors.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {emitHomeInteriorFaces,emitHomeCeiling,isInteriorMaterial} from '../src/client/home-interior-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {buildInteriorTextures} from '../tools/interior-textures.js';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
const config={...DEFAULT_CONFIG,count:10,layout:'streets',homes:4,shops:2,cars:0,buses:0};
const world=generateWorld(config),buildings=compileWorld(world).streetGeometry.buildings;
const homes=buildings.filter(b=>b.kind==='home'),never=()=>new Promise(()=>{});
test('interior atlas is original deterministic shared padded tile data',()=>{
  const t=buildInteriorTextures();assert.deepEqual(t.manifest.materials.map(m=>m.id),Object.keys(INTERIOR_SURFACES));
  assert.equal(t.atlas.image.width,576);assert.equal(t.atlas.image.height,576);
  for(const [name,bytes] of t.files){
    const actual=readFileSync(new URL('../assets/textures/interiors/'+name,import.meta.url));
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(actual),t.atlas.image,name);else assert.equal(actual.toString(),bytes);
  }
  for(const m of t.manifest.materials){
    const {x,y,width:w,height:h}=m.atlasRegionPx,{data,width}=t.atlas.image;
    const pix=(a,b)=>data.subarray(3*(b*width+a),3*(b*width+a)+3);
    assert.deepEqual(pix(x-1,y),pix(x+w-1,y));assert.deepEqual(pix(x,y-1),pix(x,y+h-1));
  }
});
test('room zones cover each original floor exactly and room finishes are stable independently of shell and curtain choices',()=>{
  const area=r=>(r.maxX-r.minX)*(r.maxZ-r.minZ);
  assert.ok(Math.abs(HOME_ROOMS.reduce((a,r)=>a+area(r),0)-84)<1e-7);
  for(const a of HOME_ROOMS)for(const b of HOME_ROOMS)if(a!==b)assert.ok(Math.min(a.maxX,b.maxX)<=Math.max(a.minX,b.minX)||Math.min(a.maxZ,b.maxZ)<=Math.max(a.minZ,b.minZ));
  for(const b of homes){
    assert.deepEqual(b.appearance.rooms,compileRoomFinishes(b,42));
    assert.deepEqual(Object.keys(b.appearance.rooms),HOME_ROOMS.map(r=>r.id));
    for(const f of Object.values(b.appearance.rooms))for(const role of ['wall','floor'])assert.equal(INTERIOR_FINISHES[f[role]].role,role);
  }
  const b=homes[0],finishes=Array.from({length:120},(_,i)=>compileRoomFinishes(b,i));
  assert.ok(new Set(finishes.map(f=>f.living.wall)).size>=8);
  assert.ok(new Set(finishes.map(f=>f.bath.floor)).size>=3);
  const edited=structuredClone(world),p=edited.streets.buildings.find(p=>p.id===b.id);
  p.appearance={shell:{roof:'roof-grey'},rooms:{living:{wall:'wood-paneling',floor:'hardwood'},bath:{floor:'ceramic-tile'}}};
  const after=compileWorld(edited).streetGeometry.buildings.find(h=>h.id===b.id);
  assert.deepEqual(after.appearance.rooms,{...b.appearance.rooms,living:{wall:'wood-paneling',floor:'hardwood'},bath:{...b.appearance.rooms.bath,floor:'ceramic-tile'}});
  assert.deepEqual(compileWorld(JSON.parse(JSON.stringify(edited))).streetGeometry.buildings.find(h=>h.id===b.id),after);
  for(const key of ['walls','navigation','bounds','parking','furniture','slots','parts','windows'])assert.deepEqual(after[key],b[key],key);
  for(const rooms of [null,{unknown:{wall:'plaster-white'}},{living:{wall:'hardwood'}},{living:{floor:'plaster-white'}},{living:{ceiling:'plaster-white'}},{living:null}]){
    p.appearance={rooms};assert.throws(()=>compileWorld(edited),/Invalid building appearance/);
  }
});
test('existing home faces are partitioned into outward shell and inward room materials, with room-zoned under-roof ceiling',()=>{
  for(const b of homes){
    const original=JSON.stringify(b),parts=homeAppearance(b),faces=[];
    const emit=(p,points,n)=>faces.push({p,points,n});
    for(const p of parts.filter(p=>p.wallSide)){
      faces.length=0;assert.ok(emitHomeInteriorFaces(b,p,emit));
      const out={front:[0,0,1],back:[0,0,-1],left:[-1,0,0],right:[1,0,0]}[p.wallSide],inward=out.map(n=>-n);
      const matches=(a,c)=>a.every((n,i)=>n===c[i]);
      assert.equal(faces.filter(f=>matches(f.n,out)).length,1);
      assert.ok(faces.filter(f=>matches(f.n,out)).every(f=>f.p.material===p.material));
      const inner=faces.filter(f=>matches(f.n,inward));assert.ok(inner.length);
      for(const f of inner){
        assert.ok(isInteriorMaterial(f.p.material));
        const x=f.points.reduce((n,v)=>n+v[0]/4,0)+inward[0]*.001,z=f.points.reduce((n,v)=>n+v[2]/4,0)+inward[2]*.001;
        const room=b.rooms.find(r=>r.minX<=x&&x<=r.maxX&&r.minZ<=z&&z<=r.maxZ);
        assert.ok(room);assert.equal(f.p.material,INTERIOR_FINISHES[b.appearance.rooms[room.id].wall].surface);
      }
      if(p.insideSill){
        const sill=b.windows.find(w=>w.part===p.insideSill).finish.sill;
        assert.ok(faces.some(f=>f.n[1]===1&&f.p.material.startsWith('home-')&&f.p.material!==p.material),sill);
      }
    }
    faces.length=0;assert.ok(emitHomeInteriorFaces(b,parts.find(p=>p.id==='floor'),emit));
    assert.equal(faces.filter(f=>f.n[1]===1).length,6);
    assert.ok(faces.filter(f=>f.n[1]===1).every(f=>isInteriorMaterial(f.p.material)));
    faces.length=0;emitHomeCeiling(b,emit);assert.equal(faces.length,b.rooms.length+5);const undersides=faces.filter(f=>f.n[1]===-1);assert.equal(undersides.length,b.rooms.length);assert.ok(undersides.every(f=>f.p.roof&&f.p.lightingRoom));assert.ok(faces.every(f=>f.p.roof));
    assert.equal(JSON.stringify(b),original);
  }
  for(const b of buildings.filter(b=>b.kind==='shop')){
    assert.equal(b.rooms,undefined);assert.equal(b.appearance,undefined);
    for(const p of b.parts)assert.equal(emitHomeInteriorFaces(b,p,()=>assert.fail('shop changed')),false);
    emitHomeCeiling(b,()=>assert.fail('shop ceiling changed'));
  }
});
test('interior materials share one map, tinted surfaces share batches, roof inspection hides only ceilings/roof',async()=>{
  const texture=new THREE.Texture(),tiles=new Map(Object.entries(INTERIOR_SURFACES).map(([id,m])=>[id,{region:new THREE.Vector4(0,0,.2,.2),metres:new THREE.Vector2(...m.tileMeters),pixels:new THREE.Vector2(128,128),mean:new THREE.Vector3(.5,.5,.5)}]));
  let status;
  const view=makeBuildingView(buildings,()=>{},never,{homeAtlasLoader:never,curtainLoader:never,interiorAtlasLoader:async()=>({texture,tiles,padding:8}),onInteriorStatus:s=>status=s});
  try{
    await new Promise(r=>setImmediate(r));assert.equal(status,'loaded');
    const meshes=view.group.children.filter(m=>m.userData.homeInterior);
    assert.ok(meshes.length>0);
    for(const m of meshes){
      assert.equal(m.material.map,texture);assert.equal(m.material.normalMap,null);
      assert.equal(m.geometry.attributes.color.count,m.geometry.attributes.position.count);
      assert.ok(Object.values(m.geometry.attributes).every(a=>a.array.every(Number.isFinite)));
      const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
      m.material.onBeforeCompile(shader);assert.match(shader.fragmentShader,/textureGrad\(map, sampleUV/);
      if(m.material.name==='interior-plaster'||m.material.name==='interior-carpet')assert.match(shader.fragmentShader,/interiorTone/);
    }
    for(const id of Object.keys(INTERIOR_SURFACES))assert.ok(new Set(meshes.filter(m=>m.material.name===id).map(m=>m.material)).size<=1);
    view.hideRoofs(true);
    const ceilings=meshes.filter(m=>!m.visible);
    assert.ok(ceilings.length>0);assert.ok(ceilings.every(m=>m.material.name==='interior-plaster'&&m.geometry.attributes.normal.array.every((v,i)=>v===(i%3===1?-1:0))));
    assert.equal(ceilings.reduce((n,m)=>n+m.geometry.index.count/3,0),homes.reduce((n,b)=>n+b.rooms.length*2,0));
    assert.ok(meshes.some(m=>m.visible));view.hideRoofs(false);assert.ok(meshes.every(m=>m.visible));
  }finally{view.dispose();texture.dispose();}
});
