// Original, deterministic, offline albedo material authoring. Node built-ins only.
// Run npm run textures -- --seed=42 [--recipes=path] [--out=path]
import {deflateSync,inflateSync} from 'node:zlib';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const mod=(n,d)=>((n%d)+d)%d;
const clamp=v=>Math.round(Math.min(255,Math.max(0,v)));
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const lerp=(a,b,t)=>a+(b-a)*t;
const uint=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
const range=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const rgb=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isInteger(x)&&range(x,0,255));
const pair=v=>Array.isArray(v)&&v.length===2&&v.every(x=>range(x,.001,100));
const fail=m=>{throw new Error('Invalid texture recipe: '+m);};

export function validateRecipes(r) {
  if(!r||r.version!==1||![64,128,256,512,1024].includes(r.size)||
    !Number.isInteger(r.padding)||r.padding<2||r.padding>r.size/4||!uint(r.seed)||
    !Array.isArray(r.materials)||r.materials.length<1||r.materials.length>16)fail('header');
  const ids=new Set();
  for(const m of r.materials) {
    if(!m||typeof m.id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(m.id)||ids.has(m.id)||['street-atlas','preview','manifest'].includes(m.id)||
      typeof m.label!=='string'||m.label.length<1||m.label.length>40||
      !['surface','brick','slab'].includes(m.kind)||!pair(m.tileMeters)||!rgb(m.base)||
      !Array.isArray(m.layers)||m.layers.length<1||m.layers.length>8||
      !m.layers.every(l=>Number.isInteger(l.cells)&&range(l.cells,1,1024)&&range(l.strength,0,64)))fail('material '+m?.id);
    ids.add(m.id);
    if(m.kind==='brick'||m.kind==='slab') {
      if(!rgb(m.mortar)||!pair(m.brickMeters)||!range(m.brickVariation,0,64)||
        !range(m.mortarMeters,.0001,Math.min(...m.brickMeters)*.25))fail('brick '+m.id);
      const n=m.tileMeters.map((v,i)=>v/m.brickMeters[i]);
      if(n.some(v=>Math.abs(v-Math.round(v))>1e-9||v<1||v>256)||(m.kind==='brick'&&Math.round(n[1])%2))fail('brick tile must contain whole bricks and an even number of rows');
    }
  }
  return r;
}

// All hash/lattice coordinates wrap with their own period, including individual
// brick identities. Sample pixel centres, not duplicate endpoint pixels.
function hash(seed,x,y) {
  let h=(seed^Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca77))>>>0;
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;
}
function idSeed(seed,id) {
  let h=seed>>>0;for(const ch of id)h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;return h;
}
function noise(seed,u,v,cells) {
  const x=u*cells,y=v*cells,ix=Math.floor(x),iy=Math.floor(y),fx=smooth(x-ix),fy=smooth(y-iy);
  const x0=mod(ix,cells),x1=mod(ix+1,cells),y0=mod(iy,cells),y1=mod(iy+1,cells);
  return lerp(lerp(hash(seed,x0,y0),hash(seed,x1,y0),fx),lerp(hash(seed,x0,y1),hash(seed,x1,y1),fx),fy)*2-1;
}

