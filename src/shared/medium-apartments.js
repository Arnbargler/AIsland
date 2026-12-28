import {STOREY_HEIGHT as H,addStraightStairParts} from './storeys.js';
import {addUnitDoorFrames} from './shell-kit.js';
import {interiorPaths} from './interior-paths.js';
import {towerShell} from './medium-apartments-shell.js';

// Distances are from the street corner to the rear. In each wing, X is
// measured from the outer wall of the building towards the shared hall.
function drawing(plan,level,left,sign=1,prefix=''){
  const X=x=>left+sign*x-plan.width/2;
  const point=(x,y)=>[X(x),-y];
  const bounds=(x,y,u,v)=>({minX:Math.min(X(x),X(u)),maxX:Math.max(X(x),X(u)),minZ:-v,maxZ:-y});
  function wall(name,x,y,u,v,base=0){
    const dx=x===u ? .06 : 0,dy=y===v ? .06 : 0;
    plan.parts.push({id:prefix+name,level,kind:'box',material:'interior-wall',solid:base===0,
      ...bounds(x-dx,y-dy,u+dx,v+dy),minY:level*H+base,maxY:(level+1)*H});
  }
  function path(name,x,y){plan.spine.push([prefix+name,...point(x,y),level]);}
  return {X,point,bounds,wall,path};
}

// A single stack of cabins alongside the stairs. The landing and each
// cabin have a finished slab. Riders only change floors with doors shut.
function hall(plan,level){
  const {X,point,bounds,wall,path}=drawing(plan,level,plan.core);
  const {depth,storeys,elevator:d}=plan;
  const name='hall-'+(level+1),part=id=>name+'-'+id;
  plan.rooms.push({id:name,use:'hall',level,unit:'common',...bounds(0,0,5.4,depth)});
  plan.lightControls.push({room:name,label:'Hall '+(level+1),level,x:X(plan.core ? .085 : .185),z:-1.26,normal:[1,0],
    approach:point(.76,2.14),ceilings:[point(2.7,1.55),point(1.48,4.22),point(3.25,8.67)],initial:true});
  const centre=d.x-X(0),y=-d.z+d.wall/2,back=y+d.depth+d.wall;
  const left=centre-d.carWidth/2-d.wall/2,right=centre+d.carWidth/2+d.wall/2;
  const a=centre-d.width/2,b=centre+d.width/2;
  wall(part('car-left'),left,y,left,back);
  wall(part('car-right'),right,y,right,back);
  wall(part('car-back'),left-.06,back,right+.06,back);
  wall(part('car-post-left'),left-.06,y,a,y);
  wall(part('car-post-right'),b,y,right+.06,y);
  wall(part('car-lintel'),a,y,b,y,d.height);
  const aisle=3.285;
  if(level){
    path('landing-'+level,4.60,9.02);
    path(part('rear'),aisle,9.02);
    path('aisle-'+level,aisle,4.4);
  }
  path(part('front'),aisle,2.14);
  path(level<storeys-1?'stairs-'+level:part('top'),4.60,2.14);
  path(part('left'),1.25,2.14);
  if(!level){
    path('aisle-'+level,aisle,4.4);
    path(part('rear'),aisle,9.02);
  }
}

function apartment(plan,level,{west,id,beds,width,balcony}){
  const {depth}=plan,sign=west?1:-1;
  const key=name=>id+'-'+name;
  const {X,point,bounds,wall,path:via}=drawing(plan,level,west?0:plan.width,sign,id+'-');
  function room(name,use,limits,light,sw,approach){
    const [x,y,nx,nz]=sw;
    plan.rooms.push({id:key(name),use,level,unit:id,...bounds(...limits)});
    plan.lightControls.push({room:key(name),level,label:'Apartment '+id+' · '+name,
      x:X(x),z:-y,normal:[sign*nx,nz],approach:point(...approach),ceiling:point(...light)});
  }
  function place(name,model,x,y,rotation=0){
    plan.furniture.push({id:key(name),model,x:X(x),z:-y,level,rotation:west?rotation:(4-rotation)%4});
  }
  const unit={id,level,beds,...bounds(0,0,width,depth),
    door:{x:X(width+.06),z:-2.14,normal:[sign,0],width:1.06,height:2.24,jambDepth:.12,hinge:-sign}};
  if(beds===2)unit.waiting={node:key('entrance'),point:point(width-1.88,1.06)};
  plan.units.push(unit);
  wall('hall-front',width,.16,width,1.55);
  wall('hall-back',width,2.73,width,depth-.16);
  wall('entry-above',width,1.55,width,2.73,2.36);
  via('entrance',width-1.88,2.14);
  if(balcony){
    const {door,seats}=balcony;
    unit.balcony={door:{...door,x:door.center-plan.width/2},
      seats:seats.map(s=>({id:key('chair-'+s.id),x:s.x-plan.width/2,z:balcony.z}))};
    via('slider',west?door.center:plan.width-door.center,.88);
  }
  return {via,wall,room,place};
}

