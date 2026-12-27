import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateWorld} from '../src/shared/world.js';
import {makeStreetView,makeGroundLightWashes} from '../src/client/street-view.js';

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
  assert.equal(pool.visible,true);assert.equal(dots.visible,true);
  // Nearby unassigned lights do not fade out: only actual slot coverage
  // changes the matching source's vertices and an eviction restores them.
  const [a,b]=view.lightSources;assert.equal(a.range,15);
  const ra=view.groundWashes.ranges.get(a.id),rb=view.groundWashes.ranges.get(b.id),weights=pool.geometry.getAttribute('residualLight');
  const check=(r,w)=>assert.ok(weights.array.slice(r.start,r.start+r.count).every(v=>v===w));
  assert.ok(ra.count&&rb.count);check(ra,1);check(rb,1);
  view.setCoverage(new Map([[a.id,.5]]));check(ra,.5);check(rb,1);
  view.setCoverage(new Map([[b.id,1]]));check(ra,1);check(rb,0);
  view.setCoverage(new Map());check(ra,1);check(rb,1);
  assert.doesNotMatch(pool.material.vertexShader,/cameraPosition/);assert.match(pool.material.fragmentShader,/0.15\+0.85\*residual/);view.night(false);
  assert.equal(pool.visible,false);assert.equal(dots.visible,false);
  const debug=meshes.filter(m=>m.isLineSegments);assert.equal(debug.length,2);assert.ok(debug.every(m=>!m.visible));view.debug(true,true);assert.ok(debug.every(m=>m.visible));view.debug(false,false);
  const scene=new THREE.Scene();scene.add(view.group);view.dispose();assert.equal(scene.children.length,0);
});


test('one terrain-draped exterior wash follows different ground elevations and retains source coverage',()=>{
  const part=(minX,maxX,y)=>({points:[{x:minX,z:-3},{x:maxX,z:-3},{x:maxX,z:3},{x:minX,z:3}],plane:{x:0,z:0,y,dx:0,dz:0}});
  const relief={clipRect:()=>[part(-3,0,.15),part(0,3,.20)]};
  const w=makeGroundLightWashes([{id:'window',x:0,z:0,nx:0,nz:1,width:6,depth:6,color:[.2,.1,.05]}],relief,{baseY:.1});
  try{
    const r=w.ranges.get('window'),g=w.mesh.geometry,p=g.attributes.position,residual=g.attributes.residualLight;
    assert.equal(r.count,8);assert.equal(g.index.count,12);
    assert.ok(Math.abs(p.getY(0)-.062)<1e-6);assert.ok(Math.abs(p.getY(4)-.112)<1e-6);
    w.setCoverage(new Map([['window',.5]]));assert.ok(residual.array.every(x=>x===.5));
    w.setCoverage(new Map());assert.ok(residual.array.every(x=>x===1));
    w.setColor('window',[0,0,0]);assert.ok(g.attributes.washColor.array.every(x=>x===0));
  }finally{w.mesh.geometry.dispose();w.mesh.material.dispose();}
});
