import {compileBuildings,selectShopPlacements,selectHomePlacements} from './buildings.js';
import {roadPath,laneSamples,motionPose,arm} from './road-path.js';
import {rect,polygon,oriented,overlap,fits as inside,contains,unit,worldPoint,convex,coveredSegment} from './planar.js';
import {compileWalkNetwork,compileVehicleNetwork,VEHICLE_PROFILES,WALK_RADIUS,vehicleBody} from './mobility.js';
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
function plotGeometry(raw,e){
  const end=raw.start+raw.width,mid=(raw.start+end)/2,side=raw.side,pose=e.at(mid,R*side);
  const toward={x:pose.dz*side,z:-pose.dx*side};
  const front=Number.isFinite(raw.angle)?{x:Math.cos(raw.angle),z:Math.sin(raw.angle)}:toward;
  if(front.x*toward.x+front.z*toward.z<1e-7)error('lot frontage faces away from road '+raw.id);
  const right={x:front.z,z:-front.x},setback=raw.setback??0;
  const origin={x:pose.x-toward.x*setback,z:pose.z-toward.z*setback};
  const at=(x,z)=>({x:origin.x+right.x*x+front.x*z,z:origin.z+right.z*x+front.z*z});
  const box=(margin=0)=>oriented(origin,right,front,{minX:-raw.width/2+margin,maxX:raw.width/2-margin,minZ:-raw.depth+margin,maxZ:-margin});
  const advanced=e.curved||!!e.a.angle||!!e.b.angle||raw.angle!==undefined||setback!==0;
  const port=e.at(mid,(R-P.walk/2)*side),profile=LOT_PROFILES.find(p=>p.width===raw.width&&p.depth===raw.depth)?.id||'custom';
  // Keep the exact old straight-grid arithmetic, including operation order,
  // so an existing seeded benchmark remains bit-for-bit comparable.
  if(!advanced){
    const r=e.strips(raw.start,R*side,end,(R+raw.depth)*side)[0],p=e.at(mid,(R+2)*side);
    return {id:raw.id,road:raw.road,bounds:r,profile,side,frontageDistance:mid,footprint:rect(r.minX+2,r.minZ+2,r.maxX-2,r.maxZ-2),entrance:{x:p.x,z:p.z},sidewalkPort:{x:port.x,z:port.z}};
  }
  return {id:raw.id,road:raw.road,bounds:box(),profile,side,frontageDistance:mid,footprint:box(2),entrance:at(0,-2),sidewalkPort:{x:port.x,z:port.z},frame:{origin,front,right,width:raw.width,depth:raw.depth},roadFront:{x:pose.x,z:pose.z}};
}
export function generateStreets(size,random,shops=0,homes=0,curvedRoads=false){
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
  if(curvedRoads&&n>=4)generateCurvedBlocks(nodes,edges,lots,n,size);
  const result={profile:'main-street-v2',nodes,edges,lots};if(shops)result.buildings=selectShopPlacements(result,shops,P);if(homes)result.buildings=[...(result.buildings??[]),...selectHomePlacements(result,homes,result.buildings,P)];return result;
}

