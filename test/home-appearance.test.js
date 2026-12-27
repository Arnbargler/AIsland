import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {compileWorld} from '../src/shared/world.js';
import {generateWorld} from './legacy-homes.js';
import {DEFAULT_CONFIG,Kernel} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {homeAppearance,HOME_TEXTURE_IDS,isHomeMaterial} from '../src/client/home-appearance.js';
import {HOME_FINISHES,HOME_PALETTES,HOME_SHELL_OPTIONS,compileHomeFinishes} from '../src/shared/home-finishes.js';
import {brickPigmentMask,brickPigmentStats} from '../src/client/home-material.js';
import {buildHomeTextures} from '../tools/home-textures.js';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import {createService} from '../src/server/index.js';

const config={...DEFAULT_CONFIG,layout:'streets',shops:2,homes:4,count:10,cars:0,buses:0};
function brickPixels(t){
  const {x,y,width,height}=t.manifest.materials.find(m=>m.id==='home-brick').atlasRegionPx;
  const image=t.atlas.image,rgba=new Uint8Array(width*height*4);
  for(let row=0;row<height;row++)for(let col=0;col<width;col++){
    const src=3*((y+row)*image.width+x+col),dst=4*(row*width+col);
    rgba.set(image.data.subarray(src,src+3),dst);rgba[dst+3]=255;
  }
  return rgba;
}
test('brick pigment mask retains neutral mortar, and distant average matches recoloured texels',()=>{
  const rgba=brickPixels(buildHomeTextures()),stats=brickPigmentStats(rgba);
  const color=new THREE.Color(),luma=new THREE.Vector3(.2126,.7152,.0722);
  const sample=(r,g,b)=>color.setRGB(r/255,g/255,b/255,THREE.SRGBColorSpace);
  sample(136,75,47);assert.ok(brickPigmentMask(color.r,color.g)>.95);
  sample(157,135,110);assert.ok(brickPigmentMask(color.r,color.g)<.05);
  assert.ok(stats.coverage>.5&&stats.coverage<.95);
  assert.ok(stats.meanLuminance>0);
  for(const target of [new THREE.Color(0xc7a67c),new THREE.Color(0x814155)]){
    const total=new THREE.Vector3(),rgb=new THREE.Vector3(),paint=new THREE.Vector3();let neutral=0;
    for(let i=0;i<rgba.length;i+=4){
      sample(rgba[i],rgba[i+1],rgba[i+2]);rgb.set(color.r,color.g,color.b);
      const mask=brickPigmentMask(rgb.x,rgb.y);
      paint.set(target.r,target.g,target.b).multiplyScalar(rgb.dot(luma)/stats.meanLuminance);
      const original=rgb.clone();rgb.lerp(paint,mask);total.add(rgb);
      if(mask===0){neutral++;assert.deepEqual(rgb,original);}
    }
    assert.ok(neutral>1000);
    total.divideScalar(rgba.length/4);
    const distant=stats.mortarMean.clone().addScaledVector(new THREE.Vector3(target.r,target.g,target.b),stats.coverage);
    assert.ok(total.distanceTo(distant)<1e-10);
  }
});
test('original home colour and normal texture atlases regenerate consistently with identical tile layout',()=>{
  const t=buildHomeTextures();assert.deepEqual(t.atlas.regions,t.normalAtlas.regions);
  assert.deepEqual(t.manifest.materials.map(m=>m.id),HOME_TEXTURE_IDS);
  assert.equal(t.atlas.image.width,864);assert.equal(t.normalAtlas.image.height,576);
  for(const [name,bytes] of t.files){
    const actual=readFileSync(new URL('../assets/textures/homes/'+name,import.meta.url));
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(actual),name==='home-normal.png'?t.normalAtlas.image:t.atlas.image,name);
    else assert.equal(actual.toString(),bytes);
  }
  const {image}=t.normalAtlas;
  assert.ok(image.data.some((v,i)=>i%3===0&&v!==128),'has derived relief');
});

