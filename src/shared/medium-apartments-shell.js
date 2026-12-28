import {STOREY_HEIGHT as H} from './storeys.js';
import {shellLevel,addBalconyChair,addRoundBalcony,WALL_THICKNESS as T} from './shell-kit.js';
import {FLOOR_THICKNESS as F} from './surface-relief.js';

function balcony(centre,left,right){
  return {door:{center:centre,z:.04,jamb:.04,height:2.47,width:1.32,slide:-1.38},z:.85,
    seats:[{x:left,id:'left'},{x:right,id:'right'}]};
}

// Deep loggias with a sheltered, timber-lined soffit. Both the rail and
// planters are solid on the same floor as the seats and the sliding door.
function loggia(box,level,west,panel,last){
  const a=west?0:level?9.56:10.55,b=a+(level?6.44:5.45);
  const left=a+.37,right=b-.37,front=level?1.61:.55;
  box('arch','cladding',left,1.56,front-.21,right,H-.20,front,{kind:'arch',radius:1.41,rise:.96});
  box('left','cladding',a,0,0,left,H-.18,front,{solid:true});
  box('right','cladding',right,0,0,b,H-.18,front,{solid:true});
  if(!level){
    // Two planted ground-floor window boxes inside the parking setback.
    box('bed','cladding',left,.01,.27,right,.28,.96,{solid:true});
    for(let i=0;i<6;i++){
      const x=left+(right-left)*(i+.5)/6;
      box('pot-'+i,'deck',x-.35,.28,.3,x+.35,.31,.93,
        {plant:{kind:i%3===0?'flowers':'shrub',variant:i%4,width:.85,height:.52}});
    }
    return;
  }
  box('slab','cladding',a,-.18,0,b,F,front);
  box('soffit','entry',left,-.20,0,right,-.18,front-.21);
  box('lip','cladding',left,-.20,front-.21,right,-.18,front);
  if(last){
    box('cap','cladding',a,H-.18,0,b,H+.3,front,{roof:true});
    box('ceiling','entry',a,H-.20,0,b,H-.18,front,{roof:true});
  }
  for(const seat of panel.seats)addBalconyChair(box,seat,panel.z);
  for(const [i,x] of [left+.44,right-.44].entries()){
    box('planter-'+i,'canopy',x-.24,F,.55,x+.24,F+.46,1.06,{solid:true});
    box('rim-'+i,'accent',x-.26,F+.46,.53,x+.26,F+.52,1.09,
      {plant:{kind:'shrub',variant:(level+i)%4,width:.74,height:i ? .91 : .76}});
  }
  for(let n=1;n<35;n++){
    const x=left+(right-left)*n/35;
    box('picket-'+n,'fascia',x-.014,F,1.49,x+.014,F+1,1.518);
  }
  for(const y of [.1,1])box('rail-'+y,'fascia',left,y,1.47,right,y+.045,1.536,{solid:y===1});
}

function arcade(box,level,panels,last){
  for(const [i,p] of panels.entries())loggia((name,...args)=>box('loggia-'+i+'-'+name,...args),level,i===0,p,last);
  if(level){
    box('screen','accent',6.69,.07,1.25,9.31,H-.28,1.37,{kind:'screen',columns:5,rows:5});
    box('screen-left','accent',6.44,-.2,0,6.69,H-.2,1.42);
    box('screen-right','accent',9.31,-.2,0,9.56,H-.2,1.42);
    box('screen-base','canopy',6.69,-.2,0,9.31,.07,1.42);
    box('screen-cap','accent',6.69,H-.28,0,9.31,H-.2,1.42);
  }
  if(last){
    box('screen-crown','accent',6.44,H-.20,0,9.56,H+.3,1.42,{roof:true});
    box('coping','canopy',0,H+.30,-.11,16,H+.40,1.64,{roof:true});
  }
}

// Tiled lift tower. The grout is drawn as thin strips on the surface,
// avoiding six faces and four new corners per tile.
const beaconBalcony={start:3.35,width:12,radius:1.24,projection:1.61,planters:[4.52,11.03]};
function beacon(box,level,last,panel){
  if(level){
    addRoundBalcony(box,level,beaconBalcony,panel,false);
    box('divider','accent',3.34,-.18,0,3.61,H-.18,1.53,{solid:true});
    box('right-sleeve','inset',11.58,0,0,12,H-.22,.06);
  }
  box('panel','inset',level?3.61:4.08,0,0,5.81,H-.22,.06);
  function tile(id,a,y,b,h){
    const z=level ? .38 : .22;
    box(id,'accent',a,y,0,b,h,z);
    const grid=(name,x,y,u,v)=>box(id+'-'+name,'grout',x,y,z,u,v,z+.004,{kind:'sign'});
    const n=Math.round((b-a)/.31),m=Math.round((h-y)/.36);
    for(let i=1;i<n;i++){
      const x=a+(b-a)*i/n;
      grid('v'+i,x-.006,y,x+.006,h);
    }
    for(let i=1;i<=m;i++){
      const t=y+(h-y)*i/m;
      grid('h'+i,a,t-.012,b,t);
    }
  }
  if(level){
    tile('stair-left',0,0,1.37,H);
    tile('stair-right',2.60,0,3.34,H);
    tile('stair-base',1.37,0,2.6,.29);
    tile('stair-head',1.37,2.60,2.6,H);
  }else tile('entry-tile',0,0,1.32,H);
  if(last){
    box('crown','accent',0,H,0,3.34,H+.30,.38,{roof:true});
    box('crown-return','accent',3.34,H-.18,0,3.61,H+.3,.38,{roof:true});
    box('coping','fascia',0,H+.30,-.12,3.65,H+.4,.48,{roof:true});
  }
}

