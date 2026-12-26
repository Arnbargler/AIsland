import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {DEFAULT_CONFIG,Kernel} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {homeAppearance,HOME_TEXTURE_IDS,isHomeMaterial} from '../src/client/home-appearance.js';
import {buildHomeTextures} from '../tools/home-textures.js';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import {createService} from '../src/server/index.js';

const config={...DEFAULT_CONFIG,layout:'streets',shops:2,homes:4,count:10,cars:0,buses:0};
test('original home colour and normal texture atlases regenerate consistently with identical tile layout',()=>{
  const t=buildHomeTextures();assert.deepEqual(t.atlas.regions,t.normalAtlas.regions);
  assert.deepEqual(t.manifest.materials.map(m=>m.id),HOME_TEXTURE_IDS);
  assert.equal(t.atlas.image.width,576);assert.equal(t.normalAtlas.image.height,576);
  for(const [name,bytes] of t.files){
    const actual=readFileSync(new URL('../assets/textures/homes/'+name,import.meta.url));
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(actual),name==='home-normal.png'?t.normalAtlas.image:t.atlas.image,name);
    else assert.equal(actual.toString(),bytes);
  }
  const {image}=t.normalAtlas;
  assert.ok(image.data.some((v,i)=>i%3===0&&v!==128),'has derived relief');
});

test('enhancement is local render-only, for both roof axes; source glass, portals, lots and grocery parts are unchanged',()=>{
  const k=new Kernel(config),before=k.digest(),c=k.world.streetGeometry,original=JSON.stringify(c);
  for(const b of c.buildings){
    const parts=homeAppearance(b);
    if(b.kind==='shop'){assert.equal(parts,b.parts);assert.ok(!parts.some(p=>isHomeMaterial(p.material)));continue;}
    assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
    assert.equal(parts.filter(p=>p.kind==='gable').length,1);
    const base=b.parts.find(p=>p.kind==='gable'),roof=parts.find(p=>p.kind==='gable');
    assert.equal(base.axis,roof.axis);assert.equal(base.maxY,roof.maxY);
    assert.ok(roof.maxX>base.maxX&&roof.minZ<base.minZ);
    assert.deepEqual(parts.filter(p=>p.material==='glass'),b.parts.filter(p=>p.material==='glass'));
    const extra=parts.filter(p=>p.id.startsWith('decor-'));
    assert.equal(extra.length,58);assert.ok(extra.every(p=>!p.solid));
    // No added ground-level part intersects the central front entry.
    const intrusion=extra.filter(p=>p.kind==='box'&&p.minY<2.28&&p.maxZ>-.12&&p.minZ<.4&&p.minX<.85&&p.maxX>-.85);
    assert.equal(intrusion.length,0);
  }
  assert.equal(JSON.stringify(c),original);assert.equal(k.digest(),before);assert.ok(k.verify());
});

test('home material shaders share colour/normal maps; trim, glazing, grocery baseline and roof hiding stay separate',async()=>{
  const c=compileWorld(generateWorld(config)).streetGeometry,t=buildHomeTextures(),old=new THREE.Texture(),color=new THREE.Texture(),normal=new THREE.Texture(),curtain=new THREE.Texture();
  const tiles=new Map(t.manifest.materials.map(m=>[m.id,{region:new THREE.Vector4(0,0,.45,.45),metres:new THREE.Vector2(...m.tileMeters),pixels:new THREE.Vector2(256,256),mean:new THREE.Vector3(.4,.4,.4)}]));
  const oldIds=['wall-brick','cream-stone','shop-floor','grocer-sign','produce-apples','produce-oranges','produce-greens','produce-carrots','cold-stock'];
  const legacy=new Map(oldIds.map(id=>[id,{region:new THREE.Vector4(0,0,.3,.3),metres:new THREE.Vector2(1,1),pixels:new THREE.Vector2(256,256),mean:new THREE.Vector3(.4,.4,.4)}]));
  let status;
  const view=makeBuildingView(c.buildings,()=>{},async()=>({texture:old,tiles:legacy,padding:16}),{homeAtlasLoader:async()=>({texture:color,normal,tiles,padding:16}),curtainLoader:async()=>curtain,onHomeStatus:s=>status=s});
  try{
    await new Promise(r=>setImmediate(r));assert.equal(status,'loaded');
    const meshes=view.group.children,home=meshes.filter(m=>m.userData.homeExterior),others=meshes.filter(m=>!m.userData.homeExterior);
    const materials=[...new Set(home.map(m=>m.material))];assert.ok(home.length>0);
    assert.equal(materials.filter(m=>m.map===color).length,4);
    for(const m of materials.filter(m=>m.map===color)){
      assert.ok(m.isMeshStandardMaterial);assert.equal(m.normalMap,normal);
      const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
      m.onBeforeCompile(shader);assert.match(shader.fragmentShader,/textureGrad\(normalMap, sampleUV/);assert.match(shader.fragmentShader,/smoothstep\(28\.0, 75\.0, length\(vViewPosition\)\)/);
      assert.equal(shader.fragmentShader.includes('#include <normal_fragment_maps>'),false);
    }
    for(const mesh of home){
      const a=mesh.geometry.attributes;assert.equal(a.color.count,a.position.count);
      assert.ok(Object.values(a).every(attr=>attr.array.every(Number.isFinite)));
    }
    assert.ok(others.some(m=>m.material.map===old&&m.material.name==='wall-brick'));
    assert.ok(others.every(m=>m.material.normalMap!==normal));
    view.homeShadows(true);assert.ok(home.every(m=>m.castShadow&&m.receiveShadow));assert.ok(others.every(m=>!m.castShadow));
    view.homeShadows(false);assert.ok(home.every(m=>!m.castShadow));
    view.hideRoofs(true);assert.ok(home.some(m=>!m.visible));assert.ok(view.windows.meshes.every(m=>m.visible));
    assert.ok([...view.furnitureInstances.values()].flat().every(i=>i.mesh.visible));
    view.hideRoofs(false);assert.ok(home.every(m=>m.visible));
    assert.equal(view.windows.windows.size,c.buildings.reduce((n,b)=>n+b.windows.length,0));
  }finally{view.dispose();for(const m of [old,color,normal,curtain])m.dispose();}
});

test('home art modules and both atlases are served by existing LAN service',async()=>{
  const s=await createService({config,port:0,log:()=>{}});
  try{
    for(const [path,type] of [['/home-appearance.js','text/javascript'],['/home-material.js','text/javascript'],['/homes/manifest.json','application/json'],['/homes/home-atlas.png','image/png'],['/homes/home-normal.png','image/png']]){
      const r=await fetch('http://127.0.0.1:'+s.address.port+path);assert.ok(r.ok,path);assert.ok(r.headers.get('content-type').startsWith(type));assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    assert.ok((await s.command('verify')).ok);
  }finally{await s.close();}
});
