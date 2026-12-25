import {generateTile,packAtlas,encodePng} from './textures.js';
import {mkdirSync,writeFileSync} from 'node:fs';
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
// Original tileable stylized produce and packaged-goods raster textures.
// Round shaded fruit, leafy clusters and elongated carrots are surface art:
// no expensive individual produce meshes or external images.
const hash=(x,y,s)=>{let n=Math.imul(x+31,0x9e3779b1)^Math.imul(y+71,0x85ebca77)^s;n=Math.imul(n^(n>>>16),0x7feb352d);return ((n^(n>>>15))>>>0)/4294967296;};
const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
const mod=(n,m)=>((n%m)+m)%m;
export function produceTile(kind,size=256){
  const palette={
    'produce-apples':{base:[178,45,35],n:4,rx:.48,ry:.46,seed:17},
    'produce-oranges':{base:[231,133,30],n:4,rx:.48,ry:.48,seed:23},
    'produce-greens':{base:[74,133,46],n:3,rx:.49,ry:.49,seed:31},
    'produce-carrots':{base:[224,105,29],n:5,rx:.32,ry:.63,seed:43}
  }[kind];
  if(!palette)throw Error('Unknown produce material '+kind);
  const data=Buffer.alloc(size*size*3),{n,rx,ry,base,seed}=palette;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)*n/size,v=(y+.5)*n/size,ix=Math.floor(u),iy=Math.floor(v);
    let best=1.04,dx=0,dy=0,variation=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const a=ix+i,b=iy+j,aa=mod(a,n),bb=mod(b,n);
      const ax=(u-a-.5-(hash(aa,bb,seed)-.5)*.20)/rx,ay=(v-b-.5-(hash(aa,bb,seed+1)-.5)*.18)/ry;
      const turn=kind==='produce-carrots'?(hash(aa,bb,seed+3)-.5)*.5:0;
      const tx=ax+ay*turn,ty=ay-ax*turn,d=tx*tx+ty*ty;
      if(d<best){best=d;dx=tx;dy=ty;variation=(hash(aa,bb,seed+2)-.5)*32;}
    }
    const at=(y*size+x)*3,grain=(hash(x,y,seed+9)-.5)*10;
    if(best>=1){for(let c=0;c<3;c++)data[at+c]=clamp([50,43,27][c]+grain);continue;}
    let shade=variation+grain+Math.sqrt(1-best)*25-(dx+dy)*22-20*best;
    if(kind==='produce-greens')shade+=Math.abs(Math.sin(dx*17+dy*11))*17-9;
    const stem=kind==='produce-apples'&&dx*dx+(dy+.1)**2<.035;
    const leafy=kind==='produce-carrots'&&dy<-.72&&Math.abs(dx)<.42;
    for(let c=0;c<3;c++)data[at+c]=clamp((stem?[80,69,31]:leafy?[74,125,43]:base)[c]+shade);
  }
  return {width:size,height:size,data};
}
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
  for(const id of ['produce-apples','produce-oranges','produce-greens','produce-carrots'])tiles.push({id,tileMeters:[.48,.48],image:produceTile(id,size)});
  tiles.push({id:'cold-stock',tileMeters:[.55,.29],image:coldStockTile(size)});
  const atlas=packAtlas(tiles,padding);
  const manifest={schemaVersion:1,seed,colorSpace:'sRGB',provenance:'Original procedural AIsland masonry, floor, geometric lettering, produce and grocery package patterns; no external artwork.',
    atlas:{file:'building-atlas.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:padding,origin:'top-left'},
    materials:tiles.map((t,i)=>{const {x,y,width,height}=atlas.regions[i];return {id:t.id,tileMeters:t.tileMeters,atlasRegionPx:{x,y,width,height},rgbSha256:createHash('sha256').update(t.image.data).digest('hex')};})};
  return {atlas,manifest,files:new Map([['building-atlas.png',encodePng(atlas.image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(ROOT,'assets/textures/buildings');mkdirSync(out,{recursive:true});for(const [n,b] of buildBuildingTextures().files)writeFileSync(resolve(out,n),b);
  console.log('Generated original building material/sign atlas in '+out);
}
