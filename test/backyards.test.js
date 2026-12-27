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
test('authored lots cap at shell depth, fit old shallow saves and retain designed terraces, paths and beds',()=>{
  for(const {id} of MEDIUM_HOUSES){
    const a=manual(id,20).yard,other=manual(id,20,13).yard;
    assert.equal(a.depth,BUILDING_CATALOG[id].depth);
    assert.deepEqual(a,manual(id,20).yard);
    const plant=p=>p.variant!==undefined;
    assert.notDeepEqual(a.items.filter(plant),other.items.filter(plant));
    const hard=p=>['pavers','deck','step','trough','mulch'].includes(p.kind);
    assert.deepEqual(a.items.filter(hard),other.items.filter(hard));
    assert.equal(manual(id,.8).yard.items.length,0);
    assert.ok(manual(id,2.4).yard.items.every(p=>['mulch','shrub','flowers'].includes(p.kind)));
    for(const depth of [4.66,5,5.5,6.2])manual(id,depth);
  }
});

test('seeded fence runs share one style and finish, with no phantom obstacles in open gardens',()=>{
  const styles=new Set(),finishes=new Set();
  for(let seed=0;seed<40;seed++){
    const {yard}=manual('canyon-v1',4.8,seed);
    const runs=yard.items.filter(p=>p.kind==='screen');
    const solids=yard.solids.filter(s=>s.id.includes(':screen-')||s.id.includes(':side-'));
    assert.equal(solids.length,runs.length);
    if(!runs.length){styles.add('open');continue;}
    assert.equal(runs.length,4);
    assert.ok(runs.every(p=>p.style===runs[0].style&&p.finish===runs[0].finish));
    styles.add(runs[0].style);finishes.add(runs[0].finish);
  }
  assert.deepEqual(styles,new Set(['open','slats','rails','crossbuck']));
  assert.equal(finishes.size,5);
});

test('garden seating provides separate clear use positions on the lawn side of each physical seat',()=>{
  const counts=new Set();
  for(const {id} of MEDIUM_HOUSES)for(const depth of [4.7,5.4,6.2])for(let seed=0;seed<8;seed++){
    const {yard,front}=manual(id,depth,seed);
    const furniture=yard.items.find(p=>p.kind==='chair'||p.kind==='bench');
    const solid=yard.solids.find(s=>s.id===furniture?.id);
    assert.equal(yard.seats.length,furniture?(furniture.kind==='chair'?1:2):0);
    counts.add(yard.seats.length);
    for(const {id,position:p,target:t} of yard.seats){
      assert.ok(contains(solid,t.x,t.z),id);
      assert.ok(contains(yard.bounds,p.x,p.z,-.35),id);
      assert.ok(!yard.solids.some(s=>contains(s,p.x,p.z,.35)),id);
      assert.ok((t.x-p.x)*front.x+(t.z-p.z)*front.z>.7,id);
    }
    if(yard.seats.length===2){
      const [a,b]=yard.seats;
      assert.notEqual(a.id,b.id);
      assert.ok(Math.hypot(a.position.x-b.position.x,a.position.z-b.position.z)>.88);
    }
  }
  assert.deepEqual(counts,new Set([0,1,2]));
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
