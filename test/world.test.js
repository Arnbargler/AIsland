import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,validateWorld,compileWorld,staticClear} from '../src/shared/world.js';
test('generated map round trip and compiled static geometry agree',()=>{
  const authored=generateWorld({seed:91,size:200});
  const round=JSON.parse(JSON.stringify(authored));
  assert.deepEqual(authored,round);assert.deepEqual(generateWorld({seed:91,size:200}),authored);
  assert.notDeepEqual(generateWorld({seed:92,size:200}),authored);
  const a=compileWorld(authored),b=compileWorld(round);
  assert.deepEqual(a.definition,b.definition);assert.deepEqual(a.next,b.next);
  assert.ok(Object.isFrozen(a.definition.obstacles[0]));
  const o=a.obstacles[0];
  assert.equal(staticClear(a,o.minX-2,(o.minZ+o.maxZ)/2,o.maxX+2,(o.minZ+o.maxZ)/2),false);
});
test('manual definition goes through same compiler and rejects invalid edits',()=>{
  const w={schemaVersion:1,id:'manual',revision:1,seed:0,bounds:{minX:-30,maxX:30,minZ:-30,maxZ:30},terrain:{type:'flat',y:0},
    obstacles:[{id:'a',minX:-2,maxX:2,minZ:-5,maxZ:5,height:2}]};
  assert.equal(compileWorld(w).corners.length,4);
  const bad=structuredClone(w);bad.obstacles.push({...bad.obstacles[0]});
  assert.throws(()=>validateWorld(bad),/duplicate/);
  bad.obstacles[1].id='b';assert.throws(()=>validateWorld(bad),/overlapping/);
  assert.throws(()=>validateWorld({...w,schemaVersion:99}),/version/);
  assert.throws(()=>validateWorld({...w,extra:1}),/fields/);
  assert.throws(()=>validateWorld({...w,bounds:{...w.bounds,maxX:Infinity}}),/bounds/);
});
