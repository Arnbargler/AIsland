// Renderer-independent, original modular building kit. Local X is across
// frontage, local +Z faces the street. Origin is the at-grade doorway plane.
const fail=m=>{throw Error('Invalid building: '+m);};
export const MAX_TEST_SHOPS=64;
export const SHOP_RECIPE='main-street-shop-v1';
export const BUILDING_MATERIALS=Object.freeze({
  'wall-brick':0x97513d,'cream-stone':0xd5bd96,'shop-green':0x284a42,'glass':0x49616a,
  'shop-floor':0xa49d8d,'roof':0x555655,'grocer-sign':0x294b3e
});
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
function mainStreet(){
  const parts=[];
  const box=(id,material,x0,y0,z0,x1,y1,z1,solid=false,roof=false)=>{
    parts.push({id,kind:'box',material,minX:x0,minY:y0,minZ:z0,maxX:x1,maxY:y1,maxZ:z1,solid,roof});
  };
  const wall=(id,x0,y0,x1,y1)=>box(id,'wall-brick',x0,y0,-.40,x1,y1,-.18,y0<1.75);
  // Standard wall units; the storefront openings are assembled, not painted
  // across solid wall. Real glass is represented by opaque cheap panes.
  box('floor','shop-floor',-4,0,-12,4,.018,0);
  box('left-wall','wall-brick',-4,0,-12,-3.78,3.3,-.40,true);
  box('right-wall','wall-brick',3.78,0,-12,4,3.3,-.40,true);
  box('back-wall','wall-brick',-3.78,0,-12,3.78,3.3,-11.78,true);
  for(const [name,a,b] of [['left',-4,-3.3],['left-inner',-1.15,-.85],['right-inner',.85,1.15],['right',3.3,4]])wall(name+'-pier',a,0,b,3.3);
  for(const [name,a,b] of [['left',-3.3,-1.15],['right',1.15,3.3]]){
    wall(name+'-sill-wall',a,0,b,.65);wall(name+'-header-wall',a,2.45,b,3.3);
    box(name+'-pane','glass',a,.65,-.25,b,2.45,-.19,true);
    for(const [suffix,x0,x1] of [['outer',a,a+.09],['inner',b-.09,b]])box(name+'-frame-'+suffix,'shop-green',x0,.65,-.19,x1,2.45,-.08,true);
    for(const [suffix,y0,y1] of [['sill',.65,.74],['head',2.36,2.45]])box(name+'-frame-'+suffix,'shop-green',a+.09,y0,-.19,b-.09,y1,-.08,true);
    box(name+'-stone-sill','cream-stone',a-.02,.56,-.18,b+.02,.65,0,true);
  }
  // Clear opening 1.70 m, at grade: no door leaf until physical door state
  // and two-way portal capacity are tested. Frame is outside the opening.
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
  box('roof-slab','roof',-4,3.3,-12,4,3.43,0,false,true);
  box('front-roof-trim','cream-stone',-4,3.22,-.18,4,3.3,0,false,true);
  return {id:SHOP_RECIPE,width:8,depth:12,height:3.43,door:{x:0,clearWidth:1.7,clearHeight:2.36},
    // The square end pockets overlap. The 1.6 m corridor has .05 m
    // clearance beyond the agent radius on either side of the aperture.
    navigation:{outside:1.15,inside:-3.95,back:-8.2,portalWidth:1.6,roomWidth:6.8},parts};
}
export const BUILDING_CATALOG=freeze({[SHOP_RECIPE]:mainStreet()});
const fits=(r,b)=>r.minX>=b.minX-1e-6&&r.maxX<=b.maxX+1e-6&&r.minZ>=b.minZ-1e-6&&r.maxZ<=b.maxZ+1e-6;
export const transformPoint=(b,x,z)=>({x:b.origin.x+b.right.x*x+b.front.x*z,z:b.origin.z+b.right.z*x+b.front.z*z});
function worldRect(b,p){
  const a=transformPoint(b,p.minX,p.minZ),c=transformPoint(b,p.maxX,p.maxZ);
  return {minX:Math.min(a.x,c.x),maxX:Math.max(a.x,c.x),minZ:Math.min(a.z,c.z),maxZ:Math.max(a.z,c.z)};
}
// Authored placements are catalogue IDs on authored lots. Generated and
// manually authored placements compile identically, no renderer dependency.
export function compileBuildings(placements,lots,ids){
  if(!Array.isArray(placements)||placements.length>MAX_TEST_SHOPS)fail('placement count');
  const byLot=new Map(lots.map(l=>[l.id,l])),used=new Set(),out=[];
  for(const p of placements){
    if(!p||Object.keys(p).length!==3||typeof p.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||ids.has(p.id)||
       !Object.hasOwn(BUILDING_CATALOG,p.recipe)||!byLot.has(p.lot)||used.has(p.lot))fail('placement/lot/recipe '+p?.id);
    ids.add(p.id);used.add(p.lot);
    const lot=byLot.get(p.lot),recipe=BUILDING_CATALOG[p.recipe];
    const dx=lot.sidewalkPort.x-lot.entrance.x,dz=lot.sidewalkPort.z-lot.entrance.z;
    const front={x:Math.sign(dx),z:Math.sign(dz)},right={x:front.z,z:-front.x};
    if(Math.abs(front.x)+Math.abs(front.z)!==1)fail('nonorthogonal frontage');
    const b={id:p.id,lot:p.lot,recipe:p.recipe,origin:{...lot.entrance},front,right,parts:recipe.parts};
    b.bounds=worldRect(b,{minX:-recipe.width/2,maxX:recipe.width/2,minZ:-recipe.depth,maxZ:0});
    if(!fits(b.bounds,lot.footprint))fail('shell outside lot footprint '+p.id);
    b.walls=[];
    for(const part of recipe.parts){
      if(!fits(worldRect(b,part),lot.footprint))fail('part outside lot '+part.id);
      if(part.solid)b.walls.push({...worldRect(b,part),id:b.id+':'+part.id});
    }
    const n=recipe.navigation;
    b.navigation={outside:transformPoint(b,0,n.outside),inside:transformPoint(b,0,n.inside),back:transformPoint(b,0,n.back),
      portalWidth:n.portalWidth,roomWidth:n.roomWidth};
    out.push(b);
  }
  return out.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function selectShopPlacements(streets,count){
  if(!Number.isInteger(count)||count<0||count>MAX_TEST_SHOPS)fail('shop count');
  if(!count)return [];
  const nodes=new Map(streets.nodes.map(n=>[n.id,n])),roads=new Map(streets.edges.map(e=>[e.id,e]));
  const candidates=streets.lots.filter(l=>l.width>=12&&l.depth>=16).map(l=>{
    const e=roads.get(l.road),a=nodes.get(e.a),b=nodes.get(e.b),length=Math.hypot(b.x-a.x,b.z-a.z),s=l.start+l.width/2;
    return {l,d:Math.hypot(a.x+(b.x-a.x)*s/length,a.z+(b.z-a.z)*s/length),small:l.width===12&&l.depth===18};
  }).sort((a,b)=>Number(b.small)-Number(a.small)||a.d-b.d||(a.l.id<b.l.id?-1:a.l.id>b.l.id?1:0));
  if(candidates.length<count)fail('not enough compatible lots; reduce test shops or enlarge map');
  return candidates.slice(0,count).map(({l})=>({id:'shop-'+l.id,lot:l.id,recipe:SHOP_RECIPE}));
}
