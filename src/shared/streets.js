import {compileDriveThrough} from './drive-through.js';
import {BUILDING_CATALOG,MEDIUM_SHOPS,MEDIUM_APARTMENTS,MAX_TEST_MEDIUM_APARTMENTS,compileBuildings,selectShopPlacements,selectHomePlacements} from './buildings.js';
import {translated,hasMarkedCrossings} from './junctions.js';
import {roadPath,roadPorts,junctionReach,laneSamples,arm,sampledRoad} from './road-path.js';
import {rect,polygon,oriented,overlap,fits as inside,contains,unit,worldPoint,convex} from './planar.js';
import {compileWalkNetwork,compileVehicleNetwork,sizeJunction,sizeContinuation,validateLaneMotion,VEHICLE_PROFILES,WALK_RADIUS} from './mobility.js';
// One flat road profile; straight and curved logical edges share the compiler.
// Authored edges are logical connections, not rendering subdivisions.
export const STREET_PROFILE=Object.freeze({lane:3.5,curb:.22,verge:.8,walk:2.2,crossing:2.2,lampSpacing:24,apron:.8,rightTurnRadius:3.6,leftTurnRadius:5.08,approachTaper:1.5,lotApproach:2.0});
// Grass-side chamfer legs; not part of the vehicle or base street profile.
export const CORNER_CHAMFER=3;
export const LAMP_BASE_RADIUS=.18;
export const LOT_PROFILES=Object.freeze([
  Object.freeze({id:'small',width:12,depth:18}),Object.freeze({id:'medium',width:16,depth:18}),Object.freeze({id:'large',width:24,depth:18})
]);
const P=STREET_PROFILE,A=P.lane,B=A+P.apron,R=A+P.curb+P.verge+P.walk;
const error=m=>{throw new Error('Invalid streets: '+m);};
const finite=Number.isFinite,id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v);
const shape=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const sorted=a=>[...a].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const dirs=[[1,0],[0,1],[-1,0],[0,-1]];
const slot=(dx,dz)=>dirs.findIndex(d=>d[0]===dx&&d[1]===dz);
function nodeRect(n,x,z,u,v){
  const d=arm(n,0),t=arm(n,1);return oriented(n,d,t,rect(x,z,u,v));
}
function nodeLocal(n,d,s,t,u,v){
  const a=arm(n,d),b={x:-a.z,z:a.x};return oriented(n,a,b,rect(s,t,u,v));
}
const nodePoint=(n,x,z)=>worldPoint(n,x,z);
function edgeFrame(raw,nodes){
  const a=nodes.get(raw.a),b=nodes.get(raw.b);
  return {...roadPath(raw,a,b,P),id:raw.id,a,b};
}
// Resolve authored ports before building road frames. Their approach
// lead-in lengths depend on the smallest verified junction geometry.
function prepareJunctions(nodes,edges){
  const ports=new Map([...nodes.keys()].map(id=>[id,new Map()]));
  for(const e of edges){
    const a=nodes.get(e.a),b=nodes.get(e.b);
    if(!a||!b||a===b)error('edge references');
    const [u,v]=roadPorts(e,a,b);
    for(const [n,d] of [[a,u],[b,v]]){
      const p=ports.get(n.id);if(p.has(d))error('duplicate direction '+e.id);
      p.set(d,e);
    }
  }
  for(const n of nodes.values()){
    const arms=ports.get(n.id);
    if(!arms.size)error('isolated node '+n.id);
    if(n.headings&&n.headings.length!==arms.size)error('unused authored heading '+n.id);
    if(arms.size===2){
      n.continuation={...sizeContinuation({...n,arms},P)};
      n.reach=n.continuation.reach;
      const path=n.continuation.path;
      n.continuation.world={...sampledRoad(path.samples.map(p=>({...p,x:p.x+n.x,z:p.z+n.z})),path.curved),id:'bend:'+n.id};
    }else if(n.headings||arms.size===1){
      n.junction=sizeJunction({...n,arms},P);
      n.reach=n.junction.reach;
    }
  }
}
function nodeEnvelopes(n){
  if(n.continuation){const e=n.continuation.world;return e.strips(0,-R,e.length,R);}
  return n.junction?n.junction.envelopes.map(r=>translated(r,n)):[nodeRect(n,-R,-R,R,R)];
}
// Maximal non-branching chains, stable sorted authored IDs. A loop gets
// a deterministic seam and a full number of dash periods.
function roadChains(nodes,edges){
  const seen=new Set(),chains=[];
  function visit(e,from){
    const spans=[];let closed=false;
    while(!seen.has(e.id)){
      seen.add(e.id);
      const dir=e.a===from?1:-1,to=dir===1?e.b:e.a;
      spans.push({e,start:e.startReach,end:e.length-e.endReach,dir});
      if(!to.continuation)break;
      const j=to.continuation,d=e.a===to?e.ports[0]:e.ports[1],other=j.ports.find(p=>p!==d),next=to.arms.get(other);
      spans.push({e:j.world,start:0,end:j.world.length,dir:d===j.ports[0]?1:-1,road:next.id});
      if(seen.has(next.id)){closed=true;break;}
      from=to;e=next;
    }
    chains.push({spans,closed});
  }
  const ordered=sorted(edges.values());
  for(const e of ordered)if(!seen.has(e.id)&&(!e.a.continuation||!e.b.continuation)){
    // Preserve the old station direction on independent edges.
    visit(e,!e.a.continuation?e.a:e.b);
  }
  for(const e of ordered)if(!seen.has(e.id))visit(e,e.a);
  return chains;
}
function plotGeometry(raw,e){
  const end=raw.start+raw.width,mid=(raw.start+end)/2,side=raw.side,pose=e.at(mid,R*side);
  const toward={x:pose.dz*side,z:-pose.dx*side};
  const front=Number.isFinite(raw.angle)?{x:Math.cos(raw.angle),z:Math.sin(raw.angle)}:toward;
  if(front.x*toward.x+front.z*toward.z<1e-7)error('lot frontage faces away from road '+raw.id);
  const right={x:front.z,z:-front.x},setback=raw.setback??0;
  const origin={x:pose.x-toward.x*setback,z:pose.z-toward.z*setback};
  const at=(x,z)=>({x:origin.x+right.x*x+front.x*z,z:origin.z+right.z*x+front.z*z});
  const box=(margin=0)=>oriented(origin,right,front,{minX:-raw.width/2+margin,maxX:raw.width/2-margin,minZ:-raw.depth+margin,maxZ:-margin});
  const advanced=e.curved||!!e.a.angle||!!e.b.angle||!!e.a.headings||!!e.b.headings||(Math.abs(e.dx)>1e-7&&Math.abs(e.dz)>1e-7)||raw.angle!==undefined||setback!==0;
  const port=e.at(mid,(R-P.walk/2)*side),profile=LOT_PROFILES.find(p=>p.width===raw.width&&p.depth===raw.depth)?.id||'custom';
  // Keep the exact old straight-grid arithmetic, including operation order,
  // so an existing seeded benchmark remains bit-for-bit comparable.
  if(!advanced){
    const r=e.strips(raw.start,R*side,end,(R+raw.depth)*side)[0],p=e.at(mid,(R+2)*side);
    return {id:raw.id,road:raw.road,bounds:r,profile,side,frontageDistance:mid,footprint:rect(r.minX+2,r.minZ+2,r.maxX-2,r.maxZ-2),entrance:{x:p.x,z:p.z},sidewalkPort:{x:port.x,z:port.z}};
  }
  return {id:raw.id,road:raw.road,bounds:box(),profile,side,frontageDistance:mid,footprint:box(2),entrance:at(0,-2),sidewalkPort:{x:port.x,z:port.z},frame:{origin,front,right,width:raw.width,depth:raw.depth},roadFront:{x:pose.x,z:pose.z}};
}
export function generateStreets(size,random,shops=0,homes=0,curvedRoads=false,irregularRoads=false,mediumHomes=0,shopRandom=random,mediumShops=0,smallApartments=0,mediumApartments=0){
  if(size<120)error('street maps require at least 120 m');
  const margin=R+18+4,n=Math.max(2,Math.floor((size-2*margin)/115)+1);
  const axis=()=>Array.from({length:n},(_,i)=>Math.round((-size/2+margin+i*(size-2*margin)/(n-1)+(i>0&&i<n-1?(random()-.5)*12:0))*100)/100);
  const xs=axis(),zs=axis(),nodes=[],edges=[],lots=[];
  for(let z=0;z<n;z++)for(let x=0;x<n;x++)nodes.push({id:'n-'+x+'-'+z,x:xs[x],z:zs[z]});
  for(let z=0;z<n;z++)for(let x=0;x<n;x++)for(const [dx,dz] of [[1,0],[0,1]]){
    if(x+dx>=n||z+dz>=n)continue;
    const e={id:'r-'+x+'-'+z+'-'+(dx?'x':'z'),a:'n-'+x+'-'+z,b:'n-'+(x+dx)+'-'+(z+dz)};edges.push(e);
    const length=dx?xs[x+1]-xs[x]:zs[z+1]-zs[z],depth=18,first=R+depth+.75,end=length-first;
    for(const side of [-1,1]){
      const choices=[],gap=.8;let used=0;
      // Fixed reusable frontage classes, centred in the available block face.
      // The road RNG has already generated every axis; lot choices never move streets.
      while(end-first-used>=LOT_PROFILES[0].width+gap){
        const fitting=LOT_PROFILES.filter(p=>p.width+gap<=end-first-used);
        const p=fitting[Math.min(fitting.length-1,Math.floor(random()*fitting.length))];
        choices.push(p);used+=p.width+gap;
      }
      let at=first+(end-first-used)/2+gap/2;
      choices.forEach((p,i)=>{lots.push({id:e.id+'-'+(side===1?'l':'r')+'-'+i,road:e.id,side,start:at,width:p.width,depth:p.depth});at+=p.width+gap;});
    }
  }
  let roadFrames;
  const extraWidth=mediumHomes||mediumShops?new Map():undefined;
  if(irregularRoads&&n>=4)roadFrames=generateIrregularBlocks(nodes,edges,lots,n,size,random,curvedRoads,extraWidth);
  else if(curvedRoads&&n>=4)roadFrames=generateCurvedBlocks(nodes,edges,lots,n,size);
  // Reserve full-size destination parcels before allocating any buildings.
  const destinations=MEDIUM_SHOPS.flatMap((d,i)=>BUILDING_CATALOG[d.id].driveThrough?Array.from({length:Math.floor((mediumShops+MEDIUM_SHOPS.length-1-i)/MEDIUM_SHOPS.length)},()=>BUILDING_CATALOG[d.id]):[]);
  const driveSites=destinations.length?reserveDestinationLots(nodes,edges,lots,size,destinations,roadFrames):[];
  const result={profile:'main-street-v2',nodes,edges,lots};
  if(shops||mediumShops)result.buildings=selectShopPlacements(result,shops,P,roadFrames,shopRandom,mediumShops,extraWidth,driveSites);
  if(!Number.isInteger(mediumApartments)||mediumApartments<0||mediumApartments>MAX_TEST_MEDIUM_APARTMENTS)error('medium apartment count');
  if(mediumApartments){
    // Standard plots are too shallow for some towers and their parking.
    // Reserve the exact parcel after shop selection, before assigning homes.
    const pool=[],requests=[];
    for(let i=0;i<mediumApartments;i++){
      if(!pool.length)pool.push(...MEDIUM_APARTMENTS);
      requests.push(pool.splice(Math.floor(shopRandom()*pool.length),1)[0]);
    }
    const sites=reserveDestinationLots(nodes,edges,lots,size,requests,roadFrames,result.buildings??[],extraWidth);
    for(const {lot,recipe} of sites)(result.buildings??=[]).push({id:'home-'+lot,lot,recipe,
      furniture:BUILDING_CATALOG[recipe].furniture.map(p=>({...p}))});
  }
  if(homes||mediumHomes||smallApartments)result.buildings=[...(result.buildings??[]),...selectHomePlacements(result,homes,result.buildings,P,roadFrames,random,mediumHomes,extraWidth,smallApartments)];
  return result;
}

