import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeActorShadows,trackShadowPasses} from '../src/client/shadow-passes.js';
import {makeVehicleView} from '../src/client/vehicle-view.js';

const pose=(x,z=0,yaw=0)=>new THREE.Matrix4().makeRotationY(yaw).setPosition(x,0,z);
function lamp(x){
  const l=new THREE.SpotLight(0xffffff,10,7);
  l.position.set(x,3,0);l.updateMatrixWorld();
  l.shadow.autoUpdate=false;l.shadow.needsUpdate=true;
  return l;
}
function sims(){
  const m=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.35,1,4,6),new THREE.MeshLambertMaterial(),2);
  m.castShadow=true;m.setMatrixAt(0,pose(0));m.setMatrixAt(1,pose(100));
  return m;
}

test('shadow dirtiness includes both ends of movement, size changes, rotation and removal',()=>{
  const m=sims(),actors=makeActorShadows(m);
  actors.capture();assert.ok(actors.hasChanges(0,0,7));assert.ok(!actors.hasChanges(50,0,7));
  actors.capture();assert.ok(!actors.hasChanges(0,0,7));
  m.setMatrixAt(0,pose(200));actors.capture();
  assert.ok(actors.hasChanges(0,0,7)&&actors.hasChanges(200,0,7));
  m.setMatrixAt(0,pose(200,0,Math.PI/2));actors.capture();assert.ok(actors.hasChanges(200,0,7));
  m.setMatrixAt(0,pose(200).scale(new THREE.Vector3(5,5,5)));actors.capture();
  assert.ok(actors.hasChanges(208,0,7));
  m.count=0;actors.capture();assert.ok(actors.hasChanges(208,0,7)&&actors.hasChanges(100,0,7));
  actors.capture();assert.equal(actors.hasChanges(100,0,7),false);actors.dispose();
});

test('a low sun includes long shadows from overview markers plus their old poses after resizing',()=>{
  const m=sims(),actors=makeActorShadows(m),sun=new THREE.DirectionalLight();
  m.count=1;
  m.setMatrixAt(0,pose(145).scale(new THREE.Vector3(5,5,5)).setPosition(145,4.5,0));
  const low=new THREE.Vector3(1,.05,0).normalize();
  sun.position.copy(low);sun.updateMatrixWorld();sun.target.updateMatrixWorld();
  actors.capture();
  assert.ok(actors.sunChanged(0,0,low));
  assert.equal(actors.sunChanged(0,0,null),false);
  actors.begin(sun,0);assert.equal(actors.group.children[0].count,1);actors.end();
  m.setMatrixAt(0,pose(145));
  actors.capture();assert.ok(actors.sunChanged(0,0,low));
  actors.begin(sun,0);assert.equal(actors.group.children.length,0);actors.end();
  actors.capture();assert.equal(actors.sunChanged(0,0,low),false);
  actors.dispose();
});

test('local shadow passes copy exact nearby actors, vehicle bodies and wheels without altering camera batches',()=>{
  const m=sims(),vehicles=makeVehicleView(2,1),[car,bus]=vehicles.shadowBatches;
  const actors=makeActorShadows(m,vehicles);
  for(const part of car.parts){
    part.castShadow=true;part.count=part.instanceMatrix.count;
    for(let i=0;i<part.count;i++)part.setMatrixAt(i,pose(100+i));
  }
  // The car axle lies beyond the light but the front bumper is in range.
  car.root.setMatrixAt(0,pose(50));car.root.setMatrixAt(1,pose(10,0,Math.PI));
  actors.begin(lamp(0),0);
  const near=actors.group.children.slice();
  assert.equal(near.length,5);assert.deepEqual(near.map(m=>m.count),[1,1,1,1,4]);
  assert.equal(near[1].instanceMatrix.array[12],10);
  assert.equal(near[4].instanceMatrix.array[12],104);
  assert.equal(m.castShadow,false);assert.equal(m.count,2);
  actors.end();assert.ok(m.castShadow);assert.equal(bus.root.castShadow,false);
  actors.begin(lamp(100),1);
  assert.equal(actors.group.children.length,1);
  assert.notEqual(actors.group.children[0],near[0]);assert.equal(actors.group.children[0].instanceMatrix.array[12],100);
  actors.end();assert.ok(car.parts.every(p=>p.castShadow));assert.equal(actors.group.children.length,0);
  actors.dispose();vehicles.dispose();
});

test('count actual depth submissions per window, skip cached maps and restore the scene on errors',()=>{
  const m=sims(),actors=makeActorShadows(m),a=lamp(0),b=lamp(100),sun=new THREE.DirectionalLight();
  sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true;
  const info={calls:5,triangles:10};
  let fail=false;
  function render(lights){
    assert.equal(lights.length,1);assert.ok(this.needsUpdate);assert.equal(m.castShadow,false);
    if(fail)throw Error('test render failure');
    info.calls+=2;info.triangles+=lights[0]===sun?100:20;
    lights[0].shadow.needsUpdate=false;this.needsUpdate=false;
  }
  const manager={render,enabled:true,needsUpdate:true,autoUpdate:false};
  const passes=trackShadowPasses({shadowMap:manager,info:{render:info}});
  passes.bind(actors,null);manager.render([a,b,sun]);manager.render([a,b,sun]);
  const stats=passes.sample();
  assert.deepEqual([stats.maps,stats.sunMaps,stats.calls,stats.triangles,stats.peakTriangles],[3,1,6,140,100]);
  assert.equal(passes.sample().maps,0);
  manager.needsUpdate=a.shadow.needsUpdate=true;fail=true;
  assert.throws(()=>manager.render([a]),/test render failure/);
  assert.ok(m.castShadow);assert.equal(actors.group.visible,false);
  passes.dispose();assert.equal(manager.render,render);actors.dispose();
});
