import test from 'node:test';
import assert from 'node:assert/strict';
import {jerryBus} from './helpers/jerry-bus.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {vehicleBody} from '../src/shared/mobility.js';
import {OUTDOOR_RECOVERY} from '../src/server/outdoor-recovery.js';
import {segmentHitsHull,sweptBody} from '../src/server/vehicle-collision.js';

test('Jerry #107 clears trapped crossing physically, then committed bus completes and original required trip arrives',()=>{
  const {k,i,v,turn,goal,p}=jerryBus(),t=k.traffic,id=107,f=k.free;
  // An ordinary new crossing entry, or even a claimed vehicle ID before
  // the actual mutual wait occurs, is still forbidden.
  const into={x:p.x-.45,z:p.z};
  assert.equal(t.canWalkFree(i,p.x,p.z,into.x,into.z,false),false);
  assert.equal(t.canWalkFree(i,p.x,p.z,into.x,into.z,false,v.id),false);
  assert.equal(t.egress.size,0);
  const startS=v.s;let arrival=0,released=0,admitted=0,remembered=false,wasBlocked=false,wasHeld=false,usedExpanded=false;
  for(let n=0;n<1800;n++){
    const x=k.x[i],z=k.z[i],factor=f.factor(i),prev=v.pose;
    const before=f.advanced.counters.searches,probes=f.advanced.counters.probes;
    k.step();
    assert.ok(Math.hypot(k.x[i]-x,k.z[i]-z)<=k.speed[i]*factor/k.config.hz+1e-7,'no teleport');
    assert.ok(Math.hypot(v.pose.x-prev.x,v.pose.z-prev.z)<=8/k.config.hz+1e-7,'bus speed cap');
    assert.ok(f.advanced.counters.searches-before<=f.advanced.budget);
    assert.ok(f.advanced.counters.probes-probes<=f.advanced.budget*OUTDOOR_RECOVERY.maxProbes);
    if(v.blockerId===id&&v.blockerDetail==='unmarked-road-ahead')wasBlocked=true;
    if(t.egress.has(id)){
      admitted++;assert.equal(v.grant?.turn,turn);assert.ok(turn.crossings.every(c=>c.locks.has(v.slot)));
      assert.equal(v.s,startS);assert.ok(v.speed<.05);
      assert.equal(v.blockerDetail,'pedestrian-egress');wasHeld=true;
      assert.ok(k.verify(),'clearance while egress occupied');
    }
    if(!released&&!v.grant){released=k.tick;assert.equal(t.egress.size,0);assert.ok(turn.crossings.every(c=>!c.locks.has(v.slot)));}
    if(!usedExpanded&&f.advanced.counters.yieldPlans){
      const digest=k.digest(),n=k.inspectResident(id).selected;
      assert.equal(n.freeWalking.expanded.last.obstacle.id,v.id);
      assert.equal(n.freeWalking.expanded.last.kind,'yield');
      assert.ok(n.freeWalking.expanded.last.path.length>0);
      assert.ok(n.freeWalking.expanded.memories.some(m=>m.id===v.id&&Object.values(m.sides).some(s=>s.attempts>0)));
      assert.equal(k.digest(),digest,'inspection is observational');remembered=usedExpanded=true;
    }
    if(!k.arrivals){
      assert.equal(k.tx[i],goal.x);assert.equal(k.tz[i],goal.z);assert.equal(k.street.intents[i],'required');
    }else {arrival=k.tick;assert.equal(t.egress.size,0);break;}
    if(k.tick%60===0)assert.ok(k.verify());
  }
  assert.ok(usedExpanded&&remembered&&wasBlocked&&wasHeld&&admitted>0);
  assert.ok(released>0&&arrival>released,'bus clears and walker finishes the same trip');
  assert.ok(released/60<15&&arrival/60<25,'bounded reproduction of previous >60 s stall');
  assert.ok(f.advanced.counters.completed>0);
  assert.ok(f.advanced.counters.reservedEscapes>0&&f.advanced.counters.egressYieldSteps>0);
  assert.ok(!f.advanced.inspect(id).memories.some(m=>m.id===v.id),'moved vehicle memory invalidates');
  assert.ok(k.verify());
});

