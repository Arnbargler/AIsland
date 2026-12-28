import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {generateWorld,compileWorld,hitsRect} from '../src/shared/world.js';
import {roomAt} from '../src/shared/lighting.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {SMALL_HOUSES,BUILDING_CATALOG} from '../src/shared/buildings.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:500,count:1,homes:4,shops:0,cars:0,buses:0};
test('seeded small house mix is balanced for short trials, independent of roads and shop placements',()=>{
  const definition=seed=>generateWorld({...config,homes:17,shops:5,seed});
  const a=definition(42),b=definition(99),shops=generateWorld({...config,homes:0,shops:5});
  assert.deepEqual(a,definition(42));
  assert.deepEqual(a.streets.nodes,shops.streets.nodes);
  assert.deepEqual(a.streets.edges,shops.streets.edges);
  assert.deepEqual(a.streets.buildings.slice(0,5),shops.streets.buildings);
  const ids=w=>w.streets.buildings.slice(5).map(b=>b.recipe);
  assert.notDeepEqual(ids(a),ids(b));
  for(let i=0;i<16;i+=4)assert.deepEqual(new Set(ids(a).slice(i,i+4)),new Set(SMALL_HOUSES.map(s=>s.id)));
  const c=compileWorld(JSON.parse(JSON.stringify(a))).streetGeometry;
  const bays=c.buildings.filter(b=>b.recipe==='willow-foods-v1').length*2;
  assert.equal(c.parking.length,bays);assert.equal(c.driveways.length,bays);
  assert.equal(new Set(c.buildings.map(b=>b.lot)).size,22);
  for(const home of c.buildings.filter(b=>b.kind==='home')){
    assert.equal(home.parking.length,0);
    assert.equal(home.slots.filter(s=>s.role==='sleep').length,3);
    assert.equal(home.furniture.filter(f=>f.model==='dining-chair-v1').length,4);
    assert.equal(home.furniture.filter(f=>f.model==='double-bed-v2').length,1);
    assert.ok(home.furniture.some(f=>f.model==='single-left-v1'||f.model==='single-right-v1'));
    assert.ok(home.furniture.some(f=>f.model==='tv-console-v1'));
    assert.equal(home.rooms.filter(r=>r.use==='bedroom').length,2);
    const recipe=BUILDING_CATALOG[home.recipe],d=recipe.door;
    assert.equal(home.navigation.threshold.x,home.origin.x+d.x*home.right.x+d.z*home.front.x);
    assert.equal(home.navigation.threshold.z,home.origin.z+d.x*home.right.z+d.z*home.front.z);
  }
});
test('activity approaches select the right light even at room boundaries',()=>{
  const rooms={eat:'kitchen',fridge:'kitchen',cook:'kitchen',sleep:'bedroom',wash:'bath',bathe:'bath',toilet:'bath',sit:'living'};
  for(const b of compileWorld(generateWorld(config)).streetGeometry.buildings){
    for(const s of b.slots){
      const dx=s.position.x-b.origin.x,dz=s.position.z-b.origin.z;
      const zone=roomAt(b,dx*b.right.x+dz*b.right.z,dx*b.front.x+dz*b.front.z);
      assert.equal(zone?.use,rooms[s.role],b.recipe+' '+s.id);
    }
    for(const f of b.lighting.fixtures.filter(f=>f.model==='floor')){
      assert.equal(roomAt(b,f.local.x,f.local.z)?.use,'living',b.recipe);
    }
  }
});
test('three real sleep assignments per full home, including two compatible simultaneous claims on each double',()=>{
  const k=new Kernel({...config,count:20,residents:true,life:true});
  assert.equal(k.residents.stats().housed,12);
  assert.equal(k.residents.stats().unassignedHome,8);
  for(const b of k.world.streetGeometry.buildings){
    const members=k.residents.members.get(b.lighting.unit);
    assert.equal(members.size,3);
    const beds=k.life.homes.get(b.id).filter(s=>s.role==='sleep');
    assert.equal(beds.length,3);
    for(const s of beds){
      assert.ok(members.has(k.residents.bedOwners.get(s.id)));
      assert.ok(!beds.some(t=>s.conflicts.includes(t.id)));
    }
  }
  assert.ok(k.verify());
});
for(const irregularRoads of [false,true])test('physically walk to each new home interaction and back via its real threshold, irregular='+irregularRoads,()=>{
  const k=new Kernel({...config,irregularRoads,curvedRoads:irregularRoads});
  const g=k.world.streetGeometry;
  assert.equal(new Set(g.buildings.map(b=>b.recipe)).size,4);
  let visits=0;
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
    k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;
    k.walkLink[0]=k.street.net.links.findIndex(l=>l.id===lot.id+':approach');k.grid.move(0,p.x,p.z);
    const controls=k.lighting.slots.get(b.id).filter(s=>s.device==='switch');
    assert.equal(controls.length,b.lighting.switches.length);
    for(const target of [...b.slots,...controls]){
      const key=b.recipe+' '+target.id;
      for(const q of [target.position,p]){
        const before=k.arrivals;
        assert.ok(k.setTarget(1,q.x,q.z),key);
        for(let n=0;n<2500&&k.arrivals===before;n++){
          k.step();
          assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8,key);
          if(n%20===0)assert.ok(k.verify(),key);
          assert.ok(!b.walls.some(w=>hitsRect(k.prevX[0],k.prevZ[0],k.x[0],k.z[0],w,WALK_RADIUS)),key);
        }
        assert.equal(k.arrivals,before+1,key);
        if(q!==p&&target.device==='switch')assert.ok(k.lighting.setBySim(0,target.id,true),key);
      }
      visits++;
    }
  }
  assert.equal(k.street.homeEntries,visits);assert.equal(k.street.homeExits,visits);assert.ok(k.verify());
});