function studio(plan,level,wing){
  const {via,wall,room,place}=apartment(plan,level,wing);
  room('living','living',[0,0,5.3,4.34],[2.61,2.24],[5.215,2.94,-1,0],[3.78,2.99]);
  room('kitchen','kitchen',[0,4.34,5.3,6.97],[2.45,5.32],[5.215,4.78,-1,0],[3.85,4.78]);
  room('alcove','bedroom',[0,6.97,2.90,10],[1.61,8.17],[2.815,7.28,-1,0],[1.91,7.32]);
  room('bath','bath',[2.90,6.97,5.3,10],[4.04,8.45],[4.29,7.055,0,-1],[3.76,7.64]);
  wall('wet-side',2.9,6.97,2.9,9.84);
  wall('bath-jamb',2.9,6.97,3.09,6.97);
  wall('bath-wall',4.19,6.97,5.24,6.97);
  place('sofa','sofa-v1',.58,1.67,1);
  place('tv','tv-console-v1',5.03,3.87,3);
  place('lamp','floor-lamp-v2',.51,3.13,1);
  place('fridge','fridge-v1',.54,3.89,1);
  place('counter','kitchen-counter-v2',.5,5.52,1);
  place('table','breakfast-table-v1',4.81,5.85,3);
  place('bed',wing.west?'single-right-v1':'single-left-v1',.78,8.83);
  place('bedside','nightstand-v1',1.79,9.54);
  place('shower','shower-v1',3.52,9.34);
  place('toilet','toilet-v2',4.82,8.44,3);
  place('sink','sink-v2',4.86,7.49,3);
  via('lounge',2.61,2.14);via('window-left',1.78,.84);via('window-right',4.03,.84);
  via('kitchen',2.44,3.94);via('prep',1.57,5.52);
  via('dining',3.65,5.52);via('bathroom',3.66,7.64);
  via('wash',3.66,8.43);via('bedside',1.80,7.31);via('sleep',1.80,8.5);
}

function suite(plan,level,wing){
  const {via,wall,room,place}=apartment(plan,level,wing);
  room('living','living',[2.74,0,6.6,4.30],[4.46,2.07],[6.515,2.94,-1,0],[5.02,2.94]);
  room('dining','kitchen',[0,0,2.74,4.30],[1.34,2.07],[.185,2.49,1,0],[.74,2.56]);
  room('kitchen','kitchen',[0,4.30,6.6,6.58],[2.17,5.44],[3.76,6.495,0,1],[3.53,5.39]);
  room('bedroom','bedroom',[2.63,6.58,6.6,11],[4.55,8.84],[4.39,6.665,0,-1],[3.82,7.6]);
  room('bath','bath',[0,6.58,2.63,11],[1.48,8.77],[2.30,6.665,0,-1],[1.63,7.59]);
  wall('alcove',6.54,4.30,3.56,4.30);
  wall('bath-divider',2.63,6.58,2.63,10.84);
  wall('bedroom',4.23,6.58,6.54,6.58);
  wall('passage',2.15,6.58,3.08,6.58);
  wall('bath',.16,6.58,1.01,6.58);
  place('television','tv-console-v1',5.47,.39,2);
  place('sofa','sofa-v2',4.46,3.79);
  place('lamp','floor-lamp-v2',5.98,3.91);
  place('table','family-table-v1',2.05,1.53);
  place('chair-front','dining-chair-v1',2.05,.77,2);
  place('chair-back','dining-chair-v1',2.05,2.29);
  place('counter','kitchen-counter-v2',.5,4.44,1);
  place('fridge','fridge-v1',.54,5.99,1);
  place('bed','double-bed-v2',5.43,8.82,3);
  place('bedside-front','nightstand-v1',6.21,7.51,3);
  place('bedside-back','nightstand-v1',6.21,10.13,3);
  place('wardrobe','wardrobe-152-v1',3.03,9.8,1);
  place('shower','shower-v1',1.95,10.33);
  place('washer','washing-machine-v1',.70,10.42);
  place('toilet','toilet-v2',.56,9.04,1);
  place('basin','sink-v2',.46,7.87,1);
  via('lounge',3.44,2.14);via('dining-aisle',2.89,3.04);via('dining-entry',1.45,3.04);via('dining-turn',.74,2.56);via('dining',.74,1.53);
  via('window-left',.74,.87);via('window-right',4.05,.87);
  via('through',2.74,3.84);via('passage',2.74,5.44);via('counter',1.54,4.43);
  via('bedroom-door',3.65,5.48);via('bedroom',3.65,7.5);
  via('side-front',5.02,7.51);via('foot',3.89,8.82);
  via('rear',3.89,10.13);via('side-rear',5.02,10.13);
  via('bathroom-door',1.58,5.53);via('bathroom',1.58,7.57);via('wash',1.58,9.24);
}

