import {compileBackyard} from './backyards.js';
import {SMALL_HOUSES,smallHouseRecipes} from './small-houses.js';
import {MEDIUM_HOUSES,mediumHouseRecipes} from './medium-houses.js';
import {SMALL_APARTMENTS,smallApartmentRecipes} from './small-apartments.js';
import {MEDIUM_APARTMENTS} from './medium-apartments.js';
export {SMALL_HOUSES,MEDIUM_HOUSES,SMALL_APARTMENTS,MEDIUM_APARTMENTS};
import {roadPath} from './road-path.js';
import {oriented,fits} from './planar.js';
import {SMALL_SHOPS,MEDIUM_SHOPS,smallShopRecipes} from './small-shops.js';
import {SHOP_MATERIALS} from './shop-shells.js';
export {SMALL_SHOPS,MEDIUM_SHOPS};
import {BUNGALOW_RECIPE,COTTAGE_RECIPE,MAX_TEST_HOMES,houseRecipe} from './houses.js';
export {BUNGALOW_RECIPE,COTTAGE_RECIPE,MAX_TEST_HOMES};
import {compileFurniture,rectFor,rectangleFits,rectanglesOverlap} from './furniture.js';
import {DOOR_HALF_DEPTH} from './doors.js';
import {compileWindows} from './windows.js';
import {compileHomeFinishes} from './home-finishes.js';
import {compileLighting} from './lighting.js';
// Renderer-independent, original modular building kit. Local X is across
// frontage, local +Z faces the street. Origin is the centre of the front wall at grade.
const fail=m=>{throw Error('Invalid building: '+m);};
export const MAX_TEST_SHOPS=100,MAX_TEST_MEDIUM_SHOPS=50,MAX_TEST_SMALL_APARTMENTS=100,MAX_TEST_MEDIUM_APARTMENTS=50;
export const BUILDING_MATERIALS=Object.freeze({
  'wall-brick':0x97513d,'cream-stone':0xd5bd96,'shop-green':0x284a42,'glass':0x49616a,
  'shop-floor':0xa49d8d,'roof':0x555655,...SHOP_MATERIALS,'house-siding':0xddd0af,'house-trim':0xe5dfce,'interior-wall':0xe1d8c5
});
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
export const BUILDING_CATALOG=freeze({...Object.fromEntries([...smallHouseRecipes(),...mediumHouseRecipes(),...smallApartmentRecipes(),...MEDIUM_APARTMENTS,...smallShopRecipes()].map(r=>[r.id,r])),[BUNGALOW_RECIPE]:houseRecipe(BUNGALOW_RECIPE),[COTTAGE_RECIPE]:houseRecipe(COTTAGE_RECIPE)});
export const transformPoint=(b,x,z)=>({x:b.origin.x+b.right.x*x+b.front.x*z,z:b.origin.z+b.right.z*x+b.front.z*z});
function worldRect(b,p){return oriented(b.origin,b.right,b.front,p);}
// Unit door coordinates reference the hall face of a wall. An inward
// leaf always swings away from that side and stays on the unit's floor.
function unitDoor(b,{id,level,door}){
  const {x,z,normal:[nx,nz],width,height,jambDepth,hinge=-1}=door;
  if(![x,z,nx,nz,width,height,jambDepth].every(Number.isFinite)||Math.hypot(nx,nz)!==1||nx*nz!==0||
    ![1,-1].includes(hinge)||width<.9||height<1.8||jambDepth<0)fail('invalid unit door '+b.id+' '+id);
  const front={x:nx*b.right.x+nz*b.front.x,z:nx*b.right.z+nz*b.front.z};
  const unit=b.id+':unit:'+id;
  return {id:unit+':door',unit,number:id,level,center:transformPoint(b,x,z),front,right:{x:front.z,z:-front.x},
    width,height,leaves:1,jambDepth,hinge};
}
// Authored placements are catalogue IDs on authored lots. Generated and
// manually authored placements compile identically, no renderer dependency.
export function compileBuildings(placements,lots,ids,seed=42){
  if(!Array.isArray(placements)||placements.length>MAX_TEST_SHOPS+MAX_TEST_MEDIUM_SHOPS+MAX_TEST_HOMES+MAX_TEST_SMALL_APARTMENTS+MAX_TEST_MEDIUM_APARTMENTS)fail('placement count');
  const byLot=new Map(lots.map(l=>[l.id,l])),used=new Set(),out=[];let homes=0,smallApartments=0,mediumApartments=0,shops=0,mediumShops=0;
  for(const p of placements){
    if(!p||(Object.keys(p).some(k=>!['id','lot','recipe','furniture','appearance'].includes(k))||!['id','lot','recipe'].every(k=>Object.hasOwn(p,k)))||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||ids.has(p.id)||
       !Object.hasOwn(BUILDING_CATALOG,p.recipe)||!byLot.has(p.lot)||used.has(p.lot))fail('placement/lot/recipe '+p?.id);
    ids.add(p.id);used.add(p.lot);
    const lot=byLot.get(p.lot),recipe=BUILDING_CATALOG[p.recipe];
    const excess=recipe.kind==='home'?
      (recipe.category==='small-apartment'?++smallApartments>MAX_TEST_SMALL_APARTMENTS:
       recipe.category==='medium-apartment'?++mediumApartments>MAX_TEST_MEDIUM_APARTMENTS:++homes>MAX_TEST_HOMES):
      (recipe.size==='medium'?++mediumShops>MAX_TEST_MEDIUM_SHOPS:++shops>MAX_TEST_SHOPS);
    if(excess)fail('placement count by type');
    const dx=lot.sidewalkPort.x-lot.entrance.x,dz=lot.sidewalkPort.z-lot.entrance.z;
    const front=lot.frame?.front??{x:Math.sign(dx),z:Math.sign(dz)},right={x:front.z,z:-front.x};
    const b={id:p.id,lot:p.lot,recipe:p.recipe,kind:recipe.kind??'shop',origin:{x:lot.entrance.x-front.x*(recipe.frontSetback-2),z:lot.entrance.z-front.z*(recipe.frontSetback-2)},front,right,parts:recipe.parts};
    if(recipe.style)b.style=recipe.style;
    if(recipe.exterior)b.exterior=recipe.exterior;
    if(recipe.category)b.category=recipe.category;
    if(recipe.units)b.units=recipe.units;
    if(recipe.job)b.job=recipe.job;
    if(recipe.size)b.size=recipe.size;
    if(recipe.driveThrough)b.driveThrough=recipe.driveThrough;
    if(recipe.kind==='shop'&&recipe.rooms)b.rooms=recipe.rooms;
    const offset=recipe.offsetX??0;
    if(offset){
      b.offsetX=offset;
      b.origin.x+=right.x*offset;b.origin.z+=right.z*offset;
    }
    if(recipe.storeys)b.storeys=recipe.storeys;
    if(recipe.elevator){
      const e=recipe.elevator;
      if(e.width<1.5||e.carWidth<2.4||e.depth<2.4||e.normal[0]!==0||e.normal[1]!==1)
        fail('invalid elevator '+p.id);
      b.elevator={...e,center:transformPoint(b,e.x,e.z),front,right,building:b.id,storeys:b.storeys};
    }
    if(recipe.stairs)b.stairs={...recipe.stairs,origin:b.origin,front,right};
    b.bounds=worldRect(b,{minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0});
    // Fit each plan including roof overhangs, canopies and setbacks.
    if(recipe.fit){
      const w=lot.frame?.width??(Math.abs(right.x)*(lot.bounds.maxX-lot.bounds.minX)+Math.abs(right.z)*(lot.bounds.maxZ-lot.bounds.minZ));
      const d=lot.frame?.depth??(Math.abs(front.x)*(lot.bounds.maxX-lot.bounds.minX)+Math.abs(front.z)*(lot.bounds.maxZ-lot.bounds.minZ));
      if(w<recipe.fit.width-1e-6||d<recipe.fit.depth-1e-6)fail(b.kind+' lot too small '+p.id);
      if(recipe.yard)b.yard=compileBackyard(b,recipe,d,seed);
      lot.footprint=worldRect(b,{minX:-w/2+recipe.fit.side-offset,maxX:w/2-recipe.fit.side-offset,minZ:-(d-recipe.frontSetback-recipe.fit.back),maxZ:recipe.fit.projection??0});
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
      if(part.cameraSolid)(b.cameraSolids??=[]).push({...worldRect(b,part),level:part.level});
      if(part.solid)b.walls.push({...worldRect(b,part),...(part.level?{level:part.level}:{}),...(part.outdoorSolid?{outdoorSolid:true}:{}),id:b.id+':'+part.id});
    }
    b.furniture=compileFurniture(Object.hasOwn(p,'furniture')?p.furniture:recipe.furniture,b,seed);
    b.slots=b.furniture.flatMap(f=>f.slots);
    for(const unit of b.units??[]){
      const key=b.id+':unit:'+unit.id;
      if(unit.balcony){
        const {level,balcony:{door,seats}}=unit;
        const {x,z,width,height,slide}=door;
        if(![x,z,width,height,slide].every(Number.isFinite)||width<.9||height<1.8||Math.abs(slide)<width)
          fail('invalid sliding door '+key);
        (b.balconyDoors??=[]).push({id:key+':balcony-door',unit:key,level,sliding:true,slide,
          center:transformPoint(b,x,z),width,height,leaves:1,jambDepth:0,frameColor:0x292622});
        for(const seat of seats){
          const furniture=b.id+':'+seat.id;
          b.slots.push({id:furniture+':sit',furniture,building:b.id,unit:key,level,role:'balcony-seat',
            balcony:true,seated:true,position:transformPoint(b,seat.x,seat.z),facing:b.front});
        }
      }
      if(b.slots.filter(s=>s.unit===key&&s.role==='sleep').length!==unit.beds)fail('incorrect sleeping capacity for '+key);
    }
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
    b.door={id:b.id+':front',center:transformPoint(b,doorX,doorZ),width,height,leaves,jambDepth,...(recipe.door.frameColor!==undefined?{frameColor:recipe.door.frameColor}:{})};
    if(b.units)b.unitDoors=b.units.map(u=>unitDoor(b,u));
    if(recipe.rearDoor){
      const {x,z,clearWidth:width,clearHeight:height,jambDepth=0,leaves=1}=recipe.rearDoor;
      if(!b.yard||![x,z,width,height,jambDepth].every(Number.isFinite)||height<1.8||
          width<.9||jambDepth<0||z!==-recipe.depth||Math.abs(x)+width/2>b.yard.width/2)fail('invalid rear entrance '+p.id);
      b.rearDoor={id:b.id+':rear',center:transformPoint(b,x,z),width,height,jambDepth,leaves};
    }
    b.navigation={outside:transformPoint(b,doorX,n.outside),inside:transformPoint(b,doorX,n.inside),back:transformPoint(b,doorX,n.back),
      ...(recipe.style||b.kind==='shop'?{threshold:b.door.center,doorX:doorX+offset,setback:recipe.frontSetback}:{}),
      portalWidth:n.portalWidth,...(n.nodes?{nodes:n.nodes.map(p=>({...p,...transformPoint(b,p.x,p.z)})),links:n.links}:{roomWidth:n.roomWidth})};
    b.lighting=compileLighting(b,recipe);
    out.push(b);
  }
  return out.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
// Keep shopping near the town centre. A separate seeded draw avoids
// changing the home mix when the shop catalogue changes.
export function selectShopPlacements(streets,count,profile,roadFrames,random,mediumCount=0,extraWidth,driveSites=[]){
  if(!Number.isInteger(count)||count<0||count>MAX_TEST_SHOPS||!Number.isInteger(mediumCount)||mediumCount<0||mediumCount>MAX_TEST_MEDIUM_SHOPS)fail('shop count');
  if(!count&&!mediumCount)return [];
  const nodes=new Map(streets.nodes.map(n=>[n.id,n])),roads=new Map(streets.edges.map(e=>[e.id,e]));
  const candidates=streets.lots.map(l=>{
    const e=roads.get(l.road),a=nodes.get(e.a),b=nodes.get(e.b),length=Math.hypot(b.x-a.x,b.z-a.z),s=l.start+l.width/2;
    const p=e.curve&&profile?(roadFrames?.get(e.id)??roadPath(e,a,b,profile)).at(s):{x:a.x+(b.x-a.x)*s/length,z:a.z+(b.z-a.z)*s/length};
    return {l,d:Math.hypot(p.x,p.z)};
  }).sort((a,b)=>a.d-b.d||(a.l.id<b.l.id?-1:a.l.id>b.l.id?1:0));
  const usableWidth=(l,r)=>r.size==='medium'?(extraWidth?.get(l.id)??l.width):l.width;
  const fitsShop=(l,r)=>usableWidth(l,r)>=r.fit.width&&l.depth>=r.fit.depth;
  const placements=[];
  function placeGroup(designs,total){
  const recipes=designs.map(d=>BUILDING_CATALOG[d.id]),pool=[],end=placements.length+total;
  while(placements.length<end){
    if(!pool.length){
      pool.push(...recipes.filter(r=>candidates.some(({l})=>fitsShop(l,r))));
      if(!pool.length)fail('not enough compatible lots; reduce test shops or enlarge map');
    }
    const [r]=pool.splice(Math.floor(random()*pool.length),1);
    // Use a compact parcel for the bakery before taking a wide frontage.
    const best=candidates.findIndex(({l})=>fitsShop(l,r)&&!recipes.some(w=>w.fit.width>r.fit.width&&fitsShop(l,w)));
    const index=best>=0?best:candidates.findIndex(({l})=>fitsShop(l,r));
    if(index<0)continue;
    const [{l}]=candidates.splice(index,1);
    const width=Math.min(usableWidth(l,r),Math.ceil(r.fit.width));
    l.start+=(l.width-width)/2;l.width=width;l.depth=Math.min(l.depth,Math.ceil(r.fit.depth));
    placements.push({id:'shop-'+l.id,lot:l.id,recipe:r.id,furniture:r.furniture.map(p=>({...p}))});
  }
  }
  for(const {lot:id,recipe} of driveSites){
    const i=candidates.findIndex(({l})=>l.id===id);
    if(i<0)fail('missing destination parcel '+id);
    const [{l}]=candidates.splice(i,1),r=BUILDING_CATALOG[recipe];
    if(l.width<r.fit.width||l.depth<r.fit.depth)fail('destination lot too small '+id);
    placements.push({id:'shop-'+l.id,lot:l.id,recipe:r.id,furniture:r.furniture.map(p=>({...p}))});
  }
  placeGroup(MEDIUM_SHOPS.filter(d=>!BUILDING_CATALOG[d.id].driveThrough),mediumCount-driveSites.length);
  placeGroup(SMALL_SHOPS,count);
  return placements;
}

// Separate shuffle bags keep each category balanced. Prepare the whole draw
// before selecting lots so narrow designs don't use up the only wide plots.
export function selectHomePlacements(streets,count,occupied=[],profile,roadFrames,random,mediumCount=0,extraWidth,smallApartments=0){
  const houses=count+mediumCount,total=houses+smallApartments;
  if(!Number.isInteger(count)||!Number.isInteger(mediumCount)||count<0||mediumCount<0||houses>MAX_TEST_HOMES)fail('home count');
  if(!Number.isInteger(smallApartments)||smallApartments<0||smallApartments>MAX_TEST_SMALL_APARTMENTS)fail('small apartment count');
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
  // Interleave buildings by distance. Draw the house mix first so adding
  // apartment blocks doesn't consume any of the seeded house choices.
  const apartmentRanks=[];
  for(let i=0;i<total;i++){
    if(Math.round((i+1)*smallApartments/total)>Math.round(i*smallApartments/total)){
      apartmentRanks.push(i);continue;
    }
    const j=draws.length;
    const pick=Math.round((j+1)*mediumCount/houses)>Math.round(j*mediumCount/houses)?medium:small;
    draws.push({rank:i,recipe:pick()});
  }
  if(smallApartments){
    const apartment=category(SMALL_APARTMENTS);
    for(const rank of apartmentRanks)draws.push({rank,recipe:apartment()});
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
