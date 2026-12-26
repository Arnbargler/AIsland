import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,compileWorld,validateWorld} from '../src/shared/world.js';
import {compileStreets,STREET_PROFILE} from '../src/shared/streets.js';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {createService,parseOptions} from '../src/server/index.js';

const overlap=(a,b)=>a.minX<b.maxX-1e-7&&a.maxX>b.minX+1e-7&&a.minZ<b.maxZ-1e-7&&a.maxZ>b.minZ+1e-7;
const contains=(r,p)=>p.x>=r.minX-1e-7&&p.x<=r.maxX+1e-7&&p.z>=r.minZ-1e-7&&p.z<=r.maxZ+1e-7;
const world=()=>generateWorld({layout:'streets',seed:42});
test('street seed, schema, canonical shared compilation, road/lot envelopes and immutable result',()=>{
  const w=world(),copy=JSON.parse(JSON.stringify(w)),c=compileWorld(w);
  assert.deepEqual(world(),w);assert.notDeepEqual(generateWorld({layout:'streets',seed:43}),w);
  assert.deepEqual(c.streetGeometry,compileWorld(copy).streetGeometry);
  assert.deepEqual(c.streetGeometry,compileStreets(w.streets,w.bounds));
  assert.ok(Object.isFrozen(c.definition.streets.lots[0])&&Object.isFrozen(c.streetGeometry.lots[0].footprint));
  const {envelopes,lots,lamps,walks,crossings,lanes,surfaces}=c.streetGeometry;
  assert.equal(lanes.length,2*w.streets.edges.length);
  const degree=new Map(w.streets.nodes.map(n=>[n.id,0]));
  for(const {a,b} of w.streets.edges){degree.set(a,degree.get(a)+1);degree.set(b,degree.get(b)+1);}
  assert.equal(crossings.length,[...degree.values()].filter(d=>d>=3).reduce((a,b)=>a+b,0));
  assert.ok(lots.length>500&&lamps.length>500);
  for(let i=0;i<envelopes.length;i++)for(let j=0;j<i;j++)assert.ok(!overlap(envelopes[i],envelopes[j]));
  for(let i=0;i<lots.length;i++){
    const l=lots[i];assert.ok(envelopes.every(r=>!overlap(r,l.bounds)));
    for(let j=0;j<i;j++)assert.ok(!overlap(l.bounds,lots[j].bounds));
    assert.ok(contains(l.footprint,l.entrance));assert.ok(walks.some(r=>r.road===l.road&&contains(r,l.sidewalkPort)));
  }
  for(const l of lamps){assert.ok(!walks.some(r=>contains(r,l)));assert.ok(!crossings.some(r=>contains(r,l)));assert.ok(surfaces.some(r=>r.material==='sidewalk-brick'&&contains(r,l)));}
  for(const x of crossings){assert.ok(surfaces.some(r=>r.material==='asphalt'&&contains(r,{x:x.minX,z:x.minZ})&&contains(r,{x:x.maxX,z:x.maxZ})));}
  for(const l of lanes){assert.equal(l.width,STREET_PROFILE.lane);assert.ok(surfaces.some(r=>r.material==='asphalt'&&contains(r,l.from)&&contains(r,l.to)));}
});
test('manual orthogonal T and corner network uses same compiler; invalid edits rejected',()=>{
  const w={schemaVersion:2,id:'manual',revision:1,seed:0,bounds:{minX:-100,maxX:100,minZ:-100,maxZ:100},terrain:{type:'flat',y:0},obstacles:[],
    streets:{profile:'main-street-v2',nodes:[{id:'a',x:-40,z:-40},{id:'b',x:0,z:-40},{id:'c',x:40,z:-40},{id:'d',x:-40,z:40},{id:'e',x:0,z:40},{id:'f',x:40,z:40}],
      edges:[['a','b'],['b','c'],['c','f'],['f','e'],['e','d'],['d','a'],['b','e']].map(([a,b],i)=>({id:'edge-'+i,a,b})),
      lots:[{id:'plot',road:'edge-0',side:-1,start:10,width:15,depth:10}]}};
  const c=compileWorld(w).streetGeometry;assert.equal(c.crossings.length,6);assert.equal(c.lots.length,1);
  const reverse=structuredClone(w);reverse.streets.nodes.reverse();reverse.streets.edges.reverse();assert.deepEqual(compileWorld(reverse).streetGeometry,c);
  const change=fn=>{const x=structuredClone(w);fn(x.streets);return x;};
  assert.throws(()=>validateWorld(change(s=>s.edges[0].b='missing')),/references/);
  assert.throws(()=>validateWorld(change(s=>s.nodes[1].z+=2)),/orthogonal/);
  assert.throws(()=>validateWorld(change(s=>s.edges.push({...s.edges[0],id:'parallel'}))),/duplicate direction/);
  assert.throws(()=>validateWorld(change(s=>s.edges.push({id:'skip-node',a:'a',b:'c'}))),/overlapping|duplicate direction/);
  assert.throws(()=>validateWorld(change(s=>s.lots.push({...s.lots[0],id:'overlap'}))),/lot overlap/);
  assert.throws(()=>validateWorld(change(s=>s.lots[0].start=1)),/junction clearance/);
  assert.throws(()=>validateWorld(change(s=>s.lots[0].depth=60)),/bounds/);
});
test('street generation covers permitted map sizes, preserves the Phase 1 configuration and kernel validity',()=>{
  for(const size of [120,200,500,1000,2000])for(const seed of [0,42,99])assert.doesNotThrow(()=>compileWorld(generateWorld({size,seed,layout:'streets'})));
  assert.deepEqual(validateConfig({...DEFAULT_CONFIG,layout:'primitive'}),DEFAULT_CONFIG);
  assert.equal(generateWorld(DEFAULT_CONFIG).schemaVersion,1);
  assert.throws(()=>parseOptions(['--layout=streets','--size=100'],{}),/configuration/);
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets'});for(let i=0;i<180;i++)k.step();assert.ok(k.verify());assert.equal(k.world.definition.schemaVersion,2);
});
test('worker serves the street atlas and revision reset retains layout; primitive remains available',async()=>{
  const s=await createService({config:{...DEFAULT_CONFIG,count:30,layout:'streets'},port:0,token:'test-token',log:()=>{}});
  try{
    const url='http://127.0.0.1:'+s.address.port;
    const health=async()=>await (await fetch(url+'/health')).json();
    assert.equal((await health()).world.schemaVersion,2);
    for(const [file,type] of [['/street/manifest.json','application/json'],['/street/street-atlas.png','image/png'],['/shared/streets.js','text/javascript'],['/shared/mobility.js','text/javascript'],['/render-loop.js','text/javascript'],['/vehicle-view.js','text/javascript'],['/shared/protocol.js','text/javascript'],['/street-view.js','text/javascript']]){
      const r=await fetch(url+file);assert.ok(r.ok);assert.ok(r.headers.get('content-type').startsWith(type));assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    assert.equal((await s.command('reset',{config:{...DEFAULT_CONFIG,count:40,layout:'streets',seed:43}})).ok,true);
    assert.equal((await health()).config.layout,'streets');assert.equal((await health()).world.revision,2);
    assert.equal((await s.command('reset',{config:{...DEFAULT_CONFIG,count:40}})).ok,true);
    assert.equal((await health()).world.schemaVersion,1);assert.equal((await s.command('verify')).ok,true);
  }finally{await s.close();}
});
