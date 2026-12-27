// Height above the shared finished ground floor. Both stair flights turn
// on the same rear landing. One rise per tread, one smooth grade for feet.
import {FLOOR_THICKNESS} from './surface-relief.js';
export const STOREY_HEIGHT=2.85;
const LANDING=1.24,HALF=STOREY_HEIGHT/2,STEPS=8;
export function stairHeight(stairs,z,upper){
  const t=Math.min(1,Math.max(0,(stairs.maxZ-z)/(stairs.maxZ-stairs.minZ-LANDING)));
  return (upper?2-t:t)*HALF;
}
export function addStairParts({parts,stairs:s,width,depth,rooms}){
  // A single open room with two navigation levels shares one fixture
  // and finish. Its upper light also illuminates the lower stair walls.
  const lightingRoom='stairs-top';
  rooms.find(r=>r.id==='stairs-base').sharedInterior=lightingRoom;
  // Derive the slab from the same aperture as both flights. On a rear
  // corner stair only two rectangles have area, with no cap over the void.
  function slab(id,minX,minZ,maxX,maxZ){
    if(maxX-minX<1e-6||maxZ-minZ<1e-6)return;
    parts.push({id:'floor-upper-'+id,kind:'box',slab:true,material:'shop-floor',
      minX,minZ,maxX,maxZ,minY:STOREY_HEIGHT,maxY:STOREY_HEIGHT+FLOOR_THICKNESS,
      level:1,solid:false,roof:false});
  }
  slab('front',-width/2,s.maxZ,width/2,0);
  slab('rear',-width/2,-depth,width/2,s.minZ);
  slab('left',-width/2,s.minZ,s.minX,s.maxZ);
  slab('right',s.maxX,s.minZ,width/2,s.maxZ);

  const mid=(s.minX+s.maxX)/2,rear=s.minZ+LANDING,run=(s.maxZ-rear)/STEPS;
  // Flush to the room-side face. Outside walls are 16 cm thick, while
  // a centred partition projects only 6 cm into the stairwell.
  const left=s.minX+(s.minX===-width/2?.16:.06),right=s.maxX-(s.maxX===width/2?.16:.06);
  const box=(id,minX,minZ,maxX,maxZ,minY,maxY,solid=false,level=0)=>
    parts.push({id:'stair-'+id,kind:'box',material:'house-trim',finishRole:'deck',stair:true,lightingRoom,
      minX,minZ,maxX,maxZ,minY,maxY,solid,level});
  // Narrow dark nosings keep adjacent treads distinct even when viewed
  // from the landing or outside the shadow radius. One quad per tread.
  function step(id,x,z,end,front,y,top,direction){
    box(id,x,z,end,front,y,top);
    const edge=direction>0?front-.035:z;
    parts.push({id:'stair-edge-'+id,kind:'top',material:'house-trim',finishRole:'fascia',stair:true,lightingRoom,
      minX:x,minZ:edge,maxX:end,maxZ:edge+.035,minY:top,maxY:top+.002,solid:false});
  }
  const rise=HALF/STEPS;
  box('landing',left,s.minZ+.16,right,rear,.02,HALF+FLOOR_THICKNESS);
  for(let i=0;i<STEPS;i++){
    step('up-'+i,left,s.maxZ-(i+1)*run,mid-.045,s.maxZ-i*run,.02,(i+1)*rise+FLOOR_THICKNESS,1);
    // The last riser meets the solid wall at the foot of this flight.
    // Do not duplicate its front face behind the top step.
    const bottom=i===STEPS-1?STOREY_HEIGHT:.02;
    step('return-'+i,mid+.045,rear+i*run,right,rear+(i+1)*run,bottom,HALF+(i+1)*rise+FLOOR_THICKNESS,-1);
  }
  // A solid divider, closed underside and an upper guard prevent entry
  // into the wrong flight or walking off the edge of the upper slab.
  box('spine',mid-.045,rear,mid+.045,s.maxZ,0,STOREY_HEIGHT,true);
  box('rail',mid-.045,rear,mid+.045,s.maxZ,STOREY_HEIGHT,STOREY_HEIGHT+.93,true,1);
  box('last-riser',mid+.045,s.maxZ-run,right,s.maxZ-.09,.02,STOREY_HEIGHT);
  box('foot',mid+.045,s.maxZ-.09,right,s.maxZ,0,STOREY_HEIGHT,true);
  box('guard',left,s.maxZ-.09,mid-.045,s.maxZ,STOREY_HEIGHT,STOREY_HEIGHT+.93,true,1);
}
// On a straight run the projection is independent of small lateral steps.
export function linkElevation(link,x,z){
  if(!link?.flight)return link?.level?STOREY_HEIGHT:0;
  if(link.flight==='turn')return HALF;
  const s=link.stairs;
  return stairHeight(s,(x-s.origin.x)*s.front.x+(z-s.origin.z)*s.front.z,link.flight==='upper');
}
