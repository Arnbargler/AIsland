import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import * as THREE from 'three';
import {generateWorld,compileWorld,validateWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG,SHOP_RECIPE,transformPoint} from '../src/shared/buildings.js';
import {inRect,WALK_RADIUS} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {createService} from '../src/server/index.js';
import {buildBuildingTextures} from '../tools/building-textures.js';
import {makeBuildingView} from '../src/client/building-view.js';
const config={...DEFAULT_CONFIG,layout:'streets',shops:6,cars:0,buses:0};
const fixture=(k,i,link,p)=>{
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=link;k.grid.move(i,p.x,p.z);
};
const linkIndex=(k,id)=>k.street.net.links.findIndex(l=>l.id===id);
const distance=(k,i,p)=>Math.hypot(k.x[i]-p.x,k.z[i]-p.z);
const stepSafe=k=>{
  k.step();
  for(let i=0;i<k.count;i++)assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
};
test('modular shop placements round trip, face all four directions, preserve street geometry and reject invalid authored placements',()=>{
  const w=generateWorld(config),c=compileWorld(w).streetGeometry;
  assert.equal(c.buildings.length,6);
  assert.equal(new Set(c.buildings.map(b=>JSON.stringify(b.front))).size,4);
  assert.ok(isDeepStrictEqual(compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry,c),'JSON round-trip geometry mismatch');
  const reversed=structuredClone(w);reversed.streets.buildings.reverse();assert.ok(isDeepStrictEqual(compileWorld(reversed).streetGeometry,c),'placement ordering geometry mismatch');
  const old=compileWorld(generateWorld({...config,shops:0})).streetGeometry;
  for(const field of ['surfaces','lamps','markings','lots','lanes','vehicle'])assert.ok(isDeepStrictEqual(c[field],old[field]),field+' changed when placing shops');
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot);
    assert.deepEqual(b.origin,lot.entrance);assert.ok(Object.isFrozen(b.parts)&&Object.isFrozen(b.walls));
    assert.ok(inRect(lot.footprint,b.bounds.minX,b.bounds.minZ)&&inRect(lot.footprint,b.bounds.maxX,b.bounds.maxZ));
    assert.ok(b.walls.length>0);
  }
  const change=fn=>{const copy=structuredClone(w);fn(copy.streets);return copy;};
  assert.throws(()=>validateWorld(change(s=>s.buildings=null)),/placement count/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[0].recipe='missing')),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[0].lot='missing')),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[1].lot=s.buildings[0].lot)),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[1].id=s.buildings[0].id)),/placement/);
  assert.throws(()=>validateWorld(change(s=>{s.lots.find(l=>l.id===s.buildings[0].lot).depth=12;})),/shell outside/);
  assert.throws(()=>new Kernel({...config,shops:65}),/shop count/i);
  assert.throws(()=>new Kernel({...config,layout:'primitive',shops:1}),/shop count/i);
});
test('real bidirectional routes through every shop orientation, with radius clearance and wall target rejection',()=>{
  const k=new Kernel({...config,count:1}),c=k.world.streetGeometry;
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort,approach=linkIndex(k,lot.id+':approach');
    fixture(k,0,approach,p);
    const window=transformPoint(b,2,-.23);
    assert.equal(k.setTarget(k.id[0],window.x,window.z),false);
    for(const [target,indoors] of [[b.navigation.back,true],[p,false]]){
      let arrivals=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z));
      assert.ok(k.street.routes[0].some(s=>k.street.net.links[s.link].kind==='doorway'));
      for(let tick=0;tick<2000&&k.arrivals===arrivals;tick++){
        stepSafe(k);
        for(const wall of b.walls)assert.ok(!inRect({minX:wall.minX-WALK_RADIUS,maxX:wall.maxX+WALK_RADIUS,minZ:wall.minZ-WALK_RADIUS,maxZ:wall.maxZ+WALK_RADIUS},k.x[0],k.z[0]));
      }
      assert.equal(k.arrivals,arrivals+1);assert.ok(distance(k,0,target)<.15);assert.ok(k.verify());
      assert.equal(k.stats().buildings.inside,Number(indoors));
    }
  }
  assert.equal(k.stats().buildings.entries,6);assert.equal(k.stats().buildings.exits,6);
});
test('two pedestrians pass in opposite directions without body overlap in the open shop doorway',()=>{
  const k=new Kernel({...config,count:2}),b=k.world.streetGeometry.buildings[0];
  const a=transformPoint(b,.4,1.7),c=transformPoint(b,-.4,-5.0);
  const targets=[transformPoint(b,.4,-8.2),transformPoint(b,-.4,1.7)];
  fixture(k,0,linkIndex(k,b.lot+':approach'),a);fixture(k,1,linkIndex(k,b.id+':room'),c);
  for(let i=0;i<2;i++)assert.ok(k.setTarget(k.id[i],targets[i].x,targets[i].z));
  const done=[false,false];
  for(let t=0;t<2000&&!done.every(Boolean);t++){
    stepSafe(k);assert.ok(Math.hypot(k.x[0]-k.x[1],k.z[0]-k.z[1])>=2*WALK_RADIUS-1e-7);
    for(let i=0;i<2;i++)if(distance(k,i,targets[i])<.08&&!done[i]){done[i]=true;k.active[i]=0;}
  }
  assert.deepEqual(done,[true,true]);assert.ok(k.verify());assert.equal(k.stats().buildings.entries,1);assert.equal(k.stats().buildings.exits,1);
});
test('occupied threshold prevents entry until the blocking pedestrian walks away',()=>{
  const k=new Kernel({...config,count:2}),b=k.world.streetGeometry.buildings[0];
  const outside=transformPoint(b,.4,1.7),threshold=transformPoint(b,0,-.05),target=transformPoint(b,.4,-8.2);
  fixture(k,0,linkIndex(k,b.lot+':approach'),outside);fixture(k,1,linkIndex(k,b.id+':doorway'),threshold);
  assert.ok(k.setTarget(k.id[0],target.x,target.z));assert.ok(k.setTarget(k.id[1],b.navigation.back.x,b.navigation.back.z));k.active[1]=0;
  for(let t=0;t<600;t++)stepSafe(k);
  assert.equal(k.stats().buildings.entries,0);assert.ok(k.verify());
  k.active[1]=1;
  for(let t=0;t<1800&&distance(k,0,target)>.1;t++){
    stepSafe(k);
    if(distance(k,1,b.navigation.back)<.1)k.active[1]=0;
  }
  // The blocker may occupy the exact rear goal, so test that entry, rather
  // than arrival at a shared occupied target, succeeds without a watchdog.
  assert.equal(k.stats().buildings.entries,1);assert.ok(k.verify());
});
test('1k walkers, 20 vehicles and six shops retain mixed traffic and genuine visits',()=>{
  const k=new Kernel({...config,count:1000,cars:16,buses:4});
  assert.equal(k.stats().buildings.initialVisits,18);
  for(let t=0;t<7200;t++){
    k.step();
    if(t%120===0)assert.ok(k.verify());
  }
  const s=k.stats();assert.ok(k.verify());assert.ok(s.arrivals>4500);assert.equal(s.failedPlans,0);
  assert.ok(s.buildings.entries>=18&&s.buildings.exits>0);assert.equal(s.buildings.entries-s.buildings.exits,s.buildings.inside);
});
test('original atlas regenerates; static mesh batches use shared materials, textured sign and roof inspection',async()=>{
  const atlas=buildBuildingTextures();
  for(const [name,bytes] of atlas.files){
    const actual=readFileSync(new URL('../assets/textures/buildings/'+name,import.meta.url));
    // Node 22 and Node 24 may compress exactly the same pixels differently.
    // Never ask the test reporter to diff a large mismatching binary buffer.
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(actual),atlas.atlas.image,name+' regeneration mismatch');
    else assert.equal(actual.toString('utf8'),bytes,name+' regeneration mismatch');
  }
  const tiles=new Map(atlas.manifest.materials.map(m=>[m.id,{region:new THREE.Vector4(0,0,.4,.4),metres:new THREE.Vector2(...m.tileMeters),pixels:new THREE.Vector2(256,256),mean:new THREE.Vector3(.3,.3,.3)}]));
  const buildings=compileWorld(generateWorld(config)).streetGeometry.buildings,texture=new THREE.Texture();
  let status;const view=makeBuildingView(buildings,s=>status=s,async()=>({texture,tiles,padding:16}));
  await new Promise(r=>setImmediate(r));assert.equal(status,'loaded');
  const meshes=view.group.children,materials=new Set(meshes.map(m=>m.material));
  assert.equal(materials.size,7);assert.equal([...materials].filter(m=>m.map===texture).length,4);
  const triangles=meshes.reduce((sum,m)=>sum+m.geometry.index.count/3,0);
  assert.equal(triangles,buildings.length*BUILDING_CATALOG[SHOP_RECIPE].parts.reduce((sum,p)=>sum+(p.kind==='sign'?2:12),0));
  assert.ok(meshes.every(m=>m.geometry.attributes.position.array.every(Number.isFinite)));
  const glass=meshes.find(m=>m.material.color.getHex()===0x49616a).material;
  view.night(true);assert.ok(glass.emissiveIntensity>0);view.night(false);assert.equal(glass.emissiveIntensity,0);
  view.hideRoofs(true);assert.ok(meshes.some(m=>!m.visible));view.hideRoofs(false);assert.ok(meshes.every(m=>m.visible));
  const scene=new THREE.Scene();scene.add(view.group);view.dispose();assert.equal(scene.children.length,0);
});
test('worker serves shop catalogue and atlas; failed reset preserves revision and zero shops restores baseline',async()=>{
  const s=await createService({config:{...config,count:12},port:0,log:()=>{}});
  try{
    const url='http://127.0.0.1:'+s.address.port,health=async()=>await (await fetch(url+'/health')).json();
    assert.equal((await health()).config.shops,6);
    for(const [file,type] of [['/buildings/building-atlas.png','image/png'],['/buildings/manifest.json','application/json'],['/shared/buildings.js','text/javascript'],['/building-view.js','text/javascript']]){
      const r=await fetch(url+file);assert.ok(r.ok);assert.ok(r.headers.get('content-type').startsWith(type));assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    assert.equal((await s.command('verify')).ok,true);
    assert.equal((await s.command('reset',{config:{...config,shops:65}})).ok,false);
    assert.equal((await health()).world.revision,1);
    assert.equal((await s.command('reset',{config:{...config,shops:0,count:12}})).ok,true);
    assert.equal((await health()).config.shops,undefined);assert.equal((await health()).world.revision,2);
    assert.equal((await s.command('verify')).ok,true);
  }finally{await s.close();}
});