test('enhancement is local render-only, for both roof axes; source glass, portals, lots and grocery parts are unchanged',()=>{
  const k=new Kernel(config,generateWorld(config)),before=k.digest(),c=k.world.streetGeometry,original=JSON.stringify(c);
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
  tiles.get('home-brick').brickPigment=brickPigmentStats(brickPixels(t));
  const oldIds=['wall-brick','cream-stone','shop-floor','grocer-sign','produce-apples','produce-oranges','produce-greens','produce-carrots','cold-stock'];
  const legacy=new Map(oldIds.map(id=>[id,{region:new THREE.Vector4(0,0,.3,.3),metres:new THREE.Vector2(1,1),pixels:new THREE.Vector2(256,256),mean:new THREE.Vector3(.4,.4,.4)}]));
  let status;
  const view=makeBuildingView(c.buildings,()=>{},async()=>({texture:old,tiles:legacy,padding:16}),{homeAtlasLoader:async()=>({texture:color,normal,tiles,padding:16}),curtainLoader:async()=>curtain,onHomeStatus:s=>status=s});
  try{
    await new Promise(r=>setImmediate(r));assert.equal(status,'loaded');
    const meshes=view.group.children.filter(m=>m.isMesh),home=meshes.filter(m=>m.userData.homeExterior),others=meshes.filter(m=>!m.userData.homeExterior);
    const materials=[...new Set(home.map(m=>m.material))];assert.ok(home.length>0);
    assert.equal(materials.filter(m=>m.map===color).length,6);
    for(const m of materials.filter(m=>m.map===color)){
      assert.ok(m.isMeshStandardMaterial);assert.equal(m.normalMap,normal);
      const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
      m.onBeforeCompile(shader);assert.match(shader.fragmentShader,/textureGrad\(normalMap, sampleUV/);assert.match(shader.fragmentShader,/smoothstep\(28\.0, 75\.0, length\(vViewPosition\)\)/);
      assert.equal(shader.fragmentShader.includes('#include <normal_fragment_maps>'),false);
      if(m.name==='home-brick'){
        assert.match(shader.fragmentShader,/smoothstep\(0\.4, 0\.6/);
        assert.match(shader.fragmentShader,/mix\(texel, pigment, pigmentMask\)/);
        assert.match(shader.fragmentShader,/brickMortarMean \+ vColor.rgb \* brickPigmentCoverage/);
        assert.ok(!shader.fragmentShader.includes('#include <color_fragment>'));
        assert.match(shader.vertexShader,/homeBrickShade = normal.y/);
        assert.equal(shader.uniforms.brickPigmentCoverage.value,tiles.get('home-brick').brickPigment.coverage);
        assert.equal(m.customProgramCacheKey(),'aisland-home-atlas-brick-v2|room-light-v4');
      }else if(['home-siding-photo','home-shingles'].includes(m.name)){
        assert.match(shader.fragmentShader,/diffuseColor.rgb \*= mix\(homeTone, 1.0,/);
        assert.equal(m.customProgramCacheKey(),'aisland-home-atlas-shell-v2|room-light-v4');
      }else assert.equal(m.customProgramCacheKey(),'aisland-home-atlas-normal-v1|room-light-v4');
    }
    for(const mesh of home){
      const a=mesh.geometry.attributes;assert.equal(a.color.count,a.position.count);
      assert.ok(Object.values(a).every(attr=>attr.array.every(Number.isFinite)));
    }
    assert.ok(others.some(m=>m.material.map===old&&m.material.name==='wall-brick'));
    assert.ok(others.filter(m=>!m.userData.furnitureFinish).every(m=>m.material.normalMap!==normal));
    assert.ok(others.some(m=>m.userData.furnitureFinish&&m.material.name==='home-wood'&&m.material.normalMap===normal));
    view.homeShadows(true);assert.ok(home.every(m=>m.castShadow&&m.receiveShadow));assert.ok(others.every(m=>!m.castShadow));
    view.homeShadows(false);assert.ok(home.every(m=>!m.castShadow));
    view.hideRoofs(true);assert.ok(home.some(m=>!m.visible));assert.ok(view.windows.meshes.every(m=>m.visible));
    assert.ok([...view.furnitureInstances.values()].flat().every(i=>i.mesh.visible));
    view.hideRoofs(false);assert.ok(home.every(m=>m.visible));
    assert.equal(view.windows.windows.size,c.buildings.reduce((n,b)=>n+b.windows.length,0));
  }finally{view.dispose();for(const m of [old,color,normal,curtain])m.dispose();}
});

test('home art modules and exterior and interior atlases are served by existing LAN service',async()=>{
  const s=await createService({config,port:0,log:()=>{}});
  try{
    for(const [path,type] of [['/shared/home-finishes.js','text/javascript'],['/home-appearance.js','text/javascript'],['/home-material.js','text/javascript'],['/homes/manifest.json','application/json'],['/homes/home-atlas.png','image/png'],['/homes/home-normal.png','image/png'],['/shared/home-interiors.js','text/javascript'],['/home-interior-view.js','text/javascript'],['/interior-material.js','text/javascript'],['/interiors/manifest.json','application/json'],['/interiors/interior-atlas.png','image/png']]){
      const r=await fetch('http://127.0.0.1:'+s.address.port+path);assert.ok(r.ok,path);assert.ok(r.headers.get('content-type').startsWith(type));assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    assert.ok((await s.command('verify')).ok);
  }finally{await s.close();}
});

test('seeded home palettes have stable coordinated finishes and do not alter shops, curtains or RNG',()=>{
  const w=generateWorld({...config,homes:16}),buildings=compileWorld(w).streetGeometry.buildings;
  const round=compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry.buildings;
  assert.deepEqual(round,buildings);
  for(const b of buildings){
    if(b.kind==='shop'){assert.equal(b.appearance,undefined);assert.ok(b.windows.every(w=>w.finish===undefined));continue;}
    const roles=HOME_PALETTES[b.appearance.palette];
    assert.deepEqual(b.appearance.roles,roles);
    for(const w of b.windows)assert.deepEqual(w.finish,{frame:roles.windowFrame,sill:roles.windowSill,shutter:roles.shutter});
    const parts=homeAppearance(b);
    for(const [role,source] of Object.entries({brick:'wall-brick',siding:'house-siding',roof:'roof'})){
      const finish=b.appearance.shell[role];assert.ok(HOME_SHELL_OPTIONS[role].includes(finish));
      for(const p of b.parts.filter(p=>p.material===source)){
        const rendered=parts.find(q=>q.id===p.id);
        assert.equal(rendered.finish,finish);assert.equal(rendered.material,HOME_FINISHES[finish].surface);
        assert.equal(rendered.tint,HOME_FINISHES[finish].color);
      }
    }
    for(const p of parts.filter(p=>p.finishRole)){
      const expected=p.windowPart?b.windows.find(w=>w.part===p.windowPart).finish[p.finishRole]:roles[p.finishRole];
      assert.equal(p.finish,expected);assert.equal(p.material,HOME_FINISHES[expected].surface);
    }
  }
  const b=buildings.find(b=>b.kind==='home');
  const bySeed=new Set(Array.from({length:40},(_,seed)=>compileHomeFinishes(b,seed).appearance.palette));
  assert.equal(bySeed.size,Object.keys(HOME_PALETTES).length);
  const appearances=Array.from({length:120},(_,seed)=>compileHomeFinishes(b,seed).appearance);
  for(const [role,choices] of Object.entries(HOME_SHELL_OPTIONS))assert.deepEqual(new Set(appearances.map(a=>a.shell[role])),new Set(choices));
  for(const roof of HOME_SHELL_OPTIONS.roof)assert.ok(appearances.filter(a=>a.shell.roof===roof).some(a=>a.shell.brick==='brick-burgundy'));
  const unchanged=compileHomeFinishes(b,42).appearance,override=compileHomeFinishes(b,42,{shell:{roof:'roof-grey'}}).appearance;
  assert.deepEqual(override,{...unchanged,shell:{...unchanged.shell,roof:'roof-grey'}});
});

test('authored palette and per-component/per-window overrides round trip; invalid edits reject; geometry stays identical',()=>{
  const w=generateWorld(config),original=compileWorld(w).streetGeometry;
  const originalHome=original.buildings.find(b=>b.kind==='home'),part=originalHome.windows[0].part;
  const edited=structuredClone(w),placement=edited.streets.buildings.find(p=>p.id===originalHome.id);
  placement.appearance={palette:'natural',shell:{brick:'brick-buff',siding:'siding-blue',roof:'roof-brown'},roles:{door:'paint-green',fascia:'paint-white'},windows:{[part]:{frame:'stain-walnut',sill:'limestone'}}};
  const compiled=compileWorld(edited).streetGeometry,b=compiled.buildings.find(b=>b.id===originalHome.id);
  assert.deepEqual(compileWorld(JSON.parse(JSON.stringify(edited))).streetGeometry,compiled);
  assert.deepEqual(b.appearance.shell,placement.appearance.shell);
  assert.equal(b.appearance.palette,'natural');assert.equal(b.appearance.roles.door,'paint-green');
  assert.deepEqual(b.windows[0].finish,{frame:'stain-walnut',sill:'limestone',shutter:'stain-oak'});
  assert.ok(b.windows.slice(1).every(w=>w.finish.frame==='stain-oak'&&w.finish.sill==='stain-oak'));
  assert.deepEqual(b.windows.map(({finish,...w})=>w),originalHome.windows.map(({finish,...w})=>w));
  for(const key of ['walls','navigation','bounds','parking','furniture','slots','parts'])assert.deepEqual(b[key],originalHome[key],key);
  const render=homeAppearance(b),unpaint=parts=>parts.map(({material,finish,tint,...geometry})=>geometry);
  assert.deepEqual(unpaint(render),unpaint(homeAppearance(originalHome)));
  assert.equal(render.find(p=>p.id==='decor-window-0-sill').finish,'limestone');
  assert.equal(render.find(p=>p.id==='decor-window-0-jamb-left').finish,'stain-walnut');
  assert.equal(render.find(p=>p.id==='decor-door-left').finish,'paint-green');
  assert.ok(render.filter(p=>p.id.startsWith('decor-fascia-')||p.id.startsWith('decor-rake-')).every(p=>p.finish==='paint-white'));
  for(const appearance of [null,{palette:'unknown'},{roles:{door:'missing'}},{roles:{random:'paint-white'}},{windows:{missing:{frame:'paint-white'}}},{windows:{[part]:{glass:'paint-white'}}},{windows:{[part]:{sill:null}}},{shell:null},{shell:{roof:'paint-white'}},{shell:{brick:'siding-sage'}},{shell:{unknown:'brick-red'}},{roles:{door:'brick-buff'}},{windows:{[part]:{sill:'roof-grey'}}}]){
    placement.appearance=appearance;assert.throws(()=>compileWorld(edited),/Invalid building appearance/);
  }
  delete placement.appearance;
  edited.streets.buildings.find(p=>p.id.startsWith('shop-')).appearance={palette:'natural'};
  assert.throws(()=>compileWorld(edited),/appearance currently supported for homes only/);
});

test('all five exterior palettes share wood/stone regional batches alongside bounded interior geometry',()=>{
  const buildings=compileWorld(generateWorld({...config,seed:42,shops:50,homes:64})).streetGeometry.buildings;
  const never=()=>new Promise(()=>{}),view=makeBuildingView(buildings,()=>{},never,{homeAtlasLoader:never,interiorAtlasLoader:never,curtainLoader:never});
  try{
    const counts=new Set(buildings.filter(b=>b.kind==='home').map(b=>b.appearance.palette));
    assert.equal(counts.size,5);
    const meshes=view.group.children.filter(m=>m.isMesh),wood=meshes.filter(m=>m.material.name==='home-wood');
    const stone=meshes.filter(m=>m.material.name==='home-stone');
    assert.equal(new Set(wood.map(m=>m.material)).size,1);
    assert.equal(new Set(stone.map(m=>m.material)).size,1);
    const colours=new Set();
    for(const m of wood){
      const c=m.geometry.attributes.color;
      for(let i=0;i<c.count;i++){const rgb=[c.getX(i),c.getY(i),c.getZ(i)],sum=rgb.reduce((a,b)=>a+b,0);colours.add(rgb.map(v=>Math.round(1000*v/sum)).join(','));}
    }
    // Chromaticity survives vertex contact shade. Different paint/stain
    // colours must be present in the same physical wood material's buffers.
    assert.ok(colours.size>=5);
    for(const [role,choices] of Object.entries(HOME_SHELL_OPTIONS)){
      const material=HOME_FINISHES[choices[0]].surface,group=meshes.filter(m=>m.material.name===material);
      assert.equal(new Set(group.map(m=>m.material)).size,1);
      const expected=choices.map(id=>new THREE.Color(HOME_FINISHES[id].color)),found=new Set();
      for(const m of group){
        const c=m.geometry.attributes.color;
        for(let i=0;i<c.count;i++)for(let j=0;j<expected.length;j++){
          const e=expected[j];if(Math.abs(c.getX(i)-e.r)<1e-6&&Math.abs(c.getY(i)-e.g)<1e-6&&Math.abs(c.getZ(i)-e.b)<1e-6)found.add(j);
        }
      }
      assert.equal(found.size,choices.length,role+' colours are present in unchanged regional mesh layout');
    }
    const triangles=meshes.reduce((n,m)=>n+(m.geometry.index?.count??m.geometry.attributes.position.count)/3*(m.count??1),0);
    // The three new lamp supports use 11 boxes and four material batches
    // per region (wood and metal nightstand, desk, floor base). The lamps
    // themselves are instanced separately in the lighting group.
    const regions=new Set(buildings.filter(b=>b.kind==='home').map(b=>Math.floor(b.origin.x/256)+':'+Math.floor(b.origin.z/256))).size;
    assert.equal(triangles,216044+64*12+50*16+64*11*12);
    assert.equal(meshes.length,252+regions*(1+4));
  }finally{view.dispose();}
});
