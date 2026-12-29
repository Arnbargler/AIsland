import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:400,count:1,clockRate:6,
  residents:true,life:true,cars:0,buses:0,freeWalking:true};
function hungry(k){
  const id=k.id[0],r=k.life.people.get(id);
  for(const key in r.need)r.need[key]=key==='hunger'?5:100;
  k.life.decisions.set(id,1);
  return {id,r,person:k.residents.people.get(id),action:()=>k.life.action(id)};
}
function until(k,done,max=36000){
  for(let i=0;i<max&&!done();i++){
    k.step();
    if(i%300===0)assert.ok(k.verify(),'clearance at '+k.tick);
  }
  assert.ok(done(),'missing transition at tick '+k.tick);
  assert.ok(k.verify());
}
function diner(freeWalking=true){
  const k=new Kernel({...config,mediumShops:2,activities:true,freeWalking});
  // The initial resident is employed. A new arrival has neither a job
  // nor a kitchen and has to find somewhere to eat.
  k.remove(k.id[0]);k.spawn();
  return {k,...hungry(k)};
}

test('a hungry walker cannot see or claim a table outside, then takes a nearby free seat and eats',()=>{
  const {k,id,r,action}=diner(),a=k.activities;
  const available=a.available.bind(a);
  a.available=(i,s)=>{
    if(s.role==='dine')assert.equal(a.inside(i)?.id,s.building,'no remote seat probes');
    return available(i,s);
  };
  until(k,()=>action()?.kind==='restaurant');
  const v=a.venues.get(action().venue);
  assert.equal(k.inspectResident(id).selected.slot,null);
  assert.equal(a.travel(0,action(),v.dining[0],'dine'),false);
  assert.equal(a.claims.size,0);assert.equal(a.canReconsider(0),true);
  until(k,()=>action()?.kind==='dine');
  assert.equal(a.inside(0),v);
  const seat=action().slot,distance=s=>Math.hypot(k.x[0]-s.position.x,k.z[0]-s.position.z);
  assert.ok(distance(seat)<=Math.min(...v.dining.map(distance))+.06);
  assert.equal(a.claims.get(seat.id),id);
  until(k,()=>action()?.phase==='using');
  const before=k.life.values(r).hunger;
  assert.ok(before<=5);assert.equal(k.life.counters.meals,0);
  until(k,()=>k.life.counters.restaurantMeals===1);
  assert.equal(k.life.counters.meals,1);assert.ok(k.life.values(r).hunger>before+55);
  assert.equal(action().kind,'leave');assert.equal(a.claims.size,0);
  assert.equal(a.counters.dines,1);assert.equal(k.life.counters.finished.eat,undefined);
});

for(const freeWalking of [true,false])test('a full room sends a hungry visitor to a different restaurant, recovery '+freeWalking,()=>{
  const {k,id,r,action}=diner(freeWalking),a=k.activities;
  until(k,()=>action()?.kind==='restaurant');
  const first=a.venues.get(action().venue);
  // The last place goes during the trip. Simulate a full dining room
  // through the same live availability query used for physical occupancy.
  const available=a.available.bind(a);let checks=0;
  a.available=(i,s)=>{
    if(s.role==='dine'&&s.building===first.id){
      assert.equal(a.inside(i),first);checks++;return false;
    }
    return available(i,s);
  };
  until(k,()=>action().kind==='leave');
  assert.ok(checks>0);assert.ok(k.life.recentlyDeclined(id,first));
  assert.equal(a.inside(0),first);assert.equal(a.claims.size,0);
  assert.equal(a.counters.dines,0);assert.equal(k.life.counters.meals,0);
  assert.ok(k.life.values(r).hunger<=5);
  until(k,()=>action().kind==='restaurant');
  assert.notEqual(action().venue,first.id);assert.equal(action().slot,null);
  assert.ok(!first.visitors.has(id));assert.ok(!a.inside(0));
  until(k,()=>k.life.counters.restaurantMeals===1);
  assert.equal(k.street.entries,2);assert.ok(k.street.exits>=1);
  assert.ok(k.life.values(r).hunger>55);
});

test('changed hunger on arrival and an interrupted dinner earn no meal credit',()=>{
  for(const interrupted of [false,true]){
    const {k,id,r,action}=diner();
    until(k,()=>action()?.kind==='restaurant');
    if(!interrupted){
      r.need.hunger=100;r.at=k.clock.elapsed;
      until(k,()=>action().kind==='leave');
      assert.equal(k.activities.counters.dines,0);
    }else{
      until(k,()=>action()?.phase==='using');
      const v=k.activities.venues.get(action().venue),due=action().due;
      assert.ok(k.setTarget(id,v.exits[0].x,v.exits[0].z));
      assert.ok(!k.activities.events.has(due));
      assert.ok(k.life.values(r).hunger<=5);
    }
    assert.equal(k.activities.claims.size,0);assert.equal(k.life.counters.meals,0);assert.ok(k.verify());
  }
});

