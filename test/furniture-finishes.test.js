import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {FURNITURE_FINISHES,compileFurnitureFinishes} from '../src/shared/furniture-finishes.js';
import {FURNITURE_CATALOG} from '../src/shared/furniture.js';
import {INTERIOR_SURFACES} from '../src/shared/home-interiors.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {createService} from '../src/server/index.js';
const world=generateWorld({...DEFAULT_CONFIG,layout:'streets',homes:24,shops:2,cars:0,buses:0,count:10,seed:42});
const bs=compileWorld(world).streetGeometry.buildings,homes=bs.filter(b=>b.kind==='home'),never=()=>new Promise(()=>{});
test('furniture finish IDs stable by seed and household, coordinated sets, independent bedding/fabric and unchanged source geometry',()=>{
  const round=compileWorld(JSON.parse(JSON.stringify(world))).streetGeometry.buildings;
  assert.deepEqual(round,bs);
  const wood=new Set(),fabric=new Set(),linen=new Set();
  for(const b of homes){
    const get=id=>b.furniture.find(f=>f.placement===id);
    const table=get('table').appearance['furniture-wood'];wood.add(table);
    for(const id of ['chair-left-a','chair-right-a','chair-left-b','chair-right-b','primary','single'])assert.equal(get(id).appearance['furniture-wood'],table);
    assert.equal(get('tub').appearance.porcelain,get('toilet').appearance.porcelain);
    fabric.add(FURNITURE_FINISHES[get('sofa').appearance.upholstery].surface);linen.add(get('primary').appearance['bed-linen']);
    for(const f of b.furniture){
      assert.deepEqual(f.parts,FURNITURE_CATALOG[f.model].parts);
      const placement={id:f.placement};
      assert.deepEqual(f.appearance,compileFurnitureFinishes(b,placement,f.parts,42));
      for(const [role,finish] of Object.entries(f.appearance))assert.equal(FURNITURE_FINISHES[finish].role,role);
    }
  }
  assert.equal(wood.size,5);assert.equal(fabric.size,2);assert.ok(linen.size>=4);
  assert.ok(bs.filter(b=>b.kind==='shop').every(b=>b.furniture.every(f=>f.appearance===undefined)));
});
test('furniture editor overrides follow stable instance placement, not physical shape or room/shell edits',()=>{
  const b=homes[0],w=structuredClone(world),p=w.streets.buildings.find(v=>v.id===b.id),bed=p.furniture.find(f=>f.id==='primary');
  bed.appearance={'furniture-wood':'wood-mahogany','bed-linen':'linen-plaid','bed-pillow':'pillow-cream'};
  const edit=compileWorld(w).streetGeometry.buildings.find(v=>v.id===b.id);
  assert.deepEqual(compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry.buildings.find(v=>v.id===b.id),edit);
  assert.deepEqual(edit.furniture.find(f=>f.placement===bed.id).appearance,bed.appearance);
  const strip=b=>b.furniture.map(({appearance,...physical})=>physical);
  assert.deepEqual(strip(edit),strip(b));
  for(const key of ['appearance','rooms','parts','windows','walls','navigation','slots','parking'])assert.deepEqual(edit[key],b[key],key);
  for(const bad of [null,[],{'bed-linen':'wood-oak'},{upholstery:'sofa-tweed-grey'},{'bed-pillow':'missing'}]){
    bed.appearance=bad;assert.throws(()=>compileWorld(w),/Invalid furniture appearance/);
  }
});
test('furniture meshes keep triangles, per-colour instance RGB and shared surface atlases',async()=>{
  const texture=new THREE.Texture(),normal=new THREE.Texture(),interior=new THREE.Texture(),tile={region:new THREE.Vector4(0,0,.2,.2),metres:new THREE.Vector2(.3,.3),pixels:new THREE.Vector2(128,128),mean:new THREE.Vector3(.5,.5,.5)};
  const homeTiles=new Map(['home-brick','home-siding-photo','home-shingles','home-wood','home-stone','home-foundation'].map(id=>[id,{...tile}]));
  homeTiles.get('home-brick').brickPigment={coverage:.7,meanLuminance:.5,mortarMean:new THREE.Vector3(.1,.1,.1)};
  const intTiles=new Map(Object.keys(INTERIOR_SURFACES).map(id=>[id,tile]));
  const view=makeBuildingView(bs,()=>{},never,{homeAtlasLoader:async()=>({texture,normal,tiles:homeTiles,padding:16}),interiorAtlasLoader:async()=>({texture:interior,tiles:intTiles,padding:8}),curtainLoader:never});
  try{
    await new Promise(r=>setImmediate(r));
    const meshes=view.group.children.filter(m=>m.isInstancedMesh);
    const actual=meshes.reduce((n,m)=>n+m.geometry.index.count/3*m.count,0);
    const expected=bs.flatMap(b=>b.furniture).flatMap(f=>f.parts).reduce((n,p)=>n+(p.kind==='box'||p.kind==='beam'?12:p.kind==='loaf'?30:2),0);
    assert.equal(actual,expected);
    const c=new THREE.Color();
    for(const b of homes)for(const f of b.furniture){
      for(const {mesh,index} of view.furnitureInstances.get(f.id)){
        if(!mesh.userData.furnitureFinish)continue;
        const finish=FURNITURE_FINISHES[f.appearance[mesh.userData.finishRole]],target=new THREE.Color(finish.color);
        assert.equal(mesh.material.name,finish.surface);
        if(finish.surface==='home-wood'){assert.equal(mesh.material.map,texture);assert.equal(mesh.material.normalMap,normal);}
        else if(finish.surface==='furniture-enamel')assert.equal(mesh.material.map,null);
        else assert.equal(mesh.material.map,interior);
        mesh.getColorAt(index,c);assert.ok(Math.abs(c.r-target.r)<1e-6&&Math.abs(c.g-target.g)<1e-6&&Math.abs(c.b-target.b)<1e-6);
      }
    }
    for(const b of bs.filter(b=>b.kind==='shop'))for(const f of b.furniture)
      assert.ok(view.furnitureInstances.get(f.id).every(({mesh})=>!mesh.instanceColor));
    const batches=meshes.filter(m=>m.userData.furnitureFinish&&m.material.name==='home-wood');
    assert.ok(batches.some(m=>new Set(Array.from({length:m.count},(_,i)=>{m.getColorAt(i,c);return c.getHex();})).size>1));
    assert.equal(new Set(batches.map(m=>m.material)).size,1);
  }finally{view.dispose();texture.dispose();normal.dispose();interior.dispose();}
});
test('new furniture/observer modules served over existing LAN routes',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,count:10},port:0,log:()=>{}});
  try{for(const path of ['/walk-camera.js','/shared/furniture-finishes.js','/interiors/manifest.json','/interiors/interior-atlas.png']){
    const response=await fetch('http://127.0.0.1:'+service.address.port+path);assert.ok(response.ok,path);assert.ok((await response.arrayBuffer()).byteLength>0);
  }}finally{await service.close();}
});
