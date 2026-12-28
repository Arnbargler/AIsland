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
function roomProps(b,room,role){return room?{...prop(b.appearance.rooms[room.id][role]),lightingRoom:room.sharedInterior??room.id}:paint;}
// Exactly one quad per rectangle; wind toward its requested visible side.
function face(emit,p,axis,sign,finish=p){
  const a=p.minX,d=p.maxX,c=p.minY,f=p.maxY,e=p.minZ,g=p.maxZ;
  const points=axis==='x'?(sign>0?[[d,c,g],[d,c,e],[d,f,e],[d,f,g]]:[[a,c,e],[a,c,g],[a,f,g],[a,f,e]]):
    axis==='z'?(sign>0?[[a,c,g],[d,c,g],[d,f,g],[a,f,g]]:[[d,c,e],[a,c,e],[a,f,e],[d,f,e]]):
    sign>0?[[a,f,g],[d,f,g],[d,f,e],[a,f,e]]:[[a,c,e],[d,c,e],[d,c,g],[a,c,g]];
  // Rotate the padded siding tile on an exterior plane, including all
  // header and sill fragments, so seams line up across the whole wall.
  const uv=finish.verticalBoards&&axis!=='y'?([x,y,z])=>[y*.62,(axis==='x'?z:x)*1.3]:axis==='x'?([,y,z])=>[z,y]:axis==='z'?([x,y])=>[x,y]:([x,,z])=>[x,z];
  emit({...finish,roof:p.roof,level:p.level},points,normal(axis,sign),uv);
}
function splitRoomFace(b,p,axis,sign,emit){
  // Only split at boundaries intersecting the face's adjacent room strip.
  const tangent=axis==='x'?'z':'x',edge=p[sign>0?max(axis):min(axis)]+sign*.001;
  const rooms=b.rooms.filter(r=>(r.level??0)===(p.level??0)&&edge>=r[min(axis)]&&edge<=r[max(axis)]);
  const lo=p[min(tangent)],hi=p[max(tangent)];
  const cuts=[lo,...new Set(rooms.flatMap(r=>[r[min(tangent)],r[max(tangent)]]).filter(v=>v>lo+1e-7&&v<hi-1e-7)),hi].sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){
    const mid=(cuts[i-1]+cuts[i])/2,room=rooms.find(r=>mid>=r[min(tangent)]-1e-7&&mid<=r[max(tangent)]+1e-7);
    face(emit,{...p,[min(tangent)]:cuts[i-1],[max(tangent)]:cuts[i]},axis,sign,roomProps(b,room,'wall'));
  }
}
// A slab covers only the rooms on its storey. Clip it to each room
// before drawing, leaving the stairwell open even when the landing or
// hall is part of a larger room for lighting purposes.
function roomTiles(b,p,level,emit,ceiling){
  for(const room of b.rooms){
    if((room.level??0)!==level)continue;
    const minX=Math.max(room.minX,p.minX),maxX=Math.min(room.maxX,p.maxX);
    const minZ=Math.max(room.minZ,p.minZ),maxZ=Math.min(room.maxZ,p.maxZ);
    if(maxX>minX&&maxZ>minZ)face(emit,{...p,minX,maxX,minZ,maxZ},'y',ceiling?-1:1,
      ceiling?{...paint,lightingRoom:room.id}:roomProps(b,room,'floor'));
  }
}
export function emitHomeInteriorFaces(b,p,emit){
  if(b.kind!=='home'||p.kind!=='box')return false;
  if(p.id==='floor'||p.slab){
    if(!p.level){
      for(const axis of ['x','y','z'])for(const sign of [-1,1])if(axis!=='y'||sign<0)face(emit,p,axis,sign);
    }else{
      // The underside is the ceiling below. It hides together with the
      // slab, so removing just the roof still shows a finished upstairs.
      roomTiles(b,{...p,minY:p.minY-.04},p.level-1,emit,true);
    }
    roomTiles(b,p,p.level??0,emit,false);
    return true;
  }
  if(!p.wallSide&&p.material!=='interior-wall')return false;
  for(const axis of ['x','y','z'])for(const sign of [-1,1]){
    if(!p.wallSide){
      if(axis==='y')face(emit,p,axis,sign,paint);
      else splitRoomFace(b,p,axis,sign,emit);
      continue;
    }
    // Omit hidden undersides at flush storey joints. At oblique angles
    // those coincident faces can otherwise bleed through as dark seams.
    const [wallAxis,out]=sideAxis[p.wallSide];
    if(axis==='y'&&sign<0&&p.joinBelow)continue;
    if(axis==='y'&&sign>0&&p.joinAbove){
      // Retain the cap for cutaways, a little inside the finished face.
      const edge=out>0?max(wallAxis):min(wallAxis);
      face(emit,{...p,[edge]:p[edge]-out*.025},axis,sign);
      continue;
    }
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
    const inset=.08,storeys=b.storeys??1,y=storeys*floor.ceilingHeight-.04;
    const cap={minX:floor.minX+inset,maxX:floor.maxX-inset,minZ:floor.minZ+inset,maxZ:floor.maxZ-inset,
      minY:y,maxY:y+.035,roof:true,level:storeys-1};
    const terrace=b.parts.find(p=>p.id==='terrace');
    const spans=terrace?[
      {...cap,maxZ:terrace.minZ-inset},
      {...cap,minZ:terrace.minZ-inset,maxX:terrace.minX-inset},
      {...cap,minZ:terrace.minZ-inset,minX:terrace.maxX+inset}
    ]:[cap];
    for(const s of spans){
      face(emit,s,'y',1,{material:'interior-wall'});
      roomTiles(b,s,storeys-1,emit,true);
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
