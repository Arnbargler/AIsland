import {STOREY_HEIGHT as H} from './storeys.js';
import {COVE,COVE_BALCONY} from './cove.js';
import {shellLevel,addRoundBalcony,WALL_THICKNESS as T} from './shell-kit.js';

const width=11,depth=10;
const balcony={start:2.82,width,radius:1.18,projection:1.55,planters:[3.71,9.88]};

// The left-hand window stack shares the entrance and stairwell. On each
// floor the remaining windows belong to one independent apartment.
export function coveShell(){
  const parts=[],panes={
    rear:[[.74,2.24,.44,2.49],[3.65,7.14,.74,2.41,[.25,.75]],[8.75,10.25,1.41,2.36]],
    left:[[4.04,5.96,.88,2.5,[.5]]],
    right:[[5.81,9.24,1.18,2.41,[.33,.67]]]};
  // A shared mullion lines up with the boundary between light zones.
  const slider=COVE_BALCONY.opening,half=slider.width/2+slider.jamb;
  const a=slider.center-half,b=slider.center+half;
  const glazing=[[4.35,7.2,.14,2.49],[7.2,10.53,.14,2.49]];
  const shape={width,depth,entry:1.55,sconces:[.67,2.43],...panes,front:glazing,
    upper:{...panes,front:[[.68,2.43,.32,2.54,[.5]],[4.35,a,.14,2.49],[b,10.53,.14,2.49]]}};
  const ground=shellLevel(shape,parts);
  for(let level=0;level<=COVE.storeys;level++){
    const {part,strip,windows,entrance}=level?shellLevel(shape,parts,level):ground;
    const box=(id,finishRole,x,y,z,u,h,v,props)=>part(id,'house-trim',x,y,depth+z,u,h,depth+v,{finishRole,...props});
    if(level)addRoundBalcony(box,level,balcony,COVE_BALCONY,level===COVE.storeys);
    if(level===COVE.storeys){
      part('parapet','house-siding',0,0,0,width,.19,depth,{roof:true,finishRole:'cladding',topFinishRole:'cover'});
      part('crown','house-trim',2.65,.19,depth-.24,3,.32,depth+.13,{roof:true,finishRole:'cladding'});
      break;
    }
    const index=parts.length,front=windows('front');
    if(level)front.splice(2,0,{key:'slider',a,b,slider});
    else front.unshift(entrance);
    strip('front','front',depth,0,width,front);
    strip('rear','back',0,0,width,windows('rear'));
    strip('left','left',0,T,depth-T,windows('left'));
    strip('right','right',width,T,depth-T,windows('right'));
    for(const p of parts.slice(index)){
      if(p.material==='glass')p.unit=p.maxX<=2.85-width/2?'common':String((level+1)*100+1);
      if(p.finishRole==='door')p.finishRole='fascia';
    }
    // The recessed end of each balcony picks up the stairwell accent.
    box('return-panel','accent',2.97,0,-.015,4.35,H,.055);
    if(level){
      box('divider','cladding',2.67,0,-.02,3.02,H,1.51,{solid:true});
      box('stair-sill','accent',.68,0,-.01,2.43,.32,.04);
      box('stair-head','accent',.68,2.54,-.01,2.43,H,.04);
    }else{
      box('divider','cladding',2.67,0,-.02,3.02,H,.12);
      box('entry-canopy','accent',.46,2.53,-.025,2.64,2.65,.85,{roof:true});
      box('entry-soffit','entry',.48,2.5,-.025,2.62,2.53,.83,{roof:true});
    }
  }
  return {width,depth,parts,height:COVE.storeys*H+.32,ceilingHeight:H,exterior:'coastal-stucco',
    door:ground.door,porchLights:ground.porchLights};
}
