// Height above the shared finished ground floor. Both stair flights turn
// on the same rear landing. One rise per tread, one smooth grade for feet.
import {FLOOR_THICKNESS} from './surface-relief.js';
export const STOREY_HEIGHT=2.85;
const LANDING=1.24,HALF=STOREY_HEIGHT/2,STEPS=8;
export function stairHeight(stairs,z,upper){
  const t=Math.min(1,Math.max(0,(stairs.maxZ-z)/(stairs.maxZ-stairs.minZ-LANDING)));
  return (upper?2-t:t)*HALF;
}
// The slab and the collision grade share an aperture on every storey.
function floorSlabs(parts,width,depth,s,level){
  const h=level*STOREY_HEIGHT;
  function slab(id,minX,minZ,maxX,maxZ){
    if(maxX-minX<1e-6||maxZ-minZ<1e-6)return;
    parts.push({id:'floor-upper-'+(level===1?'':level+'-')+id,kind:'box',slab:true,material:'shop-floor',
      minX,minZ,maxX,maxZ,minY:h,maxY:h+FLOOR_THICKNESS,
      level,solid:false,roof:false});
  }
  slab('front',-width/2,s.maxZ,width/2,0);
  slab('rear',-width/2,-depth,width/2,s.minZ);
  slab('left',-width/2,s.minZ,s.minX,s.maxZ);
  slab('right',s.maxX,s.minZ,width/2,s.maxZ);
}
export function addStairParts({parts,stairs:s,width,depth,rooms}){
  // A single open room with two navigation levels shares one fixture
  // and finish. Its upper light also illuminates the lower stair walls.
  const lightingRoom='stairs-top';
  rooms.find(r=>r.id==='stairs-base').sharedInterior=lightingRoom;
  floorSlabs(parts,width,depth,s,1);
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
// A stack of straight flights, ascending away from the street. The centre
// corridor runs beside the stairs and links the two landings on each floor.
// Open risers below the second flight leave headroom all the way up the first.
export function addStraightStairParts(recipe,aperture){
  const {parts,width,depth,rooms,storeys}=recipe;
  const s=recipe.stairs={...aperture,straight:true,flights:storeys-1};
  const left=s.minX+.045,right=s.maxX-.16;
  const steps=STEPS*2,run=(s.maxZ-s.minZ)/steps,rise=STOREY_HEIGHT/steps;
  for(let level=0;level<storeys;level++){
    const lightingRoom=rooms.find(r=>(r.level??0)===level&&r.use==='hall')?.id;
    const base=level*STOREY_HEIGHT+FLOOR_THICKNESS;
    function box(id,minX,minZ,maxX,maxZ,bottom,top,solid=false,edge=false){
      parts.push({id:'stair-'+level+'-'+id,kind:edge?'top':'box',material:'house-trim',
        finishRole:edge?'fascia':'deck',stair:true,lightingRoom,minX,minZ,maxX,maxZ,
        minY:base+bottom,maxY:base+top,solid,level});
    }
    if(level)floorSlabs(parts,width,depth,s,level);
    // Only the very first and last landings have a closed end. In between,
    // one flight arrives at the rear while the next starts at the front.
    const railHeight=level===s.flights?.98:STOREY_HEIGHT;
    box('side',s.minX-.045,s.minZ,left,s.maxZ,0,railHeight,true);
    if(!level)box('foot',left,s.minZ,right,s.minZ+.09,0,STOREY_HEIGHT-.15,true);
    if(level===s.flights){
      box('guard',left,s.maxZ-.09,right,s.maxZ,0,.98,true);
      break;
    }
    for(let i=0;i<steps;i++){
      const front=s.maxZ-i*run,z=s.maxZ-(i+1)*run,top=rise*(i+1);
      box('step-'+i,left,z,right,front,level?top-rise-.06:0,top);
      box('edge-'+i,left,front-.035,right,front,top,top+.002,false,true);
    }
  }
}

export function straightRise(s,z){
  return STOREY_HEIGHT*Math.min(1,Math.max(0,(s.maxZ-z)/(s.maxZ-s.minZ)));
}
// On a straight run the projection is independent of small lateral steps.
export function linkElevation(link,x,z){
  if(!link?.flight)return (link?.level??0)*STOREY_HEIGHT;
  if(link.flight==='turn')return HALF;
  const s=link.stairs;
  const localZ=(x-s.origin.x)*s.front.x+(z-s.origin.z)*s.front.z;
  if(s.straight)return ((link.level??0)-(link.flight==='upper'?1:0))*STOREY_HEIGHT+straightRise(s,localZ);
  return stairHeight(s,localZ,link.flight==='upper');
}
