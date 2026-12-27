import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeBeamGeometry,BEAM_BASE,BEAM_SPREAD} from '../src/client/beam-geometry.js';
import {lampLayout} from '../src/client/vehicle-lamps.js';
import {VEHICLE_PROFILES} from '../src/shared/mobility.js';
import {oriented} from '../src/shared/planar.js';

const eye=new THREE.Vector3(0,1.6,0),focus=new THREE.Vector3();
const settings={mode:'full',obstruction:true,range:30,brightness:1};
const car=lampLayout(1);
const pose=(id,x=0,z=0,heading=0,type=1,power=1)=>({id,x,z,heading,type,power});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,a+' ≠ '+b);
function tips(geometry){
  const values=[[],[]],{beam}=geometry.attributes;
  for(let side=0;side<2;side++){
    const indices=geometry.drawRange.count/2,base=geometry.index.getX(side*indices);
    for(let i=0;i<=indices/6;i++)values[side].push(beam.getW(base+i*2+1));
  }
  return values;
}

test('both headlights start at their lenses, sweep with the pose and fade smoothly around the viewer or target',()=>{
  const m=makeBeamGeometry([],1),g=m.geometry;
  assert.equal(m.stats().projectedBeams,0);
  const {beam,position,axis}=g.attributes;
  const p=pose(1,3,4,Math.PI/2);
  m.update([p],eye,focus,settings);
  const rays=g.drawRange.count/12+1;
  near(position.getX(0),3+car.halfGap+BEAM_BASE);near(position.getZ(0),4+car.front);
  near(position.getX(1),3+car.halfGap+BEAM_BASE+BEAM_SPREAD*30);
  near(position.getZ(1),4+car.front+30);
  near(position.getX(2*rays),3-car.halfGap+BEAM_BASE);
  near(axis.getX(1),0);near(axis.getY(1),1);near(beam.getZ(1),1);
  assert.equal(m.stats().beamTriangles,g.drawRange.count/3);
  assert.equal(m.stats().beamUploadBytes,beam.data.updateRanges[0].count*4);
  // From a high orbit looking at the vehicle the road is still lit.
  const high=new THREE.Vector3(0,220,0);
  for(const [distance,power] of [[60,1],[80,.5],[99,.0018625]]){
    m.update([pose(2,distance-car.front,0,0,1,.5)],high,focus,settings);
    near(beam.getZ(1),power*.5);
  }
  m.update([pose(2,97)],high,focus,settings);
  assert.equal(g.drawRange.count,0);
  m.update([pose(2,97)],new THREE.Vector3(97,2,0),focus,settings);
  assert.ok(g.drawRange.count>0);
  for(const mode of ['off','fixtures']){
    m.update([p],eye,focus,{...settings,mode});
    assert.equal(g.drawRange.count,0);assert.equal(m.stats().projectedVehicles,0);
  }
  m.update([pose(1,0,0,0,2,0)],eye,focus,settings);
  assert.equal(g.drawRange.count,0);assert.equal(m.stats().beamUploadBytes,0);
  m.dispose();
});

test('an unlit queued vehicle clips each beam individually, with side spill and immediate clearing',()=>{
  const m=makeBeamGeometry([],3),p=pose(1),q=pose(2,car.front+.9+1,0,0,1,0),far=pose(3,12,0,0,1,0);
  m.update([p,far,q],eye,focus,settings);
  assert.equal(m.stats().projectedVehicles,1);assert.equal(m.stats().blockedBeams,2);
  for(const rays of tips(m.geometry)){
    near(rays[(rays.length-1)/2],1+.24);
    assert.ok(rays.some(end=>end>2),'outside rays can pass the rear corner');
  }
  q.z=1.7;
  m.update([p,q],eye,focus,settings);
  const [left,right]=tips(m.geometry);
  assert.equal(m.stats().blockedBeams,1);
  assert.ok(left.every(d=>d===30));assert.ok(right.some(d=>d<2));
  for(const [poses,obstruction] of [[[p,q],false],[[p],true],[[p,pose(2,-8,0,0,1,0)],true]]){
    m.update(poses,eye,focus,{...settings,obstruction,range:50});
    assert.ok(tips(m.geometry).flat().every(d=>d===50));
  }
  m.dispose();
});

test('a perpendicular bus blocks both beams in the same place at any heading and across cell boundaries',()=>{
  const m=makeBeamGeometry([],2);
  for(const angle of [0,Math.PI/2,Math.PI,-.91,2.43]){
    const x=-12.1,z=-11.92,dx=Math.cos(angle),dz=Math.sin(angle);
    const p=pose(1,x,z,angle),d=car.front+8+VEHICLE_PROFILES.bus.width*.5;
    const q=pose(2,x+dx*d+dz*1.5,z+dz*d-dx*1.5,angle+Math.PI/2,2,0);
    m.update([p,q],eye,focus,settings);
    for(const rays of tips(m.geometry))near(rays[(rays.length-1)/2],8+.24);
    assert.equal(m.stats().beamCandidates,1);
  }
  m.dispose();
});

test('axis-aligned and diagonal building shells catch the light at the facade and persist across moving traffic updates',()=>{
  for(const angle of [0,.372,Math.PI/2]){
    const dx=Math.cos(angle),dz=Math.sin(angle),d=car.front+11;
    const bounds=oriented({x:dx*d,z:dz*d},{x:dx,z:dz},{x:-dz,z:dx},{minX:0,maxX:10,minZ:-4,maxZ:4});
    const m=makeBeamGeometry([{bounds}],2),p=pose(1,0,0,angle);
    for(const vehicles of [[p],[p,pose(2,dx*7,dz*7,angle,1,0)],[p]]){
      m.update(vehicles,eye,focus,settings);
      const limit=vehicles.length===2?7-car.front-VEHICLE_PROFILES.car.rear+.24:11+.36;
      for(const rays of tips(m.geometry))near(rays[(rays.length-1)/2],limit);
    }
    m.dispose();
  }
});

test('the stress fleet fits a single reusable draw and queries nearby blockers only',()=>{
  const m=makeBeamGeometry(),g=m.geometry,index=g.index;
  const vehicles=Array.from({length:2000},(_,i)=>pose(i+1,(i%50-25)*2,(Math.floor(i/50)-20)*3));
  m.update(vehicles,eye,focus,settings);
  assert.equal(m.stats().projectedBeams,4000);assert.equal(g.drawRange.count,index.count);
  assert.ok(m.stats().beamCandidates<vehicles.length*100);
  assert.equal(index.getX(index.count-1),g.attributes.position.count-1);
  m.update([vehicles[0]],eye,focus,settings);
  assert.equal(g.index,index);assert.equal(m.stats().projectedBeams,2);
  assert.ok(m.stats().beamUploadBytes<m.stats().beamBytes/1000);
  m.dispose();
});
