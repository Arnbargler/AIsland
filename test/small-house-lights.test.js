import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {generateWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG} from '../src/shared/buildings.js';
import {SMALL_HOUSES} from '../src/shared/small-houses.js';
import {FIXTURES_PER_ROOM} from '../src/shared/lighting.js';
import {BUILDING_BASE_Y} from '../src/shared/surface-relief.js';
import {makeBuildingView} from '../src/client/building-view.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:2,homes:1,shops:0,cars:0,buses:0,residents:true,life:true,clockRate:24};
function houseAtNight(recipe){
  const world=generateWorld({...config,homes:0}),{fit}=BUILDING_CATALOG[recipe];
  const lot=world.streets.lots.find(l=>l.width>=fit.width&&l.depth>=fit.depth);
  world.streets.buildings=[{id:'demo',recipe,lot:lot.id}];
  const k=new Kernel(config,world);
  k.clock.units=16*3600*120; // 23:00
  return k;
}
function inspect(recipe){
  const k=houseAtNight(recipe),b=k.world.streetGeometry.buildings[0];
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true,baseY:BUILDING_BASE_Y});
  view.night(true);
  return {k,b,view};
}
const eyeAt=(p,y=1.65)=>new THREE.Vector3(p.x,y+BUILDING_BASE_Y,p.z);

