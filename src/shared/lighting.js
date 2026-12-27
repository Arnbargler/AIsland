// Fixture, room and circuit descriptors derive from the same local coordinate
// system as every other modular building part. No render/physics dependency.
import {GLASS_OPACITY,CURTAIN_OPACITY} from './windows.js';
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
function findRoom(rooms,x,z){
  return rooms.find(r=>x>=r.minX-1e-6&&x<=r.maxX+1e-6&&z>=r.minZ-1e-6&&z<=r.maxZ+1e-6);
}
export function roomAt(b,x,z){return b.lighting&&findRoom(b.lighting.rooms,x,z);}
export function compileLighting(b,recipe){
  const unit=b.id+':unit:0',circuits=[],switches=[],fixtures=[];
  const rooms=(b.rooms??[{id:'shop',minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0}]).map(r=>({...r,id:unit+':room:'+r.id,room:r.id}));
  const home=b.kind==='home';
  const ceiling=home?recipe.parts.find(p=>p.kind==='gable').minY:recipe.parts.find(p=>p.id==='roof-slab').minY;
  function control(key,kind,label,room,initial,sw){
    const id=unit+':lights:'+key,role=kind==='porch'?'outside':'inside';
    circuits.push({id,unit,kind,role,room,label,initial});
    switches.push({id:unit+':switch:'+key,circuit:id,unit,kind,role,room,label,building:b.id,...sw});
    return id;
  }
  function plate({x,z,approach}){
    return {axis:'z',normal:{x:-b.front.x,z:-b.front.z},local:{x,y:1.30,z},position:localPoint(b,x,z),approach:localPoint(b,...approach)};
  }
  const frontZ=home?-.245:-.425;
  // The two grocery ceiling spots still share their original circuit.
  const controls=recipe.lightControls??[{room:'shop',label:'Shop',x:-1.01,z:frontZ,approach:[0,-1.15]}];
  for(const sw of controls){
    const r=rooms.find(room=>room.room===sw.room);
    const circuit=control(home?'ceiling:'+r.room:'inside','ceiling',sw.label,r.id,!home,plate(sw));
    const count=home?1:2;
    for(let i=0;i<count;i++){
      const x=(r.minX+r.maxX)/2,z=r.minZ+(r.maxZ-r.minZ)*(i+.5)/count;
      fixtures.push({id:r.id+':ceiling:'+i,circuit,unit,room:r.id,model:'ceiling',local:{x,y:ceiling-.11,z},
        position:localPoint(b,x,z),direction:{x:0,y:-1,z:0},...LIGHT_MODELS.ceiling});
    }
  }
  const exterior=control('outside','porch','Porch',null,false,plate({x:1.01,z:frontZ,approach:[0,-1.15]}));
  const porchX=home?0:recipe.width/2-.30,porchY=home?2.63:2.2;
  fixtures.push({id:unit+':porch',circuit:exterior,unit,room:null,model:'porch',local:{x:porchX,y:porchY,z:.12},
    position:localPoint(b,porchX,.12),direction:{x:b.front.x,y:0,z:b.front.z},...LIGHT_MODELS.porch});

  // Furniture identity follows an authored placement even after a move.
  // The room lookup has space for a ceiling and one portable source.
  const furnished=new Set();
  if(home)for(const f of b.furniture){
    const mount=f.lamp;if(!mount)continue;
    const {model,baseY,position,approach}=mount,light=LIGHT_MODELS[model];
    const local=toLocal(b,position,baseY+light.height),room=findRoom(rooms,local.x,local.z);
    if(!room||furnished.has(room.id))throw Error('Invalid lamp placement: one lamp per home room, '+f.id);
    furnished.add(room.id);
    const key='lamp:'+f.placement,fixture=unit+':'+key;
    const circuit=control(key,'lamp',light.label,room.id,false,{fixture,support:f.id,position:mount.control,
      local:toLocal(b,mount.control,local.y),approach});
    fixtures.push({id:fixture,circuit,unit,model,room:room.id,support:f.id,baseY,local,position,
      direction:{x:0,y:-1,z:0},...light});
  }
  const windows=b.windows.map(w=>{
    const {x,z}=toLocal(b,w.interaction,0),room=findRoom(rooms,x,z);
    return {id:w.id,room:room?.id??rooms[0].id};
  });
  return {unit,rooms,fixtures,switches,windows,circuits};
}
