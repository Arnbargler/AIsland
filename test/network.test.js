import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocket} from 'ws';
import {createService,parseOptions} from '../src/server/index.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {decodeSnapshot} from '../src/shared/protocol.js';

function eventClient(url,{ack=true}={}){
  const ws=new WebSocket(url);const frames=[],messages=[],events=[];
  ws.on('message',(data,binary)=>{
    if(binary){
      const f=decodeSnapshot(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));frames.push(f);events.push(['frame',f.revision]);
      if(ack)ws.send(JSON.stringify({type:'ack',revision:f.revision,sequence:f.sequence}));
    }else{const m=JSON.parse(data.toString());messages.push(m);if(m.type==='world')events.push(['world',m.definition.revision]);}
  });
  return {ws,frames,messages,events};
}
async function until(fn,timeout=5000){
  const end=performance.now()+timeout;
  while(!fn()){if(performance.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,20));}
}
for(const mode of ['inline','worker'])test(mode+' transport, host authorization, reset ordering, slow client, reconnect',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,count:50,size:100},mode,port:0,token:'test-token',log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';
  let a,b,c;
  try{
    a=eventClient(url);b=eventClient(url,{ack:false});
    await until(()=>a.frames.length>=10&&b.frames.length>=4);
    assert.equal(b.frames.length,4,'unacknowledged backlog bounded');
    const slowLast=b.frames.at(-1);b.ws.send(JSON.stringify({type:'ack',revision:slowLast.revision,sequence:slowLast.sequence}));
    await until(()=>b.frames.length>4);assert.ok(b.frames[4].sequence>slowLast.sequence+1,'receives a new keyframe rather than queued stale poses');
    const f=a.frames;assert.ok(f.every((x,i)=>!i||x.sequence>f[i-1].sequence&&x.tick>f[i-1].tick));
    const firstWorld=a.events.findIndex(e=>e[0]==='world');
    assert.ok(firstWorld<a.events.findIndex(e=>e[0]==='frame'));
    a.ws.send(JSON.stringify({type:'reset',config:{...DEFAULT_CONFIG,count:20},token:'bad'}));
    await until(()=>a.messages.some(x=>x.type==='control'&&!x.ok));
    assert.equal(a.messages.filter(x=>x.type==='world').length,1);
    a.ws.send(JSON.stringify({type:'reset',config:{...DEFAULT_CONFIG,count:80,size:100},token:'test-token'}));
    await until(()=>a.frames.some(x=>x.revision===2));
    assert.equal(a.frames.find(x=>x.revision===2).count,80);
    assert.ok(a.events.findIndex(e=>e[0]==='world'&&e[1]===2)<a.events.findIndex(e=>e[0]==='frame'&&e[1]===2));
    const result=await service.command('verify');assert.equal(result.ok,true);
    a.ws.terminate();await until(()=>a.ws.readyState===WebSocket.CLOSED);
    c=eventClient(url);await until(()=>c.frames.length>=2);
    assert.equal(c.frames[0].revision,2);
    const r=await fetch('http://127.0.0.1:'+service.address.port+'/health');assert.equal(r.status,200);assert.equal((await r.json()).config.count,80);
    const invalid=await service.command('reset',{config:{...DEFAULT_CONFIG,count:10001}});assert.equal(invalid.ok,false);
    assert.equal((await (await fetch('http://127.0.0.1:'+service.address.port+'/health')).json()).world.revision,2);
  }finally{for(const x of [a,b,c])x?.ws.terminate();await service.close();}
});

