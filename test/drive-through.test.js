import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeBuildingView} from '../src/client/building-view.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {lanePose} from '../src/server/traffic-lanes.js';
import {inRect,VEHICLE_PROFILES,vehicleBody} from '../src/shared/mobility.js';
import {overlap,fits} from '../src/shared/planar.js';
import {buildBuildingTextures} from '../tools/building-textures.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:500,shops:4,mediumShops:2,curvedRoads:true,irregularRoads:true,count:1,cars:1,buses:0};
function setCar(t,v,l,s){
  v.lane.occupants.delete(v.slot);v.lane=l;v.s=s;v.phase='lane';v.grant=null;v.speed=0;l.occupants.add(v.slot);
  v.pose=lanePose(l,s);v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);t.chooseTurn(v);
}
test('Burger World defines original modular fixtures and a validated private lane, without moving roads',()=>{
  const w=generateWorld(config),original=generateWorld({...config,mediumShops:0,shops:0});
  assert.deepEqual(w,generateWorld(config));assert.deepEqual(w.streets.nodes,original.streets.nodes);assert.deepEqual(w.streets.edges,original.streets.edges);
  const g=compileWorld(w).streetGeometry,b=g.buildings.find(b=>b.recipe==='burger-world-v1'),site=g.driveThroughs[0],lot=g.lots.find(l=>l.id===b.lot);
  assert.equal(g.driveThroughs.length,1);
  assert.equal(b.navigation.setback,2);assert.deepEqual([lot.frame.width,lot.frame.depth],[20,19]);
  assert.equal(b.driveThrough.laneWidth,3.2);assert.ok(site.drives.every(d=>d.width<9));assert.equal(b.door.leaves,2);assert.equal(b.parking.length,0);
  assert.equal(b.slots.filter(s=>s.role==='dine').length,12);assert.deepEqual(b.slots.filter(s=>s.role==='work').map(s=>s.job).sort(),['cook','server','server']);
  assert.equal(b.lighting.circuits.length,3);
  assert.equal(b.furniture.filter(f=>f.model==='order-counter-v1').length,2);
  assert.equal(b.slots.filter(s=>s.role==='checkout').length,2);
  assert.ok(!b.parts.some(p=>p.id.startsWith('kitchen-partition')||p.id==='kitchen-header'));
  assert.ok(b.parts.some(p=>p.id==='tower-soffit'));
  assert.ok(site.entryClear<site.order&&site.order<site.pickup&&site.pickup<site.exitHold&&site.exitHold<site.motion.length);
  assert.equal(site.drives.length,2);assert.equal(g.markings.filter(r=>r.kind==='drive-through').length,8);assert.ok(site.markings.every(r=>site.paving.some(p=>fits(r,p))));assert.ok(site.paving.every(r=>fits(r,lot.bounds)&&!overlap(r,b.bounds)));
  for(const d of site.drives){assert.ok(!g.crossings.some(r=>overlap(r,d.bounds)));assert.ok(!g.lamps.some(l=>inRect(d.bounds,l.x,l.z)));}
  for(const id of ['burger-terracotta','burger-concrete','burger-metal','burger-menu'])assert.ok(b.parts.some(p=>p.material===id));
  const textures=buildBuildingTextures().manifest.materials;
  assert.equal(new Set(textures.filter(t=>t.id.startsWith('burger-')).map(t=>t.rgbSha256)).size,4);
});
test('Burger World has textured roof undersides and a closed triangular front, visible from below and outside',()=>{
  const b=compileWorld(generateWorld(config)).streetGeometry.buildings.find(b=>b.recipe==='burger-world-v1');
  const view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
  try{
    view.group.updateMatrixWorld(true);
    const at=(x,y,z)=>new THREE.Vector3(b.origin.x+b.right.x*x+b.front.x*z,y,b.origin.z+b.right.z*x+b.front.z*z);
    const under=new THREE.Raycaster(at(2.4,1.5,.34),new THREE.Vector3(0,1,0)).intersectObjects(view.roofs,false)[0];
    assert.ok(under,'the overhang must show a down-facing roof polygon');
    assert.equal(under.object.material.name,'burger-metal');assert.ok(under.face.normal.y<-.8);assert.ok(under.point.y>4.5&&under.point.y<5.8);
    const front=new THREE.Vector3(-b.front.x,0,-b.front.z),gable=new THREE.Raycaster(at(4.25,5.23,3),front).intersectObjects(view.roofs,false)[0];
    assert.ok(gable);assert.equal(gable.object.material.name,'burger-terracotta');assert.ok(gable.point.distanceTo(at(4.25,5.23,.12))<.01);
  }finally{view.dispose();}
});
test('two cash registers, dining, cook and the relocated kitchen switch are physically reachable',()=>{
  const k=new Kernel({...config,cars:0,buses:0}),g=k.world.streetGeometry,b=g.buildings.find(b=>b.recipe==='burger-world-v1');
  const lot=g.lots.find(l=>l.id===b.lot),link=k.street.net.links.findIndex(l=>l.id===lot.id+':approach'),p=lot.sidewalkPort;
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);
  for(const [id,position] of [...b.slots.map(s=>[s.id,s.position]),...b.lighting.switches.map(s=>[s.id,s.approach])])for(const target of [position,p]){
    const before=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z),id);
    for(let t=0;t<3600&&k.arrivals===before;t++)k.step();
    assert.equal(k.arrivals,before+1,id);assert.ok(Math.hypot(k.x[0]-target.x,k.z[0]-target.z)<.15,id);assert.ok(k.verify(),id);
  }
});
test('drive-through service completes in real physical motion with stable vehicle ID, order and pickup timers',()=>{
  const k=new Kernel(config),t=k.traffic,d=t.driveThroughs,s=d.sites[0],v=t.vehicles[0];k.active[0]=0;d.visitChance=1;
  setCar(t,v,s.road,s.entry-.1);const id=v.id,originalNext=v.next;
  let orderedAt=0,pickupAt=0,enteredAt=0;
  for(let i=0;i<6000&&!d.counters.completed;i++){
    const p={...v.pose};k.step();
    assert.ok(Math.hypot(v.pose.x-p.x,v.pose.z-p.z)<=8/k.config.hz+1e-7,'discontinuous move');
    if(i%120===0)assert.ok(k.verify());
    if(v.lane.site&&!enteredAt)enteredAt=k.tick;
    if(v.driveStage==='ordering'&&!orderedAt){orderedAt=k.tick;assert.ok(v.driveDue-k.tick>=4*k.config.hz&&v.driveDue-k.tick<=8*k.config.hz);}
    if(v.driveStage==='collecting'&&!pickupAt){pickupAt=k.tick;assert.ok(v.driveDue-k.tick>=8*k.config.hz&&v.driveDue-k.tick<=15*k.config.hz);}
  }
  assert.ok(enteredAt&&orderedAt>enteredAt&&pickupAt>orderedAt);assert.equal(d.counters.completed,1);
  assert.equal(v.id,id);assert.equal(v.lane,s.road);assert.equal(v.next,originalNext);assert.ok(k.verify());
});
test('pedestrian occupancy and unsafe merge space deny actual entry/exit; full queue bypasses the road',()=>{
  const k=new Kernel({...config,cars:2}),t=k.traffic,d=t.driveThroughs,s=d.sites[0],[car,other]=t.vehicles;d.visitChance=1;
  setCar(t,car,s.road,s.entry);k.active[0]=0;
  const r=s.entryRect,p={x:(r.minX+r.maxX)/2,z:(r.minZ+r.maxZ)/2};
  k.x[0]=p.x;k.z[0]=p.z;k.grid.move(0,p.x,p.z);
  car.drivePlan=s;assert.equal(d.enter(car),false);assert.equal(car.lane,s.road);
  const old=k.world.streetGeometry.pedestrian.points.find(x=>!inRect(s.walkBounds,x.x,x.z));k.x[0]=old.x;k.z[0]=old.z;k.grid.move(0,old.x,old.z);
  car.drivePlan=s;assert.ok(d.enter(car));assert.equal(s.entryOwner,car.slot);
  assert.equal(d.walkClear(p.x+20,p.z,p.x,p.z),false,'committed car protects sidewalk');
  other.driveSeen=null;setCar(t,other,s.road,s.entry-.2);assert.equal(d.candidate(other),null);
  assert.ok(d.counters.fullBypass>0);
  setCar(t,other,s.road,s.exit);assert.equal(d.mergeCheck(car,s),'exit');
  assert.ok(!d.room(s));
});
test('mixed free walking and ordinary sidewalk traffic repeatedly completes drive-through trips without collision',()=>{
  for(const freeWalking of [false,true]){
    const k=new Kernel({...config,mediumShops:3,count:100,cars:80,buses:5,freeWalking}),d=k.traffic.driveThroughs;
    d.visitChance=1;
    for(let i=0;i<12000;i++){k.step();if(i%300===0)assert.ok(k.verify(),'clearance at '+i);}
    assert.ok(k.verify());assert.ok(d.counters.entered>=2,JSON.stringify(d.stats()));assert.ok(d.counters.completed>=1,JSON.stringify(d.stats()));
    assert.equal(d.counters.entered-d.counters.completed,d.sites.reduce((n,s)=>n+s.lane.occupants.size,0));
    assert.ok(d.counters.fuelEntered>0,JSON.stringify(d.stats()));assert.ok(d.counters.fuelCompleted>0,JSON.stringify(d.stats()));
    assert.equal(k.traffic.vehicles.length,85);
  }
});