function tower(style){
  const solana=style==='solana',storeys=solana?7:8,width=solana?16:12,depth=solana?10:11;
  const core=solana?5.3:0,entry=core+(solana?1.75:2.70);
  // The entry path splits the forecourt two bays left / three right.
  const bayWidth=solana?2.90:2.80,doorX=entry-width/2,offsetX=-doorX-bayWidth/2;
  const parking=[-2,-1,0,1,2].map((n,i)=>{
    const x=doorX+n*(bayWidth+.02)+(n<0 ? -.94 : .96);
    return {id:'bay-'+i,minX:x,maxX:x+bayWidth,minZ:1.65,maxZ:6.85};
  });
  const elevator={x:core+1.4-width/2,z:-5.50,width:1.6,height:2.3,carWidth:2.4,depth:2.4,wall:.12,normal:[0,1]};
  const plan={id:style+'-v1',style,name:solana?'Solana':'The Beacon',kind:'home',category:'medium-apartment',
    exterior:solana?'arched-stucco':'maritime-tile',width,depth,storeys,beds:storeys*2,core,offsetX,
    rooms:[],units:[],furniture:[],lightControls:[],spine:[],elevator,frontSetback:7,
    fit:{width:solana?18:17,depth:depth+8,side:.5,back:1,projection:1.8},
    parking,
    porchControl:{x:entry-width/2+1.02,z:-.185,normal:[0,-1],approach:[entry-width/2+1.02,-1.37]}};
  const wings=towerShell(plan,entry);
  for(let level=0;level<storeys;level++){
    hall(plan,level);
    for(const w of wings[level])(solana?studio:suite)(plan,level,w);
  }
  addStraightStairParts(plan,{minX:core+3.90-width/2,maxX:core+5.4-width/2,minZ:-8.18,maxZ:-3.12});
  // Keep the finished slab edges just inside the side and rear walls.
  // Extending to the exterior face can show a seam from street level.
  for(const p of plan.parts)if(p.slab){
    p.minX=Math.max(p.minX,-width/2+.06);
    p.maxX=Math.min(p.maxX,width/2-.06);
    p.minZ=Math.max(p.minZ,-depth+.06);
  }
  addUnitDoorFrames(plan);
  plan.navigation=interiorPaths(plan,plan.spine);
  delete plan.spine;delete plan.core;
  const {nodes,links}=plan.navigation;
  for(let level=0;level<storeys;level++){
    nodes.push({id:'lift-'+level,x:elevator.x,z:elevator.z+1.10,...(level?{level}:{})});
    nodes.push({id:'queue-'+level,x:elevator.x,z:elevator.z+2.27,...(level?{level}:{})});
    links.push(['aisle-'+level,'lift-'+level,1.06],['hall-'+(level+1)+'-left','queue-'+level,1.06]);
  }
  for(const {id,level,balcony} of plan.units)if(balcony){
    const landing=id+'-balcony';
    nodes.push({id:landing,level,x:balcony.door.x,z:balcony.seats[0].z,balcony:true});
    links.push([id+'-slider',landing,1.08]);
    for(const seat of balcony.seats){
      nodes.push({...seat,level,balcony:true});
      links.push([landing,seat.id,.84]);
    }
  }
  return plan;
}
export const MEDIUM_APARTMENTS=Object.freeze(['solana','beacon'].map(tower));
