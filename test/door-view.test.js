import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeDoorView} from '../src/client/door-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeActorShadows} from '../src/client/shadow-passes.js';
import {makeShadowGeometry} from '../src/client/shadow-geometry.js';
import {createWalkCamera,createWalkSpace,WALK_RADIUS} from '../src/client/walk-camera.js';
import {DOOR_SWING_SECONDS,crossesDoor} from '../src/shared/doors.js';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG} from '../src/shared/buildings.js';

const world=compileWorld(generateWorld({seed:42,layout:'streets',size:500,irregularRoads:true,curvedRoads:true,shops:1,homes:4}));
const buildings=world.streetGeometry.buildings;
function at(b,x,z){
  return {x:b.door.center.x+b.front.x*z+b.right.x*x,z:b.door.center.z+b.front.z*z+b.right.z*x};
}
function ray(b,x,z,dir){
  const p=at(b,x,z);
  return new THREE.Ray(new THREE.Vector3(p.x,1.2,p.z),new THREE.Vector3(b.front.x*dir,0,b.front.z*dir));
}
test('each catalogue entrance has real leaves and a clear route when open',()=>{
  assert.ok(buildings.some(b=>Math.abs(b.front.x*b.front.z)>.001));
  const doors=makeDoorView(buildings);
  try{
    for(const recipe of Object.values(BUILDING_CATALOG)){
      assert.ok(recipe.door.clearWidth>=recipe.navigation.portalWidth);
    }
    for(const b of buildings){
      assert.deepEqual(b.door.center,b.navigation.threshold??b.origin);
      const a=at(b,0,2),p=at(b,0,-1);
      assert.equal(crossesDoor(b,0,a.x,a.z,p.x,p.z,WALK_RADIUS),true);
      assert.equal(crossesDoor(b,1,a.x,a.z,p.x,p.z,WALK_RADIUS),false);
      assert.equal(doors.blocked(a.x,a.z,p.x,p.z,WALK_RADIUS),true);
      const pair=b.kind==='shop'||b.style==='clay';
      assert.equal(b.door.leaves,pair?2:1);
      const left=at(b,-b.door.width/2+.02,.47),right=at(b,b.door.width/2-.02,.47);
      assert.equal(crossesDoor(b,1,left.x,left.z,left.x,left.z,WALK_RADIUS),true);
      assert.equal(crossesDoor(b,1,right.x,right.z,right.x,right.z,WALK_RADIUS),pair);
      if(!pair){
        const tip=at(b,-.55,1.08);
        assert.equal(crossesDoor(b,1,tip.x,tip.z,tip.x,tip.z,WALK_RADIUS),true);
      }
    }
  }finally{doors.dispose();}
});
test('doors occlude picks, swing, reverse and install a fresh shared hold snapshot without replaying it',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  const {doors}=view;
  try{
    for(const b of buildings){
      const {id}=b.door,center=ray(b,.1,1.8,-1);
      assert.deepEqual(view.pickDoor(center),{id,held:false});
      assert.equal(view.pickDoor(ray(b,-.1,-.65,1))?.id,id);
      // A ray from the back, at eye height, hits a wall or window first.
      assert.notEqual(view.pickDoor(ray(b,.1,-14,1))?.id,id);
      assert.equal(view.pickSwitch(center),null);
    }
    const b=buildings.find(b=>b.door.leaves===1),{id}=b.door;
    doors.apply({sequence:2,changes:[{id,open:true,held:true}]});
    doors.update(DOOR_SWING_SECONDS/2);
    assert.equal(doors.state(id).t,.5);
    doors.apply({sequence:1,changes:[{id,open:false,held:false}]});
    assert.ok(doors.state(id).held);
    doors.apply({sequence:3,changes:[{id,open:false,held:false}]});
    doors.update(DOOR_SWING_SECONDS/4);
    assert.equal(doors.state(id).t,.25);
    doors.snapshot({sequence:5,open:[id],held:[id]});
    assert.equal(doors.state(id).t,1);
    assert.notEqual(view.pickDoor(ray(b,0,1.8,-1))?.id,id);
    const o=at(b,0,.34);
    const opened=new THREE.Ray(new THREE.Vector3(o.x,1.15,o.z),new THREE.Vector3(-b.right.x,0,-b.right.z));
    assert.deepEqual(view.pickDoor(opened),{id,held:true});
    doors.apply({sequence:6,changes:[{id,open:false,held:false}]});
    doors.update(2,at(b,-.48,1.22));
    assert.equal(doors.state(id).t,1,'observer next to the open tip');
    doors.update(2,o);
    assert.equal(doors.state(id).t,1,'camera paused at threshold');
    doors.update(1,at(b,0,-1.35));
    assert.equal(doors.state(id).t,0);
  }finally{view.dispose();}
});
test('an outward swing pauses before reaching the observer and allows a clear retreat',()=>{
  const doors=makeDoorView(buildings);
  try{
    for(const b of buildings){
      const {id}=b.door;
      doors.snapshot({sequence:0,open:[],held:[]});
      doors.apply({sequence:1,changes:[{id,open:true,held:true}]});
      const near=at(b,-.27,.48),far=at(b,-.27,1.45);
      doors.update(1,near);
      assert.equal(doors.obstructed,true);
      assert.equal(doors.blocked(near.x,near.z,far.x,far.z,WALK_RADIUS),false);
      doors.update(1,far);
      assert.equal(doors.obstructed,false);
      assert.equal(doors.state(id).t,1);
    }
  }finally{doors.dispose();}
});
test('first-person observers walk or sprint through every entrance both ways, without changing shared state',()=>{
  const doors=makeDoorView(buildings);
  const space=createWalkSpace(world.bounds,buildings.flatMap(b=>b.walls),WALK_RADIUS,doors);
  try{
    for(const b of buildings)for(const sprint of [false,true])for(const dir of [1,-1]){
      const {id}=b.door,pt=at(b,0,dir>0?-1.05:2.85);
      const camera=createWalkCamera(space,pt,{x:b.front.x*dir,z:b.front.z*dir});
      const depth=()=>{const p=camera.pose();return (p.x-b.door.center.x)*b.front.x+(p.z-b.door.center.z)*b.front.z;};
      const keys=new Set(sprint?['w','shift']:['w']),dt=sprint?.1:1/60;
      for(let i=0;i<200&&dir*depth()<(dir>0?1.4:.75);i++){
        camera.move(keys,dt);
        const pose=camera.pose();
        doors.update(dt,pose);
        assert.ok(space.clear(pose.x,pose.z),b.recipe+' '+dir+' '+depth());
      }
      assert.ok(dir*depth()>=.75,b.recipe+' '+dir+' '+depth());
      const s=doors.state(id);
      assert.ok(!s.open&&!s.held);
      doors.update(1,at(b,0,2.5));
      assert.equal(s.t,0);
    }
  }finally{doors.dispose();}
});
test('moving leaves cast live local shadows, far doors stay out of the light pass and static tiles remain reusable',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  const dummy=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),1);
  dummy.count=0;
  const actors=makeActorShadows(dummy,null,view.doors),tiles=makeShadowGeometry(view);
  const light=new THREE.SpotLight(0xffffff,1,2);
  try{
    view.realShadows(true);view.group.updateMatrixWorld(true);
    const [leaf]=view.doors.meshes;
    let offset=0,sequence=0;
    for(const {door:{id,center,leaves}} of buildings){
      light.position.set(center.x,1.5,center.z);light.updateMatrixWorld();
      actors.capture();actors.capture();
      assert.equal(actors.hasChanges(center.x,center.z,2),false);
      view.doors.apply({sequence:++sequence,changes:[{id,open:true,held:false}]});
      view.doors.update(.12);actors.capture();
      assert.ok(actors.hasChanges(center.x,center.z,2));
      tiles.begin([light]);assert.ok(leaf.castShadow);
      actors.begin(light,0);assert.equal(leaf.castShadow,false);
      const proxy=actors.group.children.find(m=>m.geometry===leaf.geometry);
      assert.equal(proxy.count,leaves);
      const length=leaves*16;
      assert.deepEqual(proxy.instanceMatrix.array.slice(0,length),leaf.instanceMatrix.array.slice(offset,offset+length));
      offset+=length;
      actors.end();tiles.end();assert.ok(leaf.castShadow);
    }
  }finally{actors.dispose();tiles.dispose();view.dispose();dummy.dispose();dummy.material.dispose();dummy.geometry.dispose();}
});