function pixelSampler(recipe,seed,size) {
  const s=idSeed(seed,recipe.id),layers=recipe.layers;
  if(recipe.kind==='surface')return (u,v)=>{
    let value=0;for(let i=0;i<layers.length;i++)value+=noise(s^Math.imul(i+1,0x632be59b),u,v,layers[i].cells)*layers[i].strength;
    return recipe.base.map(c=>clamp(c+value));
  };
  const [bw,bh]=recipe.brickMeters,[tw,th]=recipe.tileMeters;
  const cols=Math.round(tw/bw),rows=Math.round(th/bh),half=recipe.mortarMeters/2;
  const aa=Math.min(tw,th)/size/2;
  return (u,v)=>{
    let value=0;for(let i=0;i<layers.length;i++)value+=noise(s^Math.imul(i+1,0x632be59b),u,v,layers[i].cells)*layers[i].strength;
    const yy=v*rows,row=Math.floor(yy),xx=u*cols+(recipe.kind==='brick'?mod(row,2)*.5:0),col=Math.floor(xx);
    const x=xx-col,y=yy-row;
    const edge=Math.min(Math.min(x,1-x)*bw,Math.min(y,1-y)*bh);
    const coverage=smooth((edge-half+aa)/(2*aa));
    const variation=(hash(s^0x83c410a7,mod(col,cols),mod(row,rows))*2-1)*recipe.brickVariation;
    // Subtle edge bevel in albedo, no directional shadows or normal map.
    const bevel=4*(1-smooth((edge-half)/.006));
    return recipe.base.map((c,i)=>clamp(lerp(recipe.mortar[i]+value*.3,c+value+variation-bevel,coverage)));
  };
}
export function generateTile(recipe,size,seed) {
  const data=Buffer.alloc(size*size*3),sample=pixelSampler(recipe,seed,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const c=sample((x+.5)/size,(y+.5)/size),p=(y*size+x)*3;
    data[p]=c[0];data[p+1]=c[1];data[p+2]=c[2];
  }
  return {width:size,height:size,data};
}
function raster(width,height,color=[28,31,35]) {
  const data=Buffer.alloc(width*height*3);
  for(let p=0;p<data.length;p+=3){data[p]=color[0];data[p+1]=color[1];data[p+2]=color[2];}
  return {width,height,data};
}
function copyPixel(from,fx,fy,to,tx,ty) {
  const a=(fy*from.width+fx)*3,b=(ty*to.width+tx)*3;
  to.data[b]=from.data[a];to.data[b+1]=from.data[a+1];to.data[b+2]=from.data[a+2];
}
export function packAtlas(tiles,padding,columns) {
  if(!tiles.length)throw Error('No materials');
  const size=tiles[0].image.width,cell=size+2*padding,cols=columns??Math.ceil(Math.sqrt(tiles.length)),rows=Math.ceil(tiles.length/cols);
  const image=raster(cols*cell,rows*cell);
  const regions=tiles.map((t,i)=>{
    const x=(i%cols)*cell+padding,y=Math.floor(i/cols)*cell+padding;
    for(let dy=-padding;dy<size+padding;dy++)for(let dx=-padding;dx<size+padding;dx++)
      copyPixel(t.image,mod(dx,size),mod(dy,size),image,x+dx,y+dy);
    return {id:t.id,x,y,width:size,height:size};
  });
  return {image,regions,padding};
}

