import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeSky} from '../src/client/sky.js';
import {solarAt} from '../src/client/solar-cycle.js';

function fixture(t){
  const sky=makeSky(),sun=new THREE.DirectionalLight(),hemi=new THREE.HemisphereLight();
  const uniforms=sky.group.getObjectByName('Sky').material.uniforms;
  const stars=sky.group.getObjectByName('Stars');
  t.after(()=>{
    uniforms.cloudNoise.value?.dispose();
    for(const mesh of sky.group.children){mesh.geometry.dispose();mesh.material.dispose();}
  });
  return {sky,sun,hemi,uniforms,stars};
}

test('street haze follows the horizon, thins at map altitude and switches off in place',t=>{
  const {sky,sun,hemi}=fixture(t),noon=solarAt(13);
  sky.setAtmosphere({haze:.35,clouds:0});
  const fog=sky.update(noon,sun,hemi,true,0,1.8);
  assert.ok(fog.isFogExp2);
  const day=fog.color.clone(),amount=sky.atmosphereStats().hazeAt400m;
  assert.ok(amount>.08&&amount<.10);
  const obscuredAt=depth=>1-Math.exp(-((depth*fog.density)**2));
  assert.ok(obscuredAt(40)<.002);
  for(const altitude of [1000,2000]){
    assert.equal(sky.update(noon,sun,hemi,true,0,altitude),fog);
    assert.ok(obscuredAt(altitude)<.04);
  }
  sky.update(solarAt(noon.sunrise+noon.twilightHours/2),sun,hemi,true);
  assert.ok(fog.color.r>fog.color.b&&sky.atmosphereStats().hazeAt400m>amount);
  sky.update(solarAt(0),sun,hemi,true);
  assert.ok(fog.color.b>fog.color.r&&fog.color.b<day.b*.1);
  sky.setAtmosphere({haze:0,clouds:0});
  assert.equal(sky.update(noon,sun,hemi,true),fog);
  assert.equal(fog.density,0);
  assert.equal(sky.atmosphereStats().hazeAt400m,0);
});

test('the sky and stars share a repeatable drifting cloud layer without changing the solar direction',t=>{
  const {sky,sun,hemi,uniforms,stars}=fixture(t),copy=fixture(t);
  const noon=solarAt(13),settings={haze:0,clouds:.4};
  assert.equal(uniforms.cloudNoise.value,null);
  sky.setAtmosphere(settings);copy.sky.setAtmosphere(settings);
  const tile=uniforms.cloudNoise.value;
  assert.deepEqual(tile.image.data,copy.uniforms.cloudNoise.value.image.data);
  assert.ok(new Set(tile.image.data).size>100);
  for(const key of ['cloudNoise','cloudCover','cloudWind'])assert.equal(stars.material.uniforms[key],uniforms[key]);
  sky.update(noon,sun,hemi,true,1000);
  const wind=uniforms.cloudWind.value.clone(),direction=sky.direction.clone();
  assert.equal(sky.atmosphereStats().cloudSamples,3);
  assert.equal(sky.atmosphereStats().fogDensity,0);
  sky.update(noon,sun,hemi,true,2000);
  assert.ok(wind.distanceTo(uniforms.cloudWind.value)>0);
  assert.ok(direction.equals(sky.direction));
  assert.equal(sun.intensity,2.3);
  sky.update(solarAt(0),sun,hemi,true,3000);
  assert.ok(stars.visible);
  assert.equal(sun.intensity,0);
  sky.setAtmosphere({haze:0,clouds:0});
  sky.update(noon,sun,hemi,true);
  assert.equal(sky.atmosphereStats().cloudSamples,0);
  sky.setAtmosphere(settings);
  assert.equal(uniforms.cloudNoise.value,tile);
});

test('overcast redistributes existing daylight only in street worlds',t=>{
  const {sky,sun,hemi}=fixture(t),noon=solarAt(13);
  sky.update(noon,sun,hemi,true);
  const clear=sun.intensity,diffuse=hemi.intensity;
  sky.setAtmosphere({haze:1,clouds:1});
  sky.update(noon,sun,hemi,true);
  assert.ok(sun.intensity>0&&sun.intensity<clear&&hemi.intensity>diffuse);
  assert.equal(sun.intensity,clear*sky.atmosphereStats().sunTransmission);
  assert.equal(sky.group.children.length,2);
  assert.equal(sky.update(noon,sun,hemi,false),null);
  assert.equal(sun.intensity,2.1);
  assert.equal(hemi.intensity,2);
  assert.equal(sky.atmosphereStats().cloudSamples,0);
  assert.equal(sky.atmosphereStats().fogDensity,0);
});
