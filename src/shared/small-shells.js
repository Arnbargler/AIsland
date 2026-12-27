// Wall strips are measured from the back-left corner of each drawing.
// A front recess changes the real footprint, including both return walls,
// door, paving and ceiling. All parts use the same metres as the furniture.
import {FLOOR_THICKNESS} from './surface-relief.js';

import {STOREY_HEIGHT as H} from './storeys.js';
import {shellLevel,WALL_THICKNESS as T} from './shell-kit.js';
// A window is [from, to, sill, head, mullion fractions, transom].
// Sides and rear use a regular module with a high bathroom sill.
const designs={
  cedar:{width:9.4,depth:10,entry:5.29,sconces:[4.32,6.23],
    front:[[.87,4.01,.39,2.41,[.28]],[6.92,8.87,1.17,2.31,[]]],
    left:[[1.21,2.75],[4.94,5.78,1.6,2.28]],right:[[1.45,2.93],[4.92,6.54]]},
  sage:{width:7.6,depth:12.2,entry:1.7,sconces:[.68,2.73],
    front:[[3.85,6.98,.46,2.36,[.25,.75]]],rear:[[1.18,2.83,1.03],[3.68,7.06,.36,2.4]],
    left:[[5.43,6.64,1.58,2.3],[8.82,10.74]],right:[[1.06,2.93],[5.83,7.15]]},
  clay:{width:10.4,depth:10.4,entry:4.44,paired:true,sconces:[5.47],recess:[3.44,6.52,8.50],
    front:[[1.09,3.22,.15,2.54,[.72]],[7.59,9.86,.73,2.16,[.3,.7]]],rear:[[5.44,6.46,1.57,2.31],[7.7,9.44,1.14]],
    left:[[1.18,3.09],[6.24,9,.32,2.4]],right:[[3.37,5.45],[7.03,8.29]]},
  twin:{width:11.2,depth:8.6,entry:4.70,sconces:[3.90,5.50],recess:[3.80,5.60,7.68],
    front:[[.99,2.63,.72,2.35,[.5]],[6.37,10.39,.15,2.5,[.25,.5,.75],true]],rear:[[5.49,6.58,1.6,2.30],[8.45,10.29,1.14]],
    left:[[1.21,2.78],[4.71,6.35]],right:[[1.26,2.61,1.15],[3.61,4.90]]}
};
export function smallShell(style){
  const d=designs[style],{width,depth,entry,recess}=d,parts=[];
  const {part,strip,windows,entrance,door,porchLights}=shellLevel(d,parts);
  const front=windows('front');
  if(recess){
    const [a,b,z]=recess;
    strip('west-front','front',depth,0,a,[front[0]]);
    strip('east-front','front',depth,b,width,[front[1]],'accent');
    strip('entry','front',z,a,b,[entrance],'entry');
    strip('west-return','right',a,z-T,depth-T,[],'entry');
    strip('east-return','left',b,z-T,depth-T,[],'accent');
    part('terrace','house-trim',a,0,z,b,FLOOR_THICKNESS,depth,{kind:'top',finishRole:'deck'});
  }else strip('front','front',depth,0,width,[...front,entrance].sort((a,b)=>a.a-b.a));
  strip('left','left',0,T,depth-T,windows('left'));
  strip('right','right',width,T,depth-T,windows('right'),recess?'accent':'cladding');
  const rear=windows('rear');
  if(recess){
    // Carry each wing's colour around the rear elevation. The bathroom
    // pane on Twin straddles the line of the recessed door's right wall.
    const split=style==='twin'?recess[0]:recess[1];
    strip('west-rear','back',0,0,split,rear.filter(w=>w.a<split));
    strip('east-rear','back',0,split,width,rear.filter(w=>w.a>=split),'accent');
  }else strip('rear','back',0,0,width,rear);
  // Each pitch consists of one or two faces and two closed attic ends.
  // A vertical edge closes the high side of the single-pitch design.
  let height=H;
  function pitch(key,a,b,rise,role,mono=false){
    const top=H+rise;
    part('roof-'+key,'roof',a,H,0,b,top,depth,{kind:'gable',axis:'z',mono,thickness:.14,finishRole:'cover',roof:true});
    for(const end of [-1,1])part('gable-'+key+'-'+end,'house-siding',a,H,0,b,top,depth,
      {kind:'gable-end',axis:'z',end,mono,finishRole:role,roof:true});
    height=Math.max(height,top+.14+(mono?.20*rise/(b-a):0));
  }
  if(style==='cedar'||style==='sage'){
    pitch('main',0,width,style==='sage'?1.62:1.65,'accent',style==='sage');
  }else{
    const [a,b,z]=recess;
    const cap=(id,x,y,u,v,h,role)=>part(id,'house-trim',x,H,y,u,h,v,{finishRole:role,roof:true,topFinishRole:role==='fascia'?undefined:'cover'});
    if(style==='twin'){
      pitch('west',0,a,1.32,'cladding');pitch('east',b,width,1.64,'accent');
      cap('entry-cap',a,0,b,depth,H+.19,'fascia');
    }else{
      cap('west-cap',0,0,a,depth,3.01,'cladding');
      cap('entry-cap',a,0,b,z,3.01,'entry');
      cap('east-cap',b,0,width,depth,3.31,'accent');
      height=3.31;
      // Pergola over the sheltered patio and cedar blades over the bedroom.
      for(let i=0;i<9;i++){
        const x=a+.12+i*(b-a-.34)/8;
        part('trellis-'+i,'house-trim',x,2.70,z,x+.10,2.83,depth-.34,{finishRole:'deck',roof:true});
      }
      part('lintel','house-trim',a,2.58,depth-.60,b,2.70,depth-.48,{finishRole:'deck',roof:true});
      for(let i=0;i<5;i++)part('shade-'+i,'house-trim',7.54,2+i*.105,depth-.035,9.91,2.045+i*.105,depth,{finishRole:'deck',projection:.17});
    }
  }
  return {style,parts,width,depth,height,ceilingHeight:H,door,porchLights};
}
