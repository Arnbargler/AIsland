import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {encodeSnapshot,decodeSnapshot,readPose,readVehiclePose} from '../src/shared/protocol.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {roomAt} from '../src/shared/lighting.js';
import {hitsRect} from '../src/shared/world.js';
import {WALK_RADIUS,walkPoint} from '../src/shared/mobility.js';
import {transformPoint} from '../src/shared/buildings.js';
import {createWalkSpace} from '../src/client/walk-camera.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:500,count:1,mediumHomes:4,homes:0,shops:0,cars:0,buses:0};
const expected={'juniper-v1':5,'canyon-v1':5,'driftwood-v1':6,'tern-v1':4};
test('every medium bedroom has a reachable, independently claimable place for each sleeper',()=>{
  const k=new Kernel({...config,count:20,residents:true,life:true});
  assert.equal(k.residents.stats().bedPositions,20);
  for(const b of k.world.streetGeometry.buildings){
    const slots=k.life.homes.get(b.id);
    const beds=slots.filter(s=>s.role==='sleep');
    assert.equal(beds.length,expected[b.recipe]);
    const occupancy=new Map();
    for(const bed of beds){
      assert.ok(!beds.some(other=>bed.conflicts.includes(other.id)));
      assert.equal(bed.level??0,b.storeys-1);
      const x=bed.position.x-b.origin.x,z=bed.position.z-b.origin.z;
      const room=roomAt(b,x*b.right.x+z*b.right.z,x*b.front.x+z*b.front.z,bed.level);
      assert.equal(room.use,'bedroom');
      occupancy.set(room.id,(occupancy.get(room.id)??0)+1);
    }
    if(b.recipe==='tern-v1'){
      assert.deepEqual([...occupancy.values()].sort(),[1,1,2]);
      for(const id of occupancy.keys()){
        assert.ok(b.lighting.windows.some(w=>w.room===id));
        assert.equal(b.lighting.circuits.filter(c=>c.room===id&&c.kind==='ceiling').length,1);
      }
    }
    for(const s of slots){
      assert.equal(k.street.net.links[s.link].level,s.level,s.id);
      for(const id of s.conflicts)assert.equal(slots.find(t=>t.id===id).level,s.level);
    }
  }
});
for(const irregularRoads of [false,true])test('walk both ways to every medium home slot and switch, irregular='+irregularRoads,()=>{
  const k=new Kernel({...config,irregularRoads,curvedRoads:irregularRoads});
  const g=k.world.streetGeometry;
  assert.equal(new Set(g.buildings.map(b=>b.recipe)).size,4);
  let visits=0;
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
    k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;
    const start=k.street.net.links.findIndex(l=>l.id===lot.id+':approach');
    k.walkLink[0]=start;k.grid.move(0,p.x,p.z);
    const controls=k.lighting.slots.get(b.id).filter(s=>s.device==='switch');
    assert.equal(controls.length,b.lighting.switches.length);
    for(const target of [...b.slots,...controls]){
      const key=b.recipe+' '+target.id;
      for(const out of [false,true]){
        const q=out?p:target.position,before=k.arrivals;
        assert.ok(k.street.plan(0,q.x,q.z,out?start:target.link),key);
        let height=k.grid.elevation(0);
        for(let n=0;n<2500&&k.arrivals===before;n++){
          k.step();
          const link=k.street.net.links[k.walkLink[0]],next=k.grid.elevation(0);
          assert.ok(Math.abs(next-height)<.06,key+' height jump');
          height=next;
          assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8,key);
          if(n%50===0)assert.ok(k.verify(),key);
          assert.ok(!b.walls.some(w=>w.level===link.level&&hitsRect(k.prevX[0],k.prevZ[0],k.x[0],k.z[0],w,WALK_RADIUS)),key);
        }
        assert.equal(k.arrivals,before+1,key);
        assert.equal(height,!out&&target.level?STOREY_HEIGHT:0,key);
        if(!out&&target.device==='switch')assert.ok(k.lighting.setBySim(0,target.id,true),key);
      }
      visits++;
    }
  }
  assert.equal(k.street.homeEntries,visits);assert.equal(k.street.homeExits,visits);assert.ok(k.verify());
});
test('first person ascends, crosses the half landing and returns without walking through the guard',()=>{
  const k=new Kernel({...config,irregularRoads:true,curvedRoads:true});
  for(const b of k.world.streetGeometry.buildings.filter(b=>b.stairs)){
    const space=createWalkSpace(k.world.bounds,b.walls,undefined,null,[b]);
    const point=(x,z)=>transformPoint(b,b.stairs.minX+x,b.stairs.minZ+z);
    const a=point(.61,4.14),last=point(1.75,4.14);
    let p=space.drop(a.x,a.z);
    function walk(q){
      const dx=(q.x-p.x)/60,dz=(q.z-p.z)/60;
      for(let j=0;j<60;j++){
        const y=space.elevation;
        p=space.step(p.x,p.z,dx,dz);
        assert.ok(Math.abs(y-space.elevation)<.05);
      }
      assert.ok(Math.hypot(p.x-q.x,p.z-q.z)<.0001,b.id);
    }
    const lower=point(.61,.66),upper=point(1.75,.66);
    walk(lower);assert.equal(space.elevation,STOREY_HEIGHT/2);
    walk(upper);walk(last);assert.equal(space.elevation,STOREY_HEIGHT);
    assert.equal(space.clear(a.x,a.z,lower.x,lower.z),false);
    walk(upper);walk(lower);walk(a);assert.equal(space.elevation,0);
    assert.equal(space.clear(last.x,last.z,upper.x,upper.z),false);
  }
});
test('multilevel snapshot and collision keep stacked Sims separate and vehicle offsets stable',()=>{
  const k=new Kernel({...config,count:2,cars:2});
  const net=k.street.net,b=k.world.streetGeometry.buildings.find(b=>b.stairs);
  for(let i=0;i<2;i++){
    k.walkLink[i]=net.links.findIndex(l=>l.building===b.id&&l.kind==='interior'&&!l.flight&&(l.level??0)===i);
    k.x[i]=b.origin.x;k.z[i]=b.origin.z;k.grid.move(i,k.x[i],k.z[i]);
  }
  const frame=decodeSnapshot(encodeSnapshot(k,1));
  assert.equal(readPose(frame,0).elevation,0);
  assert.ok(Math.abs(readPose(frame,1).elevation-STOREY_HEIGHT)<.011);
  assert.equal(readVehiclePose(frame,0).id,k.traffic.vehicles[0].id);
  const clear=()=>k.grid.clear(0,k.x[0],k.z[0],k.x[0],k.z[0],k.x,k.z,2*WALK_RADIUS);
  assert.ok(clear());k.walkLink[1]=k.walkLink[0];assert.equal(clear(),false);
});
function place(k,i,{x,z},link){
  k.x[i]=k.prevX[i]=x;k.z[i]=k.prevZ[i]=z;k.walkLink[i]=link;
  k.street.assign(i,[{x,z,link}]);
  k.active[i]=0;k.grid.move(i,x,z);k.free?.refresh(i);
}
test('one sleeping partner leaves a walkable path to the other side of every double',()=>{
  const k=new Kernel({...config,count:2,pedestrianRecovery:true});
  const g=k.world.streetGeometry;
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),port=lot.sidewalkPort;
    const approach=k.street.net.links.findIndex(l=>l.id===lot.id+':approach');
    for(const f of b.furniture.filter(f=>f.model==='double-bed-v2')){
      const seats=f.slots.map(s=>({...s,link:s.link??k.street.net.links.findIndex(l=>
        l.building===b.id&&l.kind==='interior'&&walkPoint(l,s.position.x,s.position.z))}));
      for(const [i,bed] of seats.entries()){
        const other=seats[1-i];
        place(k,1,other.position,other.link);
        place(k,0,port,approach);
        for(const target of [bed,{position:port,link:approach}]){
          const p=target.position,before=k.arrivals;
          assert.ok(k.street.plan(0,p.x,p.z,target.link));
          for(let n=0;n<2400&&k.arrivals===before;n++)k.step();
          assert.equal(k.arrivals,before+1,b.recipe+' '+bed.id+' to '+(target.id??'street'));
        }
      }
    }
  }
});

