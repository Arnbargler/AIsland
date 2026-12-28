import {STOREY_HEIGHT as H,addStraightStairParts} from './storeys.js';
import {shellLevel,addUnitDoorFrames,WALL_THICKNESS as T} from './shell-kit.js';
import {interiorPaths} from './interior-paths.js';
import {COVE,coveRecipe} from './cove.js';
import {coveShell} from './cove-shell.js';

const KILN=Object.freeze({id:'kiln-v1',name:'The Kiln',beds:6,storeys:3});
export const SMALL_APARTMENTS=Object.freeze([KILN,COVE]);

// All drawings share a rear-left datum. The bay projects into the front
// setback. Keep the main entry flush with the limestone street wall.
function kilnShell(){
  const width=8,depth=13,parts=[];
  const panes={
    rear:[[.63,4.43,.69,2.43,[.25,.75]],[5.83,7.42,.48,2.47,[.5]]],
    left:[[1.81,2.99],[3.88,5.4,1.15],[7.60,9.12,1.15],[10.01,11.19]],
    right:[[.94,2.05,.7,2.40],[5.5,6.9,1.35,2.50],[10.95,12.06,.70,2.40]]};
  const bay=[.57,4.61,.64,2.49,[.22,.78]];
  const shape={width,depth,entry:6.42,sconces:[5.53],...panes,front:[bay],
    upper:{...panes,front:[bay,[5.68,7.16,.33,2.54,[.5]]]}};
  const ground=shellLevel(shape,parts);
  for(let level=0;level<3;level++){
    const {part,strip,windows,entrance}=level?shellLevel(shape,parts,level):ground;
    const start=parts.length,front=windows('front');
    if(!level)front.push(entrance);
    strip('front','front',depth,0,width,front);
    strip('rear','back',0,0,width,windows('rear'));
    strip('left','left',0,T,depth-T,windows('left'));
    strip('right','right',width,T,depth-T,windows('right'));
    const unit=front=>String((level+1)*100+(front?1:2));
    for(const p of parts.slice(start)){
      if(p.material==='glass'){
        const common=p.id.includes('right-')||p.id.includes('front-1-')||p.id.includes('rear-1-');
        p.unit=common?'common':unit((p.minZ+p.maxZ)/2>-depth/2);
      }
      if(p.finishRole==='door')Object.assign(p,{finishRole:'fascia',projection:.043});
      if(!p.id.includes('front-0-'))continue;
      // Full-depth walnut spandrels, with a real recessed inner sill.
      if(p.wallSide){p.maxZ+=.31;p.finishRole='accent';}
      else{p.minZ+=.31;p.maxZ+=.31;if(p.material==='glass')p.reveal=.31;}
    }
    for(const [side,x] of [['west',bay[0]-.07],['east',bay[1]-.012]])
      part('bay-'+side,'house-trim',x,0,depth-.02,x+.082,H,depth+.34,{finishRole:'fascia'});
    part('bay-lip','house-trim',bay[0]-.09,H-.065,depth,bay[1]+.09,H,depth+.365,{finishRole:'fascia'});
    if(!level){
      part('canopy','house-trim',5.27,2.52,depth-.02,7.56,2.66,depth,{projection:.89,finishRole:'fascia',roof:true});
      part('canopy-lining','house-trim',5.32,2.49,depth,7.51,2.52,depth+.01,{projection:.83,finishRole:'accent',roof:true});
    }
    if(level===2){
      part('parapet','house-siding',0,H,0,width,H+.23,depth,{roof:true,finishRole:'cladding',topFinishRole:'cover'});
      part('roof-edge','house-trim',0,H+.23,0,width,H+.34,depth,{roof:true,finishRole:'fascia',topFinishRole:'cover'});
      part('bay-cap','house-trim',bay[0]-.09,H,depth-.045,bay[1]+.09,H+.10,depth+.365,{roof:true,finishRole:'fascia'});
    }
  }
  return {width,depth,parts,ceilingHeight:H,height:3*H+.34,door:ground.door,porchLights:ground.porchLights};
}

