import {oriented} from './planar.js';
import {windowHash} from './windows.js';

// Plan coordinates in metres from the back left of the yard, looking
// towards the street. Terraces abut the house even on a deeper plot.
// The gaps in the screens and the last 1.4 m along the house stay open.
export const GARDENS={
  courtyard:{
    terrace:['pavers',.45,3.25,2.4],
    screens:[[.12,5.8],[.12,3.45,'side']],
    beds:[[1.32,.36,3.46,.8],[.37,1.45,.8,1.42]],
    troughDepth:5.1,seating:[1.56,1.96,6.1],
    trees:[[3.42,2.12,2.8]]
  },
  lawn:{
    terrace:['pavers',3.6,4.6,2.05],
    troughDepth:4.75,seating:[7.21,1.76,4.7],
    screens:[[.12,5.9],[8.1,13.88],[.12,2.3,'side'],[13.88,2.3,'side']],
    beds:[[.35,.35,4.8,.85],[8.85,.35,4.8,.85]],
    trees:[[1.94,2.17,3.05],[12.06,2.17,3.05]]
  },
  deck:{
    terrace:['deck',1.65,5.1,2.75],
    troughDepth:6.2,seating:[3.66,2.24,5.4],
    screens:[[2.15,10.28],[10.28,4.12,'side']],
    beds:[[3.3,.36,5.45,.82],[9.22,1.36,.82,2.48]],
    trees:[[7.42,2.12,3.25]],
    path:[1.98,.72,4]
  },
  cottage:{
    terrace:['pavers',.36,2.95,2.2],
    troughDepth:6.2,seating:[1.54,1.86,4.9,'chair'],
    screens:[[1.86,7.28],[7.28,3.38,'side']],
    beds:[[2.04,.35,3.54,.82],[6.22,1.34,.81,1.86]],
    trees:[[4.61,2.12,3]],
    path:[.88,.6,4]
  }
};

// Each planting has its own stable seed. Adding a border never reshuffles
// the rest of the garden or consumes any of the simulation's random draws.
function planting(seed,id,kind,diameter){
  const random=key=>windowHash(seed,id+':'+key)/4294967296;
  const [low,high]=kind==='tree'?[3.35,4.7]:kind==='shrub'?[.48,.98]:[.34,.56];
  const width=diameter*(.82+.18*random('spread'));
  return {kind,width,depth:width,height:low+(high-low)*random('height'),
    variant:Math.floor(random('colour')*4),yaw:random('angle')*Math.PI*2};
}

