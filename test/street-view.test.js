import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateWorld} from '../src/shared/world.js';
import {makeStreetView} from '../src/client/street-view.js';

test('street render groups batch static geometry, share one atlas, toggle night and dispose',async()=>{
  const w=generateWorld({layout:'streets'}),texture=new THREE.Texture(),tiles=new Map();
  for(const id of ['grass','asphalt','sidewalk-brick','sidewalk-concrete','curb-concrete'])tiles.set(id,{region:new THREE.Vector4(0,0,.4,.4),metres:new THREE.Vector2(1.6,1.6),pixels:new THREE.Vector2(256,256),mean:new THREE.Vector3(.3,.3,.3)});
  let status;
  const view=makeStreetView(w,s=>status=s,async()=>({texture,tiles,padding:16}));
  await new Promise(r=>setImmediate(r));
  assert.equal(status,'loaded');
  const meshes=view.group.children;
  assert.equal(meshes.length,17);
  const textured=meshes.filter(m=>m.material.map===texture);assert.equal(textured.length,5);
  for(const m of textured){
    const shader={uniforms:{},fragmentShader:'#include <map_fragment>'};m.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/textureGrad/);assert.ok(shader.uniforms.tileRegion);
    assert.ok(m.geometry.attributes.uv.count>0);
  }
  const batches=meshes.filter(m=>m.isInstancedMesh);assert.equal(batches.length,3);
  assert.ok(batches.every(m=>m.count===view.compiled.lamps.length));
  const pool=meshes.find(m=>m.material.name==='lamp-pools'),dots=meshes.find(m=>m.isPoints);
  assert.ok(pool.geometry.attributes.position.count>0);
  assert.equal(pool.isInstancedMesh,undefined);
  assert.equal(pool.visible,false);assert.equal(dots.visible,false);view.night(true);
  assert.equal(pool.visible,true);assert.equal(dots.visible,true);view.night(false);
  assert.equal(pool.visible,false);assert.equal(dots.visible,false);
  const debug=meshes.filter(m=>m.isLineSegments);assert.equal(debug.length,2);assert.ok(debug.every(m=>!m.visible));view.debug(true,true);assert.ok(debug.every(m=>m.visible));view.debug(false,false);
  const scene=new THREE.Scene();scene.add(view.group);view.dispose();assert.equal(scene.children.length,0);
});
