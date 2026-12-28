import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {parseOptions,createService} from '../src/server/index.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {MAX_TEST_HOMES,MAX_TEST_SHOPS,MAX_TEST_MEDIUM_SHOPS,MEDIUM_SHOPS,MEDIUM_HOUSES,SMALL_SHOPS} from '../src/shared/buildings.js';
import {validateBuildingCorridors} from '../src/shared/streets.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {decodeSnapshot} from '../src/shared/protocol.js';

test('bare launch selects full LAN city; explicit layouts retain test presets and overrides',()=>{
  const {config,host,port,mode}=parseOptions([],{});
  assert.deepEqual(config,{...DEFAULT_CONFIG,layout:'streets',curvedRoads:true,irregularRoads:true,homes:350,mediumHomes:150,shops:90,mediumShops:10,cars:500,buses:50,trafficDistribution:'distributed',residents:true,activities:true,life:true,freeWalking:true,pedestrianRecovery:true});
  assert.equal(host,'0.0.0.0');assert.equal(port,8091);assert.equal(mode,'worker');
  const html=readFileSync(new URL('../src/client/index.html',import.meta.url),'utf8');
  for(const [name,max] of [['homes',MAX_TEST_HOMES],['mediumHomes',MAX_TEST_HOMES],['shops',MAX_TEST_SHOPS],['mediumShops',MAX_TEST_MEDIUM_SHOPS]])assert.match(html,new RegExp('id="'+name+'"[^>]*max="'+max+'"'));
  assert.deepEqual(parseOptions(['--layout=primitive'],{}).config,DEFAULT_CONFIG);
  assert.equal(parseOptions(['--layout=primitive'],{}).host,'127.0.0.1');
  const old=parseOptions(['--layout=streets'],{}).config;
  assert.equal(old.cars,16);assert.equal(old.buses,4);assert.equal(old.homes,undefined);assert.equal(old.shops,undefined);assert.equal(old.residents,undefined);
  assert.equal(old.irregularRoads,undefined);
  assert.equal(parseOptions(['--irregular-roads=0'],{}).config.irregularRoads,undefined);
  assert.equal(parseOptions(['--layout=streets','--irregular-roads=1'],{}).config.irregularRoads,true);
  assert.throws(()=>parseOptions(['--irregular-roads=2'],{}),/irregular-roads/);
  assert.throws(()=>parseOptions(['--layout=primitive','--irregular-roads=1'],{}),/Irregular roads require streets/);
  for(const id of ['bendClose','angledClose','deadEndClose','irregularRoads'])assert.ok(html.includes(`id="${id}"`));
  assert.equal(parseOptions(['--homes=12','--cars=2','--host=127.0.0.1'],{HOMES:'24'}).config.homes,12);
  assert.equal(parseOptions(['--host=127.0.0.1'],{}).host,'127.0.0.1');
  assert.equal(parseOptions([],{HOST:'127.0.0.1',HOMES:'24'}).config.homes,24);
  assert.equal(parseOptions(['--shops=0'],{}).config.activities,undefined);
  assert.throws(()=>parseOptions(['--shops=0','--activities=1'],{}),/activities require/);
  assert.throws(()=>parseOptions(['--homes=501'],{}),/home count/);
  assert.equal(parseOptions(['--homes=12'],{}).config.mediumHomes,undefined);
  assert.equal(parseOptions(['--medium-homes=3'],{}).config.homes,undefined);
  assert.equal(parseOptions(['--layout=streets'],{MEDIUM_HOMES:'3'}).config.mediumHomes,3);
  assert.equal(parseOptions(['--homes=350','--medium-homes=150'],{MEDIUM_HOMES:'42'}).config.mediumHomes,150);
  for(const n of [-1,1.1,501])assert.throws(()=>parseOptions(['--medium-homes='+n],{}),/home count/);
  assert.throws(()=>parseOptions(['--layout=primitive','--medium-homes=1'],{}),/home count/);
  assert.throws(()=>parseOptions(['--homes=350','--medium-homes=151'],{}),/home count/);
  assert.throws(()=>parseOptions(['--shops=101'],{}),/shop count/);
  assert.equal(parseOptions(['--medium-shops=3'],{}).config.shops,undefined);
  assert.equal(parseOptions(['--medium-shops=3'],{}).config.activities,true);
  assert.equal(parseOptions(['--shops=12'],{}).config.mediumShops,undefined);
  assert.throws(()=>parseOptions(['--medium-shops=51'],{}),/shop count/);
});

