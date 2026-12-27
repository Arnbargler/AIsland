import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {lightTransmission} from '../src/shared/lighting.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {activityText} from '../src/client/all-sims.js';
import {legacyWorld} from './legacy-homes.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:2,homes:1,shops:0,cars:0,buses:0,residents:true,life:true,clockRate:24};
const runUntil=(k,predicate,max=40000)=>{
  for(let i=0;i<max&&!predicate();i++){k.step();if(i%600===0)assert.ok(k.verify(),'clearance at tick '+k.tick);}
  assert.ok(predicate(),'deadline at '+k.tick);assert.ok(k.verify());
};
test('physical bedside lamp visit, lights out for sleep and an independent kitchen light',()=>{
  const k=new Kernel(config,legacyWorld(config)),b=k.world.streetGeometry.buildings[0],l=k.lighting;
  const lamp=b.lighting.switches.find(s=>s.kind==='lamp');
  assert.equal(l.setBySim(k.slots.get(1),lamp.id,true),false,'cannot reach from outdoors');
  k.clock.units=16*3600*120; // 23:00
  for(const r of k.life.people.values()){r.at=k.clock.elapsed;Object.assign(r.need,{hunger:100,energy:100,hygiene:100,social:100,comfort:100,privacy:100});k.life.decisions.set(r.id,k.clock.second+86400);}
  const r1=k.life.people.get(1),r2=k.life.people.get(2);r1.need.energy=1;k.life.decisions.set(1,k.clock.second+1);
  runUntil(k,()=>k.activities.people.get(1)?.kind==='control'&&k.activities.people.get(1)?.phase==='using');
  const slot=r1.control.slot;
  assert.equal(slot.kind,'lamp');assert.equal(l.counters.bedroomLampUses,1);
  assert.deepEqual(l.snapshot().on,[slot.circuit]);assert.equal(k.activities.claims.get(slot.id),1);
  assert.equal(k.life.inspect(1).remainingGameSeconds,120);
  const [, , ,activity,phase]=k.inspectResidentRoster().rows.find(([id])=>id===1);
  assert.equal(activityText(activity,phase),'Settling down by lamp');
  runUntil(k,()=>k.activities.people.get(1)?.kind==='sleep'&&k.activities.people.get(1)?.phase==='using');
  assert.deepEqual(l.snapshot().on,[]);assert.equal(l.counters.bedtimeOff,1);
  const {lastAction,circuits}=l.inspect(1);
  assert.equal(lastAction.kind,'switch');assert.equal(lastAction.label,circuits.find(c=>c.id===slot.circuit).label);
  assert.equal(lastAction.reason,'Before bed');assert.equal(k.activities.claims.has(slot.id),false);
  const before=k.digest();k.inspectResident(1);assert.equal(k.digest(),before);
  l.person(2).preferences.bright=true;r2.need.hunger=5;k.life.decisions.set(2,k.clock.second+1);
  runUntil(k,()=>l.counters.simChanges===3);
  const lit=l.inspect(2).circuits.filter(c=>c.on);
  assert.equal(lit.length,1);assert.equal(lit[0].kind,'ceiling');assert.match(lit[0].room,/:kitchen-dining$/);
  assert.equal(l.inspect(2).lastAction.reason,'Awake in the dark');
  assert.equal(k.activities.people.get(1).kind,'sleep');
  l.person(2).preferences.bright=false;
  assert.notEqual(l.option(2,b.id,'awake')?.reason,'Prefers dim','cooldown for the actual switch');
  l.person(2).last[l.inspect(2).lastAction.device]=k.clock.second-1201;
  const opt=l.option(2,b.id,'awake');assert.equal(opt.on,false);assert.equal(opt.reason,'Prefers dim');
  assert.ok(k.remove(2));assert.ok(k.verify());
});
test('room lighting and window transmission follow source state, not night or curtain texture',()=>{
  const k=new Kernel({...config,shops:1}),buildings=k.world.streetGeometry.buildings;
  const b=buildings.find(b=>b.kind==='home'),l=b.lighting,w=b.windows[0],room=l.windows.find(v=>v.id===w.id).room;
  const inside=l.switches.find(s=>s.kind==='ceiling'&&s.room===room),outside=l.switches.find(s=>s.role==='outside');
  const view=makeBuildingView(buildings,()=>{},undefined,{themeManaged:true});
  try{
    assert.equal(l.circuits.length,l.switches.length);
    assert.equal(l.fixtures.filter(f=>f.model==='ceiling').length,b.rooms.length);
    assert.equal(buildings.find(b=>b.kind==='shop').lighting.circuits.length,2);
    assert.equal(lightTransmission(false),.84);assert.ok(Math.abs(lightTransmission(true)-.10)<1e-8);
    const z=l.rooms.find(r=>r.id===room),zone=view.lighting.zoneAt(b,(z.minX+z.maxX)/2,(z.minZ+z.maxZ)/2),pixels=view.lighting.texture.image.data;
    const pane=view.windows.windows.get(w.id);
    view.night(true);assert.equal(pixels[zone*4],0);assert.equal(pane.inside.getX(pane.base),0);assert.equal(view.windows.material.emissiveIntensity,0);
    assert.ok(view.setLight(inside.circuit,true));assert.ok(pixels[zone*4]>0);assert.ok(pane.inside.getX(pane.base)>0);
    assert.equal(view.lighting.circuits.get(outside.circuit).on,false);
    for(const other of l.windows)if(other.room!==room)assert.ok(!view.lighting.activeSources.has(other.id+':out'));
    view.setLight(inside.circuit,false);assert.equal(pane.inside.getX(pane.base),0);
    view.night(false);view.setCurtain(w.id,false);const open=pixels[zone*4];view.setCurtain(w.id,true);assert.ok(open>pixels[zone*4]);
    // Inspect a physical switch from inside the room. Roof hiding only hides ceiling fixtures, never switches.
    const sw=inside,p=new THREE.Vector3(sw.position.x,sw.local.y,sw.position.z);
    const from=new THREE.Vector3(sw.approach.x,sw.local.y,sw.approach.z);
    assert.deepEqual(view.pickSwitch(new THREE.Ray(from,p.sub(from).normalize())),{id:sw.id,on:false});
    view.hideRoofs(true);assert.equal(view.lighting.group.children.find(m=>m.name==='ceiling-lights').visible,false);
    assert.equal(view.lighting.group.children.find(m=>m.name==='light-switches').visible,true);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.phong.vertexShader,fragmentShader:THREE.ShaderLib.phong.fragmentShader};view.windows.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/mix\(0\.84, 0\.10/);assert.match(shader.fragmentShader,/gl_FrontFacing \? vPaneInside : vPaneOutside/);
  }finally{view.dispose();}
});
