import test from 'node:test';
import assert from 'node:assert/strict';
import {createWalkSpace,createWalkCamera,createWalkMouseLook,WALK_EYE_HEIGHT,WALK_RADIUS} from '../src/client/walk-camera.js';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
const bounds={minX:-20,maxX:20,minZ:-20,maxZ:20},block={minX:-1,maxX:1,minZ:-1,maxZ:1};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' != '+b);
test('drop retains ground projection, clamps map edges and finds clear ground when camera is above a collider',()=>{
  const s=createWalkSpace(bounds,[block]);
  assert.deepEqual(s.drop(10,10),{x:10,z:10});
  assert.deepEqual(s.drop(100,-100),{x:20-WALK_RADIUS,z:-20+WALK_RADIUS});
  const p=s.drop(0,0);assert.ok(s.clear(p.x,p.z));assert.ok(Math.hypot(p.x,p.z)<1.6);
  assert.equal(createWalkSpace(bounds,[bounds]).drop(0,0),null);
});
test('swept walk cannot tunnel, slides along walls and never leaves the map',()=>{
  const s=createWalkSpace(bounds,[block]);
  assert.equal(s.clear(-4,0,4,0),false);
  const a=s.step(-4,0,8,0);assert.ok(a.x<-1-WALK_RADIUS&&a.x>-1.25);close(a.z,0);
  const b=s.step(a.x,a.z,1,2);assert.ok(b.z>1);assert.ok(s.clear(b.x,b.z));
  const c=s.step(19,19,10,10);assert.ok(c.x<=20-WALK_RADIUS&&c.z<=20-WALK_RADIUS);
});
test('walk speed is time-based, normalized, independent of pitch, and running faster',()=>{
  const s=createWalkSpace(bounds,[]),p={x:0,z:0},d={x:0,z:-1},keys=new Set(['w','d']);
  const a=createWalkCamera(s,p,d),b=createWalkCamera(s,p,d);
  for(let i=0;i<60;i++)a.move(keys,1/60);
  b.look(0,-300);for(let i=0;i<20;i++)b.move(keys,.05);
  close(Math.hypot(a.pose().x,a.pose().z),1.8);close(a.pose().x,b.pose().x);close(a.pose().z,b.pose().z);close(a.pose().y,WALK_EYE_HEIGHT);
  assert.ok(b.pose().dy>.8);assert.ok(a.pose().dy===0);
  const c=createWalkCamera(s,p,d);c.look(Math.PI/2/.004,0);for(let i=0;i<10;i++)c.move(new Set(['w','shift']),.1);
  close(c.pose().x,4.5);close(c.pose().z,0);
});
test('actual four-orientation home doorway walks respect compiled furniture and walls',()=>{
  const w=compileWorld(generateWorld({...DEFAULT_CONFIG,layout:'streets',homes:24,shops:4,cars:0,buses:0,count:4}));
  const bs=w.streetGeometry.buildings,s=createWalkSpace(w.bounds,bs.flatMap(b=>b.walls)),orientations=new Set();
  for(const b of bs.filter(b=>b.kind==='home')){
    orientations.add(b.front.x+':'+b.front.z);
    const a=b.navigation.outside,d=b.navigation.inside;
    assert.ok(s.clear(a.x,a.z,d.x,d.z),b.id+' doorway');
    const forward={x:-b.front.x,z:-b.front.z},c=createWalkCamera(s,a,forward);
    for(let t=Math.hypot(d.x-a.x,d.z-a.z)/1.8;t>0;t-=.1)c.move(new Set(['w']),Math.min(.1,t));
    assert.ok(Math.hypot(c.pose().x-d.x,c.pose().z-d.z)<.001);
    for(const f of b.furniture)assert.equal(s.clear((f.bounds.minX+f.bounds.maxX)/2,(f.bounds.minZ+f.bounds.maxZ)/2),false);
  }
  assert.equal(orientations.size,4);
});

test('first-person pointer lock follows mouse without button, releases on Esc, can recapture, rejects stale success and falls back',async()=>{
  const listeners=new Map(),changes=[],deltas=[];
  const doc={pointerLockElement:null,addEventListener(name,fn){listeners.set(name,fn);},
    exitPointerLock(){this.pointerLockElement=null;emit('pointerlockchange');}};
  const emit=(name,event={})=>listeners.get(name)?.(event);
  let requests=0;
  const viewport={requestPointerLock(){requests++;}};
  const look=createWalkMouseLook(doc,viewport,{onChange:mode=>changes.push(mode),onLook:(...d)=>deltas.push(d)});
  const acquired=()=>{doc.pointerLockElement=viewport;emit('pointerlockchange');};
  look.capture();assert.equal(look.mode(),'requesting');
  look.capture();assert.equal(requests,1);acquired();assert.equal(look.mode(),'locked');
  emit('mousemove',{movementX:14,movementY:-3,buttons:0});assert.deepEqual(deltas,[[14,-3]]);
  doc.exitPointerLock();assert.equal(look.mode(),'idle');assert.equal(look.locked(),false);
  emit('mousemove',{movementX:6,movementY:0});assert.equal(deltas.length,1);
  look.capture();acquired();assert.ok(look.locked());look.release();assert.equal(look.mode(),'idle');
  look.capture();look.release();acquired();assert.equal(doc.pointerLockElement,null);
  viewport.requestPointerLock=()=>Promise.reject(Error('capture denied'));
  look.capture();await Promise.resolve();assert.equal(look.mode(),'fallback');
  look.release();delete viewport.requestPointerLock;look.capture();assert.equal(look.mode(),'fallback');
  assert.ok(changes.includes('locked')&&changes.includes('idle'));
});
