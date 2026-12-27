import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG,BUNGALOW_RECIPE,COTTAGE_RECIPE,transformPoint} from '../src/shared/buildings.js';
import {VEHICLE_PROFILES,vehicleBody,WALK_RADIUS,inRect} from '../src/shared/mobility.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {createService,parseOptions} from '../src/server/index.js';
import * as THREE from 'three';
const config={...DEFAULT_CONFIG,layout:'streets',homes:6,cars:0,buses:0};

test('shared residential floor plan, real parking, compact and flexible authored lots',()=>{
  const w=generateWorld(config),c=compileWorld(w).streetGeometry;
  assert.equal(c.buildings.length,6);assert.ok(!c.markings.some(m=>m.kind==='parking'));
  assert.equal(c.buildings.filter(b=>b.recipe===BUNGALOW_RECIPE).length,3);
  assert.equal(c.buildings.filter(b=>b.recipe===COTTAGE_RECIPE).length,3);
  assert.deepEqual(BUILDING_CATALOG[BUNGALOW_RECIPE].furniture,BUILDING_CATALOG[COTTAGE_RECIPE].furniture);
  assert.deepEqual(BUILDING_CATALOG[BUNGALOW_RECIPE].navigation,BUILDING_CATALOG[COTTAGE_RECIPE].navigation);
  assert.deepEqual(compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry,c);
  assert.equal(new Set(c.buildings.map(b=>c.lots.find(l=>l.id===b.lot).profile)).has('custom'),true);
  assert.equal(new Set(w.streets.lots.filter(l=>w.streets.buildings.some(b=>b.lot===l.id)).map(l=>l.width)).size,3);
  for(const b of c.buildings){
    assert.equal(b.kind,'home');assert.equal(b.parking.length,1);assert.equal(b.slots.filter(s=>s.role==='sleep').length,2);
    const p=c.parking.find(p=>p.building===b.id),body=vehicleBody({...p.rearAxle,dx:p.front.x,dz:p.front.z},VEHICLE_PROFILES.car,.15);
    assert.ok(body.every(([x,z])=>inRect(p.bounds,x,z)));
    const lot=c.lots.find(l=>l.id===b.lot);assert.ok(inRect(lot.footprint,b.bounds.minX,b.bounds.minZ)&&inRect(lot.footprint,b.bounds.maxX,b.bounds.maxZ));
  }
  // Replace the selected houses on otherwise empty generated lots, all four
  // possible front directions, using a deliberately non-standard plot size.
  const base=generateWorld({...config,homes:0}),unplaced=compileWorld(base).streetGeometry;
  for(const recipe of [BUNGALOW_RECIPE,COTTAGE_RECIPE])for(const key of ['1,0','-1,0','0,1','0,-1']){
    const lot=unplaced.lots.find(l=>[Math.sign(l.sidewalkPort.x-l.entrance.x),Math.sign(l.sidewalkPort.z-l.entrance.z)].join(',')===key);
    const edited=structuredClone(base),raw=edited.streets.lots.find(l=>l.id===lot.id);
    raw.start+=(raw.width-10.25)/2;raw.width=10.25;raw.depth=16.9;
    edited.streets.buildings=[{id:'custom-home',lot:lot.id,recipe}];
    assert.equal(compileWorld(edited).streetGeometry.buildings[0].kind,'home');
    raw.depth=15;assert.throws(()=>compileWorld(edited),/home lot too small/);
  }
});