for(const {id,name} of SMALL_HOUSES){
  test(name+' controls are reachable, clickable and operate the correct room or porch',()=>{
    const {k,b,view}=inspect(id);
    try{
      const {fixtures,switches,circuits}=b.lighting;
      assert.ok(circuits.every(c=>!c.initial));
      assert.equal(new Set(switches.map(sw=>sw.circuit)).size,circuits.length);
      assert.equal(new Set(fixtures.map(f=>f.id)).size,fixtures.length);
      for(const sw of switches){
        assert.ok(k.lighting.slots.get(b.id).some(s=>s.id===sw.id),sw.id+' has a clear Sim approach');
        if(sw.normal){
          const dx=sw.approach.x-sw.position.x,dz=sw.approach.z-sw.position.z;
          assert.ok(sw.normal.x*dx+sw.normal.z*dz>0,sw.id+' faces its approach');
        }
        const fixture=fixtures.find(f=>f.id===sw.fixture)??sw;
        const eye=eyeAt(sw.approach),point=eyeAt(fixture.position,fixture.local.y);
        const ray=new THREE.Ray(eye,point.sub(eye).normalize());
        assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on:false},sw.id);
        view.setLight(sw.circuit,true,eye,12);
        assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on:true},sw.id);
        const changed=view.lighting.takeSwitchChanges();
        for(const f of fixtures){
          const powered=f.circuit===sw.circuit;
          assert.equal(view.lighting.activeSources.has(f.id),powered,f.id);
          assert.equal(changed.has(f.id),powered);
          if(f.model==='porch')assert.ok(view.lighting.groundWashes.ranges.has(f.id));
        }
        view.setLight(sw.circuit,false,eye,12);
        view.lighting.takeSwitchChanges();
      }
      assert.equal(fixtures.filter(f=>f.model==='porch').length,name==='Clay'?1:2);
      const desk=b.furniture.find(f=>f.placement==='desk');
      assert.equal(desk.model,'writing-desk-v1');
      assert.ok(desk.appearance['furniture-wood']);
      assert.equal(desk.lamp,undefined);
      assert.deepEqual(fixtures.filter(f=>f.support).map(f=>f.model).sort(),['bedside','bedside','bedside','floor']);
      assert.equal(circuits.filter(c=>c.kind==='lamp').length,4);
      assert.equal(view.lighting.group.getObjectByName('desk-lamps'),undefined);
    }finally{view.dispose();}
  });
  test(name+' housemates reach their own bedside controls at night and settle on separate sides',()=>{
    const k=houseAtNight(id),pair=[...k.life.people.values()];
    // Walk both housemates to the table first. The second resident would
    // otherwise find the bedroom occupied and leave the lights alone.
    const places=k.life.homes.get('demo').filter(s=>s.role==='eat');
    for(const [i,r] of pair.entries()){
      const {x,z}=places[i].position;
      assert.ok(k.setTarget(r.id,x,z));
    }
    for(let i=0;i<30000&&pair.some(r=>r.explicit);i++){
      k.step();
      for(const r of pair)if(!r.explicit&&k.active[k.slots.get(r.id)]){
        k.activities.stop(k.slots.get(r.id),k.activities.record(r.id));
        k.life.decisions.set(r.id,k.clock.second+86400);
      }
    }
    assert.ok(pair.every(r=>!r.explicit&&k.life.atHome(k.slots.get(r.id),k.residents.people.get(r.id)))&&k.verify());
    assert.equal(k.activities.claims.size,0);
    for(const r of pair){
      r.at=k.clock.elapsed;
      for(const key in r.need)r.need[key]=100;
      r.need.energy=1;
      k.life.decisions.set(r.id,k.clock.second+1);
    }
    const asleep=({id})=>k.life.action(id)?.kind==='sleep'&&k.life.action(id).phase==='using';
    let bothHeadingToLamps=false;
    for(let i=0;i<30000&&!pair.every(asleep);i++){
      k.step();
      if(pair.every(({id})=>k.life.action(id)?.slot?.kind==='lamp'&&k.life.action(id).phase==='travel'))bothHeadingToLamps=true;
      if(i%600===0)assert.ok(k.verify(),'clearance at tick '+k.tick);
    }
    assert.ok(bothHeadingToLamps);
    assert.ok(pair.every(asleep)&&k.verify());
    for(const {id} of pair){
      const {slot}=k.life.action(id),{lastAction}=k.lighting.inspect(id);
      assert.equal(slot.id,k.residents.people.get(id).home.slotId);
      assert.equal(lastAction.label,slot.id.endsWith('sleep-left')?'Left bedside lamp':'Right bedside lamp');
    }
    assert.equal(k.lighting.counters.controlFailures,0);
    assert.ok(k.lighting.counters.bedroomLampUses>0);
    assert.deepEqual(k.lighting.snapshot().on,[]);
  });
  test(name+' keeps two bedside lamps independent of each other and the ceiling',()=>{
    const {k,b,view}=inspect(id);
    try{
      const slots=k.life.homes.get(b.id),choices=[];
      for(const {id,home} of k.residents.people.values()){
        const bed=slots.find(s=>s.id===home.slotId);
        const lamp=k.lighting.option(id,b.id,'sleep',bed)?.slot;
        assert.equal(lamp?.kind,'lamp');assert.ok(bed.id.endsWith('sleep-left')||bed.id.endsWith('sleep-right'));
        assert.ok(Math.hypot(bed.position.x-lamp.position.x,bed.position.z-lamp.position.z)<.88);
        choices.push(lamp);
      }
      assert.equal(choices[0].room,choices[1].room);
      assert.notEqual(choices[0].circuit,choices[1].circuit);
      assert.deepEqual(choices.map(s=>k.lighting.circuits.get(s.circuit).label).sort(),['Left bedside lamp','Right bedside lamp']);
      for(const sw of choices)k.lighting.set(sw.id,true);
      for(const [i,{id,home}] of [...k.residents.people.values()].entries()){
        const bed=slots.find(s=>s.id===home.slotId);
        const off=k.lighting.option(id,b.id,'sleep',bed);
        assert.equal(off.slot.id,choices[i].id);
        assert.equal(off.on,false);
      }
      const sources=b.lighting.fixtures.filter(f=>f.room===choices[0].room);
      assert.deepEqual(sources.map(f=>f.model),['ceiling','bedside','bedside']);
      const {lighting}=view,{width,data}=lighting.sourceTexture.image;
      const zone=lighting.zoneAt(b,sources[0].local.x,sources[0].local.z);
      const base=(Math.floor(zone/width)*FIXTURES_PER_ROOM*2*width+zone%width)*4;
      const powers=()=>sources.map((_,i)=>data[base+i*width*8+3]);
      for(const f of sources)view.setLight(f.circuit,true);
      assert.deepEqual(powers(),[27,1.5,1.5]);
      assert.equal(lighting.texture.image.data[zone*4+3],7);
      lighting.setCoverage(new Map([[sources[1].id,.5],[sources[2].id,1]]));
      assert.deepEqual(powers(),[27,.75,0]);
      view.setLight(sources[1].circuit,false);
      lighting.setCoverage(new Map());
      assert.deepEqual(powers(),[27,0,1.5]);
      view.night(false);
      assert.equal(lighting.texture.image.data[zone*4+3],5);
    }finally{view.dispose();}
  });
}
