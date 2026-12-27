import {GARDENS} from './backyards.js';
import {mediumShell} from './medium-shells.js';
import {interiorPaths} from './interior-paths.js';
import {STOREY_HEIGHT,addStairParts} from './storeys.js';

// Plan coordinates start at the rear left, with the street at the bottom.
// Keep the same origin on both floors, including in the open stairwell.
const designs=[
  ['juniper-v1','Juniper','juniper',5,2,juniper,GARDENS.courtyard],
  ['canyon-v1','Canyon','canyon',5,1,canyon,GARDENS.lawn],
  ['driftwood-v1','Driftwood','driftwood',6,2,driftwood,GARDENS.deck],
  ['tern-v1','Tern','tern',4,2,tern,GARDENS.cottage]
];
export const MEDIUM_HOUSES=Object.freeze(designs.map(([id,name,,beds,storeys])=>Object.freeze({id,name,beds,storeys})));
export function mediumHouseRecipes(){
  return designs.map(([id,name,style,beds,storeys,layout,yard])=>{
    const shell=mediumShell(style),{parts,width,depth}=shell;
    const X=x=>x-width/2,Z=y=>y-depth,point=(x,y)=>[X(x),Z(y)];
    const rect=(x,y,u,v)=>({minX:X(x),minZ:Z(y),maxX:X(u),maxZ:Z(v)});
    const rooms=[],furniture=[],lightControls=[],spine=[],parking=[];
    const frontSetback=3,side=.38,back=.8;
    const recipe={...shell,id,style,name,kind:'home',category:'medium',yard,beds,storeys,rooms,lightControls,frontSetback,parking,furniture,
      fit:{width:width+2*side,depth:depth+frontSetback+back,side,back}};
    function floor(level){
      const elevation=level*STOREY_HEIGHT;
      function wall(id,x,y,u,v){
        const h=y===v;
        parts.push({id,kind:'box',material:'interior-wall',solid:true,level,
          ...rect(x-(h?0:.06),y-(h?.06:0),u+(h?0:.06),v+(h?.06:0)),minY:elevation,maxY:elevation+STOREY_HEIGHT});
      }
      function f(id,model,x,y,rotation=0){furniture.push({id,model,x:X(x),z:Z(y),rotation,level});}
      function room(id,use,label,bounds,light,sw,stance){
        rooms.push({id,use,...rect(...bounds),level});
        if(!light)return;
        const [x,y,nx,nz]=sw;
        lightControls.push({room:id,label,x:X(x),z:Z(y),normal:[nx,nz],approach:point(...stance),ceiling:point(...light),...(level?{level}:{})});
      }
      function path(...steps){for(const [tag,x,y] of steps)spine.push([tag,...point(x,y),level]);}
      function double(id,x,y){
        f(id,'double-bed-v2',x,y);
        f(id+'-left','nightstand-v1',x-1.23,y-.72);
        f(id+'-right','nightstand-v1',x+1.23,y-.72);
      }
      function single(id,x,y,right=false){
        f(id,right?'single-right-v1':'single-left-v1',x,y);
        f(id+'-lamp','nightstand-v1',x+(right?1.04:-1.04),y-.72);
      }
      function bath(x,y,w,sideInset=.44){
        f('tub','bath-v2',x+w/2-.11,y+.55);
        f('toilet','toilet-v2',x+w-sideInset,y+2.18,3);
        f('sink','sink-v2',x+w-.45,y+2.86,3);
      }
      return {wall,f,room,path,double,single,bath};
    }
    const ground=floor(0),upper=floor(1);
    function entry(bounds,light){
      const x=shell.door.x+width/2,stance=[x+.49,depth-1.725];
      ground.room('entry','hall','Entry',bounds,light,[x+.655,depth-.185,0,-1],stance);
      recipe.porchControl={x:X(x+.795),z:Z(depth-.185),normal:[0,-1],approach:point(...stance)};
    }
    function stairs(x,wallX,switchX){
      const bounds=[x,0,x+2.36,3.5];
      recipe.stairs=rect(...bounds);
      ground.wall('stair-side',wallX,.16,wallX,3.5);
      upper.wall('stair-side-upper',wallX,.16,wallX,3.5);
      ground.room('stairs-base','hall','Stairwell',bounds);
      upper.room('stairs-top','hall','Stairwell',bounds,[x+1.18,.78],[switchX,3.585,0,1],[switchX,4.14]);
      ground.path(['stairs',x+.61,4.14]);
      upper.path(['landing',x+1.75,4.14]);
    }
    function parkingSpace(x,y,garage=true){
      parking.push({id:garage?'garage':'driveway',...rect(x,y,x+2.9,y+5.2),...(garage?{garage:true}:{})});
      if(!garage){
        recipe.offsetX=-x/2;
        recipe.fit.width=Math.ceil(width+2*(side+recipe.offsetX));
      }
    }
    function table(x,y,rotation=0){
      const {f}=ground;
      f('table','family-table-v1',x,y,rotation);
      for(const i of [-1,1])for(const j of [-1,1]){
        const a=i*.425,b=j*.72;
        f('chair-'+(i<0?'left':'right')+(j<0?'-a':'-b'),'dining-chair-v1',
          x+(rotation?b:a),y+(rotation?-a:b),(rotation+(j>0?2:0))%4);
      }
    }
    function lounge(x,y,tvX,tvY=y,lamp){
      const {f}=ground,right=x<tvX;
      f('sofa','sofa-v2',x,y,right?1:3);
      f('coffee','coffee-table-v1',x+(right?1.63:-1.63),y,1);
      f('television','tv-console-v1',tvX,tvY,right?3:1);
      f('floor-lamp','floor-lamp-v2',...(lamp??[x,y-1.49,right?1:3]));
    }
    layout({ground,upper,entry,stairs,parkingSpace,table,lounge});
    if(recipe.stairs)addStairParts(recipe);
    recipe.navigation=interiorPaths(recipe,spine);
    return recipe;
  });
}

