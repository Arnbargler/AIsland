import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {VISUAL_THEMES,DEFAULT_VISUAL_THEME,themeTint} from '../src/shared/visual-themes.js';
import {HOME_FINISHES} from '../src/shared/home-finishes.js';
import {INTERIOR_FINISHES,INTERIOR_SURFACES} from '../src/shared/home-interiors.js';
import {FURNITURE_FINISHES} from '../src/shared/furniture-finishes.js';
import {CURTAIN_STYLES} from '../src/shared/windows.js';
import {compileWorld} from '../src/shared/world.js';
import {legacyWorld as generateWorld} from './legacy-homes.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeStreetView} from '../src/client/street-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {loadVisualTheme,resolveThemePatches,createTextureCache} from '../src/client/theme-loader.js';
import {buildThemeTextures} from '../tools/theme-textures.js';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import {createService} from '../src/server/index.js';

const root=new URL('../assets/textures/',import.meta.url),read=p=>readFileSync(new URL(p,root));
const baseNames=['street','buildings','homes','interiors','curtains'],manifests=Object.fromEntries(baseNames.map(f=>[f,JSON.parse(read(f+'/manifest.json'))]));
manifests.homeNormal=manifests.homes;
const configs={...DEFAULT_CONFIG,layout:'streets',homes:8,shops:2,cars:0,buses:0,count:10,seed:42};
const sampleWorld=generateWorld(configs),compiled=compileWorld(sampleWorld).streetGeometry;
test('contemporary palette is the only style, with stable finishes and curtain IDs',()=>{
  assert.deepEqual(Object.keys(VISUAL_THEMES),['modern']);
  assert.equal(DEFAULT_VISUAL_THEME,'modern');
  assert.throws(()=>buildThemeTextures('1980s'),/No overlay/);
  const catalog={...HOME_FINISHES,...INTERIOR_FINISHES,...FURNITURE_FINISHES};
  for(const theme of Object.values(VISUAL_THEMES)){
    for(const [id,color] of Object.entries(theme.finishTints)){
      assert.ok(Object.hasOwn(catalog,id),id);
      assert.ok(Number.isInteger(color)&&color>=0&&color<=0xffffff,id);
    }
    assert.deepEqual(theme.curtainStyles.map(s=>s.id),CURTAIN_STYLES.map(s=>s.id));
  }
});
test('both theme override sheets regenerate exactly; all patches match canonical tile dimensions and padded edges',()=>{
  for(const id of Object.keys(VISUAL_THEMES)){
    const t=buildThemeTextures(id),sizes={'large.png':t.large,'small.png':t.small,'curtains.png':t.curtains};
    for(const [file,bytes] of t.files){
      const actual=read('themes/'+id+'/'+file);
      if(file==='manifest.json')assert.equal(actual.toString(),bytes);else assertSamePixels(decodeGeneratedPng(actual),sizes[file],file);
    }
    const patches=resolveThemePatches(t.manifest,manifests,sizes);
    assert.equal([...patches.values()].flat().length,25);
    for(const group of t.manifest.sheets)for(const patch of group.patches){
      const {data,width}=sizes[group.file],{source,family}=patch,p=manifests[family].atlas.paddingPixels,n=source.width-2*p;
      const payload=Buffer.alloc(n*n*3);
      for(let row=0;row<n;row++)data.copy(payload,row*n*3,3*((source.y+p+row)*width+source.x+p),3*((source.y+p+row)*width+source.x+p+n));
      assert.equal(createHash('sha256').update(payload).digest('hex'),patch.rgbSha256);
      const pixel=(x,y)=>data.subarray(3*(y*width+x),3*(y*width+x)+3);
      assert.deepEqual(pixel(source.x+p-1,source.y+p),pixel(source.x+p+n-1,source.y+p));
    }
    const invalid=structuredClone(t.manifest);invalid.sheets[0].patches[0].source.width--;
    assert.throws(()=>resolveThemePatches(invalid,manifests,sizes),/Invalid patch bounds/);
    const duplicate=structuredClone(t.manifest);duplicate.sheets[0].patches.push(duplicate.sheets[0].patches[0]);
    assert.throws(()=>resolveThemePatches(duplicate,manifests,sizes),/Invalid theme patch/);
  }
});
// Browser-independent in-memory implementation of the exact unscaled RGB
// Canvas2D operations used by the loader. Exercises data composition and
// atlas analysis, not actual browser/WebGL rendering.
function fakeCanvas(){
  const canvas={width:0,height:0,data:null};
  canvas.getContext=()=>{
    canvas.data??=Buffer.alloc(canvas.width*canvas.height*3);
    return {
      drawImage(src,...args){
        let sx=0,sy=0,w=src.width,h=src.height,dx,dy;
        if(args.length===2)[dx,dy]=args;else {let dw,dh;[sx,sy,w,h,dx,dy,dw,dh]=args;assert.equal(dw,w);assert.equal(dh,h);}
        for(let row=0;row<h;row++)src.data.copy(canvas.data,3*((dy+row)*canvas.width+dx),3*((sy+row)*src.width+sx),3*((sy+row)*src.width+sx+w));
      },
      getImageData(x,y,w,h){
        const data=new Uint8Array(w*h*4);
        for(let j=0;j<h;j++)for(let i=0;i<w;i++){
          const a=3*((y+j)*canvas.width+x+i),b=4*(j*w+i);data.set(canvas.data.subarray(a,a+3),b);data[b+3]=255;
        }
        return {data};
      }
    };
  };
  return canvas;
}
function rgbTile(image,r){
  const a=Buffer.alloc(r.width*r.height*3);
  for(let y=0;y<r.height;y++)image.data.copy(a,y*r.width*3,3*((r.y+y)*image.width+r.x),3*((r.y+y)*image.width+r.x+r.width));
  return a;
}
test('real pack loader composes identical atlas layouts, changes only allowed tiles and retains photographic stock',async()=>{
  const original={fetch:globalThis.fetch,Image:globalThis.Image,document:globalThis.document};
  const opened=[];
  globalThis.fetch=async path=>({ok:true,json:async()=>JSON.parse(read(path.slice(1)))});
  globalThis.Image=class {set src(url){queueMicrotask(()=>{try{const im=decodeGeneratedPng(read(url.slice(1)));Object.assign(this,im);this.onload();}catch{this.onerror();}});}};
  globalThis.document={createElement:()=>fakeCanvas()};
  try{
    await assert.rejects(loadVisualTheme('1950s'),/Unknown visual theme/);
    const source={street:'street/street-atlas.png',buildings:'buildings/building-atlas.png',homes:'homes/home-atlas.png',
      homeNormal:'homes/home-normal.png',interiors:'interiors/interior-atlas.png',curtains:'curtains/curtain-atlas.png'};
    const originalImages=Object.fromEntries(Object.entries(source).map(([k,v])=>[k,decodeGeneratedPng(read(v))]));
    const base=family=>originalImages[family];
    for(const id of Object.keys(VISUAL_THEMES)){
      const next=await loadVisualTheme(id);opened.push(next);
      const atlas=family=>family==='homeNormal'?next.homes.normal:family==='curtains'?next.curtains:next[family].texture;
      const manifest=JSON.parse(read('themes/'+id+'/manifest.json')),replacements=new Map(manifest.sheets.flatMap(s=>s.patches.map(p=>[p.family+':'+p.id,p.rgbSha256])));
      for(const [family,m] of Object.entries(manifests)){
        assert.equal(atlas(family).image.width,base(family).width);
        assert.equal(atlas(family).image.height,base(family).height);
        if(family==='curtains')continue;
        for(const tile of m.materials){
          const a=rgbTile(base(family),tile.atlasRegionPx),b=rgbTile(atlas(family).image,tile.atlasRegionPx),sha=replacements.get(family+':'+tile.id);
          if(sha){assert.equal(createHash('sha256').update(b).digest('hex'),sha);assert.notDeepEqual(a,b);}
          else assert.deepEqual(a,b,family+':'+tile.id);
        }
      }
      assert.notDeepEqual(base('curtains').data,next.curtains.image.data);
    }
  }finally{opened.forEach(p=>p.dispose());Object.assign(globalThis,original);}
});

