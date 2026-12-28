import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {encodeSnapshot,decodeSnapshot,readPose,readVehiclePose,STACKED_VERSION} from '../src/shared/protocol.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {hitsRect} from '../src/shared/world.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {transformPoint} from '../src/shared/buildings.js';
import {createWalkSpace} from '../src/client/walk-camera.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeShadowGeometry} from '../src/client/shadow-geometry.js';
import * as THREE from 'three';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:1,smallApartments:1,cars:0,buses:0};
test('a walker can take both flights to each studio, use its fixtures and return to the street',()=>{
  const k=new Kernel({...config,curvedRoads:true,irregularRoads:true});
  const g=k.world.streetGeometry,b=g.buildings[0],net=k.street.net;
  assert.equal(b.storeys,3);
  const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;
  const start=net.links.findIndex(l=>l.id===lot.id+':approach');
  k.walkLink[0]=start;k.grid.move(0,p.x,p.z);
  const controls=k.lighting.slots.get(b.id).filter(s=>s.device==='switch');
  assert.equal(controls.length,b.lighting.switches.length);
  for(const target of [...b.slots,...controls]){
    const key=target.id;
    for(const out of [false,true]){
      const q=out?p:target.position,before=k.arrivals;
      assert.ok(k.street.plan(0,q.x,q.z,out?start:target.link),key);
      let height=k.grid.elevation(0);
      for(let n=0;n<3000&&k.arrivals===before;n++){
        k.step();
        const link=net.links[k.walkLink[0]],next=k.grid.elevation(0);
        assert.ok(Math.abs(next-height)<.06,key+' height jump at '+link.id+' '+height+' to '+next);
        height=next;
        if(n%25===0){
          assert.ok(k.verify(),key);
          assert.ok(Math.abs(readPose(decodeSnapshot(encodeSnapshot(k,1)),0).elevation-next)<=.01251);
        }
        const wall=b.walls.find(w=>w.level===link.level&&hitsRect(k.prevX[0],k.prevZ[0],k.x[0],k.z[0],w,WALK_RADIUS));
        assert.equal(wall,undefined,key+' vs '+wall?.id+' at '+link.id);
      }
      assert.equal(k.arrivals,before+1,key+' at '+net.links[k.walkLink[0]].id);
      assert.equal(height,out?0:(target.level??0)*STOREY_HEIGHT,key);
      if(!out&&target.device==='switch'){
        assert.ok(k.lighting.setBySim(0,target.id,!k.lighting.circuits.get(target.circuit).on),key);
      }
    }
  }
});
test('the six residents reach their assigned beds and can pass opposing groups at the stair hall',()=>{
  const k=new Kernel({...config,count:6,hz:30,residents:true,pedestrianRecovery:true});
  const b=k.world.streetGeometry.buildings[0],net=k.street.net;
  const starts=Array.from({length:k.count},(_,i)=>({x:k.x[i],z:k.z[i],link:k.walkLink[i]}));
  const beds=starts.map((_,i)=>k.residents.bedSlots.get(k.residents.people.get(k.id[i]).home.slotId));
  // Keep each arrival in place until its next trip, without moving a Sim.
  k.street.choose=i=>{k.active[i]=0;return false;};
  function arrive(count){
    for(let n=0;n<10000&&k.arrivals<count;n++)k.step();
    assert.equal(k.arrivals,count);assert.ok(k.verify());
  }
  arrive(6);
  for(const [i,bed] of beds.entries()){
    assert.equal(k.grid.elevation(i),(bed.level??0)*STOREY_HEIGHT);
    assert.equal(k.walkLink[i],bed.link);
  }
  // Send one resident per floor to a spot on the nearest sidewalk.
  const node=net.points.findIndex(p=>p.id===b.lot+':walk'),port=net.points[node];
  const side=net.adj[node].find(j=>net.links[j].kind==='sidewalk'&&net.links[j].length>4);
  const l=net.links[side],end=net.points[l.a===node?l.b:l.a];
  const outside=new Set();
  for(const [i,bed] of beds.entries()){
    const level=bed.level??0;
    if(outside.has(level))continue;
    outside.add(level);
    const t=(4-level*1.25)/l.length;
    assert.ok(k.street.plan(i,port.x+(end.x-port.x)*t,port.z+(end.z-port.z)*t,side));
  }
  arrive(9);
  // Start three return trips and three departures simultaneously.
  for(const [i,bed] of beds.entries()){
    const p=net.links[k.walkLink[i]].kind==='sidewalk'?{...bed.position,link:bed.link}:starts[i];
    assert.ok(k.street.plan(i,p.x,p.z,p.link));
  }
  arrive(15);
  assert.equal(k.street.homeEntries,9);
  assert.equal(k.street.homeExits,6);
});

