import {compileBuildings,selectShopPlacements} from './buildings.js';
import {compileWalkNetwork,compileVehicleNetwork,VEHICLE_PROFILES,WALK_RADIUS} from './mobility.js';
// First street compiler: one flat, orthogonal profile. All rectangles use metres.
// Authored edges are logical connections, not rendering subdivisions.
export const STREET_PROFILE=Object.freeze({lane:3.5,curb:.22,verge:.8,walk:2.2,crossing:2.2,lampSpacing:24,apron:.8,rightTurnRadius:3.6,leftTurnRadius:5.08,approachTaper:1.5,lotApproach:2.0});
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
export function generateStreets(size,random,shops=0){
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
  const result={profile:'main-street-v2',nodes,edges,lots};if(shops)result.buildings=selectShopPlacements(result,shops);return result;
}

export function compileStreets(streets,bounds){
  if(!shape(streets,['profile','nodes','edges','lots',...(Object.hasOwn(streets??{},'buildings')?['buildings']:[])])||streets.profile!=='main-street-v2')error('profile/fields');
  if(!Array.isArray(streets.nodes)||!Array.isArray(streets.edges)||!Array.isArray(streets.lots)||
     streets.nodes.length<2||streets.nodes.length>512||streets.edges.length>1024||streets.lots.length>8192)error('counts');
  const nodes=new Map(),edges=new Map(),ids=new Set(),envelopes=[],surfaces=[],markings=[],lamps=[],lots=[],crossings=[],lanes=[],walks=[],cornerTriangles=[],approaches=[];
  function unique(o){if(!id(o.id)||ids.has(o.id))error('duplicate/invalid ID '+o.id);ids.add(o.id);}
  function reserve(r){if(!inside(r,bounds)||envelopes.some(a=>overlap(a,r)))error('overlapping or out-of-bounds road envelope '+r.id);envelopes.push(r);}
  function surface(material,r){if(r.maxX>r.minX&&r.maxZ>r.minZ)surfaces.push({material,...r});}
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
  // Junction is a non-overlapping 3×3 partition: road centre and live arms,
  // otherwise paving. Junction corners join the edge sidewalks exactly.
  for(const n of sorted(nodes.values())){
    const cuts=[-R,-B,B,R];
    for(let iz=0;iz<3;iz++)for(let ix=0;ix<3;ix++){
      const dx=ix-1,dz=iz-1,d=slot(dx,dz),road=(ix===1&&iz===1)||n.arms.has(d);
      surface(road?'asphalt':'sidewalk-brick',nodeRect(n,cuts[ix],cuts[iz],cuts[ix+1],cuts[iz+1]));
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
      surface('curb-concrete',local(e,R+P.approachTaper,A*side,end-P.approachTaper,(A+P.curb)*side));
      // Short diagonal curb transitions widen only the junction approach.
      for(const [s,dir] of [[R,1],[end,-1]]){
        const t=s+dir*P.approachTaper,p=(u,v)=>point(e,u,v*side);
        const a=p(s,A),b=p(s,B),c=p(t,A),d=p(s,B+P.curb),f=p(t,A+P.curb);
        cornerTriangles.push({material:'asphalt',points:[a,b,c]},
          {material:'curb-concrete',points:[b,c,f]},{material:'curb-concrete',points:[b,f,d]});
      }
      surface('sidewalk-brick',local(e,R,(A+P.curb)*side,end,R*side));
      walks.push({id:e.id+'-walk-'+side,road:e.id,...local(e,R,(A+P.curb+P.verge)*side,end,R*side)});
      // Right-hand vehicle envelopes: one lane per direction.
      const stop=side===1?end-1:R+1;
      lanes.push({id:e.id+'-lane-'+side,road:e.id,from:point(e,side===1?R:end,side*A/2),to:point(e,side===1?end:R,side*A/2),width:P.lane,
        stopLine:point(e,stop,side*A/2),stopAxle:Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([id,v])=>[id,point(e,stop-side*(v.front+.2),side*A/2)]))});
      const usable=end-R-8,n=Math.max(1,Math.floor(usable/P.lampSpacing)+1);
      for(let i=0;i<n;i++){
        const s=R+4+(i+.5)*usable/n;
        lamps.push({id:e.id+'-lamp-'+side+'-'+i,road:e.id,...point(e,s,side*(A+P.curb+P.verge/2))});
      }
    }
    for(let s=R+4;s+3<end-3;s+=9)mark('centre',local(e,s,-.065,s+3,.065));
    for(const s of [R+1,end-1])mark('stop',local(e,s-.12,s===R+1?-A:0,s+.12,s===R+1?0:A));
  }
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
  for(const l of lots){
    const e=edges.get(l.road),half=P.lotApproach/2;
    approaches.push(local(e,l.frontageDistance-half,R*l.side,l.frontageDistance+half,(R+2)*l.side));
  }
  const buildings=compileBuildings(Object.hasOwn(streets,'buildings')?streets.buildings:[],lots,ids);
  const pedestrian=compileWalkNetwork(nodes,edges,lots,P,buildings),vehicle=compileVehicleNetwork(nodes,P);
  // Prove each convex centre-safe movement corridor has continuous radius
  // clearance against every compiled physical wall. No tick-time wall scan.
  for(const b of buildings)for(const wall of b.walls)for(const l of pedestrian.links){
    const r=l.safe,margin=WALK_RADIUS;
    if(r.minX<=wall.maxX+margin+1e-6&&r.maxX>=wall.minX-margin-1e-6&&r.minZ<=wall.maxZ+margin+1e-6&&r.maxZ>=wall.minZ-margin-1e-6)error('pedestrian corridor intersects wall '+l.id+' / '+wall.id);
  }
  // Freeze derived immutable output; no per-tick work and no Three.js types.
  const output={profile:P,envelopes:sorted(envelopes),surfaces,markings,lamps,lots,crossings,lanes,walks,cornerTriangles,approaches,buildings,pedestrian,vehicle};
  function freeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;}
  return freeze(output);
}
