// Plan dimensions and glazing use the same back-left datum as the small
// houses. The upper slab follows the stairwell in addStairParts.
import {STOREY_HEIGHT as H} from './storeys.js';
import {shellLevel,WALL_THICKNESS as T} from './shell-kit.js';

const designs={
  juniper:{width:8,depth:8.8,entry:5.93,rearEntry:2.98,sconces:[5.04,6.86],canopy:[4.15,8,.85],
    front:[[.81,3.89,.46,2.38,[.24,.76]]],rear:[[.67,2.18,1.15],[4.15,5.13,1.54]],
    left:[[3.27,4.75],[5.77,6.48]],right:[[.34,1.34,1.82,2.58],[4.44,5.56]],
    upper:{front:[[1.25,3.26,.74,2.29,[.42]],[5.11,7.03,.74,2.29,[.58]]],
      rear:[[.37,1.19],[4.12,4.89,1.54]],left:[[1.12,2.51]],right:[[.34,1.34,.46,1.97]]}},
  canyon:{width:14,depth:10.2,entry:5.91,rearEntry:4.34,sconces:[4.96,6.92],garageX:1.8,canopy:[3.55,7.46,.72],shed:{start:3.6,rise:1.36},
    front:[[8.14,12.83,.52,2.73,[.31,.69],true]],rear:[[.71,2.01],[5.43,6.93],[8.47,9.30,1.54],[12.84,13.64]],
    left:[[1.14,2.79]],right:[[1.17,2.87],[6.02,6.77],[9.13,9.76]]},
  driftwood:{width:10.4,depth:8.8,entry:5.19,rearEntry:6.02,sconces:[4.37,6.10],garageX:8.6,canopy:[0,6.93,.78],
    front:[[.70,3.68,.43,2.36,[.27,.73]]],rear:[[3.20,5.18,1.15],[7.31,8.2,1.54]],
    left:[[1.28,2.44,1.64,2.48],[4.24,5.16]],right:[[3.31,4.64,1.34]],
    upper:{front:[[1.18,3.85,.70,2.23],[6.75,9.28,.70,2.23]],
      rear:[[3.11,4.49],[5.90,7.33],[8.67,9.53,1.54]],left:[[1.28,2.44],[5.43,6.68]],right:[[5.43,6.68]]}},
  tern:{width:7.4,depth:8.8,entry:5.54,rearEntry:2.50,sconces:[6.59],canopy:[4.24,7.4,.84],shed:{start:0,rise:1.76},
    front:[[.65,4.03,.58,2.38,[.23,.75]]],rear:[[1.08,1.73,1.15],[3.43,4.31,1.54]],
    left:[[.55,2.14,1.15],[6.84,7.88]],right:[[.39,1.58,2,2.64],[4.32,5.46]],
    // Leave the two side-wall wardrobes behind solid corner piers.
    upper:{front:[[.76,2.36,.62,2.29,[.26]],[5.04,6.64,.62,2.29,[.26]]],
      rear:[[2.77,4.19]],left:[[1.15,2.38],[6.24,7.21]],right:[[.39,1.58,.46,1.97],[6.24,7.21]]}}
};

export function mediumShell(style){
  const d=designs[style],{width,depth,garageX,canopy}=d,parts=[];
  const ground=shellLevel(d,parts),{door,porchLights,part}=ground;
  const storeys=d.upper?2:1;
  for(let level=0;level<storeys;level++){
    const {strip,windows,entrance}=level?shellLevel(d,parts,level):ground;
    const front=windows('front'),rear=windows('rear'),role=level?'accent':'cladding';
    if(!level){
      front.push(entrance);rear.push(ground.rearEntrance);
      if(garageX!==undefined)front.push({a:garageX-1.38,b:garageX+1.38,key:'garage',garage:true});
    }
    strip('front','front',depth,0,width,front.sort((a,b)=>a.a-b.a),role);
    strip('rear','back',0,0,width,rear.sort((a,b)=>a.a-b.a),role);
    strip('left','left',0,T,depth-T,windows('left'),role);
    strip('right','right',width,T,depth-T,windows('right'),role);
  }
  // Projection depth is resolved by the same appearance pass as exterior
  // sills. Physical bounds stay at the wall line, clear of the entry.
  const [left,right,reach]=canopy;
  const band=(id,a,b,low,high,projection,finishRole)=>part(id,'house-trim',a,low,depth-.025,b,high,depth,
    {finishRole,projection,roof:true});
  band('canopy',left,right,2.57,2.77,reach,'deck');
  band('canopy-edge',left,right,2.77,2.82,reach+.018,'fascia');
  if(style==='driftwood'){
    band('garage-brow',right,width,2.57,2.82,.34,'deck');
    for(let i=0;i<5;i++)band('screen-'+i,6.30+i*.105,6.36+i*.105,.12,2.57,.085,'deck');
  }
  let height;
  const base=storeys*H,roof={roof:true,finishRole:'cover',thickness:.14,...(d.upper?{level:1}:{})};
  if(style==='driftwood'){
    height=base+1.33+roof.thickness;
    part('roof-main','roof',0,base,0,width,base+1.33,depth,{...roof,kind:'hip'});
  }else{
    // The shed roof can span the whole house or start at the garage wall.
    const mono=!!d.shed,a=d.shed?.start??0,top=base+(d.shed?.rise??2.18);
    const pitch={axis:'z',mono,riseRight:mono,apex:mono?width/2:1.5};
    height=top+roof.thickness+(mono?.20*(top-base)/(width-a):0);
    if(a>0)part('garage-cap','roof',0,base,0,a,base+.22,depth,{roof:true,finishRole:'cover',projection:.3});
    part('roof-main','roof',a,base,0,width,top,depth,{...roof,...pitch,kind:'gable'});
    for(const end of [-1,1])part('gable-'+end,'house-siding',a,base,0,width,top,depth,
      {...pitch,kind:'gable-end',end,roof:true,finishRole:'accent',...(d.upper?{level:1}:{})});
  }
  return {style,parts,width,depth,height,storeys,ceilingHeight:H,door,rearDoor:ground.rearEntrance.doorway,porchLights};
}
