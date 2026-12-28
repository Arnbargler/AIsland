// Original photographic home-only texture atlas and subtle derived normal atlas.
// The source is normalized RGB8, so regeneration needs no third-party tool.
import {packAtlas,encodePng,decodeGeneratedPng,generateTile} from './textures.js';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const size=256,padding=16;
export const HOME_TEXTURES=Object.freeze([
  {id:'home-brick',tileMeters:[.72,.64],strength:1.6,invert:true},
  {id:'home-siding-photo',tileMeters:[1.3,1.08],strength:1.05},
  {id:'home-shingles',tileMeters:[1.45,.84],strength:1.25},
  {id:'home-foundation',tileMeters:[.8,.8],strength:.48},
  {id:'home-wood',tileMeters:[1.20,.28],strength:.55,procedural:'wood'},
  {id:'home-stone',tileMeters:[.48,.48],strength:.42,procedural:'stone'},
  // Four running-bond courses per tile, eight per 2.85 m storey.
  {id:'home-ashlar',tileMeters:[3.2,1.425],strength:1.10,procedural:'ashlar'},
  {id:'home-walnut',tileMeters:[2.8,1.14],strength:.70,procedural:'walnut'}
]);
function tile(sheet,i){
  const data=Buffer.alloc(size*size*3);
  for(let y=0;y<size;y++){
    const start=((Math.floor(i/2)*size+y)*sheet.width+i%2*size)*3;
    sheet.data.copy(data,y*size*3,start,start+size*3);
  }
  // Narrow, identical opposite-edge strips, with the actual photo preserved
  // over the rest of the tile. Both colour and relief wrap with the atlas.
  for(let axis=0;axis<2;axis++){
    const before=Buffer.from(data),band=10;
    for(let d=0;d<band;d++){
      const t=d/(band-1),w=.5*(1-t*t*(3-2*t));
      for(let j=0;j<size;j++)for(let c=0;c<3;c++){
        const a=3*(axis===0?j*size+d:d*size+j)+c,b=3*(axis===0?j*size+size-1-d:(size-1-d)*size+j)+c;
        data[a]=Math.round(before[a]*(1-w)+before[b]*w);data[b]=Math.round(before[b]*(1-w)+before[a]*w);
      }
    }
  }
  return {width:size,height:size,data};
}
// Two neutral, original procedural trim tiles. Grain runs along U; the
// palette tint supplies painted/stained colour. Periodic sine and wrapped
// noise keep narrow millwork seamless without baking six colour variants.
function trimTile(recipe){
  if(recipe.procedural==='ashlar'){
    // The shell shader normalizes luminance before applying the warm
    // colour. Recessed mortar and fine sandy grain share the normal tile.
    return generateTile({...recipe,kind:'brick',base:[208,208,208],mortar:[148,148,148],
      brickMeters:[.8,.35625],mortarMeters:.014,brickVariation:11,
      layers:[{cells:6,strength:7},{cells:22,strength:6},{cells:86,strength:8},{cells:204,strength:17}]},size,1955);
  }
  const walnut=recipe.procedural==='walnut',wood=recipe.procedural==='wood'||walnut;
  const image=generateTile({id:recipe.id,kind:'surface',base:walnut?[189,189,189]:wood?[243,243,243]:[237,237,237],
    layers:wood?[{cells:5,strength:4},{cells:28,strength:2},{cells:128,strength:2}]:
      [{cells:5,strength:6},{cells:22,strength:7},{cells:97,strength:6}]},size,42);
  if(wood){
    const tau=Math.PI*2;
    // Wrapped, nonuniform fibres (rather than a repeating sine stripe).
    const fibre=(t,n,seed)=>{
      const q=t*n,i=Math.floor(q),f=q-i,w=f*f*(3-2*f);
      const at=k=>{let h=Math.imul((k%n+n)%n^seed,0x9e3779b1);h=Math.imul(h^(h>>>16),0x7feb352d);return ((h^(h>>>15))>>>0)/2147483648-1;};
      return at(i)*(1-w)+at(i+1)*w;
    };
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=(x+.5)/size,v=(y+.5)/size;
      const warp=.008*Math.sin(tau*(2*u+v))+.003*Math.sin(tau*(5*u-2*v));
      const grain=fibre(v+warp,23,0x4312),fine=fibre(v+.6*warp,83,0x9245);
      let detail=12*grain+5*fine-9*Math.pow(Math.max(0,-fine),3);
      if(walnut){
        // Six horizontal boards. Individual grain wraps over the full
        // width while the saw cuts meet exactly across adjacent tiles.
        const board=Math.floor(6*v),height=6*v-board,edge=Math.min(height,1-height);
        const ring=height+.14*Math.sin(tau*u+board*4)+.05*Math.cos(2*tau*u+height);
        const dark=fibre(ring,13,414+board);
        detail+=14*fibre(board,1,179+board)+14*dark-8*Math.max(-dark,0)**3;
        detail-=edge<.025?72:edge<.05?25:0;
      }
      const i=(y*size+x)*3,value=Math.round(Math.max(0,Math.min(255,image.data[i]+detail)));
      image.data[i]=image.data[i+1]=image.data[i+2]=value;
    }
  }
  return image;
}
function normalTile(image,recipe){
  const lum=new Float64Array(size*size),height=new Float64Array(lum.length),data=Buffer.alloc(image.data.length);
  for(let i=0;i<lum.length;i++)lum[i]=(image.data[3*i]*.2126+image.data[3*i+1]*.7152+image.data[3*i+2]*.0722)/255;
  const wrap=n=>(n+size)%size;
  const at=(a,x,y)=>a[wrap(y)*size+wrap(x)];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const v=(4*at(lum,x,y)+at(lum,x-1,y)+at(lum,x+1,y)+at(lum,x,y-1)+at(lum,x,y+1))/8;
    height[y*size+x]=recipe.invert?1-v:v;
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(at(height,x+1,y)-at(height,x-1,y))*recipe.strength,dy=(at(height,x,y+1)-at(height,x,y-1))*recipe.strength,len=Math.hypot(dx,dy,1),i=3*(y*size+x);
    data[i]=Math.round(127.5*(1-dx/len));data[i+1]=Math.round(127.5*(1+dy/len));data[i+2]=Math.round(127.5*(1+1/len));
  }
  return {width:size,height:size,data};
}
export function buildHomeTextures(){
  const sheet=decodeGeneratedPng(readFileSync(resolve(root,'assets/textures/sources/home-material-photo-sheet.png')));
  if(sheet.width!==size*2||sheet.height!==size*2)throw Error('Invalid home material source dimensions');
  const tiles=HOME_TEXTURES.map((r,i)=>({...r,image:r.procedural?trimTile(r):tile(sheet,i)})),normals=tiles.map(t=>({...t,image:normalTile(t.image,t)}));
  const atlas=packAtlas(tiles,padding),normalAtlas=packAtlas(normals,padding);
  const manifest={schemaVersion:1,colorSpace:'sRGB',provenance:'Original AI-generated photographic material sheet, author-normalized full-course crops, wrapped edge preparation and derived tangent-space relief. Original procedural trim, ashlar limestone and walnut board tiles. No external artwork.',
    atlas:{file:'home-atlas.png',normalFile:'home-normal.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:padding,origin:'top-left'},
    materials:tiles.map((t,i)=>{const {x,y,width,height}=atlas.regions[i];return {id:t.id,tileMeters:t.tileMeters,atlasRegionPx:{x,y,width,height},rgbSha256:createHash('sha256').update(t.image.data).digest('hex'),normalSha256:createHash('sha256').update(normals[i].image.data).digest('hex')};})};
  return {atlas,normalAtlas,manifest,files:new Map([['home-atlas.png',encodePng(atlas.image)],['home-normal.png',encodePng(normalAtlas.image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(root,'assets/textures/homes');mkdirSync(out,{recursive:true});
  for(const [name,data] of buildHomeTextures().files)writeFileSync(resolve(out,name),data);
  console.log('Generated home colour and normal atlases in '+out);
}
