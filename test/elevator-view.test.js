import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {SURFACE_HEIGHT} from '../src/shared/surface-relief.js';
import {STOREY_HEIGHT as H} from '../src/shared/storeys.js';
import {createWalkSpace,createWalkCamera,WALK_EYE_HEIGHT} from '../src/client/walk-camera.js';
import {makeElevatorView} from '../src/client/elevator-view.js';
import {controls} from '../src/client/elevator-mesh.js';

const world=compileWorld(generateWorld({layout:'streets',size:500,irregularRoads:true,curvedRoads:true,mediumApartments:2}));
const buildings=world.streetGeometry.buildings;
function setup(b){
  const commands=[],e=b.elevator,level=e.storeys-1;
  const view=makeElevatorView(buildings,c=>commands.push(c));
  const space=createWalkSpace(world.bounds,buildings.flatMap(b=>b.walls),undefined,null,buildings,view);
  const ground=()=>SURFACE_HEIGHT.floor;
  const point=(x,y,z,floor=0)=>new THREE.Vector3(e.center.x+e.right.x*x+e.front.x*z,
    ground()+floor*H+y,e.center.z+e.right.z*x+e.front.z*z);
  const inside=point(0,0,-1.2),hall=point(0,0,1.5);
  const walk=createWalkCamera(space,hall,new THREE.Vector3(-e.front.x,0,-e.front.z),ground);
  function tick(dt=.1,key){
    view.update(dt,walk,walk.pose());
    walk.move(new Set(key?[key]:[]),dt);
  }
  function travel(key,n){for(let j=0;j<n;j++)tick(.1,key);}
  function click(panel){
    const {x,y,z}=walk.pose(),origin=new THREE.Vector3(x,y,z);
    return view.click(new THREE.Ray(origin,panel.clone().sub(origin).normalize()),walk,space.level);
  }
  function state(phase,floor=0,duration=0,target=level){
    view.apply([{building:b.id,phase,level:floor,target,duration,remaining:duration,calls:[target]}]);
    tick(0);
  }
  return {commands,e,view,space,point,walk,tick,click,travel,state,hall,inside,level};
}

test('clickable hall and cabin panels, protected transfer to the top storey and physical exit on both towers',()=>{
  assert.deepEqual(buildings.map(b=>b.storeys).sort(),[7,8]);
  for(const b of buildings){
    const {commands,e,view,space,point,walk,tick,click,travel,state,hall,inside,level}=setup(b);
    const through=()=>space.clear(hall.x,hall.z,inside.x,inside.z);
    const panel=controls(e);
    try{
      state('closed');assert.ok(!through());
      assert.ok(click(point(panel.callX,panel.callY,.018)));
      assert.deepEqual(commands.pop(),{building:b.id,level:0,action:'call'});
      state('opening',0,.55);
      tick(.06);assert.ok(!through());
      tick(.45);assert.ok(through());
      state('open');
      travel('w',15);
      const p=walk.pose();
      assert.ok(Math.hypot(p.x-inside.x,p.z-inside.z)<.001);
      for(const button of panel.buttons){
        assert.ok(click(point(button.x,button.y,panel.panelZ)));
        assert.deepEqual(commands.pop(),{building:b.id,level:button.level,action:'ride'});
      }
      state('closing',0,.55);tick(.55);assert.ok(!through());
      state('moving',0,level);
      for(let t=0;t<level;t++){
        tick(1);assert.equal(space.level,0);assert.equal(walk.pose().y,p.y);
      }
      state('opening',level,.55);
      assert.equal(space.level,level);assert.ok(!through());
      assert.deepEqual(walk.pose(),{...p,y:SURFACE_HEIGHT.floor+level*H+WALK_EYE_HEIGHT});
      state('open',level);assert.ok(through());
      travel('s',15);
      assert.ok(Math.hypot(hall.x-walk.pose().x,hall.z-walk.pose().z)<.001);
      state('closed',0);assert.equal(space.level,level);
      assert.ok(!through());
      // An orbit camera cannot drop into an empty shaft from a cutaway.
      const drop=space.drop(inside.x,inside.z,level);
      assert.equal(view.cabinLevel(drop.x,drop.z),undefined);
    }finally{view.dispose();}
  }
});

test('an observer in the threshold can step back as the doors close without boarding',()=>{
  const {view,space,travel,state,tick,walk,level}=setup(buildings[0]);
  try{
    state('open');travel('w',9);
    const p=walk.pose();
    state('closing',0,.55);tick(.55);
    assert.ok(space.clear(p.x,p.z));
    state('moving',0,level);tick(level);state('open',level);
    assert.ok(space.clear(p.x,p.z));
    travel('s',5);
    assert.equal(walk.level,0);
    assert.ok(Math.hypot(walk.pose().x-p.x,walk.pose().z-p.z)>.8);
  }finally{view.dispose();}
});

test('in-car floor indicator changes on each intermediate floor without touching the trims',()=>{
  const {view,e,state,tick,level}=setup(buildings[0]);
  try{
    state('moving',0,level);
    const {uv}=view.group.children[0].geometry.attributes;
    const before=uv.array.slice();
    tick(1);
    const first=uv.array.slice();
    tick(1);
    function changed(a,b){
      const indices=[];
      for(let i=0;i<a.length;i+=8)if(a[i]!==b[i]||a[i+1]!==b[i+1])indices.push(i);
      return indices;
    }
    const displays=changed(before,first);
    assert.equal(displays.length,e.storeys+1);
    assert.deepEqual(changed(first,uv.array),displays);
  }finally{view.dispose();}
});

test('elevator batches respect floor cutaways and restore complete geometry',()=>{
  const {view,level,e}=setup(buildings[0]),[mesh]=view.group.children;
  try{
    const state={building:e.building,level,target:level,phase:'open',calls:[],duration:0,remaining:0};
    view.snapshot([state]);view.update(0,null,null,0);
    const g=mesh.geometry;
    let last=0;
    for(let i=0;i<8;i++){
      view.update(0,null,null,i);
      assert.ok(g.drawRange.count>last);last=g.drawRange.count;
      for(let j=0;j<last;j++){
        assert.ok(g.attributes.position.getY(g.index.getX(j))<SURFACE_HEIGHT.floor+(i+1)*H);
      }
    }
    view.update(0,null,null,Infinity);
    assert.equal(g.drawRange.count,g.index.count);
    assert.ok(g.attributes.uv.array.every(Number.isFinite));
  }finally{view.dispose();}
});
