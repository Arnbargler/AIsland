import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {encodeSnapshot,decodeSnapshot,readPose,HEADER,STRIDE} from '../src/shared/protocol.js';
test('binary keyframe round trip and quantization error',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,count:20});k.step();
  const b=encodeSnapshot(k,1,1234),f=decodeSnapshot(b);
  assert.equal(b.byteLength,HEADER+20*STRIDE);assert.equal(f.tick,1);assert.equal(f.revision,1);assert.equal(f.captured,1234);
  for(let i=0;i<f.count;i++){const p=readPose(f,i);assert.equal(p.id,k.id[i]);assert.ok(Math.abs(p.x-k.x[i])<.0001);assert.ok(Math.abs(p.z-k.z[i])<.0001);}
  assert.throws(()=>decodeSnapshot(b.slice(0,-1)));
  const corrupt=b.slice(0);new DataView(corrupt).setUint32(0,0,true);assert.throws(()=>decodeSnapshot(corrupt));
});
