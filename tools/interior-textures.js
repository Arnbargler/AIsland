// Original periodic mid-century inspired interior materials. Offline only;
// metre-scale repeats, tiny grain, painted relief, no external art.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {INTERIOR_SURFACES} from '../src/shared/home-interiors.js';
import {packAtlas,encodePng} from './textures.js';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..'),S=128,TAU=2*Math.PI;
const fract=x=>x-Math.floor(x),distance=x=>Math.abs(x-Math.round(x));
const clamp=x=>Math.max(0,Math.min(255,Math.round(x)));
const hash=(x,y,seed)=>{let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263)^Math.imul(seed,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;};
const shade=(rgb,d)=>rgb.map(v=>v+d);
const wave=(x,y)=>Math.sin(TAU*x)*Math.cos(TAU*y);
function sample(id,x,y,seed){
  const u=(x+.5)/S,v=(y+.5)/S,grain=hash(x,y,seed)-.5,cloud=2*wave(u*2,v*3)+1.5*wave(u*5,v*4);
  switch(id){
    case 'interior-plaster':return shade([226,226,226],cloud+grain*7);
    case 'interior-floral':{
      const a=fract(u*2+(Math.floor(v*2)%2)*.5)-.5,b=fract(v*2)-.5,r=Math.hypot(a,b),theta=Math.atan2(b,a);
      let color=[226,214,186];
      const leaf=Math.abs(a+.18+.10*Math.sin(TAU*b))<.027&&b>.10&&b<.41;
      if(leaf||Math.hypot((a+.17)*2,(b-.26)*3)<.18)color=[120,143,105];
      if(r<.12+.047*Math.cos(5*theta))color=[181,113,110];
      if(r<.042)color=[191,148,82];
      return shade(color,grain*5+cloud*.6);
    }
    case 'interior-stripe':{
      const a=distance(u*4);return shade(a<.04?[169,128,100]:a<.13?[197,167,140]:a<.23?[233,220,198]:[210,198,174],grain*5+cloud*.5);
    }
    case 'interior-diamond':{
      const d=distance((u+v)*3),e=distance((u-v)*3);
      return shade(d<.035||e<.035?[137,158,119]:d<.09||e<.09?[214,220,186]:[193,205,173],cloud+grain*5);
    }
    case 'interior-atomic':{
      const a=fract(u*2)-.5,b=fract(v*2)-.5,beam=Math.abs(a*.8+b*.6)<.025&&Math.hypot(a,b)<.30;
      const oval=Math.hypot((a-.17)*2.8,(b+.20)*6)<.42;
      return shade(oval?[189,138,86]:beam||Math.hypot(a,b)<.055?[71,112,109]:[191,211,196],grain*5+cloud*.6);
    }
    case 'interior-panel':{
      const board=Math.floor(u*6),q=fract(u*6),line=q<.025?-29:q<.06?12:0;
      const grainLine=7*Math.sin(TAU*(u*49+.12*wave(v,u*3)))+4*Math.sin(TAU*(u*91+v*2));
      return shade([163,116,73],line+grainLine+cloud+grain*5+16*(hash(board,0,seed)-.5));
    }
    case 'interior-hardwood':{
      const row=Math.floor(v*6),q=fract(v*6),a=fract(u*2+(row%3)/3),col=Math.floor(u*2+(row%3)/3)%2,
        seam=q<.033||a<.018?-34:q<.075||a<.037?9:0,
        wood=6*Math.sin(TAU*(v*49+.13*wave(u*2,v*3)))+4*Math.sin(TAU*(v*83+u*2));
      return shade([187,140,88],seam+wood+grain*5+22*(hash(col,row,seed)-.5));
    }
    case 'interior-lino-check':{
      const a=Math.floor(u*2),b=Math.floor(v*2);
      const base=(a+b)%2?[120,147,137]:[221,211,179];
      return shade(base,cloud+grain*13+3*wave(u*21,v*23));
    }
    case 'interior-lino-speckle':{
      const fleck=hash(x,y,seed+99);return shade(fleck>.92?[142,159,143]:fleck<.06?[222,211,176]:[184,193,169],cloud+grain*8+4*wave(u*17,v*13));
    }
    case 'interior-carpet':return shade([210,210,210],grain*24+cloud+5*((x+y)%2?1:-1));
    case 'interior-fabric':{
      const weave=5*Math.cos(TAU*u*32)+4*Math.cos(TAU*v*32)+3*Math.cos(TAU*(u+v)*32);
      return shade([216,216,216],weave+grain*9+cloud);
    }
    case 'interior-tweed':{
      const a=Math.floor(x/2),b=Math.floor(y/2);
      const thread=((a+b)%2?11:-11)+18*(hash(a,b,seed+71)-.5);
      return shade([202,202,202],thread+grain*13+cloud);
    }
    case 'interior-plaid':{
      const a=distance(u*2),b=distance(v*2);
      const band=a<.13||b<.13?-38:0,overlap=a<.13&&b<.13?-21:0;
      const pin=(a>.17&&a<.21)||(b>.17&&b<.21)?25:0;
      return shade([213,213,213],band+overlap+pin+grain*7+3*((x+y)%2?1:-1));
    }
    case 'interior-laminate':{
      const speck=hash(x,y,seed+91),mottle=7*wave(u*11,v*9)+4*wave(u*23,v*17);
      return shade([218,218,218],mottle+grain*7+(speck>.94?-24:speck<.06?13:0));
    }
    case 'interior-tile':{
      const a=fract(u*4),b=fract(v*4),row=Math.floor(v*4),col=Math.floor(u*4);
      const line=a<.045||b<.045?[139,140,130]:a<.075||b<.075?[241,238,216]:[216,219,203];
      return shade(line,grain*4+cloud+6*(hash(col,row,seed)-.5));
    }
  }
}
export function buildInteriorTextures(seed=42){
  const tiles=Object.entries(INTERIOR_SURFACES).map(([id,{tileMeters}],i)=>{
    const data=Buffer.alloc(S*S*3);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){
      const rgb=sample(id,x,y,seed+i);for(let c=0;c<3;c++)data[(y*S+x)*3+c]=clamp(rgb[c]);
    }
    return {id,tileMeters,image:{width:S,height:S,data}};
  });
  const atlas=packAtlas(tiles,8),manifest={schemaVersion:1,seed,colorSpace:'sRGB',provenance:'Original deterministic procedural AIsland plaster, wallpapers, wood, linoleum, carpet and ceramic tile, woven fabrics, tweed, plaid and laminate.',
    atlas:{file:'interior-atlas.png',width:atlas.image.width,height:atlas.image.height,paddingPixels:8,origin:'top-left'},
    materials:tiles.map((t,i)=>({id:t.id,tileMeters:t.tileMeters,atlasRegionPx:atlas.regions[i],rgbSha256:createHash('sha256').update(t.image.data).digest('hex')}))};
  return {atlas,manifest,files:new Map([['interior-atlas.png',encodePng(atlas.image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(ROOT,'assets/textures/interiors');mkdirSync(out,{recursive:true});
  for(const [name,bytes] of buildInteriorTextures().files)writeFileSync(resolve(out,name),bytes);
  console.log('Generated '+Object.keys(INTERIOR_SURFACES).length+' shared interior materials in '+out);
}
