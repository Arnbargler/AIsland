import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {DOOR_SWING_SECONDS} from '../src/shared/doors.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {HOME_FINISHES} from '../src/shared/home-finishes.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {createWalkSpace,WALK_RADIUS} from '../src/client/walk-camera.js';

const world=compileWorld(generateWorld({layout:'streets',size:500,irregularRoads:true,curvedRoads:true,smallApartments:4}));
const buildings=world.streetGeometry.buildings;
const entries=buildings.flatMap(b=>(b.balconyDoors??[]).map(d=>({b,d}))).sort((a,b)=>a.d.level-b.d.level);
function at({b,d},depth,along=0){
  return {x:d.center.x+b.front.x*depth+b.right.x*along,z:d.center.z+b.front.z*depth+b.right.z*along};
}
function ray(e,depth,along=0,y=1.5){
  const {x,z}=at(e,depth,along),{front}=e.b,sign=-Math.sign(depth);
  return new THREE.Ray(new THREE.Vector3(x,e.d.level*STOREY_HEIGHT+y,z),new THREE.Vector3(sign*front.x,0,sign*front.z));
}

test('Cove sliders share glass and frame poses, follow trim, shadows and floor cuts, and pick from both sides',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  try{
    assert.equal(entries.length,6);
    const [frame,glass]=view.doors.meshes.filter(m=>m.name.startsWith('slider-door-'));
    assert.equal(frame.instanceMatrix,glass.instanceMatrix);
    assert.ok(glass.material.transparent&&!glass.material.depthWrite);
    view.realShadows(true);
    assert.ok(frame.castShadow&&glass.castShadow);
    assert.ok(view.doors.shadowBatches.some(batch=>batch.root===frame&&batch.parts.includes(glass)));
    view.applyCurtainSnapshot([]);
    for(const [i,e] of entries.entries()){
      const {b,d}=e,tint=new THREE.Color();
      frame.getColorAt(i,tint);
      assert.equal(tint.getHex(),HOME_FINISHES[b.appearance.roles.windowFrame].color);
      assert.ok(frame.geometry.attributes.lightZone.getX(i)<0);
      for(const depth of [-.55,.55]){
        for(const along of [0,.457*d.width]){
          const click=ray(e,depth,along,1.07);
          assert.deepEqual(view.pickDoor(click,true,d.level),{id:d.id,open:false,held:false,requested:true,tooFar:false});
          assert.equal(view.pickDoor(click,true,d.level-1),null);
        }
      }
      assert.ok(view.pickDoor(ray(e,-1.65),true,d.level)?.tooFar);
      const inside=ray(e,-.55,d.slide),outside=ray(e,.55,d.slide);
      const pane=view.pickWindow(inside);
      assert.ok(pane&&!pane.closed);
      view.doors.snapshot({sequence:1,open:[d.id],held:[]});
      for(const click of [inside,outside]){
        assert.deepEqual(view.pickDoor(click,true,d.level),{id:d.id,open:true,held:false,requested:false,tooFar:false});
      }
      view.setCurtain(pane.id,true);
      assert.equal(view.pickDoor(inside),null);
      assert.equal(view.pickWindow(inside)?.id,pane.id);
      assert.equal(view.pickDoor(outside)?.id,d.id);
      view.setCurtain(pane.id,false);
      view.doors.snapshot({sequence:2,open:[],held:[]});
    }
    for(const level of [0,1,2,3,Infinity]){
      view.showStoreysThrough(level);
      assert.equal(frame.count,entries.filter(e=>e.d.level<=level).length);
      assert.equal(glass.count,frame.count);
      for(const e of entries)assert.equal(view.pickDoor(ray(e,-.55))?.id,e.d.level<=level?e.d.id:undefined);
    }
  }finally{view.dispose();}
});

test('a slider travels along its track and waits until a crossing observer clears its storey',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  const {doors}=view,space=createWalkSpace(world.bounds,buildings.flatMap(b=>b.walls),WALK_RADIUS,doors,buildings);
  try{
    const frame=doors.meshes.find(m=>m.name==='slider-door-frames');
    let sequence=0;
    for(const [i,e] of entries.entries()){
      const {d}=e,a=at(e,-.55),b=at(e,.55);
      const set=open=>doors.apply({sequence:++sequence,changes:[{id:d.id,open,held:false}]});
      assert.deepEqual(space.drop(a.x,a.z,d.level),a);
      assert.equal(space.level,d.level);
      assert.ok(!space.clear(a.x,a.z,b.x,b.z));
      set(true);
      doors.update(DOOR_SWING_SECONDS/2,a,d.level);
      const pose=new THREE.Matrix4(),half=at(e,0,d.slide/2);
      frame.getMatrixAt(i,pose);
      const mid=new THREE.Vector3(.5,.5,0).applyMatrix4(pose);
      assert.ok(Math.hypot(mid.x-half.x,mid.z-half.z)<.0001);
      assert.ok(!space.clear(a.x,a.z,b.x,b.z));
      doors.update(1,a,d.level);
      assert.ok(space.clear(a.x,a.z,b.x,b.z)&&space.clear(b.x,b.z,a.x,a.z));
      const far=at(e,0,d.slide-d.width*.49);
      assert.ok(doors.blocked(far.x,far.z,far.x,far.z,WALK_RADIUS,d.level));
      assert.ok(doors.blocked(a.x,a.z,b.x,b.z,WALK_RADIUS,d.level===1?2:1));
      set(false);
      doors.update(1,d.center,d.level);
      assert.ok(doors.obstructed&&space.clear(a.x,a.z,b.x,b.z));
      doors.update(1,d.center,d.level-1);
      assert.ok(!doors.obstructed&&!space.clear(b.x,b.z,a.x,a.z));
    }
  }finally{view.dispose();}
});
