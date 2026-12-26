import {compileBuildings,selectShopPlacements,selectHomePlacements} from './buildings.js';
import {compileWalkNetwork,compileVehicleNetwork,VEHICLE_PROFILES,WALK_RADIUS} from './mobility.js';
// First street compiler: one flat, orthogonal profile. All rectangles use metres.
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
const rect=(x1,z1,x2,z2)=>({minX:Math.min(x1,x2),minZ:Math.min(z1,z2),maxX:Math.max(x1,x2),maxZ:Math.max(z1,z2)});
const overlap=(a,b)=>a.minX<b.maxX-1e-7&&a.maxX>b.minX+1e-7&&a.minZ<b.maxZ-1e-7&&a.maxZ>b.minZ+1e-7;
const inside=(a,b)=>a.minX>=b.minX-1e-7&&a.maxX<=b.maxX+1e-7&&a.minZ>=b.minZ-1e-7&&a.maxZ<=b.maxZ+1e-7;
const sorted=a=>[...a].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const dirs=[[1,0],[0,1],[-1,0],[0,-1]];
const slot=(dx,dz)=>dirs.findIndex(d=>d[0]===dx&&d[1]===dz);
function local(e,s,t,u,v){return rect(e.a.x+e.dx*s-e.dz*t,e.a.z+e.dz*s+e.dx*t,e.a.x+e.dx*u-e.dz*v,e.a.z+e.dz*u+e.dx*v);}
function point(e,s,t){return {x:e.a.x+e.dx*s-e.dz*t,z:e.a.z+e.dz*s+e.dx*t};}
const nodeRect=(n,x,z,u,v)=>rect(n.x+x,n.z+z,n.x+u,n.z+v);
const inset=(r,m)=>rect(r.minX+m,r.minZ+m,r.maxX-m,r.maxZ-m);
export function generateStreets(size,random,shops=0,homes=0){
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
  const result={profile:'main-street-v2',nodes,edges,lots};if(shops)result.buildings=selectShopPlacements(result,shops);if(homes)result.buildings=[...(result.buildings??[]),...selectHomePlacements(result,homes,result.buildings)];return result;
}

