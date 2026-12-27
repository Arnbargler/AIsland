// Reproducible contemporary textures over shared photographic and road atlases.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {VISUAL_THEMES,DEFAULT_VISUAL_THEME} from '../src/shared/visual-themes.js';
import {generateTile,packAtlas,encodePng,decodeGeneratedPng} from './textures.js';
import {grocerTile,BUILDING_TEXTURE_RECIPES} from './building-textures.js';
import {buildCurtainTextures} from './curtain-textures.js';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..'),ASSETS=resolve(ROOT,'assets/textures');
const tau=2*Math.PI,fract=x=>x-Math.floor(x),dist=x=>Math.abs(x-Math.round(x)),clamp=x=>Math.max(0,Math.min(255,Math.round(x)));
function hash(x,y,seed){let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263)^Math.imul(seed,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;}
const shade=(rgb,d)=>rgb.map(v=>v+d),wave=(x,y)=>Math.sin(tau*x)*Math.cos(tau*y);
function raster(size,seed,sample){
  const data=Buffer.alloc(size*size*3);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const rgb=sample((x+.5)/size,(y+.5)/size,hash(x,y,seed)-.5,x,y);
    for(let c=0;c<3;c++)data[(y*size+x)*3+c]=clamp(rgb[c]);
  }
  return {width:size,height:size,data};
}
function tileFromBase(family,id){
  const manifest=JSON.parse(readFileSync(resolve(ASSETS,family,'manifest.json'))),m=manifest.materials.find(m=>m.id===id),r=m.atlasRegionPx;
  const source=decodeGeneratedPng(readFileSync(resolve(ASSETS,family,manifest.atlas.file))),data=Buffer.alloc(r.width*r.height*3);
  for(let y=0;y<r.height;y++)source.data.copy(data,y*r.width*3,3*((r.y+y)*source.width+r.x),3*((r.y+y)*source.width+r.x+r.width));
  return {width:r.width,height:r.height,data};
}
function recolor(image,target,contrast=1){
  // Preserve paving seams and fine grain. Centre the source luminance on its
  // actual mean rather than crushing dark or light tiles.
  let sum=0;const {data}=image,n=data.length/3;
  for(let i=0;i<data.length;i+=3)sum+=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
  const mean=sum/n,out=Buffer.alloc(data.length);
  for(let i=0;i<data.length;i+=3){const d=(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]-mean)*contrast;for(let c=0;c<3;c++)out[i+c]=clamp(target[c]+d);}
  return {...image,data:out};
}
function siding(){
  // Fibre-cement courses with baked shadow and aligned derivative relief.
  const rows=4;
  return raster(256,13,(u,v,g)=>{
    const q=fract(v*rows),seam=q<.032?-42:q<.065?-18:q<.11?13:0;
    const grain=3*wave(u*18,v*7)+g*5;
    return shade([220,220,220],seam+grain+2*Math.cos(tau*v*rows));
  });
}
function shingles(){
  const rows=3,cols=4;
  return raster(256,47,(u,v,g,x,y)=>{
    const row=Math.floor(v*rows),q=fract(v*rows),a=fract(u*cols+(row%2)*.5),col=Math.floor(u*cols+(row%2)*.5)%cols;
    const seam=q<.06?-29:a<.025?-19:q<.13?12:0;
    return shade([141,141,141],seam+22*(hash(col,row,71)-.5)+g*28+5*wave(u*17,v*23));
  });
}
function normalMap(image,strength){
  const s=image.width,lum=new Float32Array(s*s),out=Buffer.alloc(image.data.length);
  for(let i=0;i<lum.length;i++)lum[i]=image.data[i*3]/255;
  const at=(x,y)=>lum[((y+s)%s)*s+(x+s)%s];
  for(let y=0;y<s;y++)for(let x=0;x<s;x++){
    const dx=(at(x+1,y)-at(x-1,y))*strength,dy=(at(x,y+1)-at(x,y-1))*strength,k=Math.hypot(dx,dy,1),i=3*(y*s+x);
    out[i]=clamp(127.5*(1-dx/k));out[i+1]=clamp(127.5*(1+dy/k));out[i+2]=clamp(127.5*(1+1/k));
  }
  return {width:s,height:s,data:out};
}
function floorTile(size){
  const rows=2,base=[190,192,190];
  return raster(size,66,(u,v,g)=>{
    const a=fract(u*rows),b=fract(v*rows),seam=a<.027||b<.027?-34:a<.05||b<.05?9:0;
    return shade(base,seam+g*7+3*wave(u*7,v*5)+5*(hash(Math.floor(u*rows),Math.floor(v*rows),21)-.5));
  });
}
function interior(id){
  const size=128;
  switch(id){
    case 'interior-plaster':return raster(size,12,(u,v,g)=>shade([224,224,224],g*3+2*wave(u*3,v*4)));
    case 'interior-floral':return raster(size,19,(u,v,g)=>{
      const a=fract(u*3+(Math.floor(v*2)%2)*.5)-.5,b=fract(v*2)-.5,r=Math.hypot(a,b),theta=Math.atan2(b,a);
      return shade([220,220,214],(r<.11+.035*Math.cos(5*theta)?-12:0)+g*4);
    });
    case 'interior-stripe':return raster(size,20,(u,v,g)=>{
      const a=dist(u*7);
      return shade([218,218,215],g*4+(a<.035?-22:a<.12?-7:a>.35?6:0));
    });
    case 'interior-diamond':return raster(size,21,(u,v,g)=>{
      const a=dist((u+v)*3),b=dist((u-v)*3),line=a<.025||b<.025;
      return shade(line?[177,181,179]:[221,222,217],g*5);
    });
    case 'interior-atomic':return raster(size,22,(u,v,g)=>{
      const a=fract(u*2)-.5,b=fract(v*2)-.5;
      const arch=Math.abs(Math.hypot(a,b+.1)-.28)<.026;return shade(arch?[188,187,180]:[221,218,210],g*4);
    });
    case 'interior-panel':return raster(size,24,(u,v,g)=>{
      const cols=9,q=fract(u*cols),seam=q<.035?-34:q<.07?7:0;
      return shade([194,184,169],seam+4*Math.sin(tau*(u*47+.08*wave(v,u*3)))+g*5);
    });
    case 'interior-hardwood':return raster(size,26,(u,v,g)=>{
      const rows=3,row=Math.floor(v*rows),q=fract(v*rows),a=fract(u*2+row/3),col=Math.floor(u*2+row/3)%2;
      const seam=q<.026||a<.015?-24:q<.07||a<.034?7:0,grain=5*Math.sin(tau*(v*48+.15*wave(u*2,v*3)));
      return shade([181,172,157],seam+grain+g*5+18*(hash(col,row,10)-.5));
    });
    case 'interior-lino-check':return floorTile(size);
    case 'interior-lino-speckle':return raster(size,29,(u,v,g,x,y)=>{
      const fleck=hash(x,y,73),stone=5*wave(u*4,v*5)+4*wave(u*9,v*7);
      return shade([183,184,181],stone+g*8+(fleck>.95?-15:fleck<.06?12:0));
    });
    case 'interior-tile':return floorTile(size);
    case 'interior-carpet':return raster(size,30,(u,v,g,x,y)=>shade([210,210,210],g*16+4*((x+y)%2?1:-1)));
    case 'interior-fabric':return raster(size,31,(u,v,g)=>shade([214,214,214],g*8+4*Math.cos(tau*u*36)+4*Math.cos(tau*v*36)));
    case 'interior-tweed':return raster(size,32,(u,v,g,x,y)=>shade([207,207,207],g*8+8*((Math.floor(x/2)+Math.floor(y/2))%2?1:-1)));
    case 'interior-plaid':return raster(size,33,(u,v,g)=>{
      const a=dist(u*4),b=dist(v*4),line=a<.08||b<.08;
      return shade([213,213,213],(line?-13:0)+(a<.08&&b<.08?-8:0)+g*7);
    });
    case 'interior-laminate':return raster(size,34,(u,v,g)=>{
      const vein=dist(u*2+v*2+.15*Math.sin(tau*v*3))<.018;
      return shade([220,220,220],g*6+((vein?-15:0)+4*wave(u*3,v*2)));
    });
    default:throw Error('Unknown interior '+id);
  }
}
function sheet(tiles,padding){
  const packed=packAtlas(tiles,padding),patches=packed.regions.map((r,i)=>({
    family:tiles[i].family,id:tiles[i].material,source:{x:r.x-padding,y:r.y-padding,width:r.width+2*padding,height:r.height+2*padding},
    rgbSha256:createHash('sha256').update(tiles[i].image.data).digest('hex')
  }));
  return {image:packed.image,patches};
}
export function buildThemeTextures(id=DEFAULT_VISUAL_THEME){
  if(!Object.hasOwn(VISUAL_THEMES,id))throw Error('No overlay for '+id);
  const large=[],small=[],add=(list,family,material,image)=>list.push({id:family+':'+material,family,material,image});
  for(const [material,image,strength] of [['home-siding-photo',siding(),.8],['home-shingles',shingles(),1.15]]){
    add(large,'homes',material,image);add(large,'homeNormal',material,normalMap(image,strength));
  }
  const masonry=BUILDING_TEXTURE_RECIPES[0];
  add(large,'buildings','wall-brick',generateTile({...masonry,base:[113,115,115],mortar:[160,163,161],brickVariation:11},256,42));
  add(large,'buildings','cream-stone',recolor(tileFromBase('buildings','cream-stone'),[207,210,208],.7));
  add(large,'buildings','shop-floor',floorTile(256));
  add(large,'buildings','grocer-sign',grocerTile(256,{bg:[38,49,58],ink:[247,247,240],border:false,stroke:.073}));
  add(large,'street','sidewalk-brick',recolor(tileFromBase('street','sidewalk-brick'),[129,131,128],.75));
  add(large,'street','sidewalk-concrete',recolor(tileFromBase('street','sidewalk-concrete'),[175,179,180],.85));
  const baseInterior=JSON.parse(readFileSync(resolve(ASSETS,'interiors/manifest.json')));
  for(const {id:material} of baseInterior.materials)add(small,'interiors',material,interior(material));
  const a=sheet(large,16),b=sheet(small,8),curtains=buildCurtainTextures(VISUAL_THEMES[id].curtainStyles);
  const manifest={schemaVersion:1,id,provenance:'Original deterministic AIsland material reinterpretations and existing original atlas-derived surfaces; no external images.',sheets:[
    {file:'large.png',width:a.image.width,height:a.image.height,patches:a.patches},
    {file:'small.png',width:b.image.width,height:b.image.height,patches:b.patches}
  ],curtains:{file:'curtains.png',width:curtains.image.width,height:curtains.image.height}};
  return {manifest,large:a.image,small:b.image,curtains:curtains.image,files:new Map([['manifest.json',JSON.stringify(manifest,null,2)+'\n'],['large.png',encodePng(a.image)],['small.png',encodePng(b.image)],['curtains.png',encodePng(curtains.image)]])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  for(const id of Object.keys(VISUAL_THEMES)){
    const out=resolve(ASSETS,'themes',id);mkdirSync(out,{recursive:true});
    for(const [name,bytes] of buildThemeTextures(id).files)writeFileSync(resolve(out,name),bytes);
    console.log('Generated '+id+' texture pack');
  }
}