function juniper({ground,upper,stairs,entry,parkingSpace,table,lounge}){
  const {wall,f,room,path}=ground;
  parkingSpace(-3.22,3.6,false);
  stairs(5.64,5.64,5.42);
  wall('wc-side',3.67,.16,3.67,3.5);
  wall('wc-west',3.67,3.5,3.98,3.5);wall('wc-east',5.17,3.5,5.64,3.5);
  room('kitchen-dining','kitchen','Kitchen and dining',[0,0,3.67,5.05],[1.94,2.45],[3.585,2.1,-1,0],[2.91,2.05]);
  room('wc','bath','WC and laundry',[3.67,0,5.64,3.5],[4.42,1.95],[3.86,3.415,0,-1],[4.41,2.77]);
  room('hall','hall','Hall',[3.67,3.5,8,5.05],[6.37,4.2],[5.39,3.585,0,1],[5.32,4.21]);
  room('living','living','Living room',[0,5.05,4.55,8.8],[2.7,6.85],[.185,5.36,1,0],[.87,5.12]);
  entry([4.55,5.05,8,8.8],[5.93,7.04]);
  f('kitchen','kitchen-counter-v2',1.31,.49);f('fridge','fridge-v1',.51,1.25,1);
  f('wc-toilet','toilet-v2',4.2,.52);f('wc-sink','sink-v2',5.27,1.35,3);f('washer','washing-machine-v1',5.21,2.25,3);
  f('coat','wardrobe-196-v1',7.53,7.02,3);
  // Diners stand at the table ends. Turn them away from the path
  // between the lobby and the kitchen's garden door.
  table(1.30,3.68,1);lounge(3.7,6.93,.39,7.36);
  path(['lobby',5.1,5.14],['wc-door',4.42,4.27],['wc',4.42,2.77],['laundry',4.35,1.66],
    ['light-turn',3.58,4.78],['living-aisle',3.00,4.78],['sofa-side',2.78,6.03],['dining',3.11,3.65],['kitchen',3.11,2.08],
    ['kitchen-aisle',2.25,1.92],['counter-turn',1.94,1.80],['counter',1.90,1.39],['window',.92,5.08]);
  const u=upper;
  u.wall('bath-side',3.67,.16,3.67,3.5);
  u.wall('primary-front',.16,3.5,2.24,3.5);u.wall('bath-west',3.37,3.5,3.84,3.5);u.wall('bath-east',4.92,3.5,5.64,3.5);
  u.wall('twin-rear',.16,4.85,1.54,4.85);u.wall('bed-jamb',2.66,4.85,4.49,4.85);u.wall('single-rear',5.62,4.85,7.84,4.85);
  u.wall('bed-divider',4.36,4.85,4.36,8.64);
  u.room('primary','bedroom','Double bedroom',[0,0,3.67,3.5],[1.81,2.18],[2.03,3.415,0,-1],[2.67,2.73]);
  u.room('bath','bath','Bathroom',[3.67,0,5.64,3.5],[4.42,1.95],[5.14,3.415,0,-1],[4.43,2.84]);
  u.room('landing','hall','Landing',[0,3.5,8,4.85],[3.97,4.21],[3.4,4.765,0,-1],[3.53,4.18]);
  u.room('twin','bedroom','Twin bedroom',[0,4.85,4.36,8.8],[2.09,6.64],[1.36,4.935,0,1],[2.03,5.54]);
  u.room('single','bedroom','Single bedroom',[4.36,4.85,8,8.8],[5.73,6.78],[5.82,4.935,0,1],[5.26,5.62]);
  u.double('primary',1.88,1.12);u.f('wardrobe','wardrobe-152-v1',1,3.16,2);u.bath(3.67,0,1.97);
  // Opposite sides of a shared centre aisle. Keep the lamps at the foot
  // of the beds so the doorway between their headboards stays clear.
  u.f('twin-west','single-right-v1',.72,5.91);u.f('twin-east','single-left-v1',3.74,5.91);
  u.f('twin-west-lamp','nightstand-v1',.72,7.12,1);u.f('twin-east-lamp','nightstand-v1',3.74,7.12,3);
  u.f('twin-robe','wardrobe-90-v1',.75,8.33,2);
  u.single('single',7.11,5.94);u.f('desk','writing-desk-v1',4.79,7.97,1);u.f('single-robe','wardrobe-112-v1',7.54,7.9,3);
  // Split before the mattresses so either person can pass a sleeping twin.
  u.path(['landing-east',5.08,4.18],['bath-door',4.43,4.18],['bath',4.43,2.42],['bath-turn',4.33,1.45],['single-room',5.08,6.26],
    ['primary-door',2.84,4.18],['primary-foot',2.84,2.49],['primary-turn',.63,2.49],['primary-east',3.14,2.49],['twin-door',2.1,4.18],['twin-entry',2.19,5.39],['twin-west-side',1.76,5.39],['twin-east-side',2.70,5.39]);
}

