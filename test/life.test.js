import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldClock} from '../src/server/world-clock.js';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {parseOptions,createService} from '../src/server/index.js';
import {activityText} from '../src/client/all-sims.js';
import {WebSocket} from 'ws';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:1,homes:1,shops:0,cars:0,buses:0,residents:true,life:true,clockRate:120};
const runUntil=(k,predicate,max=36000)=>{
  for(let t=0;t<max&&!predicate();t++){k.step();if(t%300===0)assert.ok(k.verify(),'clearance at tick '+k.tick);}
  assert.ok(predicate(),'deadline at tick '+k.tick);assert.ok(k.verify());
};
test('civil clock advances exactly at all physics rates, crosses midnight, changes speed without reset',()=>{
  const clocks=[30,60,120].map(hz=>{const c=new WorldClock(120);for(let n=0;n<hz*600;n++)c.step(hz);return c;});
  for(const c of clocks){assert.deepEqual(c.snapshot(),clocks[0].snapshot());assert.equal(c.snapshot().date,'1955-01-02');assert.equal(c.snapshot().weekday,'Sun');assert.equal(c.snapshot().time,'03:00:00');assert.equal(c.snapshot().night,true);}
  const c=clocks[0],before=c.elapsed;c.setRate(6);for(let n=0;n<60;n++)c.step(60);assert.equal(c.elapsed,before+6);
  assert.throws(()=>c.setRate(0),/Clock rate/);
  const a=new Kernel({...DEFAULT_CONFIG,count:5,size:100,clockRate:1}),b=new Kernel({...DEFAULT_CONFIG,count:5,size:100,clockRate:120});
  for(let t=0;t<1200;t++){a.step();b.step();}
  assert.deepEqual(a.x,b.x);assert.deepEqual(a.z,b.z);assert.equal(a.arrivals,b.arrivals);
  assert.equal(parseOptions([],{}).config.life,true);
  assert.equal(parseOptions(['--residents=0'],{}).config.life,undefined);
  assert.equal(parseOptions(['--life=0'],{}).config.life,undefined);
  assert.equal(parseOptions(['--layout=streets','--residents=1','--life=1','--clock-rate=60'],{}).config.clockRate,60);
  assert.throws(()=>validateConfig({...config,residents:false}),/requires resident identities/);
});
test('resident physically retrieves, prepares and eats a meal at authored reusable use positions; inspection is read-only',()=>{
  const k=new Kernel(config),r=k.life.people.get(1);
  Object.assign(r.need,{hunger:10,energy:100,hygiene:100,social:100,comfort:100,privacy:100});
  k.life.decisions.set(1,1);
  runUntil(k,()=>k.life.counters.meals===1);
  assert.equal(k.life.counters.finished.retrieve,1);assert.equal(k.life.counters.finished.prepare,1);assert.equal(k.life.counters.finished.eat,1);
  assert.ok(k.life.values(r).hunger>40);
  assert.equal(r.meal,0);const a=k.activities.people.get(1);assert.equal(a.slot,null);
  const before=k.digest(),info=k.inspectResident(1).selected;
  assert.equal(info.life.mealStage,'none');assert.ok(info.recent.some(x=>x.action==='finished eat'));assert.equal(k.digest(),before);
  assert.ok(k.street.homeEntries>0);assert.equal(k.activities.claims.size,0);
});
test('sleep uses only assigned bed, physical arrival and civil deadline; removal and explicit movement release the claim',()=>{
  const k=new Kernel(config),r=k.life.people.get(1),person=k.residents.people.get(1);
  Object.assign(r.need,{hunger:100,energy:2,hygiene:100,social:100,comfort:100,privacy:100});k.life.decisions.set(1,1);
  runUntil(k,()=>k.activities.people.get(1)?.kind==='sleep'&&k.activities.people.get(1)?.phase==='using');
  const a=k.activities.people.get(1),start=k.tick,slot=a.slot,i=k.slots.get(1),position=[k.x[i],k.z[i]];
  assert.equal(slot.id,person.home.slotId);assert.equal(k.active[i],0);assert.ok(Math.hypot(k.x[i]-slot.position.x,k.z[i]-slot.position.z)<=.08);
  assert.equal(activityText('sleep','using'),'Sleeping');assert.equal(k.inspectResidentRoster().rows[0][3],'sleep');
  for(let t=0;t<600;t++)k.step();assert.deepEqual([k.x[i],k.z[i]],position);assert.ok(k.life.values(r).energy>r.need.energy);assert.ok(k.tick>start);
  const p=k.street.net.points[k.street.net.links[k.walkLink[i]].a];
  assert.ok(k.setTarget(1,p.x,p.z));assert.ok(!k.activities.claims.has(slot.id));assert.ok(!k.life.completions.index.has(1));assert.ok(k.life.people.get(1).explicit);assert.ok(k.verify());
  runUntil(k,()=>!r.explicit);
  assert.ok(k.remove(1));assert.equal(k.life.people.size,0);assert.equal(k.life.decisions.a.length,0);assert.ok(k.verify());
  const id=k.spawn();assert.ok(id>1);assert.ok(k.life.people.has(id));assert.ok(k.verify());
});
test('sleep completes on the civil deadline even after a live rate change; needs recover only after physical use',()=>{
  const k=new Kernel(config),r=k.life.people.get(1);
  Object.assign(r.need,{hunger:100,energy:2,hygiene:100,social:100,comfort:100,privacy:100});k.life.decisions.set(1,1);
  runUntil(k,()=>k.activities.people.get(1)?.kind==='sleep'&&k.activities.people.get(1)?.phase==='using');
  const d=k.life.inspect(1).remainingGameSeconds,energy=k.life.values(r).energy;
  k.clock.setRate(6);for(let i=0;i<60;i++)k.step();assert.ok(Math.abs(k.life.inspect(1).remainingGameSeconds-(d-6))<1e-6);
  assert.ok(k.life.values(r).energy>=energy);
  k.clock.setRate(120);
  runUntil(k,()=>k.life.counters.finished.sleep===1);
  assert.ok(k.life.values(r).energy>70);assert.equal(k.activities.claims.size,0);
});
test('three residents contend for two table positions; no home leaves explicit unmet needs; deterministic replay',()=>{
  const c={...config,count:4},a=new Kernel(c),b=new Kernel(c);
  for(const k of [a,b])for(const r of k.life.people.values()){
    Object.assign(r.need,{hunger:5,energy:100,hygiene:100,social:100,comfort:100,privacy:100});r.meal=2;k.life.decisions.set(r.id,1);
  }
  for(let t=0;t<10800;t++){
    a.step();b.step();
    if(t%300===0){assert.ok(a.verify());assert.ok(b.verify());}
  }
  assert.equal(a.digest(),b.digest());assert.ok(a.life.counters.meals>0);assert.ok(a.life.counters.unavailable>0);
  const homeless=[...a.residents.people.values()].find(r=>!r.home);
  assert.equal(a.life.inspect(homeless.id).retry,'No assigned home');assert.ok(a.life.values(a.life.people.get(homeless.id)).hunger<25);
});
for(const mode of ['worker','inline'])test(mode+' authorized live clock and daylight controls survive reconnect and reset starts a new day',async()=>{
  const s=await createService({config:{...DEFAULT_CONFIG,count:5,size:100},mode,port:0,token:'test',log:()=>{}});
  const messages=[],sockets=[],connect=()=>{const ws=new WebSocket('ws://127.0.0.1:'+s.address.port+'/ws');sockets.push(ws);ws.on('message',(d,b)=>{if(!b)messages.push(JSON.parse(d));});return ws;};
  async function until(p){const end=Date.now()+10000;while(!p()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,20));}}
  try{
    const ws=connect();await until(()=>messages.some(m=>m.type==='world'));
    const base='http://127.0.0.1:'+s.address.port;
    const readClock=async()=>{
      const {clock}=await (await fetch(base+'/health')).json();
      return [clock.rate,clock.daylightHours,clock.twilightHours];
    };
    if(mode==='inline')for(const asset of ['/shared/daylight.js','/sky.js','/solar-cycle.js']){
      const response=await fetch(base+asset);
      assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/javascript/);
      assert.ok((await response.text()).length>0);
    }
    const send=(rate,options={})=>ws.send(JSON.stringify({type:'set-clock-rate',rate,token:'test',revision:1,...options}));
    const schedule={daylightHours:15,twilightHours:.5};
    send(120,{...schedule,token:'bad'});await until(()=>messages.some(m=>m.type==='control'&&!m.ok));
    send(120,{...schedule,revision:99});await until(()=>messages.filter(m=>m.type==='control'&&!m.ok).length===2);
    send(120,{...schedule,twilightHours:8});await until(()=>messages.filter(m=>m.type==='control'&&!m.ok).length===3);
    assert.ok(messages.filter(m=>m.type==='control'&&!m.ok).every(m=>m.action==='set-clock-rate'));
    assert.ok(!messages.some(m=>m.type==='clock-state'));
    assert.deepEqual(await readClock(),[24,18,1]);
    send(24,schedule);await until(()=>messages.some(m=>m.type==='clock-state'&&m.clock.daylightHours===15&&m.clock.twilightHours===.5));
    send(120);await until(()=>messages.some(m=>m.type==='clock-state'&&m.clock.rate===120));
    assert.equal(messages.filter(m=>m.type==='world').length,1);
    connect();await until(()=>messages.filter(m=>m.type==='world').length===2);
    const live=messages.filter(m=>m.type==='world').at(-1).clock;
    assert.equal(live.rate,120);assert.equal(live.daylightHours,15);assert.equal(live.twilightHours,.5);
    assert.deepEqual(await readClock(),[120,15,.5]);
    assert.ok((await s.command('reset',{config:{...DEFAULT_CONFIG,count:5,size:100}})).ok);
    await until(()=>messages.some(m=>m.type==='world'&&m.definition.revision===2));
    const reset=messages.find(m=>m.type==='world'&&m.definition.revision===2).clock;
    assert.equal(reset.time,'07:00:00');assert.equal(reset.daylightHours,18);assert.equal(reset.twilightHours,1);
  }finally{for(const ws of sockets)ws.terminate();await s.close();}
});