// New wide/deep lots replace only unassigned overlapping parcels. Roads,
// existing authored lot validation and reserved building sites stay unchanged.
function reserveDestinationLots(nodes,edges,lots,size,requests,frames,occupied=[],extraWidth){
  const protectedLots=new Set(occupied.map(p=>p.lot));
  if(!frames){
    const byNode=new Map(nodes.map(n=>[n.id,{...n,arms:new Map()}]));prepareJunctions(byNode,edges);
    frames=new Map(edges.map(raw=>{const e=edgeFrame(raw,byNode);e.a.arms.set(e.ports[0],e);e.b.arms.set(e.ports[1],e);return [e.id,e];}));
  }
  const bounds={minX:-size/2,maxX:size/2,minZ:-size/2,maxZ:size/2},roadShapes=[...new Set([...frames.values()].flatMap(e=>[e.a,e.b]))].flatMap(nodeEnvelopes);
  for(const e of frames.values())roadShapes.push(...e.strips(e.startReach,-R,e.length-e.endReach,R));
  const sites=[],siteShapes=[],candidates=[];
  for(const e of frames.values())if(!e.curved)for(const side of [-1,1]){
    // Wide turning leads on both sides of drive-throughs. Reserve the same
    // candidate centres for apartments to keep those leads unobstructed.
    const lo=e.startReach+22,hi=e.length-e.endReach-22;
    for(let mid=lo;mid<=hi+1e-6;mid+=44){
      const p=e.at(mid,R*side);candidates.push({e,side,mid,rank:Math.hypot(p.x,p.z)});
    }
  }
  candidates.sort((a,b)=>a.rank-b.rank||a.e.id.localeCompare(b.e.id)||a.side-b.side||a.mid-b.mid);
  const shapes=new Map(lots.map(l=>{
    // Keep each unassigned neighbour's previously approved widening clear.
    const width=protectedLots.has(l.id)?l.width:extraWidth?.get(l.id)??l.width;
    const lot=width===l.width?l:{...l,width,start:l.start-(width-l.width)/2};
    return [l.id,plotGeometry(lot,frames.get(l.road)).bounds];
  }));
  for(const {e,side,mid} of candidates){
    if(sites.length===requests.length)break;
    const recipe=requests[sites.length],fit=recipe.driveThrough??recipe.fit,curbReach=recipe.driveThrough?fit.trackX+fit.mouthOuter:fit.width/2;
    const l={id:e.id+'-destination-'+side+'-'+Math.round(mid*100),road:e.id,side,start:mid-fit.width/2,width:fit.width,depth:fit.depth};
    const box=plotGeometry(l,e).bounds;
    if(!inside(box,bounds)||roadShapes.some(r=>overlap(r,box))||siteShapes.some(r=>overlap(r,box)))continue;
    // The flared mouth extends along the public curb beyond the private
    // parcel. Keep that small frontage buffer free of another driveway.
    const removed=lots.filter(p=>overlap(shapes.get(p.id),box)||(p.road===e.id&&p.side===side&&p.start<mid+curbReach&&p.start+p.width>mid-curbReach));
    if(!removed.length||removed.some(p=>protectedLots.has(p.id)))continue;
    for(let i=lots.length-1;i>=0;i--)if(removed.includes(lots[i]))lots.splice(i,1);
    protectedLots.add(l.id);lots.push(l);shapes.set(l.id,box);sites.push({lot:l.id,recipe:recipe.id});siteShapes.push(box);
  }
  if(sites.length<requests.length)error(requests[0].driveThrough?'not enough compatible drive-through lots; reduce medium shops or enlarge map':
    'not enough compatible lots for medium apartments; reduce the count or enlarge the map');
  return sites;
}
// A small, deterministic demonstration district. Only the generator decides
// which roads bend; authored maps use exactly the same road/lot validation.
function generateCurvedBlocks(nodes,edges,lots,n,size){
  const m=Math.floor(n/2),byNode=new Map(nodes.map(n=>[n.id,{...n,arms:new Map()}]));
  prepareJunctions(byNode,edges);
  const selected=new Set(['r-'+(m-1)+'-'+m+'-x','r-'+Math.min(n-1,m+1)+'-'+(m-1)+'-z']);
  for(const e of edges)if(selected.has(e.id)){
    const a=byNode.get(e.a),b=byNode.get(e.b),leadA=junctionReach(a,P)+8,leadB=junctionReach(b,P)+8,d=unit(b.x-a.x,b.z-a.z),span=Math.hypot(b.x-a.x,b.z-a.z)-leadA-leadB;
    if(span<55)continue;
    const start={x:a.x+d.x*leadA,z:a.z+d.z*leadA},end={x:b.x-d.x*leadB,z:b.z-d.z*leadB},offset=Math.min(12,span*span/650),
      mid={x:(a.x+b.x)/2-d.z*offset,z:(a.z+b.z)/2+d.x*offset};
    const shift=(p,s)=>({x:p.x+d.x*s,z:p.z+d.z*s}),h=span/6;
    e.curve=[{c1:shift(start,h),c2:shift(mid,-h),end:mid},{c1:shift(mid,h),c2:shift(end,-h)}];
  }
  const byRoad=new Map(edges.map(e=>[e.id,edgeFrame(e,byNode)])),bounds={minX:-size/2,maxX:size/2,minZ:-size/2,maxZ:size/2};
  const roadShapes=[...byNode.values()].flatMap(nodeEnvelopes).concat([...byRoad.values()].flatMap(e=>e.strips(e.startReach,-R,e.length-e.endReach,R)));
  const accepted=[],shapes=[];
  function add(l){
    const g=plotGeometry(l,byRoad.get(l.road));
    if(!inside(g.bounds,bounds)||roadShapes.some(r=>overlap(r,g.bounds))||shapes.some(r=>overlap(r,g.bounds)))return;
    accepted.push(l);shapes.push(g.bounds);
  }
  // Preserve straight blocks, excluding only genuinely conflicting plots.
  for(const l of lots)if(!byRoad.get(l.road).curved)add(l);
  for(const e of byRoad.values())if(e.curved)for(const side of [-1,1]){
    const first=e.startReach+18+1,end=e.length-e.endReach-18-1,w=12,gap=3,count=Math.max(0,Math.floor((end-first+gap)/(w+gap)));
    const start=first+(end-first-count*w-(count-1)*gap)/2;
    for(let i=0;i<count;i++)add({id:e.id+'-'+(side===1?'l':'r')+'-'+i,road:e.id,side,start:start+i*(w+gap),width:w,depth:18,setback:2.5});
  }
  lots.splice(0,lots.length,...accepted);return byRoad;
}

