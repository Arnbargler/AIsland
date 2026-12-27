import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeLocalLights,chooseSources,LIGHT_QUALITY,LIGHT_HANDOVER_MS,supportsLightQuality,supportedLightQuality} from '../src/client/local-lights.js';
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
    view.configure('high');assert.equal(chooseSources(sources,p,f,8).length,8);
    view.setSources(sources);view.update(0,p,f,renderer);assert.equal(view.stats().active,8);
    assert.equal(view.slots.length,8);assert.ok(view.slots.every(s=>s.light.isSpotLight&&s.light.castShadow&&s.light.decay===2&&s.light.shadow.mapSize.x===1024&&s.light.shadow.needsUpdate));
    const ids=view.slots.map(s=>s.id);
    for(const s of view.slots)s.light.shadow.needsUpdate=false;
    renderer.shadowMap.needsUpdate=false;view.update(10,p,f,renderer);
    assert.deepEqual(view.slots.map(s=>s.id),ids);assert.equal(renderer.shadowMap.needsUpdate,false);
    view.update(126,p,f,renderer);assert.equal(view.slots.filter(s=>s.light.shadow.needsUpdate).length,1,'staggered refresh');
    view.setSources(sources.slice(1));view.update(127,p,f,renderer);
    assert.ok(!view.slots.some(s=>s.id==='source-0'));
    view.update(400,v(0,180,0),f,renderer);assert.equal(view.stats().active,0);assert.ok(view.slots.every(s=>s.light.intensity===0));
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

test('shadow quality reaches much further and gracefully hands off actual source power',()=>{
  const v0=v(0,2.7,0),source={id:'remote-room',kind:'ceiling',position:v0,direction:v(0,-1,0),intensity:27,range:7,color:0xffedcb,angle:1.3,penumbra:.45};
  const renderer={shadowMap:{needsUpdate:false}},view=makeLocalLights();
  try{
    const p=v(90,2.7,0);
    assert.equal(chooseSources([source],p,p,8).length,1,'beyond old 85m limit');
    view.setSources([source]);view.update(0,p,p,renderer);view.update(LIGHT_HANDOVER_MS,p,p,renderer);
    assert.equal(view.coverage.get(source.id),1);
    const q=v(115,2.7,0);view.update(1500,q,q,renderer);
    assert.ok(Math.abs(view.coverage.get(source.id)-.5)<1e-6);
    assert.ok(Math.abs(view.slots[0].light.intensity-13.5)<1e-6);
    const r=v(140,2.7,0);view.update(1800,r,r,renderer);
    assert.equal(view.coverage.has(source.id),false);assert.equal(view.slots[0].light.intensity,0);
    view.configure('balanced');
    assert.equal(chooseSources([source],v(75,2.7,0),v(75,2.7,0),4,new Set(),LIGHT_QUALITY.balanced).length,1);
    view.configure('distant');assert.equal(view.coverage.size,0);
  }finally{view.dispose();}
});

