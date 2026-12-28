import {span} from './planar.js';

// Hinges sit at the jambs of the clear opening. Looking in from
// outside, a single leaf hangs on the left. Pairs meet in the centre.
// Offsets are measured along the outward normal of each door in metres.
export const DOOR_REACH=1.5;
export const DOOR_SWING_SECONDS=.36;
export const DOOR_PIVOT_Z=.01;
export const DOOR_THICKNESS=.05;
export const DOOR_HALF_DEPTH=DOOR_THICKNESS/2+.015; // includes pull hardware

const LEFT=Object.freeze([-1]),RIGHT=Object.freeze([1]),PAIR=Object.freeze([-1,1]);
export const doorHinges=door=>door.leaves===2?PAIR:door.hinge===1?RIGHT:LEFT;
export const doorLeafWidth=door=>door.width/door.leaves;

// The front entrance already faces outwards. Reverse both axes at the
// rear so opening, picking, collision and hinge placement use the same
// local coordinates. Private apartment doors use the hall as their outside.
// Keep the original building for its finishes and rooms.
export function exteriorDoorFrames(b){
  if(!b.door)return [];
  const {id,kind,front,right}=b,frames=[b];
  if(b.rearDoor)frames.push({id,kind,building:b,door:b.rearDoor,
    front:{x:-front.x,z:-front.z},right:{x:-right.x,z:-right.z}});
  for(const door of b.unitDoors??[])frames.push({id,kind,building:b,door,front:door.front,right:door.right});
  for(const door of b.balconyDoors??[])frames.push({id,kind,building:b,door,front,right});
  return frames;
}

// Mount a residential leaf at the indoor edge of the jamb so it clears
// the wall as it swings in. Shop leaves still open onto the pavement.
// A sliding panel's centre is already on its track, with no hinge offset.
export const doorSwingSign=b=>b.door.sliding?0:b.kind==='home'?-1:1;
export const doorPivotZ=b=>b.door.sliding?0:b.kind==='home'?-b.door.jambDepth-DOOR_PIVOT_Z:DOOR_PIVOT_Z;

// Bounding radius of the full motion around the opening centre, before
// adding panel thickness or body clearance.
export const doorExtent=b=>Math.hypot(b.door.width/2+Math.abs(b.door.slide??0),
  Math.abs(doorPivotZ(b))+Math.abs(doorSwingSign(b))*doorLeafWidth(b.door));

export function doorLeafPose(b,side,open){
  const {center,width,slide=0}=b.door,offset=side*width/2+slide*open,pivot=doorPivotZ(b);
  return {
    x:center.x+offset*b.right.x+pivot*b.front.x,
    z:center.z+offset*b.right.z+pivot*b.front.z,
    yaw:Math.atan2(b.front.x,b.front.z)+side*doorSwingSign(b)*open*Math.PI/2
  };
}

// Sweep a segment in each leaf's local frame. Includes the shallow pulls.
// Movement cannot skip the slab even on the longest first-person sprint step.
export function crossesDoor(b,open,x,z,nx,nz,radius){
  const reach=doorLeafWidth(b.door),depth=DOOR_HALF_DEPTH+radius;
  for(const side of doorHinges(b.door)){
    const p=doorLeafPose(b,side,open);
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const u=-side*((x-p.x)*c-(z-p.z)*s),v=(x-p.x)*s+(z-p.z)*c;
    const du=-side*((nx-x)*c-(nz-z)*s),dv=(nx-x)*s+(nz-z)*c;
    if(span({minX:-radius,maxX:reach+radius,minZ:-depth,maxZ:depth},u,v,u+du,v+dv))return true;
  }
  return false;
}