function canyon({ground,entry,parkingSpace,table,lounge}){
  const {wall,f,room,path,double,single,bath}=ground;
  parkingSpace(.35,4.5);
  // A separate passage along the west double keeps trips to the yard
  // outside every bedroom, including when the beds are occupied.
  wall('garden-side',3.67,.16,3.67,2.44);wall('garden-jamb',3.67,3.60,3.67,4);
  wall('primary-side',5.03,.16,5.03,4);wall('single-side',7.94,.16,7.94,4);wall('bath-side',10.14,.16,10.14,4);
  wall('primary-front',.16,4,3.76,4);wall('single-jamb',4.88,4,5.29,4);wall('single-front',6.39,4,8.12,4);
  wall('bath-front',9.23,4,10.44,4);wall('double-front',11.55,4,13.84,4);
  wall('garage-jamb',3.6,4,3.6,4.21);wall('garage-side',3.6,5.31,3.6,10.04);
  wall('hall-front',6.87,5.38,13.84,5.38);
  room('garden-hall','hall','Garden passage',[3.67,0,5.03,4],[4.34,2.26],[3.755,2.07,1,0],[4.34,2.10]);
  room('primary','bedroom','West double bedroom',[0,0,3.67,4],[1.93,2.46],[3.55,3.915,0,-1],[3.19,3.01]);
  room('single','bedroom','Single bedroom',[5.03,0,7.94,4],[6.07,2.05],[5.115,3.46,1,0],[5.79,3.19]);
  room('bath','bath','Bathroom',[7.94,0,10.14,4],[8.83,2.05],[9.48,3.915,0,-1],[8.93,3.39]);
  room('double','bedroom','East double bedroom',[10.14,0,14,4],[12.03,2.46],[11.71,3.915,0,-1],[11.1,3.29]);
  room('garage','garage','Garage',[0,4,3.6,10.2],[1.8,7.1],[3.515,5.49,-1,0],[2.91,4.83]);
  room('hall','hall','Hall',[3.6,4,14,5.38],[8.35,4.69],[7.17,5.295,0,-1],[7.21,4.67]);
  room('kitchen','kitchen','Kitchen',[3.6,5.38,5.5,10.2],[5.23,6.75],[3.685,5.49,1,0],[4.6,4.85]);
  entry([5.5,5.38,6.60,10.2],[5.82,8.87]);
  room('dining','kitchen','Dining',[6.60,5.38,9.57,10.2],[8.23,7.58],[7.18,5.465,0,1],[7.35,6.36]);
  room('living','living','Living room',[9.57,5.38,14,10.2],[11.63,7.78],[9.93,5.465,0,1],[9.6,6.24]);
  double('primary',1.88,1.18);single('single',7.1,1.18);double('double',12.06,1.18);
  f('desk','writing-desk-v1',2.48,3.65,2);f('wardrobe','wardrobe-152-v1',1.15,3.59,2);
  f('single-robe','wardrobe-112-v1',7.18,3.59,2);f('double-robe','wardrobe-196-v1',12.79,3.59,2);
  bath(7.94,0,2.2);
  f('kitchen','kitchen-counter-v2',4.03,6.64,1);f('fridge','fridge-v1',4.05,8.24,1);
  table(8.28,7.65,1);lounge(10.58,7.89,13.61);
  path(['kitchen',5.59,6.87],['hall-turn',5.84,4.71],['garage-door',4.33,4.71],['garage',2.71,4.71],['garage-bay',1.8,7.34],
    ['garden-passage',4.34,3.01],['primary',3.19,3.01],['primary-foot',.57,2.74],['single',5.84,2.95],['bath-door',8.68,4.71],['bath',8.68,2.78],['tub',8.72,1.45],
    ['double-door',11,4.71],['double',10.8,2.78],['double-foot',13.34,2.78],['dining',6.92,7.63],['rear-seat',7.17,6.13],['front-seat',6.82,8.47],
    ['living',9.69,6.16],['living-aisle',9.69,9.56],['window',11.51,9.56],['sofa-side',11.51,8.29]);
}

