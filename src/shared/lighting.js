// Fixture, room and circuit descriptors derive from the same local coordinate
// system as every other modular building part. No render/physics dependency.
import {GLASS_OPACITY,CURTAIN_OPACITY} from './windows.js';
export const LIGHT_MODELS=Object.freeze({
  ceiling:Object.freeze({color:0xffedcb,brightness:.78,range:5.5}),
  porch:Object.freeze({color:0xffcc80,brightness:.65,range:4})
});
export const lightTransmission=closed=>closed?1-CURTAIN_OPACITY:1-GLASS_OPACITY;
export function localPoint(b,x,z){return {x:b.origin.x+b.right.x*x+b.front.x*z,z:b.origin.z+b.right.z*x+b.front.z*z};}
export function roomAt(b,x,z){
  return b.lighting?.rooms.find(r=>x>=r.minX-1e-6&&x<=r.maxX+1e-6&&z>=r.minZ-1e-6&&z<=r.maxZ+1e-6);
}
export function compileLighting(b,recipe){
  const unit=b.id+':unit:0',interior=unit+':lights:inside',exterior=unit+':lights:outside';
  const rooms=(b.rooms??[{id:'shop',minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0}]).map(r=>({...r,id:unit+':room:'+r.id,room:r.id}));
  const ceiling=b.kind==='home'?recipe.parts.find(p=>p.kind==='gable').minY:recipe.parts.find(p=>p.id==='roof-slab').minY;
  const fixtures=rooms.flatMap(r=>{
    const count=b.kind==='shop'?2:1;
    return Array.from({length:count},(_,i)=>{
      const x=(r.minX+r.maxX)/2,z=r.minZ+(r.maxZ-r.minZ)*(i+.5)/count;
      return {id:r.id+':ceiling:'+i,circuit:interior,room:r.id,model:'ceiling',local:{x,y:ceiling-.11,z},position:localPoint(b,x,z),direction:{x:0,y:-1,z:0},...LIGHT_MODELS.ceiling};
    });
  });
  const porchX=b.kind==='shop'?recipe.width/2-.30:0,porchY=b.kind==='shop'?2.2:2.63;
  fixtures.push({id:unit+':porch',circuit:exterior,room:null,model:'porch',local:{x:porchX,y:porchY,z:.12},position:localPoint(b,porchX,.12),direction:{x:b.front.x,y:0,z:b.front.z},...LIGHT_MODELS.porch});
  const frontInner=b.kind==='home'?-.22:-.40;
  const switches=[['inside',interior,-1.01],['outside',exterior,1.01]].map(([role,circuit,x])=>({
    id:unit+':switch:'+role,circuit,role,building:b.id,local:{x,y:1.30,z:frontInner-.025},
    position:localPoint(b,x,frontInner-.025),approach:localPoint(b,0,-1.15)
  }));
  const windows=b.windows.map(w=>{
    const dx=w.interaction.x-b.origin.x,dz=w.interaction.z-b.origin.z,x=dx*b.right.x+dz*b.right.z,z=dx*b.front.x+dz*b.front.z;
    const room=rooms.find(r=>x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ);
    return {id:w.id,room:room?.id??rooms[0].id};
  });
  return {unit,rooms,fixtures,switches,windows,circuits:[{id:interior,role:'inside',initial:b.kind==='shop'},{id:exterior,role:'outside',initial:false}]};
}
