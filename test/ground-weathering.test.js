import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeWeatherField} from '../src/client/ground-weathering.js';
import {makeStreetView} from '../src/client/street-view.js';
import {makeSunShadow} from '../src/client/sun-shadow.js';
import {makeHeadlights} from '../src/client/headlights.js';
import {LIGHT_QUALITY} from '../src/client/local-lights.js';
import {BUILDING_BASE_Y} from '../src/shared/surface-relief.js';
import {generateWorld} from '../src/shared/world.js';

test('weather field follows curbs, foundations and lane bends, with seeded variation and bounded texture storage',()=>{
  const bounds={minX:-12,minZ:-12,maxX:12,maxZ:12};
  const wall=(x,z,y)=>({material:'curb-concrete',points:[{x,z,y},{x:x+4,z:z+4,y},{x:x+4,z:z+4,y:0},{x,z,y:0}]});
  const walls=[wall(-8,-7,.15),wall(4,5,BUILDING_BASE_Y)];
  const lanes=[{id:'bend',motion:{poses:[{x:0,z:-10},{x:0,z:0},{x:10,z:0}]}}];
  const make=seed=>makeWeatherField(bounds,walls,lanes,seed);
  const field=make(42),again=make(42),other=make(43),large=makeWeatherField({...bounds,maxX:1988,maxZ:1988},[],[],42);
  try{
    assert.equal(field.texture.format,THREE.RGFormat);assert.ok(field.texture.generateMipmaps);
    assert.equal(field.curbSegments,1);assert.equal(field.foundationSegments,1);
    const {data,width}=field.texture.image;
    const sample=(x,z)=>data[2*(Math.floor((x+12)*field.scale)+width*Math.floor((z+12)*field.scale))];
    assert.ok(sample(-6,-5)>200);assert.equal(sample(-6,-2),0);
    assert.ok(sample(6,7)>130);assert.equal(sample(6,10),0);
    assert.ok(sample(.75,-5)>60);assert.ok(sample(6,-.75)>60);
    assert.equal(sample(6,-6),0,'no wear on the chord across a bend');
    assert.deepEqual(data,again.texture.image.data);assert.notDeepEqual(data,other.texture.image.data);
    assert.ok(large.texture.image.data.byteLength<=2048*2048*2);
  }finally{for(const f of [field,again,other,large])f.texture.dispose();}
});

test('street weathering composes with atlas swaps, shadows and headlights and turns off without rebuilding',()=>{
  const w=generateWorld({layout:'streets',size:300,homes:1,count:1,shops:1});
  const view=makeStreetView(w,()=>{},undefined,{themeManaged:true});
  const scene=new THREE.Scene(),sun=makeSunShadow(new THREE.DirectionalLight()),beams=makeHeadlights();
  const dummy=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial());
  const atlas=new THREE.Texture(),tiles=new Map();
  for(const id of ['grass','asphalt','sidewalk-brick','sidewalk-concrete','curb-concrete'])
    tiles.set(id,{region:new THREE.Vector4(),metres:new THREE.Vector2(),pixels:new THREE.Vector2(),mean:new THREE.Vector3()});
  const pack={street:{texture:atlas,tiles,padding:16},theme:{materialColors:{}}};
  const compile=m=>{const shader={...THREE.ShaderLib.lambert,uniforms:{}};m.onBeforeCompile(shader);return shader;};
  const parts=view.group.children.filter(m=>tiles.has(m.material.name)||m.material.name.endsWith('-paint'));
  const road=parts.find(m=>m.material.name==='asphalt').material;
  const {weatherField,weatherStrength}=compile(road).uniforms;
  let disposed=0;weatherField.value.addEventListener('dispose',()=>disposed++);
  try{
    scene.add(view.group);beams.install(scene,[],1,1);
    assert.equal(parts.length,view.weatheringStats().materials);assert.ok(view.weatheringStats().foundationSegments>0);
    assert.equal(view.weatheringStats().dataBytes,600*600*2);
    for(let pass=0;pass<2;pass++){
      view.applyVisualTheme(pack);
      sun.decorate(view.group);beams.decorate(view,null,{group:new THREE.Group()},dummy);
      for(const {material} of parts){
        const {fragmentShader:src,uniforms}=compile(material);
        assert.equal(uniforms.weatherField,weatherField);assert.equal(uniforms.weatherStrength,weatherStrength);
        assert.equal(src.split('uniform float weatherStrength;').length,2);
        assert.match(src,/if\(weatherStrength>0\.\)/);assert.match(src,/vGroundPosition.xz/);
        assert.match(src,/float islandSunEdge/);assert.match(src,/headlightIrradiance/);assert.match(src,/groundIrradiance/);
        if(material.name.endsWith('-paint'))assert.match(src,/float chips/);
        else assert.match(src,/textureGrad/);
      }
      const version=road.version;
      view.setWeathering(0);assert.equal(weatherStrength.value,0);
      view.setWeathering(2);assert.equal(weatherStrength.value,1);
      view.setWeathering(.4);assert.equal(weatherStrength.value,.4);
      assert.equal(road.version,version);assert.equal(view.weatheringStats().strength,.4);
      beams.unwrap();
    }
    // Existing high-quality hardware minima include enough slots for one
    // weather field, one atlas, two ground lamp textures, headlight and sun.
    for(const q of [LIGHT_QUALITY.high,LIGHT_QUALITY.high16])assert.ok(q.minTextures>=q.count+6);
  }finally{beams.dispose();view.dispose();atlas.dispose();dummy.geometry.dispose();dummy.material.dispose();}
  assert.equal(disposed,1);
});
