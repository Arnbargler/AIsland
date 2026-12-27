import {compileBackyard} from './backyards.js';
import {SMALL_HOUSES,smallHouseRecipes} from './small-houses.js';
import {MEDIUM_HOUSES,mediumHouseRecipes} from './medium-houses.js';
export {SMALL_HOUSES,MEDIUM_HOUSES};
import {roadPath} from './road-path.js';
import {oriented,fits} from './planar.js';
import {FLOOR_THICKNESS} from './surface-relief.js';
import {BUNGALOW_RECIPE,COTTAGE_RECIPE,MAX_TEST_HOMES,houseRecipe} from './houses.js';
export {BUNGALOW_RECIPE,COTTAGE_RECIPE,MAX_TEST_HOMES};
import {compileFurniture,rectFor,rectangleFits,rectanglesOverlap} from './furniture.js';
import {DOOR_HALF_DEPTH} from './doors.js';
import {compileWindows,assignHomeCoverings} from './windows.js';
import {compileHomeFinishes} from './home-finishes.js';
import {compileLighting} from './lighting.js';
// Renderer-independent, original modular building kit. Local X is across
// frontage, local +Z faces the street. Origin is the at-grade doorway plane.
const fail=m=>{throw Error('Invalid building: '+m);};
export const MAX_TEST_SHOPS=100;
export const LEGACY_SHOP_RECIPE='main-street-shop-v1';
export const SHOP_RECIPE='main-street-shop-v2';
export const BUILDING_MATERIALS=Object.freeze({
  'wall-brick':0x97513d,'cream-stone':0xd5bd96,'shop-green':0x284a42,'glass':0x49616a,
  'shop-floor':0xa49d8d,'roof':0x555655,'grocer-sign':0x294b3e,'house-siding':0xddd0af,'house-trim':0xe5dfce,'interior-wall':0xe1d8c5
});
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
function mainStreet(furnished=false){
  const depth=furnished?10.5:12;
  const parts=[];
  const box=(id,material,x0,y0,z0,x1,y1,z1,solid=false,roof=false)=>{
    parts.push({id,kind:'box',material,minX:x0,minY:y0,minZ:z0,maxX:x1,maxY:y1,maxZ:z1,solid,roof});
  };
  const wall=(id,x0,y0,x1,y1)=>box(id,'wall-brick',x0,y0,-.40,x1,y1,-.18,y0<1.75);
  // Standard wall units; the storefront openings are assembled, not painted
  // across solid wall. Glass retains its solid collision box; render it as a pane.
  box('floor','shop-floor',-4,0,-depth,4,FLOOR_THICKNESS,0);
  box('left-wall','wall-brick',-4,0,-depth,-3.78,3.3,-.40,true);
  box('right-wall','wall-brick',3.78,0,-depth,4,3.3,-.40,true);
  box('back-wall','wall-brick',-3.78,0,-depth,3.78,3.3,-depth+.22,true);
  for(const [name,a,b] of [['left',-4,-3.3],['left-inner',-1.15,-.85],['right-inner',.85,1.15],['right',3.3,4]])wall(name+'-pier',a,0,b,3.3);
  for(const [name,a,b] of [['left',-3.3,-1.15],['right',1.15,3.3]]){
    wall(name+'-sill-wall',a,0,b,.65);wall(name+'-header-wall',a,2.45,b,3.3);
    box(name+'-pane','glass',a,.65,-.25,b,2.45,-.19,true);
    for(const [suffix,x0,x1] of [['outer',a,a+.09],['inner',b-.09,b]])box(name+'-frame-'+suffix,'shop-green',x0,.65,-.19,x1,2.45,-.08,true);
    for(const [suffix,y0,y1] of [['sill',.65,.74],['head',2.36,2.45]])box(name+'-frame-'+suffix,'shop-green',a+.09,y0,-.19,b-.09,y1,-.08,true);
    box(name+'-stone-sill','cream-stone',a-.02,.56,-.18,b+.02,.65,0,true);
  }
  // The frame stays outside the clear 1.70 m opening. Moving door leaves
  // are separate from the static wall and furniture collision index.
  wall('door-header',-.85,2.45,.85,3.3);
  box('door-left-frame','shop-green',-.95,0,-.19,-.85,2.45,0,true);
  box('door-right-frame','shop-green',.85,0,-.19,.95,2.45,0,true);
  box('door-top-frame','shop-green',-.85,2.36,-.19,.85,2.45,0);
  for(const [name,a,b] of [['left',-4,-3.67],['right',3.67,4]]){
    box(name+'-stone-pilaster','cream-stone',a,.16,-.18,b,3.21,0,true);
    box(name+'-stone-plinth','cream-stone',a,0,-.18,b,.16,0,true);
  }
  box('front-lintel','cream-stone',-3.67,2.45,-.18,3.67,2.57,0);
  box('sign-backing','cream-stone',-2.4,2.58,-.18,2.4,3.23,-.012);
  parts.push({id:'sign-face',kind:'sign',material:'grocer-sign',minX:-2.35,maxX:2.35,minY:2.61,maxY:3.21,minZ:-.011,maxZ:-.011,solid:false,roof:false});
  box('roof-slab','roof',-4,3.3,-depth,4,3.43,0,false,true);
  box('front-roof-trim','cream-stone',-4,3.22,-.18,4,3.3,0,false,true);
  return {id:furnished?SHOP_RECIPE:LEGACY_SHOP_RECIPE,width:8,depth,height:3.43,door:{x:0,leaves:2,clearWidth:1.7,clearHeight:2.36},
    // The square end pockets overlap. The 1.6 m corridor has .05 m
    // clearance beyond the agent radius on either side of the aperture.
    frontSetback:furnished?5.5:2,
    parking:furnished?[
      {id:'left',minX:-4.1,maxX:-1.2,minZ:.15,maxZ:5.35},
      {id:'right',minX:1.2,maxX:4.1,minZ:.15,maxZ:5.35}
    ]:[],
    navigation:furnished?{
      outside:1.15,inside:-2,back:-8.3,portalWidth:1.6,
      nodes:[
        {id:'inside',x:0,z:-2},{id:'mid-a',x:0,z:-4.2},{id:'worker-access',x:0,z:-4.9},{id:'mid-b',x:0,z:-6.4},{id:'room',x:0,z:-8.3},
        {id:'left-a',x:-1.2,z:-2},{id:'left-b',x:-1.2,z:-4.2},{id:'left-c',x:-1.2,z:-6.4},{id:'right-a',x:1.2,z:-6.4},
        {id:'worker-turn',x:2.9,z:-4.9},{id:'worker',x:2.9,z:-2.95},
        {id:'cold-left',x:-1.45,z:-8.3},{id:'cold-right',x:1.45,z:-8.3}
      ],
      links:[
        ['inside','mid-a',2.2],['mid-a','worker-access',2.2],['worker-access','mid-b',2.2],['mid-b','room',1.6],
        ['inside','left-a',1.6],['mid-a','left-b',1.6],['mid-b','left-c',1.6],['mid-b','right-a',1.6],
        ['worker-access','worker-turn',1.6],['worker-turn','worker',1.6],['room','cold-left',1.6],['room','cold-right',1.6]
      ]
    }:{outside:1.15,inside:-3.95,back:-8.2,portalWidth:1.6,roomWidth:6.8},
    furniture:furnished?[
      {id:'apples',model:'produce-bin-v1',x:-2.7,z:-2,rotation:1,stock:'produce-apples'},
      {id:'oranges',model:'produce-bin-v1',x:-2.7,z:-4.2,rotation:1,stock:'produce-oranges'},
      {id:'greens',model:'produce-bin-v1',x:-2.7,z:-6.4,rotation:1,stock:'produce-greens'},
      {id:'carrots',model:'produce-bin-v1',x:2.8,z:-6.6,rotation:3,stock:'produce-carrots'},
      {id:'checkout',model:'checkout-v1',x:1.65,z:-2.95,rotation:3},
      {id:'cold-a',model:'cold-case-v1',x:-1.45,z:-9.65,rotation:0},
      {id:'cold-b',model:'cold-case-v1',x:1.45,z:-9.65,rotation:0}
    ]:[],parts};
}
export const BUILDING_CATALOG=freeze({...Object.fromEntries([...smallHouseRecipes(),...mediumHouseRecipes()].map(r=>[r.id,r])),[LEGACY_SHOP_RECIPE]:mainStreet(),[SHOP_RECIPE]:mainStreet(true),[BUNGALOW_RECIPE]:houseRecipe(BUNGALOW_RECIPE),[COTTAGE_RECIPE]:houseRecipe(COTTAGE_RECIPE)});
export const transformPoint=(b,x,z)=>({x:b.origin.x+b.right.x*x+b.front.x*z,z:b.origin.z+b.right.z*x+b.front.z*z});
function worldRect(b,p){return oriented(b.origin,b.right,b.front,p);}
// Authored placements are catalogue IDs on authored lots. Generated and
// manually authored placements compile identically, no renderer dependency.
export function compileBuildings(placements,lots,ids,seed=42){
  if(!Array.isArray(placements)||placements.length>MAX_TEST_SHOPS+MAX_TEST_HOMES)fail('placement count');
  const byLot=new Map(lots.map(l=>[l.id,l])),used=new Set(),out=[];let homes=0,shops=0;
  for(const p of placements){
    if(!p||(Object.keys(p).some(k=>!['id','lot','recipe','furniture','appearance'].includes(k))||!['id','lot','recipe'].every(k=>Object.hasOwn(p,k)))||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||ids.has(p.id)||
       !Object.hasOwn(BUILDING_CATALOG,p.recipe)||!byLot.has(p.lot)||used.has(p.lot))fail('placement/lot/recipe '+p?.id);
    ids.add(p.id);used.add(p.lot);
    const lot=byLot.get(p.lot),recipe=BUILDING_CATALOG[p.recipe];
    if(recipe.kind==='home'?++homes>MAX_TEST_HOMES:++shops>MAX_TEST_SHOPS)fail('placement count by type');
    const dx=lot.sidewalkPort.x-lot.entrance.x,dz=lot.sidewalkPort.z-lot.entrance.z;
    const front=lot.frame?.front??{x:Math.sign(dx),z:Math.sign(dz)},right={x:front.z,z:-front.x};
    const b={id:p.id,lot:p.lot,recipe:p.recipe,kind:recipe.kind??'shop',origin:{x:lot.entrance.x-front.x*(recipe.frontSetback-2),z:lot.entrance.z-front.z*(recipe.frontSetback-2)},front,right,parts:recipe.parts};
    if(recipe.style)b.style=recipe.style;
    const offset=recipe.offsetX??0;
    if(offset){
      b.offsetX=offset;
      b.origin.x+=right.x*offset;b.origin.z+=right.z*offset;
    }
    if(recipe.storeys)b.storeys=recipe.storeys;
    if(recipe.stairs)b.stairs={...recipe.stairs,origin:b.origin,front,right};
    b.bounds=worldRect(b,{minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0});
    // House-specific clearance, not the legacy shop's fixed 2m inset.
    if(recipe.fit){
      const w=lot.frame?.width??(Math.abs(right.x)*(lot.bounds.maxX-lot.bounds.minX)+Math.abs(right.z)*(lot.bounds.maxZ-lot.bounds.minZ));
      const d=lot.frame?.depth??(Math.abs(front.x)*(lot.bounds.maxX-lot.bounds.minX)+Math.abs(front.z)*(lot.bounds.maxZ-lot.bounds.minZ));
      if(w<recipe.fit.width-1e-6||d<recipe.fit.depth-1e-6)fail('home lot too small '+p.id);
      if(recipe.yard)b.yard=compileBackyard(b,recipe,d,seed);
      lot.footprint=worldRect(b,{minX:-w/2+recipe.fit.side-offset,maxX:w/2-recipe.fit.side-offset,minZ:-(d-recipe.frontSetback-recipe.fit.back),maxZ:0});
    }
    if(!fits(b.bounds,lot.footprint))fail('shell outside lot footprint '+p.id);
    b.windows=compileWindows(b,recipe.depth,seed);
    if(b.kind==='home'){
      b.rooms=recipe.rooms;
      const finishes=compileHomeFinishes(b,seed,Object.hasOwn(p,'appearance')?p.appearance:{});
      b.appearance=finishes.appearance;b.windows=finishes.windows;
    }else if(Object.hasOwn(p,'appearance'))fail('appearance currently supported for homes only');
    b.walls=[];
    for(const part of recipe.parts){
      if(!fits(worldRect(b,part),lot.footprint))fail('part outside lot '+part.id);
      if(part.solid)b.walls.push({...worldRect(b,part),...(part.level?{level:part.level}:{}),id:b.id+':'+part.id});
    }
    b.furniture=compileFurniture(Object.hasOwn(p,'furniture')?p.furniture:recipe.furniture,b,seed);
    b.slots=b.furniture.flatMap(f=>f.slots);
    for(const f of b.furniture)b.walls.push({...f.bounds,...(f.level?{level:f.level}:{}),id:f.id});
    b.parking=recipe.parking.map(s=>{
      const bounds=rectFor(b,s);
      if(!rectangleFits(bounds,lot.bounds)||(s.garage?!rectangleFits(bounds,b.bounds):rectanglesOverlap(bounds,b.bounds)))fail('parking outside lot '+s.id);
      return {id:b.id+':parking:'+s.id,bounds,center:transformPoint(b,(s.minX+s.maxX)/2,(s.minZ+s.maxZ)/2),
        front:{x:-b.front.x,z:-b.front.z},local:s,setback:recipe.frontSetback};
    });
    const n=recipe.navigation;
    // Every recipe supplies its exterior opening. Reuse the same threshold
    // for the leaves, access sensors, sidewalk spur and navigation portal.
    const {x:doorX,z:doorZ=0,clearWidth:width,clearHeight:height,leaves=1,jambDepth=0}=recipe.door;
    if(![1,2].includes(leaves)||![doorX,doorZ,width,height,jambDepth].every(Number.isFinite)||jambDepth<0||width+1e-6<n.portalWidth+2*DOOR_HALF_DEPTH||height<1.8)fail('invalid entrance '+p.id);
    b.door={id:b.id+':front',center:transformPoint(b,doorX,doorZ),width,height,leaves,jambDepth};
    if(recipe.rearDoor){
      const {x,z,clearWidth:width,clearHeight:height,jambDepth=0,leaves=1}=recipe.rearDoor;
      if(!b.yard||![x,z,width,height,jambDepth].every(Number.isFinite)||height<1.8||
          width<.9||jambDepth<0||z!==-recipe.depth||Math.abs(x)+width/2>b.yard.width/2)fail('invalid rear entrance '+p.id);
      b.rearDoor={id:b.id+':rear',center:transformPoint(b,x,z),width,height,jambDepth,leaves};
    }
    b.navigation={outside:transformPoint(b,doorX,n.outside),inside:transformPoint(b,doorX,n.inside),back:transformPoint(b,doorX,n.back),
      ...(recipe.style?{threshold:b.door.center,doorX:doorX+offset,setback:recipe.frontSetback}:{}),
      portalWidth:n.portalWidth,...(n.nodes?{nodes:n.nodes.map(p=>({id:p.id,...(p.level?{level:p.level}:{}),...transformPoint(b,p.x,p.z)})),links:n.links}:{roomWidth:n.roomWidth})};
    b.lighting=compileLighting(b,recipe);
    if(b.kind==='home')assignHomeCoverings(b,seed);
    out.push(b);
  }
  return out.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function selectShopPlacements(streets,count,profile,roadFrames){
  if(!Number.isInteger(count)||count<0||count>MAX_TEST_SHOPS)fail('shop count');
  if(!count)return [];
  const nodes=new Map(streets.nodes.map(n=>[n.id,n])),roads=new Map(streets.edges.map(e=>[e.id,e]));
  const candidates=streets.lots.filter(l=>l.width>=12&&l.depth>=18).map(l=>{
    const e=roads.get(l.road),a=nodes.get(e.a),b=nodes.get(e.b),length=Math.hypot(b.x-a.x,b.z-a.z),s=l.start+l.width/2;
    const p=e.curve&&profile?(roadFrames?.get(e.id)??roadPath(e,a,b,profile)).at(s):{x:a.x+(b.x-a.x)*s/length,z:a.z+(b.z-a.z)*s/length};
    return {l,d:Math.hypot(p.x,p.z),small:l.width===12&&l.depth===18};
  }).sort((a,b)=>Number(b.small)-Number(a.small)||a.d-b.d||(a.l.id<b.l.id?-1:a.l.id>b.l.id?1:0));
  if(candidates.length<count)fail('not enough compatible lots; reduce test shops or enlarge map');
  return candidates.slice(0,count).map(({l})=>({id:'shop-'+l.id,lot:l.id,recipe:SHOP_RECIPE,furniture:BUILDING_CATALOG[SHOP_RECIPE].furniture.map(p=>({...p}))}));
}

// Separate shuffle bags keep each category balanced. Prepare the whole draw
// before selecting lots so narrow designs don't use up the only wide plots.
export function selectHomePlacements(streets,count,occupied=[],profile,roadFrames,random,mediumCount=0,extraWidth){
  const total=count+mediumCount;
  if(!Number.isInteger(count)||!Number.isInteger(mediumCount)||count<0||mediumCount<0||total>MAX_TEST_HOMES)fail('home count');
  if(!total)return [];
  const reserved=new Set(occupied.map(p=>p.lot)),nodes=new Map(streets.nodes.map(n=>[n.id,n])),roads=new Map(streets.edges.map(e=>[e.id,e]));
  const fitsLot=({l,width},r)=>width>=r.fit.width&&l.depth>=r.fit.depth;
  const candidates=streets.lots.filter(l=>!reserved.has(l.id)).map(l=>{
    const e=roads.get(l.road),a=nodes.get(e.a),b=nodes.get(e.b),length=Math.hypot(b.x-a.x,b.z-a.z),s=l.start+l.width/2;
    const p=e.curve&&profile?(roadFrames?.get(e.id)??roadPath(e,a,b,profile)).at(s):{x:a.x+(b.x-a.x)*s/length,z:a.z+(b.z-a.z)*s/length};
    return {l,d:Math.hypot(p.x,p.z),width:extraWidth?.get(l.id)??l.width};
  }).sort((a,b)=>a.d-b.d||(a.l.id<b.l.id?-1:a.l.id>b.l.id?1:0));
  const shortage=()=>fail('not enough compatible lots; reduce test homes or enlarge map');
  if(candidates.length<total)shortage();
  function category(designs){
    const choices=designs.map(({id})=>BUILDING_CATALOG[id]).map(recipe=>({recipe,supply:candidates.filter(l=>fitsLot(l,recipe)).length}));
    const pool=[];
    return ()=>{
      if(!pool.length)pool.push(...choices.filter(c=>c.supply>0));
      if(!pool.length)shortage();
      const [pick]=pool.splice(Math.floor(random()*pool.length),1);
      pick.supply--;
      return pick.recipe;
    };
  }
  const small=category(SMALL_HOUSES),medium=category(MEDIUM_HOUSES),draws=[];
  for(let i=0;i<total;i++){
    // Mix both sizes through the town rather than surrounding one with the other.
    const pick=Math.round((i+1)*mediumCount/total)>Math.round(i*mediumCount/total)?medium:small;
    draws.push({rank:i,recipe:pick()});
  }
  // Assign wide plans first, starting at their seeded distance rank. A
  // wider plot can always host a narrower plan on generated 18 m deep lots.
  const placements=[];
  for(const {rank,recipe} of draws.sort((a,b)=>b.recipe.fit.width-a.recipe.fit.width)){
    const available=c=>!c.used&&fitsLot(c,recipe);
    const choice=candidates.find((c,i)=>i>=rank&&available(c))??candidates.find(available);
    if(!choice)shortage();
    choice.used=true;
    const l=choice.l,width=Math.min(choice.width,Math.ceil(Math.max(recipe.fit.width,recipe.width+2)));
    l.start+=(l.width-width)/2;l.width=width;
    // Reuse the depth already cleared by the lot placer. A side parking
    // bay is outside the garden, which follows the offset facade instead.
    l.depth=Math.min(l.depth,recipe.yard?recipe.frontSetback+2*recipe.depth:Math.ceil(recipe.fit.depth+1));
    placements[rank]={id:'home-'+l.id,lot:l.id,recipe:recipe.id,furniture:recipe.furniture.map(p=>({...p}))};
  }
  return placements;
}
