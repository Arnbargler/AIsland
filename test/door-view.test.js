import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeDoorView} from '../src/client/door-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeActorShadows} from '../src/client/shadow-passes.js';
import {makeShadowGeometry} from '../src/client/shadow-geometry.js';
import {createWalkCamera,createWalkSpace,WALK_RADIUS} from '../src/client/walk-camera.js';
import {exteriorDoorFrames,DOOR_REACH,DOOR_SWING_SECONDS,crossesDoor,doorPivotZ} from '../src/shared/doors.js';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG} from '../src/shared/buildings.js';

const world=compileWorld(generateWorld({seed:42,layout:'streets',size:500,irregularRoads:true,curvedRoads:true,shops:4,homes:4}));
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
      const pair=(b.kind==='shop'&&b.recipe!=='bakery-v1')||b.style==='clay';
      assert.equal(b.door.leaves,pair?2:1);
      const sign=b.kind==='shop'?1:-1,depth=doorPivotZ(b)+sign*.47;
      const left=at(b,-b.door.width/2+.02,depth),right=at(b,b.door.width/2-.02,depth);
      const reverse=at(b,-b.door.width/2+.02,doorPivotZ(b)-sign*.47);
      assert.equal(crossesDoor(b,1,reverse.x,reverse.z,reverse.x,reverse.z,WALK_RADIUS),false);
      assert.equal(crossesDoor(b,1,left.x,left.z,left.x,left.z,WALK_RADIUS),true);
      assert.equal(crossesDoor(b,1,right.x,right.z,right.x,right.z,WALK_RADIUS),pair);
      if(!pair){
        const tip=at(b,-b.door.width/2,doorPivotZ(b)+sign*(b.door.width-.02));
        assert.equal(crossesDoor(b,1,tip.x,tip.z,tip.x,tip.z,WALK_RADIUS),true);
      }
    }
  }finally{doors.dispose();}
});
test('doors occlude picks, swing, reverse and install a fresh snapshot without replaying it',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  const {doors}=view;
  try{
    for(const b of buildings){
      const {id}=b.door,center=ray(b,.1,1.8,-1);
      assert.deepEqual(view.pickDoor(center),{id,open:false,held:false,requested:true,tooFar:false});
      assert.equal(view.pickDoor(ray(b,-.1,-.65,1))?.id,id);
      // A ray from the back, at eye height, hits a wall or window first.
      assert.notEqual(view.pickDoor(ray(b,.1,-14,1))?.id,id);
      assert.equal(view.pickSwitch(center),null);
    }
    const b=buildings.find(b=>b.kind==='home'&&b.door.leaves===1),{id}=b.door;
    doors.apply({sequence:2,changes:[{id,open:true,held:false}]});
    doors.update(DOOR_SWING_SECONDS/2);
    assert.equal(doors.state(id).t,.5);
    doors.apply({sequence:1,changes:[{id,open:false,held:false}]});
    assert.ok(doors.state(id).open);
    doors.apply({sequence:3,changes:[{id,open:false,held:false}]});
    doors.update(DOOR_SWING_SECONDS/4);
    assert.equal(doors.state(id).t,.25);
    doors.snapshot({sequence:5,open:[id],held:[]});
    assert.equal(doors.state(id).t,1);
    assert.notEqual(view.pickDoor(ray(b,0,1.8,-1))?.id,id);
    const o=at(b,0,doorPivotZ(b)-.34);
    const opened=new THREE.Ray(new THREE.Vector3(o.x,1.15,o.z),new THREE.Vector3(-b.right.x,0,-b.right.z));
    assert.deepEqual(view.pickDoor(opened,true),{id,held:false,open:true,requested:false,tooFar:false});
    doors.apply({sequence:6,changes:[{id,open:false,held:false}]});
    doors.update(.05,at(b,-.48,doorPivotZ(b)-1.22));
    assert.equal(doors.state(id).t,1,'observer next to the open tip');
    doors.update(2,o);
    assert.equal(doors.state(id).t,1,'camera paused at threshold');
    doors.update(1,at(b,0,1.35));
    assert.equal(doors.state(id).t,0);
  }finally{view.dispose();}
});
test('walking clicks use horizontal reach to the visible panel while orbit and shop holds stay unrestricted',()=>{
  const view=makeBuildingView(buildings,undefined,undefined,{themeManaged:true});
  try{
    for(const b of buildings){
      const {id}=b.door,shop=b.kind==='shop',pivot=doorPivotZ(b);
      for(const dir of [-1,1]){
        const far=ray(b,.1,pivot-dir*(DOOR_REACH+.1),dir);
        const near=ray(b,.1,pivot-dir*DOOR_REACH,dir);
        near.direction.y=-.52;near.direction.normalize(); // aim low, beyond 1.5 m in 3-D
        assert.equal(view.pickDoor(far,true).tooFar,!shop);
        assert.equal(view.pickDoor(far,false).tooFar,false);
        assert.equal(view.pickDoor(near,true).tooFar,false);
      }
      view.doors.snapshot({sequence:1,open:[id],held:[]});
      const z=pivot+(shop?1:-1)*.45,o=at(b,0,z);
      const opened=new THREE.Ray(new THREE.Vector3(o.x,1.2,o.z),new THREE.Vector3(-b.right.x,0,-b.right.z));
      assert.equal(view.pickDoor(opened,true).requested,shop,'a shop opened by a Sim can still be held open');
      if(shop){
        view.doors.snapshot({sequence:2,open:[id],held:[id]});
        assert.equal(view.pickDoor(opened,true).requested,false);
      }
      view.doors.snapshot({sequence:3,open:[],held:[]});
    }
  }finally{view.dispose();}
});
test('a swing pauses before reaching the observer and allows a clear retreat',()=>{
  const doors=makeDoorView(buildings);
  try{
    for(const b of buildings){
      const {id}=b.door,pivot=doorPivotZ(b),dir=b.kind==='shop'?1:-1;
      doors.snapshot({sequence:0,open:[],held:[]});
      doors.apply({sequence:1,changes:[{id,open:true,held:false}]});
      const near=at(b,-.27,pivot+dir*.48),far=at(b,-.27,pivot+dir*Math.max(DOOR_REACH,b.door.width/b.door.leaves+WALK_RADIUS+.1));
      doors.update(.03,near);
      assert.equal(doors.obstructed,true);
      assert.equal(doors.state(id).t,0);
      assert.equal(doors.blocked(near.x,near.z,far.x,far.z,WALK_RADIUS),false);
      doors.update(1,far);
      assert.equal(doors.obstructed,false);
      assert.equal(doors.state(id).t,1);
    }
  }finally{doors.dispose();}
});
test('walkers and sprinters need a click for houses and can walk straight through all shops in either direction',()=>{
  const doors=makeDoorView(buildings);
  const space=createWalkSpace(world.bounds,buildings.flatMap(b=>b.walls),WALK_RADIUS,doors);
  try{
    for(const b of buildings)for(const sprint of [false,true])for(const dir of [1,-1]){
      doors.snapshot({sequence:0,open:[],held:[]});
      const {id}=b.door,pivot=doorPivotZ(b),home=b.kind==='home';
      const pt=at(b,0,home?pivot-dir*DOOR_REACH:dir>0?-1.05:2.85);
      const camera=createWalkCamera(space,pt,{x:b.front.x*dir,z:b.front.z*dir});
      const depth=()=>{const p=camera.pose();return (p.x-b.door.center.x)*b.front.x+(p.z-b.door.center.z)*b.front.z;};
      const keys=new Set(sprint?['w','shift']:['w']),dt=sprint?.1:1/60;
      const step=()=>{
        camera.move(keys,dt);
        const pose=camera.pose();
        doors.update(dt,pose);
        assert.ok(space.clear(pose.x,pose.z),b.recipe+' '+dir+' '+depth());
      };
      const s=doors.state(id);
      if(home){
        for(let i=0;i<1/dt;i++)step();
        assert.equal(s.t,0);
        assert.ok((depth()-pivot)*dir<0,'closed door stops the observer');
        const hit=doors.pick(ray(b,0,depth(),dir),[],true);
        assert.equal(hit.tooFar,false);
        doors.apply({sequence:1,changes:[{id,open:hit.requested,held:false}]});
        doors.update(.5,camera.pose());
        if(dir>0){
          assert.equal(doors.obstructed,true);
          // A click right against the inside face remains effective when
          // the observer steps back out of the swing.
          for(let i=0;i<100&&doors.obstructed;i++){
            camera.move(new Set(['s']),.05);
            doors.update(.05,camera.pose());
          }
          doors.update(.5,camera.pose());
        }
        assert.equal(s.t,1,b.recipe+' '+dir+' '+depth());
      }
      for(let i=0;i<200&&dir*depth()<(dir>0?1.4:.75);i++)step();
      assert.ok(dir*depth()>=.75,b.recipe+' '+dir+' '+depth());
      assert.equal(s.held,false);
      assert.equal(s.open,home);
      doors.update(1,at(b,0,2.5));
      assert.equal(s.t,Number(home));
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
    const [wood,frame,glass]=view.doors.meshes,offsets={home:0,shop:0};
    let sequence=0;
    for(const {kind,door:{id,center,leaves}} of buildings){
      const leaf=kind==='shop'?frame:wood,offset=offsets[kind];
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
      if(kind==='shop'){
        const pane=actors.group.children.find(m=>m.geometry===glass.geometry);
        assert.equal(pane.count,leaves);
        assert.deepEqual(pane.instanceMatrix.array,proxy.instanceMatrix.array);
      }
      offsets[kind]+=length;
      actors.end();tiles.end();assert.ok(leaf.castShadow);
    }
  }finally{actors.dispose();tiles.dispose();view.dispose();dummy.dispose();dummy.material.dispose();dummy.geometry.dispose();}
});

test('backyard doors use the rear room light, inward swing and first-person click clearance',()=>{
  const w=compileWorld(generateWorld({seed:42,layout:'streets',size:500,irregularRoads:true,curvedRoads:true,mediumHomes:4}));
  const homes=w.streetGeometry.buildings,view=makeBuildingView(homes,undefined,undefined,{themeManaged:true});
  const {doors}=view,space=createWalkSpace(w.bounds,homes.flatMap(b=>b.walls),WALK_RADIUS,doors,homes);
  try{
    assert.equal(doors.meshes.length,1);
    const [mesh]=doors.meshes;
    assert.equal(mesh.count,8);
    view.realShadows(true);
    assert.ok(mesh.castShadow&&mesh.receiveShadow);
    for(const [i,b] of homes.entries()){
      const [,rear]=exteriorDoorFrames(b),{id}=b.rearDoor,recipe=BUILDING_CATALOG[b.recipe];
      const zone=view.lighting.zoneAt(b,recipe.rearDoor.x,recipe.rearDoor.z+.1);
      assert.ok(zone>0);
      assert.equal(mesh.geometry.attributes.lightZone.getX(2*i+1),-zone);
      const inside=at(rear,0,-1.85),outside=at(rear,0,.75);
      doors.snapshot({sequence:0,open:[b.door.id],held:[]});
      assert.equal(space.clear(inside.x,inside.z,outside.x,outside.z),false);
      for(const dir of [1,-1]){
        const near=ray(rear,0,doorPivotZ(rear)-dir*1.35,dir);
        const far=ray(rear,0,doorPivotZ(rear)-dir*1.65,dir);
        assert.deepEqual(view.pickDoor(near,true),{id,open:false,held:false,requested:true,tooFar:false});
        assert.equal(view.pickDoor(far,true)?.tooFar,true);
      }
      doors.apply({sequence:1,changes:[{id,open:true,held:false}]});
      doors.update(1,at(rear,0,-.63));
      assert.ok(doors.obstructed);
      doors.update(1,inside);
      assert.equal(doors.state(id).t,1);
      assert.equal(doors.state(b.door.id).t,1);
      assert.ok(space.clear(inside.x,inside.z,outside.x,outside.z),b.recipe);
      const tip=at(rear,-.55,doorPivotZ(rear)-1.04);
      assert.ok(doors.blocked(tip.x,tip.z,tip.x,tip.z,WALK_RADIUS));
      doors.apply({sequence:2,changes:[{id,open:false,held:false}]});
      doors.update(1,outside);
      assert.equal(doors.state(id).t,0);
      assert.equal(doors.state(b.door.id).t,1);
    }
  }finally{view.dispose();}
});
