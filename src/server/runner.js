import {performance} from 'node:perf_hooks';
import {Kernel,validateConfig} from './kernel.js';
import {generateWorld} from '../shared/world.js';
import {encodeSnapshot} from '../shared/protocol.js';
import {summarize} from './metrics.js';
import {StepDiagnostics} from './step-diagnostics.js';

// Same owner/command interface inline and in worker. At most one unacknowledged
// publication across the owner boundary. Each snapshot owns a fresh buffer.
export class Runner {
  constructor(config,emit,{profile=false}={}){
    this.emit=emit;this.profile=profile;this.sequence=0;this.busy=null;this.running=false;
    this.replace(config,1);
  }
  replace(config,revision){
    const c=validateConfig(config);
    const next=new Kernel(c,generateWorld({...c,revision})); // atomic if validation/spawn throws
    if(this.profile)next.timing=new StepDiagnostics();
    this.kernel?.timing?.close();
    this.kernel=next;this.sequence=0;this.busy=null;this.phase=0;
    this.next=performance.now()+1000/c.hz;this.resetWindow();
    this.emit({type:'world',definition:next.world.definition,config:c,clock:next.clock.snapshot(),...(next.elevators?{elevators:next.elevators.snapshot()}:{}),...(next.doors?{doors:next.doors.snapshot()}:{}),...(next.curtains?{curtains:next.curtains.snapshot()}:{}),...(next.lighting?{lighting:next.lighting.snapshot()}:{})});
  }
  resetWindow(){
    this.windowStart=performance.now();this.windowTick=this.kernel.tick;
    this.steps=[];this.encode=[];this.handoff=[];this.lag=[];this.late=0;this.catchup=0;this.publishAttempt=0;this.publishSkip=0;this.pubCount=0;
    this.elu=performance.eventLoopUtilization();this.cpu=typeof process.threadCpuUsage==='function'?process.threadCpuUsage():null;
  }
  start(){if(!this.running){this.running=true;if(this.profile&&!this.kernel.timing)this.kernel.timing=new StepDiagnostics();this.schedule();}}
  stop(){this.running=false;clearTimeout(this.timer);this.kernel.timing?.close();this.kernel.timing=null;}
  schedule(){
    if(this.running)this.timer=setTimeout(()=>this.pump(),Math.max(0,this.next-performance.now()));
  }
  pump(){
    if(!this.running)return;
    const k=this.kernel, period=1000/k.config.hz;
    let n=0;
    while(performance.now()>=this.next&&n<4){
      const t=performance.now(), delay=t-this.next;
      this.lag.push(delay);if(delay>=period)this.late++;
      if(n>0)this.catchup++;
      k.step();this.steps.push(performance.now()-t);
      this.next+=period;n++;
      this.phase+=k.config.publishHz;
      if(this.phase>=k.config.hz){this.phase-=k.config.hz;this.publish();}
    }
    this.flushElevators();this.flushDoors();this.flushCurtains();this.flushLighting();
    if(performance.now()-this.windowStart>=1000)this.report();
    this.schedule();
  }
  flushElevators(){const update=this.kernel.elevators?.drain();if(update)this.emit(update);}
  flushDoors(){const update=this.kernel.doors?.drain();if(update)this.emit(update);}
  flushCurtains(){const update=this.kernel.curtains?.drain();if(update)this.emit(update);}
  flushLighting(){const update=this.kernel.lighting?.drain();if(update)this.emit(update);}
  publish(){
    this.publishAttempt++;
    if(this.busy){this.publishSkip++;return;}
    const t=performance.now(), seq=++this.sequence, revision=this.kernel.world.definition.revision;
    const buffer=encodeSnapshot(this.kernel,seq);this.encode.push(performance.now()-t);
    this.busy={seq,revision,at:performance.now()};this.pubCount++;
    this.emit({type:'snapshot',sequence:seq,revision,tick:this.kernel.tick,buffer});
  }
  acknowledge({sequence,revision}){
    if(this.busy?.seq===sequence&&this.busy.revision===revision){
      this.handoff.push(performance.now()-this.busy.at);this.busy=null;
    }
  }
  report(){
    const elapsed=performance.now()-this.windowStart,k=this.kernel,s=summarize(this.steps);
    const cpu=this.cpu?process.threadCpuUsage(this.cpu):null;
    const statsStart=k.timing?performance.now():0,stats=k.stats();
    const statsBuildMs=k.timing?performance.now()-statsStart:0;
    this.emit({type:'stats',stats:{...stats,revision:k.world.definition.revision,windowMs:elapsed,
      tickRate:(k.tick-this.windowTick)*1000/elapsed,step:s,lag:summarize(this.lag),
      debtMs:Math.max(0,performance.now()-this.next),lateTicks:this.late,catchupTicks:this.catchup,
      stepDuty:this.steps.reduce((a,b)=>a+b,0)/elapsed*100,
      encode:summarize(this.encode),handoff:summarize(this.handoff),publishAttempt:this.publishAttempt,publishSkip:this.publishSkip,published:this.pubCount,
      publicationHz:this.pubCount*1000/elapsed,eventLoopUtilization:performance.eventLoopUtilization(this.elu).utilization,
      threadCpuMs:cpu?(cpu.user+cpu.system)/1000:null,memory:process.memoryUsage(),
      profileEnabled:this.profile,
      ...(this.profile?{stepSamples:this.steps,diagnostics:k.timing?.report(statsBuildMs)}:{}),
    }});
    this.resetWindow();
  }
  command(msg){
    if(msg.type==='ack'){this.acknowledge(msg);return;}
    if(msg.type==='profile'){
      this.profile=!!msg.enabled;
      if(this.profile&&!this.kernel.timing)this.kernel.timing=new StepDiagnostics();
      else if(!this.profile){this.kernel.timing?.close();this.kernel.timing=null;}
      return;
    }
    if(msg.type==='reset'){
      try {this.replace(msg.config,this.kernel.world.definition.revision+1);this.emit({type:'result',requestId:msg.requestId,ok:true});}
      catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='set-clock-rate'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed, apply clock settings again');
        this.kernel.clock.setRate(msg.rate,msg);
        const clock=this.kernel.clock.snapshot();
        this.emit({type:'clock-state',revision:msg.revision,clock});
        this.emit({type:'result',requestId:msg.requestId,ok:true,message:'Clock '+clock.rate+'× · '+clock.daylightHours+' h daylight · '+clock.twilightHours+' h each sunrise and sunset'});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='elevator'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed, select a floor again');
        if(!this.kernel.elevators)throw Error('No elevator in current world');
        this.kernel.elevators.request(msg.building,msg.level,msg.action);
        this.flushElevators();
        this.emit({type:'result',requestId:msg.requestId,ok:true});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='set-door'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; click again');
        if(!this.kernel.doors)throw Error('No exterior doors in current world');
        this.kernel.doors.set(msg.doorId,msg.held);this.flushDoors();
        this.emit({type:'result',requestId:msg.requestId,ok:true});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='set-curtain'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; click again');
        if(!this.kernel.curtains)throw Error('No windows in current world');
        this.kernel.curtains.set(msg.windowId,msg.closed);this.flushCurtains();
        this.emit({type:'result',requestId:msg.requestId,ok:true});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='set-light'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; click again');
        if(!this.kernel.lighting)throw Error('No light switches in current world');
        this.kernel.lighting.set(msg.switchId,msg.on);this.flushLighting();
        this.emit({type:'result',requestId:msg.requestId,ok:true});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='inspect-traffic'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; select again');
        const traffic=this.kernel.traffic;
        if(!traffic)throw Error('No test vehicles in current world');
        this.emit({type:'result',requestId:msg.requestId,ok:true,inspection:traffic.inspect(msg.vehicleId)});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='inspect-resident-roster'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; open roster again');
        this.emit({type:'result',requestId:msg.requestId,ok:true,inspection:this.kernel.inspectResidentRoster()});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='inspect-resident'){
      try{
        if(msg.revision!==this.kernel.world.definition.revision)throw Error('World changed; select again');
        this.emit({type:'result',requestId:msg.requestId,ok:true,inspection:this.kernel.inspectResident(msg.residentId,msg.offset??0)});
      }catch(e){this.emit({type:'result',requestId:msg.requestId,ok:false,error:e.message});}
    }else if(msg.type==='verify'){
      this.emit({type:'result',requestId:msg.requestId,ok:this.kernel.verify(),digest:this.kernel.digest()});
    }
  }
}
