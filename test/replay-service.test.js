import test from 'node:test';
import assert from 'node:assert/strict';
import {on} from 'node:events';
import {WebSocket} from 'ws';
import {createService} from '../src/server/index.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {runReplay} from '../src/server/replay.js';
import {decodeSnapshot,readVehiclePose} from '../src/shared/protocol.js';

// Keep packets that arrive together (e.g. a reset's world and control reply).
// Synchronize on owner replies and frames, never on wall-clock sleeps.
async function connect(service){
  const ws=new WebSocket('ws://127.0.0.1:'+service.address.port+'/ws');
  ws.binaryType='arraybuffer';
  const messages=on(ws,'message',{signal:AbortSignal.timeout(15000),close:['close']});
  const send=m=>ws.send(JSON.stringify(m));
  async function receive(type,command){
    if(command)send(command);
    for(;;){
      const {done,value}=await messages.next();
      assert.ok(!done,'socket closed waiting for '+type);
      const [data,binary]=value;
      if(binary){
        const frame=decodeSnapshot(data);
        send({type:'ack',revision:frame.revision,sequence:frame.sequence});
        if(type==='snapshot')return frame;
      }else{
        const m=JSON.parse(data);
        if(m.type===type)return m;
      }
    }
  }
  const world=await receive('world');
  return {send,receive,world};
}

const config={...DEFAULT_CONFIG,layout:'streets',size:240,count:8,clockRate:6,
  homes:2,shops:1,residents:true,activities:true,life:true,cars:1,buses:1};

for(const mode of ['inline','worker'])test(mode+' exports the current incident across clients and starts fresh on reset',async t=>{
  const token='host-secret-for-test',extra='irrelevant-client-metadata';
  const service=await createService({config,mode,token,port:0,profile:true});
  t.after(()=>service.close());
  const host=await connect(service),revision=host.world.definition.revision;
  const before=await host.receive('snapshot');
  const clock={type:'set-clock-rate',revision,rate:12,daylightHours:16,twilightHours:.5};
  assert.equal((await host.receive('control',clock)).ok,false);
  assert.equal((await host.receive('control',{...clock,token,rate:7})).ok,false);
  assert.equal((await host.receive('control',{...clock,token,extra})).ok,true);
  // Valid configuration, impossible lot count. A failed build must preserve the log.
  const crowded={...config,size:120,homes:500};
  assert.equal((await host.receive('control',{type:'reset',config:crowded,token})).ok,false);

  // A late observer gets the original starting rate and all accepted inputs.
  const viewer=await connect(service),frame=await viewer.receive('snapshot');
  assert.equal(viewer.world.definition.revision,revision);
  const vehicle=mode==='worker',id=vehicle?readVehiclePose(frame,0).id:1;
  const focus={kind:vehicle?'vehicle':'resident',id};
  const inspection=vehicle?{type:'inspect-traffic',vehicleId:id}:{type:'inspect-resident',residentId:id};
  const inspected=await viewer.receive(vehicle?'traffic-inspection':'resident-inspection',{...inspection,revision,request:1});
  assert.equal(inspected.ok,true,inspected.error);
  const capture={type:'export-replay',request:2,revision,focus,extra};
  // Two back-to-back requests may finish in either order across the worker boundary.
  viewer.send(capture);
  viewer.send({...capture,request:3});
  const replies=[await viewer.receive('replay-result'),await viewer.receive('replay-result')];
  const [result,busy]=replies.sort((a,b)=>a.request-b.request);
  assert.equal(busy.request,3);
  assert.equal(busy.ok,false);
  assert.match(busy.error,/busy/i);
  assert.equal(busy.replay,undefined);
  assert.equal(result.ok,true,result.error);
  assert.equal(result.request,capture.request);
  assert.equal(result.revision,revision);
  const {replay}=result;
  assert.equal(replay.revision,revision);
  assert.ok(replay.tick>=frame.tick);
  assert.deepEqual(replay.focus,focus);
  assert.deepEqual(replay.config,host.world.config);
  assert.equal(replay.build.node,process.version);
  assert.ok(replay.build.commit);
  assert.deepEqual(replay.events.map(e=>e.type),['set-clock-rate']);
  assert.ok(replay.events[0].tick>=before.tick&&replay.events[0].tick<=replay.tick);
  assert.ok(!JSON.stringify(replay).includes(token));
  assert.ok(!JSON.stringify(replay).includes(extra));
  const restored=runReplay(replay);
  assert.equal(restored.match,true);
  assert.equal(restored.digest,replay.digest);
  assert.equal(restored.kernel.tick,replay.tick);
  assert.equal(restored.kernel.clock.rate,12);
  assert.equal(restored.kernel.clock.daylightHours,16);
  assert.equal(restored.kernel.clock.twilightHours,.5);

  const next={...DEFAULT_CONFIG,seed:43,count:4};
  const reset=await host.receive('control',{type:'reset',token,config:next});
  assert.equal(reset.ok,true,reset.error);
  const stale=await host.receive('replay-result',capture);
  assert.equal(stale.ok,false);
  assert.equal(stale.replay,undefined);
  const fresh=await host.receive('replay-result',{type:'export-replay',request:3,revision:revision+1,focus:null});
  assert.equal(fresh.ok,true,fresh.error);
  assert.equal(fresh.replay.revision,revision+1);
  assert.equal(fresh.replay.config.seed,next.seed);
  assert.equal(fresh.replay.focus,null);
  assert.deepEqual(fresh.replay.events,[]);
  assert.equal(runReplay(fresh.replay).match,true);
});
