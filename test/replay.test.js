import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Runner} from '../src/server/runner.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {MAX_REPLAY_EVENTS,runReplay,validateReplay} from '../src/server/replay.js';

const tiny={...DEFAULT_CONFIG,count:6};
const city={...DEFAULT_CONFIG,hz:30,publishHz:15,size:300,layout:'streets',count:24,cars:4,buses:1,
  residents:true,activities:true,life:true,curvedRoads:true,irregularRoads:true,freeWalking:true,
  mediumApartments:2,homes:2,shops:2,mediumShops:1};
function owner(config=tiny){
  let result;
  const runner=new Runner(config,m=>{if(m.type==='result')result=m;});
  function send(type,fields={},ok=true){
    result=null;
    runner.command({type,requestId:7,revision:runner.kernel.world.definition.revision,...fields});
    assert.equal(result?.ok,ok,result?.error??type);
    return result;
  }
  const capture=focus=>JSON.parse(JSON.stringify(send('export-replay',{focus}).replay));
  return {runner,send,capture};
}

test('capture replays all five input types, same-tick order, resets and end-tick actions',()=>{
  const {runner,send,capture}=owner();
  send('set-clock-rate',{rate:1});
  send('reset',{config:city});
  const k=runner.kernel;
  const building=[...k.elevators.cars.keys()][0];
  const doorId=[...k.doors.doors.keys()][0],windowId=[...k.curtains.windows.keys()][0];
  const sw=[...k.lighting.switches.values()][0],on=!k.lighting.circuits.get(sw.circuit).on;
  send('elevator',{building,level:4,action:'call'});
  send('set-door',{doorId,held:true});
  send('set-curtain',{windowId,closed:true});
  send('set-light',{switchId:sw.id,on});
  send('set-clock-rate',{rate:6,daylightHours:16,twilightHours:1.5});
  send('set-clock-rate',{rate:12});
  send('set-light',{switchId:sw.id,on:!on,revision:1},false);
  send('elevator',{building,level:99,action:'ride'},false);
  send('set-door',{doorId:'missing',held:true},false);
  send('set-curtain',{windowId,closed:1},false);
  send('set-clock-rate',{rate:88},false);
  const first=capture();
  assert.equal(first.tick,0);assert.equal(first.revision,2);assert.equal(first.events.length,6);
  assert.equal(runReplay(first).match,true);
  for(let i=1;i<=240;i++){
    k.step();
    if(i===70)send('elevator',{building,level:2,action:'ride'});
    if(i%30===0){
      runner.flushDoors();runner.flushElevators();runner.flushCurtains();runner.flushLighting();
      k.inspectResident(1);k.traffic.inspect(0x80000001);k.stats();
    }
  }
  send('set-clock-rate',{rate:60});
  send('set-curtain',{windowId,closed:false});
  const before=k.digest(),file=capture({kind:'resident',id:1});
  assert.equal(k.digest(),before);
  assert.equal(file.events.length,9);
  assert.deepEqual(file.events.map(e=>e.tick),[0,0,0,0,0,0,70,240,240]);
  assert.equal(file.digest,before);
  assert.equal(file.events.at(-2).twilightHours,1.5);
  const {kernel,match}=runReplay(file);
  assert.equal(match,true);
  assert.ok(kernel.verify());
  assert.deepEqual(kernel.inspectResident(1),k.inspectResident(1));
  assert.deepEqual(kernel.traffic.inspect(0x80000001),k.traffic.inspect(0x80000001));
  const atZero=runReplay(file,{until:0});
  assert.equal(atZero.digest,first.digest);assert.equal(atZero.match,null);
  assert.equal(atZero.kernel.clock.rate,12);
  assert.equal(runReplay(file,{until:239}).kernel.clock.rate,12);
  assert.equal(kernel.clock.rate,60);
  send('set-clock-rate',{rate:1});
  assert.equal(runReplay(file).match,true);
  file.events.pop();
  assert.equal(runReplay(file).match,false);
});

test('offline replay rejects wrong files, out-of-range ticks, invalid focus and unrecognized events',()=>{
  const {runner,send,capture}=owner();
  send('set-clock-rate',{rate:6});
  runner.kernel.step();
  send('set-clock-rate',{rate:60});
  const file=capture();
  const [a,b]=file.events;
  for(const invalid of [null,{}, {...file,version:2},{...file,revision:0},{...file,tick:1.5},
    {...file,config:{...file.config,seed:-1}},{...file,digest:'missing'},{...file,focus:{kind:'resident',id:0}},
    ...[[b,a],[null],[{...b,tick:2}],[{...a,type:'reset'}],[{...a,rate:9}],[{...a,token:'oops'}]].map(events=>({...file,events}))])
    assert.throws(()=>validateReplay(invalid));
  assert.throws(()=>runReplay(file,{until:2}),/outside replay/);
  assert.throws(()=>runReplay({...file,events:[{type:'set-light',tick:0,switchId:'bad',on:false}]}),/Input 1.*tick 0/);
  send('export-replay',{revision:9},false);
  send('export-replay',{focus:{kind:'vehicle',id:0x80000001}},false);
  send('export-replay',{focus:{kind:'resident',id:99}},false);
  const reversed={...file,events:[{...a,tick:1},b].reverse()};
  assert.equal(runReplay(reversed).match,false);
});

test('a full journal never drops old inputs to claim success or blocks live controls',()=>{
  const {runner,send,capture}=owner();
  for(let i=0;i<MAX_REPLAY_EVENTS;i++)send('set-clock-rate',{rate:6});
  assert.equal(capture().events.length,MAX_REPLAY_EVENTS);
  send('set-clock-rate',{rate:12});
  assert.equal(runner.kernel.clock.rate,12);
  assert.match(send('export-replay',{},false).error,/limit/);
  send('reset',{config:tiny});
  assert.equal(capture().events.length,0);
});

test('replay command reports MATCH, earlier inspections, trace, changed results and invalid inputs',t=>{
  const dir=mkdtempSync(join(tmpdir(),'aisland-incident-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'incident.json'),tool=fileURLToPath(new URL('../tools/replay.js',import.meta.url));
  const {runner,capture}=owner({...tiny,size:180,layout:'streets',residents:true,cars:1,buses:0});
  for(let i=0;i<15;i++)runner.kernel.step();
  const file=capture({kind:'resident',id:1});
  writeFileSync(path,JSON.stringify(file));
  function run(code,...args){
    const r=spawnSync(process.execPath,[tool,path,...args],{encoding:'utf8',timeout:15000});
    assert.equal(r.status,code,r.stderr+' '+r.error);return r.stdout;
  }
  const output=run(0,'--trace=5','--from=5');
  assert.match(output,/Sim #1/);assert.match(output,/MATCH/);
  assert.deepEqual([...output.matchAll(/Tick (\d+) ·/g)].map(m=>+m[1]),[5,10,15]);
  const partial=JSON.parse(run(0,'--vehicle=1','--tick=5','--json'));
  assert.equal(partial.inspection.selected.id,0x80000001);assert.equal(partial.tick,5);assert.equal(partial.match,null);
  run(2,'--tick=16');
  writeFileSync(path,JSON.stringify({...file,digest:'0'.repeat(64)}));
  assert.match(run(1),/MISMATCH/);
  writeFileSync(path,'{"schema":1}');
  run(2);
});