// Seeded variation, still plain authored nodes/edges/lots. Keep the outer
// city boundary, vary interior blocks, omit non-bridges and turn several
// omitted links into residential spurs. No special generator-only routing.
function generateIrregularBlocks(nodes,edges,lots,n,size,random,curved,extraWidth){
  const byNode=new Map(nodes.map(n=>[n.id,n])),round=x=>Math.round(x*100)/100;
  for(let z=1;z<n-1;z++)for(let x=1;x<n-1;x++){
    const p=byNode.get('n-'+x+'-'+z);
    if(random()<.30){p.x=round(p.x+(random()-.5)*34);p.z=round(p.z+(random()-.5)*34);}
  }
  function connected(){
    const adj=new Map(nodes.map(p=>[p.id,[]]));
    for(const e of edges){adj.get(e.a).push(e.b);adj.get(e.b).push(e.a);}
    const reached=new Set([nodes[0].id]),queue=[nodes[0].id];
    for(const p of queue)for(const q of adj.get(p))if(!reached.has(q)){reached.add(q);queue.push(q);}
    return reached.size===nodes.length;
  }
  // Diagonal streets cut across selected blocks. Remove the four bordering
  // links first so the diagonal meets a three-way junction rather than
  // creating a narrow 45-degree fifth arm or a crossing without a node.
  const blocks=[],usedBlocks=new Set();
  for(let z=1;z<n-2;z++)for(let x=1;x<n-2;x++)blocks.push({x,z,rank:random()});
  blocks.sort((a,b)=>a.rank-b.rank);let diagonals=0;
  for(const {x,z} of blocks){
    if(diagonals>=Math.min(3,Math.max(1,Math.floor(n/3))))break;
    const corners=['n-'+x+'-'+z,'n-'+(x+1)+'-'+z,'n-'+x+'-'+(z+1),'n-'+(x+1)+'-'+(z+1)];
    if(corners.some(p=>usedBlocks.has(p)))continue;
    const ring=edges.filter(e=>corners.includes(e.a)&&corners.includes(e.b));
    if(ring.length!==4)continue;
    const [a,b]=random()<.5?[corners[0],corners[3]]:[corners[1],corners[2]],diagonal={id:'diagonal-'+x+'-'+z,a,b};
    for(const e of ring)edges.splice(edges.indexOf(e),1);
    edges.push(diagonal);
    if(!connected()){edges.pop();edges.push(...ring);continue;}
    for(const p of corners)usedBlocks.add(p);diagonals++;
  }
  const candidates=edges.filter(e=>!e.id.startsWith('diagonal-')).map(e=>({e,rank:random()})).sort((a,b)=>a.rank-b.rank),removed=[];
  // About 12% of connections (not nodes) disappear; graph stays connected.
  for(const {e} of candidates){
    if(removed.length>=Math.max(2,Math.round(edges.length*.12)))break;
    const i=edges.indexOf(e);edges.splice(i,1);
    if(connected())removed.push(e);else edges.splice(i,0,e);
  }
  const spurCount=Math.max(1,Math.min(5,Math.round(n/2)));
  for(const e of removed){
    if(nodes.length>=n*n+spurCount)break;
    const [a,b]=random()<.5?[byNode.get(e.a),byNode.get(e.b)]:[byNode.get(e.b),byNode.get(e.a)];
    const fraction=.58+random()*.06,p={id:'end-'+e.id,x:round(a.x+(b.x-a.x)*fraction),z:round(a.z+(b.z-a.z)*fraction)};
    if(Math.hypot(p.x-a.x,p.z-a.z)<55||Math.hypot(p.x-b.x,p.z-b.z)<36)continue;
    nodes.push(p);byNode.set(p.id,p);edges.push({id:'spur-'+e.id,a:a.id,b:p.id});
  }
  const incident=new Map(nodes.map(p=>[p.id,[]]));
  for(const e of edges){const a=byNode.get(e.a),b=byNode.get(e.b);incident.get(a.id).push(Math.atan2(b.z-a.z,b.x-a.x));incident.get(b.id).push(Math.atan2(a.z-b.z,a.x-b.x));}
  for(const p of nodes){
    const angles=incident.get(p.id);
    if(angles.length===1||angles.some(a=>Math.abs(Math.sin(2*a))>1e-7))p.headings=angles.sort((a,b)=>a-b);
  }
  // Temporary compiler frames only; exported definitions retain just
  // authored nodes/edges/lots, not junction sizes or sampled paths.
  const frames=new Map(nodes.map(p=>[p.id,{...p,arms:new Map()}]));
  prepareJunctions(frames,edges);
  if(curved){
    const eligible=edges.map(e=>{const a=frames.get(e.a),b=frames.get(e.b),leadA=junctionReach(a,P)+8,leadB=junctionReach(b,P)+8;return {e,a,b,leadA,leadB,span:Math.hypot(b.x-a.x,b.z-a.z)-leadA-leadB,rank:random()};})
      .filter(p=>p.span>=55).sort((a,b)=>a.rank-b.rank);
    for(const {e,a,b,leadA,leadB,span} of eligible.slice(0,2)){
      const d=unit(b.x-a.x,b.z-a.z),start={x:a.x+d.x*leadA,z:a.z+d.z*leadA},end={x:b.x-d.x*leadB,z:b.z-d.z*leadB},offset=Math.min(8,span*span/780)*(random()<.5?-1:1);
      const mid={x:(start.x+end.x)/2-d.z*offset,z:(start.z+end.z)/2+d.x*offset},shift=(p,s)=>({x:p.x+d.x*s,z:p.z+d.z*s}),h=span/6;
      e.curve=[{c1:shift(start,h),c2:shift(mid,-h),end:mid},{c1:shift(mid,h),c2:shift(end,-h)}];
    }
  }
  const roads=edges.map(e=>{const f=edgeFrame(e,frames);f.a.arms.set(f.ports[0],f);f.b.arms.set(f.ports[1],f);return f;});
  const roadShapes=[...frames.values()].flatMap(nodeEnvelopes);
  for(const e of roads)roadShapes.push(...e.strips(e.startReach,-R,e.length-e.endReach,R));
  const bounds={minX:-size/2,maxX:size/2,minZ:-size/2,maxZ:size/2},accepted=[],shapes=[];
  // Centred frontage slots; accept only real polygon fits. Preserve a useful
  // lot count without forcing a rectangular lot grid at skewed corners.
  const candidatesLots=[];
  for(const e of roads)for(const side of [-1,1]){
    const gap=e.curved?3:.9,first=e.startReach+2,end=e.length-e.endReach-2,choices=[];let used=0;
    while(end-first-used>=12){const w=12+(random()<.22?2:0);if(end-first-used<w)break;choices.push(w);used+=w+gap;}
    let start=first+(end-first-used+gap)/2;
    for(let i=0;i<choices.length;i++){const width=choices[i];candidatesLots.push({l:{id:e.id+'-'+(side===1?'l':'r')+'-'+i,road:e.id,side,start,width,depth:18,...(e.curved?{setback:2.5}:{})},e,rank:Math.abs(start+width/2-e.length/2)});start+=width+gap;}
  }
  // Prefer mid-block fits; order is stable, seeded street choice independent
  // of later building count.
  candidatesLots.sort((a,b)=>a.rank-b.rank||(a.l.id<b.l.id?-1:a.l.id>b.l.id?1:0));
  for(const {l,e} of candidatesLots){
    const g=plotGeometry(l,e);if(!inside(g.bounds,bounds)||roadShapes.some(r=>overlap(r,g.bounds))||shapes.some(r=>overlap(r,g.bounds)))continue;
    // On a curve the access strip in the setback also needs free space.
    if(e.curved){
      const t=R*l.side,front=g.frame.origin;
      const access=polygon([e.at(l.start,t),e.at(l.start+l.width,t),{x:front.x-g.frame.right.x*l.width/2*l.side,z:front.z-g.frame.right.z*l.width/2*l.side},{x:front.x+g.frame.right.x*l.width/2*l.side,z:front.z+g.frame.right.z*l.width/2*l.side}]);
      if(shapes.some(r=>overlap(r,access)))continue;
    }
    accepted.push(l);shapes.push(g.bounds);
  }
  lots.splice(0,lots.length,...accepted);
  const byRoad=new Map(roads.map(e=>[e.id,e]));
  // Straight irregular plots have a 90 cm gap. Test using 40 cm on each
  // side of a broad frontage, preserving the original road and lot centres.
  // Only a design that needs the extra width will actually take it.
  if(extraWidth)for(const [i,l] of lots.entries()){
    const e=byRoad.get(l.road);
    if(l.width<14||e.curved)continue;
    const wider={...l,start:l.start-.4,width:l.width+.8};
    const box=plotGeometry(wider,e).bounds;
    if(!inside(box,bounds)||roadShapes.some(r=>overlap(r,box))||shapes.some((r,j)=>j!==i&&overlap(r,box)))continue;
    shapes[i]=box;extraWidth.set(l.id,wider.width);
  }
  return byRoad;
}

