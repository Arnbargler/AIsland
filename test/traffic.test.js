import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {vehicleBody,VEHICLE_PROFILES,inRect} from '../src/shared/mobility.js';
import {sweptBody,circleOverlaps,overlaps} from '../src/server/vehicle-collision.js';
import {encodeSnapshot,decodeSnapshot,readVehiclePose,HEADER,STRIDE,VEHICLE_STRIDE} from '../src/shared/protocol.js';
import * as THREE from 'three';
import {makeVehicleView} from '../src/client/vehicle-view.js';

const make=(count,cars,buses,size=500)=>new Kernel({...DEFAULT_CONFIG,layout:'streets',size,count,cars,buses});
const nearCenter=t=>t.junctions.filter(j=>j.turns.length===12).sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z))[0];
const turn=(j,a,b)=>j.turns.find(t=>t.path.from===a&&t.path.to===b);
function placeVehicle(t,v,l,s,next=l.turns[0]){
  assert.ok(!v.grant);v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.phase='lane';v.s=s;v.next=next;v.speed=0;
  v.pose={x:l.from.x+l.dx*s,z:l.from.z+l.dz*s,dx:l.dx,dz:l.dz};v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
}
function placePed(k,i,link,x,z,toX=x,toZ=z){
  k.x[i]=k.prevX[i]=x;k.z[i]=k.prevZ[i]=z;k.walkLink[i]=link;k.grid.move(i,x,z);assert.ok(k.setTarget(k.id[i],toX,toZ));
}
function crossingInfo(k,c){
  const edge=k.traffic.walkCross.findIndex(x=>x===c.i),l=k.street.net.links[edge],a=k.street.net.points[l.a],b=k.street.net.points[l.b];
  const horizontal=Math.abs(a.x-b.x)>Math.abs(a.z-b.z),mid={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
  const high=horizontal?(a.x>b.x?a:b):(a.z>b.z?a:b);
  const low=horizontal?{x:c.rect.minX-.04,z:mid.z}:{x:mid.x,z:c.rect.minZ-.04};
  assert.ok(inRect(l.safe,low.x,low.z));return {edge,mid,high,low};
}
function parkPedFar(k,j){
  const l=k.street.net.links.findIndex(l=>l.kind==='entrance'&&Math.hypot(k.street.net.points[l.b].x-j.x,k.street.net.points[l.b].z-j.z)>80);
  const p=k.street.net.points[k.street.net.links[l].b];placePed(k,0,l,p.x,p.z);k.active[0]=0;
}
test('pedestrian already on crossing has priority; a committed vehicle excludes new entry until rear clears',()=>{
  const k=make(2,1,0),t=k.traffic,j=nearCenter(t),v=t.vehicles[0],p=turn(j,0,2),c=p.crossings.find(c=>c.id===j.id+'-cross-0');
  const {edge,mid,high,low}=crossingInfo(k,c);
  placeVehicle(t,v,p.from,p.from.stops.car,p);
  placePed(k,0,edge,mid.x,mid.z,high.x,high.z);k.active[0]=0;
  // Keep the second actor away from this crossing until the first grant.
  const far=k.street.net.links.findIndex(l=>l.kind==='entrance'&&Math.abs(k.street.net.points[l.b].x-j.x)>80),f=k.street.net.points[k.street.net.links[far].b];
  placePed(k,1,far,f.x,f.z);k.active[1]=0;
  for(let i=0;i<60;i++)k.step();
  assert.equal(v.grant,null);assert.equal(v.s,p.from.stops.car);assert.ok(t.statsData.vehicleYields>=60);assert.ok(k.verify());
  const before=t.inspect(v.id);assert.equal(before.selected.blocker.kind,'pedestrian');assert.equal(before.selected.blocker.id,k.id[0]);assert.equal(before.selected.blocker.detail,'crossing-occupied');assert.equal(before.selected.waitSeconds,1);assert.equal(before.selected.waitReasons.pedestrian,1);
  assert.equal(before.waiting[0].id,v.id);assert.equal(before.selected.junction,j.id);
  k.active[0]=1;
  for(let i=0;i<900&&!v.grant;i++)k.step();
  assert.ok(v.grant);assert.ok(c.locks.has(v.slot));assert.ok(!t.crossOccupied(c));
  assert.ok(t.inspect(v.id).selected.longestCompleted.seconds>=1);
  placePed(k,1,edge,low.x,low.z,high.x,high.z);k.active[1]=1;
  // Approach the expanded curb boundary, then hold once entry is denied.
  for(let i=0;i<60&&!t.walkDenied(1);i++){k.step();assert.ok(!inRect(c.rect,k.x[1],k.z[1]));}
  assert.ok(t.walkDenied(1));
  const start={x:k.x[1],z:k.z[1]};
  for(let i=0;i<60;i++){k.step();assert.ok(!inRect(c.rect,k.x[1],k.z[1]));assert.ok(k.verify());}
  assert.ok(Math.hypot(k.x[1]-start.x,k.z[1]-start.z)<.001,'wait at curb instead of oscillating');
  assert.ok(t.statsData.pedestrianYields>=60);
  for(let i=0;i<900&&v.grant;i++)k.step();
  assert.equal(v.grant,null);assert.ok(!c.locks.has(v.slot));assert.ok(v.s>=v.profile.rear);
  for(let i=0;i<120&&!inRect(c.rect,k.x[1],k.z[1]);i++)k.step();
  assert.ok(inRect(c.rect,k.x[1],k.z[1]));assert.ok(k.verify());
});
test('compatible opposing car/bus turns granted together, perpendicular conflict waits, actual clearance before release',()=>{
  const k=make(1,2,1),t=k.traffic,j=nearCenter(t);parkPedFar(k,j);
  const [a,b,c]=t.vehicles,ab=turn(j,0,2),ba=turn(j,2,0),perp=turn(j,1,3);
  for(const [v,p] of [[a,ab],[b,ba],[c,perp]])placeVehicle(t,v,p.from,p.from.stops[v.name],p);
  k.step();assert.ok(a.grant&&b.grant);assert.equal(c.grant,null);assert.equal(c.waitReason,'conflict');assert.equal(t.statsData.compatibleGrants,1);
  const inspect=t.inspect(c.id);assert.equal(inspect.selected.blocker.detail,'conflicting-turn');assert.ok([a.id,b.id].includes(inspect.selected.blocker.id));assert.equal(inspect.chain[0].id,inspect.selected.blocker.id);
  assert.ok(k.verify());let third=false;
  for(let i=0;i<1200;i++){k.step();if(c.grant?.turn===perp)third=true;if(i%30===0)assert.ok(k.verify());if(third&&t.statsData.crossingsCleared>=3)break;}
  assert.ok(third);assert.ok(t.statsData.turnsCompleted>=3);assert.ok(t.statsData.crossingsCleared>=3);
});
test('full exits keep the vehicle behind the crossing; swept rectangles reject conflicts',()=>{
  const k=make(1,4,0),t=k.traffic,j=nearCenter(t),p=turn(j,0,2),[a,b,c,d]=t.vehicles;parkPedFar(k,j);
  placeVehicle(t,a,p.from,p.from.stops.car,p);placeVehicle(t,b,p.to,b.profile.rear+.3);
  placeVehicle(t,c,turn(j,0,1).to,c.profile.rear+.3);
  placeVehicle(t,d,turn(j,0,3).to,d.profile.rear+.3);
  assert.equal(t.grantReason(a),'exit');assert.equal(t.grant(a),'exit');assert.ok(!a.grant);
  const s=a.s;k.step();assert.equal(a.s,s);assert.ok(!a.grant);
  const info=t.inspect(a.id);assert.equal(info.selected.blocker.detail,'exit-occupied');assert.equal(info.selected.blocker.id,b.id);assert.equal(info.chain[0].id,b.id);
  assert.ok(info.selected.turnChecks.every(c=>!c.eligible));assert.equal(info.terminal.id,b.id);
  assert.equal(a.next,p);assert.equal(a.waitSince,k.tick);
  placeVehicle(t,b,p.to,Math.min(p.to.stops.car,20));
  assert.equal(t.grantReason(a),'');k.step();assert.equal(a.grant.turn,p);assert.equal(t.stats().alternateTurns,0);assert.ok(k.verify());
  const pose={x:0,z:0,dx:1,dz:0},next={...pose,x:.08};
  const hull=sweptBody(pose,next,VEHICLE_PROFILES.car);
  assert.ok(circleOverlaps(hull,VEHICLE_PROFILES.car.front+.07,0,.01));
  assert.ok(!circleOverlaps(hull,0,4,.35));
  assert.ok(overlaps(hull,vehicleBody({x:4.2,z:0,dx:1,dz:0},VEHICLE_PROFILES.car)));
});
test('only a blocked exit allows a wandering car to change its turn, with no stale wait',()=>{
  const k=make(1,2,0),t=k.traffic,j=nearCenter(t),p=turn(j,0,2),[a,b]=t.vehicles;parkPedFar(k,j);
  placeVehicle(t,a,p.from,p.from.stops.car,p);placeVehicle(t,b,p.to,b.profile.rear+.3);
  const snapshot=t.inspect(a.id),checks=snapshot.selected.turnChecks;
  assert.equal(checks[0].turn,p.id);assert.equal(checks[0].eligible,false);
  assert.equal(checks.filter(c=>c.eligible).length,2);
  const rng=t.randomState;
  k.step();
  assert.ok(a.grant&&a.grant.turn===a.next&&a.next!==p);
  assert.ok(checks.find(c=>c.turn===a.next.id).eligible);
  assert.equal(t.randomState,rng);
  assert.equal(a.waitSince,0);assert.equal(a.stoppedTicks,0);assert.equal(a.blockerId,0);
  assert.equal(t.statsData.exitWaits,0);assert.equal(t.inspect(a.id).selected.blocker,null);
  assert.equal(t.stats().alternateTurns,1);assert.ok(k.verify());
  assert.deepEqual(t.inspect(a.id).selected.reservedCrossings,a.next.crossings.map(c=>c.id));
});

test('small live fleet and 1,000 pedestrians progress deterministically with no invariant failures',()=>{
  const a=make(1000,16,4,1000),b=make(1000,16,4,1000);
  for(let i=0;i<600;i++){a.step();b.step();}assert.equal(a.digest(),b.digest());assert.ok(b.verify());
  for(let i=600;i<3600;i++){a.step();if(i%120===0)assert.ok(a.verify());}
  assert.ok(a.verify());assert.ok(a.arrivals>1500);const s=a.traffic.stats();
  assert.ok(s.turnsCompleted>15&&s.vehicleYields>0&&s.pedestrianYields>0);assert.ok(s.moving>0);
  assert.ok(s.crossingsCleared<=s.turnsCompleted);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,layout:'streets',cars:1001,buses:1}),/vehicle count/);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,cars:1}),/vehicle count/);
});
test('mixed binary keyframe round trip, vehicle geometry batch counts and malformed packet rejection',()=>{
  const k=make(10,2,1),f=decodeSnapshot(encodeSnapshot(k,1,1234));
  assert.equal(f.count,10);assert.equal(f.vehicleCount,3);assert.equal(f.bytes,HEADER+10*STRIDE+3*VEHICLE_STRIDE);
  for(let i=0;i<f.vehicleCount;i++){
    const p=readVehiclePose(f,i),v=k.traffic.vehicles[i];assert.equal(p.id,v.id);assert.equal(p.type,v.type);assert.ok(Math.hypot(p.x-v.pose.x,p.z-v.pose.z)<.001);
  }
  const view=makeVehicleView();view.capture(f,false);view.render(1);
  assert.equal(view.count,3);assert.equal(view.group.children.filter(m=>m.isInstancedMesh).length,8);
  assert.equal(view.group.children.filter(m=>m.isInstancedMesh).reduce((n,m)=>n+m.count,0),21);const chosen=k.traffic.vehicles[0];const ray=new THREE.Ray(new THREE.Vector3(chosen.pose.x,10,chosen.pose.z),new THREE.Vector3(0,-1,0));
  assert.equal(view.pick(ray),chosen.id);view.select(chosen.id);view.render(1);assert.ok(view.group.children.find(m=>m.isLineLoop).visible);view.select(0);assert.ok(!view.group.children.find(m=>m.isLineLoop).visible);view.dispose();
  const b=encodeSnapshot(k,2);new DataView(b).setUint16(36,2001,true);assert.throws(()=>decodeSnapshot(b));
  const c=encodeSnapshot(k,3);new DataView(c).setUint8(HEADER+10*STRIDE+16,99);assert.throws(()=>readVehiclePose(decodeSnapshot(c),0));
});

