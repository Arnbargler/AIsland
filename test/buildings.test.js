import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import * as THREE from 'three';
import {generateWorld,compileWorld,validateWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG,SMALL_SHOPS,selectShopPlacements,transformPoint} from '../src/shared/buildings.js';
import {FURNITURE_CATALOG,rectanglesOverlap} from '../src/shared/furniture.js';
import {inRect,WALK_RADIUS,VEHICLE_PROFILES,vehicleBody} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {createService} from '../src/server/index.js';
import {buildBuildingTextures,loadProduceSheet,produceTile,PRODUCE_MATERIALS,loadColdStockSource,coldStockTile} from '../tools/building-textures.js';
import {makeBuildingView} from '../src/client/building-view.js';
const config={...DEFAULT_CONFIG,layout:'streets',shops:8,cars:0,buses:0};
const fixture=(k,i,link,p)=>{
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=link;k.grid.move(i,p.x,p.z);
};
const linkIndex=(k,id)=>k.street.net.links.findIndex(l=>l.id===id);
const interiorLink=(k,b,p)=>k.street.net.links.findIndex(l=>l.building===b.id&&l.kind==='interior'&&inRect(l.safe,p.x,p.z));
const distance=(k,i,p)=>Math.hypot(k.x[i]-p.x,k.z[i]-p.z);
const stepSafe=k=>{
  k.step();
  for(let i=0;i<k.count;i++)assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
};
test('modular shop placements round trip, face all four directions, preserve street geometry and reject invalid authored placements',()=>{
  const w=generateWorld({...config,shops:12}),c=compileWorld(w).streetGeometry;
  assert.equal(c.buildings.length,12);
  assert.equal(new Set(c.buildings.map(b=>JSON.stringify(b.front))).size,4);
  assert.ok(isDeepStrictEqual(compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry,c),'JSON round-trip geometry mismatch');
  const reversed=structuredClone(w);reversed.streets.buildings.reverse();assert.ok(isDeepStrictEqual(compileWorld(reversed).streetGeometry,c),'placement ordering geometry mismatch');
  const old=compileWorld(generateWorld({...config,shops:0})).streetGeometry;
  for(const field of ['envelopes','lanes','vehicle','walks','crossings'])assert.ok(isDeepStrictEqual(c[field],old[field]),field+' changed when placing shops');
  const base=generateWorld({...config,shops:0}).streets.lots;
  const shops=new Set(w.streets.buildings.map(b=>b.lot));
  for(const [i,l] of w.streets.lots.entries()){
    if(!shops.has(l.id)){assert.deepEqual(l,base[i]);continue;}
    assert.ok(Math.abs(l.start+l.width/2-base[i].start-base[i].width/2)<1e-6);
    assert.ok(l.width<=base[i].width&&l.depth<=base[i].depth);
  }
  for(let i=0;i<12;i+=4)assert.deepEqual(new Set(w.streets.buildings.slice(i,i+4).map(b=>b.recipe)),new Set(SMALL_SHOPS.map(s=>s.id)));
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot);
    assert.deepEqual(b.door.center,lot.entrance);assert.ok(Object.isFrozen(b.parts)&&Object.isFrozen(b.walls));
    assert.ok(inRect(lot.footprint,b.bounds.minX,b.bounds.minZ)&&inRect(lot.footprint,b.bounds.maxX,b.bounds.maxZ));
    assert.ok(b.walls.length>0);
  }
  const change=fn=>{const copy=structuredClone(w);fn(copy.streets);return copy;};
  assert.throws(()=>validateWorld(change(s=>s.buildings=null)),/placement count/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[0].recipe='missing')),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[0].lot='missing')),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[1].lot=s.buildings[0].lot)),/placement/);
  assert.throws(()=>validateWorld(change(s=>s.buildings[1].id=s.buildings[0].id)),/placement/);
  assert.throws(()=>validateWorld(change(s=>{s.lots.find(l=>l.id===s.buildings[0].lot).depth=10;})),/shop lot too small/);
  assert.throws(()=>new Kernel({...config,shops:101}),/shop count/i);
  assert.throws(()=>new Kernel({...config,layout:'primitive',shops:1}),/shop count/i);
});
test('shop plans size their own lots, reserving broad frontage for Willow when possible',()=>{
  const streets=generateWorld({...config,shops:0}).streets;
  const candidates=streets.lots.slice(0,3);
  streets.lots=candidates;
  for(const l of candidates)l.width=12;
  candidates[0].width=16;
  const picks=selectShopPlacements(streets,3,undefined,undefined,()=>0);
  assert.deepEqual(picks.map(p=>p.recipe),['bakery-v1','willow-foods-v1','quick-mart-v1']);
  assert.equal(picks[1].lot,candidates[0].id);
  assert.deepEqual(candidates.map(l=>[l.width,l.depth]),[[14,17],[11,12],[9,13]]);
  for(const [id,width,depth] of [['bakery-v1',7.2,9],['willow-foods-v1',12,9.5],['roast-king-v1',11,9],['quick-mart-v1',9,8.5]]){
    const plan=BUILDING_CATALOG[id];
    assert.deepEqual([plan.width,plan.depth],[width,depth]);
  }
});
test('real bidirectional routes through every shop orientation, with radius clearance and wall target rejection',()=>{
  const k=new Kernel({...config,count:1}),c=k.world.streetGeometry;
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort,approach=linkIndex(k,lot.id+':approach');
    fixture(k,0,approach,p);
    const window=b.windows[0].center;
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
  assert.equal(k.stats().buildings.entries,8);assert.equal(k.stats().buildings.exits,8);
});
for(const {id,name} of SMALL_SHOPS){
test(name+' two pedestrians pass in opposite directions without body overlap in the open shop doorway',()=>{
  const k=new Kernel({...config,count:2}),b=k.world.streetGeometry.buildings.find(b=>b.recipe===id),u=b.navigation.doorX;
  const a=transformPoint(b,u+.4,2.45),c=transformPoint(b,u-.4,-4.6);
  const targets=[transformPoint(b,u+.4,-6.7),transformPoint(b,u-.4,2.45)];
  fixture(k,0,linkIndex(k,b.lot+':approach'),a);fixture(k,1,interiorLink(k,b,c),c);
  for(let i=0;i<2;i++)assert.ok(k.setTarget(k.id[i],targets[i].x,targets[i].z));
  const done=[false,false];
  for(let t=0;t<2000&&!done.every(Boolean);t++){
    stepSafe(k);assert.ok(Math.hypot(k.x[0]-k.x[1],k.z[0]-k.z[1])>=2*WALK_RADIUS-1e-7);
    for(let i=0;i<2;i++)if(distance(k,i,targets[i])<.08&&!done[i]){done[i]=true;k.active[i]=0;}
  }
  assert.deepEqual(done,[true,true]);assert.ok(k.verify());assert.equal(k.stats().buildings.entries,1);assert.equal(k.stats().buildings.exits,1);
});
test(name+' occupied threshold prevents entry until the blocking pedestrian walks away',()=>{
  const k=new Kernel({...config,count:2}),b=k.world.streetGeometry.buildings.find(b=>b.recipe===id),u=b.navigation.doorX;
  const outside=transformPoint(b,u+.4,2.45),threshold=transformPoint(b,u,-.05),target=transformPoint(b,u+.4,-5.5);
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
}
test('1k walkers, 20 vehicles and six shops retain mixed traffic and genuine visits',()=>{
  const k=new Kernel({...config,shops:6,count:1000,cars:16,buses:4});
  assert.equal(k.stats().buildings.initialVisits,18);
  for(let t=0;t<10800;t++){
    k.step();
    if(t%120===0)assert.ok(k.verify());
  }
  const s=k.stats();assert.ok(k.verify());assert.ok(s.arrivals>6750);assert.equal(s.failedPlans,0);
  assert.ok(s.buildings.entries>=18&&s.buildings.exits>0);assert.equal(s.buildings.entries-s.buildings.exits,s.buildings.inside);
});
test('photoreal grocery sources retain interior pixels and prepare exact wrap edges at the original material budget',()=>{
  const sheet=loadProduceSheet(),atlas=buildBuildingTextures();
  assert.equal(sheet.width,512);assert.equal(sheet.height,512);
  assert.equal(atlas.manifest.atlas.width,864);assert.equal(atlas.manifest.atlas.height,2016);
  assert.equal(atlas.manifest.atlas.paddingPixels,16);assert.equal(atlas.manifest.materials.length,19);
  const hashes=new Set();
  for(const [i,id] of PRODUCE_MATERIALS.entries()){
    const tile=produceTile(id,256,sheet),m=atlas.manifest.materials.find(m=>m.id===id),r=m.atlasRegionPx;
    assert.deepEqual(m.tileMeters,[.48,.48]);assert.equal(r.width,256);assert.equal(r.height,256);hashes.add(m.rgbSha256);
    // Interior remains the exact approved crop; only the narrow border changes.
    for(const [x,y] of [[16,16],[128,128],[128,30],[239,239]]){
      const a=(y*256+x)*3,b=((Math.floor(i/2)*256+y)*512+(i%2)*256+x)*3;
      assert.ok(tile.data.subarray(a,a+3).equals(sheet.data.subarray(b,b+3)));
    }
    for(let n=0;n<256;n++){
      const a=n*256*3,b=(n*256+255)*3,c=n*3,d=(255*256+n)*3;
      assert.ok(tile.data.subarray(a,a+3).equals(tile.data.subarray(b,b+3)),id+' horizontal seam');
      assert.ok(tile.data.subarray(c,c+3).equals(tile.data.subarray(d,d+3)),id+' vertical seam');
    }
  }
  assert.equal(hashes.size,4);
  const source=loadColdStockSource(),cold=coldStockTile(256,source);
  const material=atlas.manifest.materials.find(m=>m.id==='cold-stock');
  assert.deepEqual(material.tileMeters,[.55,.29]);
  assert.deepEqual(material.atlasRegionPx,{x:592,y:592,width:256,height:256});
  for(let y=16;y<240;y++){
    const start=(y*256+16)*3,end=(y*256+240)*3;
    assert.ok(cold.data.subarray(start,end).equals(source.data.subarray(start,end)));
  }
  for(let n=0;n<256;n++){
    const a=n*256*3,b=(n*256+255)*3,c=n*3,d=(255*256+n)*3;
    assert.ok(cold.data.subarray(a,a+3).equals(cold.data.subarray(b,b+3)),'cold-stock horizontal seam');
    assert.ok(cold.data.subarray(c,c+3).equals(cold.data.subarray(d,d+3)),'cold-stock vertical seam');
  }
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
  const meshes=view.group.children.filter(m=>m.isMesh),materials=new Set(meshes.map(m=>m.material));
  assert.equal([...materials].filter(m=>m.map===texture).length,11);
  // The shared sign cutouts and small stock labels fade at different
  // distances. Ordinary masonry and flooring retain footprint-based LOD.
  const atlasMaterials=[...materials].filter(m=>m.map===texture);
  const signMaterials=atlasMaterials.filter(m=>m.customProgramCacheKey()==='shop-lettering-v1|room-light-v4');
  assert.equal(signMaterials.length,1);
  for(const m of atlasMaterials){
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
    m.onBeforeCompile(shader);
    const isSign=m===signMaterials[0];
    assert.equal(isSign,shader.uniforms.tileMeters.value===tiles.get('shop-signs').metres);
    if(isSign){
      assert.match(shader.fragmentShader,/if \(ink < \.32\) discard/);
      assert.match(shader.fragmentShader,/totalEmissiveRadiance \+= diffuseColor/);
      assert.equal(shader.uniforms.lightingData.value,view.lighting.texture);
    }
    if(isSign||m.name.startsWith('produce-')||m.name==='cold-stock'||m.name.startsWith('pos-')){
      if(!isSign)assert.equal(m.customProgramCacheKey(),'street-atlas-readable-v1|room-light-v4');
      assert.deepEqual(shader.uniforms.tileDetailRange.value.toArray(),isSign?[130,170]:[18,26]);
      assert.match(shader.fragmentShader,/min\(tileSafe, 2\.0\)/);
      assert.match(shader.fragmentShader,/smoothstep\(tileDetailRange\.x,tileDetailRange\.y,length\(vViewPosition\)\)/);
    }else{
      assert.equal(m.customProgramCacheKey(),'street-atlas-v1|room-light-v4');
      assert.equal(shader.uniforms.tileDetailRange,undefined);
      assert.match(shader.fragmentShader,/smoothstep\(tileSafe\*0\.5,tileSafe\*1\.5,footprint\)/);
    }
    assert.equal((shader.fragmentShader.match(/textureGrad\(map,/g)||[]).length,1);
  }
  assert.equal(view.furnitureInstances.size,54);assert.ok(meshes.some(m=>m.isInstancedMesh));
  const matrix=new THREE.Matrix4();
  for(const b of buildings)for(const f of b.furniture)for(const {mesh,index} of view.furnitureInstances.get(f.id)){
    mesh.getMatrixAt(index,matrix);
    const m=matrix.elements;
    assert.ok(Math.abs(m[12]-f.origin.x)<1e-5&&Math.abs(m[14]-f.origin.z)<1e-5);
    assert.ok(m[0]===f.right.x&&m[2]===f.right.z&&m[8]===f.front.x&&m[10]===f.front.z);
  }
  const triangles=meshes.reduce((sum,m)=>sum+m.geometry.index.count/3*(m.isInstancedMesh?m.count:1),0);
  const faces={sign:2,decal:2,top:2,loaf:30,arc:28,'gable-end':1,gable:16};
  const countParts=parts=>parts.reduce((sum,p)=>sum+(p.material==='glass'?2:p.soffit?4:faces[p.kind]??12),0);
  assert.equal(triangles,buildings.reduce((sum,b)=>sum+countParts(b.parts)+(b.recipe==='willow-foods-v1'?14:16)+b.furniture.reduce((n,f)=>n+countParts(f.parts),0),0));
  assert.ok(meshes.every(m=>m.geometry.attributes.position.array.every(Number.isFinite)));
  const glass=view.windows.material;assert.ok(glass.transparent);assert.equal(glass.depthWrite,false);
  view.night(true);assert.equal(glass.emissiveIntensity,0);view.night(false);assert.equal(glass.emissiveIntensity,0);
  view.hideRoofs(true);assert.ok(meshes.some(m=>!m.visible));view.hideRoofs(false);assert.ok(meshes.every(m=>m.visible));
  const scene=new THREE.Scene();scene.add(view.group);view.dispose();assert.equal(scene.children.length,0);
});
test('worker serves shop catalogue and atlas; failed reset preserves revision and zero shops restores baseline',async()=>{
  const s=await createService({config:{...config,count:12},port:0,log:()=>{}});
  try{
    const url='http://127.0.0.1:'+s.address.port,health=async()=>await (await fetch(url+'/health')).json();
    assert.equal((await health()).config.shops,8);
    for(const [file,type] of [['/buildings/building-atlas.png','image/png'],['/buildings/manifest.json','application/json'],['/shared/buildings.js','text/javascript'],['/shared/surface-relief.js','text/javascript'],['/shared/furniture.js','text/javascript'],['/building-view.js','text/javascript'],
      ...['/shared/small-shops.js','/shared/shop-signs.js','/shared/shop-shells.js','/shared/shop-interiors.js','/loaf.js'].map(path=>[path,'text/javascript'])]){
      const r=await fetch(url+file);assert.ok(r.ok);assert.ok(r.headers.get('content-type').startsWith(type));assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    assert.equal((await s.command('verify')).ok,true);
    assert.equal((await s.command('reset',{config:{...config,shops:101}})).ok,false);
    assert.equal((await health()).world.revision,1);
    assert.equal((await s.command('reset',{config:{...config,shops:0,count:12}})).ok,true);
    assert.equal((await health()).config.shops,undefined);assert.equal((await health()).world.revision,2);
    assert.equal((await s.command('verify')).ok,true);
  }finally{await s.close();}
});

test('parking bays and flush driveways fit the compact car on all orientations without blocking lots, street crossings or entrances',()=>{
  const c=compileWorld(generateWorld({...config,shops:48})).streetGeometry;
  assert.equal(c.parking.length,24);assert.equal(c.driveways.length,24);
  assert.equal(new Set(c.buildings.filter(b=>b.parking.length).map(b=>JSON.stringify(b.front))).size,4);
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot);
    if(b.recipe!=='willow-foods-v1'){
      assert.equal(b.parking.length,0);
      assert.ok(!c.parking.some(p=>p.building===b.id));
      assert.ok(Math.abs(Math.hypot(lot.entrance.x-lot.sidewalkPort.x,lot.entrance.z-lot.sidewalkPort.z)-3.5)<1e-6);
      continue;
    }
    assert.equal(b.recipe,'willow-foods-v1');
    assert.equal(b.parking.length,2);
    assert.ok(Math.abs(Math.hypot(lot.entrance.x-lot.sidewalkPort.x,lot.entrance.z-lot.sidewalkPort.z)-7.6)<1e-6);
    for(const stall of c.parking.filter(s=>s.building===b.id)){
      const d=c.driveways.find(d=>d.id===stall.driveway);
      assert.ok(d);assert.ok(inRect(lot.bounds,stall.bounds.minX,stall.bounds.minZ)&&inRect(lot.bounds,stall.bounds.maxX,stall.bounds.maxZ));
      assert.ok(!rectanglesOverlap(b.bounds,stall.bounds));
      const car=vehicleBody({...stall.rearAxle,dx:stall.front.x,dz:stall.front.z},VEHICLE_PROFILES.car,.15);
      assert.ok(car.every(([x,z])=>inRect(stall.bounds,x,z)));
      assert.ok(c.walks.some(r=>rectanglesOverlap(r,d.pedestrianCrossing)));
      assert.ok(!c.crossings.some(r=>rectanglesOverlap(r,d.bounds)));
      assert.ok(!c.lamps.some(l=>inRect(d.bounds,l.x,l.z)));
      const approach=c.pedestrian.links.find(l=>l.id===lot.id+':approach');
      assert.ok(!rectanglesOverlap(stall.bounds,approach.bounds));
      assert.ok(c.surfaces.some(r=>r.material==='asphalt'&&inRect(r,stall.center.x,stall.center.z)));
      // No raised curb surface across the driveway road port.
      assert.ok(!c.surfaces.some(r=>r.material==='curb-concrete'&&inRect(r,d.roadPort.x,d.roadPort.z)));
    }
  }
});
test('furniture placements are independent stable instances; valid authored pose edits round trip and invalid moves cannot block the aisle',()=>{
  const w=generateWorld(config),c=compileWorld(w).streetGeometry;
  assert.equal(c.buildings.reduce((n,b)=>n+b.furniture.length,0),54);
  assert.equal(c.buildings.reduce((n,b)=>n+b.slots.length,0),66);
  const i=w.streets.buildings.findIndex(b=>b.recipe==='willow-foods-v1');
  const p=w.streets.buildings[i],change=fn=>{const x=structuredClone(w);fn(x.streets.buildings[i]);return x;};
  const old=c.buildings.find(b=>b.id===p.id),moved=change(x=>x.furniture.find(f=>f.id==='apples').x+=.10);
  const b=compileWorld(moved).streetGeometry.buildings.find(b=>b.id===p.id);
  const a=old.furniture.find(f=>f.placement==='apples'),a2=b.furniture.find(f=>f.placement==='apples');
  assert.equal(a.id,a2.id);assert.notDeepEqual(a.origin,a2.origin);assert.notDeepEqual(a.slots[0].position,a2.slots[0].position);
  assert.ok(a2.movable&&FURNITURE_CATALOG[a2.model].movable);
  assert.ok(isDeepStrictEqual(compileWorld(JSON.parse(JSON.stringify(moved))).streetGeometry,compileWorld(moved).streetGeometry));
  assert.throws(()=>validateWorld(change(x=>x.furniture.find(f=>f.id==='apples').z=-2.68)),/corridor intersects wall/);
  assert.throws(()=>validateWorld(change(x=>x.furniture[1].id=x.furniture[0].id)),/placement/);
  assert.throws(()=>validateWorld(change(x=>x.furniture[1].stock='unknown')),/stock/);
  assert.throws(()=>validateWorld(change(x=>x.furniture[0].rotation=4)),/placement/);
  assert.throws(()=>validateWorld(change(x=>x.furniture=null)),/placement count/);
  for(const old of ['main-street-shop-v1','main-street-shop-v2']){
    assert.equal(BUILDING_CATALOG[old],undefined);
    assert.throws(()=>validateWorld(change(x=>x.recipe=old)),/placement/);
  }
});
test('every browse, seat, customer and worker position is physically reachable from the sidewalk and can return',()=>{
  const k=new Kernel({...config,count:1}),c=k.world.streetGeometry;
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot);
    assert.equal(b.slots.filter(s=>s.role==='work').length,1);
    for(const slot of b.slots){
      fixture(k,0,linkIndex(k,lot.id+':approach'),lot.sidewalkPort);
      for(const target of [slot.position,lot.sidewalkPort]){
        const before=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z),slot.id);
        for(let t=0;t<2400&&k.arrivals===before;t++)stepSafe(k);
        assert.equal(k.arrivals,before+1,slot.id);assert.ok(distance(k,0,target)<.15,slot.id);assert.ok(k.verify());
      }
    }
  }
  assert.equal(k.stats().buildings.entries,66);assert.equal(k.stats().buildings.exits,66);
});
test('Willow front aisle stays walkable in either direction even with a customer browsing',()=>{
  const k=new Kernel({...config,count:2,pedestrianRecovery:true}),b=k.world.streetGeometry.buildings.find(b=>b.recipe==='willow-foods-v1');
  const bins=b.furniture.filter(f=>['apples','oranges','greens'].includes(f.placement));
  assert.equal(bins.length,3);
  for(const f of bins){
    const localZ=(f.origin.x-b.origin.x)*b.front.x+(f.origin.z-b.origin.z)*b.front.z;
    assert.ok(Math.abs(localZ+3.35)<1e-6);
    assert.equal(f.model,'produce-bin-v1');
  }
  const browse=bins[1].slots[0].position;
  fixture(k,1,interiorLink(k,b,browse),browse);assert.ok(k.setTarget(k.id[1],browse.x,browse.z));k.active[1]=0;
  const ends=[transformPoint(b,-3.7,-1.10),transformPoint(b,3.84,-1.10)];
  fixture(k,0,interiorLink(k,b,ends[0]),ends[0]);
  for(const target of [ends[1],ends[0]]){
    const before=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z));
    for(let t=0;t<1800&&k.arrivals===before;t++){
      stepSafe(k);assert.ok(distance(k,0,browse)>=2*WALK_RADIUS-1e-7);
    }
    assert.equal(k.arrivals,before+1);assert.ok(distance(k,0,target)<.15);
    assert.ok(k.verify());
  }
});

