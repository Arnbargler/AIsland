import {span} from './planar.js';

// Hinges sit at the jambs of the clear opening. Looking in from the
// street, a single leaf hangs on the left. Pairs meet in the centre.
// The front face sits just beyond the jamb. All dimensions are metres.
export const DOOR_SWING_SECONDS=.36;
export const DOOR_PIVOT_Z=.01;
export const DOOR_THICKNESS=.05;
export const DOOR_HALF_DEPTH=DOOR_THICKNESS/2+.015; // includes pull hardware

const SINGLE=Object.freeze([-1]),PAIR=Object.freeze([-1,1]);
export const doorHinges=door=>door.leaves===2?PAIR:SINGLE;
export const doorLeafWidth=door=>door.width/door.leaves;

export function doorLeafPose(b,side,open){
  const {center,width}=b.door,offset=side*width/2;
  return {
    x:center.x+offset*b.right.x+DOOR_PIVOT_Z*b.front.x,
    z:center.z+offset*b.right.z+DOOR_PIVOT_Z*b.front.z,
    yaw:Math.atan2(b.front.x,b.front.z)+side*open*Math.PI/2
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