export function compileStreets(streets,bounds,seed=42){
  if(!shape(streets,['profile','nodes','edges','lots',...(Object.hasOwn(streets??{},'buildings')?['buildings']:[])])||streets.profile!=='main-street-v2')error('profile/fields');
  if(!Array.isArray(streets.nodes)||!Array.isArray(streets.edges)||!Array.isArray(streets.lots)||
     streets.nodes.length<2||streets.nodes.length>512||streets.edges.length>1024||streets.lots.length>8192)error('counts');
  const nodes=new Map(),edges=new Map(),ids=new Set(),envelopes=[],surfaces=[],markings=[],lamps=[],lots=[],crossings=[],lanes=[],walks=[],cornerTriangles=[],cornerPockets=[],approaches=[];
  function unique(o){if(!id(o.id)||ids.has(o.id))error('duplicate/invalid ID '+o.id);ids.add(o.id);}
  function reserve(r){if(!inside(r,bounds)||envelopes.some(a=>overlap(a,r)))error('overlapping or out-of-bounds road envelope '+r.id);envelopes.push(r);}
  function surface(material,r,relief){if(r.maxX>r.minX&&r.maxZ>r.minZ)surfaces.push({material,...r,...(relief?{relief}:{})});}
  function mark(kind,r){markings.push({kind,...r});}
  for(const raw of streets.nodes){
    if(!shape(raw,['id','x','z'])||!finite(raw.x)||!finite(raw.z))error('node fields');
    unique(raw);nodes.set(raw.id,{...raw,arms:new Map()});
  }
  for(const n of sorted(nodes.values()))reserve({id:n.id,...nodeRect(n,-R,-R,R,R)});
  for(const raw of streets.edges){
    if(!shape(raw,['id','a','b'])||!nodes.has(raw.a)||!nodes.has(raw.b))error('edge references');
    unique(raw);const a=nodes.get(raw.a),b=nodes.get(raw.b),x=b.x-a.x,z=b.z-a.z,length=Math.abs(x)+Math.abs(z);
    if((x!==0&&z!==0)||length<2*R+8)error('non-orthogonal or short edge '+raw.id);
    const dx=Math.sign(x),dz=Math.sign(z),d=slot(dx,dz),other=(d+2)%4;
    if(a.arms.has(d)||b.arms.has(other))error('duplicate direction '+raw.id);
    const e={id:raw.id,a,b,dx,dz,length};a.arms.set(d,e);b.arms.set(other,e);edges.set(raw.id,e);
    reserve({id:e.id,...local(e,R,-R,length-R,R)});
  }
  for(const n of nodes.values())if(n.arms.size===0||n.arms.size===1)error('isolated node or unsupported dead end '+n.id);
  const reached=new Set(),stack=[nodes.values().next().value];
  while(stack.length){const n=stack.pop();if(reached.has(n.id))continue;reached.add(n.id);for(const e of n.arms.values())stack.push(e.a===n?e.b:e.a);}
  if(reached.size!==nodes.size)error('disconnected network');
  for(const raw of streets.lots){if(!shape(raw,['id','road','side','start','width','depth'])||!id(raw.id))error('lot fields');}
  for(const raw of sorted(streets.lots)){
    if(!shape(raw,['id','road','side','start','width','depth'])||!edges.has(raw.road)||![-1,1].includes(raw.side)||
       ![raw.start,raw.width,raw.depth].every(finite)||raw.width<6||raw.depth<6||raw.depth>60)error('lot fields/dimensions');
    unique(raw);const e=edges.get(raw.road),end=raw.start+raw.width;
    if(raw.start<R+1||end>e.length-R-1)error('lot junction clearance '+raw.id);
    const r=local(e,raw.start,R*raw.side,end,(R+raw.depth)*raw.side);
    if(!inside(r,bounds)||envelopes.some(a=>overlap(a,r))||lots.some(a=>overlap(a.bounds,r)))error('lot overlap/bounds '+raw.id);
    const mid=(raw.start+end)/2;
    lots.push({id:raw.id,road:raw.road,bounds:r,profile:LOT_PROFILES.find(p=>p.width===raw.width&&p.depth===raw.depth)?.id||'custom',side:raw.side,frontageDistance:mid,footprint:inset(r,2),entrance:point(e,mid,(R+2)*raw.side),sidewalkPort:point(e,mid,(R-P.walk/2)*raw.side)});
  }
  const buildings=compileBuildings(Object.hasOwn(streets,'buildings')?streets.buildings:[],lots,ids,seed);
  const byLot=new Map(buildings.map(b=>[b.lot,b])),driveways=[],parking=[];
  const driveByRoad=new Map();
  for(const l of lots){
    const e=edges.get(l.road),half=P.lotApproach/2,b=byLot.get(l.id),setback=b?.parking[0]?.setback??2;
    if(b)l.entrance={...b.origin};
    approaches.push(local(e,l.frontageDistance-half,R*l.side,l.frontageDistance+half,(R+setback)*l.side));
    for(const stall of b?.parking??[]){
      // Independent bays have a real at-grade driveway crossover. Keep the
      // pedestrian's central approach and sidewalk continuous. No parking
      // maneuver/controller is enabled in this milestone.
      const dir=b.right.x*e.dx+b.right.z*e.dz;
      const s0=l.frontageDistance+Math.min(stall.local.minX*dir,stall.local.maxX*dir);
      const s1=l.frontageDistance+Math.max(stall.local.minX*dir,stall.local.maxX*dir);
      const roadKey=l.road+':'+l.side,drive={id:stall.id+':driveway',road:l.road,side:l.side,s0,s1,
        bounds:local(e,s0,A*l.side,s1,R*l.side),
        pedestrianCrossing:local(e,s0,(A+P.curb+P.verge)*l.side,s1,R*l.side),
        roadPort:point(e,(s0+s1)/2,A*l.side)};
      if(s1-s0<VEHICLE_PROFILES.car.width+.4||stall.local.maxZ-stall.local.minZ<VEHICLE_PROFILES.car.front+VEHICLE_PROFILES.car.rear+.4)error('parking clearance '+stall.id);
      if(s0<l.frontageDistance+half&&s1>l.frontageDistance-half)error('parking overlaps approach '+stall.id);
      if(s0<R+P.approachTaper||s1>e.length-R-P.approachTaper)error('driveway junction clearance '+stall.id);
      if(!driveByRoad.has(roadKey))driveByRoad.set(roadKey,[]);
      driveByRoad.get(roadKey).push(drive);driveways.push(drive);
      const shift=(VEHICLE_PROFILES.car.front-VEHICLE_PROFILES.car.rear)/2;
      parking.push({...stall,lot:l.id,building:b.id,road:l.road,driveway:drive.id,
        rearAxle:{x:stall.center.x-stall.front.x*shift,z:stall.center.z-stall.front.z*shift}});
      surface('asphalt',local(e,s0,R*l.side,s1,(R+setback)*l.side),'parking');
      const near=R+setback-stall.local.maxZ,far=R+setback-stall.local.minZ;
      // Residential driveways are ordinary pads, not striped shop bays.
      if(b.kind!=='home'){
        for(const x of [s0+.06,s1-.14])mark('parking',local(e,x,near*l.side,x+.08,far*l.side));
        mark('parking',local(e,s0+.06,(far-.08)*l.side,s1-.06,far*l.side));
      }
    }
  }
  for(const drives of driveByRoad.values())drives.sort((a,b)=>a.s0-b.s0);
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
      const points=[{x:n.x+R*sx,z:n.z+R*sz},{x:n.x+(R+d)*sx,z:n.z+R*sz},{x:n.x+R*sx,z:n.z+(R+d)*sz}];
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
      const [dx,dz]=dirs[d],e={a:n,dx,dz};
      if(n.arms.has(d)){
        for(const side of [-1,1]){
          surface('curb-concrete',local(e,B,B*side,R,(B+P.curb)*side));
        }
        const cross={id:n.id+'-cross-'+d,road:n.arms.get(d).id,...local(e,R-P.crossing,-B,R,B)};
        crossings.push(cross);
        for(let t=-B+.28;t<B-.25;t+=.85)mark('crossing',local(e,R-P.crossing+.2,t,R-.2,t+.42));
      }else surface('curb-concrete',local(e,B,-B,B+P.curb,B));
    }
  }
  for(const e of sorted(edges.values())){
    const end=e.length-R;
    surface('asphalt',local(e,R,-A,end,A));
    for(const side of [-1,1]){
      const drives=driveByRoad.get(e.id+':'+side)??[];
      let curbAt=R+P.approachTaper;
      for(const d of drives){surface('curb-concrete',local(e,curbAt,A*side,d.s0,(A+P.curb)*side));curbAt=d.s1;}
      surface('curb-concrete',local(e,curbAt,A*side,end-P.approachTaper,(A+P.curb)*side));
      // Short diagonal curb transitions widen only the junction approach.
      for(const [s,dir] of [[R,1],[end,-1]]){
        const t=s+dir*P.approachTaper,p=(u,v)=>point(e,u,v*side);
        const a=p(s,A),b=p(s,B),c=p(t,A),d=p(s,B+P.curb),f=p(t,A+P.curb);
        cornerTriangles.push({material:'asphalt',points:[a,b,c]},
          {material:'curb-concrete',points:[b,c,f]},{material:'curb-concrete',points:[b,f,d]});
      }
      let walkAt=R;
      for(const d of drives){
        surface('sidewalk-brick',local(e,walkAt,(A+P.curb)*side,d.s0,(R-P.walk)*side));
        surface('sidewalk-concrete',local(e,walkAt,(R-P.walk)*side,d.s0,R*side));
        // Keep the original planar driveway classification and clear sidewalk.
        // compileSurfaceRelief derives its visible lowered curb and brick ramp
        // from the road port; the road/lanes and walking rules are unchanged.
        surface('asphalt',local(e,d.s0,A*side,d.s1,(A+P.curb+P.verge)*side));
        surface('sidewalk-concrete',d.pedestrianCrossing);walkAt=d.s1;
      }
      surface('sidewalk-brick',local(e,walkAt,(A+P.curb)*side,end,(R-P.walk)*side));
      surface('sidewalk-concrete',local(e,walkAt,(R-P.walk)*side,end,R*side));
      walks.push({id:e.id+'-walk-'+side,road:e.id,...local(e,R,(A+P.curb+P.verge)*side,end,R*side)});
      // Right-hand vehicle envelopes: one lane per direction.
      const stop=side===1?end-1:R+1;
      lanes.push({id:e.id+'-lane-'+side,road:e.id,from:point(e,side===1?R:end,side*A/2),to:point(e,side===1?end:R,side*A/2),width:P.lane,
        stopLine:point(e,stop,side*A/2),stopAxle:Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([id,v])=>[id,point(e,stop-side*(v.front+.2),side*A/2)]))});
      const usable=end-R-8,n=Math.max(1,Math.floor(usable/P.lampSpacing)+1);
      for(let i=0;i<n;i++){
        const s=R+4+(i+.5)*usable/n;
        if(drives.some(d=>s>d.s0-.22&&s<d.s1+.22))continue;
        lamps.push({id:e.id+'-lamp-'+side+'-'+i,road:e.id,...point(e,s,side*(A+P.curb+P.verge/2))});
      }
    }
    for(let s=R+4;s+3<end-3;s+=9)mark('centre',local(e,s,-.065,s+3,.065));
    for(const s of [R+1,end-1])mark('stop',local(e,s-.12,s===R+1?-A:0,s+.12,s===R+1?0:A));
  }
  const pedestrian=compileWalkNetwork(nodes,edges,lots,P,buildings,cornerPockets),vehicle=compileVehicleNetwork(nodes,P);
  validateBuildingCorridors(buildings,pedestrian);
  // Freeze derived immutable output; no per-tick work and no Three.js types.
  const output={profile:P,envelopes:sorted(envelopes),surfaces,markings,lamps,lots,crossings,lanes,walks,cornerTriangles,cornerPockets,approaches,buildings,driveways,parking,pedestrian,vehicle};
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
        if(hit(l.safe)||l.pockets?.some(hit))error('pedestrian corridor intersects wall '+l.id+' / '+wall.id);
      }
    }
  }
  for(const b of buildings)for(const slot of b.slots){
    const p=slot.position;
    if(!(interiors.get(b.id)??[]).some(l=>p.x>=l.safe.minX-1e-7&&p.x<=l.safe.maxX+1e-7&&p.z>=l.safe.minZ-1e-7&&p.z<=l.safe.maxZ+1e-7))error('unreachable furniture slot '+slot.id);
  }
}
