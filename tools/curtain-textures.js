// Original offline procedural 1950s-inspired curtain fabrics. A folded
// appearance, seam, woven detail and hem are baked into each flat tile.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {CURTAIN_STYLES,CURTAIN_ATLAS,windowHash} from '../src/shared/windows.js';
import {encodePng} from './textures.js';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..'),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function buildCurtainTextures(styles=CURTAIN_STYLES){
  const {tileSize:s,padding:p,columns,width,height}=CURTAIN_ATLAS,inner=s-2*p,data=Buffer.alloc(width*height*3),materials=[];
  for(const [i,style] of styles.entries()){
    const tile=Buffer.alloc(inner*inner*3),rgb=[style.color>>16,(style.color>>8)&255,style.color&255];
    for(let y=0;y<inner;y++)for(let x=0;x<inner;x++){
      const u=(x+.5)/inner,v=(y+.5)/inner,tau=2*Math.PI;
      const pleat=Math.sin(tau*(u*10+.06*Math.sin(v*3.6+i)))+.30*Math.sin(tau*(u*20+.12));
      const gather=.85+.15*Math.sin(Math.PI*v),center=Math.exp(-Math.pow((u-.5)/.009,2)),hem=Math.exp(-Math.pow((v-.958)/.008,2)),header=Math.exp(-Math.pow((v-.035)/.013,2));
      const woven=((x+y)%2?1:-1)*.018+(windowHash(42+i,x+':'+y)%100/100-.5)*.028;
      let pattern=0;
      const a=u*8+.14*Math.sin(tau*u*10),b=v*9;
      if(style.pattern==='stripe')pattern=.075*Math.cos(tau*a);
      if(style.pattern==='dot')pattern=.12*Math.exp(-28*(Math.pow(a-Math.round(a),2)+Math.pow(b-Math.round(b),2)));
      if(style.pattern==='diamond')pattern=.08*Math.cos(tau*(a+b))*Math.cos(tau*(a-b));
      if(style.pattern==='check')pattern=.085*Math.cos(tau*a)*Math.cos(tau*b);
      const shade=1+.19*pleat*gather-.27*center-.12*hem-.15*header+pattern+woven;
      for(let c=0;c<3;c++)tile[(y*inner+x)*3+c]=Math.round(clamp(rgb[c]*shade,0,255));
    }
    const col=i%columns,row=Math.floor(i/columns),x0=col*s+p,y0=row*s+p;
    // Edge-clamp gutters rather than wrap the non-repeating curtain image.
    for(let y=-p;y<inner+p;y++)for(let x=-p;x<inner+p;x++){
      const from=(clamp(y,0,inner-1)*inner+clamp(x,0,inner-1))*3,to=((y0+y)*width+x0+x)*3;
      tile.copy(data,to,from,from+3);
    }
    materials.push({...style,atlasRegionPx:{x:x0,y:y0,width:inner,height:inner},rgbSha256:createHash('sha256').update(tile).digest('hex')});
  }
  const image={width,height,data},manifest={schemaVersion:1,seed:42,colorSpace:'sRGB',provenance:'Original procedural AIsland curtain fabric, pleats, seams and woven patterns; no external art.',
    atlas:{file:'curtain-atlas.png',width,height,paddingPixels:p,origin:'top-left'},materials};
  return {image,manifest,files:new Map([['curtain-atlas.png',encodePng(image)],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const out=resolve(ROOT,'assets/textures/curtains');mkdirSync(out,{recursive:true});
  for(const [name,bytes] of buildCurtainTextures().files)writeFileSync(resolve(out,name),bytes);
  console.log('Generated eight original curtain fabrics in '+out);
}