export function compileBackyard(b,recipe,lotDepth,seed){
  const {width,frontSetback,yard:plan}=recipe;
  const depth=Math.min(recipe.depth,lotDepth-frontSetback-recipe.depth);
  const {front,right}=b;
  const center={x:b.origin.x-front.x*(recipe.depth+depth/2),z:b.origin.z-front.z*(recipe.depth+depth/2)};
  const rect=(p,w,d)=>oriented(p,right,front,{minX:-w/2,maxX:w/2,minZ:-d/2,maxZ:d/2});
  const yard={id:b.id+':yard',center,width,depth,bounds:rect(center,width,depth),items:[],solids:[],seats:[]};
  const point=(x,z)=>({x:center.x+right.x*(x-width/2)+front.x*(z-depth/2),
    z:center.z+right.z*(x-width/2)+front.z*(z-depth/2)});
  const pick=(key,choices)=>choices[windowHash(seed,yard.id+':'+key)%choices.length];
  function place(key,x,z,item,solid=0){
    const {width:w,depth:d}=item;
    if(x<w/2||z<d/2||x+w/2>width||z+d/2>depth)throw Error('Outside backyard '+b.id+':'+key);
    const p=point(x,z);
    const id=yard.id+':'+key;
    yard.items.push({id,...p,...item});
    if(solid)yard.solids.push({id,...rect(p,w*solid,d*solid)});
  }
  function border(x,z,w,d){
    const key='bed-'+x+'-'+z;
    place(key,x+w/2,z+d/2,{kind:'mulch',width:w,depth:d,height:.022});
    const across=w>d,length=Math.max(w,d),slots=Math.max(1,Math.round(length/.76)),step=length/slots;
    for(let i=0;i<slots;i++){
      const name=key+'-'+i,id=yard.id+':'+name;
      const kind=windowHash(seed,id)%3?'flowers':'shrub';
      const plant=planting(seed,id,kind,Math.min(w,d,step));
      const shift=(windowHash(seed,id+':shift')/4294967296-.5)*(Math.min(w,d)-plant.width);
      place(name,x+(across?(i+.5)*step:w/2+shift),z+(across?d/2+shift:(i+.5)*step),plant,kind==='shrub' ? .8 : 0);
    }
  }
  // Older saves and hand-authored lots can have only the original 80 cm
  // setback. Leave the narrowest strips clear and avoid squeezing in fences.
  if(depth<4.65){
    if(depth>=2.2)border(.4,.18,width-.8,.6);
    return yard;
  }
  // One style and finish for all runs. An open yard has no fence solids.
  const style=pick('enclosure',[null,'slats','rails','crossbuck']);
  const finish=pick('finish',['cedar','cream','walnut','sage','blue']);
  if(style)for(const [x,end,side] of plan.screens){
    const length=side?Math.min(depth-1.4,end)-.19:end-x;
    place((side??'screen')+'-'+x,side?x:x+length/2,side ? .19+length/2 : .12,
      {kind:'screen',style,finish,width:side ? .14 : length,depth:side?length:.14,height:style==='slats'?1.48:1.1},1);
  }
  const [kind,x,w,d]=plan.terrace;
  place('terrace',x+w/2,depth-d/2-.05,{kind,width:w,depth:d,height:.04});
  // Terrace seats face out over the lawn. As for a sofa, each occupant
  // has an individual clear use point and a corresponding seat target.
  const [sx,inset,minDepth,wideSeat='bench']=plan.seating;
  const seat=pick('seating',[null,'chair',wideSeat]);
  if(seat&&depth>=minDepth){
    const z=depth-inset,bench=seat==='bench';
    place(seat,sx,z,{kind:seat,base:.04,width:bench?1.6:.72,depth:.58,height:.91,
      finish:pick('seat-finish',['cedar','walnut','blue','sage'])},1);
    for(const [side,offset] of bench?[['left',-.46],['right',.46]]:[['seat',0]]){
      yard.seats.push({id:yard.id+':'+seat+':'+side,kind:seat,
        position:point(sx+offset,z-.78),target:point(sx+offset,z)});
    }
  }
  // A low cedar trough beside the terrace. Omit it when a saved lot is
  // too shallow to separate it from the trees and the walkable strip.
  if(depth>=plan.troughDepth-1e-6){
    const left=x+w+.12,z=depth-d+.24;
    place('trough',left+.87,z,{kind:'trough',width:1.74,depth:.60,height:.4},1);
    for(let i=0;i<3;i++){
      const key='trough-'+i;
      place(key,left+.33+i*.54,z,{...planting(seed,yard.id+':'+key,'flowers',.50),base:.37});
    }
  }
  if(plan.path){
    const [px,pz,count]=plan.path,space=(depth-d-pz-.1)/count;
    if(space>=.54)for(let i=0;i<count;i++)place('step-'+i,px,pz+space*(i+.5),
      {kind:'step',width:.72,depth:.42,height:.032});
  }
  for(const [x,z,w,d] of plan.beds)border(x,z,w,Math.min(d,depth-z-1.4));
  for(const [x,z,size] of plan.trees){
    const key='tree-'+x;
    place(key,x,z,planting(seed,yard.id+':'+key,'tree',size),.13);
  }
  return yard;
}