// Tiny dependency-free 5x7 uppercase preview labels. Preview isn't a runtime asset.
const FONT={
 A:['01110','10001','10001','11111','10001','10001','10001'], B:['11110','10001','10001','11110','10001','10001','11110'],
 C:['01111','10000','10000','10000','10000','10000','01111'], D:['11110','10001','10001','10001','10001','10001','11110'],
 E:['11111','10000','10000','11110','10000','10000','11111'], F:['11111','10000','10000','11110','10000','10000','10000'],
 G:['01111','10000','10000','10111','10001','10001','01111'], H:['10001','10001','10001','11111','10001','10001','10001'],
 I:['11111','00100','00100','00100','00100','00100','11111'], J:['00111','00010','00010','00010','10010','10010','01100'],
 K:['10001','10010','10100','11000','10100','10010','10001'], L:['10000','10000','10000','10000','10000','10000','11111'],
 M:['10001','11011','10101','10101','10001','10001','10001'], N:['10001','11001','10101','10011','10001','10001','10001'],
 O:['01110','10001','10001','10001','10001','10001','01110'], P:['11110','10001','10001','11110','10000','10000','10000'],
 Q:['01110','10001','10001','10001','10101','10010','01101'], R:['11110','10001','10001','11110','10100','10010','10001'],
 S:['01111','10000','10000','01110','00001','00001','11110'], T:['11111','00100','00100','00100','00100','00100','00100'],
 U:['10001','10001','10001','10001','10001','10001','01110'], V:['10001','10001','10001','10001','10001','01010','00100'],
 W:['10001','10001','10001','10101','10101','11011','10001'], X:['10001','10001','01010','00100','01010','10001','10001'],
 Y:['10001','10001','01010','00100','00100','00100','00100'], Z:['11111','00001','00010','00100','01000','10000','11111'],
 '0':['01110','10001','10011','10101','11001','10001','01110'], '1':['00100','01100','00100','00100','00100','00100','01110'],
 '2':['01110','10001','00001','00010','00100','01000','11111'], '3':['11110','00001','00001','01110','00001','00001','11110'],
 '4':['00010','00110','01010','10010','11111','00010','00010'], '5':['11111','10000','10000','11110','00001','00001','11110'],
 '6':['01110','10000','10000','11110','10001','10001','01110'], '7':['11111','00001','00010','00100','01000','01000','01000'],
 '8':['01110','10001','10001','01110','10001','10001','01110'], '9':['01110','10001','10001','01111','00001','00001','01110'],
 '.':['00000','00000','00000','00000','00000','00110','00110'], '-':['00000','00000','00000','11111','00000','00000','00000'],
 ' ':['00000','00000','00000','00000','00000','00000','00000']
};
export function label(image,x,y,text,scale=2,color=[232,233,230]) {
  for(const ch of text.toUpperCase()){
    const glyph=FONT[ch]||FONT[' '];
    for(let gy=0;gy<7;gy++)for(let gx=0;gx<5;gx++)if(glyph[gy][gx]==='1')
      for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
        const px=x+gx*scale+dx,py=y+gy*scale+dy;
        if(px<0||py<0||px>=image.width||py>=image.height)continue;
        const p=(py*image.width+px)*3;image.data[p]=color[0];image.data[p+1]=color[1];image.data[p+2]=color[2];
      }
    x+=6*scale;
  }
}
export function preview(tiles) {
  // Two full repeats of each source tile (same physical span for starter kit),
  // sampled to a common display size. No generated mockups of unavailable assets.
  const view=512,gap=16,header=48,band=48,cols=Math.min(2,tiles.length),rows=Math.ceil(tiles.length/cols);
  const image=raster(cols*view+(cols+1)*gap,header+rows*(view+band+gap)+gap,[27,30,34]);
  label(image,gap,15,'AISLAND - STREET MATERIALS',3);
  tiles.forEach((t,i)=>{
    const x=gap+(i%cols)*(view+gap),y=header+gap+Math.floor(i/cols)*(view+band+gap);
    label(image,x,y,t.label,3);
    const [w,h]=t.tileMeters;
    label(image,x,y+25,'2 X 2 TILES - '+(2*w)+' M X '+(2*h)+' M',2,[162,170,176]);
    const src=t.image;
    for(let dy=0;dy<view;dy++)for(let dx=0;dx<view;dx++)
      copyPixel(src,Math.floor(dx*src.width*2/view)%src.width,Math.floor(dy*src.height*2/view)%src.height,image,x+dx,y+band+dy);
  });
  return image;
}

