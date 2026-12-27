import {smallShell} from './small-shells.js';
import {interiorPaths} from './interior-paths.js';

// Plan coordinates in metres, looking down with the street at the bottom.
// All poses, controls and routes convert through the same two functions.
const designs=[
  ['cedar-v1','Cedar','cedar',cedar],
  ['sage-v1','Sage','sage',sage],
  ['clay-v1','Clay','clay',clay],
  ['twin-gables-v1','Twin Gables','twin',twin]
];
export const SMALL_HOUSES=Object.freeze(designs.map(([id,name])=>Object.freeze({id,name,beds:3})));
export function smallHouseRecipes(){
  return designs.map(([id,name,style,layout])=>{
    const shell=smallShell(style),{parts,width,depth}=shell;
    const X=x=>x-width/2,Z=y=>y-depth,pt=(x,y)=>[X(x),Z(y)];
    const rooms=[],furniture=[],lightControls=[],spine=[];
    function wall(tag,x,y,u,v){
      const h=y===v;
      parts.push({id:tag,kind:'box',material:'interior-wall',solid:true,
        minX:X(x)-(h?0:.06),maxX:X(u)+(h?0:.06),minZ:Z(y)-(h?.06:0),maxZ:Z(v)+(h?.06:0),minY:0,maxY:2.85});
    }
    function furnish(id,model,x,y,rotation=0){furniture.push({id,model,x:X(x),z:Z(y),rotation});}
    function room(id,use,label,rect,light,sw,stance){
      const [x,y,u,v]=rect,[sx,sy,nx,nz]=sw;
      rooms.push({id,use,minX:X(x),minZ:Z(y),maxX:X(u),maxZ:Z(v)});
      lightControls.push({room:id,label,x:X(sx),z:Z(sy),normal:[nx,nz],approach:pt(...stance),ceiling:pt(...light)});
    }
    // The room and porch controls share a stance clear of the door arc.
    let porchControl;
    function entry(id,use,label,rect,light,sw,[x,y],stance){
      room(id,use,label,rect,light,sw,stance);
      porchControl={x:X(x),z:Z(y),normal:[0,-1],approach:pt(...stance)};
    }
    function path(...steps){for(const [tag,x,y] of steps)spine.push([tag,...pt(x,y)]);}
    function beds(x,y,u,v,right=false){
      furnish('primary','double-bed-v2',x,y);
      furnish('bedside-left','nightstand-v1',x-1.23,y-.72);
      furnish('bedside-right','nightstand-v1',x+1.23,y-.72);
      furnish('single',right?'single-right-v1':'single-left-v1',u,v);
      furnish('bedside-single','nightstand-v1',u+(right?1.04:-1.04),v-.72);
    }
    function dining(x,y,rotation=0){
      furnish('table','family-table-v1',x,y,rotation);
      for(const i of [-1,1])for(const j of [-1,1]){
        const a=i*.425,b=j*.72;
        furnish('chair-'+(i<0?'left':'right')+(j<0?'-a':'-b'),'dining-chair-v1',
          x+(rotation?b:a),y+(rotation?-a:b),(rotation+(j>0?2:0))%4);
      }
    }
    function lounge(x,y,tvX,tvY,lx,ly,lr,tr){
      const right=x<tvX;
      furnish('sofa','sofa-v2',x,y,right?1:3);
      furnish('coffee','coffee-table-v1',x+(right?1.63:-1.63),y,1);
      furnish('television','tv-console-v1',tvX,tvY,tr??(right?3:1));
      furnish('floor-lamp','floor-lamp-v2',lx,ly,lr);
    }
    function bathroom(tub,wc,sink){
      furnish('tub','bath-v2',...tub);furnish('toilet','toilet-v2',...wc);furnish('sink','sink-v2',...sink);
    }
    function kitchen(counter,fridge,cabinet){
      furnish('kitchen','kitchen-counter-v2',...counter);furnish('fridge','fridge-v1',...fridge);
      if(cabinet)furnish('cupboard','base-cabinet-v1',...cabinet);
    }
    layout({room,entry,wall,path,f:furnish,beds,dining,lounge,bathroom,kitchen});
    const frontSetback=3,side=.38,back=.8;
    const recipe={...shell,id,style,name,kind:'home',category:'small',rooms,lightControls,frontSetback,parking:[],furniture,
      fit:{width:width+2*side,depth:depth+frontSetback+back,side,back},
      porchControl};
    recipe.navigation=interiorPaths(recipe,spine);
    return recipe;
  });
}

