import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';

const city={...DEFAULT_CONFIG,layout:'streets',size:300,count:1,homes:1,shops:0,cars:0,buses:0,residents:true,life:true};
const satisfied={energy:100,hunger:100,comfort:100,social:100,privacy:100,hygiene:100};
const hours=label=>{const [h,m]=label.split(':').map(Number);return h+m/60;};
function at(k,hour,levels={}){
  k.clock.units=Math.round((hour-7)*3600*120);
  const r=k.life.people.get(1);
  r.at=k.clock.elapsed;Object.assign(r.need,satisfied,levels);
}
function until(k,predicate){
  for(let t=0;t<90000&&!predicate();t++){k.step();if(t%600===0)assert.ok(k.verify());}
  assert.ok(predicate(),'deadline at '+k.tick);assert.ok(k.verify());
}
test('only the opening 07:00 population starts rested, later arrivals retain ordinary energy needs',()=>{
  const k=new Kernel({...city,count:6,homes:3});
  assert.equal(k.clock.hour,7);
  for(const r of k.life.people.values())assert.ok(r.need.energy>=90&&r.need.energy<=100);
  k.step();
  const newcomer=k.spawn(),energy=k.life.inspect(newcomer).needs.energy;
  assert.ok(energy>=35&&energy<=85);assert.ok(k.verify());
});
test('individual civil-time preferences survive changes to the clock rate and daylight schedule',()=>{
  const k=new Kernel({...city,count:6,homes:3}),l=k.life;
  const preferred=()=>[...l.people.keys()].map(id=>{
    const {preferredBedtime,preferredWake}=l.inspect(id);
    const bed=hours(preferredBedtime),wake=hours(preferredWake);
    assert.ok(bed>=22&&bed<24);assert.ok(wake>=6&&wake<8);
    assert.ok(Math.abs(bed-wake-16)<1e-8);
    return preferredBedtime;
  });
  const before=preferred();assert.ok(new Set(before).size>1);
  k.clock.setRate(1,{daylightHours:6,twilightHours:2});assert.deepEqual(preferred(),before);
  k.clock.setRate(120,{daylightHours:22,twilightHours:.25});assert.deepEqual(preferred(),before);
});

test('dinner, rest and bedtime have soft preferences, severe deficits still win at other hours',()=>{
  const k=new Kernel(city),l=k.life,r=l.people.get(1),person=k.residents.people.get(1);
  const choice=(hour,needs)=>{at(k,hour,needs);return l.options(r,person,r.need)[0]?.kind;};
  const comfort=51+person.traits.laziness*.18,bed=hours(l.inspect(1).preferredBedtime)+.1;
  assert.equal(choice(12,{hunger:70,energy:45,comfort}),undefined);
  assert.equal(choice(18,{comfort}),'rest');
  assert.equal(choice(18,{hunger:70}),'retrieve');
  assert.equal(choice(18,{energy:1,hunger:70}),'sleep');
  assert.equal(choice(bed,{energy:45}),'sleep');
  assert.equal(choice(bed,{energy:45,hunger:1}),'retrieve');
  k.clock.setRate(24,{daylightHours:6});
  assert.equal(choice(18,{energy:45}),undefined,'early darkness alone is not bedtime');
});

test('a real bedtime trip settles until the preferred morning without interrupting a live sleep',()=>{
  const k=new Kernel(city),l=k.life,{preferredBedtime,preferredWake}=l.inspect(1);
  at(k,hours(preferredBedtime)+.1,{energy:55});l.decisions.set(1,k.clock.second+1);
  until(k,()=>l.action(1)?.kind==='sleep'&&l.action(1).phase==='using');
  const remaining=l.inspect(1).remainingGameSeconds;
  assert.ok(remaining>=2*3600&&remaining<=8*3600);
  k.clock.setRate(120,{daylightHours:22,twilightHours:.25});
  assert.equal(l.inspect(1).remainingGameSeconds,remaining);
  until(k,()=>l.counters.finished.sleep===1);
  assert.ok(Math.abs(k.clock.hour-hours(preferredWake))<.001);
  assert.equal(l.counters.interrupted,0);assert.equal(k.activities.claims.size,0);
});

test('clerks finish the seeded commute, leave via a real exit and favour their own job by day',()=>{
  const k=new Kernel({...city,shops:1,activities:true}),l=k.life,r=l.people.get(1),a=l.action(1);
  const counter=a.slot.id;
  assert.equal(a.phase,'travel');assert.equal(a.kind,'work');
  at(k,17.1);l.decisions.set(1,k.clock.second+1);for(let i=0;i<5;i++)k.step();
  assert.equal(a.kind,'work');assert.equal(k.activities.claims.get(counter),1);
  until(k,()=>a.kind==='work'&&a.phase==='using');
  const pos=[k.x[0],k.z[0]];
  at(k,19);l.decide(r);
  assert.equal(a.kind,'leave');assert.equal(a.phase,'travel');
  assert.deepEqual([k.x[0],k.z[0]],pos);assert.equal(k.activities.claims.has(counter),false);
  until(k,()=>a.kind==='outdoor');
  at(k,20);l.decide(r);assert.notEqual(a.kind,'work');
  at(k,24+9,{social:1});l.decide(r);
  assert.equal(a.kind,'work');assert.equal(a.phase,'travel');assert.equal(a.slot.id,counter);
  assert.ok(k.verify());
});
