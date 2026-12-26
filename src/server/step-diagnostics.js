// Optional, owner-local measurement only. No simulation state or clock policy.
// Coarse phase timings every profiled tick; rotating 1-in-32 actor sample
// for the very hot physical clearance checks. Nested timings are inclusive.
import {performance,PerformanceObserver} from 'node:perf_hooks';
import {summarize} from './metrics.js';

const phases=['setup','activities','pedestrians','vehicles'];
const nested=['localDecisions','routeSearch','tripSelection'];
const keys=[...phases,...nested];
const stride=32;
const cpuSupported=typeof process.threadCpuUsage==='function';
const cpuNow=()=>cpuSupported?process.threadCpuUsage():null;
const cpuElapsed=start=>{
  if(!start)return null;
  const cpu=process.threadCpuUsage(start);return (cpu.user+cpu.system)/1000;
};

export class StepDiagnostics {
  constructor(){
    this.inStep=false;this.sample=false;
    this.reset();
    // Observe V8 GC on the simulation owner's isolate (worker or inline).
    this.observer=new PerformanceObserver(list=>this.recordGc(list.getEntries()));
    this.observer.observe({entryTypes:['gc']});
  }
  close(){this.observer.disconnect();this.inStep=false;this.sample=false;}
  reset(){
    this.windowStartMs=performance.now();
    this.wall=[];this.cpu=[];this.gap=[];this.candidates=[];this.phaseSamples=Object.fromEntries(keys.map(key=>[key,[]]));
    this.calls=Object.fromEntries(nested.map(key=>[key,0]));
    this.actorVisits=0;this.actorSamples=0;this.sampledChecks=0;this.sampledCollisionMs=0;
    this.worst=null;
    this.gc={count:0,totalMs:0,maxMs:0,events:[]};
  }
  beginStep(tick,count){
    this.startedMs=this.phaseStart=performance.now();this.cpuStart=cpuNow();
    this.inStep=true;this.sample=false;this.tick=tick;
    // Mix high bits so sampling cannot lock onto the same phase of the
    // staggered look-ahead/decision timers (which also depend on actor ID).
    this.sampleOffset=Math.imul(tick,0x9e3779b1)>>>27;
    this.actorVisits+=count;
    this.current=Object.fromEntries(keys.map(key=>[key,0]));
    this.stepActorSamples=0;this.stepCollisionMs=0;this.stepChecks=0;
  }
  // No timers in non-sampled actor collision checks, no RNG consumption.
  actor(i){
    this.sample=(i+this.sampleOffset)%stride===0;
    if(this.sample){this.actorSamples++;this.stepActorSamples++;}
  }
  phase(key){
    const now=performance.now();this.current[key]=now-this.phaseStart;this.phaseStart=now;
  }
  mark(){return performance.now();}
  add(key,start){
    this.current[key]+=performance.now()-start;this.calls[key]++;
  }
  collision(start){
    const ms=performance.now()-start;
    this.stepCollisionMs+=ms;this.stepChecks++;
    this.sampledCollisionMs+=ms;this.sampledChecks++;
  }
  endStep(candidates,moved,blockedNow){
    const cpuMs=cpuElapsed(this.cpuStart),endedMs=performance.now(),wallMs=endedMs-this.startedMs;
    // Thread CPU can be rounded slightly above wall time at very short intervals.
    const nonCpuMs=cpuMs===null?null:Math.max(0,wallMs-cpuMs);
    this.wall.push(wallMs);this.candidates.push(candidates);
    if(cpuMs!==null){this.cpu.push(cpuMs);this.gap.push(nonCpuMs);}
    for(const key of keys)this.phaseSamples[key].push(this.current[key]);
    if(!this.worst||wallMs>this.worst.wallMs)this.worst={tick:this.tick,startedMs:this.startedMs,endedMs,wallMs,cpuMs,nonCpuMs,
      candidates,moved,blockedNow,phases:{...this.current},sampledCollisionMs:this.stepCollisionMs,sampledChecks:this.stepChecks,sampledActors:this.stepActorSamples};
    this.inStep=false;this.sample=false;
  }
  recordGc(entries){
    for(const entry of entries){
      // Delivery is asynchronous: timestamps describe actual GC, not callback time.
      const durationMs=entry.duration;
      this.gc.count++;this.gc.totalMs+=durationMs;this.gc.maxMs=Math.max(this.gc.maxMs,durationMs);
      const event={startMs:entry.startTime,durationMs,kind:entry.detail?.kind??null};
      // Retain at most eight longest observed events; totals include all events.
      const events=this.gc.events;
      if(events.length<8||durationMs>events.at(-1).durationMs){
        events.push(event);events.sort((a,b)=>b.durationMs-a.durationMs);
        if(events.length>8)events.pop();
      }
    }
  }
  report(statsBuildMs){
    // Drain pending records even if the event-loop callback hasn't run yet.
    this.recordGc(this.observer.takeRecords());
    const n=this.wall.length;
    const result={schema:1,windowStartMs:this.windowStartMs,windowEndMs:performance.now(),steps:n,
      wall:summarize(this.wall),cpu:cpuSupported?summarize(this.cpu):null,nonCpu:cpuSupported?summarize(this.gap):null,
      phases:Object.fromEntries(keys.map(key=>[key,summarize(this.phaseSamples[key])])),
      calls:{...this.calls},candidates:summarize(this.candidates),collision:{stride,actorVisits:this.actorVisits,actorSamples:this.actorSamples,
        sampledChecks:this.sampledChecks,sampledMs:this.sampledCollisionMs,
        estimatedMsPerStep:n&&this.actorSamples?this.sampledCollisionMs*(this.actorVisits/this.actorSamples)/n:null},
      worstStep:this.worst,gc:this.gc,statsBuildMs};
    this.reset();return result;
  }
}
