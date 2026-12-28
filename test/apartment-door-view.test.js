import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {FLOOR_THICKNESS} from '../src/shared/surface-relief.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {createWalkSpace,WALK_RADIUS} from '../src/client/walk-camera.js';
import {makeActorShadows} from '../src/client/shadow-passes.js';

const w=compileWorld(generateWorld({layout:'streets',size:500,irregularRoads:true,curvedRoads:true,smallApartments:2}));
const buildings=w.streetGeometry.buildings,doors=buildings.flatMap(b=>b.unitDoors);
const at=(d,t)=>({x:d.center.x+d.front.x*t,z:d.center.z+d.front.z*t});
function ray(d,t=.52){
  const {x,z}=at(d,t),sign=-Math.sign(t);
  return new THREE.Ray(new THREE.Vector3(x,d.level*STOREY_HEIGHT+1.5,z),
    new THREE.Vector3(d.front.x*sign,0,d.front.z*sign));
}

test('numbered unit panels use independent hall and apartment lighting, pick from both sides and follow floor cuts',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  try{
    const mesh=view.doors.meshes.find(m=>m.name==='unit-doors'),matrix=new THREE.Matrix4();
    const {lightZone,landing}=mesh.geometry.attributes;
    assert.equal(doors.length,10);
    assert.equal(mesh.count,doors.length);
    const sorted=[...doors].sort((a,b)=>a.level-b.level);
    for(const [i,d] of sorted.entries()){
      mesh.getMatrixAt(i,matrix);
      assert.ok(Math.abs(matrix.elements[13]-d.level*STOREY_HEIGHT-FLOOR_THICKNESS)<1e-5);
      assert.equal(landing.getY(i),-d.hinge*Number(d.number));
      assert.ok(landing.getX(i)>0&&lightZone.getX(i)*d.hinge>0);
      assert.notEqual(landing.getX(i),Math.abs(lightZone.getX(i)));
      for(const offset of [.52,-.65]){
        assert.equal(view.pickDoor(ray(d,offset),true,d.level)?.id,d.id);
        assert.equal(view.pickDoor(ray(d,offset),true,d.level+1),null);
      }
    }
    for(const level of [0,1,2,3,Infinity]){
      view.showStoreysThrough(level);
      assert.equal(mesh.count,doors.filter(d=>d.level<=level).length);
      for(const d of doors)assert.equal(view.pickDoor(ray(d))?.id,d.level<=level?d.id:undefined);
    }
  }finally{view.dispose();}
});

test('an open private door clears only its own floor, with observer swing clearance and shadow updates',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  const space=createWalkSpace(w.bounds,buildings.flatMap(b=>b.walls),WALK_RADIUS,view.doors,buildings);
  const dummy=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),1);
  dummy.count=0;
  const shadows=makeActorShadows(dummy,null,view.doors);
  try{
    let sequence=0;
    const set=(d,open)=>view.doors.apply({sequence:++sequence,changes:[{id:d.id,open,held:false}]});
    for(const d of doors){
      const h=at(d,.52),a=at(d,-.72),p=at(d,-.18);
      assert.deepEqual(space.drop(h.x,h.z,d.level),h);
      assert.equal(space.level,d.level);
      const clear=()=>space.clear(h.x,h.z,a.x,a.z);
      assert.ok(!clear());
      set(d,true);
      view.doors.update(1,p,d.level);
      assert.ok(view.doors.obstructed&&!clear());
      view.doors.update(1,p,d.level+1);
      assert.ok(!view.doors.obstructed&&clear());
      assert.ok(view.doors.blocked(h.x,h.z,a.x,a.z,WALK_RADIUS,d.level?d.level-1:1));
      assert.equal(view.doors.state(d.id).t,1);
      set(d,false);view.doors.update(1,h,d.level);
      assert.ok(!clear());
    }
    const top=doors.find(d=>d.level===3),{x,z}=top.center;
    shadows.capture();shadows.capture();assert.ok(!shadows.hasChanges(x,z,1));
    view.showStoreysThrough(2);shadows.capture();assert.ok(shadows.hasChanges(x,z,1));
    view.showStoreysThrough(3);shadows.capture();assert.ok(shadows.hasChanges(x,z,1));
  }finally{shadows.dispose();dummy.dispose();dummy.geometry.dispose();dummy.material.dispose();view.dispose();}
});