test('2,000 vehicle stress configuration spawns, moves and encodes without overlap or render overflow',()=>{
  const k=make(1000,1000,1000,1000),t=k.traffic;
  assert.ok(k.verify());for(let i=0;i<120;i++)k.step();assert.ok(k.verify());
  assert.equal(t.vehicles.length,2000);assert.equal(t.stats().cars,1000);assert.equal(t.stats().buses,1000);
  const digest=k.digest(),i=t.inspect(t.vehicles[1999].id);assert.equal(i.total,2000);assert.ok(i.waiting.length<=20&&i.longest.length<=5);assert.equal(k.digest(),digest);
  const f=decodeSnapshot(encodeSnapshot(k,1));assert.equal(f.vehicleCount,2000);assert.equal(f.bytes,HEADER+1000*STRIDE+2000*VEHICLE_STRIDE);
  const view=makeVehicleView(1000,1000);view.capture(f,false);view.render(1);assert.equal(view.count,2000);
  assert.equal(view.group.children.filter(m=>m.isInstancedMesh).reduce((n,m)=>n+m.count,0),14000);view.dispose();
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,layout:'streets',cars:1,buses:1001}),/vehicle count/);
});
test('inspector records leader wait and bounded reason history without mutating motion',()=>{
  const k=make(1,2,0),t=k.traffic,j=nearCenter(t),p=turn(j,0,2),[a,b]=t.vehicles;parkPedFar(k,j);
  placeVehicle(t,b,p.from,p.from.stops.car,p);placeVehicle(t,a,p.from,b.s-b.profile.rear-a.profile.front-1.4,p);
  // Hold the leader with a real pedestrian in the crossing.
  const c=p.crossings[0],{edge,mid,high}=crossingInfo(k,c);placePed(k,0,edge,mid.x,mid.z,high.x,high.z);k.active[0]=0;
  for(let i=0;i<120;i++)k.step();assert.equal(a.waitReason,'leader');
  let x=t.inspect(a.id);assert.equal(x.selected.blocker.id,b.id);assert.equal(x.selected.blocker.detail,'following-gap');assert.equal(x.chain[0].id,b.id);assert.equal(x.chain[0].reason,'pedestrian');assert.equal(x.selected.waitReasons.leader,2);assert.ok(k.verify());
  const digest=k.digest();for(let i=0;i<5;i++)t.inspect(a.id);assert.equal(k.digest(),digest);
  assert.throws(()=>t.inspect(123),/not found/);
});

