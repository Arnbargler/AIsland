// An input at T was accepted after step T, before T+1. Array order breaks
// ties, including commands at tick zero and at the capture boundary.
import {Kernel,validateConfig} from './kernel.js';
import {generateWorld} from '../shared/world.js';
import {validateClockRate} from './world-clock.js';
import {validateDaylight} from '../shared/daylight.js';

export const MAX_REPLAY_EVENTS=8192;
export const MAX_REPLAY_BYTES=4*1024*1024;
const uint=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const id=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max;
const fields={
  'set-clock-rate':['rate','daylightHours','twilightHours'],
  'set-door':['doorId','held'],
  'set-curtain':['windowId','closed'],
  'set-light':['switchId','on'],
  elevator:['building','level','action']
};
export const isReplayInput=type=>Object.hasOwn(fields,type);

// Both live control and offline playback use the same simulation methods.
// Transport replies, dirty-state drains and profiling stay in the runner.
function applyInput(k,e){
  switch(e.type){
    case 'set-clock-rate':return k.clock.setRate(e.rate,e);
    case 'set-door':
      if(!k.doors)throw Error('No exterior doors in current world');
      return k.doors.set(e.doorId,e.held);
    case 'set-curtain':
      if(!k.curtains)throw Error('No windows in current world');
      return k.curtains.set(e.windowId,e.closed);
    case 'set-light':
      if(!k.lighting)throw Error('No light switches in current world');
      return k.lighting.set(e.switchId,e.on);
    case 'elevator':
      if(!k.elevators)throw Error('No elevator in current world');
      return k.elevators.request(e.building,e.level,e.action);
    default:throw Error('Unknown replay command');
  }
}

function checkFocus(focus,k){
  if(focus===null)return null;
  if(!object(focus)||!['resident','vehicle'].includes(focus.kind)||!uint(focus.id)||!focus.id)
    throw Error('Invalid replay selection');
  const {kind,id}=focus;
  if(k&&!(kind==='vehicle'?k.traffic?.byId(id):k.slots.has(id)))throw Error('Replay selection is no longer in this world');
  return {kind,id};
}

export class ReplayLog{
  constructor(kernel){
    this.kernel=kernel;
    this.events=[];
    this.overflow=false;
  }
  apply(msg){
    const k=this.kernel;
    if(msg.revision!==k.world.definition.revision)throw Error('World changed, try again');
    applyInput(k,msg); // A rejected command must never enter the log.
    if(this.events.length>=MAX_REPLAY_EVENTS){this.overflow=true;return;}
    // Only these primitive fields may leave the owner. In particular, never
    // copy request envelopes, client metadata, or authentication material.
    const event={tick:k.tick,type:msg.type};
    for(const field of fields[msg.type])event[field]=msg.type==='set-clock-rate'?k.clock[field]:msg[field];
    this.events.push(event);
  }
  capture(revision,focus=null,commit='unknown'){
    const k=this.kernel;
    if(revision!==k.world.definition.revision)throw Error('World changed, capture again');
    const selected=checkFocus(focus,k);
    if(this.overflow)throw Error('Replay input limit reached. Recording starts fresh on the next world reset.');
    return {format:'aisland-replay',version:1,build:{commit,node:process.version,platform:process.platform,arch:process.arch},
      config:{...k.config},revision,tick:k.tick,focus:selected,events:this.events.map(e=>({...e})),digest:k.digest()};
  }
}

function validateEvent(e,previous,end){
  if(!object(e)||!uint(e.tick)||e.tick<previous||e.tick>end)throw Error('Invalid replay event tick or order');
  if(typeof e.type!=='string'||!isReplayInput(e.type))throw Error('Unknown replay command');
  const keys=fields[e.type];
  if(Object.keys(e).length!==keys.length+2||!keys.every(key=>Object.hasOwn(e,key)))throw Error('Invalid replay command fields');
  if(e.type==='set-clock-rate'){
    validateClockRate(e.rate);validateDaylight(e);
  }else if(e.type==='elevator'){
    if(!id(e.building,80)||!uint(e.level)||!['call','ride'].includes(e.action))throw Error('Invalid elevator command');
  }else if(!id(e[keys[0]],160)||typeof e[keys[1]]!=='boolean')throw Error('Invalid replay control');
}

export function validateReplay(file){
  if(!object(file)||file.format!=='aisland-replay'||file.version!==1)throw Error('Unsupported AIsland replay format or version');
  if(!uint(file.revision)||!file.revision||!uint(file.tick)||typeof file.digest!=='string'||!/^[a-f0-9]{64}$/.test(file.digest))
    throw Error('Invalid replay revision, tick or digest');
  if(!object(file.build)||!id(file.build.commit,64)||!id(file.build.node,64))throw Error('Invalid replay build');
  checkFocus(file.focus);
  const config=validateConfig(file.config);
  // Require the complete canonical reset configuration, including its seed.
  if(Object.keys(config).length!==Object.keys(file.config).length||
    Object.keys(config).some(key=>config[key]!==file.config[key]))throw Error('Invalid replay configuration');
  if(!Array.isArray(file.events)||file.events.length>MAX_REPLAY_EVENTS)throw Error('Invalid replay event list');
  let previous=0;
  for(const event of file.events){validateEvent(event,previous,file.tick);previous=event.tick;}
  return config;
}

// Run in a separate process, never on the live owner. Optional observations
// see the state *after* all inputs at that tick and never change pacing.
export function runReplay(file,{until=file?.tick,observe}={}){
  const config=validateReplay(file);
  if(!uint(until)||until>file.tick)throw Error('Requested tick outside replay');
  const kernel=new Kernel(config,generateWorld({...config,revision:file.revision}));
  checkFocus(file.focus,kernel);
  let next=0;
  for(;;){
    while(file.events[next]?.tick===kernel.tick){
      const e=file.events[next++];
      try{applyInput(kernel,e);}
      catch(err){throw Error('Input '+next+' ('+e.type+') at tick '+kernel.tick+' failed: '+err.message);}
    }
    observe?.(kernel);
    if(kernel.tick===until)break;
    kernel.step();
  }
  const digest=kernel.digest();
  return {kernel,digest,match:until===file.tick?digest===file.digest:null};
}