function driftwood({ground,upper,stairs,entry,parkingSpace,table,lounge}){
  const {wall,f,room,path}=ground;
  parkingSpace(7.15,3.1);
  path(['crossing',5.22,4.75],['stair-crossing',2.75,4.75],['stair-edge',2.28,4.16]);stairs(0,2.36,2.61);
  wall('bath-back',6.8,.16,6.8,1.22);wall('bath-jamb',6.8,2.36,6.8,2.6);
  wall('garage-back',6.8,2.6,10.24,2.6);wall('garage-jamb',6.8,2.6,6.8,4.58);wall('garage-side',6.8,5.68,6.8,8.64);
  room('kitchen-dining','kitchen','Kitchen and dining',[2.36,0,6.8,4.72],[4.68,2.46],[6.715,2.52,-1,0],[6.07,1.95]);
  room('lower-bath','bath','Downstairs bathroom',[6.8,0,10.4,2.6],[8.18,1.34],[6.885,1.04,1,0],[7.58,1.8]);
  room('garage','garage','Garage',[6.8,2.6,10.4,8.8],[8.6,5.7],[6.885,4.35,1,0],[7.54,5.11]);
  room('hall','hall','Hall',[0,3.5,2.36,4.72],[1.38,4.13],[.185,3.91,1,0],[.94,4.14]);
  room('living','living','Living room',[0,4.72,4.29,8.8],[2.69,6.83],[6.715,4.35,-1,0],[6.09,4.84]);
  entry([4.29,4.72,6.8,8.8],[5.15,6.35]);
  f('kitchen','kitchen-counter-v2',4.29,.52);f('fridge','fridge-v1',2.84,.55);
  f('lower-tub','bath-v2',9.81,1.37,3);f('lower-toilet','toilet-v2',7.51,.55);f('lower-sink','sink-v2',8.56,.48);
  f('coat','wardrobe-196-v1',6.35,7.42,3);
  table(4.17,3.3);lounge(3.64,6.89,.39);
  path(['lobby',5.54,5.04],['garage',7.55,5.11],['garage-bay',8.6,6.06],
    ['garden-turn',6.27,4.23],['garden-aisle',6.27,2.54],['kitchen',5.78,1.87],['lower-bath',7.57,1.87],['tub',8.89,1.68],
    ['dining-west',2.92,1.75],['table-west',2.92,3.28],['living-aisle',2.67,5.21],['sofa-side',2.75,6.03]);
  const u=upper;
  u.wall('single-divider',5.27,.16,5.27,3.5);u.wall('bath-side',8.16,.16,8.16,3.5);
  u.wall('west-front',2.36,3.5,3.95,3.5);u.wall('single-jamb',5.05,3.5,5.5,3.5);u.wall('east-front',6.6,3.5,8.36,3.5);u.wall('bath-front',9.45,3.5,10.24,3.5);
  u.wall('west-rear',.16,4.85,3.76,4.85);u.wall('double-jamb',4.88,4.85,5.55,4.85);u.wall('east-rear',6.67,4.85,10.24,4.85);
  u.wall('double-divider',5.2,4.85,5.2,8.64);
  u.room('single-west','bedroom','West single bedroom',[2.36,0,5.27,3.5],[4.25,1.83],[5.185,3.13,-1,0],[4.54,2.74]);
  u.room('single-east','bedroom','East single bedroom',[5.27,0,8.16,3.5],[6.3,1.83],[5.355,3.13,1,0],[6.02,2.74]);
  u.room('bath','bath','Upstairs bathroom',[8.16,0,10.4,3.5],[8.98,1.85],[9.68,3.415,0,-1],[8.99,2.83]);
  u.room('landing','hall','Landing',[0,3.5,10.4,4.85],[5.16,4.18],[5.22,4.765,0,-1],[5.22,4.18]);
  u.room('primary','bedroom','West double bedroom',[0,4.85,5.2,8.8],[2.23,7.38],[5.01,4.935,0,1],[4.16,5.75]);
  u.room('double','bedroom','East double bedroom',[5.2,4.85,10.4,8.8],[8.16,7.38],[5.39,4.935,0,1],[6.26,5.75]);
  u.single('single-west',3.17,1.15,true);u.single('single-east',7.35,1.15);
  u.f('west-robe','wardrobe-112-v1',3.15,3.14,2);u.f('east-robe','wardrobe-112-v1',7.39,3.14,2);
  u.bath(8.16,0,2.24,.51);
  u.double('primary',1.92,5.92);u.double('double',8.48,5.92);
  u.f('wardrobe','wardrobe-196-v1',4.81,7.45,3);u.f('double-robe','wardrobe-196-v1',5.59,7.45,1);
  // Keep the through aisle by the wardrobes, clear of the inner sleeper.
  u.path(['west-door',4.39,4.18],['single-west',4.40,2.71],['primary-door',4.32,5.86],['primary-side',4.13,6.15],['primary-foot',4.13,7.64],['primary-turn',.64,7.64],
    ['east-door',6.12,4.18],['single-east',6.12,2.71],['double-door',6.12,5.86],['double-side',6.27,6.15],['double-foot',6.27,7.64],['double-turn',9.76,7.64],
    ['bath-door',8.9,4.18],['bath',8.9,2.65],['bath-tub',8.91,1.46]);
}

