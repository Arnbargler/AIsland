import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {makeStreetView} from '../src/client/street-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeLocalLights} from '../src/client/local-lights.js';

const world=generateWorld({layout:'streets',size:300,seed:42,homes:2,shops:1});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' ≈ '+b);
test('street photocells stagger dawn and dusk across globe, distant point, bounce, fallback and spotlight',()=>{
  const street=makeStreetView(world,undefined,undefined,{themeManaged:true});
  const lights=makeLocalLights(),renderer={shadowMap:{}};
  try{
    const lamps=street.lightSources,globe=street.group.children.find(m=>m.geometry.attributes.lampPower);
    const dots=street.group.children.find(m=>m.isPoints),wash=street.groundWashes;
    const shader={...THREE.ShaderLib.lambert,uniforms:{}};
    street.group.children.find(m=>m.material.name==='asphalt').material.onBeforeCompile(shader);
    const level=()=>lamps.map(l=>l.intensity);
    assert.ok(level().every(v=>v===0));
    street.night(.5);
    const half=level(),index=half.findIndex(v=>v>0&&v<84);
    assert.ok(index>=0);
    assert.ok(half.some(v=>v===0)&&half.some(v=>v===84));
    const lamp=lamps[index],power=half[index]/84;
    close(globe.geometry.attributes.lampPower.getX(index),power);
    close(dots.geometry.attributes.color.getW(index),power);
    close(wash.mesh.geometry.attributes.washColor.getX(wash.ranges.get(lamp.id).start),power);
    lights.setSources(lamps);
    const frame=now=>{
      lights.update(now,lamp.position,lamp.position,renderer,0,true);
      street.setCoverage(lights.coverage);
      const light=lights.slots.find(slot=>slot.id===lamp.id).light;
      const ground=shader.uniforms.groundLamps.value.image.data[index*12];
      close(light.intensity+ground,lamp.intensity);
    };
    frame(0);frame(500);frame(1000);
    const maps=lights.stats().shadowUpdates,key=street.lightVersion;
    street.night(.505);
    assert.equal(street.lightVersion,key);
    assert.ok(lamp.intensity>half[index]);
    frame(1200);assert.equal(lights.stats().shadowUpdates,maps);
    street.night(true);assert.ok(level().every(v=>v===84));
    street.night(.5);assert.deepEqual(level(),half);
    street.night(false);street.setCoverage(new Map());
    assert.equal(street.groundLights.stats().groundPowered,0);
  }finally{lights.dispose();street.dispose();}
});

test('twilight blends both window directions without rebuilding fixtures or triggering switch events',()=>{
  const b=compileWorld(world).streetGeometry.buildings.find(b=>b.kind==='home');
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true}),l=view.lighting;
  const pane=b.lighting.windows[0],ceiling=b.lighting.fixtures.find(f=>f.room===pane.room&&f.model==='ceiling');
  const input=pane.id+':in',output=pane.id+':out',tint=view.windows.windows.get(pane.id).outside;
  const pool=makeLocalLights(),renderer={shadowMap:{}};
  try{
    view.setCurtain(pane.id,false);
    view.setLight(ceiling.circuit,true);
    const fullDay=l.activeSources.get(input).intensity;
    assert.equal(l.activeSources.has(output),false);
    view.night(true);assert.equal(l.activeSources.has(input),false);
    const fullNight=l.activeSources.get(output).intensity;
    const fixture=l.activeSources.get(ceiling.id);
    const shader={...THREE.ShaderLib.phong,uniforms:{}};
    view.windows.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/paneDarkness/);
    const initialColors=tint.version,initialSources=l.sourceTexture.version;
    view.night(.5);const membership=l.version;
    const incoming=l.activeSources.get(input),outgoing=l.activeSources.get(output);
    close(incoming.intensity,fullDay*.5);close(outgoing.intensity,fullNight*.5);
    close(shader.uniforms.paneDarkness.value,.5);
    assert.equal(l.groundWashes.mesh.material.uniforms.strength.value,.15);
    pool.setSources([incoming,outgoing,fixture]);
    const p=fixture.position;
    const frame=t=>pool.update(t,p,p,renderer);
    frame(0);frame(1000);
    const shadowUpdates=pool.stats().shadowUpdates;
    const light=pool.slots.find(s=>s.id===input).light,oldTint=light.color.getHex();
    view.night(.75);frame(1250);
    assert.equal(l.version,membership);assert.equal(pool.stats().shadowUpdates,shadowUpdates);
    assert.notEqual(light.color.getHex(),oldTint);assert.equal(light.color.getHex(),incoming.color);
    close(light.intensity,fullDay*.25);close(outgoing.intensity,fullNight*.75);
    assert.equal(l.activeSources.get(ceiling.id),fixture);
    assert.equal(l.sourceTexture.version,initialSources);assert.equal(tint.version,initialColors);
    assert.equal(l.takeSwitchChanges(),null);
    const bounce=l.texture.version;
    view.night(.75001);assert.equal(l.texture.version,bounce);
    view.setCurtain(pane.id,true);
    close(l.activeSources.get(input).intensity,fullDay*.25*.10/.84);
    close(l.activeSources.get(output).intensity,fullNight*.75*.10/.84);
    view.setLight(ceiling.circuit,false,p,12);assert.ok(l.takeSwitchChanges().has(output));
    view.night(true);assert.equal(l.activeSources.has(output),false);
  }finally{pool.dispose();view.dispose();}
});