// A small, deterministic demonstration district. Only the generator decides
// which roads bend; authored maps use exactly the same road/lot validation.
function generateCurvedBlocks(nodes,edges,lots,n,size){
  const m=Math.floor(n/2),byNode=new Map(nodes.map(n=>[n.id,n]));
  const selected=new Set(['r-'+(m-1)+'-'+m+'-x','r-'+Math.min(n-1,m+1)+'-'+(m-1)+'-z']);
  const lead=R+8;
  for(const e of edges)if(selected.has(e.id)){
    const a=byNode.get(e.a),b=byNode.get(e.b),d=unit(b.x-a.x,b.z-a.z),span=Math.hypot(b.x-a.x,b.z-a.z)-2*lead;
    if(span<55)continue;
    const start={x:a.x+d.x*lead,z:a.z+d.z*lead},end={x:b.x-d.x*lead,z:b.z-d.z*lead},offset=Math.min(12,span*span/650),
      mid={x:(a.x+b.x)/2-d.z*offset,z:(a.z+b.z)/2+d.x*offset};
    const shift=(p,s)=>({x:p.x+d.x*s,z:p.z+d.z*s}),h=span/6;
    e.curve=[{c1:shift(start,h),c2:shift(mid,-h),end:mid},{c1:shift(mid,h),c2:shift(end,-h)}];
  }
  const byRoad=new Map(edges.map(e=>[e.id,edgeFrame(e,byNode)])),bounds={minX:-size/2,maxX:size/2,minZ:-size/2,maxZ:size/2};
  const roadShapes=[...nodes.map(n=>nodeRect(n,-R,-R,R,R)),...Array.from(byRoad.values()).flatMap(e=>e.strips(R,-R,e.length-R,R))];
  const accepted=[],shapes=[];
  function add(l){
    const g=plotGeometry(l,byRoad.get(l.road));
    if(!inside(g.bounds,bounds)||roadShapes.some(r=>overlap(r,g.bounds))||shapes.some(r=>overlap(r,g.bounds)))return;
    accepted.push(l);shapes.push(g.bounds);
  }
  // Preserve straight blocks, excluding only genuinely conflicting plots.
  for(const l of lots)if(!byRoad.get(l.road).curved)add(l);
  for(const e of byRoad.values())if(e.curved)for(const side of [-1,1]){
    const first=R+18+1,end=e.length-first,w=12,gap=3,count=Math.max(0,Math.floor((end-first+gap)/(w+gap)));
    const start=first+(end-first-count*w-(count-1)*gap)/2;
    for(let i=0;i<count;i++)add({id:e.id+'-'+(side===1?'l':'r')+'-'+i,road:e.id,side,start:start+i*(w+gap),width:w,depth:18,setback:2.5});
  }
  lots.splice(0,lots.length,...accepted);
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
    if(!shape(raw,['id','x','z',...(Object.hasOwn(raw,'angle')?['angle']:[])])||!finite(raw.x)||!finite(raw.z)||(raw.angle!==undefined&&!finite(raw.angle)))error('node fields');
    unique(raw);nodes.set(raw.id,{...raw,arms:new Map()});
  }
  for(const n of sorted(nodes.values()))reserve({id:n.id,...nodeRect(n,-R,-R,R,R)});
  for(const raw of sorted(streets.edges)){
    if(!shape(raw,['id','a','b',...(Object.hasOwn(raw,'ports')?['ports']:[]),...(Object.hasOwn(raw,'curve')?['curve']:[])])||!nodes.has(raw.a)||!nodes.has(raw.b)||raw.a===raw.b)error('edge references');
    unique(raw);const e=edgeFrame(raw,nodes),{a,b,length,ports:[d,other]}=e;
    if(a.arms.has(d)||b.arms.has(other))error('duplicate direction '+raw.id);
    a.arms.set(d,e);b.arms.set(other,e);edges.set(raw.id,e);
    for(const [i,r] of e.strips(R,-R,length-R,R).entries())reserve({id:e.curved?e.id+':strip:'+i:e.id,...r});
  }
  for(const n of nodes.values())if(n.arms.size===0||n.arms.size===1)error('isolated node or unsupported dead end '+n.id);
  const reached=new Set(),stack=[nodes.values().next().value];
  while(stack.length){const n=stack.pop();if(reached.has(n.id))continue;reached.add(n.id);for(const e of n.arms.values())stack.push(e.a===n?e.b:e.a);}
  if(reached.size!==nodes.size)error('disconnected network');
  for(const raw of streets.lots){if(!shape(raw,['id','road','side','start','width','depth',...(Object.hasOwn(raw,'angle')?['angle']:[]),...(Object.hasOwn(raw,'setback')?['setback']:[])])||!id(raw.id))error('lot fields');}
  for(const raw of sorted(streets.lots)){
    if(!shape(raw,['id','road','side','start','width','depth',...(Object.hasOwn(raw,'angle')?['angle']:[]),...(Object.hasOwn(raw,'setback')?['setback']:[])])||!edges.has(raw.road)||![-1,1].includes(raw.side)||
       ![raw.start,raw.width,raw.depth].every(finite)||raw.width<6||raw.depth<6||raw.depth>60||(raw.angle!==undefined&&!finite(raw.angle))||(raw.setback!==undefined&&(!finite(raw.setback)||raw.setback<0||raw.setback>30)))error('lot fields/dimensions');
    unique(raw);const e=edges.get(raw.road),end=raw.start+raw.width;
    if(raw.start<R+1||end>e.length-R-1)error('lot junction clearance '+raw.id);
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
  const byLot=new Map(buildings.map(b=>[b.lot,b])),driveways=[],parking=[];
  const driveByRoad=new Map(),access=[];
  for(const l of lots){
    const e=edges.get(l.road),half=P.lotApproach/2,b=byLot.get(l.id),setback=b?.parking[0]?.setback??2;
    if(b)l.entrance={...b.origin};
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
      const approach=connector(mid-half,mid+half,l.side===1?half:-half,l.side===1?-half:half,setback);
      // Align the back edge with the actual door, not the road AABB.
      approach.from=l.roadFront;approach.to=l.entrance;approaches.push(approach);
    }else approaches.push(e.strips(mid-half,R*l.side,mid+half,(R+setback)*l.side)[0]);
    for(const stall of b?.parking??[]){
      const tangent=e.at(mid),dir=b.right.x*tangent.dx+b.right.z*tangent.dz;
      const x0=dir>=0?stall.local.minX:stall.local.maxX,x1=dir>=0?stall.local.maxX:stall.local.minX;
      // Keep a full-width access mouth even if a lot is turned slightly
      // relative to the road; the connector meets its actual bay.
      const sign=dir>=0?1:-1,s0=mid+x0*sign,s1=mid+x1*sign;
      const roadKey=l.road+':'+l.side,parts=e.strips(s0,A*l.side,s1,R*l.side),walkParts=e.strips(s0,(A+P.curb+P.verge)*l.side,s1,R*l.side),p=e.at((s0+s1)/2,A*l.side);
      const drive={id:stall.id+':driveway',road:l.road,side:l.side,s0,s1,
        bounds:parts.length===1?parts[0]:{minX:Math.min(...parts.map(p=>p.minX)),minZ:Math.min(...parts.map(p=>p.minZ)),maxX:Math.max(...parts.map(p=>p.maxX)),maxZ:Math.max(...parts.map(p=>p.maxZ))},
        ...(frame?{parts,ports:[...new Set([...e.stations(s0,s1),s0+.22,s1-.22])].sort((a,b)=>a-b).map(s=>({s,road:at(s,A*l.side),curb:at(s,(A+P.curb)*l.side),verge:at(s,(A+P.curb+P.verge)*l.side),walk:at(s,R*l.side)}))}:{}),
        pedestrianCrossing:walkParts.length===1?walkParts[0]:{minX:Math.min(...walkParts.map(p=>p.minX)),minZ:Math.min(...walkParts.map(p=>p.minZ)),maxX:Math.max(...walkParts.map(p=>p.maxX)),maxZ:Math.max(...walkParts.map(p=>p.maxZ)),parts:walkParts},
        roadPort:{x:p.x,z:p.z},...(frame?{out:{x:-p.dz*l.side,z:p.dx*l.side},width:s1-s0}: {})};
      if(s1-s0<VEHICLE_PROFILES.car.width+.4||stall.local.maxZ-stall.local.minZ<VEHICLE_PROFILES.car.front+VEHICLE_PROFILES.car.rear+.4)error('parking clearance '+stall.id);
      if(s0<mid+half&&s1>mid-half)error('parking overlaps approach '+stall.id);
      if(s0<R+P.approachTaper||s1>e.length-R-P.approachTaper)error('driveway junction clearance '+stall.id);
      if(!driveByRoad.has(roadKey))driveByRoad.set(roadKey,[]);
      driveByRoad.get(roadKey).push(drive);driveways.push(drive);
      parking.push({...stall,lot:l.id,building:b.id,road:l.road,driveway:drive.id,
        rearAxle:{x:stall.center.x+stall.front.x*(VEHICLE_PROFILES.car.front-VEHICLE_PROFILES.car.rear)/-2,z:stall.center.z+stall.front.z*(VEHICLE_PROFILES.car.front-VEHICLE_PROFILES.car.rear)/-2}});
      if(frame)for(const p of connector(s0,s1,x0,x1,setback).pieces)surface('asphalt',p,'parking');
      else strip('asphalt',e,s0,R*l.side,s1,(R+setback)*l.side,'parking');
      if(b.kind!=='home'){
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
    if(!n.arms.has(slot(sx,0))||!n.arms.has(slot(0,sz)))continue;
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
        const cross={id:n.id+'-cross-'+d,road:n.arms.get(d).id,...local(R-P.crossing,-B,R,B),...(n.angle?{heading:arm(n,d),center:nodePoint(n,...dirs[d].map(v=>v*(R-P.crossing/2)))}:{})};
        crossings.push(cross);
        for(let t=-B+.28;t<B-.25;t+=.85)mark('crossing',local(R-P.crossing+.2,t,R-.2,t+.42));
      }else surface('curb-concrete',local(B,-B,B+P.curb,B));
    }
  }
  for(const e of sorted(edges.values())){
    const end=e.length-R;
    strip('asphalt',e,R,-A,end,A);
    for(const side of [-1,1]){
      const drives=driveByRoad.get(e.id+':'+side)??[];
      let curbAt=R+P.approachTaper;
      for(const d of drives){strip('curb-concrete',e,curbAt,A*side,d.s0,(A+P.curb)*side);curbAt=d.s1;}
      strip('curb-concrete',e,curbAt,A*side,end-P.approachTaper,(A+P.curb)*side);
      // Short diagonal curb transitions widen only the junction approach.
      for(const [s,dir] of [[R,1],[end,-1]]){
        const t=s+dir*P.approachTaper,p=(u,v)=>{const {x,z}=e.at(u,v*side);return {x,z};};
        const a=p(s,A),b=p(s,B),c=p(t,A),d=p(s,B+P.curb),f=p(t,A+P.curb);
        cornerTriangles.push({material:'asphalt',points:[a,b,c]},
          {material:'curb-concrete',points:[b,c,f]},{material:'curb-concrete',points:[b,f,d]});
      }
      let walkAt=R;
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
      for(const [i,r] of e.strips(R,(R-P.walk)*side,end,R*side).entries())walks.push({id:e.id+'-walk-'+side+(e.curved?':'+i:''),road:e.id,...r});
      // Right-hand vehicle envelopes: one lane per direction.
      const stop=side===1?end-1:R+1;
      const from=e.at(side===1?R:end,side*A/2),to=e.at(side===1?end:R,side*A/2),stopPoint=e.at(stop,side*A/2);
      const motion=e.curved?laneSamples(e,side===1?R:end,side*A/2,side===1?end:R):null;
      if(motion)validateLane(e,motion);
      lanes.push({id:e.id+'-lane-'+side,road:e.id,from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},width:P.lane,
        stopLine:{x:stopPoint.x,z:stopPoint.z},stopAxle:Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([id,v])=>{const {x,z}=e.at(stop-side*(v.front+.2),side*A/2);return [id,{x,z}];})),...(motion?{motion}:{})});
      const usable=end-R-8,n=Math.max(1,Math.floor(usable/P.lampSpacing)+1);
      for(let i=0;i<n;i++){
        const s=R+4+(i+.5)*usable/n;
        if(drives.some(d=>s>d.s0-.22&&s<d.s1+.22))continue;
        lamps.push({id:e.id+'-lamp-'+side+'-'+i,road:e.id,...(({x,z})=>({x,z}))(e.at(s,side*(A+P.curb+P.verge/2)))});
      }
    }
    for(let s=R+4;s+3<end-3;s+=9)paint('centre',e,s,-.065,s+3,.065);
    for(const s of [R+1,end-1])paint('stop',e,s-.12,s===R+1?-A:0,s+.12,s===R+1?0:A);
  }
  const pedestrian=compileWalkNetwork(nodes,edges,lots,P,buildings,cornerPockets),vehicle=compileVehicleNetwork(nodes,P);
  validateBuildingCorridors(buildings,pedestrian);
  // Freeze derived immutable output; no per-tick work and no Three.js types.
  const output={profile:P,envelopes:sorted(envelopes),surfaces,markings,lamps,lots,crossings,lanes,walks,cornerTriangles,cornerPockets,approaches,buildings,driveways,parking,pedestrian,vehicle};
  function freeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;}
  return freeze(output);
}

