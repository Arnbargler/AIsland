import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeSnapshot,decodeSnapshot,readPose,readVehiclePose,HEADER,STRIDE,VEHICLE_STRIDE,TALL_VERSION} from '../src/shared/protocol.js';

function simulation(elevations,seats=[]){
  const id=elevations.map((_,i)=>i+100),zeros=elevations.map(()=>0);
  return {world:{definition:{revision:1}},config:{hz:60,publishHz:30},tick:0,count:id.length,
    maxStoreys:8,id,x:zeros,z:zeros,heading:zeros,grid:{elevation:i=>elevations[i]},
    activities:{seated:new Set(seats.map(i=>id[i]))},slots:new Map(id.map((v,i)=>[v,i])),
    traffic:{vehicles:[{id:23,pose:{x:12,z:9,dx:1,dz:0},type:1,speed:0}]}};
}

test('tall snapshots preserve landings, vehicle positions and sparse seating up to 655.35 m',()=>{
  const elevations=[0,2.85,5.7,8.55,11.4,14.25,17.1,19.95,285,655.35,1.234];
  const k=simulation(elevations,[10,4]);
  const packet=encodeSnapshot(k,1);
  const offset=HEADER+k.count*STRIDE+VEHICLE_STRIDE;
  assert.equal(new DataView(packet).getUint16(4,true),TALL_VERSION);
  assert.equal(packet.byteLength,offset+k.count*2+4);
  assert.equal(new DataView(packet).getUint16(offset+7*2,true),1995);
  const frame=decodeSnapshot(packet);
  for(let i=0;i<elevations.length;i++){
    const pose=readPose(frame,i);
    assert.equal(pose.id,k.id[i]);
    assert.equal(!!pose.seated,k.activities.seated.has(k.id[i]));
    assert.ok(Math.abs(pose.elevation-elevations[i])<=.005);
  }
  assert.deepEqual(readVehiclePose(frame,0),{id:23,x:12,z:9,heading:0,type:1,stopped:true});
  k.activities.seated.clear();
  const standing=decodeSnapshot(encodeSnapshot(k,2));
  assert.equal(standing.seated,undefined);
  assert.equal(standing.bytes,packet.byteLength-4);
  assert.equal(readPose(standing,7).elevation,19.95);
});

test('tall snapshots reject overflow, damaged height blocks and invalid seated indices',()=>{
  for(const h of [-.01,655.36,NaN,Infinity])
    assert.throws(()=>encodeSnapshot(simulation([h]),1),/elevation outside/);
  const packet=encodeSnapshot(simulation([0,19.95],[0,1]),1);
  assert.throws(()=>decodeSnapshot(packet.slice(0,-1)),/Invalid snapshot/);
  for(const slot of [0,2]){
    new DataView(packet).setUint16(packet.byteLength-2,slot,true);
    assert.throws(()=>decodeSnapshot(packet),/Invalid seated walker/);
  }
});
