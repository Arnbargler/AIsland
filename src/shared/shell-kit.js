// Shared exterior wall strips. Coordinates are measured on the drawing
// from the left rear corner, with the street along the bottom edge.
import {SEAT_HEIGHT} from './furniture.js';
import {FLOOR_THICKNESS} from './surface-relief.js';
import {STOREY_HEIGHT as H} from './storeys.js';
export const WALL_THICKNESS=.16;
const T=WALL_THICKNESS;

// The clear opening is measured between the two finished jambs. Use the
// same hall-facing axis and level for the static frame and the moving leaf.
export function addUnitDoorFrames({units,parts}){
  for(const {id,level,door} of units){
    const {x,z,width,height,jambDepth,normal:[nx,nz]}=door;
    const half=width/2,outer=half+.06;
    function trim(name,a,b,bottom,top){
      const x1=x+nz*a,z1=z-nx*a,x2=x+nz*b-nx*jambDepth,z2=z-nx*b-nz*jambDepth;
      parts.push({id:id+'-entry-'+name,level,kind:'box',material:'house-trim',finishRole:'deck',
        solid:bottom===0,lightingInterior:true,minY:level*H+bottom,maxY:level*H+top,
        minX:Math.min(x1,x2),maxX:Math.max(x1,x2),minZ:Math.min(z1,z2),maxZ:Math.max(z1,z2)});
    }
    trim('left',-outer,-half,0,height);
    trim('right',half,outer,0,height);
    trim('head',-outer,outer,height,height+.12);
  }
}

