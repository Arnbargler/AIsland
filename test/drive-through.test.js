import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.equal(g.driveThroughs.length,1);assert.equal(b.door.leaves,2);assert.equal(b.parking.length,0);
  assert.equal(b.slots.filter(s=>s.role==='dine').length,12);assert.deepEqual(b.slots.filter(s=>s.role==='work').map(s=>s.job).sort(),['cook','server','server']);
  assert.equal(b.lighting.circuits.length,3);
  assert.ok(site.entryClear<site.order&&site.order<site.pickup&&site.pickup<site.exitHold&&site.exitHold<site.motion.length);
  assert.equal(site.drives.length,2);assert.equal(g.markings.filter(r=>r.kind==='drive-through').length,8);assert.ok(site.markings.every(r=>site.paving.some(p=>fits(r,p))));assert.ok(site.paving.every(r=>fits(r,lot.bounds)&&!overlap(r,b.bounds)));
  for(const d of site.drives){assert.ok(!g.crossings.some(r=>overlap(r,d.bounds)));assert.ok(!g.lamps.some(l=>inRect(d.bounds,l.x,l.z)));}
  for(const id of ['burger-terracotta','burger-concrete','burger-metal','burger-menu'])assert.ok(b.parts.some(p=>p.material===id));
  const textures=buildBuildingTextures().manifest.materials;
  assert.equal(new Set(textures.filter(t=>t.id.startsWith('burger-')).map(t=>t.rgbSha256)).size,4);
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
    const k=new Kernel({...config,count:100,cars:80,buses:5,freeWalking}),d=k.traffic.driveThroughs;
    d.visitChance=1;
    for(let i=0;i<12000;i++){k.step();if(i%300===0)assert.ok(k.verify(),'clearance at '+i);}
    assert.ok(k.verify());assert.ok(d.counters.entered>=2,JSON.stringify(d.stats()));assert.ok(d.counters.completed>=1,JSON.stringify(d.stats()));
    assert.equal(d.counters.entered-d.counters.completed,d.sites.reduce((n,s)=>n+s.lane.occupants.size,0));
    assert.equal(k.traffic.vehicles.length,85);
  }
});