export function compileStreets(streets,bounds,seed=42){
  if(!shape(streets,['profile','nodes','edges','lots',...(Object.hasOwn(streets??{},'buildings')?['buildings']:[])])||streets.profile!=='main-street-v2')error('profile/fields');
  if(!Array.isArray(streets.nodes)||!Array.isArray(streets.edges)||!Array.isArray(streets.lots)||
     streets.nodes.length<2||streets.nodes.length>512||streets.edges.length>1024||streets.lots.length>8192)error('counts');
  const nodes=new Map(),edges=new Map(),ids=new Set(),envelopes=[],surfaces=[],markings=[],lamps=[],lots=[],crossings=[],lanes=[],walks=[],cornerTriangles=[],cornerPockets=[],approaches=[];
  function unique(o){if(!id(o.id)||ids.has(o.id))error('duplicate/invalid ID '+o.id);ids.add(o.id);}
  function reserve(r){if(envelopes.length>=16000)error('compiled road strip limit');if(!convex(r)||!inside(r,bounds)||envelopes.some(a=>overlap(a,r)))error('overlapping or out-of-bounds road envelope '+r.id);envelopes.push(r);}
  function surface(material,r,relief){if(r.maxX>r.minX&&r.maxZ>r.minZ)surfaces.push({material,...r,...(relief?{relief}:{})});}
  function mark(kind,r){markings.push({kind,...r});}
  const strip=(material,e,s,t,u,v,relief)=>{for(const r of e.strips(s,t,u,v))surface(material,r,relief);};
  const paint=(kind,e,s,t,u,v)=>{for(const r of e.strips(s,t,u,v))mark(kind,r);};
  for(const raw of streets.nodes){
    if(!shape(raw,['id','x','z',...(Object.hasOwn(raw,'angle')?['angle']:[]),...(Object.hasOwn(raw,'headings')?['headings']:[])])||!finite(raw.x)||!finite(raw.z)||(raw.angle!==undefined&&!finite(raw.angle)))error('node fields');
    if(raw.headings!==undefined){
      if(!Array.isArray(raw.headings)||raw.headings.length<1||raw.headings.length>4||!raw.headings.every(finite))error('node headings '+raw.id);
      for(let i=0;i<raw.headings.length;i++)for(let j=0;j<i;j++){
        const gap=Math.acos(Math.max(-1,Math.min(1,Math.cos(raw.headings[i]-raw.headings[j]))));
        if(raw.headings.length===2?gap<1e-6:gap<55*Math.PI/180)error(raw.headings.length===2?'duplicate bend headings '+raw.id:'junction headings closer than 55 degrees '+raw.id);
      }
    }
    unique(raw);nodes.set(raw.id,{...raw,arms:new Map()});
  }
  for(const raw of streets.edges){
    if(!shape(raw,['id','a','b',...(Object.hasOwn(raw,'ports')?['ports']:[]),...(Object.hasOwn(raw,'curve')?['curve']:[])])||!nodes.has(raw.a)||!nodes.has(raw.b)||raw.a===raw.b)error('edge references');
    unique(raw);
  }
  prepareJunctions(nodes,streets.edges);
  for(const raw of sorted(streets.edges)){
    const e=edgeFrame(raw,nodes),{a,b,length,ports:[d,other]}=e;
    if(a.arms.has(d)||b.arms.has(other))error('duplicate direction '+raw.id);
    a.arms.set(d,e);b.arms.set(other,e);edges.set(raw.id,e);

  }
  for(const n of sorted(nodes.values())){
    if(!n.arms.size)error('isolated node '+n.id);
    if(n.headings&&n.headings.length!==n.arms.size)error('unused authored heading '+n.id);
    for(const [i,r] of nodeEnvelopes(n).entries())reserve({id:n.continuation?n.id+':bend:'+i:n.id,...r});
  }
  for(const e of sorted(edges.values()))for(const [i,r] of e.strips(e.startReach,-R,e.length-e.endReach,R).entries())reserve({id:e.curved?e.id+':strip:'+i:e.id,...r});
  const reached=new Set(),stack=[nodes.values().next().value];
  while(stack.length){const n=stack.pop();if(reached.has(n.id))continue;reached.add(n.id);for(const e of n.arms.values())stack.push(e.a===n?e.b:e.a);}
  if(reached.size!==nodes.size)error('disconnected network');
  for(const raw of streets.lots){if(!shape(raw,['id','road','side','start','width','depth',...(Object.hasOwn(raw,'angle')?['angle']:[]),...(Object.hasOwn(raw,'setback')?['setback']:[])])||!id(raw.id))error('lot fields');}
  for(const raw of sorted(streets.lots)){
    if(!shape(raw,['id','road','side','start','width','depth',...(Object.hasOwn(raw,'angle')?['angle']:[]),...(Object.hasOwn(raw,'setback')?['setback']:[])])||!edges.has(raw.road)||![-1,1].includes(raw.side)||
       ![raw.start,raw.width,raw.depth].every(finite)||raw.width<6||raw.depth<6||raw.depth>60||(raw.angle!==undefined&&!finite(raw.angle))||(raw.setback!==undefined&&(!finite(raw.setback)||raw.setback<0||raw.setback>30)))error('lot fields/dimensions');
    unique(raw);const e=edges.get(raw.road),end=raw.start+raw.width;
    if(raw.start<e.startReach+1||end>e.length-e.endReach-1)error('lot junction clearance '+raw.id);
    const l=plotGeometry(raw,e),r=l.bounds;
    if(!inside(r,bounds)||envelopes.some(a=>overlap(a,r))||lots.some(a=>overlap(a.bounds,r)))error('lot overlap/bounds '+raw.id);
    lots.push(l);
  }
  const frontage=new Map(),rawLots=new Map(streets.lots.map(l=>[l.id,l]));
  for(const l of lots){
    const raw=rawLots.get(l.id),key=l.road+':'+l.side;
    const a=frontage.get(key)??[];if(a.some(r=>raw.start<r.start+r.width-1e-7&&raw.start+raw.width>r.start+1e-7))error('lot frontage overlap '+l.id);a.push(raw);frontage.set(key,a);
  }
  const buildings=compileBuildings(Object.hasOwn(streets,'buildings')?streets.buildings:[],lots,ids,seed);
  const byLot=new Map(buildings.map(b=>[b.lot,b])),driveways=[],parking=[],driveThroughs=[];
  const driveByRoad=new Map(),access=[];
  for(const l of lots){
    const e=edges.get(l.road),b=byLot.get(l.id),nav=b?.navigation;
    const centre=l.frontageDistance,offset=nav?.doorX??0,half=nav?.threshold?nav.portalWidth/2:P.lotApproach/2,setback=nav?.setback??b?.parking[0]?.setback??2;
    if(b)l.entrance={...(nav.threshold??b.origin)};
    if(offset){
      // Shift the sidewalk spur along its road, not the plot or road itself.
      l.frontageDistance-=l.side*offset;
      const p=e.at(l.frontageDistance,(R-P.walk/2)*l.side);
      l.sidewalkPort={x:p.x,z:p.z};
      if(l.frame){const q=e.at(l.frontageDistance,R*l.side);l.roadFront={x:q.x,z:q.z};}
    }
    const mid=l.frontageDistance,frame=l.frame;
    const at=(s,t)=>{const {x,z}=e.at(s,t);return {x,z};};
    const lotAt=(x,z)=>({x:frame.origin.x+frame.right.x*x+frame.front.x*z,z:frame.origin.z+frame.right.z*x+frame.front.z*z});
    const connector=(s0,s1,x0,x1,back=0)=>{
      const stations=e.stations(s0,s1),ends=stations.map(s=>({road:at(s,R*l.side),lot:lotAt(x0+(x1-x0)*(s-s0)/(s1-s0),-back)}));
      const pieces=ends.slice(1).map((b,i)=>{const a=ends[i],corners=[a.road,b.road,b.lot,a.lot];return {...polygon(corners),ends:corners};});
      for(const p of pieces){
        if(!convex(p)||!inside(p,bounds)||envelopes.some(r=>overlap(r,p))||lots.some(other=>other.id!==l.id&&overlap(other.bounds,p))||access.some(r=>overlap(r,p)))error('lot access overlap/bounds '+l.id);
      }
      access.push(...pieces);
      return {...polygon([ends[0].road,ends.at(-1).road,ends.at(-1).lot,ends[0].lot]),pieces};
    };
    if(frame){
      const approach=connector(mid-half,mid+half,offset+l.side*half,offset-l.side*half,setback);
      // Align the back edge with the actual door, not the road AABB.
      approach.from=l.roadFront;approach.to=l.entrance;approaches.push(approach);
    }else approaches.push(e.strips(mid-half,R*l.side,mid+half,(R+setback)*l.side)[0]);
    if(b?.driveThrough){
      const d=compileDriveThrough(b,l,e,P);driveThroughs.push(d);
      for(const r of d.paving)surface('asphalt',r,'parking');
      for(const r of d.markings)mark('drive-through',r);
      for(const drive of d.drives){
        const key=drive.road+':'+drive.side;
        if(!driveByRoad.has(key))driveByRoad.set(key,[]);
        driveByRoad.get(key).push(drive);driveways.push(drive);
      }
    }
    for(const stall of b?.parking??[]){
      // Bay coordinates are local to the shell. A side driveway can
      // offset that shell, and the pedestrian entrance can be off-centre.
      const tangent=e.at(centre),dir=b.right.x*tangent.dx+b.right.z*tangent.dz;
      const left=(b.offsetX??0)+stall.local.minX,right=(b.offsetX??0)+stall.local.maxX;
      const x0=dir>=0?left:right,x1=dir>=0?right:left;
      // Keep a full-width access mouth even if a lot is turned slightly
      // relative to the road; the connector meets its actual bay.
      const sign=dir>=0?1:-1,s0=centre+x0*sign,s1=centre+x1*sign;
      const roadKey=l.road+':'+l.side,parts=e.strips(s0,A*l.side,s1,R*l.side),walkParts=e.strips(s0,(A+P.curb+P.verge)*l.side,s1,R*l.side),p=e.at((s0+s1)/2,A*l.side);
      const drive={id:stall.id+':driveway',road:l.road,side:l.side,s0,s1,
        bounds:parts.length===1?parts[0]:{minX:Math.min(...parts.map(p=>p.minX)),minZ:Math.min(...parts.map(p=>p.minZ)),maxX:Math.max(...parts.map(p=>p.maxX)),maxZ:Math.max(...parts.map(p=>p.maxZ))},
        ...(frame?{parts,ports:[...new Set([...e.stations(s0,s1),s0+.22,s1-.22])].sort((a,b)=>a-b).map(s=>({s,road:at(s,A*l.side),curb:at(s,(A+P.curb)*l.side),verge:at(s,(A+P.curb+P.verge)*l.side),walk:at(s,R*l.side)}))}:{}),
        pedestrianCrossing:walkParts.length===1?walkParts[0]:{minX:Math.min(...walkParts.map(p=>p.minX)),minZ:Math.min(...walkParts.map(p=>p.minZ)),maxX:Math.max(...walkParts.map(p=>p.maxX)),maxZ:Math.max(...walkParts.map(p=>p.maxZ)),parts:walkParts},
        roadPort:{x:p.x,z:p.z},...(frame?{out:{x:-p.dz*l.side,z:p.dx*l.side},width:s1-s0}: {})};
      if(s1-s0<VEHICLE_PROFILES.car.width+.4||stall.local.maxZ-stall.local.minZ<VEHICLE_PROFILES.car.front+VEHICLE_PROFILES.car.rear+.4)error('parking clearance '+stall.id);
      if(s0<mid+half&&s1>mid-half)error('parking overlaps approach '+stall.id);
      if(s0<e.startReach+P.approachTaper||s1>e.length-e.endReach-P.approachTaper)error('driveway junction clearance '+stall.id);
      if(!driveByRoad.has(roadKey))driveByRoad.set(roadKey,[]);
      driveByRoad.get(roadKey).push(drive);driveways.push(drive);
      parking.push({...stall,lot:l.id,building:b.id,road:l.road,driveway:drive.id,
        rearAxle:{x:stall.center.x+stall.front.x*(VEHICLE_PROFILES.car.front-VEHICLE_PROFILES.car.rear)/-2,z:stall.center.z+stall.front.z*(VEHICLE_PROFILES.car.front-VEHICLE_PROFILES.car.rear)/-2}});
      if(frame)for(const p of connector(s0,s1,x0,x1,setback).pieces)surface('asphalt',p,'parking');
      else strip('asphalt',e,s0,R*l.side,s1,(R+setback)*l.side,'parking');
      // A side bay continues behind the facade. Garage floors belong to
      // the building, so their exterior paving stops at the garage door.
      if(stall.local.minZ<0&&!stall.local.garage)surface('asphalt',oriented(b.origin,b.right,b.front,{...stall.local,maxZ:0}),'parking');
      if(b.kind!=='home'||b.parking.length>1){
        if(frame){
          const r=stall.local;
          for(const x of [r.minX+.06,r.maxX-.14])mark('parking',oriented(b.origin,b.right,b.front,{minX:x,maxX:x+.08,minZ:r.minZ+.06,maxZ:r.maxZ-.06}));
          mark('parking',oriented(b.origin,b.right,b.front,{minX:r.minX+.06,maxX:r.maxX-.06,minZ:r.minZ+.06,maxZ:r.minZ+.14}));
        }else{
          const near=R+setback-stall.local.maxZ,far=R+setback-stall.local.minZ;
          for(const x of [s0+.06,s1-.14])paint('parking',e,x,near*l.side,x+.08,far*l.side);
          paint('parking',e,s0+.06,(far-.08)*l.side,s1-.06,far*l.side);
        }
      }
    }
  }
  for(const drives of driveByRoad.values()){
    drives.sort((a,b)=>a.s0-b.s0);
    for(let i=1;i<drives.length;i++)if(drives[i].s0<drives[i-1].s1-1e-7)error('overlapping driveway mouths '+drives[i].id);
  }
  // Chamfer the outside grass corner between TWO real road arms, never
  // the carriageway. Conservative AABB clearance lets manual small lots
  // or nearby unrelated roads reduce/omit the optional pocket. Same
  // derived triangle drives the pavement and radius-safe navigation box.
  for(const n of sorted(nodes.values()))for(const sx of [-1,1])for(const sz of [-1,1]){
    if(n.junction||n.continuation||!n.arms.has(slot(sx,0))||!n.arms.has(slot(0,sz)))continue;
    for(let d=CORNER_CHAMFER;d>=1.5;d-=.5){
      const r=nodeRect(n,R*sx,R*sz,(R+d)*sx,(R+d)*sz);
      if(!inside(r,bounds)||envelopes.some(e=>overlap(e,r))||lots.some(l=>overlap(l.bounds,r))||cornerPockets.some(p=>overlap(p.bounds,r)))continue;
      const inner=R-P.walk+WALK_RADIUS,outer=R+(d-WALK_RADIUS*Math.SQRT2)/2;
      const points=[nodePoint(n,R*sx,R*sz),nodePoint(n,(R+d)*sx,R*sz),nodePoint(n,R*sx,(R+d)*sz)];
      cornerPockets.push({id:n.id+':corner:'+sx+':'+sz,depth:d,bounds:r,safe:nodeRect(n,inner*sx,inner*sz,outer*sx,outer*sz),points});
      cornerTriangles.push({material:'sidewalk-concrete',points});break;
    }
  }
  // Junction is a non-overlapping 3×3 partition: road centre and live arms,
  // otherwise paving. Junction corners join the edge sidewalks exactly.
  for(const n of sorted(nodes.values())){
    if(n.continuation){ribbon(n.continuation.world,0,n.continuation.world.length,false,false);continue;}
    if(n.junction){
      for(const r of n.junction.surfaces)surface(r.material,translated(r,n));
      for(const c of n.junction.crossings)crossings.push({id:n.id+'-cross-'+c.d,road:n.arms.get(c.d).id,...translated(c.shape,n),heading:c.heading,center:{x:n.x+c.center.x,z:n.z+c.center.z}});
      for(const r of n.junction.markings)mark('crossing',translated(r,n));
      continue;
    }
    const cuts=[-R,-B,B,R];
    for(let iz=0;iz<3;iz++)for(let ix=0;ix<3;ix++){
      const dx=ix-1,dz=iz-1,d=slot(dx,dz),road=(ix===1&&iz===1)||n.arms.has(d);
      surface(road?'asphalt':'sidewalk-concrete',nodeRect(n,cuts[ix],cuts[iz],cuts[ix+1],cuts[iz+1]));
    }
    // Square, low-cost turning apron uses only the corner furniture verge;
    // clear sidewalks remain 2.2 m wide. Corner curb tiles join both arms.
    for(const sx of [-1,1])for(const sz of [-1,1])surface('curb-concrete',nodeRect(n,B*sx,B*sz,(B+P.curb)*sx,(B+P.curb)*sz));
    // Curb line beside each occupied arm; close the asphalt edge where no arm exists.
    for(let d=0;d<4;d++){
      const local=(s,t,u,v)=>nodeLocal(n,d,s,t,u,v);
      if(n.arms.has(d)){
        for(const side of [-1,1]){
          surface('curb-concrete',local(B,B*side,R,(B+P.curb)*side));
        }
        if(!hasMarkedCrossings(n.arms.size))continue;
        const cross={id:n.id+'-cross-'+d,road:n.arms.get(d).id,...local(R-P.crossing,-B,R,B),...(n.angle?{heading:arm(n,d),center:nodePoint(n,...dirs[d].map(v=>v*(R-P.crossing/2)))}:{})};
        crossings.push(cross);
        for(let t=-B+.28;t<B-.25;t+=.85)mark('crossing',local(R-P.crossing+.2,t,R-.2,t+.42));
      }else surface('curb-concrete',local(B,-B,B+P.curb,B));
    }
  }
  // One cross-section emitter for every ordinary road span, whether a
  // straight edge, authored cubic or derived tangent fillet. Only true
  // junction/terminal approach ends receive the old widened taper.
  function ribbon(e,start,end,taperA,taperB){
    strip('asphalt',e,start,-A,end,A);
    for(const side of [-1,1]){
      const drives=driveByRoad.get(e.id+':'+side)??[];
      let curbAt=start+(taperA?P.approachTaper:0);
      for(const d of drives){strip('curb-concrete',e,curbAt,A*side,d.s0,(A+P.curb)*side);curbAt=d.s1;}
      strip('curb-concrete',e,curbAt,A*side,end-(taperB?P.approachTaper:0),(A+P.curb)*side);
      // Short diagonal curb transitions widen only the junction approach.
      for(const [s,dir,active] of [[start,1,taperA],[end,-1,taperB]]){
        if(!active)continue;
        const t=s+dir*P.approachTaper,p=(u,v)=>{const {x,z}=e.at(u,v*side);return {x,z};};
        const a=p(s,A),b=p(s,B),c=p(t,A),d=p(s,B+P.curb),f=p(t,A+P.curb);
        cornerTriangles.push({material:'asphalt',points:[a,b,c]},
          {material:'curb-concrete',points:[b,c,f]},{material:'curb-concrete',points:[b,f,d]});
      }
      let walkAt=start;
      for(const d of drives){
        strip('sidewalk-brick',e,walkAt,(A+P.curb)*side,d.s0,(R-P.walk)*side);
        strip('sidewalk-concrete',e,walkAt,(R-P.walk)*side,d.s0,R*side);
        // Keep the original planar driveway classification and clear sidewalk.
        // compileSurfaceRelief derives its visible lowered curb and brick ramp
        // from the road port; the road/lanes and walking rules are unchanged.
        strip('asphalt',e,d.s0,A*side,d.s1,(A+P.curb+P.verge)*side);
        strip('sidewalk-concrete',e,d.s0,(R-P.walk)*side,d.s1,R*side);walkAt=d.s1;
      }
      strip('sidewalk-brick',e,walkAt,(A+P.curb)*side,end,(R-P.walk)*side);
      strip('sidewalk-concrete',e,walkAt,(R-P.walk)*side,end,R*side);
      for(const [i,r] of e.strips(start,(R-P.walk)*side,end,R*side).entries())walks.push({id:e.id+'-walk-'+side+(e.curved?':'+i:''),road:e.id,...r});
    }
  }
  for(const e of sorted(edges.values())){
    const start=e.startReach,end=e.length-e.endReach;
    ribbon(e,start,end,!e.a.continuation,!e.b.continuation);
    for(const side of [-1,1]){
      // Right-hand vehicle envelopes: one lane per direction.
      const stop=side===1?end-1:start+1;
      const from=e.at(side===1?start:end,side*A/2),to=e.at(side===1?end:start,side*A/2),stopPoint=e.at(stop,side*A/2);
      const motion=e.curved?laneSamples(e,side===1?start:end,side*A/2,side===1?end:start):null;
      if(motion){const failure=validateLaneMotion(e.strips(0,0,e.length,A*side),motion);if(failure)error('Vehicle '+failure+' cannot clear curve '+e.id);}
      lanes.push({id:e.id+'-lane-'+side,road:e.id,from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},width:P.lane,
        stopLine:{x:stopPoint.x,z:stopPoint.z},stopAxle:Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([id,v])=>{const {x,z}=e.at(stop-side*(v.front+.2),side*A/2);return [id,{x,z}];})),...(motion?{motion}:{})});
    }
    if(hasMarkedCrossings(e.a.arms.size))paint('stop',e,start+1-.12,-A,start+1+.12,0);
    if(hasMarkedCrossings(e.b.arms.size))paint('stop',e,end-1-.12,0,end-1+.12,A);
  }
  // Centre paint and lamp stations use one arc-length coordinate across
  // all degree-two joins, including when an authored edge runs backwards.
  for(const chain of roadChains(nodes,edges)){
    const total=chain.spans.reduce((sum,p)=>sum+p.end-p.start,0),period=chain.closed?total/Math.max(1,Math.round(total/9)):9;
    let distance=0;const startMargin=chain.closed?0:4,endMargin=chain.closed?0:4;
    const usable=total-startMargin-endMargin,count=Math.max(1,Math.floor(usable/P.lampSpacing)+(chain.closed?0:1));
    const lampStations=Array.from({length:count},(_,i)=>startMargin+(i+.5)*usable/count);
    for(const span of chain.spans){
      const {e,start,end,dir}=span,len=end-start,at=d=>dir>0?start+d-distance:end-d+distance;
      for(let d=4+Math.floor((distance-7)/period)*period;d<distance+len;d+=period){
        if(!chain.closed&&(d<4||d+3>=total-3))continue;
        const lo=Math.max(d,distance),hi=Math.min(d+Math.min(3,period/3),distance+len);
        if(hi-lo>1e-7)paint('centre',e,Math.min(at(lo),at(hi)),-.065,Math.max(at(lo),at(hi)),.065);
      }
      for(const [i,d] of lampStations.entries())if(d>=distance&&d<distance+len)for(const side of [-1,1]){
        const s=at(d),localSide=side*dir,drives=driveByRoad.get(e.id+':'+localSide)??[];
        if(drives.some(d=>s>d.s0-.22&&s<d.s1+.22))continue;
        lamps.push({id:e.id+'-lamp-'+localSide+'-'+i,road:e.id,...(({x,z})=>({x,z}))(e.at(s,localSide*(A+P.curb+P.verge/2)))});
      }
      distance+=len;
    }
  }
  const pedestrian=compileWalkNetwork(nodes,edges,lots,P,buildings,cornerPockets),vehicle=compileVehicleNetwork(nodes,P);
  const descriptor=(e,start,end,fields)=>({id:e.id,...fields,start,end,curved:e.curved,
    samples:e.stations(start,end).map(s=>({...e.at(s),s:s-start}))});
  const ribbons=[...sorted(edges.values()).map(e=>descriptor(e,e.startReach,e.length-e.endReach,{kind:'road',a:e.a.id,b:e.b.id,ports:e.ports})),
    ...sorted(nodes.values()).filter(n=>n.continuation).map(n=>{const j=n.continuation;return descriptor(j.world,0,j.world.length,{kind:'continuation',node:n.id,ports:j.ports,radius:j.radius});})];
  validateBuildingCorridors(buildings,pedestrian);
  // Freeze derived immutable output; no per-tick work and no Three.js types.
  const output={profile:P,envelopes:sorted(envelopes),surfaces,markings,lamps,lots,crossings,lanes,walks,cornerTriangles,cornerPockets,approaches,buildings,driveways,parking,driveThroughs,ribbons,pedestrian,vehicle};
  function freeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;}
  return freeze(output);
}

