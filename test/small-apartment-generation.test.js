import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseOptions,createService} from '../src/server/index.js';
import {DEFAULT_CONFIG,Kernel,validateConfig} from '../src/server/kernel.js';
import {MAX_TEST_SMALL_APARTMENTS,SMALL_APARTMENTS} from '../src/shared/buildings.js';
import {generateWorld} from '../src/shared/world.js';

const cfg={...DEFAULT_CONFIG,layout:'streets',size:500,cars:0,buses:0,count:6};

test('Small apartments is a separate building count with opt-in city, CLI, environment and reset inputs',()=>{
  const initial=parseOptions([],{}).config;
  assert.equal(initial.smallApartments,undefined);
  assert.deepEqual(parseOptions(['--small-apartments=0'],{}).config,initial);
  assert.deepEqual(parseOptions(['--small-apartments=2'],{SMALL_APARTMENTS:'8'}).config,{...initial,smallApartments:2});
  const only=parseOptions(['--layout=streets'],{SMALL_APARTMENTS:'1'}).config;
  assert.equal(only.homes,undefined);assert.equal(only.mediumHomes,undefined);assert.equal(only.smallApartments,1);
  assert.equal(validateConfig({...cfg,homes:500,smallApartments:MAX_TEST_SMALL_APARTMENTS}).smallApartments,MAX_TEST_SMALL_APARTMENTS);
  for(const n of [-1,.5,MAX_TEST_SMALL_APARTMENTS+1,'invalid'])
    assert.throws(()=>parseOptions(['--small-apartments='+n],{}),/small apartment count/);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,smallApartments:1}),/streets only/);
  const html=readFileSync(new URL('../src/client/index.html',import.meta.url),'utf8');
  assert.match(html,new RegExp('id="smallApartments"[^>]*max="'+MAX_TEST_SMALL_APARTMENTS+'"'));
  assert.match(html,/id="smallApartmentsValue"/);
});

test('separate apartment draws preserve the seeded road network, shops and house design sequence',()=>{
  const town={...cfg,irregularRoads:true,curvedRoads:true,homes:7,mediumHomes:9,shops:4,mediumShops:3};
  const baseline=generateWorld(town).streets;
  const mixed={...town,smallApartments:5},s=generateWorld(mixed).streets;
  assert.deepEqual(generateWorld(mixed).streets,s);
  assert.deepEqual(s.nodes,baseline.nodes);assert.deepEqual(s.edges,baseline.edges);
  assert.deepEqual(s.buildings.slice(0,7),baseline.buildings.slice(0,7));
  const ids=new Set(SMALL_APARTMENTS.map(d=>d.id));
  assert.deepEqual(s.buildings.filter(p=>!ids.has(p.recipe)).map(p=>p.recipe),baseline.buildings.map(p=>p.recipe));
  assert.equal(new Set(s.buildings.map(p=>p.lot)).size,28);
  assert.equal(s.buildings.filter(p=>ids.has(p.recipe)).length,5);
  assert.throws(()=>generateWorld({...cfg,size:120,smallApartments:100}),/not enough compatible lots/);
});

test('one Kiln without other buildings offers six visitor targets and separate count stats',()=>{
  const k=new Kernel({...cfg,smallApartments:1});
  const [b]=k.world.streetGeometry.buildings;
  assert.equal(b.recipe,'kiln-v1');assert.equal(b.category,'small-apartment');
  assert.equal(b.units.length,6);assert.equal(b.parking.length,0);
  const stats=k.stats().buildings;
  assert.equal(stats.homes,1);assert.equal(stats.shops,0);
  assert.equal(stats.smallApartments,1);assert.equal(stats.apartmentUnits,6);
  assert.equal(stats.initialHomeVisits,6);assert.equal(stats.bedSlots,6);
  assert.ok(k.verify());
});

test('worker can add apartments, reject invalid counts and remove apartments on the next reset',async()=>{
  const s=await createService({config:cfg,port:0,mode:'worker',log:()=>{}});
  try{
    const base='http://127.0.0.1:'+s.address.port;
    const health=()=>fetch(base+'/health').then(r=>r.json());
    for(const file of ['small-apartments.js','cove.js','cove-shell.js'])
      assert.equal((await fetch(base+'/shared/'+file)).status,200);
    const add=await s.command('reset',{config:{...cfg,residents:true,smallApartments:2}});
    assert.ok(add.ok,add.error);
    const withApartments=await health();
    assert.equal(withApartments.config.smallApartments,2);
    const {revision,streets:{buildings}}=withApartments.world;
    assert.deepEqual(buildings.map(b=>b.recipe).sort(),['cove-v1','kiln-v1']);
    for(const b of buildings){
      const number=b.recipe==='cove-v1'?401:302;
      const doorId=b.id+':unit:'+number+':door';
      assert.ok((await s.command('set-door',{revision,doorId,held:true})).ok);
      assert.ok((await health()).doors.open.includes(doorId));
    }
    assert.equal((await s.command('reset',{config:{...cfg,smallApartments:-1}})).ok,false);
    assert.equal((await health()).world.revision,withApartments.world.revision);
    assert.ok((await s.command('reset',{config:cfg})).ok);
    const cleared=await health();
    assert.equal(cleared.config.smallApartments,undefined);
    assert.equal(cleared.doors,undefined);
    assert.ok((await s.command('verify')).ok);
  }finally{await s.close();}
});
