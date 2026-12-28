import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {parseOptions} from '../src/server/index.js';
import {SURFACE} from '../src/server/walking-space.js';
import {walkingPreferences} from '../src/server/free-walking.js';
import {vehicleBody,inRect} from '../src/shared/mobility.js';
import {transformPoint} from '../src/shared/buildings.js';
import {lanePose} from '../src/server/traffic-lanes.js';

const config={...DEFAULT_CONFIG,layout:'streets',count:4,cars:0,buses:0,pedestrianRecovery:true,freeWalking:true};
function place(k,i,link,p,goal=p,active=false){
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=link;k.grid.move(i,p.x,p.z);
  k.street.assign(i,[{link,x:goal.x,z:goal.z}]);k.active[i]=active?1:0;k.free?.refresh(i);
}
function basis(k,link){
  const l=k.street.net.links[link],a=k.street.net.points[l.a],b=k.street.net.points[l.b],dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
  return {l,point:(d,side=0)=>({x:a.x+dx*d-dz*side,z:a.z+dz*d+dx*side})};
}
function step(k){
  const factor=k.free?.factor(0)??1,old=k.recovery.counters.decisions;
  k.step();
  assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]*factor/k.config.hz+1e-7,'physical speed cap');
  assert.ok(k.recovery.counters.decisions-old<=k.recovery.budget);
  if(k.tick%60===0)assert.ok(k.verify(),'clearance at '+k.tick);
}
function at(k,i,p){return Math.hypot(k.x[i]-p.x,k.z[i]-p.z)<.081;}
function placeCar(k,v,l,s){
  const t=k.traffic;assert.ok(!v.grant);v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.phase='lane';v.s=s;v.next=l.turns[0];v.speed=0;
  v.pose=lanePose(l,s);v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
}
test('free outdoor walking is explicit, enables recovery, preserves old canonical configs, and personality changes preference not physics',()=>{
  assert.deepEqual(validateConfig({...config,freeWalking:false}),validateConfig({...config,freeWalking:undefined}));
  assert.equal(validateConfig({...config,pedestrianRecovery:false}).pedestrianRecovery,true);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,freeWalking:true}),/requires streets/);
  assert.throws(()=>validateConfig({...config,freeWalking:'yes'}),/boolean/);
  assert.equal(parseOptions(['--layout=streets','--free-walking=1'],{}).config.freeWalking,true);
  assert.equal(parseOptions([],{LAYOUT:'streets',FREE_WALKING:'1'}).config.freeWalking,true);
  assert.throws(()=>parseOptions(['--layout=streets','--free-walking=2'],{}),/0 or 1/);
  const cautious=walkingPreferences({patience:100,anxiety:100,rebelliousness:0,assertiveness:0,persistence:100});
  const bold=walkingPreferences({patience:0,anxiety:0,rebelliousness:100,assertiveness:100,persistence:0});
  assert.ok(cautious.roadWaitSeconds>bold.roadWaitSeconds&&cautious.roadCost>bold.roadCost&&cautious.reconsiderSeconds>bold.reconsiderSeconds&&cautious.reach<bold.reach);
});
test('blocked marked crossing: original corridor stays obstructed; free walker goes outside stripes and reaches exact required target',()=>{
  for(const freeWalking of [false,true]){
    const k=new Kernel({...config,freeWalking}),link=k.street.net.links.findIndex(l=>l.kind==='crossing'),{l,point}=basis(k,link);
    const goal=point(l.length-.1);place(k,0,link,point(.2),goal,true);
    for(let i=1;i<4;i++)place(k,i,link,point(l.length/2,(i-2)*.72));
    const blockers=[1,2,3].map(i=>[k.x[i],k.z[i]]);
    assert.ok(k.verify());let unmarked=false,done=false;
    for(let i=0;i<2400;i++){
      step(k);assert.equal(k.tx[0],goal.x);assert.equal(k.tz[0],goal.z);
      if(k.free&&k.walkSurface[0]===SURFACE.road)unmarked=true;
      if(at(k,0,goal)){done=true;break;}
    }
    assert.equal(done,freeWalking);assert.equal(unmarked,freeWalking);
    assert.deepEqual([1,2,3].map(i=>[k.x[i],k.z[i]]),blockers);
    if(freeWalking){assert.ok(k.free.stats().unmarkedEntries>0&&k.free.stats().rejoins>0);assert.ok(k.inspectResident(k.id[0]).selected.freeWalking.lastDetour);}
    assert.ok(k.verify());
  }
});
test('a blocked sidewalk admits a slower grass bypass and rejoin, even for a cautious Sim',()=>{
  const k=new Kernel({...config,count:6}),link=k.street.net.links.findIndex(l=>l.kind==='sidewalk'&&l.length>18),{l,point}=basis(k,link);
  const m=l.length/2+4,probe=point(m,-2),sign=k.free.space.surface(probe.x,probe.z)===SURFACE.grass?-1:1;
  const p=(d,side=0)=>point(d,side*sign),goal=p(m+4);
  place(k,0,link,p(m-3),goal,true);
  for(let i=1;i<6;i++)place(k,i,link,p(m,-1.9+(i-1)*.73),goal);
  k.free.preferences.set(k.id[0],walkingPreferences({patience:100,anxiety:100,rebelliousness:0,assertiveness:45,persistence:100}));
  assert.ok(k.verify());let grass=false,grassMotion=false;
  for(let t=0;t<1800&&!at(k,0,goal);t++){
    const onGrass=k.walkSurface[0]===SURFACE.grass;step(k);
    if(onGrass){grass=true;assert.equal(k.free.factor(0),k.walkSurface[0]===SURFACE.grass ? .8 : 1);if(k.moved)grassMotion=true;}
    assert.equal(k.tx[0],goal.x);assert.equal(k.tz[0],goal.z);
  }
  assert.ok(at(k,0,goal)&&grass&&grassMotion);assert.ok(k.free.stats().grassEntries>0&&k.free.stats().rejoins>0);
  assert.equal(k.free.stats().unmarkedEntries,0);assert.ok(k.verify());
});
test('outdoor shell and lamp block sweeps; intended doorway still permits real entry/exit and an indoor furniture target',()=>{
  const k=new Kernel({...config,count:1,shops:1}),b=k.world.streetGeometry.buildings[0],n=k.street.net;
  const approach=n.links.findIndex(l=>l.id===b.lot+':approach'),p=transformPoint(b,b.navigation.doorX,2.5),slot=b.slots.find(s=>s.role==='browse');
  place(k,0,approach,p,b.navigation.outside);
  assert.ok(k.verify());const far=transformPoint(b,b.navigation.doorX,-4);
  assert.equal(k.free.space.clear(p.x,p.z,far.x,far.z),false,'shell cannot silently be entered from outdoor anchor');
  assert.equal(k.tryMove(0,Math.atan2(far.z-p.z,far.x-p.x),Math.hypot(far.x-p.x,far.z-p.z)),false);
  assert.ok(k.setTarget(k.id[0],slot.position.x,slot.position.z));
  for(let i=0;i<2400&&!at(k,0,slot.position);i++)step(k);
  assert.ok(at(k,0,slot.position));assert.equal(k.stats().buildings.entries,1);assert.equal(k.walkSurface[0],SURFACE.floor);
  assert.ok(k.setTarget(k.id[0],p.x,p.z));
  for(let i=0;i<2400&&!at(k,0,p);i++)step(k);
  assert.ok(at(k,0,p));assert.equal(k.stats().buildings.exits,1);assert.ok(k.verify());
  const lamp=k.world.streetGeometry.lamps[0];
  assert.equal(k.free.space.clear(lamp.x-1,lamp.z,lamp.x+1,lamp.z),false,'lamp base physically blocks free walking');
});
test('unmarked pedestrian actually brakes and stops lane traffic; approaching vehicle corridor cannot be entered from side',()=>{
  const k=new Kernel({...config,count:1,cars:1}),t=k.traffic,v=t.vehicles[0],lane=t.lanes.find(l=>!l.motion&&l.length>25),s=lane.length/2-6;
  placeCar(k,v,lane,s);const p=v.pose,anchor=k.street.net.links.findIndex(l=>l.kind==='sidewalk'&&l.length>5),a=basis(k,anchor).point(2);
  const front=v.profile.front,along=front+5;
  const road={x:p.x+p.dx*along,z:p.z+p.dz*along};
  place(k,0,anchor,road,a);assert.equal(k.walkSurface[0],SURFACE.road);assert.ok(k.verify());
  v.speed=5;
  const from={x:road.x-p.dz*2,z:road.z+p.dx*2},to={x:road.x-p.dz*.9,z:road.z+p.dx*.9};
  assert.equal(t.canWalkFree(0,from.x,from.z,to.x,to.z,false),false);
  assert.equal(k.free.counters.approachingVehicleWaits,0,'read-only probe');
  for(let i=0;i<240;i++)step(k);
  assert.ok(v.speed<.05);assert.equal(v.waitReason,'pedestrian');assert.equal(v.blockerId,k.id[0]);assert.equal(v.blockerDetail,'unmarked-road-ahead');
  assert.ok(k.free.stats().driverBrakeSteps>0&&k.free.stats().driverRoadYields>0);assert.ok(k.verify());
  // Once the real pedestrian leaves the lane, ordinary driving resumes.
  place(k,0,anchor,a,a);for(let i=0;i<60;i++)step(k);
  assert.ok(v.speed>0);assert.ok(k.verify());
});
test('live marked-crossing reservation checked from an unrelated outdoor anchor; unmarked space is not a blanket closure',()=>{
  const k=new Kernel({...config,count:1,cars:1}),t=k.traffic,v=t.vehicles[0],turn=t.turns.find(t=>t.path.kind==='straight'&&t.crossings.length),c=turn.crossings[0];
  const anchor=k.street.net.links.findIndex(l=>l.kind==='sidewalk'&&l.length>5),a=basis(k,anchor).point(2);
  place(k,0,anchor,a,a);placeCar(k,v,turn.from,turn.from.stops.car);v.next=turn;
  assert.equal(t.grant(v),'');assert.ok(c.locks.has(v.slot));
  const r=c.rect,horizontal=r.maxX-r.minX>r.maxZ-r.minZ;
  const p=horizontal?{x:r.minX-.02,z:(r.minZ+r.maxZ)/2}:{x:(r.minX+r.maxX)/2,z:r.minZ-.02};
  const nx=horizontal?p.x+.04:p.x,nz=horizontal?p.z:p.z+.04;
  assert.ok(!inRect(r,p.x,p.z)&&inRect(r,nx,nz));
  assert.equal(t.canWalkFree(0,p.x,p.z,nx,nz,false),false);
  assert.equal(t.waitingPedIds.size,0);
  assert.equal(t.canWalkFree(0,p.x,p.z,nx,nz,true),false);assert.ok(t.walkDenied(0));
  assert.ok(k.verify());
});
test('free city replay deterministic, real mixed movement, B/N inspection read-only and stable removal',()=>{
  const c={...config,count:256,shops:3,homes:4,cars:25,buses:5,residents:true,activities:true,trafficDistribution:'distributed'},a=new Kernel(c),b=new Kernel(c);
  for(let i=0;i<1200;i++){step(a);b.step();}
  assert.ok(a.verify()&&b.verify());assert.equal(a.digest(),b.digest());
  const before=a.digest(),s=a.stats(),i=a.inspectResident(a.id[0]).selected;
  assert.equal(Object.values(s.freeWalking.surfaces).reduce((x,y)=>x+y,0),a.count);
  assert.ok(s.freeWalking.detours>0&&s.freeWalking.roadEntries>0);assert.equal(s.failedPlans,0);
  assert.equal(i.freeWalking.preferences.roadWaitSeconds,walkingPreferences(i.traits).roadWaitSeconds);
  assert.equal(a.digest(),before);const id=a.id[0];assert.ok(a.remove(id));assert.ok(!a.free.preferences.has(id)&&!a.free.last.has(id));assert.ok(a.verify());
});
