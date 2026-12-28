import {SEAT_HEIGHT} from './furniture.js';
import {FLOOR_THICKNESS} from './surface-relief.js';
import {COVE,COVE_BALCONY} from './cove.js';
import {STOREY_HEIGHT as H} from './storeys.js';
import {shellLevel,WALL_THICKNESS as T} from './shell-kit.js';

const width=11,depth=10,projection=1.55,radius=1.18;
const start=2.82,cx=width-radius,cz=projection-radius;

// Fixed outdoor furniture follows the shell finish and storey cutaway.
// Each chair is open on the approach side, with a solid slatted back.
function chair(box,{id,x},z){
  const part=(name,role,a,y,b,u,h,v,props)=>box('chair-'+id+'-'+name,role,
    x+a,FLOOR_THICKNESS+y,z+b,x+u,FLOOR_THICKNESS+h,z+v,props);
  for(const side of [-1,1]){
    const a=side*.354;
    part('back-'+side,'fascia',a-.022,0,-.445,a+.022,1.02,-.399);
    part('leg-'+side,'fascia',a-.022,0,.214,a+.022,SEAT_HEIGHT-.06,.26);
    part('runner-'+side,'fascia',a-.022,.34,-.40,a+.022,.401,.26);
  }
  part('seat','entry',-.38,SEAT_HEIGHT-.06,-.40,.38,SEAT_HEIGHT,.29,{cameraSolid:true});
  for(let i=0;i<4;i++){
    const y=.49+i*.145;
    part('slat-'+i,'entry',-.38,y,-.49,.38,y+.117,-.445,{solid:i===0});
  }
}

// Each balcony slab is two rectangles and one six-facet quadrant. The
// rails follow that same chord sequence and never span the arc in midair.
function balcony(box,level){
  const roof=level===COVE.storeys,top=roof ? .19 : FLOOR_THICKNESS,bottom=roof ? -.13 : -.18;
  function slab(id,role,y,h){
    box(id,role,start,y,0,cx,h,projection,{roof});
    box(id+'-return',role,cx,y,0,width,h,cz,{roof});
    box(id+'-corner',role,cx,y,cz,width,h,projection,{roof,kind:'arc'});
  }
  slab('balcony','cladding',bottom,top);
  slab('soffit','entry',bottom-.034,bottom);
  if(roof)return;
  // Keep all of the guard components on the balcony's own cutaway layer.
  const rail=radius-.105,points=[[3.04,cz+rail]];
  for(let i=0;i<=6;i++){
    const t=i*Math.PI/12;
    points.push([cx+rail*Math.sin(t),cz+rail*Math.cos(t)]);
  }
  points.push([cx+rail,0]);
  let post=0;
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i],run=Math.hypot(u-x,v-z);
    const n=Math.ceil(run/.165);
    for(let j=0;j<n;j++){
      const a=x+(u-x)*j/n,b=z+(v-z)*j/n,r=j ? .013 : .021;
      box('picket-'+post++,'fascia',a-r,top,b-r,a+r,top+.99,b+r);
    }
    for(const y of [.09,.99]){
      const h=top+y,half=y>.5 ? .029 : .015;
      box('rail-'+i+'-'+y,'fascia',Math.min(x,u)-half,h-half,Math.min(z,v)-half,
        Math.max(x,u)+half,h+half,Math.max(z,v)+half,{kind:'beam',solid:y>.5,width:2*half,depth:2*half,
          from:[x-width/2,level*H+h,z],to:[u-width/2,level*H+h,v]});
    }
  }
  // The slabs are outside the glazing. Small planters use the garden's
  // existing foliage templates and follow their own floor when hidden.
  for(const [i,x] of [3.71,9.88].entries()){
    const z=i ? .74 : .85;
    box('planter-'+i,'entry',x-.31,top,z-.27,x+.31,top+.46,z+.27,{solid:true});
    box('planter-'+i+'-rim','fascia',x-.33,top+.46,z-.29,x+.33,top+.51,z+.29,
      {plant:{kind:'shrub',variant:(level+i)%4,width:.77,height:i ? .96 : .8}});
  }
  for(const seat of COVE_BALCONY.seats)chair(box,seat,COVE_BALCONY.z);
}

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
    if(level)balcony(box,level);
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