test('ordinary civil priorities interrupt a pending work commute, release only its claim and keep the job',()=>{
  const make=()=>new Kernel({...config,clockRate:24,shops:1,activities:true,pedestrianRecovery:true,freeWalking:true});
  for(const scenario of ['healthy','hunger','energy','hygiene','shift']){
    const k=make(),p=k.residents.people.get(1),r=k.life.people.get(1),i=k.slots.get(1),a=k.activities.people.get(1);
    assert.ok(p.home&&p.jobId);assert.equal(a.kind,'work');assert.equal(a.phase,'travel');
    const job=p.jobId,slot=a.slot.id,position=[k.x[i],k.z[i]],route=k.street.routes[i];
    k.clock.units=(scenario==='shift'?10:2)*3600*120;
    Object.assign(r.need,{hunger:100,energy:100,hygiene:100,social:100,comfort:100,privacy:100});r.at=k.clock.elapsed;
    if(scenario==='hunger')r.need.hunger=10;
    if(scenario==='energy')r.need.energy=10;
    if(scenario==='hygiene')r.need.hygiene=5;
    k.life.decide(r);
    assert.deepEqual([k.x[i],k.z[i]],position,'no artificial motion');
    assert.equal(p.jobId,job);assert.equal(k.residents.jobOwners.get(job),1);
    assert.ok(k.verify(),scenario);
    if(scenario==='healthy'){
      assert.equal(k.street.routes[i],route);assert.equal(k.activities.claims.get(slot),1);
      assert.deepEqual(k.life.counters.commuteInterruptions,{});
    }else{
      const next=k.activities.people.get(1);
      assert.notEqual(k.street.routes[i],route);assert.ok(!k.activities.claims.has(slot));
      const reason={hunger:'Urgent hunger',energy:'Urgent fatigue',hygiene:'Urgent hygiene',shift:'Shift ended'}[scenario];
      assert.equal(k.life.inspect(1).lastCommuteInterruption.reason,reason);
      assert.equal(k.life.counters.commuteInterruptions[reason],1);
      assert.equal(next.kind,'home');assert.equal(next.phase,'travel');
      assert.equal(next.slot,null);assert.equal(k.activities.claims.size,0);
      assert.equal(next.venue,k.residents.homes.get(p.home.unitId).building);
      // An actual walk, not a synthetic arrival or a need refill.
      assert.ok(k.active[i]);assert.equal(k.arrivals,0);assert.equal(k.life.values(r)[scenario==='shift'?'energy':scenario],scenario==='shift'?100:scenario==='hygiene'?5:10);
    }
  }
});

test('life route failure reasons remain bounded and inspection does not change movement',()=>{
  const k=new Kernel({...config,pedestrianRecovery:true}),r=k.life.people.get(1),i=k.slots.get(1),details={};
  assert.equal(k.street.findPlan(i,1e8,1e8,-1,null,details),false);
  assert.equal(details.reason,'Goal outside walkable corridors');
  const position={x:1e8,z:1e8},slot={id:'invalid',building:'example',position,link:-1,level:0,conflicts:[]};
  // Record a failed search with a synthetic invalid destination, not an
  // actual movement claim. Override only the test's availability probe.
  const available=k.activities.available;k.activities.available=()=>true;
  try{assert.equal(k.life.travel(i,r,slot,'sleep','test'),false);}finally{k.activities.available=available;}
  const before=k.digest(),life=k.inspectResident(1).selected.life,stats=k.stats().life;
  assert.equal(life.lastPlanFailure.reason,details.reason);
  assert.equal(life.planFailures,1);assert.equal(stats.planFailureReasons[details.reason],1);
  assert.equal(k.digest(),before);assert.ok(k.verify());
});
