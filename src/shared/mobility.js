import {contains as shapeContains,span,worldPoint,corridor} from './planar.js';
// Renderer-independent street mobility geometry. X/Z metres, right-hand traffic.
export const WALK_RADIUS=.35;
export const VEHICLE_PROFILES=Object.freeze({
  car:Object.freeze({width:1.85,wheelbase:2.55,front:3.35,rear:.9,minRadius:3.1}),
  bus:Object.freeze({width:2.3,wheelbase:3.1,front:4.1,rear:1.0,minRadius:3.6})
});
export const DIRECTIONS=Object.freeze([[1,0],[0,1],[-1,0],[0,-1]].map(Object.freeze));
const EPS=1e-7;
export const inRect=shapeContains;
const sorted=items=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const point=(n,x,z)=>({x:n.x+x,z:n.z+z});
// A shared corner pocket extends only the endpoint of a walk strip.
// Ordinary movement stays on the fast rectangular path; only a step
// straddling a non-convex union boundary needs interval clipping.
export function walkPoint(l,x,z){
  return inRect(l.safe,x,z)||!!l.pockets?.some(r=>inRect(r,x,z));
}
const rectSpan=span;
export function walkSegment(l,x,z,nx,nz){
  if(inRect(l.safe,x,z)&&inRect(l.safe,nx,nz))return true;
  if(!l.pockets?.length||!walkPoint(l,x,z)||!walkPoint(l,nx,nz))return false;
  if(l.pockets.some(r=>inRect(r,x,z)&&inRect(r,nx,nz)))return true;
  const spans=[l.safe,...l.pockets].map(r=>rectSpan(r,x,z,nx,nz)).filter(Boolean).sort((a,b)=>a[0]-b[0]);
  let end=0;for(const [a,b] of spans){if(a>end+EPS)return false;end=Math.max(end,b);if(end>=1-EPS)return true;}
  return false;
}
// Local lateral extent including a shared pocket, for narrow-passage
// awareness. The axis-aligned regions overlap, so their section is contiguous.
export function walkSection(l,horizontal,axis){
  let lo=Infinity,hi=-Infinity;
  const include=r=>{
    if(r.points){
      const a=horizontal?r.minZ:r.minX,b=horizontal?r.maxZ:r.maxX;
      const range=span(r,horizontal?axis:a,horizontal?a:axis,horizontal?axis:b,horizontal?b:axis);
      if(range){lo=Math.min(lo,a+(b-a)*range[0]);hi=Math.max(hi,a+(b-a)*range[1]);}return;
    }
    const start=horizontal?r.minX:r.minZ,end=horizontal?r.maxX:r.maxZ;
    if(axis<start-EPS||axis>end+EPS)return;
    lo=Math.min(lo,horizontal?r.minZ:r.minX);hi=Math.max(hi,horizontal?r.maxZ:r.maxX);
  };
  include(l.safe);for(const r of l.pockets??[])include(r);
  return hi>=lo?{lo,hi}:null;
}
export function compileWalkNetwork(nodes,edges,lots,P,buildings=[],cornerPockets=[]){
  const A=P.lane,R=A+P.curb+P.verge+P.walk,W=R-P.walk/2;
  const points=[],links=[],adj=[],byId=new Map(),spawnLinks=[],spawnOffsets=[];let spawnLength=0;
  const pocketsById=new Map(cornerPockets.map(p=>[p.id,p.safe]));
  function add(id,x,z){
    if(byId.has(id))throw Error('Duplicate pedestrian node '+id);
    const i=points.length;points.push({id,x,z,...(pocketsById.has(id)?{pocket:pocketsById.get(id)}:{})});adj.push([]);byId.set(id,i);return i;
  }
  const corner=(n,sx,sz)=>byId.get(n.id+':corner:'+sx+':'+sz);
  function link(id,a,b,kind,width=P.walk,spawn=false){
    const p=points[a],q=points[b],length=Math.hypot(q.x-p.x,q.z-p.z);
    if(length<EPS)throw Error('Invalid pedestrian link '+id);
    const half=width/2,clear=half-WALK_RADIUS;
    const bounds=corridor(p,q,half),safe=corridor(p,q,clear);
    const pockets=[p.pocket,q.pocket].filter(Boolean);
    const i=links.length;links.push({id,a,b,kind,width,length,bounds,safe,...(pockets.length?{pockets}:{})});adj[a].push(i);adj[b].push(i);
    if(spawn){spawnLength+=length;spawnLinks.push(i);spawnOffsets.push(spawnLength);}
    return i;
  }
  // Each corner is a shared, full-width square, optionally enlarged toward
  // the chamfered grass. Crossing strips line up
  // exactly with the marked road portion; unused arms are entirely paving.
  for(const n of sorted(nodes.values())){
    for(const sx of [-1,1])for(const sz of [-1,1]){const p=worldPoint(n,sx*W,sz*W);add(n.id+':corner:'+sx+':'+sz,p.x,p.z);}
    for(let d=0;d<4;d++){
      const [x,z]=DIRECTIONS[d],a=corner(n,x-z,z+x),b=corner(n,x+z,z-x);
      link(n.id+':side:'+d,a,b,n.arms.has(d)?'crossing':'corner');
    }
  }
  const buildingsByLot=new Map(buildings.map(b=>[b.lot,b]));
  const lotsByRoad=new Map();
  for(const l of lots){if(!lotsByRoad.has(l.road))lotsByRoad.set(l.road,[]);lotsByRoad.get(l.road).push(l);}
  for(const e of sorted(edges.values()))for(const side of [-1,1]){
    const [ax,az]=DIRECTIONS[e.ports[0]],[bx,bz]=DIRECTIONS[e.ports[1]];
    let prev=corner(e.a,ax-az*side,az+ax*side),seq=0;
    const end=corner(e.b,bx+bz*side,bz-bx*side);
    const these=(lotsByRoad.get(e.id)||[]).filter(l=>l.side===side).sort((a,b)=>a.frontageDistance-b.frontageDistance||(a.id<b.id?-1:a.id>b.id?1:0));
    const knots=e.curved?e.samples.filter(p=>p.s>R+EPS&&p.s<e.length-R-EPS):[];
    let k=0;
    function through(s){
      while(k<knots.length&&knots[k].s<s-EPS){
        const p=e.at(knots[k].s,W*side),at=add(e.id+':curve-walk:'+side+':'+k,p.x,p.z);k++;
        if(Math.hypot(points[prev].x-p.x,points[prev].z-p.z)<EPS)continue;
        link(e.id+':walk:'+side+':'+seq++,prev,at,'sidewalk',P.walk,true);prev=at;
      }
    }
    for(const l of these){
      const building=buildingsByLot.get(l.id),entry=building?.navigation.outside??l.entrance;
      through(l.frontageDistance);
      if(k<knots.length&&Math.abs(knots[k].s-l.frontageDistance)<=EPS)k++;
      const at=add(l.id+':walk',l.sidewalkPort.x,l.sidewalkPort.z),door=add(l.id+':entrance',entry.x,entry.z);
      link(e.id+':walk:'+side+':'+seq++,prev,at,'sidewalk',P.walk,true);
      const approach=link(l.id+':approach',at,door,'entrance',P.lotApproach);prev=at;
      if(building)links[approach][building.kind==='home'?'homeApproach':'shopApproach']=building.id;
      if(building){
        const nav=building.navigation,inside=add(building.id+':inside',nav.inside.x,nav.inside.z);
        const portal=link(building.id+':doorway',door,inside,'doorway',nav.portalWidth);
        links[portal].building=building.id;links[portal].threshold={...building.origin,front:building.front};
        if(nav.nodes){
          const nodes=new Map([['inside',inside]]);
          for(const p of nav.nodes)if(p.id!=='inside')nodes.set(p.id,add(building.id+':'+p.id,p.x,p.z));
          for(const [a,b,width] of nav.links){
            const k=link(building.id+':aisle:'+a+':'+b,nodes.get(a),nodes.get(b),'interior',width);
            links[k].building=building.id;
          }
        }else{
          const back=add(building.id+':room',nav.back.x,nav.back.z);
          const room=link(building.id+':room',inside,back,'interior',nav.roomWidth);links[room].building=building.id;
        }
      }
    }
    through(Infinity);link(e.id+':walk:'+side+':'+seq,prev,end,'sidewalk',P.walk,true);
  }
  // A single connected walk graph, including every lot entrance.
  const seen=new Set([0]),queue=[0];
  for(let i=0;i<queue.length;i++)for(const k of adj[queue[i]]){
    const l=links[k],n=l.a===queue[i]?l.b:l.a;if(!seen.has(n)){seen.add(n);queue.push(n);}
  }
  if(seen.size!==points.length)throw Error('Disconnected pedestrian network');
  return {points,links,adj,spawnLinks,spawnOffsets,spawnLength};
}

