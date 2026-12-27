import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeSky} from '../src/client/sky.js';
import {makeSkyClock,solarAt,timeLabel} from '../src/client/solar-cycle.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b);
test('the rendered sun tracks the light from east to west with golden hours and a fixed direction option',()=>{
  for(const settings of [{},{daylightHours:6,twilightHours:2},{daylightHours:22,twilightHours:.25}]){
    const noon=solarAt(13,settings),{sunrise,sunset,twilightHours}=noon;
    near(noon.x,0);near(noon.y,Math.sqrt(3)/2);near(noon.z,.5);near(noon.direct,1);near(noon.warm,0);
    near(solarAt(sunrise+twilightHours/4,settings).x,1);
    near(solarAt(sunset-twilightHours/4,settings).x,-1);
    const dawn=solarAt(sunrise+twilightHours*.65,settings),dusk=solarAt(sunset-twilightHours*.65,settings);
    assert.ok(dawn.x>0&&dusk.x<0&&dawn.warm>0&&dusk.warm>0);
    near(dawn.direct,dusk.direct);near(dawn.y,dusk.y);
    const fixed=solarAt(13,settings,false);
    for(let minute=0;minute<1440;minute++){
      const d=solarAt(minute/60,settings),f=solarAt(minute/60,settings,false);
      near(Math.hypot(d.x,d.y,d.z),1);
      near(f.x,fixed.x);near(f.y,fixed.y);near(f.z,fixed.z);near(f.direct,d.direct);
      if(d.phase==='night'){assert.equal(d.direct,0);assert.equal(d.stars,1);}
      if(d.phase==='day')assert.equal(d.stars,0);
    }
  }
});

test('local sky tracks clock samples smoothly across midnight and bounds extrapolation on disconnect',()=>{
  const t=makeSkyClock();
  t.sync({hour:24-12/3600,rate:24},1000,true);
  near(t.read(1500),0);near(t.read(2000),12/3600);
  t.sync({hour:13/3600,rate:24},2000);
  near(t.read(2000),12/3600);near(t.read(3000),37/3600);
  near(t.read(3500),t.read(3600000));
  t.sync({hour:7,rate:6},4000,true);near(t.read(4000),7);near(t.read(4500),7+3/3600);
  assert.equal(timeLabel(4.5),'04:30');assert.equal(timeLabel(24),'00:00');
  assert.equal(timeLabel(23.9999),'23:59');
});

test('stars are repeatable, independent of camera translation, and fade with the sky',()=>{
  const sky=makeSky(),copy=makeSky(),sun=new THREE.DirectionalLight(),hemi=new THREE.HemisphereLight();
  try{
    const stars=sky.group.getObjectByName('Stars'),positions=stars.geometry.attributes.position;
    assert.deepEqual(positions.array,copy.group.getObjectByName('Stars').geometry.attributes.position.array);
    assert.ok(positions.count>=1000);
    for(let i=0;i<positions.count;i++)assert.ok(positions.getY(i)>0);
    for(const layer of sky.group.children){
      assert.equal(layer.frustumCulled,false);assert.equal(layer.material.depthWrite,false);
      assert.equal(layer.castShadow,false);assert.match(layer.material.vertexShader,/mat3\(viewMatrix\)/);
    }
    sky.update(solarAt(0),sun,hemi,true);
    assert.equal(stars.visible,true);assert.equal(stars.material.uniforms.strength.value,1);
    assert.equal(sun.intensity,0);
    sky.update(solarAt(4.4),sun,hemi,true);
    assert.ok(stars.material.uniforms.strength.value>0&&stars.material.uniforms.strength.value<1);
    const morning=hemi.intensity;
    sky.update(solarAt(13),sun,hemi,true);
    assert.ok(!stars.visible&&sun.intensity===2.3&&hemi.intensity>morning);
    assert.equal(sky.group.getObjectByName('Sky').material.uniforms.solar.value,sky.direction);
  }finally{
    for(const item of [sky,copy])for(const mesh of item.group.children){mesh.geometry.dispose();mesh.material.dispose();}
  }
});