test('Tern kitchen stays accessible with both sofa places occupied',()=>{
  const k=new Kernel({...config,count:3,pedestrianRecovery:true});
  const g=k.world.streetGeometry,b=g.buildings.find(b=>b.recipe==='tern-v1');
  const lot=g.lots.find(l=>l.id===b.lot),port=lot.sidewalkPort;
  const approach=k.street.net.links.findIndex(l=>l.id===lot.id+':approach');
  const seats=b.slots.filter(s=>s.role==='sit');
  assert.equal(seats.length,2);
  for(const [i,{position:p,link}] of [{position:port,link:approach},...seats].entries()){
    place(k,i,p,link);
  }
  const street={position:port,link:approach};
  for(const role of ['fridge','cook']){
    for(const {position:p,link} of [b.slots.find(s=>s.role===role),street]){
      const before=k.arrivals;
      assert.ok(k.street.plan(0,p.x,p.z,link));
      for(let n=0;n<2000&&k.arrivals===before;n++)k.step();
      assert.equal(k.arrivals,before+1,role+' via '+k.street.net.links[k.walkLink[0]].id);
      assert.ok(k.verify());
    }
  }
});

test('backyard access stays open while the kitchen and adjacent seating are in use',()=>{
  const k=new Kernel({...config,count:4,pedestrianRecovery:true,freeWalking:true,irregularRoads:true,curvedRoads:true});
  const {buildings,lots}=k.world.streetGeometry,net=k.street.net;
  for(const b of buildings){
    // Occupy the fridge and both positions next to the main aisle. Tern
    // passes the sofa on the way in, the other plans pass the dining area.
    const roles=['fridge',b.style==='tern'?'sit':'eat'];
    const occupied=b.slots.filter(s=>roles.includes(s.role));
    assert.equal(occupied.length,3);
    for(const [j,{position:p,link}] of occupied.entries()){
      const aisle=link??net.links.findIndex(l=>l.building===b.id&&l.kind==='interior'&&walkPoint(l,p.x,p.z));
      place(k,j+1,p,aisle);
    }
    const street={position:lots.find(l=>l.id===b.lot).sidewalkPort,link:net.links.findIndex(l=>l.id===b.lot+':approach')};
    place(k,0,street.position,street.link);
    for(const {position:p,link} of [b.yard.slots.find(s=>s.role==='explore'),street]){
      const before=k.arrivals;
      assert.ok(k.street.plan(0,p.x,p.z,link));
      for(let n=0;n<2600&&before===k.arrivals;n++)k.step();
      assert.equal(k.arrivals,before+1,b.recipe);
      assert.ok(k.verify());
    }
  }
});