// Compile-time broad phase only. Previously every wall tested every city
// link, including all distant homes. Index each safe corridor and each
// corner pocket in cells, then retain the identical inclusive radius
// overlap predicate. No new geometry, routing rules or tick-time work.
export function validateBuildingCorridors(buildings,pedestrian){
  if(!buildings.length)return;
  const size=16,cell=n=>Math.floor(n/size),key=(x,z)=>x+z*65536;
  const cells=new Map(),interiors=new Map();
  function index(l,r){
    for(let z=cell(r.minZ);z<=cell(r.maxZ);z++)for(let x=cell(r.minX);x<=cell(r.maxX);x++){
      const k=key(x,z);let bucket=cells.get(k);if(!bucket)cells.set(k,bucket=[]);bucket.push(l);
    }
  }
  for(const [i,l] of pedestrian.links.entries()){
    index(l,l.safe);for(const p of l.pockets??[])index(l,p);
    if(l.kind==='interior'){
      let a=interiors.get(l.building);if(!a)interiors.set(l.building,a=[]);a.push(i);
    }
  }
  const margin=WALK_RADIUS,seen=new Set();
  for(const b of buildings)for(const wall of b.yard?[...b.walls,...b.yard.solids]:b.walls){
    const minX=wall.minX-margin-1e-6,maxX=wall.maxX+margin+1e-6,minZ=wall.minZ-margin-1e-6,maxZ=wall.maxZ+margin+1e-6;
    const hit=r=>r.minX<=maxX&&r.maxX>=minX&&r.minZ<=maxZ&&r.maxZ>=minZ;
    seen.clear();
    for(let z=cell(minZ);z<=cell(maxZ);z++)for(let x=cell(minX);x<=cell(maxX);x++){
      for(const l of cells.get(key(x,z))??[]){
        if(seen.has(l)||(l.level??0)!==(wall.level??0))continue;seen.add(l);
        if([l.safe,...(l.pockets??[])].some(r=>(r.points||wall.points)?overlap(r,wall,margin+1e-6,true):hit(r)))error('pedestrian corridor intersects wall '+l.id+' / '+wall.id);
      }
    }
  }
  for(const b of buildings)for(const slot of b.slots){
    const p=slot.position;
    const link=interiors.get(b.id)?.find(i=>{
      const l=pedestrian.links[i];
      return !l.flight&&l.level===slot.level&&contains(l.safe,p.x,p.z);
    });
    if(link===undefined)error('unreachable furniture slot '+slot.id);
    // The X/Z endpoint alone is ambiguous on stacked floors.
    if(b.stairs)slot.link=link;
  }
  // A solo walk is not proof of access: a staffed counter is a physical
  // circle. Require a connected centreline with explicit passing space,
  // even when every other employee is at their assigned position.
  for(const b of buildings)if(b.kind==='shop')validateOccupiedWorkstations(b,pedestrian,interiors.get(b.id)??[]);

}