function mockPack(id,mean){
  const texture=()=>new THREE.Texture(),tile={region:new THREE.Vector4(0,0,.25,.25),metres:new THREE.Vector2(1,1),pixels:new THREE.Vector2(128,128),mean:new THREE.Vector3(mean,mean,mean)};
  const atlas=ids=>({texture:texture(),padding:8,tiles:new Map(ids.map(id=>[id,{...tile}]))});
  const homes=atlas(manifests.homes.materials.map(m=>m.id));homes.normal=texture();homes.tiles.get('home-brick').brickPigment={coverage:.8,meanLuminance:mean,mortarMean:new THREE.Vector3(.1,.1,.1)};
  const pack={theme:VISUAL_THEMES[id],street:atlas(manifests.street.materials.map(m=>m.id)),buildings:atlas(manifests.buildings.materials.map(m=>m.id)),homes,interiors:atlas(Object.keys(INTERIOR_SURFACES)),curtains:texture()};
  pack.dispose=()=>{for(const a of [pack.street,pack.buildings,pack.homes,pack.interiors])a.texture.dispose();pack.homes.normal.dispose();pack.curtains.dispose();};return pack;
}
test('contemporary texture application retains geometry, triangle counts, instance identities, window flags and roof inspection',()=>{
  const first=mockPack('modern',.3),modern=mockPack('modern',.5);
  first.theme={finishTints:{},materialColors:{},curtainStyles:CURTAIN_STYLES};
  const street=makeStreetView(sampleWorld,()=>{},undefined,{themeManaged:true}),view=makeBuildingView(compiled.buildings,()=>{},undefined,{themeManaged:true});
  try{
    const source=JSON.stringify(compiled),meshes=[...view.group.children.filter(m=>m.isMesh),...street.group.children];
    const geometries=meshes.map(m=>m.geometry),positions=meshes.map(m=>m.geometry.attributes.position.array),indices=meshes.map(m=>m.geometry.index?.array);
    const triangles=()=>meshes.reduce((n,m)=>n+(m.isMesh?(m.geometry.index?.count??m.geometry.attributes.position.count)/3*(m.isInstancedMesh?m.count:1):0),0);
    const count=triangles(),identities=view.furnitureInstances,curtains=[...view.windows.windows.keys()].slice(0,3);
    view.applyCurtainSnapshot(curtains);view.hideRoofs(true);const visible=meshes.map(m=>m.visible);
    const apply=pack=>{street.applyVisualTheme(pack);view.applyVisualTheme(pack);};
    apply(first);
    const colors=meshes.map(m=>m.geometry.attributes.color?.array.slice()),inst=meshes.map(m=>m.instanceColor?.array.slice());
    const glassColors=view.windows.meshes.map(m=>m.geometry.attributes.curtainTint.array.slice());
    const brick=meshes.find(m=>m.material.name==='home-brick'),sign=meshes.find(m=>m.material.name==='grocer-sign');
    let released=0;brick.material.addEventListener('dispose',()=>released++);
    for(const pack of [modern]){
      apply(pack);
      assert.equal(brick.material.map,pack.homes.texture);assert.equal(brick.material.normalMap,pack.homes.normal);assert.equal(sign.material.map,pack.buildings.texture);
      assert.equal(triangles(),count);assert.deepEqual(meshes.map(m=>m.visible),visible);
      assert.ok(meshes.some((m,i)=>colors[i]&&m.geometry.attributes.color.array.some((v,j)=>Math.abs(v-colors[i][j])>1e-4)));
      assert.ok(meshes.some((m,i)=>inst[i]&&m.instanceColor.array.some((v,j)=>Math.abs(v-inst[i][j])>1e-4)));
      const shirt=compiled.buildings.find(b=>b.kind==='home').furniture.find(f=>f.placement==='sofa');
      const item=view.furnitureInstances.get(shirt.id).find(({mesh})=>mesh.userData.finishRole==='upholstery'),c=new THREE.Color();item.mesh.getColorAt(item.index,c);
      assert.equal(c.getHex(),themeTint(pack.theme,shirt.appearance.upholstery,FURNITURE_FINISHES[shirt.appearance.upholstery].color));
      assert.deepEqual([...view.windows.windows.values()].filter(s=>s.closed).map(s=>s.descriptor.id),curtains);
      const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};brick.material.onBeforeCompile(shader);
      assert.equal(shader.uniforms.brickPigmentLuma.value,pack.homes.tiles.get('home-brick').brickPigment.meanLuminance);
    }
    assert.equal(released,1,'old cached atlas shader released');
    assert.ok(view.windows.meshes.some((m,i)=>m.geometry.attributes.curtainTint.array.some((v,j)=>Math.abs(v-glassColors[i][j])>1e-4)));
    apply(first);
    for(let i=0;i<meshes.length;i++){
      assert.equal(meshes[i].geometry,geometries[i]);assert.equal(meshes[i].geometry.attributes.position.array,positions[i]);assert.equal(meshes[i].geometry.index?.array,indices[i]);
      if(colors[i])assert.ok(meshes[i].geometry.attributes.color.array.every((v,j)=>Math.abs(v-colors[i][j])<1e-7));
      if(inst[i])assert.deepEqual(meshes[i].instanceColor.array,inst[i]);
    }
    view.windows.meshes.forEach((m,i)=>assert.deepEqual(m.geometry.attributes.curtainTint.array,glassColors[i]));
    assert.equal(view.furnitureInstances,identities);assert.equal(JSON.stringify(compiled),source);
  }finally{street.dispose();view.dispose();first.dispose();modern.dispose();}
});
test('world resets share one contemporary texture download and can retry failed loads',async()=>{
  const pack={theme:VISUAL_THEMES.modern},installed=[],errors=[];
  let requests=0;
  const cache=createTextureCache({
    load:async()=>{if(++requests===1)throw Error('offline');return pack;},
    install:p=>installed.push(p),onError:message=>errors.push(message)
  });
  const first=cache.apply();
  assert.equal(first,cache.apply());
  await first;
  assert.deepEqual(errors,['offline']);assert.equal(cache.current,null);
  const retry=cache.apply();
  assert.equal(retry,cache.apply());
  await retry;
  assert.equal(cache.current,pack);
  cache.apply();
  assert.deepEqual(installed,[pack,pack]);assert.equal(requests,2);
});
test('only registered visual theme assets and client modules are served',async()=>{
  const service=await createService({config:{...DEFAULT_CONFIG,count:10},port:0,log:()=>{}});
  try{
    const url='http://127.0.0.1:'+service.address.port;
    for(const path of ['/theme-loader.js','/shared/visual-themes.js','/building-controls.js',...Object.keys(VISUAL_THEMES).flatMap(id=>['manifest.json','large.png','small.png','curtains.png'].map(f=>'/themes/'+id+'/'+f))]){
      const r=await fetch(url+path);assert.ok(r.ok,path);assert.ok((await r.arrayBuffer()).byteLength>0);
    }
    for(const id of ['1950s','1980s','unregistered'])assert.equal((await fetch(url+'/themes/'+id+'/large.png')).status,404);
  }finally{await service.close();}
});