// The lead-ins meet the already validated junction paths in a straight
// line. Check the padded body outline along the complete curved span, not
// only the rear axle or the rendered road centerline.
function validateLane(e,motion){
  const road=e.strips(0,-A,e.length,A),steps=Math.ceil(motion.length/.25);
  for(let i=0;i<=steps;i++){
    const p=motionPose(motion,motion.length*i/steps);
    for(const [name,v] of Object.entries(VEHICLE_PROFILES)){
      const body=vehicleBody(p,v,.12).map(([x,z])=>({x,z}));
      for(let j=0;j<body.length;j++)if(!coveredSegment(road,body[j],body[(j+1)%body.length]))error('Vehicle '+name+' cannot clear curve '+e.id);
    }
  }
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
  for(const l of pedestrian.links){
    index(l,l.safe);for(const p of l.pockets??[])index(l,p);
    if(l.kind==='interior'){
      let a=interiors.get(l.building);if(!a)interiors.set(l.building,a=[]);a.push(l);
    }
  }
  const margin=WALK_RADIUS,seen=new Set();
  for(const b of buildings)for(const wall of b.walls){
    const minX=wall.minX-margin-1e-6,maxX=wall.maxX+margin+1e-6,minZ=wall.minZ-margin-1e-6,maxZ=wall.maxZ+margin+1e-6;
    const hit=r=>r.minX<=maxX&&r.maxX>=minX&&r.minZ<=maxZ&&r.maxZ>=minZ;
    seen.clear();
    for(let z=cell(minZ);z<=cell(maxZ);z++)for(let x=cell(minX);x<=cell(maxX);x++){
      for(const l of cells.get(key(x,z))??[]){
        if(seen.has(l))continue;seen.add(l);
        if([l.safe,...(l.pockets??[])].some(r=>(r.points||wall.points)?overlap(r,wall,margin+1e-6,true):hit(r)))error('pedestrian corridor intersects wall '+l.id+' / '+wall.id);
      }
    }
  }
  for(const b of buildings)for(const slot of b.slots){
    const p=slot.position;
    if(!(interiors.get(b.id)??[]).some(l=>contains(l.safe,p.x,p.z)))error('unreachable furniture slot '+slot.id);
  }
}