test('all lit rooms keep spatial direct light without a GPU slot, including both grocery fixtures',()=>{
  const home=buildings.find(b=>b.kind==='home'),shop=buildings.find(b=>b.kind==='shop');
  const view=makeBuildingView([home,shop],()=>{},undefined,{themeManaged:true});
  try{
    const {lighting}=view,inside=home.lighting.circuits.find(c=>c.role==='inside').id;
    view.night(true);view.setLight(inside,true);
    function records(b,r){
      const zone=lighting.zoneAt(b,(r.minX+r.maxX)/2,(r.minZ+r.maxZ)/2);
      const {width,data}=lighting.sourceTexture.image,x=zone%width,row=Math.floor(zone/width)*4;
      return [0,1].map(slot=>{
        const i=((row+2*slot)*width+x)*4;
        return {position:Array.from(data.slice(i,i+3)),power:data[i+3],tint:Array.from(data.slice(i+width*4,i+width*4+4))};
      });
    }
    const room=home.lighting.rooms[0],f=home.lighting.fixtures.find(f=>f.room===room.id),source=lighting.activeSources.get(f.id);
    assert.equal(lighting.containsInterior(v(f.position.x,1.7,f.position.z)),true);
    assert.equal(lighting.containsInterior(v(f.position.x,10,f.position.z)),false);
    const full=records(home,room)[0];
    assert.deepEqual(full.position,source.position.toArray().map(Math.fround));
    assert.equal(full.power,27);assert.equal(full.tint[3],source.range);
    assert.ok(full.tint.slice(0,3).every(c=>c>0&&c<=1));
    const grocery=records(shop,shop.lighting.rooms[0]);assert.deepEqual(grocery.map(v=>v.power),[32,32]);assert.notDeepEqual(grocery[0].position,grocery[1].position);
    const initial=lighting.lodStats();assert.equal(initial.approximateCeiling,initial.poweredCeiling);
    lighting.setCoverage(new Map([[f.id,.4]]));assert.ok(Math.abs(records(home,room)[0].power-27*.6)<1e-5);
    lighting.setCoverage(new Map([[f.id,1]]));assert.equal(records(home,room)[0].power,0);
    assert.equal(lighting.lodStats().approximateCeiling,initial.poweredCeiling-1);
    lighting.setCoverage(new Map());assert.equal(records(home,room)[0].power,27,'slot eviction restores full light instantly');
    // External wash also remains present when its window is not selected.
    const window=home.windows[0],pools=lighting.group.getObjectByName('building-light-pools'),attr=pools.geometry.getAttribute('residualLight');
    const range=lighting.groundWashes.ranges.get(window.id+':out'),i=range.start;assert.ok(range.count>=4);
    assert.equal(attr.getX(i),1);
    lighting.setCoverage(new Map([[window.id+':out',.75]]));assert.equal(attr.getX(i),.25);
    lighting.setCoverage(new Map());assert.equal(attr.getX(i),1);
    const colors=pools.geometry.getAttribute('washColor');
    view.setCurtain(window.id,false);const open=colors.getX(i);
    assert.ok(open>0);assert.equal(lighting.activeSources.get(window.id+':out').range,8);
    view.setCurtain(window.id,true);assert.ok(Math.abs(colors.getX(i)/open-lightTransmission(true)/lightTransmission(false))<1e-6);
    lighting.setCoverage(new Map([[f.id,.4]]));view.setLight(inside,false);
    assert.equal(colors.getX(i),0,'an extinguished window emits no wash');
    assert.equal(records(home,room)[0].power,0);lighting.setCoverage(new Map());assert.equal(records(home,room)[0].power,0,'LOD never turns off circuit back on');
    const mat=view.group.children.find(m=>m.userData.homeInterior).material,p={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
    mat.onBeforeCompile(p);
    assert.equal(p.uniforms.roomSources.value,lighting.sourceTexture);
    assert.match(p.fragmentShader,/getDistanceAttenuation\(d,tint\.w,2\.0\)/);
    assert.match(p.fragmentShader,/RE_Direct\(directLight,geometryPosition,geometryNormal/);
  }finally{view.dispose();}
});

test('16-slot GPU experiment preserves high-quality settings, respects shader limits and switches back cleanly',()=>{
  const q=LIGHT_QUALITY.high16,h=LIGHT_QUALITY.high;
  assert.equal(q.count,16);assert.equal(h.count,8);
  for(const k of ['map','refresh','range','fadeStart','altitude'])assert.equal(q[k],h[k],k+' unchanged for comparable A/B tests');
  const ample={maxTextures:32,maxVaryings:32},limited={maxTextures:16,maxVaryings:30},varyings={maxTextures:32,maxVaryings:24},low={maxTextures:8,maxVaryings:12};
  assert.ok(supportsLightQuality('high16',ample));
  assert.equal(supportedLightQuality('high16',limited),'high');
  assert.equal(supportedLightQuality('high16',varyings),'high');
  assert.equal(supportedLightQuality('high16',low),'balanced');
  assert.equal(supportedLightQuality('high16',{maxTextures:4,maxVaryings:8}),'distant');
  assert.equal(supportedLightQuality('high',ample),'high');
  const view=makeLocalLights(),p=v(0,1.7,0),renderer={shadowMap:{needsUpdate:false}};
  const sources=Array.from({length:24},(_,i)=>({id:'source-'+i,kind:'ceiling',position:v(i,2.7,0),direction:v(0,-1,0),intensity:27,range:7,color:0xffedcb,angle:1.3,penumbra:.45}));
  try{
    assert.equal(view.stats().quality,'high16','default on a capable client');view.setSources(sources);view.configure('high16');view.update(0,p,p,renderer);view.update(1000,p,p,renderer);
    assert.equal(view.stats().active,16);assert.equal(view.stats().slots,16);assert.equal(view.group.children.length,32);
    assert.equal(view.coverage.size,16);assert.ok([...view.coverage.values()].every(w=>w===1));
    assert.ok(view.slots.every(s=>s.light.castShadow&&s.light.shadow.mapSize.x===1024&&s.light.intensity===27));
    view.configure('high');assert.equal(view.coverage.size,0);assert.equal(view.group.children.length,16);
    view.update(1001,p,p,renderer);view.update(2001,p,p,renderer);
    assert.equal(view.stats().active,8);assert.equal(view.coverage.size,8);
  }finally{view.dispose();}
});


test('exterior night priority reserves street and porch lights ahead of dense active interiors',()=>{
  const source=(id,kind,x,z=0)=>({id,kind,position:v(x,2.7,z),direction:v(0,-1,0),intensity:27,range:7,color:0xffedcb,angle:1.3,penumbra:.45});
  const p=v(0,1.7,0),q=LIGHT_QUALITY.high16;
  const interior=Array.from({length:32},(_,i)=>source('inside-'+i,'ceiling',i/2));
  const street=Array.from({length:6},(_,i)=>source('street-'+i,'street',20+i*9));
  const porch=Array.from({length:4},(_,i)=>source('porch-'+i,'porch',17+i*7));
  const all=[...interior,...street,...porch];
  const inside=chooseSources(all,p,p,16,new Set(),q);
  assert.ok(inside.every(s=>s.kind==='ceiling'));
  const outside=chooseSources(all,p,p,16,new Set(),q,true);
  assert.equal(outside.length,16);assert.equal(outside.filter(s=>s.kind==='street').length,6);
  assert.equal(outside.filter(s=>s.kind==='porch').length,4);
  assert.equal(chooseSources(interior,p,p,16,new Set(),q,true).length,16,'unused reservations never waste slots');
});

test('still-powered evicted spot fades to fallback before its slot is reassigned; actual off is immediate',()=>{
  const source=(id,x)=>({id,kind:'porch',position:v(x,2.7,0),direction:v(0,-1,0),intensity:27,range:7,color:0xffedcb,angle:1.3,penumbra:.45});
  const sources=[...Array.from({length:4},(_,i)=>source('a'+i,i)),...Array.from({length:4},(_,i)=>source('b'+i,20+i))];
  const view=makeLocalLights(),renderer={shadowMap:{needsUpdate:false}},a=v(0,1.7,0),b=v(20,1.7,0);
  try{
    view.configure('balanced');view.setSources(sources);view.update(0,a,a,renderer);view.update(1000,a,a,renderer);
    assert.equal(view.coverage.get('a0'),1);
    view.update(1200,b,b,renderer);assert.equal(view.coverage.get('a0'),1);assert.equal(view.stats().retiring,4);
    view.update(1700,b,b,renderer);assert.equal(view.coverage.get('a0'),.5);assert.equal(view.stats().pending,4);
    // Reselect during a handover: continuous reversal, no slot reuse.
    view.update(1800,a,a,renderer);const weight=view.coverage.get('a0');assert.ok(weight>0&&weight<.5);
    assert.equal(view.stats().retiring,0);assert.equal(view.stats().pending,0);
    view.update(2800,a,a,renderer);assert.equal(view.coverage.get('a0'),1);
    view.update(3000,b,b,renderer);view.update(4000,b,b,renderer);
    assert.equal(view.coverage.has('a0'),false);assert.ok(view.slots.every(s=>s.id.startsWith('b')));
    view.update(4500,b,b,renderer);assert.equal(view.coverage.get('b0'),.5);
    view.update(5000,b,b,renderer);assert.equal(view.coverage.get('b0'),1);
    view.setSources(sources.filter(s=>s.id!=='b0'));view.update(5001,b,b,renderer);
    assert.ok(!view.slots.some(s=>s.id==='b0'));assert.equal(view.coverage.has('b0'),false);
    assert.equal(view.slots.length,4);
  }finally{view.dispose();}
});
