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
  // Detail fades control the direct component. Keep the small diffuse
  // bounce invariant across every handover.
  const [a,b]=view.lightSources;assert.equal(a.range,15);
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
  textured[0].material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/getSpotAttenuation/);
  assert.match(shader.fragmentShader,/groundIrradiance\(geometryNormal\)/);
  assert.match(shader.fragmentShader,/textureGrad/);
  assert.match(pool.material.fragmentShader,/strength\*0.15/);
  view.setCoverage(new Map());
  const lights=shader.uniforms.groundLamps.value.image.data;
  const check=(x,y)=>{assert.equal(lights[0],84*x);assert.equal(lights[12],84*y);};
  check(1,1);
  view.setCoverage(new Map([[a.id,.5]]));check(.5,1);
  view.setCoverage(new Map([[b.id,1]]));check(1,0);
  view.setCoverage(new Map());check(1,1);
  view.night(false);view.setCoverage(new Map());check(0,0);
  assert.equal(pool.visible,false);assert.equal(dots.visible,false);
  const debug=meshes.filter(m=>m.isLineSegments);assert.equal(debug.length,2);assert.ok(debug.every(m=>!m.visible));view.debug(true,true);assert.ok(debug.every(m=>m.visible));view.debug(false,false);
  const scene=new THREE.Scene();scene.add(view.group);view.dispose();assert.equal(scene.children.length,0);
});


test('constant exterior bounce follows different ground elevations and reflects powered state',()=>{
  const part=(minX,maxX,y)=>({points:[{x:minX,z:-3},{x:maxX,z:-3},{x:maxX,z:3},{x:minX,z:3}],plane:{x:0,z:0,y,dx:0,dz:0}});
  const relief={clipRect:()=>[part(-3,0,.15),part(0,3,.20)]};
  const w=makeGroundLightWashes([{id:'window',x:0,z:0,nx:0,nz:1,width:6,depth:6,color:[.2,.1,.05]}],relief,{baseY:.1});
  try{
    const r=w.ranges.get('window'),g=w.mesh.geometry,p=g.attributes.position;
    assert.equal(r.count,8);assert.equal(g.index.count,12);
    assert.ok(Math.abs(p.getY(0)-.062)<1e-6);assert.ok(Math.abs(p.getY(4)-.112)<1e-6);
    assert.ok(g.attributes.washColor.getX(r.start)>0);
    w.setColor('window',[0,0,0]);assert.ok(g.attributes.washColor.array.every(x=>x===0));
  }finally{w.mesh.geometry.dispose();w.mesh.material.dispose();}
});