// Sample analytic rear-axle paths. MAX_STEP and PAD bound unsampled body
// movement between poses (translation plus rotation of furthest body corner).
const MAX_STEP=.08,PAD=.12;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const right=([x,z])=>[-z,x];
function sampleStraight(out,a,b,dx,dz){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),count=Math.max(1,Math.ceil(length/MAX_STEP));
  for(let i=out.length?1:0;i<=count;i++){const t=i/count;out.push({x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,dx,dz});}
}
export function turnPath(from,to,P){
  const u=DIRECTIONS[from],v=DIRECTIONS[to],f=[-u[0],-u[1]],ri=right(f),ro=right(v),A=P.lane,R=A+P.curb+P.verge+P.walk;
  const a=[u[0]*R+ri[0]*A/2,u[1]*R+ri[1]*A/2],b=[v[0]*R+ro[0]*A/2,v[1]*R+ro[1]*A/2],poses=[];
  if(dot(u,v)===-1){sampleStraight(poses,a,b,...f);return {kind:'straight',radius:null,poses};}
  if(from===to)throw Error('U-turn not supported');
  const kind=dot(ri,v)>0?'right':'left',r=kind==='right'?P.rightTurnRadius:P.leftTurnRadius;
  const I=[ri[0]*A/2+u[0]*dot(ro,u)*A/2,ri[1]*A/2+u[1]*dot(ro,u)*A/2];
  const start=[I[0]+u[0]*r,I[1]+u[1]*r],end=[I[0]+v[0]*r,I[1]+v[1]*r];
  if(dot(start,u)>R||dot(end,v)>R)throw Error('Turn tangent outside junction');
  const C=[I[0]+(u[0]+v[0])*r,I[1]+(u[1]+v[1])*r];
  sampleStraight(poses,a,start,...f);
  const count=Math.ceil(r*Math.PI/2/MAX_STEP);
  for(let i=1;i<=count;i++){
    const t=i/count*Math.PI/2,c=Math.cos(t),s=Math.sin(t);
    poses.push({x:C[0]-v[0]*r*c-u[0]*r*s,z:C[1]-v[1]*r*c-u[1]*r*s,dx:v[0]*s-u[0]*c,dz:v[1]*s-u[1]*c});
  }
  sampleStraight(poses,end,b,...v);return {kind,radius:r,poses};
}
export function vehicleBody(p,profile,pad=0){
  const w=profile.width/2+pad,f=profile.front+pad,r=profile.rear+pad;
  return [[f,w],[f,-w],[-r,-w],[-r,w]].map(([a,b])=>[p.x+a*p.dx-b*p.dz,p.z+a*p.dz+b*p.dx]);
}
// Convex polygon clipping to a halfplane. Touching forbidden space fails.
function clip(poly,a,b,c){
  const out=[];
  for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],v=a*p[0]+b*p[1]-c,w=a*q[0]+b*q[1]-c;
    if(v>=-EPS)out.push(p);
    if((v>=-EPS)!==(w>=-EPS)){const t=v/(v-w);out.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);}
  }
  return out;
}
function bodyOnRoad(polygon,mask,P){
  const A=P.lane,B=A+P.apron,R=A+P.curb+P.verge+P.walk;
  for(const sx of [-1,1])for(const sz of [-1,1]){
    if(clip(clip(polygon,sx,0,B),0,sz,B).length)return false;
  }
  for(let d=0;d<4;d++){
    const [x,z]=DIRECTIONS[d];
    if(!(mask&(1<<d))){if(clip(polygon,x,z,B).length)return false;continue;}
    const beyond=clip(polygon,x,z,R);
    for(const side of [-1,1])if(clip(beyond,-z*side,x*side,A).length)return false;
  }
  return true;
}
function envelopeCells(poly,cells){
  // Conservative AABB raster, used only to classify possible conflicts.
  const size=.25,xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]);
  for(let x=Math.floor(Math.min(...xs)/size);x<=Math.floor(Math.max(...xs)/size);x++)
    for(let z=Math.floor(Math.min(...zs)/size);z<=Math.floor(Math.max(...zs)/size);z++)cells.add(x+':'+z);
}
const cache=new Map();
export function vehicleTemplate(mask,P){
  const key=mask+':'+JSON.stringify(P);
  if(cache.has(key))return cache.get(key);
  const paths=[],cells=[];
  for(let a=0;a<4;a++)if(mask&(1<<a))for(let b=0;b<4;b++)if(a!==b&&(mask&(1<<b))){
    const path=turnPath(a,b,P),occupancy=new Set(),crossArms=new Set([a,b]);
    for(const [name,v] of Object.entries(VEHICLE_PROFILES)){
      if(path.radius!==null&&path.radius<v.minRadius)throw Error('Turn radius too tight for '+name);
      for(const p of path.poses){
        const body=vehicleBody(p,v,PAD);
        if(!bodyOnRoad(body,mask,P))throw Error('Vehicle '+name+' cannot clear junction '+mask+' '+a+'→'+b);
        if(name==='bus'){
          envelopeCells(body,occupancy);
          const R=P.lane+P.curb+P.verge+P.walk,B=P.lane+P.apron,margin=WALK_RADIUS;
          for(let d=0;d<4;d++)if((mask&(1<<d))&&!crossArms.has(d)){
            const [x,z]=DIRECTIONS[d];
            let hit=clip(body,x,z,R-P.crossing-margin);hit=clip(hit,-x,-z,-R-margin);
            hit=clip(hit,-z,x,-B-margin);hit=clip(hit,z,-x,-B-margin);
            if(hit.length)crossArms.add(d);
          }
        }
      }
    }
    cells.push(occupancy);paths.push({from:a,to:b,kind:path.kind,radius:path.radius,poses:path.poses,crossArms:[...crossArms].sort((a,b)=>a-b),conflicts:[]});
  }
  for(let i=0;i<paths.length;i++)for(let j=i;j<paths.length;j++){
    let conflict=i===j;
    if(!conflict)for(const cell of cells[i])if(cells[j].has(cell)){conflict=true;break;}
    if(conflict){paths[i].conflicts.push(j);if(i!==j)paths[j].conflicts.push(i);}
  }
  const result={mask,paths};deepFreeze(result);
  // Bounded cache: profile is constant in the current schema.
  if(cache.size>=24)cache.clear();cache.set(key,result);return result;
}
function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){for(const v of Object.values(o))deepFreeze(v);Object.freeze(o);}return o;}
export function compileVehicleNetwork(nodes,P){
  const junctions=[],templates={};
  for(const n of sorted(nodes.values())){
    let mask=0;for(const d of n.arms.keys())mask|=1<<d;
    const template=vehicleTemplate(mask,P);templates[mask]=template;
    const turns=template.paths.map((p,index)=>{
      const a=n.arms.get(p.from),b=n.arms.get(p.to);
      return {id:n.id+':turn:'+p.from+':'+p.to,index,
        fromLane:a.id+'-lane-'+(a.b===n?1:-1),toLane:b.id+'-lane-'+(b.a===n?1:-1)};
    });
    junctions.push({id:n.id,x:n.x,z:n.z,mask,turns,...(n.angle?{angle:n.angle}:{})});
  }
  return {templates,junctions};
}