test('every residential furniture use position can be reached from street and back on both house designs',()=>{
  const k=new Kernel({...config,count:1,homes:6});
  const c=k.world.streetGeometry;
  // Cover the actual generated orientation mix, all furniture slots.
  for(const b of c.buildings){
    const lot=c.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort,approach=k.street.net.links.findIndex(l=>l.id===lot.id+':approach');
    k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=approach;k.grid.move(0,p.x,p.z);
    assert.equal(k.setTarget(k.id[0],...Object.values(transformPoint(b,-1.04,-3.3))),false);
    for(const slot of b.slots)for(const target of [slot.position,p]){
      const prior=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z),slot.id);
      for(let i=0;i<2600&&k.arrivals===prior;i++){
        k.step();
        assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8);
        if(i%120===0)assert.ok(k.verify());
        for(const wall of b.walls)assert.ok(!inRect({minX:wall.minX-WALK_RADIUS,maxX:wall.maxX+WALK_RADIUS,minZ:wall.minZ-WALK_RADIUS,maxZ:wall.maxZ+WALK_RADIUS},k.x[0],k.z[0]),slot.id+' wall '+wall.id);
      }
      assert.equal(k.arrivals,prior+1,slot.id);assert.ok(Math.hypot(k.x[0]-target.x,k.z[0]-target.z)<.16,slot.id);assert.ok(k.verify());
    }
  }
  const stats=k.stats().buildings;assert.equal(stats.homeEntries,60);assert.equal(stats.homeExits,60);assert.equal(stats.bedSlots,12);
});

test('home roof geometry batched, hide roofs preserves furniture, two roof axes',()=>{
  const buildings=compileWorld(generateWorld(config)).streetGeometry.buildings,texture=new THREE.Texture();
  const view=makeBuildingView(buildings,()=>{},async()=>({texture,tiles:new Map(),padding:8}));
  assert.equal(view.furnitureInstances.size,66);
  for(const mesh of view.group.children.filter(m=>m.isMesh)){
    const {position,normal}=mesh.geometry.attributes;assert.ok(position.count>0);
    assert.ok([...normal.array].every(Number.isFinite));assert.ok([...position.array].every(Number.isFinite));
    assert.ok(mesh.geometry.index.count%3===0);
  }
  const total=view.group.children.filter(m=>m.isMesh).length;view.hideRoofs(true);
  assert.ok(view.group.children.filter(m=>m.isMesh).some(m=>!m.visible));assert.ok(view.group.children.filter(m=>m.isMesh).filter(m=>m.isInstancedMesh).every(m=>m.visible));
  view.hideRoofs(false);assert.equal(view.group.children.filter(m=>m.isMesh).filter(m=>m.visible).length,total);
  view.dispose();
});

test('houses and active shops coexist; homes are not commercial venues, mixed benchmark remains valid',()=>{
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,homes:1}),/home count/);
  assert.throws(()=>validateConfig({...config,homes:501}),/home count/);
  assert.equal(parseOptions(['--layout=streets','--homes=6'],{}).config.homes,6);
  const k=new Kernel({...config,homes:6,shops:6,activities:true,count:1000,cars:100,buses:20,trafficDistribution:'distributed'});
  assert.equal(k.activities.venues.size,6);assert.equal(k.stats().buildings.initialHomeVisits,12);
  const ids=new Set(k.world.streetGeometry.buildings.map(b=>b.lot));assert.equal(ids.size,12);
  for(let i=0;i<3600;i++){k.step();if(i%600===0)assert.ok(k.verify());}
  assert.ok(k.verify());assert.equal(k.failedPlans,0);assert.equal(k.activities.stats().planFailures,0);
  assert.ok(k.stats().buildings.homeEntries>0);assert.ok(k.traffic.stats().turnsCompleted>0);
});

test('worker serves residential modules and resets homes without affecting shop counts',async()=>{
  const s=await createService({config:{...config,count:20,homes:2,shops:1},port:0,log:()=>{}});
  try{
    const base='http://127.0.0.1:'+s.address.port;
    assert.equal((await fetch(base+'/shared/houses.js')).status,200);
    const h=()=>fetch(base+'/health').then(r=>r.json());
    assert.equal((await h()).config.homes,2);
    assert.equal((await s.command('reset',{config:{...config,count:20,homes:0,shops:1}})).ok,true);
    const r=await h();assert.equal(r.config.homes,undefined);assert.equal(r.config.shops,1);
    assert.ok((await s.command('verify')).ok);
  }finally{await s.close();}
});
