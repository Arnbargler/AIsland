// Full self-contained little-endian snapshots; no delta baseline to corrupt.
export const MAGIC=0x4149534c, VERSION=1, HEADER=40, STRIDE=16;
export function encodeSnapshot(k,sequence,now=Date.now()){
  const b=new ArrayBuffer(HEADER+k.count*STRIDE),v=new DataView(b);
  v.setUint32(0,MAGIC,true);v.setUint16(4,VERSION,true);v.setUint16(6,HEADER,true);
  v.setUint32(8,k.world.definition.revision,true);v.setUint32(12,sequence,true);
  v.setUint32(16,k.tick,true);v.setUint32(20,k.count,true);v.setFloat64(24,now,true);
  v.setUint16(32,k.config.hz,true);v.setUint16(34,k.config.publishHz,true);
  for(let i=0,o=HEADER;i<k.count;i++,o+=STRIDE){
    v.setUint32(o,k.id[i],true);v.setFloat32(o+4,k.x[i],true);v.setFloat32(o+8,k.z[i],true);v.setFloat32(o+12,k.heading[i],true);
  }
  return b;
}
export function decodeSnapshot(b){
  if(!(b instanceof ArrayBuffer)||b.byteLength<HEADER)throw new Error('Short snapshot');
  const v=new DataView(b),count=v.getUint32(20,true);
  if(v.getUint32(0,true)!==MAGIC||v.getUint16(4,true)!==VERSION||v.getUint16(6,true)!==HEADER||
     count>10000||b.byteLength!==HEADER+count*STRIDE)throw new Error('Invalid snapshot');
  const revision=v.getUint32(8,true),sequence=v.getUint32(12,true),tick=v.getUint32(16,true),
    captured=v.getFloat64(24,true),hz=v.getUint16(32,true),publishHz=v.getUint16(34,true);
  if(!revision||!sequence||!Number.isFinite(captured)||![30,60,120].includes(hz)||![15,30,60].includes(publishHz)||publishHz>hz)throw new Error('Invalid snapshot header');
  return {revision,sequence,tick,count,captured,hz,publishHz,view:v,bytes:b.byteLength};
}
export function readPose(frame,i){
  const v=frame.view,o=HEADER+i*STRIDE;
  return {id:v.getUint32(o,true),x:v.getFloat32(o+4,true),z:v.getFloat32(o+8,true),heading:v.getFloat32(o+12,true)};
}
