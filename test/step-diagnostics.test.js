import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {Runner} from '../src/server/runner.js';
import {StepDiagnostics} from '../src/server/step-diagnostics.js';

const mixed={...DEFAULT_CONFIG,layout:'streets',count:256,shops:3,homes:4,cars:12,buses:4,
  activities:true,residents:true,pedestrianRecovery:true};
function checkWindow(d,n){
  assert.equal(d.steps,n);assert.equal(d.wall.n,n);
  assert.equal(d.candidates.n,n);
  assert.ok(d.wall.mean>=0&&d.wall.max>=d.wall.mean);
  if(d.cpu){assert.equal(d.cpu.n,n);assert.equal(d.nonCpu.n,n);assert.ok(d.nonCpu.mean>=0);}
  else assert.equal(d.nonCpu,null);
  for(const p of Object.values(d.phases)){assert.equal(p.n,n);assert.ok(p.mean>=0&&p.max>=p.mean);}
  if(n){
    const w=d.worstStep;assert.equal(w.wallMs,d.wall.max);
    assert.ok(w.endedMs>=w.startedMs&&w.startedMs>=d.windowStartMs);
    assert.ok(['setup','activities','pedestrians','vehicles'].reduce((total,k)=>total+w.phases[k],0)<=w.wallMs+1e-6);
    assert.ok(w.candidates>=0&&w.moved>=0&&w.blockedNow>=0);
  }else assert.equal(d.worstStep,null);
  assert.ok(d.gc.events.length<=8&&d.gc.events.length<=d.gc.count);
  assert.ok(Number.isFinite(d.statsBuildMs));
}

for(const config of [{...DEFAULT_CONFIG,count:64},mixed])test('opt-in timing is read-only for '+(config.layout??'primitive')+' deterministic replay',()=>{
  const a=new Kernel(config),b=new Kernel(config),diag=new StepDiagnostics();
  b.timing=diag;
  try{
    for(let i=0;i<600;i++){a.step();b.step();}
    assert.equal(a.digest(),b.digest());
    assert.deepEqual(a.stats(),b.stats());assert.ok(a.verify()&&b.verify());
    const d=diag.report(0);checkWindow(d,600);
    assert.equal(d.collision.actorVisits,config.count*600);
    assert.ok(Math.abs(d.collision.actorSamples-d.collision.actorVisits/32)<=600);
    assert.ok(d.collision.sampledChecks>0&&d.collision.estimatedMsPerStep>=0);
    if(config.layout){
      assert.ok(d.calls.localDecisions>0&&d.calls.tripSelection>0);
      assert.ok(d.phases.vehicles.mean>0);
    }
    checkWindow(diag.report(0),0);
  }finally{diag.close();b.timing=null;}
});

test('owner toggle and revision replacement preserve ticks, deadline and digest; disabled diagnostics do not leak',()=>{
  const messages=[],r=new Runner({...DEFAULT_CONFIG,count:32},msg=>messages.push(msg));
  try{
    for(let i=0;i<3;i++)r.kernel.step();
    const digest=r.kernel.digest(),deadline=r.next;
    r.command({type:'profile',enabled:true});
    assert.equal(r.next,deadline);assert.equal(r.kernel.digest(),digest);
    for(let i=0;i<4;i++)r.kernel.step();
    r.report();let s=messages.at(-1).stats;assert.equal(s.profileEnabled,true);checkWindow(s.diagnostics,4);
    assert.equal(s.diagnostics.worstStep.tick>=4,true);
    r.command({type:'profile',enabled:false});assert.equal(r.next,deadline);assert.equal(r.kernel.timing,null);
    r.report();s=messages.at(-1).stats;assert.equal(s.profileEnabled,false);assert.equal(s.diagnostics,undefined);assert.equal(s.stepSamples,undefined);
    r.command({type:'profile',enabled:true});r.kernel.step();
    r.replace({...DEFAULT_CONFIG,count:32},2);r.kernel.step();r.report();
    s=messages.at(-1).stats;assert.equal(s.revision,2);checkWindow(s.diagnostics,1);assert.equal(s.diagnostics.worstStep.tick,1);
  }finally{r.stop();}
});

test('GC records are bounded, preserve durations and timestamps, and reset cleanly',()=>{
  const d=new StepDiagnostics();
  try{
    d.recordGc(Array.from({length:16},(_,i)=>({duration:i+1,startTime:i*2,detail:{kind:1}})));
    const r=d.report(0);assert.equal(r.gc.count,16);assert.equal(r.gc.totalMs,136);assert.equal(r.gc.maxMs,16);
    assert.equal(r.gc.events.length,8);assert.deepEqual(r.gc.events[0],{durationMs:16,startMs:30,kind:1});
    assert.equal(d.report(0).gc.count,0);
  }finally{d.close();}
});
