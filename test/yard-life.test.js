import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {hitsRect} from '../src/shared/world.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {activityText} from '../src/client/all-sims.js';

const town={...DEFAULT_CONFIG,layout:'streets',seed:42,size:500,count:1,homes:0,mediumHomes:4,shops:0,cars:0,buses:0};
function startInside(k,b){
  const p=b.navigation.nodes.find(p=>p.id==='rear-inside'),net=k.street.net;
  const node=net.links[k.doors.doors.get(b.rearDoor.id).portal].b;
  k.walkLink[0]=net.adj[node].find(i=>net.links[i].kind==='interior');
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.grid.move(0,p.x,p.z);
  k.free?.refresh(0);
  return {position:p,link:k.walkLink[0]};
}

for(const freeWalking of [false,true])test('round trips through the rear door to all garden targets, free walking '+freeWalking,()=>{
  const k=new Kernel({...town,irregularRoads:freeWalking,curvedRoads:freeWalking,freeWalking});
  const roles=new Set();
  for(const b of k.world.streetGeometry.buildings){
    const home=startInside(k,b),door=k.doors.doors.get(b.rearDoor.id),yard=b.yard;
    const targets=yard.items.filter(p=>['flowers','shrub'].includes(p.kind));
    assert.deepEqual(yard.slots.filter(s=>s.role==='garden').map(s=>s.furniture),targets.map(p=>p.id));
    assert.equal(yard.slots.filter(s=>s.role==='yard-seat').length,yard.seats.length);
    assert.ok(yard.slots.filter(s=>s.role==='explore').length>=2);
    for(const slot of yard.slots){
      roles.add(slot.role);
      for(const goal of [slot,home]){
        const crossings=door.crossings,arrivals=k.arrivals,p=goal.position;
        assert.ok(k.street.plan(0,p.x,p.z,goal.link),slot.id);
        for(let n=0;n<1700&&k.arrivals===arrivals;n++){
          k.step();
          assert.ok(!yard.solids.some(s=>hitsRect(k.prevX[0],k.prevZ[0],k.x[0],k.z[0],s,WALK_RADIUS)),slot.id);
        }
        assert.equal(k.arrivals,arrivals+1,slot.id);
        assert.equal(door.crossings,crossings+1,slot.id);
        assert.ok(Math.hypot(k.x[0]-p.x,k.z[0]-p.z)<.12);
        assert.ok(k.verify());
      }
    }
  }
  assert.deepEqual(roles,new Set(['explore','garden','yard-seat']));
  assert.equal(k.street.homeEntries,k.street.homeExits);
});

test('residents claim their own plants, seats and lawn, face them, complete and release on the civil clock',()=>{
  const k=new Kernel({...town,size:300,mediumHomes:1,residents:true,life:true,clockRate:120});
  const person=k.residents.people.get(1),life=k.life,r=life.people.get(1);
  const home=k.residents.homes.get(person.home.unitId),b=k.world.streetGeometry.buildings.find(b=>b.id===home.building);
  const slots=life.homes.get(b.id);
  assert.ok(slots.some(s=>s.yard));
  const inside=startInside(k,b);
  Object.assign(r.need,{hunger:100,energy:100,hygiene:100,comfort:100,social:100,privacy:100});
  r.yardDue=0;
  const outings=life.options(r,person,r.need);
  assert.ok(outings.length>0&&outings.every(o=>o.s.yard&&o.s.building===b.id));
  assert.equal(life.options(r,person,{...r.need,hunger:3})[0].kind,'retrieve');
  k.clock.units=16*3600*120;
  assert.equal(life.options(r,person,r.need).length,0);
  k.clock.units=0;
  for(const [role,kind] of [['garden','gardening'],['explore','explore'],['yard-seat','outdoor-rest']]){
    const s=slots.find(s=>s.role===role);
    assert.ok(s,role);
    assert.ok(life.travel(0,r,s,kind,'Test yard activity'));
    assert.equal(k.activities.claims.get(s.id),1);
    assert.equal(life.action(1).phase,'travel');
    for(let i=0;i<2000&&life.action(1).phase==='travel';i++)k.step();
    assert.equal(life.action(1).phase,'using');
    assert.ok(k.verify());
    assert.equal(k.street.net.links[k.walkLink[0]].kind,'yard');
    assert.equal(k.active[0],0);
    assert.ok(Math.abs(k.heading[0]-Math.atan2(s.facing.z,s.facing.x))<1e-5);
    assert.equal(k.residentActivity(0).activity,kind);
    if(role==='garden')assert.equal(activityText(kind,'using'),'Gardening');
    assert.ok(life.inspect(1).remainingGameSeconds>0);
    for(let n=0;n<1500&&life.action(1).phase==='using';n++)k.step();
    assert.equal(life.counters.finished[kind],1);
    assert.equal(k.activities.claims.has(s.id),false);
    assert.ok(k.verify());
    life.decisions.set(1,k.clock.second+3600);
    const p=inside.position;
    assert.ok(k.street.plan(0,p.x,p.z,inside.link));
    const n=k.arrivals;
    for(let i=0;i<2000&&k.arrivals===n;i++)k.step();
    assert.equal(k.arrivals,n+1);
  }
});

test('a satisfied resident chooses a daytime visit and returns inside before resuming normal travel',()=>{
  const k=new Kernel({...town,size:300,mediumHomes:1,residents:true,life:true,freeWalking:true});
  const b=k.world.streetGeometry.buildings[0],r=k.life.people.get(1);
  const door=k.doors.doors.get(b.rearDoor.id);
  startInside(k,b);
  for(const key in r.need)r.need[key]=100;
  r.yardDue=0;
  k.life.decisions.set(1,1);
  let visit;
  for(let tick=0;tick<8000;tick++){
    k.step();
    const a=k.life.action(1);
    if(a?.slot?.yard&&a.phase==='using')visit=a.kind;
    if(door.crossings===2&&k.street.net.links[k.walkLink[0]].kind==='interior')break;
  }
  assert.ok(['gardening','explore','outdoor-rest'].includes(visit));
  assert.equal(k.life.counters.finished[visit],1);
  assert.equal(door.crossings,2);
  assert.equal(k.street.net.links[k.walkLink[0]].kind,'interior');
  assert.ok(r.yardDue>k.clock.second);
  assert.ok(k.verify());
});

test('idle walks from a back entrance follow indoor aisles toward the street and leave the garden clear',()=>{
  const k=new Kernel({...town,residents:true,life:true});
  const net=k.street.net;
  for(const b of k.world.streetGeometry.buildings){
    const from=startInside(k,b);
    const door=k.doors.doors.get(b.door.id);
    for(let i=0;i<10;i++){
      assert.ok(k.street.choose(0));
      const steps=k.street.routes[0];
      assert.ok(steps.some(p=>p.link===door.portal),b.recipe);
      assert.ok(steps.every(p=>!net.links[p.link].yard));
    }
    // A remembered obstruction ahead must not count as an arrival at
    // the same point. The ordinary retry still needs to check clearance.
    assert.equal(k.street.chooseRoute(0,j=>j!==from.link,true),false);
  }
});