test('trusted LAN controls need no token, traffic snapshot and reset-to-zero fleet; foreign browser origin still rejected',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,layout:'streets',count:50,cars:2,buses:1},port:0,log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a,foreign;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=3);
    assert.equal(a.messages.find(m=>m.type==='hello').meta.hostTokenRequired,false);
    assert.equal(a.frames[0].vehicleCount,3);
    a.ws.send(JSON.stringify({type:'verify'}));await until(()=>a.messages.some(m=>m.type==='control'&&m.ok&&m.digest));
    a.ws.send(JSON.stringify({type:'profile',enabled:true}));await until(()=>a.messages.some(m=>m.type==='control'&&m.ok&&m.message?.includes('enabled')));
    a.ws.send(JSON.stringify({type:'reset',config:{...DEFAULT_CONFIG,layout:'streets',count:40,cars:0,buses:0}}));
    await until(()=>a.frames.some(f=>f.revision===2));assert.equal(a.frames.find(f=>f.revision===2).vehicleCount,0);
    assert.ok(a.events.findIndex(e=>e[0]==='world'&&e[1]===2)<a.events.findIndex(e=>e[0]==='frame'&&e[1]===2));
    foreign=new WebSocket(url,{origin:'http://untrusted.invalid'});let opened=false;foreign.on('open',()=>{opened=true;});foreign.on('error',()=>{});
    await until(()=>foreign.readyState===WebSocket.CLOSED);assert.equal(opened,false);
  }finally{a?.ws.terminate();foreign?.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' read-only revisioned vehicle inspection, rate bound, reset and invalid ID',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,layout:'streets',count:20,cars:3,buses:2},port:0,mode,token:'private-test',log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=2);
    const send=(request,vehicleId=0,revision=1)=>a.ws.send(JSON.stringify({type:'inspect-traffic',request,revision,vehicleId}));
    const result=n=>a.messages.find(m=>m.type==='traffic-inspection'&&m.request===n);
    send(1,0x80000001);await until(()=>result(1));
    assert.ok(result(1).ok);const i=result(1).inspection;assert.equal(i.revision,1);assert.equal(i.total,5);assert.equal(i.selected.id,0x80000001);assert.ok(i.tick>0);
    assert.ok(Array.isArray(i.cycles)&&Array.isArray(i.selected.turnChecks));
    assert.equal(i.chainTruncated,false);assert.ok(Number.isInteger(i.alternateTurns));
    send(2);await until(()=>result(2));assert.equal(result(2).ok,false);assert.match(result(2).error,/busy/);
    await new Promise(r=>setTimeout(r,500));send(3,123);await until(()=>result(3));assert.equal(result(3).ok,false);assert.match(result(3).error,/not found/);
    a.ws.send(JSON.stringify({type:'reset',token:'private-test',config:{...DEFAULT_CONFIG,layout:'streets',count:20,cars:0,buses:0}}));
    await until(()=>a.frames.some(f=>f.revision===2));
    await new Promise(r=>setTimeout(r,500));send(4,0x80000001,1);await until(()=>result(4));assert.equal(result(4).ok,false);assert.match(result(4).error,/World changed/);
    await new Promise(r=>setTimeout(r,500));send(5,0,2);await until(()=>result(5));assert.equal(result(5).ok,false);assert.match(result(5).error,/No test vehicles/);
    assert.ok(a.frames.filter(f=>f.revision===2).every(f=>f.vehicleCount===0));
  }finally{a?.ws.terminate();await service.close();}
});