// Fixed outdoor furniture follows the shell finish and storey cutaway.
// Each chair is open on the approach side, with a solid slatted back.
export function addBalconyChair(box,{id,x},z){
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
export function addRoundBalcony(box,level,{start,width,radius,projection,planters},seating,roof){
  const cx=width-radius,cz=projection-radius;
  const top=roof ? .19 : FLOOR_THICKNESS,bottom=roof ? -.13 : -.18;
  function slab(id,role,y,h){
    box(id,role,start,y,0,cx,h,projection,{roof});
    box(id+'-return',role,cx,y,0,width,h,cz,{roof});
    box(id+'-corner',role,cx,y,cz,width,h,projection,{roof,kind:'arc'});
  }
  slab('balcony','cladding',bottom,top);
  slab('soffit','entry',bottom-.034,bottom);
  if(roof)return;
  // Keep all of the guard components on the balcony's own cutaway layer.
  const rail=radius-.105,points=[[start+.22,cz+rail]];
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
  for(const [i,x] of planters.entries()){
    const z=i ? .74 : .85;
    box('planter-'+i,'entry',x-.31,top,z-.27,x+.31,top+.46,z+.27,{solid:true});
    box('planter-'+i+'-rim','fascia',x-.33,top+.46,z-.29,x+.33,top+.51,z+.29,
      {plant:{kind:'shrub',variant:(level+i)%4,width:.77,height:i ? .96 : .8}});
  }
  for(const seat of seating.seats)addBalconyChair(box,seat,seating.z);
}

export function shellLevel(d,parts,level=0){
  const {width,depth,entry,recess}=d,elevation=level?d.upper:d;
  const prefix=level>1?'floor-'+level+'-':level?'upper-':'',base=level*H;
  const X=x=>x-width/2,Z=z=>z-depth;
  const entryZ=recess?.[2]??depth;
  const jambWidth=.09;
  function opening(x,z,paired=false){
    const door={x:X(x),z:Z(z),jambDepth:T,leaves:paired?2:1,clearWidth:paired?1.42:1.10,clearHeight:2.34};
    const half=door.clearWidth/2+jambWidth;
    return {key:'door',a:x-half,b:x+half,doorway:door};
  }
  const entrance=opening(entry,entryZ,d.paired),door=entrance.doorway;
  const rearEntrance=!level&&d.rearEntry!==undefined?opening(d.rearEntry,0):null;
  const porchLights=d.sconces.map(x=>[X(x),door.z+.131]);
  function part(id,material,x,y,z,u,v,w,props={}){
    parts.push({id:prefix+id,kind:'box',material,minX:X(x),minY:base+y,minZ:Z(z),maxX:X(u),maxY:base+v,maxZ:Z(w),
      solid:false,roof:false,...(level?{level}:{}),...props});
  }
  if(!level)part('floor','shop-floor',0,0,0,width,FLOOR_THICKNESS,depth,{ceilingHeight:H});
  // Keep pane IDs stable when entrances move or an unrelated window changes.
  function strip(id,side,pos,start,end,openings,role='cladding'){
    const axis=side==='front'||side==='back'?'z':'x',inward=side==='front'||side==='right'?-1:1;
    function box(name,material,a,y,b,v,props,outer=0,inner=T){
      const p=pos+inward*outer,q=pos+inward*inner,lo=Math.min(p,q),hi=Math.max(p,q);
      if(axis==='z')part(name,material,a,y,lo,b,v,hi,props);
      else part(name,material,lo,y,a,hi,v,b,props);
    }
    function wall(name,a,y,b,v,props={}){
      box(name,'house-siding',a,y,b,v,{wallSide:side,finishRole:role,solid:true,...props});
    }
    let cursor=start;
    for(const {a,b,doorway,slider,garage,low,high,bars,transom,key} of openings){
      if(a<cursor||b>end)throw Error('Overlapping opening '+key);
      if(a>cursor)wall(id+'-pier-'+key,cursor,0,a,H);
      if(doorway){
        const name=side==='back'?'rear-door':'front-door',h=doorway.clearHeight;
        const trim={finishRole:'door',doorSide:side},jamb={...trim,solid:true};
        // A real aperture. Painted reveals end at the edge of the clear path.
        box(name+'-left','house-trim',a,0,a+jambWidth,h,jamb);
        box(name+'-right','house-trim',b-jambWidth,0,b,h,jamb);
        box(name+'-cap','house-trim',a,h,b,h+.11,trim);
        wall(name+'-header',a,h+.11,b,H,{solid:false});
      }else if(slider){
        const {height:h,jamb:j}=slider,trim={finishRole:'fascia'},post={...trim,solid:true};
        box(key+'-left','house-trim',a,0,a+j,h,post);
        box(key+'-right','house-trim',b-j,0,b,h,post);
        box(key+'-head','house-trim',a,h,b,h+j,trim,-.075);
        box(key+'-track','house-trim',a+j,FLOOR_THICKNESS,b-j,FLOOR_THICKNESS+.012,trim,-.075);
        wall(key+'-header',a,h+j,b,H,{solid:false});
      }else if(garage){
        // The vehicle shutter is a closed solid. Recess the panel, with
        // separate slats and a painted reveal on the street side only.
        const h=2.34;
        box('garage-panel','house-trim',a,0,b,h,{finishRole:'fascia',solid:true},.072);
        wall('garage-header',a,h,b,H,{solid:false});
        for(let i=0;i<7;i++)box('garage-slat-'+i,'house-trim',a+.034,.033+i*.328,b-.034,.345+i*.328,
          {finishRole:'garage'},.028,.074);
        for(const x of [a,b-.033])box(x===a?'garage-left':'garage-right','house-trim',x,0,x+.033,h,{finishRole:'fascia'},0,.072);
      }else{
        const pane=key+'-glass',frame={finishRole:'frame',windowPart:prefix+pane};
        wall(key+'-sill',a,0,b,low,{insideSill:prefix+pane});
        wall(key+'-header',a,high,b,H);
        box(pane,'glass',a,low,b,high,{solid:true},.056,.104);
        // Frame geometry does not introduce extra colliders inside an
        // already-solid pane. It shares the glazing's local transform.
        const trim=(suffix,left,y,right,v,props=frame)=>box(key+'-'+suffix,'house-trim',left,y,right,v,props,0,.125);
        trim('sill-trim',a,low,b,low+.065,{...frame,finishRole:'sill'});
        trim('head',a,high-.065,b,high);
        trim('left',a,low+.065,a+.059,high-.065);
        trim('right',b-.059,low+.065,b,high-.065);
        if(transom)trim('transom',a+.059,high-.52,b-.059,high-.485);
        for(const [i,t] of bars.entries()){
          const x=a+t*(b-a);
          trim('bar-'+i,x-.018,low+.065,x+.018,transom?high-.52:high-.065);
          if(transom)trim('upper-bar-'+i,x-.018,high-.485,x+.018,high-.065);
        }
      }
      cursor=b;
    }
    if(end>cursor)wall(id+'-last-pier',cursor,0,end,H);
  }
  const windows=name=>(elevation[name]??[]).map(([a,b,low=.83,high=2.24,bars=b-a>2?[.5]:[],transom=false],i)=>
    ({a,b,low,high,bars,transom,key:name+'-'+i}));
  return {part,strip,windows,door,entrance,rearEntrance,porchLights};
}
