// Usage: npm run bench -- --counts=1000,5000,10000 --mode=both --seconds=120 --warmup=10 --repeats=3
import {performance} from 'node:perf_hooks';
import {cpus,availableParallelism,totalmem} from 'node:os';
import {writeFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {createService} from '../src/server/index.js';
import {decodeSnapshot} from '../src/shared/protocol.js';
import {summarize} from '../src/server/metrics.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const args={};
for(const arg of process.argv.slice(2)){
  const m=/^--([a-z-]+)=(.+)$/.exec(arg);
  if(!m||!['counts','mode','seconds','warmup','repeats','seed','size','hz','publish-hz','raw','output','layout','shops','homes','medium-homes','cars','buses','activities','residents','traffic-distribution','pedestrian-recovery','free-walking','curved-roads','irregular-roads'].includes(m[1]))throw Error('Unknown option '+arg);
  args[m[1]]=m[2];
}
const counts=(args.counts||'1000,5000,10000').split(',').map(Number);
const mode=args.mode||'both',seconds=Number(args.seconds??120),warmup=Number(args.warmup??10),repeats=Number(args.repeats??3),raw=args.raw==='1';
if(!['worker','inline','both'].includes(mode)||!Number.isFinite(seconds)||seconds<=0||seconds>3600||
   !Number.isFinite(warmup)||warmup<0||warmup>3600||!Number.isInteger(repeats)||repeats<1||repeats>20)throw Error('Invalid benchmark options');
if(args.residents!==undefined&&!['0','1'].includes(args.residents))throw Error('Use --residents=0 or 1');
if(args.activities!==undefined&&!['0','1'].includes(args.activities))throw Error('Use --activities=0 or 1');
if(args['pedestrian-recovery']!==undefined&&!['0','1'].includes(args['pedestrian-recovery']))throw Error('Use --pedestrian-recovery=0 or 1');
if(args['free-walking']!==undefined&&!['0','1'].includes(args['free-walking']))throw Error('Use --free-walking=0 or 1');
const base={...DEFAULT_CONFIG,mediumHomes:Number(args['medium-homes']??0),irregularRoads:args['irregular-roads']==='1',curvedRoads:args['curved-roads']==='1',freeWalking:args['free-walking']==='1',residents:args.residents==='1',pedestrianRecovery:args['pedestrian-recovery']==='1',...(args.layout?{layout:args.layout}:{}),...Object.fromEntries(['shops','homes','cars','buses'].filter(k=>args[k]!==undefined).map(k=>[k,Number(args[k])])),activities:args.activities==='1',trafficDistribution:args['traffic-distribution']??'centralized',seed:Number(args.seed??42),size:Number(args.size??1000),hz:Number(args.hz??60),publishHz:Number(args['publish-hz']??30)};
const runs=[];
const metadata={timestamp:new Date().toISOString(),node:process.version,cpu:cpus()[0]?.model,logicalCores:availableParallelism(),totalmem:totalmem(),raw,seconds,warmup,repeats};
function print(result){
  runs.push(result);
  if(args.output){
    writeFileSync(args.output,JSON.stringify({metadata,runs},null,2)+'\n');
    const {windows,...brief}=result;console.log(JSON.stringify(brief));
  }else console.log(JSON.stringify(result));
}
async function rawRun(c,repeat){
  const k=new Kernel(c);
  for(let n=0;n<Math.ceil(warmup*c.hz);n++)k.step();
  const timings=[],n=Math.ceil(seconds*c.hz),start=performance.now();
  for(let i=0;i<n;i++){const t=performance.now();k.step();timings.push(performance.now()-t);}
  const elapsed=performance.now()-start;
  return {mode:'raw',config:c,repeat,simulatedSeconds:n/c.hz,elapsedMs:elapsed,ticksPerSecond:n*1000/elapsed,
    step:summarize(timings),outcomes:k.stats(),valid:k.verify(),digest:k.digest(),memory:process.memoryUsage()};
}
async function paced(c,mode,repeat){
  const service=await createService({config:c,mode,port:0,profile:true,log:()=>{}});
  let ws,measuring=false,frames=0,bytes=0,gaps=0,last,firstTick,lastTick,error;
  const arrival=[],age=[],decode=[],windows=[];
  try{
    ws=new WebSocket('ws://127.0.0.1:'+service.address.port+'/ws');
    ws.on('error',e=>{error=e;});
    ws.on('message',(data,binary)=>{
      const now=performance.now();
      if(binary){
        const f=decodeSnapshot(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
        if(measuring){
          if(firstTick===undefined)firstTick=f.tick;lastTick=f.tick;
          frames++;bytes+=f.bytes;
          if(last){arrival.push(now-last.now);gaps+=Math.max(0,f.sequence-last.seq-1);}
          last={now,seq:f.sequence};
          age.push(Math.max(0,Date.now()-f.captured));decode.push(performance.now()-now);
        }
        ws.send(JSON.stringify({type:'ack',revision:f.revision,sequence:f.sequence,ageMs:Math.max(0,Date.now()-f.captured)}));
      }else{
        const m=JSON.parse(data.toString());
        if(m.type==='error')error=new Error(m.error);
        if(m.type==='stats'&&measuring){
          windows.push({stats:m.stats,transport:m.transport});
        }
      }
    });
    await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});
    await sleep(warmup*1000);
    measuring=true;const start=performance.now();
    await sleep(seconds*1000);const elapsed=performance.now()-start;measuring=false;
    if(error)throw error;
    if(!frames)throw Error('No snapshots received');
    const verified=await service.command('verify');
    // Exclude boundary windows from aggregate kernel cadence where possible.
    const complete=windows.length>1?windows.slice(1):windows;
    const samples=complete.flatMap(w=>w.stats.stepSamples||[]);
    const sum=k=>complete.reduce((a,w)=>a+(w.stats[k]||0),0);
    const ms=sum('windowMs');
    const tickRate=ms?complete.reduce((a,w)=>a+w.stats.tickRate*w.stats.windowMs,0)/ms:null;
    const result={mode,config:c,repeat,meta:service.meta,elapsedMs:elapsed,frames,receivedHz:frames*1000/elapsed,
      bytesPerSecond:bytes*1000/elapsed,sequenceGaps:gaps,tickRate,firstTick,lastTick,
      step:summarize(samples),arrival:summarize(arrival),age:summarize(age),decode:summarize(decode),
      ownerSkips:sum('publishSkip'),lateTicks:sum('lateTicks'),maxDebtMs:Math.max(0,...complete.map(w=>w.stats.debtMs)),
      final:windows.at(-1)?.stats,windows:windows.map(w=>({...w,stats:{...w.stats,stepSamples:undefined}})),valid:verified.ok,digest:verified.digest};
    if(!result.valid)throw Error('Kernel invariant failed');
    return result;
  }finally{ws?.terminate();await service.close();}
}
console.error('AIsland benchmark',JSON.stringify(metadata));
for(const count of counts){
  const c=validateConfig({...base,count});
  for(const m of raw?['raw']:mode==='both'?['inline','worker']:[mode])for(let repeat=1;repeat<=repeats;repeat++){
    console.error('Testing',count,m,'repeat',repeat);
    print(raw?await rawRun(c,repeat):await paced(c,m,repeat));
  }
}
