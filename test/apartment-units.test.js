import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {BUILDING_CATALOG,compileBuildings} from '../src/shared/buildings.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,smallApartments:1,count:7,
  residents:true,life:true,cars:0,buses:0,curvedRoads:true,irregularRoads:true};

test('six separate single-occupant households retain their own floor and domestic resources',()=>{
  const k=new Kernel(config),[b]=k.world.streetGeometry.buildings;
  assert.deepEqual(b.units.map(u=>u.id),['101','102','201','202','301','302']);
  assert.equal(k.residents.homes.size,6);assert.equal(k.residents.members.size,6);
  assert.equal([...k.residents.people.values()].filter(p=>!p.home).length,1);
  for(const u of b.units){
    const unit=b.id+':unit:'+u.id,home=k.residents.homes.get(unit),members=k.residents.members.get(unit);
    assert.equal(home.beds.length,1);assert.equal(members.size,1);
    const [id]=members,p=k.residents.people.get(id),r=k.life.people.get(id);
    const bed=k.residents.beds.get(home.beds[0]),slot=k.residents.bedSlots.get(p.home.slotId);
    assert.equal(bed.capacity,1);assert.equal(slot.unit,unit);assert.equal(slot.bed,bed.id);
    assert.equal(slot.level,u.level);assert.equal(k.street.net.links[slot.link].level??0,u.level);
    assert.equal(b.furniture.filter(f=>f.unit===unit).length,9);
    const needs=Object.fromEntries(Object.keys(r.need).map(n=>[n,0])),actions=new Set();
    const meal=r.meal;
    for(r.meal=0;r.meal<3;r.meal++){
      for(const {kind,s} of k.life.options(r,p,needs)){
        assert.equal(s.unit,unit);assert.equal(s.level??0,u.level);
        if(kind==='sleep')assert.equal(s.id,slot.id);
        actions.add(kind);
      }
    }
    r.meal=meal;
    assert.deepEqual(actions,new Set(['retrieve','prepare','eat','bathe','wash','rest','sleep']));
    const foreign=k.life.homes.get(b.id).find(s=>s.unit!==unit&&s.role==='eat');
    assert.equal(k.life.travel(k.slots.get(id),r,foreign,'eat','test'),false);
  }
  assert.ok(k.verify());
});

test('private lights, window coverings and controls are scoped to a studio, with a shared stair hall',()=>{
  const k=new Kernel(config),[b]=k.world.streetGeometry.buildings,common=b.lighting.unit;
  assert.ok(b.windows.filter(w=>w.unit===common).every(w=>!w.closed));
  for(const [unit,members] of k.residents.members){
    const [id]=members,windows=b.windows.filter(w=>w.unit===unit);
    assert.equal(windows.length,3);assert.equal(new Set(windows.map(w=>w.style)).size,1);
    const switches=b.lighting.switches.filter(s=>s.unit===unit);
    assert.equal(switches.length,4);
    const controls=k.lighting.unitSlots.get(unit);
    for(const s of [...windows,...switches])assert.ok(controls.some(c=>c.id===s.id));
    for(const w of windows)assert.ok(b.lighting.windows.find(l=>l.id===w.id).room.startsWith(unit+':'));
    const {circuits}=k.lighting.inspect(id);
    assert.equal(circuits.filter(c=>c.unit===unit).length,4);
    assert.equal(circuits.filter(c=>c.unit===common).length,4);
    assert.ok(circuits.every(c=>c.unit===unit||c.unit===common));
  }
  const first=b.lighting.switches.find(s=>s.unit!==common);
  const before=k.lighting.snapshot().on;
  k.lighting.set(first.id,true);
  assert.deepEqual(new Set(k.lighting.snapshot().on),new Set([...before,first.circuit]));
  assert.ok(k.verify());
});

test('authored furniture cannot silently remove a studio sleeping space',()=>{
  const recipe='kiln-v1',{fit,width,depth,furniture}=BUILDING_CATALOG[recipe];
  assert.deepEqual([width,depth],[8,13]);
  const lot={id:'parcel',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-fit.width/2,maxX:fit.width/2,minZ:3-fit.depth,maxZ:3}};
  const plan={id:'apartments',lot:lot.id,recipe,furniture:furniture.filter(p=>p.id!=='302-bed')};
  assert.throws(()=>compileBuildings([plan],[lot],new Set()),/sleeping capacity for apartments:unit:302/);
});

test('the six residents can walk to and operate all 18 private window coverings',()=>{
  const k=new Kernel({...config,count:6,life:false,pedestrianRecovery:true});
  // Stop each walker at the actual arrival position, including the normal
  // approach tolerance. This catches tight reaches past a fridge or bed.
  k.street.choose=i=>{k.active[i]=0;return false;};
  function arrive(total){
    for(let n=0;n<18000&&k.arrivals<total;n++)k.step();
    assert.equal(k.arrivals,total);assert.ok(k.verify());
  }
  arrive(6);
  for(const [unit,members] of k.residents.members){
    const [id]=members,i=k.slots.get(id);
    for(const s of k.lighting.unitSlots.get(unit)){
      if(s.device!=='curtain')continue;
      assert.ok(k.street.plan(i,s.position.x,s.position.z,s.link));
      arrive(k.arrivals+1);
      assert.ok(k.curtains.setBySim(i,s.id,!k.curtains.windows.get(s.id).closed),s.id);
    }
  }
  assert.equal(k.arrivals,24);
});
