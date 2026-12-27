// Render existing wall boxes face by face; no new collision, wall layers,
// per-room meshes or coplanar floor overlays. All coordinates are home-local.
import {INTERIOR_FINISHES,INTERIOR_SURFACES} from '../shared/home-interiors.js';
import {HOME_FINISHES} from '../shared/home-finishes.js';
const paint={material:'interior-plaster',tint:0xf5f2e7,lightingInterior:true};
const prop=id=>{const f=INTERIOR_FINISHES[id]??HOME_FINISHES[id];return {material:f.surface,tint:f.color,finish:id,lightingInterior:true};};
export const isInteriorMaterial=id=>Object.hasOwn(INTERIOR_SURFACES,id);
const sideAxis={front:['z',1],back:['z',-1],left:['x',-1],right:['x',1]};
const min=a=>'min'+a.toUpperCase(),max=a=>'max'+a.toUpperCase();
const normal=(axis,sign)=>['x','y','z'].map(a=>a===axis?sign:0);
const roomAt=(b,x,z)=>b.rooms.find(r=>x>=r.minX-1e-7&&x<=r.maxX+1e-7&&z>=r.minZ-1e-7&&z<=r.maxZ+1e-7);
function roomProps(b,room,role){return room?{...prop(b.appearance.rooms[room.id][role]),lightingRoom:room.id}:paint;}
// Exactly one quad per rectangle; wind toward its requested visible side.
function face(emit,p,axis,sign,finish=p){
  const a=p.minX,d=p.maxX,c=p.minY,f=p.maxY,e=p.minZ,g=p.maxZ;
  const points=axis==='x'?(sign>0?[[d,c,g],[d,c,e],[d,f,e],[d,f,g]]:[[a,c,e],[a,c,g],[a,f,g],[a,f,e]]):
    axis==='z'?(sign>0?[[a,c,g],[d,c,g],[d,f,g],[a,f,g]]:[[d,c,e],[a,c,e],[a,f,e],[d,f,e]]):
    sign>0?[[a,f,g],[d,f,g],[d,f,e],[a,f,e]]:[[a,c,e],[d,c,e],[d,c,g],[a,c,g]];
  // Rotate the padded siding tile on an exterior plane, including all
  // header and sill fragments, so seams line up across the whole wall.
  const uv=p.verticalBoards&&axis!=='y'?([x,y,z])=>[y*.62,(axis==='x'?z:x)*1.3]:axis==='x'?([,y,z])=>[z,y]:axis==='z'?([x,y])=>[x,y]:([x,,z])=>[x,z];
  emit({...finish,roof:p.roof},points,normal(axis,sign),uv);
}
function splitRoomFace(b,p,axis,sign,emit){
  // Only split at boundaries intersecting the face's adjacent room strip.
  const tangent=axis==='x'?'z':'x',edge=p[sign>0?max(axis):min(axis)]+sign*.001;
  const rooms=b.rooms.filter(r=>edge>=r[min(axis)]&&edge<=r[max(axis)]);
  const lo=p[min(tangent)],hi=p[max(tangent)];
  const cuts=[lo,...new Set(rooms.flatMap(r=>[r[min(tangent)],r[max(tangent)]]).filter(v=>v>lo+1e-7&&v<hi-1e-7)),hi].sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){
    const mid=(cuts[i-1]+cuts[i])/2,room=axis==='x'?roomAt(b,edge,mid):roomAt(b,mid,edge);
    face(emit,{...p,[min(tangent)]:cuts[i-1],[max(tangent)]:cuts[i]},axis,sign,roomProps(b,room,'wall'));
  }
}
export function emitHomeInteriorFaces(b,p,emit){
  if(b.kind!=='home'||p.kind!=='box')return false;
  if(p.id==='floor'){
    for(const axis of ['x','y','z'])for(const sign of [-1,1])if(axis!=='y'||sign<0)face(emit,p,axis,sign);
    for(const r of b.rooms)face(emit,{...p,...r,roof:false},'y',1,roomProps(b,r,'floor'));
    return true;
  }
  if(!p.wallSide&&p.material!=='interior-wall')return false;
  for(const axis of ['x','y','z'])for(const sign of [-1,1]){
    if(!p.wallSide){
      if(axis==='y')face(emit,p,axis,sign,paint);
      else splitRoomFace(b,p,axis,sign,emit);
      continue;
    }
    const [wallAxis,out]=sideAxis[p.wallSide];
    if(axis===wallAxis){
      if(sign===out)face(emit,p,axis,sign);else splitRoomFace(b,p,axis,sign,emit);
      continue;
    }
    // An end face on the outside perimeter belongs to the exterior,
    // not a painted window reveal. Otherwise the recessed corner can
    // appear as a luminous stripe even when the faces physically touch.
    if(axis!=='y'){
      const floor=b.parts.find(p=>p.id==='floor'),edge=sign>0?max(axis):min(axis);
      if(Math.abs(p[edge]-floor[edge])<1e-7){face(emit,p,axis,sign);continue;}
    }
    // Hidden top/bottom caps and the abutting ends of header/sill blocks
    // do not need a second material or more vertices.
    const exposed=axis==='y'?(sign>0?!!p.insideSill:p.id.includes('header')):p.id.includes('pier');
    if(!exposed){face(emit,p,axis,sign);continue;}
    // Glazing occupies the outer .06-.11 m; keep the exterior part of
    // reveal masonry/cladding and make the inner part painted plaster.
    // The horizontal inner window sill uses that pane's existing finish.
    const inner=p[out>0?min(wallAxis):max(wallAxis)],outer=p[out>0?max(wallAxis):min(wallAxis)];
    const cut=inner+out*.11;
    if(Math.abs(outer-inner)<=.110001){face(emit,p,axis,sign);continue;}
    const innerPart={...p,[out>0?max(wallAxis):min(wallAxis)]:cut};
    const outerPart={...p,[out>0?min(wallAxis):max(wallAxis)]:cut};
    const sill=p.insideSill&&axis==='y'&&sign===1?b.windows.find(w=>w.part===p.insideSill)?.finish.sill:null;
    face(emit,innerPart,axis,sign,sill?prop(sill):paint);
    face(emit,outerPart,axis,sign);
  }
  return true;
}
// Visible from below only; hides with roof/attic geometry for inspection.
export function emitHomeCeiling(b,emit){
  if(b.kind!=='home')return;
  const floor=b.parts.find(p=>p.id==='floor');
  if(floor?.ceilingHeight){
    // The floor and ceiling follow the same tiled room outline. Leave
    // uncovered recesses open to the sky even on flat and split roofs.
    // Stop halfway through the walls. Taking the white cap all the way
    // to the outside leaves a flashing hairline as the camera moves.
    const inset=.08,y=floor.ceilingHeight-.04;
    const cap={minX:floor.minX+inset,maxX:floor.maxX-inset,minZ:floor.minZ+inset,maxZ:floor.maxZ-inset,
      minY:y,maxY:y+.035,roof:true};
    const terrace=b.parts.find(p=>p.id==='terrace');
    const spans=terrace?[
      {...cap,maxZ:terrace.minZ-inset},
      {...cap,minZ:terrace.minZ-inset,maxX:terrace.minX-inset},
      {...cap,minZ:terrace.minZ-inset,minX:terrace.maxX+inset}
    ]:[cap];
    for(const s of spans){
      face(emit,s,'y',1,{material:'interior-wall'});
      for(const r of b.rooms){
        const minX=Math.max(r.minX,s.minX),maxX=Math.min(r.maxX,s.maxX);
        const minZ=Math.max(r.minZ,s.minZ),maxZ=Math.min(r.maxZ,s.maxZ);
        if(maxX>minX&&maxZ>minZ)face(emit,{...s,minX,maxX,minZ,maxZ},'y',-1,{...paint,lightingRoom:r.id});
      }
    }
    return;
  }
  const roof=b.parts.find(p=>p.kind==='gable');
  if(!roof)return;
  // A continuous opaque ceiling cap slightly intersects the top of the
  // walls. The room finishes stop inside the shell, never at the exterior
  // eave. This also blocks rays into the one-sided decorative attic.
  const inset=.20,y=roof.minY-.04,cap={minX:roof.minX+inset,maxX:roof.maxX-inset,minZ:roof.minZ+inset,maxZ:roof.maxZ-inset,minY:y,maxY:roof.minY+.015,roof:true};
  for(const r of b.rooms){
    const clipped={...r,minX:Math.max(r.minX,cap.minX),maxX:Math.min(r.maxX,cap.maxX),minZ:Math.max(r.minZ,cap.minZ),maxZ:Math.min(r.maxZ,cap.maxZ),minY:y,maxY:y,roof:true};
    face(emit,clipped,'y',-1,{...paint,lightingRoom:r.id});
  }
  const upper={material:'interior-wall'};
  face(emit,cap,'y',1,upper);
  for(const axis of ['x','z'])for(const sign of [-1,1])face(emit,cap,axis,sign,upper);
}