export function smallApartmentRecipes(){
  const shell=kilnShell(),{width,depth,parts}=shell;
  const rooms=[],units=[],furniture=[],lightControls=[],spine=[];
  const recipe={...KILN,...shell,style:'kiln',exterior:'limestone-walnut',kind:'home',category:'small-apartment',
    units,rooms,furniture,lightControls,frontSetback:2.5,parking:[],
    fit:{width:9,depth:16.3,side:.5,back:.8,projection:.46},
    porchControl:{x:3.27,z:-.185,normal:[0,-1],approach:[3.44,-1.76]}};
  const X=x=>x-width/2;
  for(let level=0;level<recipe.storeys;level++){
    const number=level+1,hall='hall-'+number;
    const path=(id,x,z)=>spine.push([id,x,z,level]);
    const wall=(id,x,z,u,v,top=H,base=0)=>{
      const dx=x===u ? .06 : 0,dz=z===v ? .06 : 0;
      parts.push({id,kind:'box',material:'interior-wall',
        level,solid:base===0,minX:X(x)-dx,minZ:Math.min(z,v)-dz,maxX:X(u)+dx,maxZ:Math.max(z,v)+dz,minY:level*H+base,maxY:level*H+top});
    };
    rooms.push({id:hall,use:'hall',level,minX:1.2,maxX:4,minZ:-depth,maxZ:0,unit:'common'});
    lightControls.push({room:hall,label:'Hall '+number,level,x:3.815,z:-2.42,normal:[-1,0],approach:[3.18,-2.42],
      ceilings:[[2.4,-1.93],[1.93,-6.5],[2.4,-11.07]],initial:true});
    if(level)path('landing-'+level,3.21,-9.75);
    const ends=level?[-9.75,-3.25]:[-3.25,-9.75];
    for(const z of ends)path(hall+(z<-6?'a':'b'),1.9,z);
    if(level<2)path('stairs-'+level,3.21,-3.25);
    wall('demising-'+number,T,-6.5,5.2,-6.5);
    // Repeat one furnished studio mirrored about the central party wall.
    // Coordinates are measured from the window toward the wet rooms.
    for(const front of [true,false]){
      const id=String(number*100+(front?1:2)),key=name=>id+'-'+name;
      const Z=y=>front?-y:y-depth;
      const point=(x,y)=>[X(x),Z(y)];
      const bounds=(x,y,u,v)=>({minX:X(x),maxX:X(u),minZ:Math.min(Z(y),Z(v)),maxZ:Math.max(Z(y),Z(v))});
      units.push({id,level,beds:1,...bounds(0,0,5.2,6.5),
        door:{x:X(5.26),z:Z(2.78),normal:[1,0],width:1.06,height:2.24,jambDepth:.12,hinge:front?-1:1}});
      const room=(name,use,limits,light,sw,approach)=>{
        const r=key(name),[x,y,nx,nz]=sw;
        rooms.push({id:r,use,level,unit:id,...bounds(...limits)});
        lightControls.push({room:r,level,label:'Studio '+id+' · '+name,x:X(x),z:Z(y),normal:[nx,front?-nz:nz],
          approach:point(...approach),ceiling:point(...light)});
      };
      room('living','living',[0,0,5.2,3.57],[2.53,1.73],[5.115,3.43,-1,0],[3.63,3.01]);
      room('kitchen','kitchen',[0,3.57,2.86,6.5],[1.54,4.91],[2.775,3.85,-1,0],[2.1,3.75]);
      room('bath','bath',[2.86,3.57,5.2,6.5],[3.94,4.95],[4.19,3.655,0,1],[3.76,4.23]);
      wall(key('entry-side'),5.2,Z(.16),5.2,Z(2.19));
      wall(key('entry-return'),5.2,Z(3.37),5.2,Z(6.5));
      wall(key('entry-above'),5.2,Z(2.19),5.2,Z(3.37),H,2.36);
      wall(key('wet-side'),2.86,Z(3.57),2.86,Z(6.44));
      wall(key('bath-jamb'),2.86,Z(3.57),3.02,Z(3.57));
      wall(key('bath-wall'),4.12,Z(3.57),5.14,Z(3.57));
      const f=(name,model,x,y,rotation=0)=>furniture.push({id:key(name),model,x:X(x),z:Z(y),rotation:front?(6-rotation)%4:rotation,level});
      f('bed',front?'single-left-v1':'single-right-v1',.78,1.19);
      f('lamp','nightstand-v1',1.82,.47);
      f('sofa','sofa-v1',4.67,1.17,3);
      // Keep the operable edge of the kitchen blind between the fridge
      // and counter, including ordinary walker arrival tolerance.
      f('fridge','fridge-v1',.54,3.58,1);
      f('counter','kitchen-counter-v2',.5,5.29,1);
      f('table','breakfast-table-v1',2.39,5.19,3);
      f('shower','shower-v1',3.5,5.91,2);
      f('toilet','toilet-v2',4.73,4.97,3);
      f('sink','sink-v2',4.78,4.12,3);
      const via=(tag,x,y)=>path(key(tag),...point(x,y));
      via('passage',5.9,2.78);via('cross',3.57,2.78);
      via('living',2.36,2.78);via('sleep',2.36,1.46);via('window',2.62,.83);via('foot',1.05,2.68);
      via('kitchen',1.55,3.68);via('dining',1.55,5.16);
      via('washroom',3.57,4.23);via('shower-turn',3.57,4.96);
    }
  }
  addStraightStairParts(recipe,{minX:2.58,maxX:4,minZ:-9,maxZ:-4});
  addUnitDoorFrames(recipe);
  recipe.navigation=interiorPaths(recipe,spine);
  return [recipe,coveRecipe(coveShell())];
}
