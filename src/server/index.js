import http from 'node:http';
import {createReadStream,statSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,dirname} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {availableParallelism,cpus,hostname,totalmem} from 'node:os';
import {gitCommit} from './build.js';
import {Worker} from 'node:worker_threads';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {WebSocketServer,WebSocket} from 'ws';
import {VISUAL_THEMES,THEME_PACK_FILES} from '../shared/visual-themes.js';
import {DEFAULT_CONFIG,validateConfig} from './kernel.js';
import {DEFAULT_CLOCK_RATE} from './world-clock.js';
import {DEFAULT_DAYLIGHT_HOURS,DEFAULT_TWILIGHT_HOURS} from '../shared/daylight.js';
import {MAX_REPLAY_BYTES} from './replay.js';
import {Runner} from './runner.js';
import {summarize} from './metrics.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const hostDefault='127.0.0.1';
const MAX_QUEUED_BYTES=256*1024,MAX_WORLD_BYTES=4*1024*1024;
// Launch preset only: explicit layouts and low-level benchmark/service APIs
// keep their previous opt-in defaults. Colossus is a trusted LAN host.
export const CITY_START=Object.freeze({layout:'streets',curvedRoads:true,irregularRoads:true,homes:350,mediumHomes:150,shops:90,mediumShops:10,cars:500,buses:50,trafficDistribution:'distributed',residents:true,activities:true,life:true,freeWalking:true});
const contentType={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png'};
const staticFiles=new Map([
  ['/replay-export.js','src/client/replay-export.js'],
  ['/environment-controls.js','src/client/environment-controls.js'],['/gpu-timer.js','src/client/gpu-timer.js'],
  ['/ground-weathering.js','src/client/ground-weathering.js'],['/contact-shading.js','src/client/contact-shading.js'],
  ['/vehicle-light-controls.js','src/client/vehicle-light-controls.js'],['/vehicle-lamps.js','src/client/vehicle-lamps.js'],
  ['/headlights.js','src/client/headlights.js'],['/beam-geometry.js','src/client/beam-geometry.js'],
  ['/ground-lighting.js','src/client/ground-lighting.js'],['/sun-shadow.js','src/client/sun-shadow.js'],
  ['/shared/daylight.js','src/shared/daylight.js'],['/sky.js','src/client/sky.js'],['/solar-cycle.js','src/client/solar-cycle.js'],
  ['/shadow-geometry.js','src/client/shadow-geometry.js'],['/shadow-passes.js','src/client/shadow-passes.js'],
  ['/','src/client/index.html'],['/index.html','src/client/index.html'],['/app.js','src/client/app.js'],['/style.css','src/client/style.css'],
  ['/shared/planar.js','src/shared/planar.js'],['/shared/road-path.js','src/shared/road-path.js'],['/shared/junctions.js','src/shared/junctions.js'],['/shared/streets.js','src/shared/streets.js'],['/shared/drive-through.js','src/shared/drive-through.js'],['/shared/surface-relief.js','src/shared/surface-relief.js'],['/shared/windows.js','src/shared/windows.js'],['/shared/lighting.js','src/shared/lighting.js'],['/lighting-view.js','src/client/lighting-view.js'],['/local-lights.js','src/client/local-lights.js'],['/window-view.js','src/client/window-view.js'],['/curtains/manifest.json','assets/textures/curtains/manifest.json'],['/curtains/curtain-atlas.png','assets/textures/curtains/curtain-atlas.png'],['/shared/buildings.js','src/shared/buildings.js'],['/shared/houses.js','src/shared/houses.js'],['/shared/furniture.js','src/shared/furniture.js'],['/building-view.js','src/client/building-view.js'],['/shared/mobility.js','src/shared/mobility.js'],['/render-loop.js','src/client/render-loop.js'],['/vehicle-view.js','src/client/vehicle-view.js'],['/traffic-inspector.js','src/client/traffic-inspector.js'],['/resident-inspector.js','src/client/resident-inspector.js'],['/all-sims.js','src/client/all-sims.js'],['/sim-follow.js','src/client/sim-follow.js'],['/street-view.js','src/client/street-view.js'],
  ['/shared/home-finishes.js','src/shared/home-finishes.js'],['/home-appearance.js','src/client/home-appearance.js'],['/home-material.js','src/client/home-material.js'],['/homes/manifest.json','assets/textures/homes/manifest.json'],['/homes/home-atlas.png','assets/textures/homes/home-atlas.png'],['/homes/home-normal.png','assets/textures/homes/home-normal.png'],
  ['/shared/medium-apartments.js','src/shared/medium-apartments.js'],['/shared/medium-apartments-shell.js','src/shared/medium-apartments-shell.js'],
  ['/elevator-mesh.js','src/client/elevator-mesh.js'],
  ['/elevator-view.js','src/client/elevator-view.js'],
  ['/door-mesh.js','src/client/door-mesh.js'],['/door-view.js','src/client/door-view.js'],['/shared/doors.js','src/shared/doors.js'],
  ['/building-controls.js','src/client/building-controls.js'],['/cutaway.js','src/client/cutaway.js'],
  ['/shared/yard-paths.js','src/shared/yard-paths.js'],
  ['/shared/backyards.js','src/shared/backyards.js'],['/backyard-view.js','src/client/backyard-view.js'],['/garden-plants.js','src/client/garden-plants.js'],
  ['/shared/medium-houses.js','src/shared/medium-houses.js'],['/shared/medium-shells.js','src/shared/medium-shells.js'],
  ['/shared/shell-kit.js','src/shared/shell-kit.js'],['/shared/storeys.js','src/shared/storeys.js'],
  ['/shared/shop-signs.js','src/shared/shop-signs.js'],['/loaf.js','src/client/loaf.js'],
  ['/shared/small-shops.js','src/shared/small-shops.js'],['/shared/shop-shells.js','src/shared/shop-shells.js'],['/shared/shop-interiors.js','src/shared/shop-interiors.js'],
  ['/shared/small-apartments.js','src/shared/small-apartments.js'],
  ['/shared/cove.js','src/shared/cove.js'],['/shared/cove-shell.js','src/shared/cove-shell.js'],
  ['/shared/small-houses.js','src/shared/small-houses.js'],['/shared/small-shells.js','src/shared/small-shells.js'],
  ['/shared/interior-paths.js','src/shared/interior-paths.js'],
  ['/theme-loader.js','src/client/theme-loader.js'],['/shared/visual-themes.js','src/shared/visual-themes.js'],
  ['/shared/furniture-finishes.js','src/shared/furniture-finishes.js'],['/walk-camera.js','src/client/walk-camera.js'],
  ['/shared/home-interiors.js','src/shared/home-interiors.js'],['/home-interior-view.js','src/client/home-interior-view.js'],['/interior-material.js','src/client/interior-material.js'],['/interiors/manifest.json','assets/textures/interiors/manifest.json'],['/interiors/interior-atlas.png','assets/textures/interiors/interior-atlas.png'],
  ['/buildings/manifest.json','assets/textures/buildings/manifest.json'],['/buildings/building-atlas.png','assets/textures/buildings/building-atlas.png'],['/street/manifest.json','assets/textures/street/manifest.json'],['/street/street-atlas.png','assets/textures/street/street-atlas.png'],
  ['/protocol.js','src/shared/protocol.js'],['/shared/protocol.js','src/shared/protocol.js'],['/vendor/three.module.js','node_modules/three/build/three.module.js'],
  ['/vendor/three.core.js','node_modules/three/build/three.core.js'],
  ['/vendor/OrbitControls.js','node_modules/three/examples/jsm/controls/OrbitControls.js']
]);
for(const id of Object.keys(VISUAL_THEMES))for(const file of THEME_PACK_FILES)staticFiles.set('/themes/'+id+'/'+file,'assets/textures/themes/'+id+'/'+file);
function sameToken(a,b){
  if(typeof a!=='string'||a.length>256)return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
export async function createService({config=DEFAULT_CONFIG,mode='worker',host=hostDefault,port=8091,
  token=null,profile=false,log=console.log}={}){
  config=validateConfig(config);
  if(!['inline','worker'].includes(mode))throw new Error('Mode must be worker or inline');
  if(token!==null&&(typeof token!=='string'||!token.length||token.length>256))throw new Error('Invalid host token');
  let world=null,last=null,stats=null,owner,closed=false,ownerError=null,requestId=0,pendingReset=null;
  let netWindow=performance.now(),hostELU=performance.eventLoopUtilization();
  const monitor=monitorEventLoopDelay({resolution:20});monitor.enable();
  const commit=gitCommit();
  const meta={mode,profile,hostTokenRequired:token!==null,commit:commit.slice(0,7),node:process.version,platform:process.platform,arch:process.arch,
    cpu:cpus()[0]?.model,logicalCores:availableParallelism(),totalMemory:totalmem(),server:hostname()};
  const clients=new Map(),pending=new Map();
  const wss=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false,clientTracking:false});
  function json(ws,obj,critical=false){
    if(ws.readyState!==WebSocket.OPEN)return;
    const transferring=clients.get(ws)?.transferBytes??0;
    // During a bounded world or replay transfer allow its own bytes, plus the
    // same normal budget for reliable deltas/control replies. Drop transient
    // telemetry until the world has been handed to the socket.
    if(!critical&&transferring)return;
    if(ws.bufferedAmount>MAX_QUEUED_BYTES+transferring){if(critical)ws.close(1013,'Slow connection; reconnect');return;}
    ws.send(JSON.stringify(obj),err=>{if(err)ws.terminate();});
  }
  function currentElevators(){
    // A late observer joins a trip in progress. Age only the presentation
    // timer against the latest owner tick. The next stop stays authoritative.
    if(!last||!world?.elevators)return world?.elevators;
    return world.elevators.map(e=>e.remaining&&last.tick>e.tick?
      {...e,tick:last.tick,remaining:Math.max(0,e.remaining-(last.tick-e.tick)/world.config.hz)}:e);
  }
  function sendWorld(ws,c){
    sendTransfer(ws,c,world.elevators?{...world,elevators:currentElevators()}:world,MAX_WORLD_BYTES);
  }
  function sendTransfer(ws,c,data,limit){
    if(ws.readyState!==WebSocket.OPEN)return;
    if(c.transferBytes||ws.bufferedAmount>MAX_QUEUED_BYTES){ws.close(1013,'Slow connection; reconnect');return;}
    const payload=JSON.stringify(data),bytes=Buffer.byteLength(payload);
    if(bytes>limit){ws.close(1009,'Data exceeds transfer limit');return;}
    c.transferBytes=bytes;
    ws.send(payload,err=>{c.transferBytes=0;if(err)ws.terminate();});
  }
  function publish(ws,c,frame){
    if(ws.readyState!==WebSocket.OPEN)return;
    if(c.transferBytes||c.outstanding.length>=4||ws.bufferedAmount>0||c.sending){c.skipped++;return;}
    c.sending=true;c.outstanding.push(frame.sequence);c.sent++;c.bytes+=frame.buffer.byteLength;
    ws.send(frame.buffer,{binary:true},err=>{c.sending=false;if(err)ws.terminate();});
  }
  let readyResolve,readyReject;
  const ready=new Promise((a,b)=>{readyResolve=a;readyReject=b;});
  function onOwner(msg){
    if(closed)return;
    if(msg.type==='world'){
      world=msg;last=null;stats=null;
      for(const [ws,c] of clients){c.outstanding=[];c.lastAck=0;sendWorld(ws,c);}
      readyResolve();
    }else if(msg.type==='clock-state'){
      if(msg.revision!==world?.definition.revision)return;
      world={...world,clock:msg.clock};
      for(const [ws] of clients)json(ws,msg,true);
    }else if(msg.type==='elevator-state'){
      if(world?.definition.revision!==msg.revision||!world.elevators)return;
      const changes=new Map(msg.changes.map(e=>[e.building,e]));
      world={...world,elevators:world.elevators.map(e=>changes.get(e.building)??e)};
      for(const [ws] of clients)json(ws,msg,true);
    }else if(msg.type==='door-state'){
      if(world?.definition.revision!==msg.revision||!world.doors||msg.sequence<=world.doors.sequence)return;
      const open=new Set(world.doors.open),held=new Set(world.doors.held);
      for(const change of msg.changes){
        if(change.open)open.add(change.id);else open.delete(change.id);
        if(change.held)held.add(change.id);else held.delete(change.id);
      }
      world={...world,doors:{sequence:msg.sequence,open:[...open].sort(),held:[...held].sort()}};
      for(const [ws] of clients)json(ws,msg,true);
    }else if(msg.type==='curtain-state'){
      if(world?.definition.revision!==msg.revision||!world.curtains||msg.sequence<=world.curtains.sequence)return;
      // Owner is the only writer. Host retains a compact read replica for
      // subsequent connections/reconnect; apply reliable ordered deltas.
      const closed=new Set(world.curtains.closed);
      for(const change of msg.changes){if(change.closed)closed.add(change.id);else closed.delete(change.id);}
      world={...world,curtains:{sequence:msg.sequence,closed:[...closed].sort()}};
      for(const [ws] of clients)json(ws,msg,true);
    }else if(msg.type==='light-state'){
      if(world?.definition.revision!==msg.revision||!world.lighting||msg.sequence<=world.lighting.sequence)return;
      const on=new Set(world.lighting.on);
      for(const change of msg.changes){if(change.on)on.add(change.id);else on.delete(change.id);}
      world={...world,lighting:{sequence:msg.sequence,on:[...on].sort()}};
      for(const [ws] of clients)json(ws,msg,true);
    }else if(msg.type==='snapshot'){
      if(world?.definition.revision===msg.revision){
        last=msg;
        for(const [ws,c] of clients)publish(ws,c,msg);
      }
      owner.command({type:'ack',revision:msg.revision,sequence:msg.sequence});
    }else if(msg.type==='stats'){
      stats=msg.stats;
      if(stats.revision===world?.definition.revision&&stats.clock)world={...world,clock:stats.clock};
      const now=performance.now(),elapsed=now-netWindow;
      const loop={p95Ms:monitor.percentile(95)/1e6,maxMs:monitor.max/1e6,
        utilization:performance.eventLoopUtilization(hostELU).utilization};
      monitor.reset();hostELU=performance.eventLoopUtilization();netWindow=now;
      for(const [ws,c] of clients){
        json(ws,{type:'stats',stats,transport:{windowMs:elapsed,sentHz:c.sent*1000/elapsed,
          ackHz:c.acked*1000/elapsed,bytesPerSecond:c.bytes*1000/elapsed,skipped:c.skipped,
          outstanding:c.outstanding.length,bufferedBytes:ws.bufferedAmount,hostLoop:loop,clients:clients.size,
          ackPoseAge:summarize(c.ackDelay)}});
        c.sent=c.acked=c.bytes=c.skipped=0;c.ackDelay=[];
      }
    }else if(msg.type==='result'){
      const p=pending.get(msg.requestId);pending.delete(msg.requestId);
      if(p){clearTimeout(p.timer);p.resolve(msg);}
      if(pendingReset===msg.requestId)pendingReset=null;
    }
  }
  function failed(error){
    ownerError=String(error?.message||error);readyReject(error);
    for(const [ws] of clients)json(ws,{type:'error',error:'Simulation owner failed: '+ownerError},true);
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(error);}
    pending.clear();pendingReset=null;
    log('Simulation owner failed: '+ownerError);
  }
  try {
    if(mode==='worker'){
      const worker=new Worker(new URL('./worker.js',import.meta.url),{workerData:{config,profile}});
      worker.on('message',onOwner);worker.on('error',failed);worker.on('exit',code=>{if(!closed)failed(new Error('Worker exited '+code));});
      owner={command:m=>worker.postMessage(m),stop:()=>worker.terminate()};
    }else{
      // Constructor sends initial world synchronously, snapshots start on a later timer.
      const runner=new Runner(config,onOwner,{profile});
      owner={command:m=>runner.command(m),stop:()=>runner.stop()};runner.start();
    }
    await ready;
  }catch(e){closed=true;monitor.disable();await owner?.stop();throw e;}
  function command(type,extra={}){
    if(ownerError||closed)return Promise.reject(new Error(ownerError||'Service closed'));
    if(pending.size>=4)return Promise.reject(new Error('Owner command queue full'));
    if(pendingReset!==null&&type==='reset')return Promise.reject(new Error('Reset already in progress'));
    const id=++requestId;
    if(type==='reset')pendingReset=id;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        pending.delete(id); // Do not permit a second reset until the first returns.
        reject(new Error('Owner response timed out; check server status'));
      },type==='reset'?90000:15000);
      pending.set(id,{resolve,reject,timer});
      owner.command({type,requestId:id,...extra});
    });
  }
  const server=http.createServer((req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='GET'){res.writeHead(405);res.end();return;}
    const path=(req.url||'').split('?')[0];
    if(path==='/health'){
      res.setHeader('Content-Type','application/json');res.writeHead(ownerError?503:200);
      res.end(JSON.stringify({ok:!ownerError,world:world?.definition,config:world?.config,curtains:world?.curtains,doors:world?.doors,elevators:currentElevators(),lighting:world?.lighting,clock:world?.clock,meta,stats,error:ownerError}));return;
    }
    const rel=staticFiles.get(path);
    if(!rel){res.writeHead(404);res.end('Not found');return;}
    const file=resolve(root,rel),ext=file.slice(file.lastIndexOf('.'));
    try{
      const size=statSync(file).size;
      res.writeHead(200,{'Content-Type':contentType[ext]||'application/octet-stream','Content-Length':size});
      createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }catch{res.writeHead(503);res.end('Install dependencies with npm ci');}
  });
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/ws'||clients.size>=8){socket.destroy();return;}
    // Reject cross-site browser WebSockets. CLI clients may omit Origin.
    if(req.headers.origin){
      try{const origin=new URL(req.headers.origin);if(origin.protocol!=='http:'||origin.host!==req.headers.host)throw Error();}
      catch{socket.destroy();return;}
    }
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  wss.on('connection',ws=>{
    const c={outstanding:[],sent:0,acked:0,bytes:0,skipped:0,lastAck:0,sending:false,transferBytes:0,ackDelay:[],rateAt:performance.now(),rate:0,alive:true,replayAt:-Infinity,replaying:false,inspectAt:-Infinity,rosterAt:-Infinity,inspecting:false,doorAt:-Infinity,doorPending:false,elevatorAt:-Infinity,elevatorPending:false,curtainAt:-Infinity,curtainPending:false,lightAt:-Infinity,lightPending:false};
    clients.set(ws,c);ws.on('error',()=>ws.terminate());ws.on('close',()=>clients.delete(ws));
    ws.on('pong',()=>{c.alive=true;});
    json(ws,{type:'hello',meta},true);sendWorld(ws,c);
    if(stats)json(ws,{type:'stats',stats});
    if(last)publish(ws,c,last);
    ws.on('message',async(data,binary)=>{
      const now=performance.now();
      if(now-c.rateAt>1000){c.rateAt=now;c.rate=0;}
      if(binary||++c.rate>180){ws.close(1008,'Invalid input rate/type');return;}
      let m;try{m=JSON.parse(data.toString());}catch{return;}
      if(!m||typeof m!=='object')return;
      if(m.type==='ack'){
        if(m.revision!==world.definition.revision||!Number.isInteger(m.sequence)||m.sequence<=c.lastAck)return;
        const i=c.outstanding.indexOf(m.sequence);
        if(i<0)return;
        c.acked+=i+1;c.outstanding.splice(0,i+1);c.lastAck=m.sequence;
        if(Number.isFinite(m.ageMs)&&m.ageMs>=0&&m.ageMs<60000&&c.ackDelay.length<240)c.ackDelay.push(m.ageMs);
      }else if(m.type==='ping'&&Number.isFinite(m.clientTime)){
        json(ws,{type:'pong',clientTime:m.clientTime,serverTime:Date.now()});
      }else if(m.type==='elevator'){
        const reply=obj=>json(ws,{type:'elevator-result',revision:m.revision,building:m.building,...obj},true);
        if(!Number.isInteger(m.revision)||typeof m.building!=='string'||m.building.length>80||
          !Number.isInteger(m.level)||!['call','ride'].includes(m.action))return;
        if(m.revision!==world.definition.revision){reply({ok:false,error:'World changed, select a floor again'});return;}
        if(c.elevatorPending||now-c.elevatorAt<100){reply({ok:false,error:'Elevator control busy, click again'});return;}
        c.elevatorAt=now;c.elevatorPending=true;
        try{const result=await command('elevator',{revision:m.revision,building:m.building,level:m.level,action:m.action});
          reply({ok:result.ok,error:result.error});}
        catch(e){reply({ok:false,error:e.message});}finally{c.elevatorPending=false;}
      }else if(m.type==='set-door'){
        const reply=obj=>json(ws,{type:'door-result',revision:m.revision,doorId:m.doorId,held:m.held,...obj},true);
        if(!Number.isInteger(m.revision)||typeof m.doorId!=='string'||m.doorId.length>160||typeof m.held!=='boolean')return;
        if(m.revision!==world.definition.revision){reply({ok:false,error:'World changed; click again'});return;}
        if(c.doorPending||now-c.doorAt<120){reply({ok:false,error:'Door control busy; click again'});return;}
        c.doorAt=now;c.doorPending=true;
        try{const result=await command('set-door',{revision:m.revision,doorId:m.doorId,held:m.held});
          reply({ok:result.ok,error:result.error});}
        catch(e){reply({ok:false,error:e.message});}finally{c.doorPending=false;}
      }else if(m.type==='set-curtain'){
        const reply=obj=>json(ws,{type:'curtain-result',revision:m.revision,windowId:m.windowId,...obj},true);
        if(!Number.isInteger(m.revision)||typeof m.windowId!=='string'||m.windowId.length>160||typeof m.closed!=='boolean')return;
        if(m.revision!==world.definition.revision){reply({ok:false,error:'World changed; click again'});return;}
        if(c.curtainPending||now-c.curtainAt<120){reply({ok:false,error:'Window control busy, click again'});return;}
        c.curtainAt=now;c.curtainPending=true;
        try{const result=await command('set-curtain',{revision:m.revision,windowId:m.windowId,closed:m.closed});
          reply({ok:result.ok,error:result.error});}
        catch(e){reply({ok:false,error:e.message});}finally{c.curtainPending=false;}
      }else if(m.type==='set-light'){
        const reply=obj=>json(ws,{type:'light-result',revision:m.revision,switchId:m.switchId,...obj},true);
        if(!Number.isInteger(m.revision)||typeof m.switchId!=='string'||m.switchId.length>160||typeof m.on!=='boolean')return;
        if(m.revision!==world.definition.revision){reply({ok:false,error:'World changed; click again'});return;}
        if(c.lightPending||now-c.lightAt<120){reply({ok:false,error:'Light control busy; click again'});return;}
        c.lightAt=now;c.lightPending=true;
        try{const result=await command('set-light',{revision:m.revision,switchId:m.switchId,on:m.on});reply({ok:result.ok,error:result.error});}
        catch(e){reply({ok:false,error:e.message});}finally{c.lightPending=false;}
      }else if(m.type==='export-replay'){
        if(!Number.isSafeInteger(m.request)||m.request<=0||!Number.isInteger(m.revision))return;
        const header={type:'replay-result',revision:m.revision,request:m.request};
        const reject=error=>json(ws,{...header,ok:false,error},true);
        if(m.revision!==world.definition.revision){reject('World changed, capture again');return;}
        if(c.replaying||now-c.replayAt<1000||c.transferBytes||ws.bufferedAmount>MAX_QUEUED_BYTES){
          reject('Replay busy, try again in a second');return;
        }
        c.replayAt=now;c.replaying=true;
        try{
          const result=await command('export-replay',{revision:m.revision,focus:m.focus,commit});
          if(world.definition.revision!==m.revision)reject('World changed, capture again');
          else if(!result.ok)reject(result.error);
          else sendTransfer(ws,c,{...header,ok:true,replay:result.replay},MAX_REPLAY_BYTES);
        }catch(e){reject(e.message);}
        finally{c.replaying=false;}
      }else if(m.type==='inspect-resident-roster'){
        // At most one pending inspector operation per connection. Full lists
        // are opt-in and sampled slowly, not included in pose keyframes.
        if(!Number.isSafeInteger(m.request)||m.request<=0||!Number.isInteger(m.revision))return;
        const reply=obj=>json(ws,{type:'resident-roster',request:m.request,revision:m.revision,...obj});
        if(m.revision!==world.definition.revision){reply({ok:false,error:'World changed; open roster again'});return;}
        if(c.inspecting||now-c.inspectAt<450||now-c.rosterAt<1800||ws.bufferedAmount>0){reply({ok:false,error:'Roster busy; retrying'});return;}
        c.inspecting=true;c.inspectAt=c.rosterAt=now;
        try{
          const result=await command(m.type,{revision:m.revision});
          if(world.definition.revision!==m.revision)reply({ok:false,error:'World changed; open roster again'});
          else reply({ok:result.ok,inspection:result.inspection,error:result.error});
        }catch(e){reply({ok:false,error:e.message});}
        finally{c.inspecting=false;}
      }else if(m.type==='inspect-traffic'||m.type==='inspect-resident'){
        // Read-only, opt-in, one outstanding bounded owner request per client.
        const resident=m.type==='inspect-resident',field=resident?'residentId':'vehicleId';
        const valid=Number.isSafeInteger(m.request)&&m.request>0&&Number.isInteger(m.revision)&&
          Number.isInteger(m[field])&&m[field]>=0&&m[field]<=0xffffffff&&(!resident||m.offset===undefined||(Number.isInteger(m.offset)&&m.offset>=0&&m.offset<=10000));
        if(!valid)return;
        const reply=obj=>json(ws,{type:resident?'resident-inspection':'traffic-inspection',request:m.request,revision:m.revision,...obj});
        if(c.inspecting||now-c.inspectAt<450){reply({ok:false,error:'Inspector busy; retry'});return;}
        c.inspectAt=now;c.inspecting=true;
        try{
          const result=await command(m.type,{revision:m.revision,[field]:m[field],...(resident?{offset:m.offset??0}:{})});
          if(world.definition.revision!==m.revision)reply({ok:false,error:'World changed; select again'});
          else reply({ok:result.ok,inspection:result.inspection,error:result.error});
        }catch(e){reply({ok:false,error:e.message});}
        finally{c.inspecting=false;}
      }else if(m.type==='reset'||m.type==='verify'||m.type==='profile'||m.type==='set-clock-rate'){
        const reply=result=>json(ws,{...result,type:'control',action:m.type},true);
        if(token!==null&&!sameToken(m.token,token)){reply({ok:false,error:'Host token required'});return;}
        try{
          if(m.type==='profile'){
            meta.profile=!!m.enabled;owner.command({type:'profile',enabled:meta.profile});
            reply({ok:true,profile:meta.profile,message:'Timing diagnostics '+(meta.profile?'enabled':'disabled')});return;
          }
          const result=await command(m.type,m.type==='reset'?{config:validateConfig(m.config)}:m.type==='set-clock-rate'?
            {rate:m.rate,revision:m.revision,daylightHours:m.daylightHours,twilightHours:m.twilightHours}:{});
          reply(result);
        }catch(e){reply({ok:false,error:e.message});}
      }
    });
  });
  const heartbeat=setInterval(()=>{
    for(const [ws,c] of clients){if(!c.alive){ws.terminate();continue;}c.alive=false;ws.ping();}
  },15000);heartbeat.unref();
  async function close(){
    if(closed)return;
    closed=true;clearInterval(heartbeat);monitor.disable();
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('Service closed'));}
    pending.clear();
    for(const [ws] of clients)ws.terminate();
    await owner.stop();wss.close();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
  }
  try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});}
  catch(e){await close();throw e;}
  return {server,address:server.address(),token,meta,command,close};
}
export function parseOptions(argv=process.argv.slice(2),env=process.env){
  const args={};
  for(const a of argv){
    const m=/^--([a-z-]+)=(.+)$/.exec(a);
    if(!m||!['count','hz','publish-hz','seed','size','layout','cars','buses','shops','medium-shops','homes','medium-homes','small-apartments','medium-apartments','activities','residents','life','clock-rate','daylight-hours','twilight-hours','traffic-distribution','pedestrian-recovery','free-walking','curved-roads','irregular-roads','mode','host','port','profile'].includes(m[1]))throw new Error('Use --key=value; unknown option '+a);
    args[m[1]]=m[2];
  }
  const value=(key,fallback)=>args[key]??env[key.toUpperCase().replaceAll('-','_')]??fallback;
  // Bare startup uses the full city; specifying a layout explicitly opts
  // into its original testbed defaults. Other CLI/env options override the
  // selected preset, including smaller counts or disabling individual modes.
  const explicitLayout=value('layout',undefined),city=explicitLayout===undefined;
  const defaults=city?CITY_START:{};
  const layout=explicitLayout??defaults.layout;
  // An explicit house count replaces the preset mix. Historical --homes=N
  // fixtures still get exactly N small houses and no additional residents' lots.
  const customShops=value('shops')!==undefined||value('medium-shops')!==undefined;
  const shops=Number(customShops?value('shops',0):defaults.shops??0),mediumShops=Number(customShops?value('medium-shops',0):defaults.mediumShops??0);
  const customHomes=value('homes')!==undefined||value('medium-homes')!==undefined;
  const homes=Number(customHomes?value('homes',0):defaults.homes??0);
  const mediumHomes=Number(customHomes?value('medium-homes',0):defaults.mediumHomes??0);
  const smallApartments=Number(value('small-apartments',0)),mediumApartments=Number(value('medium-apartments',0));
  const activityOption=String(value('activities',defaults.activities&&(shops+mediumShops)>0?'1':'0'));if(!['0','1'].includes(activityOption))throw Error('Use --activities=0 or 1');
  const recoveryOption=String(value('pedestrian-recovery','0'));if(!['0','1'].includes(recoveryOption))throw Error('Use --pedestrian-recovery=0 or 1');
  const freeOption=String(value('free-walking',defaults.freeWalking?'1':'0'));if(!['0','1'].includes(freeOption))throw Error('Use --free-walking=0 or 1');
  const residentOption=String(value('residents',defaults.residents?'1':'0'));if(!['0','1'].includes(residentOption))throw Error('Use --residents=0 or 1');
  const lifeOption=String(value('life',defaults.life&&residentOption==='1'?'1':'0'));if(!['0','1'].includes(lifeOption))throw Error('Use --life=0 or 1');
  const irregularOption=String(value('irregular-roads',defaults.irregularRoads?'1':'0'));if(!['0','1'].includes(irregularOption))throw Error('Use --irregular-roads=0 or 1');
  const curveOption=String(value('curved-roads',defaults.curvedRoads?'1':'0'));if(!['0','1'].includes(curveOption))throw Error('Use --curved-roads=0 or 1');
  const config=validateConfig({life:lifeOption==='1',clockRate:Number(value('clock-rate',DEFAULT_CLOCK_RATE)),irregularRoads:irregularOption==='1',curvedRoads:curveOption==='1',freeWalking:freeOption==='1',residents:residentOption==='1',pedestrianRecovery:recoveryOption==='1',activities:activityOption==='1',count:Number(value('count',DEFAULT_CONFIG.count)),hz:Number(value('hz',DEFAULT_CONFIG.hz)),
    daylightHours:Number(value('daylight-hours',DEFAULT_DAYLIGHT_HOURS)),twilightHours:Number(value('twilight-hours',DEFAULT_TWILIGHT_HOURS)),
    publishHz:Number(value('publish-hz',DEFAULT_CONFIG.publishHz)),seed:Number(value('seed',DEFAULT_CONFIG.seed)),size:Number(value('size',DEFAULT_CONFIG.size)),layout,trafficDistribution:value('traffic-distribution',defaults.trafficDistribution??'centralized'),shops,mediumShops,homes,mediumHomes,smallApartments,mediumApartments,...(value('cars',defaults.cars)!==undefined?{cars:Number(value('cars',defaults.cars))}:{}),...(value('buses',defaults.buses)!==undefined?{buses:Number(value('buses',defaults.buses))}:{})});
  const port=Number(value('port',8091));
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid port');
  return {config,host:value('host',city?'0.0.0.0':hostDefault),port,mode:value('mode','worker'),profile:value('profile','0')==='1',...(env.AISLAND_HOST_TOKEN?{token:env.AISLAND_HOST_TOKEN}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const service=await createService(parseOptions());
    console.log('AIsland listening at http://'+service.address.address+':'+service.address.port+' ('+service.meta.mode+')');
    console.log(service.token?'Host controls require AISLAND_HOST_TOKEN.':'Host controls open to connected LAN clients (trusted LAN only).');
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await service.close();});
  }catch(e){console.error(e.message);process.exitCode=1;}
}