for(const mode of ['inline','worker'])test(mode+' bounded revisioned Sim inspection and live-activity reset',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:50,shops:2,activities:true,cars:0,buses:0};
  const service=await createService({config,port:0,mode,token:'test-token',log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=2);
    const send=(request,residentId=0,revision=1)=>a.ws.send(JSON.stringify({type:'inspect-resident',request,revision,residentId}));
    const result=n=>a.messages.find(m=>m.type==='resident-inspection'&&m.request===n);
    send(1,1);await until(()=>result(1));assert.ok(result(1).ok);
    const i=result(1).inspection;assert.equal(i.selected.id,1);assert.equal(i.count,50);assert.equal(i.revision,1);assert.ok(i.participants.length<=32);assert.ok(i.tick>0);
    assert.equal(Object.keys(i.selected.traits).length,4);assert.ok(i.selected.recent.length<=10);
    send(2);await until(()=>result(2));assert.equal(result(2).ok,false);assert.match(result(2).error,/busy/);
    await new Promise(r=>setTimeout(r,500));send(3,99999);await until(()=>result(3));assert.equal(result(3).ok,false);assert.match(result(3).error,/not found/);
    const asset=await fetch('http://127.0.0.1:'+service.address.port+'/resident-inspector.js');assert.equal(asset.status,200);
    a.ws.send(JSON.stringify({type:'reset',token:'test-token',config:{...config,activities:false}}));
    await until(()=>a.frames.some(f=>f.revision===2));
    await new Promise(r=>setTimeout(r,500));send(4,1,1);await until(()=>result(4));assert.equal(result(4).ok,false);assert.match(result(4).error,/World changed/);
    await new Promise(r=>setTimeout(r,500));send(5,0,2);await until(()=>result(5));assert.equal(result(5).ok,false);assert.match(result(5).error,/disabled/);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

test('CLI traffic distribution and environment option are validated',()=>{
  assert.equal(parseOptions(['--layout=streets','--traffic-distribution=distributed'],{}).config.trafficDistribution,'distributed');
  assert.equal(parseOptions([],{LAYOUT:'streets',TRAFFIC_DISTRIBUTION:'distributed'}).config.trafficDistribution,'distributed');
  assert.equal(parseOptions(['--layout=streets','--traffic-distribution=centralized'],{}).config.trafficDistribution,undefined);
  assert.throws(()=>parseOptions(['--layout=streets','--traffic-distribution=invalid'],{}),/traffic distribution/);
});

for(const mode of ['inline','worker'])test(mode+' traffic distribution reset round trip and invalid choice rejection',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:20,cars:3,buses:2};
  const service=await createService({config,port:0,mode,log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=2);
    const world=rev=>a.messages.find(m=>m.type==='world'&&m.definition.revision===rev);
    const reset=trafficDistribution=>a.ws.send(JSON.stringify({type:'reset',config:{...config,trafficDistribution}}));
    reset('distributed');await until(()=>a.frames.some(f=>f.revision===2));
    assert.equal(world(2).config.trafficDistribution,'distributed');
    assert.equal(a.frames.find(f=>f.revision===2).vehicleCount,5);
    await until(()=>a.messages.some(m=>m.type==='stats'&&m.stats.revision===2));
    assert.equal(a.messages.find(m=>m.type==='stats'&&m.stats.revision===2).stats.traffic.distribution,'distributed');
    assert.ok((await service.command('verify')).ok);
    reset('unknown');await until(()=>a.messages.some(m=>m.type==='control'&&!m.ok));
    assert.equal(world(3),undefined);
    reset('centralized');await until(()=>a.frames.some(f=>f.revision===3));
    assert.equal(world(3).config.trafficDistribution,undefined);
    assert.equal(a.frames.find(f=>f.revision===3).vehicleCount,5);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

test('worker N inspection works for pedestrian recovery without live shops',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:20,shops:0,pedestrianRecovery:true,cars:0,buses:0};
  const service=await createService({config,port:0,mode:'worker',log:()=>{}});
  let a;
  try{
    a=eventClient('ws://127.0.0.1:'+service.address.port+'/ws');await until(()=>a.frames.length>=2);
    a.ws.send(JSON.stringify({type:'inspect-resident',request:1,revision:1,residentId:1}));
    const result=()=>a.messages.find(m=>m.type==='resident-inspection'&&m.request===1);
    await until(()=>result());assert.ok(result().ok);
    assert.equal(result().inspection.navigationOnly,true);assert.equal(result().inspection.selected.id,1);
    assert.equal(result().inspection.selected.navigationIntent,'roam');assert.ok('movementRecovery' in result().inspection.selected);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' curtain operation is shared, reconnect-safe, revisioned and token-free',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',shops:1,homes:1,count:1,cars:0,buses:0,activities:false};
  const service=await createService({config,port:0,mode,token:'private-test',log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a,b,c;
  try{
    a=eventClient(url);b=eventClient(url);
    await until(()=>a.frames.length>=1&&b.frames.length>=1);
    const world=a.messages.find(m=>m.type==='world');
    const {compileWorld}=await import('../src/shared/world.js');
    const id=compileWorld(world.definition).streetGeometry.buildings.find(b=>b.kind==='shop').windows[0].id;
    assert.equal(world.curtains.closed.includes(id),false);
    const send=(client,revision,windowId,closed)=>client.ws.send(JSON.stringify({type:'set-curtain',revision,windowId,closed}));
    const event=client=>client.messages.find(m=>m.type==='curtain-state'&&m.changes.some(d=>d.id===id&&d.closed));
    send(a,1,id,true);
    await until(()=>event(a)&&event(b)&&a.messages.some(m=>m.type==='curtain-result'&&m.ok));
    assert.deepEqual(event(a),event(b));assert.equal(event(a).revision,1);
    c=eventClient(url);await until(()=>c.frames.length>=1);
    const snapshot=c.messages.find(m=>m.type==='world').curtains;
    assert.ok(snapshot.closed.includes(id));assert.ok(snapshot.sequence>=event(a).sequence);
    send(b,1,'invalid-id',true);
    await until(()=>b.messages.some(m=>m.type==='curtain-result'&&!m.ok));
    send(c,1,id,true);await until(()=>c.messages.some(m=>m.type==='curtain-result'&&m.ok));
    assert.equal(a.messages.filter(m=>m.type==='curtain-state'&&m.changes.some(d=>d.id===id)).length,1);
    const png=await fetch('http://127.0.0.1:'+service.address.port+'/curtains/curtain-atlas.png');
    assert.equal(png.status,200);assert.match(png.headers.get('content-type'),/image\/png/);
    a.ws.send(JSON.stringify({type:'reset',config,token:'private-test'}));
    await until(()=>a.frames.some(f=>f.revision===2));
    assert.equal(a.messages.find(m=>m.type==='world'&&m.definition.revision===2).curtains.closed.includes(id),false);
    send(a,1,id,true);
    await until(()=>a.messages.some(m=>m.type==='curtain-result'&&!m.ok&&m.revision===1));
    assert.ok((await service.command('verify')).ok);
  }finally{for(const client of [a,b,c])client?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' named resident roster page and selected identity survive reconnect, reset and old-mode toggle',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:36,homes:6,shops:3,cars:0,buses:0,residents:true,activities:false};
  const service=await createService({config,port:0,mode,log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a,b;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=1);
    const send=(client,request,revision,residentId=0,offset=0)=>client.ws.send(JSON.stringify({type:'inspect-resident',request,revision,residentId,offset}));
    const result=(client,n)=>client.messages.find(m=>m.type==='resident-inspection'&&m.request===n);
    send(a,1,1,36,32);await until(()=>result(a,1));
    const res=result(a,1);assert.ok(res.ok);const i=res.inspection;
    assert.equal(i.roster.total,36);assert.equal(i.roster.offset,32);assert.equal(i.participants.length,4);
    assert.equal(i.selected.identity.id,36);assert.equal(i.selected.identity.age,30);
    assert.ok(i.selected.identity.firstName&&i.selected.identity.lastName);
    assert.equal(Object.keys(i.selected.traits).length,15);assert.ok(i.selected.traits.rebelliousness>=0);
    assert.equal(i.roster.stats.housed,12);assert.equal(i.roster.stats.employed,3);
    b=eventClient(url);await until(()=>b.frames.length>=1);
    send(b,2,1,36,32);await until(()=>result(b,2));
    assert.deepEqual(result(b,2).inspection.selected.identity,i.selected.identity);
    assert.deepEqual(result(b,2).inspection.selected.traits,i.selected.traits);
    a.ws.send(JSON.stringify({type:'reset',config:{...config,residents:false}}));
    await until(()=>a.frames.some(f=>f.revision===2));
    await new Promise(r=>setTimeout(r,500));send(a,3,1,36,32);await until(()=>result(a,3));assert.equal(result(a,3).ok,false);
    assert.match(result(a,3).error,/World changed/);
    await new Promise(r=>setTimeout(r,500));send(a,4,2,36,0);await until(()=>result(a,4));assert.equal(result(a,4).ok,false);assert.match(result(a,4).error,/disabled/);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();b?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' full living roster includes non-participants, names and real current action; bounded refresh and revision',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:42,homes:4,shops:2,cars:0,buses:0,residents:true,activities:true};
  const service=await createService({config,port:0,mode,log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a;
  try{
    a=eventClient(url);await until(()=>a.frames.length>=2);
    const send=(request,revision=1)=>a.ws.send(JSON.stringify({type:'inspect-resident-roster',request,revision}));
    const result=n=>a.messages.find(m=>m.type==='resident-roster'&&m.request===n);
    // Avoid possible single buffered pose at the exact instant of a request.
    send(1);await until(()=>result(1));let response=result(1);
    if(!response.ok){await new Promise(r=>setTimeout(r,550));send(2);await until(()=>result(2));response=result(2);}
    assert.ok(response.ok,response.error);
    const i=response.inspection;assert.equal(i.rows.length,42);assert.equal(new Set(i.rows.map(x=>x[0])).size,42);
    assert.ok(i.rows.every(r=>r.length===6&&r[1]&&r[2]&&['male','female'].includes(r[5])));
    assert.equal(i.rows.filter(r=>r[3]==='work').length,2);
    assert.ok(i.rows.some(r=>r[3]==='outdoor'));assert.ok(i.rows.some(r=>r[3]==='home'));
    send(3);await until(()=>result(3));assert.equal(result(3).ok,false);assert.match(result(3).error,/busy/);
    a.ws.send(JSON.stringify({type:'reset',config:{...config,residents:false,activities:false,pedestrianRecovery:true,count:12}}));
    await until(()=>a.frames.some(f=>f.revision===2));send(4,1);await until(()=>result(4));assert.equal(result(4).ok,false);assert.match(result(4).error,/World changed/);
    await new Promise(r=>setTimeout(r,1900));send(5,2);await until(()=>result(5));
    if(!result(5).ok){await new Promise(r=>setTimeout(r,500));send(6,2);await until(()=>result(6));assert.ok(result(6).ok);assert.equal(result(6).inspection.rows.length,12);}
    else{assert.equal(result(5).inspection.rows.length,12);assert.ok(result(5).inspection.rows.every(r=>r[1]===''&&r[2]===''));}
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' opt-in step diagnostics delivered in stats, toggled without reset',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,count:64},mode,port:0,log:()=>{}});
  let a;
  try{
    a=eventClient('ws://127.0.0.1:'+service.address.port+'/ws');
    const latest=()=>a.messages.filter(m=>m.type==='stats').at(-1)?.stats;
    await until(()=>latest()?.profileEnabled===false);
    const initial=latest();assert.equal(initial.diagnostics,undefined);
    a.ws.send(JSON.stringify({type:'profile',enabled:true}));
    await until(()=>latest()?.diagnostics?.steps>0);
    const active=latest();assert.equal(active.revision,initial.revision);assert.ok(active.tick>initial.tick);
    assert.equal(active.diagnostics.wall.n,active.diagnostics.steps);
    assert.ok(active.diagnostics.collision.actorSamples>0);assert.ok(active.diagnostics.worstStep.wallMs>=0);
    assert.ok(active.stepSamples.length>0);
    a.ws.send(JSON.stringify({type:'profile',enabled:false}));
    await until(()=>latest()?.profileEnabled===false&&latest().tick>active.tick);
    assert.equal(latest().diagnostics,undefined);assert.equal(latest().revision,initial.revision);
    assert.equal(a.messages.filter(m=>m.type==='world').length,1);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' free walking reset, live stats and N inspector round trip',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',count:20,cars:2,buses:1};
  const service=await createService({config,port:0,mode,log:()=>{}});
  let a;
  try{
    a=eventClient('ws://127.0.0.1:'+service.address.port+'/ws');
    await until(()=>a.frames.length>=2);
    const world=rev=>a.messages.find(m=>m.type==='world'&&m.definition.revision===rev);
    const stats=rev=>a.messages.find(m=>m.type==='stats'&&m.stats.revision===rev)?.stats;
    a.ws.send(JSON.stringify({type:'reset',config:{...config,freeWalking:true}}));
    await until(()=>a.frames.some(f=>f.revision===2)&&stats(2));
    assert.equal(world(2).config.freeWalking,true);assert.equal(world(2).config.pedestrianRecovery,true);
    assert.equal(Object.values(stats(2).freeWalking.surfaces).reduce((a,b)=>a+b,0),20);
    assert.ok(stats(2).freeWalking.expanded.searchBudget>0);assert.ok('reservedEscapes' in stats(2).freeWalking.expanded);
    a.ws.send(JSON.stringify({type:'inspect-resident',request:1,revision:2,residentId:1}));
    const result=()=>a.messages.find(m=>m.type==='resident-inspection'&&m.request===1);
    await until(()=>result());assert.ok(result().ok);
    assert.ok(result().inspection.selected.freeWalking.anchor);
    assert.ok(Array.isArray(result().inspection.selected.freeWalking.expanded.memories));
    assert.ok('rebelliousness' in result().inspection.selected.traits);
    assert.ok((await service.command('verify')).ok);
    a.ws.send(JSON.stringify({type:'reset',config:{...config,freeWalking:false,pedestrianRecovery:true}}));
    await until(()=>a.frames.some(f=>f.revision===3)&&stats(3));
    assert.equal(world(3).config.freeWalking,undefined);
    assert.ok(stats(3).pedestrianRecovery);assert.equal(stats(3).freeWalking,undefined);
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();await service.close();}
});

for(const mode of ['inline','worker'])test(mode+' light switches use authoritative circuit deltas and reconnect/reset snapshots',async()=>{
  const config={...DEFAULT_CONFIG,layout:'streets',size:300,shops:1,homes:1,count:1,cars:0,buses:0,activities:false};
  const service=await createService({config,port:0,mode,token:'private-test',log:()=>{}});
  const url='ws://127.0.0.1:'+service.address.port+'/ws';let a,b,c;
  try{
    a=eventClient(url);b=eventClient(url);await until(()=>a.frames.length&&b.frames.length);
    const world=a.messages.find(m=>m.type==='world'),{compileWorld}=await import('../src/shared/world.js');
    const home=compileWorld(world.definition).streetGeometry.buildings.find(b=>b.kind==='home');
    const sw=home.lighting.switches.find(s=>s.kind==='ceiling'),lamp=home.lighting.switches.find(s=>s.kind==='lamp');
    assert.ok(lamp&&sw&&lamp.circuit!==sw.circuit);
    const send=(client,revision,switchId,on)=>client.ws.send(JSON.stringify({type:'set-light',revision,switchId,on}));
    assert.ok(!world.lighting.on.includes(sw.circuit));
    send(a,1,sw.id,true);
    const event=client=>client.messages.find(m=>m.type==='light-state'&&m.changes.some(d=>d.id===sw.circuit&&d.on));
    await until(()=>event(a)&&event(b)&&a.messages.some(m=>m.type==='light-result'&&m.ok));assert.deepEqual(event(a),event(b));
    send(b,1,lamp.id,true);
    const lampEvent=client=>client.messages.find(m=>m.type==='light-state'&&m.changes.some(d=>d.id===lamp.circuit&&d.on));
    await until(()=>lampEvent(a)&&lampEvent(b)&&b.messages.some(m=>m.type==='light-result'&&m.ok));
    assert.deepEqual(lampEvent(a),lampEvent(b));
    assert.deepEqual(lampEvent(a).changes,[{id:lamp.circuit,on:true}]);
    c=eventClient(url);await until(()=>c.frames.length);
    const on=c.messages.find(m=>m.type==='world').lighting.on;
    assert.deepEqual(home.lighting.circuits.filter(c=>on.includes(c.id)).map(c=>c.id).sort(),[sw.circuit,lamp.circuit].sort());
    send(c,1,'invalid',true);await until(()=>c.messages.some(m=>m.type==='light-result'&&!m.ok));
    for(const asset of ['/shared/lighting.js','/lighting-view.js'])assert.equal((await fetch('http://127.0.0.1:'+service.address.port+asset)).status,200);
    assert.ok((await service.command('reset',{config})).ok);await until(()=>a.frames.some(f=>f.revision===2));
    const reset=a.messages.find(m=>m.type==='world'&&m.definition.revision===2).lighting.on;
    assert.ok(!home.lighting.circuits.some(c=>reset.includes(c.id)));
    send(c,1,sw.id,true);await until(()=>c.messages.some(m=>m.type==='light-result'&&!m.ok&&m.revision===1));
    assert.ok((await service.command('verify')).ok);
  }finally{a?.ws.terminate();b?.ws.terminate();c?.ws.terminate();await service.close();}
});
