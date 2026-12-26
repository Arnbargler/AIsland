import * as THREE from 'three';
import {VISUAL_THEMES,DEFAULT_VISUAL_THEME,visualTheme} from '../shared/visual-themes.js';
import {analyzeAtlas} from './street-view.js';
import {brickPigmentStats} from './home-material.js';
const baseFamilies=Object.freeze({
  street:{manifest:'/street/manifest.json',image:'/street/street-atlas.png'},
  buildings:{manifest:'/buildings/manifest.json',image:'/buildings/building-atlas.png'},
  homes:{manifest:'/homes/manifest.json',image:'/homes/home-atlas.png'},
  homeNormal:{manifest:'/homes/manifest.json',image:'/homes/home-normal.png'},
  interiors:{manifest:'/interiors/manifest.json',image:'/interiors/interior-atlas.png'},
  curtains:{manifest:'/curtains/manifest.json',image:'/curtains/curtain-atlas.png'}
});
async function json(url){const r=await fetch(url);if(!r.ok)throw Error('Cannot load '+url);return r.json();}
function image(url){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Cannot load '+url));i.src=url;});}
const dimensions=(image,w,h)=>image.width===w&&image.height===h;
// Destination rectangles are derived from the trusted legacy manifest, not
// free-form paths/coordinates from a pack. Full padded cells are replaced.
export function resolveThemePatches(overlay,manifests,sheetSizes){
  const result=new Map(),seen=new Set();
  if(overlay.schemaVersion!==1||!Array.isArray(overlay.sheets)||overlay.sheets.length!==2)throw Error('Invalid theme manifest');
  const files=new Set();
  for(const sheet of overlay.sheets){
    if(!['large.png','small.png'].includes(sheet.file)||files.has(sheet.file))throw Error('Invalid theme sheet');
    files.add(sheet.file);
    const size=sheetSizes[sheet.file];if(!size||size.width!==sheet.width||size.height!==sheet.height||!Array.isArray(sheet.patches))throw Error('Invalid theme sheet dimensions');
    for(const patch of sheet.patches){
      const family=patch.family,id=patch.id,key=family+':'+id;
      if(!Object.hasOwn(baseFamilies,family)||family==='curtains'||seen.has(key))throw Error('Invalid theme patch '+key);
      seen.add(key);
      const manifest=manifests[family],m=manifest?.materials.find(m=>m.id===id),p=manifest?.atlas.paddingPixels,r=m?.atlasRegionPx,src=patch.source;
      if(!r||!src||![src.x,src.y,src.width,src.height].every(Number.isInteger)||src.x<0||src.y<0||src.x+src.width>size.width||src.y+src.height>size.height||src.width!==r.width+2*p||src.height!==r.height+2*p)throw Error('Invalid patch bounds '+key);
      const dest={x:r.x-p,y:r.y-p,width:src.width,height:src.height};
      if(dest.x<0||dest.y<0||dest.x+dest.width>manifest.atlas.width||dest.y+dest.height>manifest.atlas.height)throw Error('Invalid destination '+key);
      if(!result.has(family))result.set(family,[]);
      result.get(family).push({file:sheet.file,src,dest});
    }
  }
  const n=overlay.curtains,curtain=manifests.curtains.atlas;
  if(!n||n.file!=='curtains.png'||n.width!==curtain.width||n.height!==curtain.height||!sheetSizes[n.file]||sheetSizes[n.file].width!==n.width||sheetSizes[n.file].height!==n.height)throw Error('Invalid curtain sheet');
  return result;
}
// Load then install a complete pack. Reconstruct existing atlas layouts in
// CPU canvases; patch sheets are never themselves uploaded to the GPU.
export async function loadVisualTheme(id){
  if(!Object.hasOwn(VISUAL_THEMES,id))throw Error('Unknown visual theme');
  const theme=visualTheme(id),prefix='/themes/'+id+'/',modern=id!==DEFAULT_VISUAL_THEME;
  const manifestUrls=[...new Set(Object.values(baseFamilies).map(f=>f.manifest))],manifestData=Object.fromEntries(await Promise.all(manifestUrls.map(async url=>[url,await json(url)])));
  const manifests=Object.fromEntries(Object.entries(baseFamilies).map(([family,f])=>[family,manifestData[f.manifest]]));
  const overlay=modern?await json(prefix+'manifest.json'):null;
  if(overlay&&overlay.id!==id)throw Error('Incorrect visual theme');
  const [baseImages,patchImages]=await Promise.all([
    Promise.all(Object.entries(baseFamilies).map(async ([family,f])=>[family,await image(modern&&family==='curtains'?prefix+'curtains.png':f.image)])).then(Object.fromEntries),
    modern?Promise.all(['large.png','small.png'].map(async file=>[file,await image(prefix+file)])).then(Object.fromEntries):{}
  ]);
  if(modern)patchImages['curtains.png']=baseImages.curtains;
  const patches=overlay?resolveThemePatches(overlay,manifests,patchImages):new Map(),allocated=[],pack={theme};
  try{
    const textures={};
    for(const [family,base] of Object.entries(baseImages)){
      const manifest=manifests[family],{width,height}=manifest.atlas;
      if(!dimensions(base,width,height))throw Error('Atlas dimensions differ: '+family);
      let source=base;
      if(patches.has(family)){
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext('2d');ctx.drawImage(base,0,0);
        for(const {file,src,dest} of patches.get(family))ctx.drawImage(patchImages[file],src.x,src.y,src.width,src.height,dest.x,dest.y,dest.width,dest.height);
        source=canvas;
      }
      const t=new THREE.Texture(source);t.colorSpace=family==='homeNormal'?THREE.NoColorSpace:THREE.SRGBColorSpace;t.anisotropy=1;t.needsUpdate=true;
      textures[family]=t;allocated.push(t);
    }
    pack.street=analyzeAtlas(textures.street,manifests.street);
    pack.buildings=analyzeAtlas(textures.buildings,manifests.buildings);
    pack.homes={...analyzeAtlas(textures.homes,manifests.homes,(id,pixels)=>id==='home-brick'?{brickPigment:brickPigmentStats(pixels)}:null),normal:textures.homeNormal};
    pack.interiors=analyzeAtlas(textures.interiors,manifests.interiors);
    pack.curtains=textures.curtains;pack.dispose=()=>allocated.forEach(t=>t.dispose());
    return pack;
  }catch(e){allocated.forEach(t=>t.dispose());throw e;}
}
// At most one current generation. Rapid choices discard late completions;
// failed downloads retain current art. No world or socket mutation.
export function createThemeSwitcher({load=loadVisualTheme,install,onStatus=()=>{}}){
  let current=null,generation=0,pending=null;
  async function select(id){
    if(!Object.hasOwn(VISUAL_THEMES,id))return false;
    const request=++generation;
    if(current?.theme.id===id){pending=null;onStatus('ready',id);return true;}
    pending=id;onStatus('loading',id);
    let next;
    try{
      next=await load(id);
      if(request!==generation){next.dispose();return false;}
      // All files are ready; swap view materials synchronously, then free
      // old maps. No partially mixed style is presented on failure.
      try{install(next);}catch(e){if(current)install(current);throw e;}
      const old=current;current=next;pending=null;old?.dispose();onStatus('ready',id);return true;
    }catch(e){
      next?.dispose();if(request!==generation)return false;
      pending=null;onStatus('error',id,e.message);return false;
    }
  }
  return {select,get current(){return current;},get pending(){return pending;},dispose(){generation++;pending=null;current?.dispose();current=null;}};
}