test('compiler broad phase retains inclusive radius and pocket checks across cell boundaries',()=>{
  const rect=(minX,minZ,maxX,maxZ)=>({minX,minZ,maxX,maxZ});
  const links=[{id:'link',kind:'interior',building:'home',safe:rect(16,-2,25,2),pockets:[rect(-17,-17,-15,-15)]}];
  const slot={id:'slot',position:{x:20,z:0}},wall={id:'wall',...rect(15-WALK_RADIUS,-1,16-WALK_RADIUS,1)};
  const b={id:'home',walls:[wall],slots:[slot]};
  assert.throws(()=>validateBuildingCorridors([b],{links}),/corridor intersects wall/);
  b.walls=[{...wall,minX:wall.minX-.01,maxX:wall.maxX-.01}];assert.doesNotThrow(()=>validateBuildingCorridors([b],{links}));
  b.walls=[{id:'corner',...rect(-15+WALK_RADIUS,-16,-14,-15.5)}];
  assert.throws(()=>validateBuildingCorridors([b],{links}),/corridor intersects wall/);
  b.walls=[];b.slots=[{...slot,position:{x:15,z:0}}];assert.throws(()=>validateBuildingCorridors([b],{links}),/unreachable furniture slot/);
});

function client(url){
  const ws=new WebSocket(url),messages=[],frames=[],order=[];
  ws.on('error',()=>{});
  ws.on('message',(data,binary)=>{
    if(binary){const f=decodeSnapshot(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));frames.push(f);order.push(['frame',f.revision]);ws.send(JSON.stringify({type:'ack',revision:f.revision,sequence:f.sequence}));}
    else{const m=JSON.parse(data.toString());messages.push(m);if(m.type==='world')order.push(['world',m.definition.revision]);}
  });
  return {ws,messages,frames,order};
}
async function until(fn,timeout=20000){
  const end=Date.now()+timeout;
  while(!fn()){if(Date.now()>end)throw Error('Timed out waiting for city');await new Promise(r=>setTimeout(r,25));}
}

test('worker can reset to the full city, deliver its large world, expose resident roster and reconnect',async()=>{
  const config=parseOptions([],{}).config,s=await createService({config:{...DEFAULT_CONFIG,count:20},port:0,mode:'worker',log:()=>{}});
  let a,b;
  try{
    const url='ws://127.0.0.1:'+s.address.port+'/ws';
    a=client(url);await until(()=>a.frames.length>0);
    a.ws.send(JSON.stringify({type:'reset',config}));
    await until(()=>a.messages.some(m=>m.type==='control')&&a.frames.some(f=>f.revision===2),90000);
    assert.ok(a.messages.find(m=>m.type==='control').ok);
    const world=a.messages.find(m=>m.type==='world'&&m.definition.revision===2);
    assert.ok(Buffer.byteLength(JSON.stringify(world))>256*1024,'larger than ordinary queue budget');
    assert.equal(world.definition.streets.buildings.length,600);
    assert.equal(world.definition.streets.buildings.filter(p=>p.id.startsWith('home-')).length,500);
    assert.equal(world.definition.streets.buildings.filter(p=>p.id.startsWith('shop-')).length,100);
    assert.deepEqual(SMALL_SHOPS.map(({id})=>world.definition.streets.buildings.filter(p=>p.recipe===id).length).sort((a,b)=>a-b),[22,22,23,23]);
    assert.deepEqual(MEDIUM_SHOPS.map(shop=>world.definition.streets.buildings.filter(p=>p.recipe===shop.id).length),[4,3,3]);
    assert.equal(world.config.mediumShops,10);
    assert.equal(world.config.mediumHomes,150);
    const mix=MEDIUM_HOUSES.map(({id})=>world.definition.streets.buildings.filter(p=>p.recipe===id).length);
    assert.deepEqual(mix.sort((a,b)=>a-b),[37,37,38,38]);
    assert.equal(world.config.residents,true);assert.equal(world.config.activities,true);assert.equal(world.config.freeWalking,true);
    const frame=a.frames.find(f=>f.revision===2);assert.equal(frame.count,1000);assert.equal(frame.vehicleCount,550);
    assert.ok(a.order.findIndex(([kind,rev])=>kind==='world'&&rev===2)<a.order.findIndex(([kind,rev])=>kind==='frame'&&rev===2));
    a.ws.send(JSON.stringify({type:'inspect-resident-roster',revision:2,request:1}));
    await until(()=>a.messages.some(m=>m.type==='resident-roster'&&m.request===1&&m.ok));
    const roster=a.messages.find(m=>m.type==='resident-roster'&&m.request===1&&m.ok).inspection.rows;
    assert.equal(roster.length,1000);assert.ok(roster.every(r=>r[1]&&r[2]));
    const stats=()=>a.messages.find(m=>m.type==='stats'&&m.stats.revision===2)?.stats;
    await until(stats);
    assert.equal(stats().buildings.bedSlots,1801);
    assert.equal(stats().residents.bedPositions,1801);
    assert.equal(stats().buildings.parkingSpaces,150+2*world.definition.streets.buildings.filter(p=>p.recipe==='willow-foods-v1').length+4*4);
    assert.ok((await s.command('verify')).ok);
    a.ws.terminate();b=client(url);await until(()=>b.frames.length>=2);
    assert.equal(b.messages.find(m=>m.type==='world').definition.revision,2);
    assert.equal(b.frames[0].count,1000);
  }finally{a?.ws.terminate();b?.ws.terminate();await s.close();}
});
