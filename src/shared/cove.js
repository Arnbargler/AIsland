import {STOREY_HEIGHT as H,addStraightStairParts} from './storeys.js';
import {interiorPaths} from './interior-paths.js';
import {addUnitDoorFrames} from './shell-kit.js';

export const COVE=Object.freeze({id:'cove-v1',name:'The Cove',beds:8,storeys:4});

// The slider, seats and their walking targets share the same drawing.
export const COVE_BALCONY={
  opening:{center:6.5,width:1.32,height:2.47,jamb:.04,z:.04,slide:-1.38},
  seats:[{id:'left',x:4.85},{id:'right',x:8.8}],z:.85
};

// One complete home per landing. Coordinates on the drawing run from
// the left street corner toward the rear bedroom and bathroom.
export function coveRecipe(shell){
  const {width,depth,parts}=shell,rooms=[],units=[],furniture=[],lightControls=[],spine=[];
  const X=x=>x-width/2,point=(x,y)=>[X(x),-y];
  const bounds=(x,y,u,v)=>({minX:X(x),maxX:X(u),minZ:-v,maxZ:-y});
  const recipe={...COVE,...shell,style:'cove',kind:'home',category:'small-apartment',
    rooms,units,lightControls,furniture,frontSetback:2.8,parking:[],
    fit:{width:12,depth:13.6,side:.5,back:.8,projection:1.6},
    porchControl:{x:X(.185),z:-.77,normal:[1,0],approach:point(.78,1.99)}};
  const hallWidth=2.85,entry=2.14,split=5.36;
  for(let level=0;level<recipe.storeys;level++){
    const id=String((level+1)*100+1),key=name=>id+'-'+name;
    units.push({id,level,beds:2,...bounds(hallWidth,0,width,depth),
      waiting:{node:key('entrance'),point:point(4.66,1.12)},
      door:{x:X(hallWidth-.06),z:-entry,normal:[-1,0],width:1.06,height:2.24,jambDepth:.12,hinge:1}});
    function wall(name,x,y,u,v,base=0,top=H){
      const dx=x===u ? .06 : 0,dy=y===v ? .06 : 0;
      parts.push({id:key(name),kind:'box',level,material:'interior-wall',
        solid:base===0,...bounds(x-dx,y-dy,u+dx,v+dy),
        minY:level*H+base,maxY:level*H+top});
    }
    wall('hall-front',hallWidth,.16,hallWidth,entry-.59);
    wall('hall-back',hallWidth,entry+.59,hallWidth,depth-.16);
    wall('entry-above',hallWidth,entry-.59,hallWidth,entry+.59,2.36);
    wall('lounge',hallWidth+.06,split,5.92,split);
    wall('divider',7.8,split,7.8,depth-.16);
    wall('passage',7.08,split,8.21,split);
    wall('kitchen',9.37,split,width-.16,split);

    const hall='hall-'+(level+1);
    rooms.push({id:hall,use:'hall',level,unit:'common',...bounds(0,0,hallWidth,depth)});
    lightControls.push({room:hall,label:'Hall '+(level+1),level,x:X(.185),z:-2.45,normal:[1,0],
      approach:point(.78,2.33),ceilings:[point(1.32,1.75),point(.89,5.36),point(1.32,8.75)],initial:true});
    function room(name,use,rect,light,sw,approach){
      const [x,y,nx,nz]=sw;
      rooms.push({id:key(name),use,level,unit:id,...bounds(...rect)});
      lightControls.push({room:key(name),level,label:'Apartment '+id+' · '+name,x:X(x),z:-y,normal:[nx,nz],
        approach:point(...approach),ceiling:point(...light)});
    }
    room('living','living',[hallWidth,0,7.2,split],[5.03,2.77],[2.935,2.91,1,0],[4.42,2.93]);
    room('kitchen','kitchen',[7.2,0,width,split],[8.9,2.61],[7.57,5.275,0,1],[7.57,4.48]);
    room('bedroom','bedroom',[hallWidth,split,7.8,depth],[5.46,7.54],[7.2,5.445,0,-1],[6.73,6.25]);
    room('bath','bath',[7.8,split,width,depth],[9.39,7.41],[9.5,5.445,0,-1],[9.11,6.16]);

    const place=(name,model,x,y,rotation=0)=>furniture.push({id:key(name),model,x:X(x),z:-y,rotation,level});
    place('sofa','sofa-v2',4.38,4.8);
    place('television','tv-console-v1',4.09,.39,2);
    place('lamp','floor-lamp-v2',5.78,4.92);
    place('table','family-table-v1',8.14,1.53);
    place('chair-front','dining-chair-v1',8.14,.79,2);
    place('chair-back','dining-chair-v1',8.14,2.27);
    place('fridge','fridge-v1',10.44,4.89,3);
    place('counter','kitchen-counter-v2',10.5,3.23,3);
    place('bed','double-bed-v2',4.02,7.68,1);
    place('bedside-front','nightstand-v1',3.3,6.45,1);
    place('bedside-back','nightstand-v1',3.3,8.91,1);
    place('wardrobe','wardrobe-152-v1',7.4,8.55,3);
    place('bath','bath-v2',10.44,8.83,3);
    place('basin','sink-v2',10.52,6.32,3);
    place('toilet','toilet-v2',10.42,7.21,3);
    place('washer','washing-machine-v1',8.31,9.39);

    const path=(name,x,y)=>spine.push([name,...point(x,y),level]);
    if(level)path('landing-'+level,2.06,8.58);
    const hallEnd=(name,y)=>path(key(name),.77,y);
    if(level)hallEnd('rear',8.58);
    hallEnd('front',entry);
    if(!level)hallEnd('rear',8.58);
    path(level<recipe.storeys-1?'stairs-'+level:key('landing-front'),2.06,entry);
    const via=(name,x,y)=>path(key(name),x,y);
    via('entrance',4.66,entry);via('lounge-aisle',5.67,entry);
    via('living-window',5.67,.93);
    if(level){
      const {opening,seats,z}=COVE_BALCONY;
      via('slider',opening.center,.93);
      units.at(-1).balcony={door:{...opening,x:X(opening.center)},
        seats:seats.map(s=>({id:key('chair-'+s.id),x:X(s.x),z}))};
    }
    via('lounge-turn',4.66,3.68);
    via('through',6.5,3.52);via('bedroom-door',6.5,4.55);
    via('bedroom-in',6.5,6.27);via('bed-front',5.62,6.27);
    via('bed-foot',5.89,7.67);via('bed-back',5.89,9.02);
    via('dining-left',6.83,1.53);via('kitchen-turn',8.81,3.53);
    via('counter-end',9.54,3.53);via('dining-right',9.54,1.53);
    via('bathroom-door',8.79,4.56);via('bathroom-in',8.79,6.24);
    via('bath-aisle',9.16,7.31);via('wash',9.16,8.69);
  }
  addStraightStairParts(recipe,{minX:X(1.39),maxX:X(2.85),minZ:-7.87,maxZ:-3.11});
  addUnitDoorFrames(recipe);
  recipe.navigation=interiorPaths(recipe,spine);
  // Add the outside branches last, so furniture and switches inside
  // cannot acquire a shortcut across the glass or through another chair.
  const {nodes,links}=recipe.navigation;
  for(const {id,level,balcony} of units)if(balcony){
    const landing=id+'-balcony';
    nodes.push({id:landing,level,x:balcony.door.x,z:COVE_BALCONY.z,balcony:true});
    links.push([id+'-slider',landing,1.08]);
    for(const seat of balcony.seats){
      nodes.push({...seat,level,balcony:true});
      links.push([landing,seat.id,.84]);
    }
  }
  return recipe;
}
