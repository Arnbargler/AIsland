import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeSunShadow,sunShadowWeight} from '../src/client/sun-shadow.js';
import {makeLightingView} from '../src/client/lighting-view.js';
import {atlasMaterial} from '../src/client/street-view.js';

const v=(x,y,z)=>new THREE.Vector3(x,y,z);
function setup(){
  const sun=new THREE.DirectionalLight(),view=makeSunShadow(sun),renderer={shadowMap:{}};
  const step=(...args)=>{
    renderer.shadowMap.needsUpdate=sun.shadow.needsUpdate=false;
    view.update(...args.slice(0,3),renderer,...args.slice(3));
    assert.equal(renderer.shadowMap.needsUpdate,sun.shadow.needsUpdate);
    if(sun.shadow.needsUpdate){
      sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
    }
    return sun.shadow.needsUpdate;
  };
  return {sun,view,step};
}
function compile(m){
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
  m.onBeforeCompile(shader);return shader;
}
const origin=v(0,0,0);

test('altitude and camera distance fade independently without changing sun brightness',()=>{
  const {sun,step,view}=setup();
  assert.equal(sunShadowWeight(v(0,75,0),origin),1);
  assert.equal(sunShadowWeight(v(0,87.5,0),origin),.5);
  assert.equal(sunShadowWeight(v(0,100,0),origin),0);
  assert.equal(sunShadowWeight(v(90,0,0),origin),1);
  assert.equal(sunShadowWeight(v(105,0,0),origin),.5);
  assert.equal(sunShadowWeight(v(120,0,0),origin),0);
  assert.equal(step(0,v(0,160,0),origin,true),false);
  assert.ok(step(1,v(0,87.5,0),origin,true));
  assert.equal(sun.shadow.intensity,.5);
  assert.equal(step(2,v(0,12,0),origin,true),false);
  assert.equal(sun.shadow.intensity,1);
  assert.equal(step(3,origin,origin,false,true,true),false);
  assert.equal(sun.shadow.intensity,0);
  assert.equal(sun.intensity,1);
  assert.ok(step(4,origin,origin,true));
  assert.deepEqual(view.stats(),{sunWeight:1,sunUpdates:2});
});

test('sun maps sleep while clean and service pending actor changes after the cooldown',()=>{
  const {step}=setup();
  assert.ok(step(0,origin,origin,true));
  assert.equal(step(1000,origin,origin,true),false);
  assert.ok(step(1001,origin,origin,true,false,true));
  assert.equal(step(1002,origin,origin,true,false,true),false);
  assert.equal(step(1250,origin,origin,true),false);
  assert.ok(step(1251,origin,origin,true));
  assert.ok(step(1252,origin,origin,true,true));
  assert.equal(step(1502,origin,origin,true),false);
});

test('sun edge follows continuous focus inside snapped map and static world texels stay aligned',()=>{
  const {sun,view,step}=setup(),m=new THREE.MeshLambertMaterial(),mesh=new THREE.Mesh(undefined,m);
  view.decorate(mesh);
  const center=compile(m).uniforms.islandSunFocus.value;
  let old;
  for(let i=-350;i<=350;i++){
    const focus=v(i*.13,1.65,i*.22);
    step(i+350,focus,focus,true);
    const uv=v(focus.x,0,focus.z).applyMatrix4(sun.shadow.matrix);
    assert.ok(Math.abs(center.x-uv.x)<1e-10&&Math.abs(center.y-uv.y)<1e-10);
    assert.ok(Math.max(Math.abs(uv.x-.5),Math.abs(uv.y-.5))*84+37+2*84/1024<42);
    const fixed=v(20,1,15).applyMatrix4(sun.shadow.matrix);
    if(old)for(const axis of ['x','y']){
      const delta=(old[axis]-fixed[axis])*1024;
      assert.ok(Math.abs(delta-Math.round(delta))<1e-9,'snap by whole texels');
    }
    old=fixed;
  }
  assert.ok(view.stats().sunUpdates>10&&view.stats().sunUpdates<50);
  mesh.geometry.dispose();m.dispose();
});

test('sun edge composes with the room shader, replaced street atlas hooks and shared materials',()=>{
  const {view}=setup(),room=makeLightingView([]),g=new THREE.Group();
  const mat=new THREE.MeshLambertMaterial(),a=new THREE.Mesh(undefined,mat);
  g.add(a,a.clone());room.decorate(mat);
  view.decorate(g);const hook=mat.onBeforeCompile;view.decorate(g);
  assert.equal(mat.onBeforeCompile,hook);
  let shader=compile(mat);
  assert.match(shader.fragmentShader,/irradiance=irradiance\*0.045/);
  assert.match(shader.fragmentShader,/islandSunEdge\(vDirectionalShadowCoord/);
  assert.match(shader.fragmentShader,/directionalLightShadow.shadowIntensity > 0.0/);
  assert.match(shader.fragmentShader,/receiveShadow \) \? getShadow\( spotShadowMap/);
  assert.match(mat.customProgramCacheKey(),/room-light-v3\|sun-edge-v1$/);
  room.unwrap(mat);
  atlasMaterial(mat,{tiles:new Map([['grass',{}]]),padding:16},'grass');
  view.decorate(g);shader=compile(mat);
  assert.match(shader.fragmentShader,/tileRegion/);
  assert.equal(shader.fragmentShader.split('float islandSunEdge(').length,2);
  assert.equal(mat.customProgramCacheKey(),'street-atlas-v1|sun-edge-v1');
  a.geometry.dispose();mat.dispose();room.dispose();
});
