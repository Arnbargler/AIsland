// Standalone, headless incident playback. Never connects to a live service.
import {readFileSync,statSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {gitCommit} from '../src/server/build.js';
import {MAX_REPLAY_BYTES,runReplay,validateReplay} from '../src/server/replay.js';

const usage=`Usage: npm run replay -- <incident.json> [options]
  --tick=N       Stop at an earlier tick (no final digest comparison)
  --resident=N   Inspect this Sim instead of the recorded selection
  --vehicle=N    Inspect this vehicle (display number or full ID)
  --trace=N      Print a sample every N ticks and at the stopping tick
  --from=N       Begin trace output at N, still simulating from tick zero
  --json         Output the final report as JSON instead of a summary`;

function number(value,name,min=0){
  if(!/^\d+$/.test(value)||!Number.isSafeInteger(+value)||+value<min||+value>0xffffffff)
    throw Error('Invalid --'+name);
  return +value;
}
function read(file){
  const stat=statSync(file);
  if(!stat.isFile()||stat.size>MAX_REPLAY_BYTES)throw Error('Expected a replay file up to 4 MiB');
  const replay=JSON.parse(readFileSync(file,'utf8'));
  validateReplay(replay);
  return replay;
}
function inspect(k,focus){
  if(!focus)return k.stats();
  if(focus.kind==='vehicle')return k.traffic.inspect(focus.id);
  return k.inspectResident(focus.id);
}
function describe(k,focus){
  const prefix='Tick '+k.tick+' · '+k.clock.snapshot().time+' · ';
  if(!focus)return prefix+k.count+' Sims · '+(k.traffic?.vehicles.length??0)+' vehicles · '+k.blockedNow+' blocked walkers';
  const {selected:s}=inspect(k,focus),p=s.position;
  const where=' ('+p.x.toFixed(2)+', '+p.z.toFixed(2)+')';
  if(focus.kind==='vehicle'){
    const blocker=s.blocker;
    return prefix+s.type+' #'+(s.id-0x80000000)+where+' · '+s.phase+
      (s.reason?' · '+s.reason+' '+s.waitSeconds.toFixed(1)+' s':' · '+s.speed.toFixed(1)+' m/s')+
      (blocker?' · '+[blocker.kind,blocker.id,blocker.detail].filter(Boolean).join(' '):'');
  }
  return prefix+'Sim #'+s.id+where+' · '+s.activity+' / '+s.phase+
    (s.building?' · '+s.building:'')+(s.life?.reason?' · '+s.life.reason:'')+
    (s.blockedSeconds?' · blocked '+s.blockedSeconds.toFixed(1)+' s':'');
}

function main(){
  const {values:v,positionals}=parseArgs({allowPositionals:true,options:{
    tick:{type:'string'},resident:{type:'string'},vehicle:{type:'string'},trace:{type:'string'},from:{type:'string'},
    json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if(v.help){console.log(usage);return;}
  if(positionals.length!==1)throw Error(usage);
  if(v.resident!==undefined&&v.vehicle!==undefined)throw Error('Select one Sim or vehicle');
  if(v.trace!==undefined&&v.json)throw Error('Use --trace or --json separately');
  if(v.from!==undefined&&v.trace===undefined)throw Error('--from requires --trace');
  const file=read(positionals[0]),{build,config}=file;
  const until=v.tick===undefined?file.tick:number(v.tick,'tick');
  const from=number(v.from??'0','from'),trace=v.trace===undefined?0:number(v.trace,'trace',1);
  if(from>until||until>file.tick)throw Error('Requested tick outside replay');
  let focus=file.focus;
  if(v.resident!==undefined)focus={kind:'resident',id:number(v.resident,'resident',1)};
  if(v.vehicle!==undefined){
    const n=number(v.vehicle,'vehicle',1);
    focus={kind:'vehicle',id:n<0x80000000?0x80000000+n:n};
  }
  const commit=gitCommit();
  if(build.commit==='unknown'||commit==='unknown'||build.commit!==commit||build.node!==process.version||
    build.platform!==process.platform||build.arch!==process.arch)
    console.error('Build differs or is unknown. Recorded '+JSON.stringify(build)+' · running '+commit+' '+process.version+' '+process.platform+'/'+process.arch);
  if(!v.json)console.log('Seed '+config.seed+' · revision '+file.revision+' · '+file.events.length+' inputs · replaying through tick '+until);
  let nextProgress=performance.now()+5000;
  const {kernel:k,digest,match}=runReplay({...file,focus},{until,observe(k){
    if(k.tick===0&&focus?.kind==='resident'&&!k.activities&&!k.residents&&!k.recovery)
      throw Error('Sim inspection is disabled for this world');
    if(trace&&k.tick>=from&&(k.tick-from)%trace===0&&k.tick!==until)console.log(describe(k,focus));
    if(process.stderr.isTTY&&k.tick%300===0&&performance.now()>=nextProgress){
      console.error('Replayed '+k.tick+' of '+until+' ticks');
      nextProgress=performance.now()+5000;
    }
  }});
  const valid=k.verify();
  if(v.json){
    console.log(JSON.stringify({tick:k.tick,captureTick:file.tick,focus,match,valid,digest,
      expectedDigest:file.digest,inspection:inspect(k,focus)},null,2));
  }else{
    console.log(describe(k,focus));
    console.log((match===null?'PARTIAL · final digest not checked':match?'MATCH':'MISMATCH')+' · kernel digest '+digest);
    if(match===false)console.error('Expected '+file.digest);
    if(!valid)console.error('Kernel integrity check failed at tick '+k.tick);
  }
  if(match===false||!valid)process.exitCode=1;
}
try{main();}catch(e){console.error('Replay failed: '+e.message);process.exitCode=2;}
