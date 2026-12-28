import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {encodeSnapshot,decodeSnapshot,readPose} from '../src/shared/protocol.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {activityText} from '../src/client/all-sims.js';

const town={...DEFAULT_CONFIG,layout:'streets',size:300,smallApartments:1,seed:44,count:10,
  residents:true,life:true,cars:0,buses:0,curvedRoads:true,irregularRoads:true,freeWalking:true,pedestrianRecovery:true};
const satisfied={hunger:95,energy:95,hygiene:95,social:95,comfort:80,privacy:85};

test('balcony time is optional, in daylight, and private to the assigned unit',()=>{
  const k=new Kernel(town),[b]=k.world.streetGeometry.buildings;
  assert.equal(b.recipe,'cove-v1');
  const chairs=k.life.homes.get(b.id).filter(s=>s.role==='balcony-seat');
  assert.equal(chairs.length,6);
  for(const unit of b.units){
    const home=b.id+':unit:'+unit.id;
    for(const id of k.residents.members.get(home)){
      const r=k.life.people.get(id),p=k.residents.people.get(id);
      const foreign=chairs.find(s=>s.unit!==home);
      assert.equal(k.life.travel(k.slots.get(id),r,foreign,'balcony-rest','Test'),false);
      assert.deepEqual(k.life.options(r,p,satisfied),[]);
      if(!unit.level){assert.equal(r.balconyDue,undefined);continue;}
      assert.ok(r.balconyDue>=300&&r.balconyDue<5700);
      r.balconyDue=0;
      const offers=k.life.options(r,p,satisfied);
      assert.equal(offers.length,2);
      assert.ok(offers.every(({kind,s})=>kind==='balcony-rest'&&s.balcony&&s.unit===home&&s.level===unit.level));
      assert.equal(k.life.options(r,p,{...satisfied,hunger:5})[0].kind,'retrieve');
      r.meal=1;
      assert.equal(k.life.options(r,p,satisfied)[0].kind,'prepare');
      r.meal=0;
      k.clock.setRate(24,{daylightHours:6});
      assert.deepEqual(k.life.options(r,p,satisfied),[]);
      k.clock.setRate(24,{daylightHours:18});
    }
  }
  assert.ok(k.verify());
});

test('housemates walk from the street, share the balcony on each floor and return inside',()=>{
  // Slow the civil clock to overlap the visits despite different walking distances.
  const k=new Kernel({...town,hz:30,publishHz:15,clockRate:6});
  const visitors=[...k.life.people.values()].filter(r=>r.balconyDue!==undefined);
  assert.equal(visitors.length,6);
  for(const r of visitors){
    Object.assign(r.need,satisfied);
    r.balconyDue=1;k.life.decisions.set(r.id,1);
  }
  const pose=i=>readPose(decodeSnapshot(encodeSnapshot(k,k.tick)),i);
  const seated=new Map(),together=new Set(),stood=new Set(),returned=new Set();
  for(let n=0;n<22000&&returned.size<visitors.length;n++){
    k.step();
    if(n%300===0)assert.ok(k.verify());
    for(const {id} of visitors){
      const i=k.slots.get(id),a=k.life.action(id),link=k.street.net.links[k.walkLink[i]];
      const p=k.residents.people.get(id);
      if(a?.kind==='balcony-rest'&&a.phase==='using'){
        if(seated.has(id))continue;
        const s=a.slot;
        assert.equal(s.unit,p.home.unitId);
        assert.equal(k.grid.elevation(i),s.level*STOREY_HEIGHT);
        assert.ok(link.balcony);
        assert.equal(k.active[i],0);
        assert.equal(pose(i).seated,true);
        const stats=k.street.buildingStats();
        assert.equal(stats.balconySeats,6);
        assert.equal(stats.balconyOccupied,k.activities.seated.size);
        assert.ok(stats.inside+stats.balconyOccupied<=k.count);
        assert.equal(k.heading[i],Math.atan2(s.facing.z,s.facing.x));
        assert.equal(k.activities.claims.get(s.id),id);
        assert.ok(Math.hypot(k.x[i]-s.position.x,k.z[i]-s.position.z)<=.08);
        const {activity,phase}=k.residentActivity(i);
        assert.equal(activityText(activity,phase),'Relaxing on balcony');
        seated.set(id,s);
        const other=k.life.action(p.partnerId);
        if(other?.kind==='balcony-rest'&&other.phase==='using'){
          assert.notEqual(s.id,other.slot.id);
          together.add(s.unit);
        }
      }else if(seated.has(id)&&!returned.has(id)){
        const s=seated.get(id);
        if(!stood.has(id)){
          // The claim is gone, but a partner still cannot claim the occupied position.
          assert.ok(!pose(i).seated);
          assert.equal(k.activities.claims.has(s.id),false);
          assert.equal(k.activities.available(k.slots.get(p.partnerId),s),false);
          assert.ok(k.life.values(k.life.people.get(id)).comfort>satisfied.comfort);
          stood.add(id);
        }
        if(!link.balcony&&link.building===s.building&&link.kind==='interior')returned.add(id);
      }
    }
  }
  assert.equal(together.size,3);
  assert.equal(returned.size,6);
  assert.equal(k.life.stats().finished['balcony-rest'],6);
  assert.ok(visitors.every(r=>r.balconyDue>k.clock.second));
  assert.ok(k.verify());
});