test('the first-person camera can climb both stacked runs, return and stay behind both guards',()=>{
  const k=new Kernel({...config,curvedRoads:true,irregularRoads:true});
  const b=k.world.streetGeometry.buildings[0];
  const space=createWalkSpace(k.world.bounds,b.walls,undefined,null,[b]);
  const q=(x,z)=>transformPoint(b,x,z);
  const base=q(3.21,-3.25),top=q(3.21,-9.75),back=q(1.9,-9.75),front=q(1.9,-3.25);
  assert.ok(space.drop(front.x,front.z,2));
  assert.equal(space.level,2);
  const out=q(2.4,2);
  assert.ok(space.drop(out.x,out.z,2));assert.equal(space.level,0);
  let p=space.drop(base.x,base.z);
  function walk(next){
    const dx=(next.x-p.x)/100,dz=(next.z-p.z)/100;
    for(let j=0;j<100;j++){
      const h=space.elevation;
      p=space.step(p.x,p.z,dx,dz);
      assert.ok(Math.abs(space.elevation-h)<.05);
    }
    assert.ok(Math.hypot(next.x-p.x,next.z-p.z)<1e-5);
  }
  assert.equal(space.clear(top.x,top.z,base.x,base.z),false);
  walk(top);assert.equal(space.level,1);assert.equal(space.elevation,STOREY_HEIGHT);
  walk(back);walk(front);walk(base);walk(top);
  assert.equal(space.level,2);assert.equal(space.elevation,2*STOREY_HEIGHT);
  assert.equal(space.clear(base.x,base.z,top.x,top.z),false);
  walk(base);assert.equal(space.level,1);walk(front);walk(back);walk(top);walk(base);
  assert.equal(space.level,0);assert.equal(space.elevation,0);
});
test('three overlapping occupants keep their own height, collisions and snapshot positions',()=>{
  const k=new Kernel({...config,count:3,cars:1});
  const net=k.street.net,b=k.world.streetGeometry.buildings[0];
  for(let i=0;i<3;i++){
    k.walkLink[i]=net.links.findIndex(l=>l.building===b.id&&!l.flight&&l.kind==='interior'&&(l.level??0)===i);
    assert.ok(k.walkLink[i]>=0);
    k.x[i]=b.origin.x;k.z[i]=b.origin.z;k.grid.move(i,k.x[i],k.z[i]);
  }
  const frame=decodeSnapshot(encodeSnapshot(k,1));
  assert.equal(frame.view.getUint16(4,true),STACKED_VERSION);
  for(let i=0;i<3;i++){
    assert.equal(readPose(frame,i).elevation,i*STOREY_HEIGHT);
    assert.ok(k.grid.clear(i,k.x[i],k.z[i],k.x[i],k.z[i],k.x,k.z,2*WALK_RADIUS));
  }
  assert.equal(readVehiclePose(frame,0).id,k.traffic.vehicles[0].id);
});

test('cutaway selection clips upper slabs, furniture, windows, fixtures, contact and depth tiles by floor',()=>{
  const k=new Kernel(config),g=k.world.streetGeometry,b=g.buildings[0];
  const view=makeBuildingView(g.buildings,undefined,undefined,{themeManaged:true});
  const shadow=makeShadowGeometry(view),sun=new THREE.DirectionalLight();
  const indices=meshes=>meshes.reduce((n,m)=>n+Math.min(m.geometry.drawRange.count,m.geometry.index.count)*(m.isInstancedMesh?m.count:1),0);
  try{
    view.realShadows(true);view.hideRoofs(true);
    assert.equal(view.windows.windows.size,b.windows.length);
    const eye=transformPoint(b,1.9,-6.5);
    assert.equal(view.lighting.containsInterior({...eye,y:2*STOREY_HEIGHT+1.65}),true);
    assert.equal(view.lighting.containsInterior({...eye,y:3*STOREY_HEIGHT+1.65}),false);
    let previous=0,contacts=0;
    for(let level=0;level<b.storeys;level++){
      view.showStoreysThrough(level);
      const sources=view.group.children.filter(m=>m.isMesh&&m.visible);
      const count=indices(sources);
      assert.ok(count>previous);previous=count;
      assert.ok(view.contactStats().triangles>contacts);contacts=view.contactStats().triangles;
      assert.equal(indices(view.windows.meshes),b.windows.filter(w=>(w.level??0)<=level).length*6);
      for(const f of b.furniture)for(const {mesh,index} of view.furnitureInstances.get(f.id)){
        assert.equal(index<mesh.count,(f.level??0)<=level);
      }
      const devices=new Map([...b.lighting.fixtures,...b.lighting.switches].map(d=>[d.id,d.level??0]));
      for(const mesh of view.lighting.group.children){
        const ids=mesh.userData.lightIds;if(!ids)continue;
        for(const [i,id] of ids.entries())assert.equal(i<mesh.count,devices.get(id)<=level,id);
      }
      shadow.begin([sun]);
      assert.ok(shadow.group.visible);
      assert.equal(indices(shadow.group.children),count);
      shadow.end();
    }
  }finally{shadow.dispose();view.dispose();}
});