// RGB PNG encoder with an explicit sRGB chunk and Sub filtering. No timestamps,
// random compression metadata or runtime graphics dependencies.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let c=i;for(let b=0;b<8;b++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
function pngChunk(type,data) {
  const t=Buffer.from(type),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);
  let c=0xffffffff;for(const bytes of [t,data])for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);
  crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([len,t,data,crc]);
}
export function encodePng({width,height,data}) {
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
  const stride=width*3,raw=Buffer.alloc((stride+1)*height);
  for(let y=0;y<height;y++){
    const row=y*(stride+1),start=y*stride;raw[row]=1;
    for(let x=0;x<stride;x++)raw[row+x+1]=(data[start+x]-(x>=3?data[start+x-3]:0)+256)&255;
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ihdr),pngChunk('sRGB',Buffer.from([0])),
    pngChunk('IDAT',deflateSync(raw,{level:9})),pngChunk('IEND',Buffer.alloc(0))]);
}
// Decode the small, canonical RGB8/sRGB PNGs produced by encodePng.
// This is an offline asset import helper, not a general image-file decoder.
export function decodeGeneratedPng(file){
  const signature=Buffer.from([137,80,78,71,13,10,26,10]),fail=m=>{throw Error('Invalid generated PNG: '+m);};
  if(!Buffer.isBuffer(file)||!file.subarray(0,8).equals(signature))fail('signature');
  let pos=8,width,height,srgb=false,ended=false;const parts=[];
  while(pos+12<=file.length){
    const n=file.readUInt32BE(pos),type=file.toString('ascii',pos+4,pos+8);
    if(n>file.length-pos-12)fail('truncated chunk');
    const data=file.subarray(pos+8,pos+8+n);
    // Verify the same CRC implemented by the encoder.
    let c=0xffffffff;for(const b of file.subarray(pos+4,pos+8+n))c=crcTable[(c^b)&255]^(c>>>8);
    if(((c^0xffffffff)>>>0)!==file.readUInt32BE(pos+8+n))fail('chunk CRC');
    if(type==='IHDR'){
      if(width!==undefined||n!==13||data[8]!==8||data[9]!==2||data[10]!==0||data[11]!==0||data[12]!==0)fail('RGB8 header');
      width=data.readUInt32BE(0);height=data.readUInt32BE(4);
      if(!width||!height||width>4096||height>4096||width*height>4194304)fail('image dimensions');
    }else if(type==='sRGB'){if(n!==1||data[0]>3)fail('sRGB chunk');srgb=true;}
    else if(type==='IDAT')parts.push(data);
    else if(type==='IEND'){if(n!==0)fail('end chunk');ended=true;pos+=12;break;}
    pos+=12+n;
  }
  if(!width||!height||!srgb||!ended||pos!==file.length||!parts.length)fail('required chunks');
  const stride=width*3,length=(stride+1)*height,raw=inflateSync(Buffer.concat(parts),{maxOutputLength:length});
  if(raw.length!==length)fail('scanline length');
  const decoded=Buffer.alloc(width*height*3);
  for(let y=0;y<height;y++){
    if(raw[y*(stride+1)]!==1)fail('expected Sub filter');
    for(let x=0;x<stride;x++)decoded[y*stride+x]=(raw[y*(stride+1)+x+1]+(x>=3?decoded[y*stride+x-3]:0))&255;
  }
  return {width,height,data:decoded};
}
export function buildTextures(recipes,seed=recipes.seed) {
  const r=validateRecipes(recipes);if(!uint(seed))fail('seed');
  const tiles=r.materials.map(m=>({id:m.id,label:m.label,tileMeters:m.tileMeters,image:generateTile(m,r.size,seed)}));
  const atlas=packAtlas(tiles,r.padding),files=new Map();
  for(const t of tiles)files.set(t.id+'.png',encodePng(t.image));
  files.set('street-atlas.png',encodePng(atlas.image));
  files.set('preview.png',encodePng(preview(tiles)));
  const manifest={
    schemaVersion:1,generatorVersion:1,seed,colorSpace:'sRGB',provenance:'Original procedural AIsland materials; no external textures.',
    atlas:{file:'street-atlas.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:r.padding,origin:'top-left',
      repeatPolicy:'Wrap within each tile, never the entire atlas. Wrapped gutters protect nearby filtering; distant mip levels require isolated tile mips or standalone repeatable textures.'},
    materials:tiles.map((t,i)=>{
      const region=atlas.regions[i],file=t.id+'.png';
      return {id:t.id,label:t.label,file,width:t.image.width,height:t.image.height,tileMeters:t.tileMeters,
        atlasRegionPx:{x:region.x,y:region.y,width:region.width,height:region.height},
        rgbSha256:createHash('sha256').update(t.image.data).digest('hex')};
    })
  };
  files.set('manifest.json',JSON.stringify(manifest,null,2)+'\n');return {tiles,atlas,manifest,files};
}

function main() {
  const args={};
  for(const token of process.argv.slice(2)){
    const m=/^--(seed|recipes|out)=(.+)$/.exec(token);
    if(!m||m[1] in args)throw Error('Unknown or repeated option: '+token);
    args[m[1]]=m[2];
  }
  const recipePath=args.recipes?resolve(args.recipes):join(ROOT,'tools','texture-recipes.json');
  const out=args.out?resolve(args.out):join(ROOT,'assets','textures','street');
  const recipes=JSON.parse(readFileSync(recipePath,'utf8'));
  if(args.seed!==undefined&&!/^\d+$/.test(args.seed))throw Error('Seed must be an unsigned 32-bit integer');
  const result=buildTextures(recipes,args.seed===undefined?recipes.seed:Number(args.seed));
  mkdirSync(out,{recursive:true});for(const [name,data] of result.files)writeFileSync(join(out,name),data);
  console.log('Generated '+result.tiles.length+' original materials (seed '+result.manifest.seed+') in '+out);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
