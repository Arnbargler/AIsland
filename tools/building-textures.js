import {generateTile,packAtlas,encodePng,decodeGeneratedPng} from './textures.js';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const BUILDING_TEXTURE_RECIPES=[
  {id:'wall-brick',kind:'brick',tileMeters:[1.92,.64],base:[153,80,61],mortar:[174,159,140],brickMeters:[.24,.08],mortarMeters:.009,brickVariation:16,layers:[{cells:7,strength:4},{cells:47,strength:6},{cells:128,strength:5}]},
  {id:'cream-stone',kind:'surface',tileMeters:[1.2,1.2],base:[215,194,157],layers:[{cells:5,strength:4},{cells:27,strength:3},{cells:128,strength:4}]},
  {id:'shop-floor',kind:'surface',tileMeters:[1.2,1.2],base:[166,155,138],layers:[{cells:4,strength:6},{cells:37,strength:5},{cells:128,strength:5}]}
];
// Original simple geometric sans strokes for six letters. Draw in physical
// sign aspect coordinates so texture stretching never stretches the letters.
const glyph={
 G:[[.87,.24],[.72,.1],[.31,.1],[.12,.29],[.12,.71],[.31,.9],[.72,.9],[.88,.72],[.88,.54],[.55,.54]],
 R:[[.12,.92],[.12,.1],[.64,.1],[.86,.25],[.86,.43],[.64,.56],[.12,.56],[.55,.56],[.92,.92]],
 O:[[.3,.1],[.72,.1],[.9,.3],[.9,.7],[.72,.9],[.3,.9],[.1,.7],[.1,.3],[.3,.1]],
 C:[[.9,.26],[.72,.1],[.3,.1],[.1,.3],[.1,.7],[.3,.9],[.72,.9],[.9,.74]],
 E:[[.88,.1],[.12,.1],[.12,.9],[.88,.9],[.12,.9],[.12,.5],[.72,.5]]
};
function distance(x,y,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
}
export function grocerTile(size=256){
  const data=Buffer.alloc(size*size*3),aspect=4.7/.60,word='GROCER',gh=.78,gw=gh*.9,gap=.22,total=word.length*gw+(word.length-1)*gap;
  const bg=[38,76,63],ink=[242,220,173];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=((x+.5)/size-.5)*aspect,v=(y+.5)/size,edge=Math.min((.5-Math.abs(u/aspect))*aspect,v,1-v);let alpha=0;
    // Thin painted border, no individual letter or border meshes.
    if(edge>.04&&edge<.085)alpha=1;
    const at=(u+total/2)/(gw+gap),i=Math.floor(at);
    if(i>=0&&i<word.length){
      const lx=(u+total/2-i*(gw+gap))/gw,ly=(v-(1-gh)/2)/gh,points=glyph[word[i]];
      if(lx>-.3&&lx<1.3&&ly>-.3&&ly<1.3){
        let d=Infinity;for(let j=1;j<points.length;j++)d=Math.min(d,distance(lx*gw,ly*gh,points[j-1].map((p,k)=>p*(k?gh:gw)),points[j].map((p,k)=>p*(k?gh:gw))));
        alpha=Math.max(alpha,Math.max(0,Math.min(1,(.065-d)*size/aspect+.5)));
      }
    }
    for(let k=0;k<3;k++)data[(y*size+x)*3+k]=Math.round(bg[k]+(ink[k]-bg[k])*alpha);
  }
  return {width:size,height:size,data};
}
// User-approved original generated produce photograph sheet, normalized to
// canonical RGB8 PNG blocks at authoring time. No online dependency at build
// or runtime; each quadrant is already exactly 256 x 256.
export const PRODUCE_MATERIALS=Object.freeze(['produce-apples','produce-oranges','produce-greens','produce-carrots']);
export function loadProduceSheet(){
  const sheet=decodeGeneratedPng(readFileSync(resolve(ROOT,'assets/textures/sources/produce-photo-sheet.png')));
  if(sheet.width!==512||sheet.height!==512)throw Error('Produce source must be a 512 x 512 RGB sheet');
  return sheet;
}
// Smooth, narrow wrap blend on opposite edges. Interior photographic pixels
// are preserved; the outermost rows/columns agree across a repeated tile.
// The padding in packAtlas then wraps these prepared texels.
export function produceTile(kind,size=256,sheet=loadProduceSheet()){
  const i=PRODUCE_MATERIALS.indexOf(kind);
  if(i<0||size!==256||sheet.width!==size*2||sheet.height!==size*2)throw Error('Invalid produce tile '+kind);
  const data=Buffer.alloc(size*size*3),col=i%2,row=Math.floor(i/2);
  for(let y=0;y<size;y++){
    const start=((row*size+y)*sheet.width+col*size)*3;
    sheet.data.copy(data,y*size*3,start,start+size*3);
  }
  const band=16;
  for(let axis=0;axis<2;axis++){
    // Read both strips before writing either. Fixed integer coordinates and
    // rounded RGB interpolation make regeneration stable across Node builds.
    const before=Buffer.from(data);
    for(let d=0;d<band;d++){
      const t=d/(band-1),w=.5*(1-t*t*(3-2*t));
      for(let j=0;j<size;j++)for(let c=0;c<3;c++){
        const a=3*(axis===0?j*size+d:d*size+j)+c;
        const b=3*(axis===0?j*size+size-1-d:(size-1-d)*size+j)+c;
        data[a]=Math.round(before[a]*(1-w)+before[b]*w);
        data[b]=Math.round(before[b]*(1-w)+before[a]*w);
      }
    }
  }
  return {width:size,height:size,data};
}
// Original inexpensive procedural texture for the refrigerated packages.
const hash=(x,y,s)=>{let n=Math.imul(x+31,0x9e3779b1)^Math.imul(y+71,0x85ebca77)^s;n=Math.imul(n^(n>>>16),0x7feb352d);return ((n^(n>>>15))>>>0)/4294967296;};
const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
export function coldStockTile(size=256){
  const data=Buffer.alloc(size*size*3),colors=[[230,224,190],[196,75,53],[95,144,148],[223,185,87],[202,210,172]];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const col=Math.floor(x*5/size),row=Math.floor(y*2/size),u=x*5/size-col,v=y*2/size-row,color=colors[(col+row*3)%colors.length],at=(y*size+x)*3;
    const edge=u<.055||u>.95||v<.045||v>.94,band=v>.33&&v<.55,mark=v>.63&&v<.70&&u>.14&&u<.83;
    for(let c=0;c<3;c++)data[at+c]=clamp((edge?56:band?color[c]:mark?76:220)+(hash(x,y,61)-.5)*7);
  }
  return {width:size,height:size,data};
}
export function buildBuildingTextures(){
  const size=256,padding=16,seed=42,tiles=BUILDING_TEXTURE_RECIPES.map(r=>({id:r.id,tileMeters:r.tileMeters,image:generateTile(r,size,seed)}));
  tiles.push({id:'grocer-sign',tileMeters:[4.7,.6],image:grocerTile(size)});
  const produce=loadProduceSheet();
  for(const id of PRODUCE_MATERIALS)tiles.push({id,tileMeters:[.48,.48],image:produceTile(id,size,produce)});
  tiles.push({id:'cold-stock',tileMeters:[.55,.29],image:coldStockTile(size)});
  const atlas=packAtlas(tiles,padding);
  const manifest={schemaVersion:1,seed,colorSpace:'sRGB',provenance:'Original AIsland procedural masonry, floor, geometric lettering and grocery package patterns; user-approved original AI-generated produce image, with locally prepared seamless tiles. No external artwork.',
    atlas:{file:'building-atlas.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:padding,origin:'top-left'},
    materials:tiles.map((t,i)=>{const {x,y,width,height}=atlas.regions[i];return {id:t.id,tileMeters:t.tileMeters,atlasRegionPx:{x,y,width,height},rgbSha256:createHash('sha256').update(t.image.data).digest('hex')};})};
  return {atlas,manifest,files:new Map([['building-atlas.png',encodePng(atlas.image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(ROOT,'assets/textures/buildings');mkdirSync(out,{recursive:true});for(const [n,b] of buildBuildingTextures().files)writeFileSync(resolve(out,n),b);
  console.log('Generated original building material/sign atlas in '+out);
}
