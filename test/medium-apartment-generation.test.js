import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseOptions,createService} from '../src/server/index.js';
import {DEFAULT_CONFIG,Kernel,validateConfig} from '../src/server/kernel.js';
import {MAX_TEST_MEDIUM_APARTMENTS,MEDIUM_APARTMENTS} from '../src/shared/buildings.js';
import {encodeSnapshot,decodeSnapshot,readPose,TALL_VERSION} from '../src/shared/protocol.js';
import {generateWorld} from '../src/shared/world.js';

const cfg={...DEFAULT_CONFIG,layout:'streets',size:500,cars:0,buses:0,count:6};

test('medium apartments are independently opt-in via CLI, environment and reset controls',()=>{
  const initial=parseOptions([],{}).config;
  assert.equal(initial.mediumApartments,undefined);
  assert.deepEqual(parseOptions(['--medium-apartments=0'],{}).config,initial);
  assert.deepEqual(parseOptions(['--medium-apartments=2'],{MEDIUM_APARTMENTS:'8'}).config,{...initial,mediumApartments:2});
  assert.equal(parseOptions([],{MEDIUM_APARTMENTS:'1'}).config.mediumApartments,1);
  const full=validateConfig({...cfg,homes:500,smallApartments:100,mediumApartments:MAX_TEST_MEDIUM_APARTMENTS});
  assert.equal(full.mediumApartments,MAX_TEST_MEDIUM_APARTMENTS);
  for(const n of [-1,.5,MAX_TEST_MEDIUM_APARTMENTS+1,'invalid'])
    assert.throws(()=>parseOptions(['--medium-apartments='+n],{}),/medium apartment count/);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,mediumApartments:1}),/streets only/);
  const html=readFileSync(new URL('../src/client/index.html',import.meta.url),'utf8');
  assert.match(html,new RegExp('id="mediumApartments"[^>]*max="'+MAX_TEST_MEDIUM_APARTMENTS+'"'));
  assert.match(html,/id="mediumApartmentsValue"/);
  assert.match(html,/id="homeFloor"/);
});

test('towers have dedicated fitted sites without moving roads, shops or changing home design draws',()=>{
  const town={...cfg,irregularRoads:true,curvedRoads:true,homes:7,mediumHomes:9,shops:4,mediumShops:3,smallApartments:5};
  const baseline=generateWorld(town).streets;
  const mixed={...town,mediumApartments:4},s=generateWorld(mixed).streets;
  assert.deepEqual(generateWorld(mixed).streets,s);
  assert.deepEqual(s.nodes,baseline.nodes);assert.deepEqual(s.edges,baseline.edges);
  assert.deepEqual(s.buildings.slice(0,7),baseline.buildings.slice(0,7));
  const recipes=new Map(MEDIUM_APARTMENTS.map(d=>[d.id,d]));
  assert.deepEqual(s.buildings.filter(p=>!recipes.has(p.recipe)).map(p=>p.recipe),baseline.buildings.map(p=>p.recipe));
  assert.equal(new Set(s.buildings.map(p=>p.lot)).size,32);
  const towers=s.buildings.filter(p=>recipes.has(p.recipe));
  assert.deepEqual(towers.map(p=>p.recipe).sort(),['beacon-v1','beacon-v1','solana-v1','solana-v1']);
  for(const b of towers){
    const lot=s.lots.find(l=>l.id===b.lot),fit=recipes.get(b.recipe).fit;
    assert.equal(lot.width,fit.width);assert.equal(lot.depth,fit.depth);
  }
  assert.throws(()=>generateWorld({...cfg,size:120,mediumApartments:2}),/not enough compatible lots/);
});

test('stats, painted bays, snapshot protocol and navigation agree for one of each tower',()=>{
  const k=new Kernel({...cfg,mediumApartments:2,count:8});
  const g=k.world.streetGeometry,stats=k.stats().buildings;
  assert.equal(stats.homes,2);assert.equal(stats.shops,0);
  assert.equal(stats.mediumApartments,2);assert.equal(stats.apartmentUnits,22);
  assert.equal(stats.bedSlots,30);assert.equal(stats.parkingSpaces,10);
  assert.equal(stats.balconySeats,38);
  assert.equal(g.markings.filter(m=>m.kind==='parking').length,30);
  for(const b of g.buildings)assert.equal(b.parking.length,5);
  assert.equal(k.maxStoreys,8);
  assert.ok(k.verify());
  // Stream a walker on a real bed link from each of The Beacon's floors.
  const b=g.buildings.find(b=>b.recipe==='beacon-v1');
  const floors=[0,2.85,5.7,8.55,11.4,14.25,17.1,19.95];
  for(let i=0;i<k.count;i++){
    const bed=b.slots.find(s=>s.role==='sleep'&&(s.level??0)===i);
    k.walkLink[i]=bed.link;k.x[i]=bed.position.x;k.z[i]=bed.position.z;
  }
  const frame=decodeSnapshot(encodeSnapshot(k,1));
  assert.equal(frame.view.getUint16(4,true),TALL_VERSION);
  assert.deepEqual(floors.map((_,i)=>readPose(frame,i).elevation),floors);
});

test('worker resets can add and remove medium apartments and reject invalid counts atomically',async()=>{
  const s=await createService({config:cfg,port:0,mode:'worker',log:()=>{}});
  try{
    const base='http://127.0.0.1:'+s.address.port;
    const health=()=>fetch(base+'/health').then(r=>r.json());
    for(const file of ['medium-apartments.js','medium-apartments-shell.js'])
      assert.equal((await fetch(base+'/shared/'+file)).status,200);
    const add=await s.command('reset',{config:{...cfg,residents:true,mediumApartments:2}});
    assert.ok(add.ok,add.error);
    const after=await health();
    assert.equal(after.config.mediumApartments,2);
    assert.deepEqual(after.world.streets.buildings.map(b=>b.recipe).sort(),['beacon-v1','solana-v1']);
    assert.equal((await s.command('reset',{config:{...cfg,mediumApartments:-1}})).ok,false);
    assert.equal((await health()).world.revision,after.world.revision);
    assert.ok((await s.command('reset',{config:cfg})).ok);
    assert.equal((await health()).config.mediumApartments,undefined);
    assert.ok((await s.command('verify')).ok);
  }finally{await s.close();}
});
