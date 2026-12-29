import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {legacyWorld} from './legacy-homes.js';

function household(){
  // These regression scenarios rely on the two single rooms and shared
  // bedside switch stance of the original bungalow.
  const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:2,homes:1,shops:0,cars:0,buses:0,residents:true,life:true,clockRate:24};
  const k=new Kernel(config,legacyWorld(config));
  k.clock.units=16*3600*120; // 23:00
  for(const r of k.life.people.values()){
    r.at=k.clock.elapsed;
    for(const key in r.need)r.need[key]=100;
    k.life.decisions.set(r.id,k.clock.second+86400);
  }
  const l=k.lighting,b=k.world.streetGeometry.buildings[0],slots=k.life.homes.get(b.id);
  const bed=slots.find(s=>s.id===k.residents.people.get(1).home.slotId);
  const lamp=l.option(1,b.id,'sleep',bed).slot,ceiling=slots.find(s=>s.room===lamp.room&&s.kind==='ceiling');
  function until(p){
    for(let t=0;t<40000&&!p();t++){k.step();if(t%600===0)assert.ok(k.verify());}
    assert.ok(p(),'deadline at tick '+k.tick);assert.ok(k.verify());
  }
  function walk(id,s){
    assert.ok(k.setTarget(id,s.position.x,s.position.z));
    until(()=>!k.life.people.get(id).explicit);
    k.activities.stop(k.slots.get(id),k.activities.record(id)); // stay here instead of roaming
    k.life.decisions.set(id,k.clock.second+86400);
  }
  function bedtime(){
    k.life.people.get(1).need.energy=1;
    k.life.decisions.set(1,k.clock.second+1);
  }
  const using=kind=>k.life.action(1)?.kind===kind&&k.life.action(1)?.phase==='using';
  return {k,l,b,slots,bed,lamp,ceiling,until,walk,bedtime,using};
}

test('awake housemate in a room vetoes a planned switch-off, including at arrival',()=>{
  const {k,l,b,bed,lamp,walk}=household();
  l.set(lamp.id,true);
  const request=l.option(1,b.id,'sleep',bed);
  assert.equal(request.on,false);
  walk(2,bed);
  assert.equal(l.option(1,b.id,'sleep',bed),null);
  walk(1,lamp);
  assert.equal(l.perform(k.slots.get(1),request),false);
  assert.equal(l.counters.protectedOff,1);assert.deepEqual(l.snapshot().on,[lamp.circuit]);
  assert.ok(k.remove(2));assert.ok(k.verify());
  assert.equal(l.perform(k.slots.get(1),request),true);
  l.person(1).preferences.bright=true;
  assert.notEqual(l.option(1,b.id,'awake')?.reason,'Awake in the dark','roaming alone does not relight a bedroom');
});

test('both bedroom lights can go out from one visit without re-triggering bedtime',()=>{
  const {k,l,lamp,ceiling,bedtime,until,using}=household();
  l.set(lamp.id,true);l.set(ceiling.id,true);
  bedtime();until(()=>using('control'));
  assert.deepEqual(l.snapshot().on,[lamp.circuit]);
  until(()=>using('sleep'));
  assert.deepEqual(l.snapshot().on,[]);
  assert.equal(l.counters.controlTrips,1);assert.equal(l.counters.bedtimeOff,2);
  assert.equal(k.life.counters.started.sleep,1);
});

test('a player can override a bedside lamp both during travel and during the wind-down',()=>{
  for(const duringTravel of [true,false]){
    const {l,lamp,bedtime,until,using}=household();
    bedtime();until(()=>duringTravel?l.counters.controlTrips===1:using('control'));
    l.set(lamp.id,duringTravel);l.set(lamp.id,!duringTravel);
    until(()=>using('sleep'));
    assert.equal(l.circuits.get(lamp.circuit).on,!duringTravel);
    assert.equal(l.inspect(1).lastAction.changed,false);
    assert.equal(l.counters.controlTrips,1);
  }
});

test('shared kitchen activities use one room source and skip a busy control',()=>{
  const {k,l,b,slots,until,walk}=household();
  // Start both decisions indoors so the two housemates compete for the
  // same switch on the same tick, regardless of their commute lengths.
  for(const {id,home} of k.residents.people.values())walk(id,slots.find(s=>s.id===home.slotId));
  const meal=slots.find(s=>s.role==='eat');
  for(const r of k.life.people.values()){
    l.person(r.id).preferences.bright=true;
    r.need.hunger=5;k.life.decisions.set(r.id,k.clock.second+1);
  }
  assert.equal(l.option(1,b.id,'eat',meal).slot.kind,'lamp');
  until(()=>l.counters.controlTrips===1&&l.counters.controlFailures===1);
  assert.equal(k.life.action(1).kind,'control');assert.equal(k.life.action(2).kind,'retrieve');
  const switchSlot=k.life.action(1).slot;
  assert.equal(switchSlot.kind,'ceiling');
  const other=slots.find(s=>s.kind==='lamp'&&s.room===switchSlot.room);
  l.set(other.id,true);
  until(()=>l.inspect(1).lastAction!==null);
  assert.equal(l.inspect(1).lastAction.changed,false);
  assert.deepEqual(l.snapshot().on,[other.circuit]);
});