// Compile-time only. A conservative authored-route check, not a runtime
// obstacle reservation or a replacement for actual swept-circle movement.
export function validateOccupiedWorkstations(b,net,links){
  const workers=b.slots.filter(s=>s.role==='work');
  if(!workers.length)return;
  const ids=new Set(links.flatMap(i=>[net.links[i].a,net.links[i].b]));
  const entry=[...ids].find(i=>Math.hypot(net.points[i].x-b.navigation.inside.x,net.points[i].z-b.navigation.inside.z)<1e-5);
  if(entry===undefined)error('missing staffed shop entrance '+b.id);
  const distance=(p,a,c)=>{
    const dx=c.x-a.x,dz=c.z-a.z,den=dx*dx+dz*dz;
    const t=den?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/den)):0;
    return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);
  };
  for(const target of b.slots){
    const occupied=workers.filter(w=>w!==target&&w.level===target.level);
    if(!occupied.length)continue;
    // Body radii plus a small arrival tolerance. Terminal work spurs must
    // be accessible from the aisle without walking through another worker.
    const clear=(a,c)=>occupied.every(w=>distance(w.position,a,c)>=2*WALK_RADIUS+.08-1e-6);
    const reachable=new Set([entry]),queue=[entry];
    const adjacency=new Map();
    for(const i of links){
      const l=net.links[i];
      if(l.level!==target.level||l.flight||!clear(net.points[l.a],net.points[l.b]))continue;
      for(const [a,c] of [[l.a,l.b],[l.b,l.a]]){if(!adjacency.has(a))adjacency.set(a,[]);adjacency.get(a).push(c);}
    }
    for(const a of queue)for(const c of adjacency.get(a)??[])if(!reachable.has(c)){reachable.add(c);queue.push(c);}
    const link=net.links[links.find(i=>{const l=net.links[i];return !l.flight&&l.level===target.level&&contains(l.safe,target.position.x,target.position.z);})];
    if(!link||![link.a,link.b].some(n=>reachable.has(n)&&clear(net.points[n],target.position)))
      error('occupied workstations block access to '+target.id);
  }
}