function tern({ground,upper,stairs,entry,parkingSpace,table,lounge}){
  const {wall,f,room,path}=ground;
  parkingSpace(-3.22,3.6,false);
  stairs(5.04,5.04,4.78);
  // Keep the living room open to the rear kitchen. The short return by
  // the washer leaves a straight aisle between the sofa and the stairs.
  wall('wc-side',3.26,.16,3.26,3.5);
  wall('wc-west',3.26,3.5,3.77,3.5);wall('wc-east',4.88,3.5,5.04,3.5);
  room('kitchen','kitchen','Kitchen',[0,0,3.26,3.5],[1.86,2.13],[3.175,2.41,-1,0],[2.43,2.35]);
  room('wc','bath','WC and laundry',[3.26,0,5.04,3.5],[3.86,1.72],[3.58,3.415,0,-1],[4.24,2.89]);
  room('hall','hall','Hall',[3.76,3.5,7.4,5.92],[4.97,4.63],[7.215,3.79,-1,0],[6.55,4.14]);
  room('living','living','Living room',[0,3.5,3.76,5.92],[2.28,4.64],[.185,5.68,1,0],[.93,5.97]);
  room('dining','kitchen','Dining',[0,5.92,3.76,8.8],[2.24,7.58],[.185,6.41,1,0],[.93,6.32]);
  entry([3.76,5.92,7.4,8.8],[5.52,7.61]);
  f('fridge','fridge-v1',.51,2.75,1);f('kitchen','kitchen-counter-v2',.49,1.28,1);
  f('wc-toilet','toilet-v2',3.78,.52);f('wc-sink','sink-v2',4.67,1.33,3);f('washer','washing-machine-v1',4.61,2.09,3);
  f('coat','wardrobe-196-v1',6.94,7.08,3);
  table(2.24,7.58);lounge(3.30,4.68,.38,4.68,[.41,3.65,1]);
  path(['lobby',4.39,6.20],['wc-door',4.33,4.14],['wc',4.21,2.96],['wc-turn',3.80,2.96],['laundry',3.80,1.73],
    // Enter the kitchen along the TV wall. The other side of the coffee
    // table serves the two sofa seats and can be occupied for hours.
    ['living-aisle',2.42,6.20],['dining-west',1.01,6.20],['tv-aisle',1.01,3.64],['fridge-turn',1.70,3.60],['kitchen-turn',2.46,3.22],
    ['kitchen',2.50,2.52],['kitchen-west',1.48,1.80],['sofa-side',2.42,4.52],
    ['table-west',.93,7.58],['table-east',3.55,7.58]);
  const u=upper;
  u.wall('primary-front',.16,3.5,3.34,3.5);u.wall('primary-jamb',4.47,3.5,5.04,3.5);
  u.wall('west-rear',.16,4.85,1.16,4.85);u.wall('west-jamb',2.26,4.85,2.76,4.85);
  u.wall('east-jamb',3.88,4.85,5.14,4.85);u.wall('east-rear',6.25,4.85,7.24,4.85);
  u.wall('bath-west',2.52,4.85,2.52,8.64);u.wall('bath-east',4.88,4.85,4.88,8.64);
  u.room('primary','bedroom','Double bedroom',[0,0,5.04,3.5],[3.26,1.31],[3.10,3.415,0,-1],[3.69,2.79]);
  u.room('landing','hall','Landing',[0,3.5,7.4,4.85],[2.49,4.14],[7.215,3.79,-1,0],[6.79,4.14]);
  u.room('single-west','bedroom','West single bedroom',[0,4.85,2.52,8.8],[1.82,6.3],[2.375,4.935,0,1],[1.81,5.64]);
  u.room('bath','bath','Upstairs bathroom',[2.52,4.85,4.88,8.8],[3.30,5.96],[4.10,4.935,0,1],[3.44,5.60]);
  u.room('single-east','bedroom','East single bedroom',[4.88,4.85,7.4,8.8],[5.58,6.26],[5.02,4.935,0,1],[5.59,5.64]);
  u.double('primary',1.90,1.12);u.f('wardrobe','wardrobe-196-v1',1.20,3.16,2);
  u.f('desk','writing-desk-v1',4.65,.98,3);
  // Place lamps at the foot of each single to keep the openings beside
  // the pillows clear. Side-facing wardrobes leave both front windows free.
  u.f('single-west','single-right-v1',.79,6.12);u.f('single-east','single-left-v1',6.61,6.12);
  u.f('west-lamp','nightstand-v1',.79,7.38,1);u.f('east-lamp','nightstand-v1',6.61,7.38,3);
  u.f('west-robe','wardrobe-90-v1',.46,8.13,1);u.f('east-robe','wardrobe-90-v1',6.94,8.13,3);
  u.f('tub','bath-v2',3.7,8.23,2);u.f('toilet','toilet-v2',4.44,6.95,3);u.f('sink','sink-v2',4.43,5.83,3);
  u.path(['east-door',5.61,4.17],['single-east',5.58,6.43],['primary-door',3.89,4.17],['primary',3.89,2.49],
    ['primary-foot',3.21,2.49],['primary-turn',.62,2.49],['bath-door',3.35,4.17],['bath',3.35,6.38],['tub',3.70,7.32],
    ['west-door',1.78,4.17],['single-west',1.82,6.43]);
}