test('expanded physical search is rate/probe bounded, escalates 4/6/10m, and remembers actual failures privately',()=>{
  const {k,i,v}=jerryBus(),a=k.free.advanced,id=107,x=k.x[i],z=k.z[i],angle=Math.atan2(v.pose.z-z,v.pose.x-x);
  const fakeWaypoint={x:x+Math.cos(angle)*20,z:z+Math.sin(angle)*20};
  const s=k.recovery.state(i,fakeWaypoint,20);
  // Keep the real reservation closed: without a mutual-wait signal the
  // controller can only explore the actual narrow pocket. Force just the
  // scoring clock in this test so each tier can be exercised directly.
  for(const [tick,stale,reach] of [[240,4,4],[660,11,6],[1800,30,10]]){
    k.tick=tick;a.beginTick();const before=a.counters.probes;
    a.attempt(i,s,angle,20,stale);
    assert.equal(a.inspect(id).last.reach,reach);
    assert.ok(a.counters.probes-before<=OUTDOOR_RECOVERY.maxProbes);
    assert.ok(a.inspect(id).memories.length<=OUTDOOR_RECOVERY.maxMemories);
    assert.ok(a.inspect(id).last.obstacle.id);
    assert.equal(a.inspect(id+1).memories.length,0);
    if(s.freePlan){a.finish(i,s,'blocked');s.freeTarget=null;}
    const searches=a.counters.searches;a.attempt(i,s,angle,20,stale);
    assert.equal(a.counters.searches,searches,'per-resident retry deadline');
  }
  assert.ok(a.counters.expanded4===1&&a.counters.expanded6===1&&a.counters.expanded10===1);
  assert.ok(a.inspect(id).memories.some(m=>m.failedSearches>0||Object.values(m.sides).some(v=>v.failures>0)));
  assert.ok(k.verify());
  k.remove(id);assert.equal(a.people.size,0);assert.equal(k.traffic.egress.size,0);
});

test('swept polygon segment check includes pedestrian radius and is not just an AABB',()=>{
  const p={x:0,z:0,dx:1,dz:0},q={x:.08,z:0,dx:1,dz:0},profile={front:1,rear:1,width:2};
  const poly=sweptBody(p,q,profile);
  assert.equal(segmentHitsHull(0,1.2,2,1.2,poly),true);
  assert.equal(segmentHitsHull(0,1.6,2,1.6,poly),false);
  assert.equal(segmentHitsHull(-2,0,-1.2,0,poly),true);
});

test('cooperative egress excludes every other compatible grant holder’s remaining swept area',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',count:1,cars:2,buses:0,freeWalking:true}),t=k.traffic;
  const j=t.junctions.find(j=>j.id==='n-2-5'),ab=j.turns.find(t=>t.path.from===0&&t.path.to===2),ba=j.turns.find(t=>t.path.from===2&&t.path.to===0);
  const [a,b]=t.vehicles;
  for(const [v,turn] of [[a,ab],[b,ba]]){
    v.lane.occupants.delete(v.slot);v.lane=turn.from;v.lane.occupants.add(v.slot);v.phase='lane';
    v.s=v.lane.stops.car;v.speed=0;v.next=turn;
    v.pose={x:v.lane.from.x+v.lane.dx*v.s,z:v.lane.from.z+v.lane.dz*v.s,dx:v.lane.dx,dz:v.lane.dz};
    v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
  }
  assert.equal(t.grant(a),'');assert.equal(t.grant(b),'');
  const c=ab.crossings.find(c=>ba.crossings.includes(c));assert.ok(c.locks.has(a.slot)&&c.locks.has(b.slot));
  let own=false,other=false;
  for(let x=c.rect.minX+.1;x<c.rect.maxX;x+=.25)for(let z=c.rect.minZ+.1;z<c.rect.maxZ;z+=.25){
    const aClear=t.remainingClear(a,x,z,x,z),bClear=t.remainingClear(b,x,z,x,z);
    if(!aClear&&bClear){own=true;assert.ok(t.reservedEscapeClear(c,x,z,x,z,a.slot));}
    if(aClear&&!bClear){other=true;assert.equal(t.reservedEscapeClear(c,x,z,x,z,a.slot),false);}
  }
  assert.ok(own&&other);assert.equal(t.egress.size,0);assert.ok(k.verify());
});