function cedar({room,entry,wall,path,f,beds,dining,lounge,bathroom,kitchen}){
  wall('primary-front',.16,4.25,4.42,4.25);wall('primary-side',4.42,.16,4.42,2.64);wall('primary-jamb',4.42,4.06,4.42,4.25);
  wall('single-front',5.99,4.25,9.24,4.25);wall('single-side',5.99,.16,5.99,2.64);wall('single-jamb',5.99,4.06,5.99,4.25);
  wall('bath-side',3.08,4.25,3.08,4.87);wall('bath-jamb',3.08,6.29,3.08,6.45);wall('bath-front',.16,6.45,3.08,6.45);
  room('primary','bedroom','Double bedroom',[0,0,4.42,4.25],[2.18,2.42],[4.335,2.44,-1,0],[3.73,2.94]);
  room('single','bedroom','Single bedroom',[5.99,0,9.4,4.25],[7.54,1.84],[6.075,2.44,1,0],[6.77,2.94]);
  room('hall','hall','Hall',[4.42,0,5.99,4.25],[5.2,2.24],[4.505,2.42,1,0],[5.2,2.8]);
  room('bath','bath','Bathroom',[0,4.25,3.08,6.45],[1.83,5.42],[2.995,4.68,-1,0],[2.47,5.47]);
  room('entry','hall','Entry',[3.08,4.25,5.16,6.45],[4.48,5.50],[4.16,4.335,0,1],[4.38,5.3]);
  entry('living','living','Living room',[0,6.45,5.16,10],[2.42,8.2],[6.02,9.815,0,-1],[6.19,9.815],[5.87,8.28]);
  room('kitchen-dining','kitchen','Kitchen and dining',[5.16,4.25,9.4,10],[7.04,6.67],[6.19,4.335,0,1],[5.19,5.23]);
  beds(2.16,1.18,8.55,1.18);
  f('desk','writing-desk-v1',6.76,.46);f('wardrobe','wardrobe-196-v1',1.29,3.85,2);f('single-robe','wardrobe-152-v1',8.36,3.85,2);
  f('linen','wardrobe-112-v1',5.2,.47);
  bathroom([.58,5.49,1],[1.42,4.69],[2.33,4.64]);
  dining(6.62,5.72);lounge(.64,8.24,3.87,8.45,.86,6.96,1);
  kitchen([8.88,8.65,3],[8.85,7.06,3],[7.49,9.49,2]);
  path(['lobby',5.16,6.85],['cross',5.13,5.46],['hall',5.2,3.32],['primary-door',3.52,3.31],
    ['primary-foot',2.32,2.87],['primary-corner',.9,2.87],['single-door',6.84,3.33],['single-foot',7.34,2.86],
    ['bath-door',3.78,5.54],['bath',2.36,5.55],['sitting',2.96,7.07],['sofa-side',1.53,7.12],
    ['cook',6.15,7.96],['fridge',8.03,7.41],['dining',7.98,6.08]);
}
function sage({room,entry,wall,path,f,beds,dining,lounge,bathroom,kitchen}){
  wall('bath-back',.16,4.44,2.30,4.44);wall('bath-side',2.30,4.44,2.30,5.75);
  wall('bath-jamb',2.30,7.17,2.30,7.38);wall('bath-front',.16,7.38,2.30,7.38);
  wall('single-back',4.02,4.41,7.44,4.41);wall('single-side',4.02,4.41,4.02,6.44);wall('single-jamb',4.02,7.86,4.02,8.1);
  wall('primary-back',3.5,8.1,7.44,8.1);wall('primary-side',3.5,8.1,3.5,10.18);wall('primary-jamb',3.5,11.6,3.5,12.04);
  room('kitchen-dining','kitchen','Kitchen and dining',[0,0,4.02,4.44],[2.62,2.13],[1.57,4.355,0,-1],[1.77,3.66]);
  room('living','living','Living room',[4.02,0,7.6,4.41],[5.64,2.15],[4.36,4.325,0,-1],[4.21,3.45]);
  room('single','bedroom','Single bedroom',[4.02,4.41,7.6,8.1],[5.74,6.31],[4.105,6.2,1,0],[4.82,6.79]);
  room('bath','bath','Bathroom',[0,4.44,2.3,7.38],[1.29,5.94],[2.215,5.55,-1,0],[1.61,6.16]);
  room('passage','hall','Passage',[2.30,4.44,4.02,7.38],[3.16,6.2],[2.385,5.51,1,0],[3.12,5.86]);
  room('landing','hall','Landing',[0,7.38,4.02,8.1],[2.65,7.75],[2.02,7.465,0,1],[2.67,8.23]);
  entry('entry','hall','Entry',[0,8.1,3.5,12.2],[1.8,10.11],[2.43,12.015,0,-1],[2.60,12.015],[2.28,10.48]);
  room('primary','bedroom','Double bedroom',[3.5,8.1,7.6,12.2],[5.36,10.2],[3.585,9.98,1,0],[4.07,10.52]);
  beds(5.33,9.18,6.73,5.56);
  f('desk','writing-desk-v1',4.85,4.81);f('wardrobe','wardrobe-90-v1',7.16,11.54,3);f('single-robe','wardrobe-152-v1',6.47,7.68,2);
  f('linen','wardrobe-152-v1',1.04,7.78,2);f('entry-bench','base-cabinet-v1',.54,9.84,1);
  bathroom([1.15,4.97,0],[.55,6.81,1],[.49,5.98,1]);
  dining(2.89,2.08,1);lounge(6.94,2.05,5.84,4.06,6.97,3.31,3,2);
  kitchen([.51,1.36,1],[.58,3.63,1]);
  path(['entry',2.56,9.03],['turn',2.77,7.82],['hall',3.11,6.54],['bath',1.72,6.38],
    ['landing',2.85,10.35],['bedroom-turn',2.85,10.96],['primary-door',4.05,10.97],['primary-foot',5.49,10.61],['primary-corner',6.67,10.61],
    ['single-turn',3.42,7.09],['single-door',4.97,7.09],['single-foot',5.65,6.95],['rear',3.16,4.07],['kitchen',1.5,3.43],
    ['left-aisle',1.40,1.12],['living',4.63,3.27],['sofa-side',5.94,3.26],['window',4.57,.7]);
}
function clay({room,entry,wall,path,f,beds,dining,lounge,bathroom,kitchen}){
  wall('primary-front',.16,4.11,2.85,4.11);wall('primary-jamb',4.27,4.11,4.53,4.11);
  wall('primary-side',4.53,.16,4.53,4.11);wall('bath-side',7.17,.16,7.17,2.72);
  wall('bath-jamb',4.53,2.72,4.76,2.72);wall('bath-front',6.18,2.72,7.17,2.72);
  wall('single-side',6.52,6.2,6.52,8.4);wall('single-jamb',6.52,6.2,6.74,6.2);wall('single-back',8.16,6.2,10.24,6.2);
  // Both door leaves hide the front wall. Mount the controls on the closet return.
  wall('closet-return',5.39,7.91,6.46,7.91);wall('closet-side',5.45,7.97,5.45,8.34);
  room('primary','bedroom','Double bedroom',[0,0,4.53,4.11],[2.1,2.42],[2.65,4.025,0,-1],[3.30,3.18]);
  room('bath','bath','Bathroom',[4.53,0,7.17,2.72],[5.62,1.54],[6.34,2.635,0,-1],[5.83,2.06]);
  room('kitchen','kitchen','Kitchen',[7.17,0,10.4,2.72],[8.46,1.94],[7.255,2.56,1,0],[8.03,2.25]);
  room('landing','hall','Passage',[4.53,2.72,7.17,4.11],[5.82,3.56],[6.56,2.805,0,1],[6.17,4.01]);
  room('living','living','Living room',[0,4.11,3.44,10.4],[1.88,7.39],[2.54,4.195,0,1],[2.73,5.10]);
  entry('entry','hall','Entry',[3.44,4.11,6.52,8.5],[4.82,6.83],[5.51,7.825,0,-1],[5.68,7.825],[4.44,6.78]);
  room('dining','kitchen','Dining',[7.17,2.72,10.4,4.11],[8.49,3.66],[9.75,6.115,0,-1],[9.73,5.24]);
  room('table','kitchen','Dining table',[6.52,4.11,10.4,6.2],[8.41,4.78],[6.435,6.65,-1,0],[5.67,5.91]);
  room('single','bedroom','Single bedroom',[6.52,6.2,10.4,10.4],[8.52,8.44],[6.605,6.55,1,0],[7.47,7.11]);
  beds(2.07,1.18,9.45,7.4);
  f('desk','writing-desk-v1',6.94,9.48,1);f('wardrobe','wardrobe-196-v1',1.27,3.72,2);f('single-robe','wardrobe-112-v1',9.93,9.50,3);
  f('coat','wardrobe-112-v1',6.12,7.25,3);
  bathroom([6.68,1.34,3],[5.92,.55],[5.1,.51]);
  dining(8.32,4.7);lounge(.72,7.25,3.44,6.27,.67,9.06,1);
  kitchen([9.9,1.68,3],[7.68,.60,0],[8.815,.53,0]);
  path(['hall',4.69,5.14],['primary-door',3.52,4.72],['primary-foot',3.52,2.83],['primary-corner',.86,2.83],
    ['bath-door',5.49,3.76],['bath',5.51,1.83],['dining',6.80,4.69],['corner',7.07,3.28],['cook',7.84,3.26],['kitchen',8.37,2.19],['aisle',9.08,3.255],['east',9.68,3.53],['east-turn',9.68,4.00],
    ['single-turn',6.88,5.58],['single-door',7.21,5.82],['single-in',7.21,6.8],['single',7.54,7.65],['single-foot',8.48,9.07],
    ['sitting',1.71,5.41],['sofa-side',1.6,6.44],['coffee',1.58,8.55],['front-window',2.52,9.55]);
}
function twin({room,entry,wall,path,f,beds,dining,lounge,bathroom,kitchen}){
  wall('bedroom-divider',.16,4.18,4.42,4.18);wall('primary-side',4.42,.16,4.42,2.68);
  wall('primary-jamb',4.42,4.10,4.42,4.18);wall('bath-side',7.4,.16,7.4,2.68);
  wall('bath-jamb',4.42,2.68,4.69,2.68);wall('bath-front',6.11,2.68,7.4,2.68);
  wall('single-side',3.8,5.87,3.8,7.52);wall('single-jamb',3.8,4.18,3.8,4.45);wall('living-side',5.6,5.21,5.6,7.52);
  room('primary','bedroom','Double bedroom',[0,0,4.42,4.18],[2.1,2.4],[4.335,2.46,-1,0],[3.64,2.98]);
  room('bath','bath','Bathroom',[4.42,0,7.4,2.68],[5.59,1.55],[6.30,2.595,0,-1],[5.75,1.86]);
  room('kitchen','kitchen','Kitchen',[7.4,0,11.2,2.68],[9.23,1.92],[7.485,2.41,1,0],[8.27,2.17]);
  room('passage','hall','Passage',[4.42,2.68,5.60,4.18],[5.04,3.47],[4.61,2.765,0,1],[5.03,3.58]);
  room('single','bedroom','Single bedroom',[0,4.18,3.8,8.6],[2.28,6.17],[3.715,6.1,-1,0],[2.93,5.73]);
  entry('entry','hall','Entry',[3.8,4.18,5.6,7.68],[4.72,6.09],[5.515,6.84,-1,0],[5.43,7.495],[5.14,5.96]);
  room('dining','kitchen','Dining',[5.6,2.68,11.2,5.05],[8.63,4.50],[6.36,2.765,0,1],[6.11,3.58]);
  room('living','living','Living room',[5.6,5.05,11.2,8.6],[8.46,6.82],[5.685,5.43,1,0],[6.56,5.17]);
  beds(2.1,1.18,.97,5.34,true);
  f('desk','writing-desk-v1',3.39,6.99,3);f('wardrobe','wardrobe-196-v1',1.28,3.77,2);f('single-robe','wardrobe-112-v1',.48,7.56,1);
  bathroom([6.9,1.33,3],[5.98,.56],[5.14,.49]);
  dining(8.63,4.50);lounge(10.47,6.84,5.96,6.64,10.87,5.27,3);
  kitchen([10.7,1.96,3],[7.94,.59,0],[9.43,.54,0]);
  path(['entry',4.7,4.97],['hall',5.08,3.47],['primary-door',3.57,3.36],['primary-foot',2.56,2.87],['primary-corner',.84,2.87],
    ['bath',5.51,1.76],['single',2.81,5.23],['single-foot',1.76,6.94],['dining',6.26,4.08],
    ['living',7.06,5.87],['cook',7.30,3.20],['passage',7.94,3.105],['kitchen',8.72,2.22],['window',9.75,2.96],
    ['sofa-side',9.58,5.87],['sofa-front',9.52,7.73],['east-turn',9.92,3.02],['east',9.93,3.58],['table-side',10.05,4.49]);
}