test('traffic distribution validates and preserves the legacy centralized config',()=>{
  const c={...DEFAULT_CONFIG,layout:'streets'};
  assert.deepEqual(validateConfig({...c,trafficDistribution:'centralized'}),validateConfig(c));
  assert.equal(validateConfig({...c,trafficDistribution:'distributed'}).trafficDistribution,'distributed');
  assert.throws(()=>validateConfig({...c,trafficDistribution:'unknown'}),/traffic distribution/);
  assert.throws(()=>validateConfig({...c,trafficDistribution:null}),/traffic distribution/);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,trafficDistribution:'distributed'}),/requires streets/);
});

test('distributed fleet spawns across the city and may turn away from the center deterministically',()=>{
  const c={...DEFAULT_CONFIG,layout:'streets',count:100,cars:16,buses:4};
  const legacy=new Kernel(c),central=new Kernel({...c,trafficDistribution:'centralized'});
  const a=new Kernel({...c,trafficDistribution:'distributed'}),b=new Kernel({...c,trafficDistribution:'distributed'});
  assert.equal(central.digest(),legacy.digest());
  const t=a.traffic,dist=l=>Math.hypot(l.to.x-t.center.x,l.to.z-t.center.z);
  assert.ok(t.stats().centerVehicles<central.traffic.stats().centerVehicles);
  assert.ok(t.vehicles.some(v=>dist(v.lane)>400));
  // A lane beyond the old review radius has both inward and outward choices.
  const l=t.lanes.find(l=>dist(l)>220&&l.turns.some(p=>dist(p.to)<dist(l)-1)&&l.turns.some(p=>dist(p.to)>dist(l)+1));
  assert.ok(l);
  const outward=l.turns.findIndex(p=>dist(p.to)>dist(l)+1),fraction=(outward+.5)/l.turns.length;
  const probe={lane:l},originalRandom=t.random;t.random=()=>fraction;
  t.chooseTurn(probe);assert.equal(probe.next,l.turns[outward]);t.random=originalRandom;
  const ct=central.traffic,cl=ct.lanes[l.i],cp={lane:cl};ct.random=()=>fraction;
  ct.chooseTurn(cp);assert.ok(dist(cp.next.to)<dist(cl)-1);
  assert.equal(a.digest(),b.digest());
  for(let i=0;i<1800;i++){a.step();b.step();if(i%300===0)assert.ok(a.verify());}
  assert.ok(a.verify()&&b.verify());assert.equal(a.digest(),b.digest());
  assert.ok(t.stats().turnsCompleted>0);assert.equal(t.stats().collisionStops,0);
});
