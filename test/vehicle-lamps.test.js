import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {VEHICLE_PROFILES} from '../src/shared/mobility.js';
import {encodeSnapshot,decodeSnapshot} from '../src/shared/protocol.js';
import {makeVehicleView} from '../src/client/vehicle-view.js';
import {lampLayout,makeVehicleLamps,runningLightPower} from '../src/client/vehicle-lamps.js';

const settings={mode:'full',range:30,brightness:1,obstruction:true,glow:true};
const camera=new THREE.PerspectiveCamera();
function frame(tick,x,{id=0x80000001,z=0,heading=0,stopped=false,hz=60,revision=1}={}){
  const car={id,type:1,pose:{x,z,dx:Math.cos(heading),dz:Math.sin(heading)},speed:stopped?0:1};
  const kernel={tick,world:{definition:{revision}},config:{hz,publishHz:30},count:0,traffic:{vehicles:[car]}};
  return decodeSnapshot(encodeSnapshot(kernel,1));
}

test('braking uses snapshot tick intervals, blends with the rendered pose, and stays on while stopped',()=>{
  const v=makeVehicleView(1,0);
  function read(tick,x,options={},alpha=1){
    v.capture(frame(tick,x,options),true);v.render(alpha);return v.poses[0].brake;
  }
  assert.equal(read(1,400),0);
  assert.equal(read(3,400.2),0);
  assert.equal(read(7,400.6),0,'missed publication at 6 m/s');
  assert.equal(read(9,400.77,{},.5),.5);
  assert.ok(Math.abs(v.poses[0].x-400.685)<.0001);
  v.render(1);assert.equal(v.poses[0].brake,1);
  assert.equal(read(11,400.84,{stopped:true}),1);
  assert.equal(read(45,400.84,{stopped:true}),1);
  assert.equal(read(47,400.86),0);
  assert.equal(read(49,400.90),0);
  v.dispose();
});

test('no false braking across turns, slot reordering, resets and time discontinuities',()=>{
  const v=makeVehicleView(1,0);
  const read=(tick,x,options)=>{
    v.capture(frame(tick,x,options),false);v.render(1);return v.poses[0].brake;
  };
  for(let i=0;i<100;i++){
    const t=i/30;
    assert.equal(read(i*2,400+3*Math.sin(t),{z:400-3*Math.cos(t),heading:t}),0);
  }
  const id=0x80000005;
  assert.equal(read(200,0,{id}),0);
  assert.equal(read(202,.22,{id}),0);
  assert.equal(read(204,.23,{id,revision:2}),0);
  assert.equal(read(206,.45,{id,revision:2}),0);
  assert.equal(read(470,.47,{id,revision:2}),0);
  assert.equal(read(472,.71,{id,revision:2}),0);
  assert.equal(read(474,.85,{id,revision:2}),1,'works with interpolation disabled');
  v.dispose();
});

test('each driver has a stable twilight ramp independent of the local brightness setting',()=>{
  const ids=Array.from({length:550},(_,i)=>0x80000001+i);
  const powers=ids.map(id=>runningLightPower(id,.45));
  assert.ok(powers.some(p=>p===0)&&powers.some(p=>p===1)&&powers.some(p=>p>0&&p<1));
  for(const id of ids){
    assert.equal(runningLightPower(id,0),0);
    assert.equal(runningLightPower(id,1),1);
    assert.ok(runningLightPower(id,.25)<=runningLightPower(id,.40));
  }
  assert.deepEqual(ids.map(id=>runningLightPower(id,.45)),powers);
});

