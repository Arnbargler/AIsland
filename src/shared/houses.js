import {FLOOR_THICKNESS} from './surface-relief.js';
// Original residential recipes. Both share one floor plan and the same
// independently placed furniture models; only exterior finishes/roof differ.
import {HOME_ROOMS} from './home-interiors.js';
export const BUNGALOW_RECIPE='brick-bungalow-v1',COTTAGE_RECIPE='cape-cod-v1';
export const MAX_TEST_HOMES=500;
export const HOME_FIT=Object.freeze({side:1,back:.75,width:10,depth:16.75});
export const HOME_RECIPES=[BUNGALOW_RECIPE,COTTAGE_RECIPE];
export function houseRecipe(id){
  const cottage=id===COTTAGE_RECIPE,parts=[],width=8,depth=10.5,h=2.85;
  const exterior=cottage?'house-siding':'wall-brick',trim='house-trim';
  const box=(id,material,minX,minY,minZ,maxX,maxY,maxZ,solid=false,roof=false)=>parts.push({id,kind:'box',material,minX,minY,minZ,maxX,maxY,maxZ,solid,roof});
  // Shared modular wall panel with real glazed opening. Local plane is
  // rotated to each face; solid glazing retains the wall collision envelope.
  const panel=(name,side,start,end,windows,door=false)=>{
    const put=(suffix,mat,a,y,b,Y,inner=.22,outer=0,solid=true,finishRole,windowPart)=>{
      // Recess opaque wall face so thin trim/shutters never fight it.
      if(mat===exterior&&outer===0)outer=.045;
      let p;
      if(side==='front')p=[a,y,-inner,b,Y,-outer];
      else if(side==='back')p=[a,y,-depth+outer,b,Y,-depth+inner];
      else if(side==='left')p=[-4+outer,y,a,-4+inner,Y,b];
      else p=[4-inner,y,a,4-outer,Y,b];
      box(name+'-'+suffix,mat,...p,solid);
      if(mat===exterior)parts.at(-1).wallSide=side;
      if(finishRole)Object.assign(parts.at(-1),{finishRole,...(windowPart?{windowPart}:{})});
    };
    const openings=[...windows.map(([a,b])=>({a,b,window:true})),...(door?[{a:-.85,b:.85,window:false}]:[])].sort((a,b)=>a.a-b.a);
    let cursor=start;
    for(const [i,o] of openings.entries()){
      if(o.a>cursor)put('pier-'+i,exterior,cursor,0,o.a,h);
      if(o.window){
        put('sill-'+i,exterior,o.a,0,o.b,.85);parts.at(-1).insideSill=name+'-glass-'+i;put('header-'+i,exterior,o.a,2.05,o.b,h);
        put('glass-'+i,'glass',o.a,.85,o.b,2.05,.11,.06);
        const windowPart=name+'-glass-'+i;
        for(const [tag,a,b] of [['l',o.a,o.a+.075],['r',o.b-.075,o.b],['m',(o.a+o.b)/2-.025,(o.a+o.b)/2+.025]])put('frame-'+i+tag,trim,a,.85,b,2.05,.07,0,true,'frame',windowPart);
        put('frame-'+i+'top',trim,o.a,1.975,o.b,2.05,.07,0,true,'frame',windowPart);
        put('frame-'+i+'bottom',trim,o.a,.85,o.b,.925,.07,0,true,'frame',windowPart);
        if(cottage&&side==='front'){
          put('shutter-'+i+'l','shop-green',o.a-.24,.85,o.a,2.05,.035,0,false,'shutter',windowPart);
          put('shutter-'+i+'r','shop-green',o.b,.85,o.b+.24,2.05,.035,0,false,'shutter',windowPart);
        }
      }else{
        put('door-header',exterior,o.a,2.36,o.b,h,.22,0,false);
        put('door-head',trim,o.a,2.28,o.b,2.36,.08,0,false,'door');
        put('door-jamb-l',trim,o.a-.08,0,o.a,2.36,.08,0,true,'door');
        put('door-jamb-r',trim,o.b,0,o.b+.08,2.36,.08,0,true,'door');
      }
      cursor=o.b;
    }
    if(cursor<end)put('last-pier',exterior,cursor,0,end,h);
  };
  box('floor','shop-floor',-4,0,-depth,4,FLOOR_THICKNESS,0);
  panel('front','front',-4,4,[[-3.45,-1.4],[1.4,3.45]],true);
  panel('rear','back',-4,4,[[-3.35,-1.7],[1.7,3.35]]);
  panel('left','left',-depth+.22,-.22,[[-9.7,-8.1],[-2.5,-.95]]);
  panel('right','right',-depth+.22,-.22,[[-9.7,-8.1],[-5.6,-4.5],[-2.5,-.95]]);
  // Shared partition modules; doors remain open at grade. All interior
  // walls stop at explicitly authored apertures, never fake doors.
  const partition=(id,x0,z0,x1,z1)=>box(id,'interior-wall',x0,0,z0,x1,h,z1,true);
  for(const [side,x0,x1] of [['left',-1.12,-.96],['right',.96,1.12]]){
    const ranges=side==='left'?[[-10.28,-8.3],[-6.6,-5.3],[-3.6,-3.0]]:[[-10.28,-8.3],[-6.6,-6.2]];
    ranges.forEach(([a,b],i)=>partition(side+'-partition-'+i,x0,a,x1,b));
  }
  partition('bath-front',-3.78,-3.12,-1.12,-2.96);
  partition('bath-back',-3.78,-6.28,-1.12,-6.12);
  partition('bed-right-front',1.12,-6.28,3.78,-6.12);
  // Two simple roof slopes and two end triangles; no attic/storey.
  const axis=cottage?'x':'z',rise=cottage?2.05:1.35;
  parts.push({id:'roof',kind:'gable',axis,material:'roof',minX:-4,maxX:4,minY:h,maxY:h+rise,minZ:-depth,maxZ:0,solid:false,roof:true});
  for(const end of [-1,1])parts.push({id:'gable-'+end,kind:'gable-end',axis,end,material:exterior,minX:-4,maxX:4,minY:h,maxY:h+rise,minZ:-depth,maxZ:0,solid:false,roof:true});
  const nodes=[
    // Turn toward the sofa or kitchen only after clearing the inward leaves.
    ['inside',0,-1.96],['living-turn',-1.9,-1.96],['kitchen-turn',1.9,-1.96],
    ['living',-1.9,-1.55],['kitchen',1.9,-1.55],
    ['dining-hall',0,-4],['dining',2.15,-4],['bath-hall',0,-4.45],['bath',-2.15,-4.45],
    ['bed-hall',0,-7.45],['bed-left',-2.5,-7.45],['bed-right',2.5,-7.45]
  ].map(([id,x,z])=>({id,x,z}));
  const links=[['inside','living-turn'],['living-turn','living'],['inside','kitchen-turn'],['kitchen-turn','kitchen'],['inside','dining-hall'],['dining-hall','dining'],['dining-hall','bath-hall'],['bath-hall','bath'],['bath-hall','bed-hall'],['bed-hall','bed-left'],['bed-hall','bed-right']].map(([a,b])=>[a,b,1.6]);
  // Plate centres sit 25 mm proud of the finished wall. Approach points
  // stay on the compiled pedestrian graph in both house orientations.
  const lightControls=[
    {room:'hall',label:'Hall',x:-1.01,z:-.245,approach:[0,-1.15]},
    {room:'living',label:'Living room',x:-1.24,z:-.245,approach:[-1.50,-1.55]},
    {room:'kitchen-dining',label:'Kitchen and dining',x:1.24,z:-.245,approach:[1.50,-1.55]},
    {room:'bath',label:'Bathroom',x:-1.35,z:-3.145,approach:[-1.45,-4.45]},
    {room:'bed-left',label:'Left bedroom',x:-1.35,z:-6.305,approach:[-1.45,-7.45]},
    {room:'bed-right',label:'Right bedroom',x:1.35,z:-6.305,approach:[1.45,-7.45]}
  ];
  return {id,kind:'home',rooms:HOME_ROOMS,lightControls,width,depth,height:h+rise,fit:HOME_FIT,frontSetback:5.5,door:{x:0,leaves:2,jambDepth:.22,clearWidth:1.7,clearHeight:2.28},
    parking:[{id:'driveway',minX:1.2,maxX:4.1,minZ:.15,maxZ:5.35}],
    navigation:{outside:1.15,inside:-1.96,back:-7.45,portalWidth:1.6,nodes,links},
    furniture:[
      {id:'bed-left',model:'bed-v1',x:-2.5,z:-9.3,rotation:0},
      {id:'bed-right',model:'bed-v1',x:2.5,z:-9.3,rotation:0},
      {id:'nightstand',model:'nightstand-v1',x:-1.43,z:-8.48,rotation:0},
      {id:'reading-desk',model:'reading-desk-v1',x:1.43,z:-8.8,rotation:1},
      {id:'floor-lamp',model:'floor-lamp-v1',x:-2.52,z:-.51,rotation:0},
      {id:'sofa',model:'sofa-v1',x:-3.37,z:-1.55,rotation:1},
      {id:'kitchen',model:'kitchen-counter-v1',x:3.35,z:-1.55,rotation:3},
      {id:'fridge',model:'fridge-v1',x:3.4,z:-3.55,rotation:3},
      {id:'table',model:'dining-table-v1',x:2.15,z:-5.35,rotation:0},
      {id:'chair-left',model:'dining-chair-v1',x:1.12,z:-5.35,rotation:1},
      {id:'chair-right',model:'dining-chair-v1',x:3.18,z:-5.35,rotation:3},
      {id:'tub',model:'bath-v1',x:-3.4,z:-4.45,rotation:1},
      {id:'sink',model:'sink-v1',x:-2.4,z:-3.39,rotation:2},
      {id:'toilet',model:'toilet-v1',x:-1.55,z:-5.75,rotation:0}
    ],parts};
}