test('Fuel Box is a compact mixed destination with a pedestrian entrance, two fuel stops and canopy lights',()=>{
  const k=new Kernel({...config,mediumShops:3,cars:0,buses:0}),g=k.world.streetGeometry,b=g.buildings.find(b=>b.recipe==='fuel-box-v1');
  const site=g.driveThroughs.find(s=>s.service==='fuel'),lot=g.lots.find(l=>l.id===b.lot);
  assert.equal(g.driveThroughs.length,2);assert.deepEqual([lot.frame.width,lot.frame.depth],[22,16]);
  assert.equal(site.capacity,2);assert.ok(site.entryClear<site.order&&site.order<site.pickup&&site.pickup<site.exitHold);
  assert.equal(b.lighting.fixtures.filter(f=>f.canopy).length,2);assert.ok(b.lighting.circuits.find(c=>c.label==='Forecourt').initial);assert.equal(b.furniture.filter(f=>f.model==='checkout-v1').length,1);
  assert.ok(b.parts.some(p=>p.id==='canopy-soffit'));assert.equal(b.parts.filter(p=>p.id.endsWith('-face')&&p.material==='fuel-pump-face').length,4);
  const link=k.street.net.links.findIndex(l=>l.id===lot.id+':approach'),p=lot.sidewalkPort;
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);
  for(const [id,position] of [...b.slots.map(s=>[s.id,s.position]),...b.lighting.switches.map(s=>[s.id,s.approach])])for(const target of [position,p]){
    const before=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z),id);
    for(let i=0;i<3600&&k.arrivals===before;i++)k.step();
    assert.equal(k.arrivals,before+1,id);assert.ok(k.verify(),id);
  }
});
test('Fuel Box fills the far pump first, lets another car refuel upstream, then safely merges both',()=>{
  const k=new Kernel({...config,mediumShops:3,cars:2}),t=k.traffic,d=t.driveThroughs,s=d.sites.find(s=>s.service==='fuel'),[v,w]=t.vehicles;
  k.active[0]=0;d.visitChance=0;assert.ok(!inRect(s.walkBounds,k.x[0],k.z[0]));
  setCar(t,v,s.road,s.entry);v.drivePlan=s;assert.ok(d.enter(v));assert.equal(v.fuelStation,s.pickup);
  // Keep second car well clear of site until the first reaches its pump.
  const remote=t.lanes.find(l=>l!==s.road&&!l.site&&!l.destinations);setCar(t,w,remote,remote.length/2);
  for(let i=0;i<3600&&v.driveStage!=='fueling';i++)k.step();
  assert.equal(v.driveStage,'fueling');assert.ok(d.room(s));assert.ok(k.verify());
  for(let i=0;i<600&&w.grant;i++)k.step();assert.equal(w.grant,null);
  setCar(t,w,s.road,s.entry);w.drivePlan=s;assert.ok(d.enter(w));assert.equal(w.fuelStation,s.order);
  assert.ok(!d.room(s));let second=false;
  for(let i=0;i<9000&&d.counters.fuelCompleted<2;i++){
    k.step();if(w.driveStage==='fueling'){second=true;assert.ok(Math.abs(w.s-s.order)<1e-5);}
    if(i%120===0)assert.ok(k.verify(),i);
  }
  assert.ok(second);assert.equal(d.counters.fuelCompleted,2);assert.equal(d.counters.fueled,2);assert.equal(d.counters.ordered,0);assert.ok(k.verify());
});