function entryFrame(box,entry,solana){
  const a=solana?5.45:1.32,b=solana?10.55:4.08;
  box('entry-left','entry',a,.01,0,entry-.64,2.47,.049);
  box('entry-right','entry',entry+.64,.01,0,b,2.47,.049);
  box('entry-head','entry',entry-.64,2.45,0,entry+.64,2.47,.049);
  box('canopy','canopy',a-.13,2.5,0,b+.13,H-.20,1.53,{roof:true});
  box('canopy-lining','entry',a-.11,2.47,0,b+.11,2.5,1.51,{roof:true});
  if(!solana){
    for(const [i,x] of [1.52,3.88].entries()){
      box('tub-'+i,'cladding',x-.24,0,.27,x+.24,.42,.75,{solid:true});
      box('soil-'+i,'deck',x-.23,.42,.28,x+.23,.45,.74,
        {plant:{kind:'shrub',variant:i+1,width:.72,height:.81}});
    }
  }else{
    box('urn','canopy',8.86,0,.38,9.54,.60,1.06,{solid:true});
    box('urn-rim','accent',8.825,.60,.35,9.575,.66,1.09,
      {plant:{kind:'shrub',variant:1,width:1.08,height:1.09}});
  }
}

export function towerShell(plan,entry){
  const {width,depth,storeys,core}=plan,solana=plan.style==='solana',parts=[],wings=[];
  const glass=(x,u)=>[x,u,.19,2.49],rear=solana?
    [[.46,2.32,.86,2.44],[6.1,9.96,.84,2.46],[13.68,15.54,.86,2.44]]:
    [[.62,4.78,.78,2.42],[6.34,8.94,.77,2.38],[10.07,11.51,1.35,2.41]];
  const side=solana?[[6.24,7.35,1.11,2.34]]:[[8.15,9.85,.83,2.34]];
  const panels=solana?[balcony(2.68,1.56,4.08),balcony(13.32,11.92,14.44)]:[balcony(8.45,6.76,10.28)];
  const panes={rear,left:solana?side:[],right:side};
  const front=solana?[glass(.52,4.78),glass(11.22,15.48)]:[glass(5.81,11.58)];
  const upper=panels.flatMap(({door:{center:c}},i)=>[glass(front[i][0],c-.70),glass(c+.70,front[i][1])]);
  upper.push(solana?[6.86,9.14,.20,2.49,[]]:[1.37,2.6,.29,2.60,[]]);upper.sort((a,b)=>a[0]-b[0]);
  const shape={width,depth,entry,sconces:[entry-1.07,entry+1.07],...panes,front,upper:{...panes,front:upper}};
  for(let level=0;level<storeys;level++){
    const {part,strip,windows,entrance,door,porchLights}=shellLevel(shape,parts,level);
    if(!level)Object.assign(plan,{parts,door,porchLights,height:H*storeys+.4,ceilingHeight:H});
    const start=parts.length,openings=windows('front');
    if(level){
      for(const [i,p] of panels.entries()){
        const {center:c}=p.door;
        openings.push({a:c-.70,b:c+.70,key:'slider-'+i,slider:p.door});
      }
    }else openings.push(entrance);
    strip('front','front',depth,0,width,openings.sort((a,b)=>a.a-b.a));
    strip('rear','back',0,0,width,windows('rear'));
    strip('left','left',0,T,depth-T,windows('left'));
    strip('right','right',width,T,depth-T,windows('right'));
    const units=panels.map((panel,i)=>({id:String((level+1)*100+1+i),west:solana&&i===0,
      width:solana?5.30:6.60,beds:solana?1:2,balcony:level?panel:null}));
    wings.push(units);
    for(const p of parts.slice(start)){
      if(p.material==='glass'){
        const x=(p.minX+p.maxX+width)/2;
        p.unit=x<core?units[0].id:x>core+5.40?units.at(-1).id:'common';
      }
      if(p.finishRole==='door')p.finishRole='fascia';
      if(p.wallSide){
        if(level&&p.minY===level*H)p.joinBelow=true;
        if(level<storeys-1&&p.maxY===level*H+H)p.joinAbove=true;
      }
    }
    const box=(id,role,x,y,z,u,h,v,props)=>part(id,'house-trim',x,y,depth+z,u,h,depth+v,{finishRole:role,...props});
    const last=level===storeys-1;
    if(solana)arcade(box,level,panels,last);
    else beacon(box,level,last,panels[0]);
    if(!level)entryFrame(box,entry,solana);
    if(last){
      part('parapet','house-siding',0,H,0,width,H+.30,depth,{roof:true,finishRole:'cladding',topFinishRole:'cover'});
      if(!solana){
        const {part:cap}=shellLevel(shape,parts,storeys);
        const roof=(id,role,x,y,z,u,h,v,props)=>cap(id,'house-trim',x,y,depth+z,u,h,depth+v,{finishRole:role,...props});
        addRoundBalcony(roof,storeys,beaconBalcony,null,true);
      }
    }
  }
  return wings;
}
