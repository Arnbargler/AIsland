// Full self-contained little-endian snapshots; no delta baseline to corrupt.
export const MAGIC=0x4149534c, VERSION=1, VEHICLE_VERSION=2, ELEVATION_VERSION=3, STACKED_VERSION=4, FOUR_STOREY_VERSION=5, SEATED_VERSION=6, TALL_VERSION=7, HEADER=40, STRIDE=16, VEHICLE_STRIDE=20, MAX_VEHICLES_PER_TYPE=1000, MAX_SNAPSHOT_VEHICLES=2*MAX_VEHICLES_PER_TYPE;
// Common encode/decode table. V5 uses 85 increments per 2.85 m rise.
// All four landings fit exactly (0, 85, 170, 255) and the worst rounding
// error on a stair is under 1.7 cm, with no increase in packet length.
// V7 stores unsigned centimetres up to 655.35 m. Pose and vehicle offsets
// are unchanged. V7 uses the v6 seat count, including zero.
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;
const heightUnits={[ELEVATION_VERSION]:50,[STACKED_VERSION]:40,[FOUR_STOREY_VERSION]:85/2.85,[SEATED_VERSION]:85/2.85,[TALL_VERSION]:100};
export function encodeSnapshot(k,sequence,now=Date.now()){
  const cars=k.traffic?.vehicles||[],vehicleCount=cars.length;
  // Keep the v1/v2 pose and vehicle layouts. V3–V6 append one byte
  // per walker, v7 appends two. V3 uses 2 cm increments.
  // V4 uses 2.5 cm increments so 0, 2.85 and 5.70 m are all exact.
  // Only a snapshot with occupied chairs needs the v6 extension. Two
  // bytes per seated walker, no per-walker scan and no change to poses.
  const seated=k.activities?.seated,seats=seated?.size??0;
  const tall=k.maxStoreys>4;
  const version=tall?TALL_VERSION:seats?SEATED_VERSION:k.maxStoreys>3?FOUR_STOREY_VERSION:k.maxStoreys>2?STACKED_VERSION:ELEVATION_VERSION;
  const units=heightUnits[version];
  const heights=k.grid?.elevation,offset=HEADER+k.count*STRIDE+vehicleCount*VEHICLE_STRIDE;
  const tail=offset+(heights?k.count*(tall?2:1):0);
  const b=new ArrayBuffer(tail+2*seats),v=new DataView(b);
  if(seats){
    if(!heights||seats>k.count)throw Error('Invalid seated walkers');
    v.setUint16(38,seats,true);
    let o=tail;
    for(const id of seated){
      const slot=k.slots.get(id);
      if(slot===undefined)throw Error('Missing seated walker');
      v.setUint16(o,slot,true);o+=2;
    }
  }
  v.setUint32(0,MAGIC,true);v.setUint16(4,heights?version:vehicleCount?VEHICLE_VERSION:VERSION,true);v.setUint16(6,HEADER,true);
  v.setUint32(8,k.world.definition.revision,true);v.setUint32(12,sequence,true);
  v.setUint32(16,k.tick,true);v.setUint32(20,k.count,true);v.setFloat64(24,now,true);
  v.setUint16(32,k.config.hz,true);v.setUint16(34,k.config.publishHz,true);
  for(let i=0,o=HEADER;i<k.count;i++,o+=STRIDE){
    v.setUint32(o,k.id[i],true);v.setFloat32(o+4,k.x[i],true);v.setFloat32(o+8,k.z[i],true);v.setFloat32(o+12,k.heading[i],true);
    if(heights){
      const rise=Math.round(heights(i)*units);
      if(!(rise>=0&&rise<=(tall?65535:255)))throw Error('Walker elevation outside snapshot range');
      if(tall)v.setUint16(offset+i*2,rise,true);
      else v.setUint8(offset+i,rise);
    }
  }
  if(vehicleCount){
    v.setUint16(36,vehicleCount,true);
    for(let i=0,o=HEADER+k.count*STRIDE;i<vehicleCount;i++,o+=VEHICLE_STRIDE){
      const c=cars[i];v.setUint32(o,c.id,true);v.setFloat32(o+4,c.pose.x,true);v.setFloat32(o+8,c.pose.z,true);
      v.setFloat32(o+12,Math.atan2(c.pose.dz,c.pose.dx),true);v.setUint8(o+16,c.type);v.setUint8(o+17,c.speed<.05?1:0);
    }
  }
  return b;
}
export function decodeSnapshot(b){
  if(!(b instanceof ArrayBuffer)||b.byteLength<HEADER)throw new Error('Short snapshot');
  const v=new DataView(b),count=v.getUint32(20,true),version=v.getUint16(4,true),vehicleCount=version>=VEHICLE_VERSION?v.getUint16(36,true):0;
  const offset=HEADER+count*STRIDE+vehicleCount*VEHICLE_STRIDE,elevated=Object.hasOwn(heightUnits,version);
  const tall=version===TALL_VERSION,tail=offset+(elevated?count*(tall?2:1):0);
  const seats=version===SEATED_VERSION||tall?v.getUint16(38,true):0;
  if(v.getUint32(0,true)!==MAGIC||(!elevated&&version!==VERSION&&version!==VEHICLE_VERSION)||v.getUint16(6,true)!==HEADER||
     count>10000||(version===VEHICLE_VERSION&&vehicleCount===0)||vehicleCount>MAX_SNAPSHOT_VEHICLES||seats>count||b.byteLength!==tail+2*seats)throw new Error('Invalid snapshot');
  const revision=v.getUint32(8,true),sequence=v.getUint32(12,true),tick=v.getUint32(16,true),
    captured=v.getFloat64(24,true),hz=v.getUint16(32,true),publishHz=v.getUint16(34,true);
  if(!revision||!sequence||!Number.isFinite(captured)||![30,60,120].includes(hz)||![15,30,60].includes(publishHz)||publishHz>hz)throw new Error('Invalid snapshot header');
  const seated=seats?new Uint8Array(count):null;
  for(let i=0;i<seats;i++){
    const slot=v.getUint16(tail+i*2,true);
    if(slot>=count||seated[slot])throw Error('Invalid seated walker');
    seated[slot]=1;
  }
  let elevations;
  if(tall){
    // The header and both fixed strides are even, so this view is aligned.
    elevations=littleEndian?new Uint16Array(b,offset,count):new Uint16Array(count);
    if(!littleEndian)for(let i=0;i<count;i++)elevations[i]=v.getUint16(offset+i*2,true);
  }else if(elevated)elevations=new Uint8Array(b,offset,count);
  return {revision,sequence,tick,count,vehicleCount,...(seated?{seated}:{}),...(elevated?{elevations,elevationUnits:heightUnits[version]}:{}),captured,hz,publishHz,view:v,bytes:b.byteLength};
}
export function readPose(frame,i){
  const v=frame.view,o=HEADER+i*STRIDE;
  return {...(frame.seated?.[i]?{seated:true}:{}),...(frame.elevations?{elevation:frame.elevations[i]/frame.elevationUnits}:{}),id:v.getUint32(o,true),x:v.getFloat32(o+4,true),z:v.getFloat32(o+8,true),heading:v.getFloat32(o+12,true)};
}

export function readVehiclePose(frame,i){
  if(!Number.isInteger(i)||i<0||i>=frame.vehicleCount)throw new Error('Vehicle slot outside snapshot');
  const v=frame.view,o=HEADER+frame.count*STRIDE+i*VEHICLE_STRIDE;
  const id=v.getUint32(o,true),x=v.getFloat32(o+4,true),z=v.getFloat32(o+8,true),heading=v.getFloat32(o+12,true),type=v.getUint8(o+16),stopped=v.getUint8(o+17);
  if(!id||![x,z,heading].every(Number.isFinite)||![1,2].includes(type)||stopped>1)throw new Error('Invalid vehicle pose');
  return {id,x,z,heading,type,stopped:!!stopped};
}
