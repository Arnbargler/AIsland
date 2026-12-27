import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG,compileBuildings,MEDIUM_HOUSES,transformPoint} from '../src/shared/buildings.js';
import {oriented,overlap,fits,contains} from '../src/shared/planar.js';
import {makeStreetView} from '../src/client/street-view.js';
import {backyardMeshes} from '../src/client/backyard-view.js';

const config={layout:'streets',size:500,seed:42,curvedRoads:true,irregularRoads:true};
function checkYard(b,lot){
  const r=BUILDING_CATALOG[b.recipe],y=b.yard;
  assert.equal(y.width,r.width);
  assert.ok(y.depth>0&&y.depth<=r.depth);
  assert.deepEqual(y.center,transformPoint(b,0,-r.depth-y.depth/2));
  assert.ok(fits(y.bounds,lot.bounds)&&!overlap(y.bounds,b.bounds));
  assert.ok(!overlap(y.bounds,b.parking[0].bounds));
  assert.equal(new Set(y.items.map(p=>p.id)).size,y.items.length);
  for(const p of y.items){
    const w=p.width/2,d=p.depth/2;
    assert.ok(fits(oriented(p,b.right,b.front,{minX:-w,minZ:-d,maxX:w,maxZ:d}),y.bounds),p.id);
  }
  for(const s of y.solids){
    assert.ok(fits(s,y.bounds),s.id);
    assert.ok(!y.solids.some(t=>s!==t&&overlap(s,t)),s.id);
    assert.ok(y.items.some(p=>p.id===s.id));
  }
}

test('only medium homes get gardens, aligned to each rear wall on straight and rotated lots',()=>{
  const w=generateWorld({...config,shops:4,homes:12,mediumHomes:24});
  const g=compileWorld(w).streetGeometry;
  const gardens=g.buildings.filter(b=>b.yard);
  assert.equal(gardens.length,24);
  assert.ok(gardens.some(b=>b.yard.bounds.points));
  for(const b of g.buildings){
    assert.equal(!!b.yard,BUILDING_CATALOG[b.recipe].category==='medium');
    if(!b.yard)continue;
    const lot=g.lots.find(l=>l.id===b.lot);
    checkYard(b,lot);
    assert.ok(Math.abs(b.yard.depth-(b.recipe==='canyon-v1'?4.8:6.2))<1e-6);
    assert.ok(b.yard.items.some(p=>p.kind==='tree'));
    assert.ok(!g.approaches.some(a=>overlap(a,b.yard.bounds)));
    assert.ok(!g.driveways.some(a=>overlap(a.bounds,b.yard.bounds)));
  }
});

function manual(id,available,seed=42){
  const r=BUILDING_CATALOG[id],w=r.fit.width,d=r.depth+r.frontSetback+available;
  const lot={id:'lot',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-w/2,maxX:w/2,minZ:3-d,maxZ:3}};
  const [b]=compileBuildings([{id:'home',lot:lot.id,recipe:id}],[lot],new Set(),seed);
  checkYard(b,lot);
  return b;
}
test('authored lots cap at shell depth, fit old shallow saves and seed plants independently of hardscape',()=>{
  for(const {id} of MEDIUM_HOUSES){
    const a=manual(id,20).yard,other=manual(id,20,13).yard;
    assert.equal(a.depth,BUILDING_CATALOG[id].depth);
    assert.deepEqual(a,manual(id,20).yard);
    assert.notDeepEqual(a.items,other.items);
    const hard=p=>p.variant===undefined;
    assert.deepEqual(a.items.filter(hard),other.items.filter(hard));
    assert.equal(manual(id,.8).yard.items.length,0);
    assert.ok(manual(id,2.4).yard.items.every(p=>['mulch','shrub','flowers'].includes(p.kind)));
    for(const depth of [4.66,5,5.5,6.2])manual(id,depth);
  }
});

test('rendered screens, terraces and all foliage fit even after rotation, with one batch per occupied cell',()=>{
  const w=generateWorld({...config,mediumHomes:12});
  const view=makeStreetView(w,undefined,undefined,{themeManaged:true});
  const meshes=view.group.children.filter(m=>m.material.name==='backyards');
  const debug=view.group.children.filter(m=>['lot-boundary','vacant-footprint'].includes(m.material.name));
  let released=0;
  try{
    assert.ok(meshes.length&&meshes.length<12);
    assert.equal(new Set(meshes.map(m=>m.material)).size,1);
    for(const m of meshes)m.geometry.addEventListener('dispose',()=>released++);
    assert.equal(debug.length,2);
    assert.ok(debug.every(m=>!m.visible));
    view.showLots(true);
    assert.ok(debug.every(m=>m.visible));
    view.realShadows(true);
    assert.ok(meshes.every(m=>m.castShadow&&m.receiveShadow));
    view.realShadows(false);
    assert.ok(meshes.every(m=>!m.castShadow&&!m.receiveShadow));
    for(const b of view.compiled.buildings){
      const [m]=backyardMeshes([b]),g=m.geometry,p=g.attributes.position;
      assert.ok(g.index.count/3<4000,b.recipe);
      for(let i=0;i<p.count;i++)assert.ok(contains(b.yard.bounds,p.getX(i),p.getZ(i),.0001),b.recipe);
      g.dispose();m.material.dispose();
    }
  }finally{view.dispose();}
  assert.equal(released,meshes.length);
});
