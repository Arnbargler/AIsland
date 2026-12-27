import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeLocalLights,chooseSources,LIGHT_QUALITY} from '../src/client/local-lights.js';
import {lightTransmission} from '../src/shared/lighting.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:300,homes:6,shops:1,count:1,cars:0,buses:0};
const buildings=new Kernel(config).world.streetGeometry.buildings;
const v=(x,y,z)=>new THREE.Vector3(x,y,z);
test('corner and eave rays hit sealed exterior material, never a lit interior sliver, for both roof axes',()=>{
  const homes=buildings.filter(b=>b.kind==='home'),recipes=new Set();
  for(const b of homes){
    recipes.add(b.recipe);
    const original=JSON.stringify(b),view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
    try{
      view.group.updateMatrixWorld(true);
      const local=(x,y,z)=>v(b.origin.x+b.right.x*x+b.front.x*z,y,b.origin.z+b.right.z*x+b.front.z*z);
      const shell=view.group.children.filter(m=>m.isMesh&&!m.isInstancedMesh&&!m.material.transparent);
      const cast=(start,end)=>{
        const a=local(...start),dir=local(...end).sub(a).normalize(),hit=new THREE.Raycaster(a,dir).intersectObjects(shell,false)[0];
        assert.ok(hit,b.id+' '+start);
        assert.ok(hit.distance<.95,'outside shell must occlude the ray, not furniture inside: '+b.id+' '+start);
        assert.equal(hit.object.geometry.attributes.lightZone.getX(hit.face.a),0,'no illuminated exterior cap: '+b.id+' '+start);
      };
      for(const x of [-1,1]){
        for(const y of [.50,2.5,2.83]){
          cast([x*4.5,y,-.15],[x*3.6,y,-.15]);
          cast([x*4.4,y,.4],[x*3.6,y,-.4]);
          cast([x*4.5,y,-10.35],[x*3.6,y,-10.35]);
        }
        for(const y of [2.82,2.84,2.852]){
          cast([x*2,y,.8],[x*2,y,-.8]);
          cast([x*2,y,-11.3],[x*2,y,-9.7]);
        }
      }
      assert.equal(JSON.stringify(b),original,'art changes do not change physical building');
    }finally{view.dispose();}
  }
  assert.equal(recipes.size,2);
});
test('light state creates actual spatial sources, curtain transmission scales both sides, and room materials retain direct shadowed BRDF',()=>{
  const b=buildings.find(b=>b.kind==='home'),l=b.lighting,w=b.windows[0];
  const view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
  try{
    const {lighting}=view,inside=l.circuits.find(c=>c.role==='inside').id,outside=l.circuits.find(c=>c.role==='outside').id;
    view.night(true);assert.equal(lighting.activeSources.size,0);
    view.setLight(inside,true);
    const fixtures=[...lighting.activeSources.values()].filter(s=>s.kind==='ceiling');
    assert.equal(fixtures.length,l.rooms.length);assert.ok(fixtures.every(s=>s.intensity>0&&s.direction.y===-1&&s.position.y>2.5&&s.range>5));
    view.setCurtain(w.id,false);const open=lighting.activeSources.get(w.id+':out').intensity;
    view.setCurtain(w.id,true);const closed=lighting.activeSources.get(w.id+':out').intensity;
    assert.ok(Math.abs(closed/open-lightTransmission(true)/lightTransmission(false))<1e-8);
    view.night(false);view.setCurtain(w.id,false);const dayOpen=lighting.activeSources.get(w.id+':in').intensity;
    view.setCurtain(w.id,true);assert.ok(Math.abs(lighting.activeSources.get(w.id+':in').intensity/dayOpen-.10/.84)<1e-8);
    view.setLight(outside,true);assert.ok([...lighting.activeSources.values()].some(s=>s.kind==='porch'));
    view.realShadows(true);assert.ok(view.windows.meshes.every(m=>m.castShadow&&m.receiveShadow&&m.material.shadowSide===THREE.DoubleSide));
    const mat=view.group.children.find(m=>m.userData.homeInterior).material,p={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};mat.onBeforeCompile(p);
    assert.match(p.fragmentShader,/getSpotLightInfo/);assert.match(p.fragmentShader,/getShadow\( spotShadowMap/);
    assert.match(p.fragmentShader,/irradiance=irradiance\*0\.045\+bounce/);assert.doesNotMatch(p.fragmentShader,/outgoingLight=outgoingLight/);
    view.setLight(inside,false);assert.ok(![...lighting.activeSources.values()].some(s=>s.kind==='ceiling'||s.kind==='window-out'));
  }finally{view.dispose();}
});
test('bounded real GPU spotlight pool uses stable assignments, inverse square attenuation, shadow refreshes and off states',()=>{
  const sources=Array.from({length:30},(_,i)=>({id:'source-'+i,kind:'ceiling',position:v(i,2.65,0),direction:v(0,-1,0),intensity:27,range:7,color:0xffedcb,angle:1.3,penumbra:.45}));
  const p=v(0,1.7,0),f=v(1,1.7,0),renderer={shadowMap:{needsUpdate:false}},view=makeLocalLights();
  try{
    assert.equal(chooseSources(sources,p,f,8).length,8);
    view.setSources(sources);view.update(0,p,f,renderer);assert.equal(view.stats().active,8);
    assert.equal(view.slots.length,8);assert.ok(view.slots.every(s=>s.light.isSpotLight&&s.light.castShadow&&s.light.decay===2&&s.light.shadow.mapSize.x===1024&&s.light.shadow.needsUpdate));
    const ids=view.slots.map(s=>s.id);
    for(const s of view.slots)s.light.shadow.needsUpdate=false;
    renderer.shadowMap.needsUpdate=false;view.update(10,p,f,renderer);
    assert.deepEqual(view.slots.map(s=>s.id),ids);assert.equal(renderer.shadowMap.needsUpdate,false);
    view.update(126,p,f,renderer);assert.equal(view.slots.filter(s=>s.light.shadow.needsUpdate).length,1,'staggered refresh');
    view.setSources(sources.slice(1));view.update(127,p,f,renderer);
    assert.ok(!view.slots.some(s=>s.id==='source-0'));
    view.update(400,v(0,100,0),f,renderer);assert.equal(view.stats().active,0);assert.ok(view.slots.every(s=>s.light.intensity===0));
    view.configure('balanced');view.update(401,p,f,renderer);assert.equal(view.stats().active,4);assert.equal(view.stats().shadowMapSize,512);
    view.configure('distant');assert.equal(view.slots.length,0);assert.equal(LIGHT_QUALITY.distant.count,0);
  }finally{view.dispose();}
});

test('grocery floor and roof overhang outside the wall have no indoor bounce zone',()=>{
  const b=buildings.find(b=>b.kind==='shop'),view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
  try{
    view.group.updateMatrixWorld(true);
    const meshes=view.group.children.filter(m=>m.isMesh&&!m.isInstancedMesh&&!m.material.transparent);
    for(const z of [-.1,-1]){
      for(const [y,dy] of [[2.65,1],[.5,-1]]){
        const p=v(b.origin.x+b.front.x*z,y,b.origin.z+b.front.z*z),hit=new THREE.Raycaster(p,v(0,dy,0)).intersectObjects(meshes,false)[0];
        assert.ok(hit);const zones=hit.object.geometry.attributes.lightZone;
        assert.equal(zones.getX(hit.face.a)>0,z<-0.4);
      }
    }
  }finally{view.dispose();}
});
