import {STOREY_HEIGHT} from './storeys.js';
// Fixture, room and circuit descriptors derive from the same local coordinate
// system as every other modular building part. No render/physics dependency.
import {GLASS_OPACITY,CURTAIN_OPACITY} from './windows.js';
// Keep the room shader, compiler validation and texture stride in step.
export const FIXTURES_PER_ROOM=3;
export const LIGHT_MODELS=Object.freeze({
  ceiling:Object.freeze({color:0xffedcb,brightness:.78,range:5.5}),
  porch:Object.freeze({color:0xffcc80,brightness:.65,range:4}),
  bedside:Object.freeze({label:'Bedside lamp',height:.42,color:0xffca83,brightness:.24,range:2.7,candela:1.5}),
  desk:Object.freeze({label:'Desk lamp',height:.44,color:0xffd497,brightness:.29,range:3,candela:1.8}),
  table:Object.freeze({label:'Table lamp',height:.38,color:0xffca83,brightness:.24,range:2.7,candela:1.45}),
  floor:Object.freeze({label:'Floor lamp',height:1.45,color:0xffd497,brightness:.38,range:3.8,candela:4})
});
export const lightTransmission=closed=>closed?1-CURTAIN_OPACITY:1-GLASS_OPACITY;
export function localPoint(b,x,z){return {x:b.origin.x+b.right.x*x+b.front.x*z,z:b.origin.z+b.right.z*x+b.front.z*z};}
function toLocal(b,p,y){
  const dx=p.x-b.origin.x,dz=p.z-b.origin.z;
  return {x:dx*b.right.x+dz*b.right.z,y,z:dx*b.front.x+dz*b.front.z};
}
function findRoom(rooms,x,z,level=0){
  return rooms.find(r=>(r.level??0)===level&&x>=r.minX-1e-6&&x<=r.maxX+1e-6&&z>=r.minZ-1e-6&&z<=r.maxZ+1e-6);
}
export function roomAt(b,x,z,level=0){return b.lighting&&findRoom(b.lighting.rooms,x,z,level);}
export function compileLighting(b,recipe){
  const prefix=b.id+':unit:',unit=prefix+(b.units?'common':'0'),circuits=[],switches=[],fixtures=[];
  const rooms=(b.rooms??[{id:'shop',minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0}]).map(r=>{
    const owner=r.unit?prefix+r.unit:unit;
    return {...r,id:owner+':room:'+r.id,room:r.id,unit:owner};
  });
  const home=b.kind==='home';
  const ceiling=recipe.ceilingHeight??(home?recipe.parts.find(p=>p.kind==='gable').minY:recipe.parts.find(p=>p.id==='roof-slab').minY);
  function control(key,kind,label,room,initial,sw,owner=unit){
    const id=owner+':lights:'+key,role=kind==='porch'?'outside':'inside';
    circuits.push({id,unit:owner,kind,role,room,label,initial});
    switches.push({id:owner+':switch:'+key,circuit:id,unit:owner,kind,role,room,label,building:b.id,...sw});
    return id;
  }
  function plate({x,z,level=0,approach,normal:[nx,nz]=[0,-1]}){
    if(!((Math.abs(nx)===1&&nz===0)||(Math.abs(nz)===1&&nx===0)))throw Error('Invalid switch normal in '+recipe.id);
    return {axis:nx?'x':'z',normal:{x:b.right.x*nx+b.front.x*nz,z:b.right.z*nx+b.front.z*nz},
      ...(level?{level}:{}),local:{x,y:1.30+level*STOREY_HEIGHT,z},position:localPoint(b,x,z),approach:localPoint(b,...approach)};
  }
  // Shop displays and aisles can share several spots on a single switch.
  // Their positions follow the plan independently of the entrance offset.
  for(const sw of recipe.lightControls){
    const r=rooms.find(room=>room.room===sw.room);
    const circuit=control(home?'ceiling:'+r.room:r.room==='shop'?'inside':'inside:'+r.room,'ceiling',sw.label,r.id,sw.initial??!home,plate(sw),r.unit);
    const spots=sw.ceilings??[sw.ceiling??[(r.minX+r.maxX)/2,(r.minZ+r.maxZ)/2]];
    if(!spots.length||spots.length>FIXTURES_PER_ROOM)throw Error('Invalid ceiling count in '+recipe.id);
    for(const [i,[x,z]] of spots.entries()){
      fixtures.push({id:r.id+':ceiling:'+i,circuit,unit:r.unit,room:r.id,model:'ceiling',...(r.level?{level:r.level}:{}),local:{x,y:ceiling-.11+(r.level??0)*STOREY_HEIGHT,z},
        position:localPoint(b,x,z),direction:{x:0,y:-1,z:0},...LIGHT_MODELS.ceiling});
    }
  }
  const exterior=control('outside','porch',recipe.canopyLights?'Forecourt':'Porch',null,!!recipe.canopyLights,plate(recipe.porchControl??{x:1.01,z:-.245,approach:[0,-1.15]}));
  const porch=recipe.porchLights??[[0,.12]];
  for(const [i,[x,z]] of porch.entries()){
    fixtures.push({id:unit+':porch'+(porch.length===1?'':':'+i),circuit:exterior,unit,room:null,model:'porch',
      local:{x,y:recipe.porchLights?2.12:2.63,z},sconce:!!recipe.porchLights,
      position:localPoint(b,x,z),direction:{x:b.front.x,y:0,z:b.front.z},...LIGHT_MODELS.porch});
  }

  for(const [i,[x,z]] of (recipe.canopyLights??[]).entries()){
    fixtures.push({id:unit+':canopy:'+i,circuit:exterior,unit,room:null,model:'porch',canopy:true,
      local:{x,y:3.52,z},position:localPoint(b,x,z),direction:{x:0,y:-1,z:0},color:0xffedcb,brightness:.72,range:7});
  }
  // Furniture identity follows an authored placement even after a move.
  // A pair of nightstands needs two independently addressable sources.
  const furnished=new Map();
  if(home)for(const f of b.furniture){
    const mount=f.lamp;if(!mount)continue;
    const {model,position,approach}=mount,light=LIGHT_MODELS[model],baseY=mount.baseY+(f.level??0)*STOREY_HEIGHT;
    const local=toLocal(b,position,baseY+light.height),room=findRoom(rooms,local.x,local.z,f.level);
    const count=furnished.get(room?.id)??0;
    if(!room||count>=FIXTURES_PER_ROOM-1)throw Error('Invalid lamp placement: expected a room with an unused lamp position, '+f.id);
    furnished.set(room.id,count+1);
    const key='lamp:'+f.placement,fixture=room.unit+':'+key;
    // Name a matching pair by position in the plan for the resident
    // inspector. Stable IDs stay attached to the movable furniture.
    const other=count&&fixtures.find(v=>v.room===room.id&&v.model===model);
    let label=light.label;
    if(other){
      const dx=local.x-other.local.x,dz=local.z-other.local.z;
      const sides=Math.abs(dx)>Math.abs(dz)?['Left','Right']:['Rear','Front'];
      const second=Number((Math.abs(dx)>Math.abs(dz)?dx:dz)>0);
      label=sides[second]+' '+light.label.toLowerCase();
      const prior=sides[1-second]+' '+light.label.toLowerCase();
      circuits.find(c=>c.id===other.circuit).label=prior;
      switches.find(s=>s.circuit===other.circuit).label=prior;
    }
    const circuit=control(key,'lamp',label,room.id,false,{fixture,support:f.id,...(f.level?{level:f.level}:{}),position:mount.control,
      local:toLocal(b,mount.control,local.y),approach},room.unit);
    fixtures.push({id:fixture,circuit,unit:room.unit,model,room:room.id,support:f.id,...(f.level?{level:f.level}:{}),baseY,local,position,
      direction:{x:0,y:-1,z:0},...light});
  }
  const windows=b.windows.map(w=>{
    const {x,z}=toLocal(b,w.interaction,0),room=findRoom(rooms,x,z,w.level);
    return {id:w.id,room:room?.sharedInterior?unit+':room:'+room.sharedInterior:room?.id??rooms[0].id};
  });
  return {unit,rooms,fixtures,switches,windows,circuits};
}