test('the lobby is not the kitchen and the resident can change plans on reaching their own unit',()=>{
  for(const changed of [false,true]){
    const k=new Kernel({...config,smallApartments:1}),{id,r,person,action}=hungry(k);
    const fridge=k.life.unitSlots.get(person.home.unitId).find(s=>s.role==='fridge');
    until(k,()=>action()?.kind==='home');
    assert.equal(k.life.travel(0,r,fridge,'retrieve','remote request'),false);
    assert.equal(k.inspectResident(id).selected.slot,null);
    assert.ok(k.activities.canReconsider(0));
    until(k,()=>k.street.homeEntries>0);
    assert.ok(!k.life.atHome(0,person));assert.equal(action().kind,'home');
    assert.equal(k.activities.claims.size,0);
    if(changed){r.need.hunger=100;r.need.energy=1;r.at=k.clock.elapsed;}
    until(k,()=>action().kind===(changed?'sleep':'retrieve'));
    assert.ok(k.life.atHome(0,person));
    assert.equal(action().slot.unit,person.home.unitId);
    assert.equal(k.activities.claims.has(fridge.id),!changed);
    assert.equal(k.life.counters.meals,0);
  }
});

test('a reconsidered restaurant trip keeps the need and physical position and can try another place',()=>{
  const {k,id,r,action}=diner();
  until(k,()=>action()?.kind==='restaurant');
  const first=k.activities.venues.get(action().venue),pos=[k.x[0],k.z[0]],need=k.life.values(r);
  assert.ok(k.activities.reconsider(0,'Blocked approach'));
  assert.deepEqual([k.x[0],k.z[0]],pos);assert.deepEqual(k.life.values(r),need);
  assert.ok(k.life.recentlyDeclined(id,first));assert.equal(k.activities.claims.size,0);
  until(k,()=>action().kind==='restaurant');
  assert.notEqual(action().venue,first.id);
  assert.ok(k.remove(id));assert.ok(k.verify());
});

test('backing through the exit gives up the local seat without pretending to eat',()=>{
  const {k,id,r,action}=diner();
  until(k,()=>action()?.kind==='dine');
  const a=k.activities,v=a.inside(0),seat=action().slot,front=k.street.net.links[v.entry.link].threshold.front;
  const angle=Math.atan2(front.z,front.x);
  assert.equal(a.claims.get(seat.id),id);
  // Use short swept steps through the actual open door, as when yielding.
  for(let n=0;n<100&&a.inside(0);n++){
    assert.equal(a.claims.get(seat.id),id);
    assert.ok(k.tryMove(0,angle,.02));
  }
  assert.ok(!a.inside(0));assert.equal(action().kind,'leave');
  assert.equal(a.claims.size,0);assert.equal(k.life.counters.meals,0);
  assert.ok(k.life.values(r).hunger<=5);assert.ok(k.verify());
});

test('backing out of a private apartment cancels its fridge claim without a building exit',()=>{
  const k=new Kernel({...config,smallApartments:1}),{id,person,action}=hungry(k);
  k.lighting.option=()=>null; // Start the fridge trip immediately inside the private door.
  until(k,()=>action()?.kind==='retrieve');
  const door=k.life.unitDoors[k.walkLink[0]],fridge=action().slot;
  assert.equal(door.unit,person.home.unitId);
  assert.equal(k.activities.claims.get(fridge.id),id);
  const angle=Math.atan2(door.front.z,door.front.x);
  for(let n=0;n<60&&k.life.atHome(0,person);n++)assert.ok(k.tryMove(0,angle,.02));
  assert.equal(k.life.atHome(0,person),false);
  assert.equal(k.street.homeExits,0);assert.equal(k.activities.claims.size,0);
  assert.equal(k.life.people.get(id).meal,0);assert.ok(k.verify());
});

test('a trip home to sleep does not turn into a social visit to a nearby shop',()=>{
  const k=new Kernel({...config,count:8,homes:4,shops:2,activities:true});
  for(const person of k.residents.people.values()){
    if(!person.home||person.jobId)continue;
    const r=k.life.people.get(person.id);
    for(const key in r.need)r.need[key]=key==='energy'?1:100;
    k.life.decide(r);
    const a=k.life.action(person.id);
    assert.equal(a.kind,'home');assert.equal(a.slot,null);
    assert.equal(a.venue,k.residents.homes.get(person.home.unitId).building);
  }
  assert.ok([...k.activities.people.values()].some(a=>a.kind==='home'));
  assert.equal(k.activities.counters.visits,0);assert.ok(k.verify());
});