test('paired lenses use the beam anchors, include bus markers, fade to points and never consume shadow slots',()=>{
  const lamps=makeVehicleLamps(5,3),poses=[
    {type:1,id:1,x:500,z:0,heading:0,brake:0},
    {type:1,id:2,x:4,z:2,heading:Math.PI/2,brake:1},
    {type:2,id:3,x:-8,z:3,heading:0,brake:0}
  ];
  lamps.update(poses,camera,1,settings);
  assert.deepEqual(lamps.stats(),{litVehicles:3,brakingVehicles:1,nearbyFixtures:2});
  const [carLens,carHalo,busLens,busHalo]=lamps.group.children;
  assert.equal(lamps.group.children.length,4);
  for(const mesh of lamps.group.children){
    assert.ok(mesh.geometry.isInstancedBufferGeometry);
    assert.ok(!mesh.isLight&&!mesh.castShadow&&!mesh.receiveShadow);
    assert.ok(mesh.material.depthTest&&!mesh.material.depthWrite);
    assert.doesNotMatch(mesh.material.fragmentShader,/sampler/);
  }
  assert.equal(carLens.geometry.instanceCount,1);
  assert.equal(carHalo.geometry.instanceCount,2);
  assert.equal(carLens.geometry.attributes.axle,carHalo.geometry.attributes.axle);
  assert.equal(carHalo.geometry.attributes.axle.getX(0),4);
  assert.equal(carHalo.geometry.attributes.axle.getX(1),500);
  assert.equal(carHalo.geometry.attributes.signal.getY(0),1);
  assert.equal(busLens.geometry.instanceCount,1);
  for(const [type,mesh,profile] of [[1,carHalo,VEHICLE_PROFILES.car],[2,busHalo,VEHICLE_PROFILES.bus]]){
    const p=lampLayout(type),{position,kind}=mesh.geometry.attributes;
    assert.ok(p.front>profile.front&&p.front-profile.front<.05);
    assert.ok(p.halfGap<profile.width/2);
    const anchors=[[],[],[]];
    for(let i=0;i<kind.count;i+=4)anchors[kind.getX(i)].push(i);
    assert.deepEqual(anchors.map(a=>a.length),[2,2,type===1?0:4]);
    for(const i of anchors[0]){
      assert.ok(Math.abs(position.getX(i)-p.front)<1e-6);
      assert.ok(Math.abs(position.getY(i)-p.height)<1e-6);
      assert.ok(Math.abs(Math.abs(position.getZ(i))-p.halfGap)<1e-6);
    }
    for(const i of anchors[1])assert.ok(Math.abs(position.getX(i)+p.rear)<1e-6);
  }
  lamps.update(poses,camera,0,settings);
  assert.deepEqual(lamps.stats(),{litVehicles:0,brakingVehicles:1,nearbyFixtures:2});
  lamps.update(poses,camera,1,{...settings,mode:'fixtures',brightness:1.5,glow:false});
  assert.ok(poses.every(p=>p.power===1));
  assert.equal(carHalo.material.uniforms.brightness.value,1.5);
  assert.equal(carHalo.material.uniforms.glow.value,0);
  lamps.update(poses,camera,1,{...settings,mode:'off'});
  assert.ok(!lamps.group.visible&&poses.every(p=>p.power===0));
  assert.deepEqual(lamps.stats(),{litVehicles:0,brakingVehicles:0,nearbyFixtures:0});
  lamps.update([],camera,1,settings);
  assert.ok(lamps.group.children.every(m=>!m.visible&&m.geometry.instanceCount===0));
  lamps.dispose();
});

test('vehicle contacts reuse the body pose without adding shadow casters or pick targets',t=>{
  const v=makeVehicleView(1,0);t.after(()=>v.dispose());
  v.capture(frame(1,400),true);v.capture(frame(3,400.2,{heading:.5}),true);v.render(.5);
  const shadow=v.group.getObjectByName('Vehicle contact'),batch=v.shadowBatches[0];
  assert.equal(shadow.instanceMatrix,batch.root.instanceMatrix);
  assert.equal(shadow.count,1);
  assert.equal(batch.parts.includes(shadow),false);
  assert.equal(shadow.castShadow,false);
  const hits=[];shadow.raycast(null,hits);assert.equal(hits.length,0);
  v.setContactShading(.8);
  assert.deepEqual(v.contactStats(),{strength:.8,instances:1,batches:1});
  assert.equal(shadow.material.uniforms.strength.value,.8);
  v.setContactShading(0);
  assert.equal(shadow.parent.visible,false);
  assert.deepEqual(v.contactStats(),{strength:0,instances:0,batches:0});
  assert.equal(batch.root.visible,true);
});
