import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeGroundLighting} from '../src/client/ground-lighting.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {lightTransmission} from '../src/shared/lighting.js';

function capture(grid){
  const material=new THREE.MeshLambertMaterial(),shader={uniforms:{},...THREE.ShaderLib.lambert};
  shader.uniforms={};
  grid.decorate(material);material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/getDistanceAttenuation/);
  assert.ok(shader.fragmentShader.indexOf('groundIrradiance(geometryNormal)')<shader.fragmentShader.indexOf('#include <tonemapping_fragment>'));
  return shader.uniforms;
}
const lamp=(id,x=0,z=0)=>({id,position:new THREE.Vector3(x,4,z),direction:new THREE.Vector3(0,-1,0),
  intensity:84,color:0xffd18b,range:7,angle:1.22,penumbra:.64});

test('terrain cells include every overlapping source at map edges and across texture rows',()=>{
  const grid=makeGroundLighting({minX:-32,minZ:-32,maxX:32,maxZ:32});
  const u=capture(grid);
  for(let i=0;i<400;i++)grid.set(lamp(i));
  grid.set(lamp('edge',-32,-32));grid.setCoverage(new Map());
  const list=u.groundIndex.value.image.data,lights=u.groundLamps.value;
  const entries=i=>Array.from(list.slice(list[i],list[i+1]));
  assert.deepEqual(entries(0),[1200]);assert.deepEqual(entries(255),[]);
  const centre=entries(8*16+8);
  assert.equal(centre.length,400);assert.equal(centre[399],1197);
  assert.equal(lights.image.data[1197*4],84);
  // First upload and context recreation need all the immutable position data.
  assert.equal(lights.updateRanges.length,0);lights.onUpdate();
  grid.setCoverage(new Map([[341,.25]]));
  assert.equal(lights.image.data[1023*4],63);
  assert.deepEqual(lights.updateRanges,[{start:4092,count:4}]);
  const version=lights.version;
  grid.setCoverage(new Map([[341,.25]]));assert.equal(lights.version,version);
  grid.resetGPU();assert.equal(lights.updateRanges.length,0);
  grid.setCoverage(new Map());assert.equal(lights.image.data[1023*4],84);
  assert.equal(lights.updateRanges.length,0);grid.dispose();
});

test('exterior light uses actual window transmission, colour and inverse coverage, including switching off during a fade',()=>{
  const world=generateWorld({layout:'streets',seed:42,size:300,homes:2,shops:1});
  const home=compileWorld(world).streetGeometry.buildings.find(b=>b.kind==='home');
  const grid=makeGroundLighting(world.bounds),u=capture(grid);
  const view=makeBuildingView([home],()=>{},undefined,{themeManaged:true,groundLights:grid});
  try{
    const w=home.windows[0],id=w.id+':out',room=home.lighting.windows.find(pane=>pane.id===w.id).room;
    const inside=home.lighting.circuits.find(c=>c.kind==='ceiling'&&c.room===room);
    view.night(true);view.setCurtain(w.id,false);view.setLight(inside.id,true);
    const open=view.lighting.activeSources.get(id);
    grid.setCoverage(new Map());
    const light=u.groundLamps.value.image.data;
    const index=light.findIndex((v,i)=>i%12===4&&v===Math.fround(open.position.x)&&light[i+2]===Math.fround(open.position.z))-4;
    assert.ok(index>=0);assert.equal(light[index+7],8);
    assert.equal(light[index],Math.fround(open.intensity));
    assert.equal(light[index+1],Math.fround(new THREE.Color(open.color).g*open.intensity));
    grid.setCoverage(new Map([[id,.75]]));
    assert.equal(light[index],Math.fround(open.intensity*.25));
    view.setCurtain(w.id,true);grid.setCoverage(new Map());
    assert.ok(Math.abs(light[index]/open.intensity-lightTransmission(true)/lightTransmission(false))<1e-6);
    view.setLight(inside.id,false);grid.setCoverage(new Map([[id,.4]]));
    assert.equal(light[index],0);assert.equal(u.groundLit.value,false);
    grid.setCoverage(new Map());assert.equal(light[index],0);
  }finally{grid.dispose();view.dispose();}
});
