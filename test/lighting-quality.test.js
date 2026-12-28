import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {makeLocalLights,chooseSources,LIGHT_QUALITY,LIGHT_HANDOVER_MS,supportsLightQuality,supportedLightQuality} from '../src/client/local-lights.js';
import {FIXTURES_PER_ROOM,lightTransmission} from '../src/shared/lighting.js';
import {legacyWorld} from './legacy-homes.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:300,homes:6,shops:2,count:1,cars:0,buses:0};
const buildings=new Kernel(config).world.streetGeometry.buildings;
const prototypes=new Kernel(config,legacyWorld(config)).world.streetGeometry.buildings;
const v=(x,y,z)=>new THREE.Vector3(x,y,z);
test('corner and eave rays hit sealed exterior material, never a lit interior sliver, for both roof axes',()=>{
  const homes=prototypes.filter(b=>b.kind==='home'),recipes=new Set();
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
    const {lighting}=view,inside=l.circuits.filter(c=>c.kind==='ceiling'),outside=l.circuits.find(c=>c.role==='outside').id;
    view.night(true);assert.equal(lighting.activeSources.size,0);
    for(const c of inside)view.setLight(c.id,true);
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
    for(const c of inside)view.setLight(c.id,false);
    assert.ok(![...lighting.activeSources.values()].some(s=>s.kind==='ceiling'||s.kind==='window-out'));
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
    view.update(126,p,f,renderer);assert.equal(view.stats().shadowUpdates,8,'clean maps do not expire');
    view.setSources(sources.slice(1));view.update(127,p,f,renderer);
    assert.ok(!view.slots.some(s=>s.id==='source-0'));
    view.update(400,v(0,180,0),f,renderer);assert.equal(view.stats().active,0);assert.ok(view.slots.every(s=>s.light.intensity===0));
    view.configure('balanced');view.update(401,p,f,renderer);assert.equal(view.stats().active,4);assert.equal(view.stats().shadowMapSize,512);
    view.configure('distant');assert.equal(view.slots.length,0);assert.equal(LIGHT_QUALITY.distant.count,0);
  }finally{view.dispose();}
});

for(const b of buildings.filter(b=>b.kind==='shop'))test(b.recipe+' separates interior light from the doorstep and has two reachable switches',()=>{
  const view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
  try{
    view.group.updateMatrixWorld(true);
    const meshes=view.group.children.filter(m=>m.isMesh&&!m.isInstancedMesh&&!m.material.transparent);
    for(const z of [-.1,-1]){
      for(const [y,dy] of [[2.65,1],[.5,-1]]){
        const p=v(b.door.center.x+b.front.x*z,y,b.door.center.z+b.front.z*z),hit=new THREE.Raycaster(p,v(0,dy,0)).intersectObjects(meshes,false)[0];
        assert.ok(hit);const zones=hit.object.geometry.attributes.lightZone;
        assert.equal(zones.getX(hit.face.a)>0,z<-0.4);
      }
    }
    assert.equal(b.lighting.switches.length,2);
    const sign=meshes.find(m=>m.material.name==='shop-signs');
    const zone=sign.geometry.attributes.lightZone.getX(0);
    assert.ok(zone>0&&sign.geometry.attributes.lightZone.array.every(v=>v===zone));
    const signOn=()=>view.lighting.texture.image.data[4*zone+3]!==0;
    view.night(true);
    assert.ok(signOn());
    for(const sw of b.lighting.switches){
      const f=b.lighting.fixtures.filter(s=>s.circuit===sw.circuit);
      assert.equal(f.length,sw.role==='inside'&&b.recipe==='willow-foods-v1'?3:2);
      const on=sw.role==='inside';
      const eye=v(sw.approach.x,1.65,sw.approach.z),target=v(sw.position.x,sw.local.y,sw.position.z);
      assert.ok(eye.distanceTo(target)<1.65);
      const ray=new THREE.Ray(eye,target.sub(eye).normalize());
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on});
      view.doors.snapshot({sequence:1,open:[b.door.id],held:[]});
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on});
      assert.ok(f.every(s=>view.lighting.activeSources.has(s.id)===on));
      const lit=signOn();
      assert.ok(view.setLight(sw.circuit,!on));
      assert.equal(signOn(),sw.role==='inside'?!on:lit);
      assert.ok(f.every(s=>view.lighting.activeSources.has(s.id)!==on));
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on:!on});
      view.doors.snapshot({sequence:2,open:[],held:[]});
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

