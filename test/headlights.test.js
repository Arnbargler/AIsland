import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeHeadlights} from '../src/client/headlights.js';
import {makeSunShadow} from '../src/client/sun-shadow.js';
import {makeGroundLighting} from '../src/client/ground-lighting.js';
import {makeLightingView} from '../src/client/lighting-view.js';
import {makeVehicleView} from '../src/client/vehicle-view.js';
import {LIGHT_QUALITY} from '../src/client/local-lights.js';

const settings={mode:'full',range:30,brightness:1,obstruction:true,glow:true};
const camera=new THREE.PerspectiveCamera(),focus=new THREE.Vector3();
camera.position.set(0,2,-4);
const fleet=[{id:1,type:1,x:0,z:0,heading:0,brake:0},{id:2,type:2,x:10,z:0,heading:0,brake:1}];
function fixture(){
  const view=makeHeadlights(),scene=new THREE.Scene(),sun=makeSunShadow(new THREE.DirectionalLight());
  const ground=makeGroundLighting({minX:-50,minZ:-50,maxX:50,maxZ:50}),room=makeLightingView([]);
  const vehicles=makeVehicleView(1,1),streets={group:new THREE.Group()},buildings={group:new THREE.Group(),roofs:[]};
  const create=(material=new THREE.MeshLambertMaterial())=>new THREE.Mesh(new THREE.BoxGeometry(),material);
  const people=create(),road=create(),wall=create(new THREE.MeshStandardMaterial()),roof=create();
  streets.group.add(road,road.clone());buildings.group.add(wall,roof);buildings.roofs.push(roof);
  for(const m of [wall,roof]){
    m.geometry.setAttribute('lightZone',new THREE.Float32BufferAttribute(new Float32Array(24),1));
    room.decorate(m.material);
  }
  ground.decorate(road.material);
  scene.add(streets.group,buildings.group,vehicles.group,people);
  view.install(scene,[],1,1);
  function decorate(){sun.decorate(scene);view.decorate(streets,buildings,vehicles,people);}
  function dispose(){
    view.dispose();ground.dispose();room.dispose();vehicles.dispose();
    for(const m of [people,road,wall,roof]){m.geometry.dispose();m.material.dispose();}
  }
  return {view,scene,vehicles,people,road,wall,roof,decorate,dispose};
}
function compile(m){
  const shader={...THREE.ShaderLib[m.material.isMeshStandardMaterial?'standard':'lambert'],uniforms:{}};
  m.material.onBeforeCompile(shader);
  return shader;
}
test('headlight receivers compose with sun, terrain and room hooks across theme swaps, excluding roofs and room faces',()=>{
  const {view,scene,vehicles,people,road,wall,roof,decorate,dispose}=fixture();
  try{
    for(let i=0;i<3;i++){
      decorate();
      for(const m of [road,wall,people,...vehicles.shadowBatches.flatMap(b=>b.parts)]){
        const {fragmentShader:src,uniforms}=compile(m);
        assert.equal(src.split('float headlightIrradiance(').length,2);
        assert.equal(src.split('float islandSunEdge(').length,2);
        assert.match(src,/geometryNormal\*mat3\(viewMatrix\)/);
        assert.equal(uniforms.headlightGain.value,0);
      }
      assert.match(compile(road).fragmentShader,/groundIrradiance\(geometryNormal\)/);
      assert.match(compile(wall).fragmentShader,/headlightGain>0. && vLightZone<.5/);
      assert.doesNotMatch(compile(roof).fragmentShader,/headlightMap/);
      view.unwrap();
      assert.doesNotMatch(compile(people).fragmentShader,/headlightMap/);
    }
    scene.traverse(o=>assert.ok(!o.isLight));
    assert.equal(LIGHT_QUALITY.high16.count,16);
  }finally{dispose();}
});

function mockRenderer(){
  const initial=new THREE.Color(.3,.4,.6),color=initial.clone(),prior={};
  let target=prior,alpha=.6;
  return {
    shadowMap:{enabled:true,needsUpdate:true},calls:0,
    getClearColor:c=>c.copy(color),getClearAlpha:()=>alpha,getRenderTarget:()=>target,
    setRenderTarget:t=>{target=t;},setClearColor:(c,a)=>{color.set(c);alpha=a;},
    render(projection){
      this.calls++;
      assert.equal(this.shadowMap.enabled,false);
      assert.equal(target.width,1024);assert.equal(target.height,1024);assert.equal(target.depthBuffer,false);
      assert.equal(target.texture.type,THREE.UnsignedByteType);assert.equal(target.texture.format,THREE.RGBAFormat);
      assert.equal(alpha,0);assert.equal(color.getHex(),0);
      const [mesh]=projection.children;assert.equal(projection.children.length,1);
      assert.ok(mesh.geometry.drawRange.count>0);
      assert.equal(mesh.material.forceSinglePass,true);
      assert.equal(mesh.material.blendDst,THREE.OneFactor);
    },
    restored(){
      assert.equal(target,prior);assert.equal(alpha,.6);assert.ok(initial.equals(color));
      assert.deepEqual(this.shadowMap,{enabled:true,needsUpdate:true});
    }
  };
}
test('one RGBA8 pass for a queue preserves render state, suspends by day and releases on AA, modes or reset',()=>{
  const {view,road,decorate,dispose}=fixture(),renderer=mockRenderer();
  try{
    decorate();
    const u=compile(road).uniforms;
    function draw(darkness,changes={},poses=fleet,profile=false){
      const s={...settings,...changes};
      view.update(renderer,poses,camera,focus,darkness,s,profile);renderer.restored();
      return view.stats(s);
    }
    assert.equal(draw(0).mapBytes,0);
    assert.equal(renderer.calls,0);
    const full=draw(1,{},fleet,true);
    assert.equal(renderer.calls,1);assert.equal(full.beams,4);assert.equal(full.blockedBeams,2);
    assert.equal(full.litVehicles,2);assert.equal(full.brakingVehicles,1);assert.equal(full.shadowSlots,0);
    assert.equal(full.mapBytes,4194304);assert.ok(full.cpuMs>=0);
    const texture=u.headlightMap.value;assert.ok(texture.isRenderTargetTexture);
    assert.equal(draw(1,{obstruction:false,brightness:1.25}).blockedBeams,0);
    assert.equal(u.headlightGain.value,1.25);assert.equal(u.headlightMap.value,texture);
    assert.equal(draw(0).brakingVehicles,1);assert.equal(u.headlightGain.value,0);
    assert.equal(draw(1,{},[]).mapUpdates,2);
    assert.equal(draw(1,{mode:'fixtures'}).mapBytes,0);assert.equal(u.headlightMap.value,null);
    assert.equal(draw(1,{mode:'off'}).litVehicles,0);assert.equal(renderer.calls,2);
    draw(1);view.resetGPU();assert.equal(u.headlightMap.value,null);
    assert.equal(draw(1).mapUpdates,4);
    view.reset();assert.equal(u.headlightMap.value,null);
    assert.equal(draw(1).mapUpdates,0);assert.equal(renderer.calls,4);
    view.install(new THREE.Scene(),[],1,1);decorate();
    assert.equal(draw(1).mapUpdates,1);
  }finally{dispose();}
});
