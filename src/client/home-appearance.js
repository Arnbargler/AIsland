// Render-only modular home appearance. Source walls, glazing, offsets and
// roof axes are read from the existing compiled catalogue; nothing here
// becomes collision geometry, a portal, a furniture instance or network state.
import {HOME_FINISHES} from '../shared/home-finishes.js';
export const HOME_SURFACES=Object.freeze({
  'wall-brick':'home-brick','house-siding':'home-siding-photo','roof':'home-shingles','house-trim':'home-wood'
});
const SHELL_ROLE=Object.freeze({'wall-brick':'brick','house-siding':'siding','roof':'roof'});
export const HOME_COLORS=Object.freeze({
  // Shell finishes supply their target colour via the vertex attribute.
  'home-brick':0xffffff,'home-siding-photo':0xffffff,'home-shingles':0xffffff,
  'home-ashlar':0xffffff,'home-walnut':0xffffff,
  'home-foundation':0x99958b,'home-wood':0xffffff,'home-stone':0xffffff,'home-gutter':0xa5a49b
});
export const HOME_TEXTURE_IDS=Object.freeze(['home-brick','home-siding-photo','home-shingles','home-foundation','home-wood','home-stone','home-ashlar','home-walnut']);
export const isHomeMaterial=id=>Object.hasOwn(HOME_COLORS,id);
// One material per underlying surface, not per paint or stain. The tint is
// baked into the existing static vertex-colour attribute.
function surfaceProps(id){
  const f=HOME_FINISHES[id];return f?{material:f.surface,finish:id,tint:f.color}:{material:id};
}
// Contemporary shells contain their own recessed entrances and frames.
// Resolve finishes without stretching the wall line across a courtyard.
function finishedShell(b){
  const roles=b.appearance.roles,byWindow=new Map(b.windows.map(w=>[w.part,w]));
  const floor=b.parts.find(p=>p.id==='floor'),parts=[];
  const trim=(id,role,minX,minY,minZ,maxX,maxY,maxZ,roof=false)=>parts.push({
    id,kind:'box',...surfaceProps(roles[role]),minX,minY,minZ,maxX,maxY,maxZ,solid:false,roof
  });
  for(const p of b.parts){
    if(!p.finishRole){parts.push(p);continue;}
    const finish=p.windowPart?byWindow.get(p.windowPart).finish[p.finishRole]:roles[p.finishRole];
    const surface=surfaceProps(finish);
    const part={...p,...surface,verticalBoards:surface.material==='home-siding-photo'&&p.kind!=='gable'&&!HOME_FINISHES[finish].horizontal};
    parts.push(part);
    if(p.kind==='gable'){
      // Continue the authored slope through the eaves, staying inside
      // the lot setbacks. Joined volumes deliberately share a flush edge.
      const apex=p.apex??(p.mono?p.minX:(p.minX+p.maxX)/2),rise=p.maxY-p.minY;
      const left=p.minX===floor.minX?.20:0,right=p.maxX===floor.maxX?.20:0;
      const over=p.mono?(p.riseRight?right:-left):0;
      Object.assign(part,{minX:p.minX-left,maxX:p.maxX+right,minZ:p.minZ-.18,maxZ:p.maxZ+(p.mono?.36:.24),
        apex:apex+over,maxY:p.maxY+Math.abs(over)*rise/(p.maxX-p.minX),
        lowLeft:p.minY-(apex===p.minX?0:left*rise/(apex-p.minX)),
        lowRight:p.minY-(apex===p.maxX?0:right*rise/(p.maxX-apex))});
      parts.push({...part,id:'soffit-'+p.id,finishRole:'deck',...surfaceProps(roles.deck),soffit:true});
    }
    if(p.kind==='hip'){
      Object.assign(part,{minX:p.minX-.30,maxX:p.maxX+.30,minZ:p.minZ-.30,maxZ:p.maxZ+.30});
      parts.push({...part,id:'soffit-'+p.id,finishRole:'deck',...surfaceProps(roles.deck),soffit:true});
    }
    if(p.projection)part.maxZ+=p.projection;
    // Flat roofs keep the wall finish on the parapet. Move the existing
    // top face to the roofing material, even on a brick house.
    if(p.topFinishRole){
      const {topFinishRole,...box}=part;
      parts.push({...box,id:'top-'+p.id,kind:'top',finishRole:topFinishRole,...surfaceProps(roles[topFinishRole])});
    }
    if(p.windowPart){
      const w=byWindow.get(p.windowPart);
      const key=w.axis==='x'?(w.outward>0?'maxX':'minX'):(w.outward>0?'maxZ':'minZ');
      part[key]+=w.outward*(p.finishRole==='sill'?.106:.034);
    }
    if(p.finishRole==='door'){
      if(p.doorSide==='back')part.minZ-=.074;else part.maxZ+=.074;
    }
    if(p.id==='front-door-cap'&&b.style==='cedar'){
      trim('canopy','fascia',p.minX-.18,p.maxY+.04,-.025,p.maxX+.18,p.maxY+.185,.62,true);
      trim('canopy-lining','deck',p.minX-.145,p.maxY+.004,0,p.maxX+.145,p.maxY+.04,.585,true);
    }
  }
  // One continuous base board per wall, including the courtyard returns.
  const {minX:x,maxX:u,minZ:z,maxZ:v}=floor,t=.029;
  const base=(id,a,b,c,d)=>trim('base-'+id,'fascia',a,floor.maxY,b,c,.118,d);
  const terrace=b.parts.find(p=>p.id==='terrace'),door=b.parts.find(p=>p.id==='front-door-cap');
  const rear=b.parts.find(p=>p.id==='rear-door-cap');
  if(rear){
    base('rear-left',x-t,z-t,rear.minX,z);
    base('rear-right',rear.maxX,z-t,u+t,z);
  }else base('rear',x-t,z-t,u+t,z);
  base('west',x-t,z,x,v);
  base('east',u,z,u+t,v);
  if(terrace){
    base('left',x-t,v,terrace.minX+t,v+t);
    base('right',terrace.maxX-t,v,u+t,v+t);
    base('west-return',terrace.minX,terrace.minZ+t,terrace.minX+t,v);
    base('east-return',terrace.maxX-t,terrace.minZ+t,terrace.maxX,v);
  }
  base('entry-left',terrace?.minX??x-t,door.maxZ,door.minX,door.maxZ+t);
  base('entry-right',door.maxX,door.maxZ,terrace?.maxX??u+t,door.maxZ+t);
  for(const f of b.lighting?.fixtures??[]){
    if(!f.sconce)continue;
    const {x,y,z}=f.local;
    const bronze=surfaceProps(roles.windowFrame);
    // Leave the lower beam clear. The diffuser itself is instanced by
    // the lighting view and changes with the front-door circuit.
    parts.push({id:'back-'+f.id,kind:'box',...bronze,minX:x-.089,maxX:x+.089,minY:y-.205,maxY:y+.205,
      minZ:z-.135,maxZ:z-.071,roof:false,solid:false});
    parts.push({id:'visor-'+f.id,kind:'box',...bronze,minX:x-.089,maxX:x+.089,minY:y+.16,maxY:y+.201,
      minZ:z-.072,maxZ:z+.086,roof:false,solid:false});
  }
  return parts;
}
export function homeAppearance(b){
  if(b.kind!=='home')return b.parts;
  if(b.style)return finishedShell(b);
  const roof=b.parts.find(p=>p.kind==='gable');
  if(!roof)return b.parts;
  const {minX:x0,maxX:x1,minZ:z0,maxZ:z1,minY:h,maxY:ridge,axis}=roof,
    alongZ=axis==='z',over=.24,half=(alongZ?x1-x0:z1-z0)/2,drop=(ridge-h)*over/half;
  const roles=b.appearance.roles,windowsByPart=new Map(b.windows.map(w=>[w.part,w]));
  const parts=b.parts.map(original=>{
    // The old 45 mm recess ran through the entire wall, including its
    // corner/end and eave junction. Close the render envelope at the
    // actual recipe perimeter. The inner face and collision stay put.
    let p=original;
    if(p.wallSide){
      const edge={front:['maxZ',z1],back:['minZ',z0],left:['minX',x0],right:['maxX',x1]}[p.wallSide];
      p={...p,[edge[0]]:edge[1]};
    }
    // Frames, shutters and door trim need a tiny proud face after sealing
    // the outer wall; keep their inner bounds and opening widths unchanged.
    if(p.finishRole&&p.kind==='box'&&p.maxZ===z1)p={...p,maxZ:z1+.012};
    else if(p.finishRole&&p.kind==='box'&&p.minZ===z0)p={...p,minZ:z0-.012};
    else if(p.finishRole&&p.kind==='box'&&p.minX===x0)p={...p,minX:x0-.012};
    else if(p.finishRole&&p.kind==='box'&&p.maxX===x1)p={...p,maxX:x1+.012};
    if(p.finishRole){
      const finish=p.windowPart?windowsByPart.get(p.windowPart).finish[p.finishRole]:roles[p.finishRole];
      return {...p,...surfaceProps(finish)};
    }
    const material=HOME_SURFACES[p.material];if(!material)return p;
    const finishRole=SHELL_ROLE[p.material],surface=finishRole?surfaceProps(b.appearance.shell[finishRole]):{material};
    return original===roof?{...p,...surface,minX:x0-over,maxX:x1+over,minZ:z0-over,maxZ:z1+over,minY:h-drop,homeRoof:true}:{...p,...surface};
  });
  const box=(id,material,minX,minY,minZ,maxX,maxY,maxZ,roof=false)=>parts.push({id:'decor-'+id,kind:'box',...surfaceProps(material),minX,minY,minZ,maxX,maxY,maxZ,roof,solid:false});
  // Shared outward-facing band/trim: coordinates in metres, consistent on
  // all four faces, no sill or jamb intrudes into the traversable opening.
  function face(id,axis,edge,out,a,b,y0,y1,projection,material=roles.door,roof=false){
    const lo=Math.min(edge-.065*out,edge+projection*out),hi=Math.max(edge-.065*out,edge+projection*out);
    if(axis==='x')box(id,material,lo,y0,a,hi,y1,b,roof);
    else box(id,material,a,y0,lo,b,y1,hi,roof);
  }
  // Foundation cap stays on the real shell and leaves the front door open.
  const door=b.parts.find(p=>p.id==='front-door-header'),opening=door?[door.minX,door.maxX]:[-.85,.85];
  face('foundation-front-left','z',z1,1,x0,opening[0],.025,.24,.045,'home-foundation');
  face('foundation-front-right','z',z1,1,opening[1],x1,.025,.24,.045,'home-foundation');
  face('foundation-back','z',z0,-1,x0,x1,.025,.24,.045,'home-foundation');
  face('foundation-left','x',x0,-1,z0,z1,.025,.24,.045,'home-foundation');
  face('foundation-right','x',x1,1,z0,z1,.025,.24,.045,'home-foundation');
  // Two layered jambs, a projecting lintel and sills. The recorded glass
  // quad remains precisely the original size and ID, so clicks still work.
  const byId=new Map(b.parts.map(p=>[p.id,p]));
  for(const [i,w] of (b.windows??[]).entries()){
    const p=byId.get(w.part),a=w.axis==='x'?p.minZ:p.minX,bx=w.axis==='x'?p.maxZ:p.maxX,edge=w.axis==='x'?(w.outward>0?x1:x0):(w.outward>0?z1:z0);
    const trim=(name,lo,hi,y0,y1,projection)=>face('window-'+i+'-'+name,w.axis,edge,w.outward,lo,hi,y0,y1,projection,w.finish[name==='sill'?'sill':'frame']);
    trim('sill',a-.10,bx+.10,p.minY-.095,p.minY-.005,.145);
    trim('lintel',a-.075,bx+.075,p.maxY,p.maxY+.09,.085);
    trim('jamb-left',a-.07,a-.005,p.minY,p.maxY,.055);
    trim('jamb-right',bx+.005,bx+.07,p.minY,p.maxY,.055);
  }
  const dh=door?.minY??2.36;
  face('door-head','z',z1,1,opening[0]-.14,opening[1]+.14,dh,dh+.10,.10);
  face('door-left','z',z1,1,opening[0]-.12,opening[0]-.005,.025,dh,.065);
  face('door-right','z',z1,1,opening[1]+.005,opening[1]+.12,.025,dh,.065);
  // Only two eaves get gutters. The beam recipe also supports sloped gable
  // rakes and simple elbows without creating a separate mesh per detail.
  const eaveY=h-drop,beam=(id,material,from,to,width,depth,roof=true)=>parts.push({id:'decor-'+id,kind:'beam',...surfaceProps(material),from,to,width,depth,roof,solid:false});
  for(const s of [-1,1]){
    const edge=alongZ?(s<0?x0:x1):(s<0?z0:z1),outer=edge+s*over;
    const lo=(alongZ?z0:x0)-over,hi=(alongZ?z1:x1)+over;
    const pt=(u,y,v)=>alongZ?[u,y,v]:[v,y,u];
    beam('fascia-'+s,roles.fascia,pt(outer,eaveY-.085,lo),pt(outer,eaveY-.085,hi),.075,.15);
    beam('gutter-'+s,'home-gutter',pt(outer+s*.055,eaveY-.105,lo),pt(outer+s*.055,eaveY-.105,hi),.10,.102);
    // One downspout at back corner of each eave. Surface-only, stays
    // close to wall and clear of entrances, windows and driveways.
    const wall=edge+s*.065,dropCorner=alongZ?z0-.055:x0-.055;
    const from=pt(outer+s*.055,eaveY-.14,lo+.10),to=pt(wall,h-.32,dropCorner);
    beam('gutter-elbow-'+s,'home-gutter',from,to,.075,.075);
    beam('downspout-'+s,'home-gutter',to,pt(wall,.12,dropCorner),.075,.075,false);
    beam('spout-foot-'+s,'home-gutter',pt(wall,.12,dropCorner),pt(wall+s*.12,.075,dropCorner),.075,.075,false);
    // Rake trim is anchored to the same roof slope, extending the eave.
    const end=(alongZ?(s<0?z0:z1):(s<0?x0:x1))+s*over,mid=alongZ?(x0+x1)/2:(z0+z1)/2;
    for(const side of [-1,1]){
      const e=(alongZ?(side<0?x0:x1):(side<0?z0:z1))+side*over;
      beam('rake-'+s+'-'+side,roles.fascia,pt(e,eaveY-.045,end),pt(mid,ridge-.045,end),.075,.11);
    }
  }
  return parts;
}