test('all lit rooms keep spatial direct light without a GPU slot, including every shop fixture',()=>{
  const home=buildings.find(b=>b.kind==='home'),shops=buildings.filter(b=>b.kind==='shop');
  const view=makeBuildingView([home,...shops],()=>{},undefined,{themeManaged:true});
  try{
    const {lighting}=view,room=home.lighting.rooms.find(r=>r.id===home.lighting.windows[0].room);
    const f=home.lighting.fixtures.find(f=>f.model==='ceiling'&&f.room===room.id),inside=f.circuit;
    view.night(true);view.setLight(inside,true);
    function records(b,r){
      const zone=lighting.zoneAt(b,(r.minX+r.maxX)/2,(r.minZ+r.maxZ)/2);
      const {width,data}=lighting.sourceTexture.image,x=zone%width,row=Math.floor(zone/width)*FIXTURES_PER_ROOM*2;
      return Array.from({length:FIXTURES_PER_ROOM},(_,slot)=>{
        const i=((row+2*slot)*width+x)*4;
        return {position:Array.from(data.slice(i,i+3)),power:data[i+3],tint:Array.from(data.slice(i+width*4,i+width*4+4))};
      });
    }
    const source=lighting.activeSources.get(f.id);
    assert.equal(lighting.containsInterior(v(f.position.x,1.7,f.position.z)),true);
    assert.equal(lighting.containsInterior(v(f.position.x,10,f.position.z)),false);
    const full=records(home,room)[0];
    assert.deepEqual(full.position,source.position.toArray().map(Math.fround));
    assert.equal(full.power,27);assert.equal(full.tint[3],source.range);
    assert.ok(full.tint.slice(0,3).every(c=>c>0&&c<=1));
    for(const shop of shops){
      const spots=records(shop,shop.lighting.rooms[0]);
      const fixtures=shop.lighting.fixtures.filter(f=>f.model==='ceiling');
      for(const [i,fixture] of fixtures.entries()){
        assert.equal(spots[i].power,32);
        assert.deepEqual(spots[i].position,lighting.activeSources.get(fixture.id).position.toArray().map(Math.fround));
      }
      assert.equal(new Set(fixtures.map(f=>f.local.x+','+f.local.z)).size,fixtures.length);
    }
    const initial=lighting.lodStats();assert.equal(initial.approximateCeiling,initial.poweredCeiling);
    lighting.setCoverage(new Map([[f.id,.4]]));assert.ok(Math.abs(records(home,room)[0].power-27*.6)<1e-5);
    lighting.setCoverage(new Map([[f.id,1]]));assert.equal(records(home,room)[0].power,0);
    assert.equal(lighting.lodStats().approximateCeiling,initial.poweredCeiling-1);
    lighting.setCoverage(new Map());assert.equal(records(home,room)[0].power,27,'slot eviction restores full light instantly');
    // External wash also remains present when its window is not selected.
    const window=home.lighting.windows.find(w=>w.room===room.id),pools=lighting.group.getObjectByName('building-light-pools');
    const range=lighting.groundWashes.ranges.get(window.id+':out'),i=range.start;assert.ok(range.count>=4);
    const colors=pools.geometry.getAttribute('washColor'),bounce=colors.getX(i);
    lighting.setCoverage(new Map([[window.id+':out',.75]]));assert.equal(colors.getX(i),bounce);
    lighting.setCoverage(new Map());assert.equal(colors.getX(i),bounce);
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

const lamp=x=>({id:'lamp-'+x,kind:'street',position:v(x,4,0),direction:v(0,-1,0),
  intensity:84,range:15,color:0xffd18b,angle:1.22,penumbra:.64});

test('small lamps rank below the wider light pools at equal distance, and can win a nearby slot',()=>{
  const p=v(0,1.7,0);
  const sources=['lamp','ceiling','window-out','street'].map(kind=>({...lamp(1),kind,id:kind}));
  assert.deepEqual(chooseSources(sources,p,p,3).map(s=>s.kind),['ceiling','street','window-out']);
  assert.equal(chooseSources([sources[0],lamp(25)],p,p,1)[0].kind,'lamp');
});

test('switching on from the hall shadows only the kitchen on the first frame, even with all 16 slots occupied',()=>{
  const home=prototypes.find(b=>b.kind==='home'),view=makeBuildingView([home],()=>{},undefined,{themeManaged:true});
  const {lighting}=view,pool=makeLocalLights(),renderer={shadowMap:{}};
  const ceilings=home.lighting.fixtures.filter(f=>f.model==='ceiling');
  const kitchen=ceilings.find(f=>f.room.includes('kitchen')),inside=kitchen.circuit;
  const p=v(home.origin.x-home.front.x*1.5,1.9,home.origin.z-home.front.z*1.5);
  const street=Array.from({length:16},(_,i)=>lamp(p.x+20+i));
  for(const s of street)s.position.z=p.z;
  const frame=t=>{
    pool.setSources([...lighting.activeSources.values(),...street],lighting.takeSwitchChanges(),12);
    pool.update(t,p,p,renderer);lighting.setCoverage(pool.coverage);
    const updated=pool.slots.filter(s=>s.light.shadow.needsUpdate).map(s=>s.id);
    for(const s of pool.slots)s.light.shadow.needsUpdate=false;
    return updated;
  };
  try{
    view.night(true);view.hideRoofs(true);
    frame(0);frame(1000);assert.equal(pool.coverage.size,16);
    view.setLight(inside,true,p,12);
    const updated=frame(1020);
    const windows=home.lighting.windows.filter(w=>w.room===kitchen.room);
    assert.equal(windows.length,3);
    assert.deepEqual(updated.sort(),[kitchen.id,...windows.map(w=>w.id+':out')].sort());
    assert.equal(pool.coverage.get(kitchen.id),1);
    assert.ok(ceilings.every(f=>f===kitchen||!pool.coverage.has(f.id)));
    assert.equal(lighting.lodStats().approximateCeiling,0);
    assert.equal(pool.stats().active,16);
    assert.ok(home.windows.some(w=>pool.coverage.get(w.id+':out')===1),'light through glass follows the same circuit');
    const pane=home.windows.find(w=>w.id===windows[0].id);
    view.setCurtain(pane.id,!pane.closed);
    assert.equal(lighting.takeSwitchChanges(),null);
    assert.deepEqual(frame(1040),[],'rebuilding powered sources does not repeat the switch');
    view.setLight(inside,false,p,12);frame(1050);
    assert.ok(ceilings.every(f=>!pool.coverage.has(f.id)));
    for(const f of ceilings)view.setLight(f.circuit,true,p,12);
    frame(1060);
    assert.ok(ceilings.every(f=>pool.coverage.get(f.id)===1));
  }finally{pool.dispose();view.dispose();}
});

test('a nearby porch switch outside the doorway updates its windows and preserves incoming streetlight',()=>{
  const home=prototypes.find(b=>b.kind==='home');
  const sw=home.lighting.switches.find(s=>s.role==='outside'),porch=home.lighting.fixtures.find(f=>f.model==='porch');
  const p=v(home.origin.x+home.front.x*2,1.8,home.origin.z+home.front.z*2);
  const lamps=[{x:p.x,z:p.z}];
  const view=makeBuildingView([home],()=>{},undefined,{themeManaged:true,lamps});
  const {lighting}=view,pool=makeLocalLights(),renderer={shadowMap:{}};
  const frame=t=>{
    pool.setSources([...lighting.activeSources.values()],lighting.takeSwitchChanges(),12);
    pool.update(t,p,p,renderer,0,true);
    assert.equal(new Set(pool.slots.filter(s=>s.id).map(s=>s.id)).size,pool.stats().active);
  };
  try{
    view.night(true);assert.equal(lighting.containsInterior(p),false);
    const baseline=new Map(lighting.activeSources);
    frame(0);
    view.setLight(sw.circuit,true,p,12);
    const panes=[...lighting.activeSources.values()].filter(s=>s.kind==='window-in'&&s.intensity>baseline.get(s.id)?.intensity);
    assert.ok(panes.length>0);
    frame(100);
    assert.equal(pool.coverage.get(porch.id),1);
    for(const pane of panes)assert.equal(pool.coverage.get(pane.id),1,'existing partially faded map is reused immediately');
    const onMaps=pool.stats().shadowUpdates;
    view.setLight(sw.circuit,false,p,12);frame(116);
    assert.ok(!pool.coverage.has(porch.id));
    for(const pane of panes){
      const slot=pool.slots.find(s=>s.id===pane.id);
      assert.equal(slot.light.intensity,baseline.get(pane.id).intensity);
      assert.ok(slot.light.intensity>0);
    }
    assert.equal(pool.stats().shadowUpdates,onMaps,'unchanged pane cameras keep their maps');
    view.setLight(sw.circuit,true,p,12);view.setLight(sw.circuit,false,p,12);frame(132);
    assert.equal(pool.stats().shadowUpdates,onMaps);
    assert.ok(!pool.coverage.has(porch.id));
    view.setLight(sw.circuit,true,p,12);frame(148);
    assert.equal(pool.coverage.get(porch.id),1);
  }finally{pool.dispose();view.dispose();}
});

test('the radius measures camera to switch in 3D only when the circuit changes',()=>{
  const b=prototypes.find(b=>b.kind==='home'),sw=b.lighting.switches.find(s=>s.role==='outside');
  const baseY=.232,view=makeBuildingView([b],()=>{},undefined,{themeManaged:true,baseY});
  const {lighting}=view,pool=makeLocalLights(),renderer={shadowMap:{}};
  const eye=v(sw.position.x,baseY+sw.local.y,sw.position.z),porch=b.lighting.fixtures.find(f=>f.model==='porch');
  const at=d=>eye.clone().add(v(0,d,0));
  try{
    view.night(true);
    view.setLight(sw.circuit,true,at(12),12);
    const ids=lighting.takeSwitchChanges();
    assert.ok(ids.has(porch.id));
    assert.ok([...lighting.activeSources.values()].some(s=>s.kind==='window-in'&&ids.has(s.id)));
    assert.equal(lighting.takeSwitchChanges(),null);
    view.setLight(sw.circuit,false,eye,0);
    assert.equal(lighting.takeSwitchChanges(),null,'zero disables the exception even at the switch');
    view.setLight(sw.circuit,true,at(12.01),12);
    assert.equal(lighting.takeSwitchChanges(),null,'an overhead camera cannot use the ground target as its eye');
    pool.setSources([...lighting.activeSources.values()],null,12);
    pool.update(0,at(12.01),eye,renderer);pool.update(500,eye,eye,renderer);
    assert.equal(pool.coverage.get(porch.id),.5,'crossing the boundary preserves normal fades');
    assert.equal(view.setLight(sw.circuit,true,eye,40),false);
    assert.equal(lighting.takeSwitchChanges(),null,'a repeated state is not a new switch');
    view.setLight(sw.circuit,false,at(12.01),13);
    assert.ok(lighting.takeSwitchChanges().has(porch.id));
    view.applyLightSnapshot([sw.circuit]);view.night(false);
    assert.equal(lighting.takeSwitchChanges(),null,'world snapshots and previews are not switches');
  }finally{pool.dispose();view.dispose();}
});

test('switch-off returns only nearby displaced lights immediately and leaves other fades alone',()=>{
  const p=v(0,1.7,0),pool=makeLocalLights(),renderer={shadowMap:{}};
  const lights=[lamp(1),lamp(2),lamp(7),lamp(20)],porch={...lamp(0),kind:'porch'},window={...lamp(-1),kind:'window-in'};
  const event=new Set([porch.id,window.id]);
  try{
    pool.configure('balanced');pool.setSources(lights);pool.update(0,p,p,renderer);pool.update(1100,p,p,renderer);
    pool.setSources([...lights,porch,window],event,12);pool.update(1200,p,p,renderer);
    assert.equal(pool.coverage.get(porch.id),1);assert.equal(pool.coverage.get(window.id),1);
    assert.equal(pool.stats().active,4);
    pool.setSources(lights,event,12);pool.update(1216,p,p,renderer);
    assert.equal(pool.coverage.get(lights[2].id),1);
    assert.equal(pool.coverage.has(lights[3].id),false);
    pool.update(1716,p,p,renderer);
    assert.equal(pool.coverage.get(lights[3].id),.5);
    assert.ok(!pool.coverage.has(porch.id)&&!pool.coverage.has(window.id));
  }finally{pool.dispose();}
});

test('only affected shadow maps refresh, preserving dirty flags across the cooldown and frame budget',()=>{
  const pool=makeLocalLights(),p=v(0,1.7,0),renderer={shadowMap:{}};
  const render=(time,changed)=>{
    renderer.shadowMap.needsUpdate=false;
    pool.update(time,p,p,renderer,0,true,changed);
    const pending=pool.slots.filter(s=>s.light.shadow.needsUpdate);
    assert.equal(renderer.shadowMap.needsUpdate,pending.length>0);
    for(const s of pending)s.light.shadow.needsUpdate=false;
    return pending.map(s=>s.id);
  };
  try{
    pool.setSources([lamp(0),lamp(10),lamp(40)]);
    assert.equal(render(0).length,3);
    assert.deepEqual(render(10,(x,z,radius)=>Math.hypot(x-4,z)<=radius),[]);
    assert.equal(pool.stats().dirtyShadows,2);
    assert.deepEqual(render(124),[]);
    assert.deepEqual(render(125),['lamp-0']);
    assert.deepEqual(render(126),['lamp-10']);
    assert.equal(pool.stats().dirtyShadows,0);
    assert.deepEqual(render(800),[]);
    assert.deepEqual(render(1000,()=>false),[]);
    // New source descriptors and photometric changes keep the current depth.
    pool.setSources([{...lamp(0),intensity:19,color:0xff0000,penumbra:.5},lamp(10),lamp(40)]);
    assert.deepEqual(render(1010),[]);
    assert.equal(pool.slots[0].light.intensity,19);
    assert.equal(pool.slots[0].light.color.getHex(),0xff0000);
    pool.setSources([lamp(0),{...lamp(10),position:v(10,6,0)},lamp(40)]);
    assert.deepEqual(render(1020),['lamp-10']);
    pool.invalidate();assert.equal(render(1021).length,1);
    assert.equal(pool.stats().dirtyShadows,2);
    pool.setSources([]);assert.deepEqual(render(1022),[]);assert.equal(pool.stats().dirtyShadows,0);
  }finally{pool.dispose();}
});

test('translation preselects lights in the direction of travel and settles after stopping',()=>{
  const pool=makeLocalLights(),renderer={shadowMap:{}};
  const move=(t,x,focus=x)=>pool.update(t,v(x,1.7,0),v(focus,1.7,0),renderer,0,true);
  try{
    pool.configure('balanced');
    const sources=[-15,-5,5,15,25,35].map(lamp);
    pool.setSources(sources);move(0,0);move(1000,0);
    for(let i=1;i<=14;i++)move(1000+i*50,i*.3);
    // The rear lamp would still be assigned by the normal distance ranking.
    const here=v(4.2,1.7,0),previous=new Set(sources.slice(0,4).map(s=>s.id));
    assert.ok(chooseSources(sources,here,here,4,previous,LIGHT_QUALITY.balanced,true).some(s=>s.id==='lamp--15'));
    assert.ok(pool.stats().motionLeadMeters>8);
    assert.ok(pool.slots.some(s=>s.id==='lamp--15'&&s.mixTo===0));
    for(let i=15;i<=30;i++)move(1000+i*50,i*.3);
    assert.ok(pool.slots.some(s=>s.id==='lamp-25'&&s.mixTo===1));
    assert.equal(pool.slots.length,4);
    for(let i=1;i<=70;i++)move(2500+i*50,9);
    const stable=pool.stats();assert.equal(stable.motionLeadMeters,0);
    assert.equal(stable.pending,0);assert.equal(stable.retiring,0);
    for(let i=1;i<=20;i++)move(6000+i*50,9+(i%2)*.001);
    assert.deepEqual(pool.stats(),stable);
  }finally{pool.dispose();}
});

test('motion prediction ignores orbit, large jumps and paused frames, and respects current range',()=>{
  const pool=makeLocalLights(),renderer={shadowMap:{}};
  const move=(t,x,f)=>pool.update(t,v(x,10,0),v(f,0,0),renderer,0,true);
  try{
    pool.setSources([lamp(0),lamp(215)]);
    move(0,0,5);
    for(let i=1;i<=20;i++)move(i*50,i*.3,5);
    assert.equal(pool.stats().motionLeadMeters,0);
    for(let i=1;i<=20;i++)move(1000+i*50,6+i*3,5+i*3);
    assert.ok(pool.stats().motionLeadMeters>20&&pool.stats().motionLeadMeters<=30);
    assert.ok(!pool.slots.some(s=>s.id==='lamp-215'),'forecast cannot activate out-of-range lamps');
    move(2050,250,249);assert.equal(pool.stats().motionLeadMeters,0);
    move(2100,251,250);assert.ok(pool.stats().motionLeadMeters>0);
    move(3600,252,251);assert.equal(pool.stats().motionLeadMeters,0);
  }finally{pool.dispose();}
});