test('all seven shop recipes place the same full-size textured cash register',async()=>{
  const {cashRegister,FURNITURE_CATALOG}=await import('../src/shared/furniture.js');
  const {BUILDING_CATALOG,SMALL_SHOPS,MEDIUM_SHOPS}=await import('../src/shared/buildings.js');
  const expected=cashRegister(),registered=[];
  for(const d of [...SMALL_SHOPS,...MEDIUM_SHOPS]){
    const recipe=BUILDING_CATALOG[d.id];let count=0;
    for(const placement of recipe.furniture){
      const parts=FURNITURE_CATALOG[placement.model].parts.filter(p=>p.id.startsWith('pos-'));
      if(!parts.length)continue;
      count++;const dx=parts[0].minX-expected[0].minX,dy=parts[0].minY-expected[0].minY,dz=parts[0].minZ-expected[0].minZ;
      assert.equal(parts.length,expected.length);
      parts.forEach((p,i)=>{
        assert.equal(p.id,expected[i].id);assert.equal(p.material,expected[i].material);assert.equal(p.kind,expected[i].kind);assert.equal(p.face,expected[i].face);
        for(const [axis,offset] of [['X',dx],['Y',dy],['Z',dz]])for(const edge of ['min','max'])assert.ok(Math.abs(p[edge+axis]-expected[i][edge+axis]-offset)<1e-8);
      });
    }
    assert.equal(count,d.id==='burger-world-v1'?2:1,d.name);registered.push(d.id);
  }
  assert.equal(registered.length,7);
});
