import {SHOP_SIGNS,SIGN_ROWS} from '../src/shared/shop-signs.js';
import {generateTile,packAtlas,encodePng,decodeGeneratedPng,label} from './textures.js';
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
// Stroke paths in a normalised cap box. A null lifts the pen.
const glyph={
 A:[[0,1],[.48,0],[.52,0],[1,1],null,[.18,.66],[.82,.66]],
 B:[[0,.5],[.65,.5],[.90,.39],[.94,.18],[.74,0],[0,0],[0,1],[.72,1],[.97,.87],[.97,.66],[.75,.5],[.48,.5]],
 C:[[1,.13],[.78,0],[.23,0],[0,.25],[0,.75],[.23,1],[.78,1],[1,.87]],
 D:[[0,0],[.46,0],[.76,.07],[.96,.28],[1,.5],[.96,.72],[.76,.93],[.46,1],[0,1],[0,0]],
 E:[[.95,0],[0,0],[0,1],[.95,1],null,[0,.5],[.8,.5]],
 F:[[.95,0],[0,0],[0,1],null,[0,.5],[.8,.5]],
 G:[[.95,.17],[.75,0],[.25,0],[0,.23],[0,.77],[.25,1],[.75,1],[1,.8],[1,.53],[.56,.53]],
 I:[[0,0],[0,1]],
 K:[[0,0],[0,1],null,[1,0],[0,.57],null,[.44,.36],[1,1]],
 L:[[0,0],[0,1],[.92,1]],
 M:[[0,1],[0,0],[.50,.62],[1,0],[1,1]],
 N:[[0,1],[0,0],[1,1],[1,0]],
 O:Array.from({length:25},(_,i)=>[.5+.5*Math.cos(i*Math.PI/12),.5+.5*Math.sin(i*Math.PI/12)]),
 P:[[0,1],[0,0],[.68,0],[.93,.13],[.93,.39],[.68,.53],[0,.53]],
 Q:[...Array.from({length:25},(_,i)=>[.5+.5*Math.cos(i*Math.PI/12),.5+.5*Math.sin(i*Math.PI/12)]),null,[.61,.65],[1.05,1.05]],
 R:[[0,1],[0,0],[.65,0],[.91,.11],[.96,.27],[.91,.43],[.65,.54],[0,.54],null,[.53,.54],[1,1]],
 S:[[.94,.11],[.72,0],[.26,0],[.05,.14],[.05,.32],[.25,.43],[.75,.55],[.95,.68],[.95,.86],[.74,1],[.26,1],[.02,.88]],
 T:[[0,0],[1,0],null,[.5,0],[.5,1]],
 U:[[0,0],[0,.76],[.23,1],[.77,1],[1,.76],[1,0]],
 W:[[0,0],[.23,1],[.5,.24],[.77,1],[1,0]],
 Y:[[0,0],[.5,.52],[1,0],null,[.5,.52],[.5,1]]
};
// Red is the letter face and green is a shallow lower edge. The cutout
// shader leaves the actual wall visible between letters and in counters.
export function shopSignTile(size=256){
  const data=Buffer.alloc(size*size*3),rows=size/SIGN_ROWS;
  for(const {row,text,aspect,emblem} of Object.values(SHOP_SIGNS)){
    if(emblem==='maple'){
      const outline=[[.5,.05],[.58,.29],[.68,.22],[.66,.46],[.85,.35],[.82,.56],[.95,.58],[.65,.80],[.51,.77],[.52,.96],[.47,.96],[.48,.77],[.35,.80],[.05,.58],[.18,.56],[.15,.35],[.34,.46],[.32,.22],[.42,.29]];
      for(let y=0;y<rows;y++)for(let x=0;x<size;x++){
        const u=(x+.5)/size,v=(y+.5)/rows;let inside=false;
        for(let i=0,j=outline.length-1;i<outline.length;j=i++){
          const [ax,ay]=outline[i],[bx,by]=outline[j];
          if((ay>v)!==(by>v)&&u<(bx-ax)*(v-ay)/(by-ay)+ax)inside=!inside;
        }
        if(inside){const j=((row*rows+y)*size+x)*3;data[j]=data[j+1]=255;}
      }
      continue;
    }
    if(emblem){
      // Original coffee-and-donut pictogram in the same cutout tile.
      for(let y=0;y<rows;y++)for(let x=0;x<size;x++){
        const u=(x+.5)/size,v=(y+.5)/rows;
        const ring=Math.abs(Math.hypot(u-.5,v-.73)-.215)-.082;
        let steam=1;
        for(const c of [.34,.50,.66]){
          if(v>=.08&&v<=.40)steam=Math.min(steam,Math.abs(u-c-.035*Math.sin(v*19))-.025);
        }
        const d=Math.min(ring,steam),alpha=Math.max(0,Math.min(1,.5-d*rows));
        const j=((row*rows+y)*size+x)*3;
        data[j]=data[j+1]=Math.round(alpha*255);
      }
      continue;
    }
    const widths=[...text].map(c=>({I:0,' ':.28,W:1.22,L:.7,E:.75,F:.75}[c]??.9));
    const gap=.39,advance=widths.reduce((a,w)=>a+w+gap,0)-gap;
    const h=Math.min(.74,aspect/(advance+.55)),r=.105*h;
    let x0=(aspect-advance*h)/2;
    for(const [i,letter] of [...text].entries()){
      const width=widths[i]*h;
      let start=null;
      for(const point of glyph[letter]??[]){
        if(!point){start=null;continue;}
        const end=[x0+point[0]*width,.48+(point[1]-.5)*h];
        if(start){
          const [a,b]=start,dx=end[0]-a,dy=end[1]-b,len=dx*dx+dy*dy;
          const lo=Math.max(0,Math.floor((Math.min(a,end[0])-2*r)*size/aspect));
          const hi=Math.min(size,Math.ceil((Math.max(a,end[0])+2*r)*size/aspect));
          for(let x=lo;x<hi;x++)for(let y=0;y<rows;y++)for(let k=0;k<2;k++){
            const u=(x+.5)/size*aspect-a-k*.022,v=(y+.5)/rows-b-k*.044;
            const t=Math.max(0,Math.min(1,(u*dx+v*dy)/len));
            const alpha=Math.max(0,Math.min(1,.5+(r-Math.hypot(u-dx*t,v-dy*t))*size/aspect));
            const j=((row*rows+y)*size+x)*3+k;
            data[j]=Math.max(data[j],Math.round(255*Math.sqrt(alpha)));
          }
        }
        start=end;
      }
      x0+=width+gap*h;
    }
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
export function produceTile(kind,size=256,sheet=loadProduceSheet()){
  const i=PRODUCE_MATERIALS.indexOf(kind);
  if(i<0||size!==256||sheet.width!==size*2||sheet.height!==size*2)throw Error('Invalid produce tile '+kind);
  const data=Buffer.alloc(size*size*3),col=i%2,row=Math.floor(i/2);
  for(let y=0;y<size;y++){
    const start=((row*size+y)*sheet.width+col*size)*3;
    sheet.data.copy(data,y*size*3,start,start+size*3);
  }
  return wrapPhotoTile(data,size);
}
// Smooth, narrow wrap blend on opposite edges. Interior photographic pixels
// are preserved; the outermost rows/columns agree across a repeated tile.
// The padding in packAtlas then wraps these prepared texels.
function wrapPhotoTile(data,size){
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
// Original generated period-inspired dairy and cheese packages. The photo
// shares the previous single cold-stock slot for front and top surfaces.
export function loadColdStockSource(){
  const stock=decodeGeneratedPng(readFileSync(resolve(ROOT,'assets/textures/sources/cold-stock-photo.png')));
  if(stock.width!==256||stock.height!==256)throw Error('Cold stock source must be a 256 x 256 RGB tile');
  return stock;
}
export function coldStockTile(size=256,source=loadColdStockSource()){
  if(size!==256||source.width!==size||source.height!==size)throw Error('Invalid cold stock photo tile');
  return wrapPhotoTile(Buffer.from(source.data),size);
}
function burgerMenu(size){
  const data=Buffer.alloc(size*size*3),image={width:size,height:size,data};
  function rect(x,y,w,h,c){for(let j=Math.max(0,y);j<Math.min(size,y+h);j++)for(let i=Math.max(0,x);i<Math.min(size,x+w);i++)data.set(c,(j*size+i)*3);}
  rect(0,0,size,size,[238,224,192]);rect(0,0,size,36,[66,52,42]);label(image,17,9,'BURGER WORLD',3,[255,220,125]);
  for(let k=0;k<3;k++){
    const y=43+k*69;
    rect(10,y,85,58,[241,206,148]);
    for(let j=0;j<19;j++){const w=Math.round(65*Math.sqrt(1-((18-j)/19)**2));rect(52-Math.floor(w/2),y+4+j,w,1,[220,156,58]);}
    rect(20,y+24,65,5,[58,105,47]);rect(19,y+29,67,5,[182,62,37]);rect(20,y+34,65,8,[95,52,36]);
    rect(22,y+42,61,7,[224,164,66]);label(image,107,y+7,['CLASSIC','DOUBLE','DELUXE'][k],2,[78,56,37]);label(image,107,y+28,['BURGER','CHEESE','COMBO'][k],2,[90,69,45]);rect(107,y+51,125,2,[182,143,95]);
  }
  return image;
}
export function buildBuildingTextures(){
  const size=256,padding=16,seed=42,tiles=BUILDING_TEXTURE_RECIPES.map(r=>({id:r.id,tileMeters:r.tileMeters,image:generateTile(r,size,seed)}));
  tiles.push({id:'shop-signs',tileMeters:[1,1],image:shopSignTile(size)});
  const produce=loadProduceSheet();
  for(const id of PRODUCE_MATERIALS)tiles.push({id,tileMeters:[.48,.48],image:produceTile(id,size,produce)});
  tiles.push({id:'cold-stock',tileMeters:[.55,.29],image:coldStockTile(size)});
  const burger=[
    {id:'burger-terracotta',kind:'panel',tileMeters:[1.8,1.2],base:[177,93,60],mortar:[99,61,43],brickMeters:[.9,.6],mortarMeters:.015,brickVariation:9,layers:[{cells:5,strength:4},{cells:35,strength:5},{cells:128,strength:3}]},
    {id:'burger-concrete',kind:'surface',tileMeters:[1.5,1.5],base:[219,207,184],layers:[{cells:3,strength:3},{cells:24,strength:6},{cells:128,strength:5}]},
    {id:'burger-metal',kind:'panel',tileMeters:[1.6,1.6],base:[71,76,79],mortar:[41,43,46],brickMeters:[.4,1.6],mortarMeters:.014,brickVariation:4,layers:[{cells:36,strength:2},{cells:128,strength:2}]}
  ];
  for(const r of burger)tiles.push({id:r.id,tileMeters:r.tileMeters,image:generateTile(r,size,seed)});
  tiles.push({id:'burger-menu',tileMeters:[1,1],image:burgerMenu(size)});
  const atlas=packAtlas(tiles,padding,3);
  const manifest={schemaVersion:1,seed,colorSpace:'sRGB',provenance:'Original AIsland procedural masonry, floor and geometric lettering; original AI-generated produce and period-inspired refrigerated stock images with locally prepared seamless tiles. No external artwork.',
    atlas:{file:'building-atlas.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:padding,origin:'top-left'},
    materials:tiles.map((t,i)=>{const {x,y,width,height}=atlas.regions[i];return {id:t.id,tileMeters:t.tileMeters,atlasRegionPx:{x,y,width,height},rgbSha256:createHash('sha256').update(t.image.data).digest('hex')};})};
  return {atlas,manifest,files:new Map([['building-atlas.png',encodePng(atlas.image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(ROOT,'assets/textures/buildings');mkdirSync(out,{recursive:true});for(const [n,b] of buildBuildingTextures().files)writeFileSync(resolve(out,n),b);
  console.log('Generated original building material/sign atlas in '+out);
}
