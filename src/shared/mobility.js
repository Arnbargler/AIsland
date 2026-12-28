import {yardPaths} from './yard-paths.js';
import {junctionGeometry,portPoint,plus,scale,cross,translated,hasMarkedCrossings} from './junctions.js';
import {arm,bendRoad,laneSamples,motionPose} from './road-path.js';
import {contains as shapeContains,span,worldPoint,corridor,polygon,coveredSegment,overlap,oriented} from './planar.js';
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
// Exactly the same pedestrian clearance predicate in the junction sizing
// pass and the final world-space graph compiler.
function safeGuideWidth(road,a,b,P){
  for(let w=P.walk;w>=1-1e-6;w-=.1){
    const safe=corridor(a,b,w/2-WALK_RADIUS);
    if(!road.some(r=>overlap(r,safe,WALK_RADIUS,true)))return w;
  }
  return 0;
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
  const mouth=(n,d,side)=>n.id+':mouth:'+d+':'+side;
  for(const n of sorted(nodes.values())){
    if(n.continuation){
      const j=n.continuation,e=j.path,[a,b]=j.ports,road=j.road.map(r=>translated(r,n));
      for(const side of [-1,1]){
        const pts=e.samples.map(q=>e.at(q.s,W*side));
        let prev=add(mouth(n,a,-side),n.x+pts[0].x,n.z+pts[0].z);
        for(let i=1;i<pts.length;i++){
          const q=pts[i],at=add(i===pts.length-1?mouth(n,b,side):n.id+':bend:'+side+':'+i,n.x+q.x,n.z+q.z);
          const w=safeGuideWidth(road,points[prev],points[at],P);
          if(!w)throw Error('Invalid streets: no sidewalk bend clearance '+n.id);
          link(n.id+':bend-walk:'+side+':'+i,prev,at,'sidewalk',w,true);prev=at;
        }
      }
      continue;
    }
    if(n.junction){
      const j=n.junction,addLocal=(id,p)=>add(id,n.x+p.x,n.z+p.z),road=j.road.map(r=>translated(r,n));
      // The angular offset at a join is not a square corner. Derive the
      // largest radius-safe guide width; free walking still has the whole
      // paved surface. Never classify a road shortcut as non-road.
      function safeLink(id,a,b,kind){
        const w=safeGuideWidth(road,points[a],points[b],P);
        if(w)return link(id,a,b,kind,w);
        throw Error('Invalid streets: no pedestrian clearance '+id);
      }
      for(const {d,u} of j.ports){
        for(const side of [-1,1]){
          const lip=addLocal(mouth(n,d,side),portPoint(u,j.reach,W*side));
          if(j.terminal){
            const core=addLocal(mouth(n,d,side)+':core',portPoint(u,j.core,W*side));
            safeLink(mouth(n,d,side)+':throat',lip,core,'sidewalk');
          }else{
            const at=addLocal(mouth(n,d,side)+':cross',portPoint(u,j.reach-P.crossing/2,W*side));
            const core=addLocal(mouth(n,d,side)+':core',portPoint(u,j.core,W*side));
            safeLink(mouth(n,d,side)+':lip',lip,at,'sidewalk');
            safeLink(mouth(n,d,side)+':throat',at,core,'sidewalk');
          }
        }
        if(j.crossings.length)link(n.id+':side:'+d,byId.get(mouth(n,d,1)+':cross'),byId.get(mouth(n,d,-1)+':cross'),'crossing');
      }
      for(const {from,to,points:path} of j.perimeter){
        let prev=byId.get(mouth(n,from,1)+':core');
        for(let i=1;i<path.length;i++){
          const at=i===path.length-1?byId.get(mouth(n,to,-1)+':core'):addLocal(n.id+':perimeter:'+from+':'+i,path[i]);
          safeLink(n.id+':perimeter-link:'+from+':'+i,prev,at,'corner');prev=at;
        }
      }
      continue;
    }
    for(const sx of [-1,1])for(const sz of [-1,1]){const p=worldPoint(n,sx*W,sz*W);add(n.id+':corner:'+sx+':'+sz,p.x,p.z);}
    for(let d=0;d<4;d++){
      const [x,z]=DIRECTIONS[d],a=corner(n,x-z,z+x),b=corner(n,x+z,z-x);
      if(!n.arms.has(d))link(n.id+':side:'+d,a,b,'corner');
      else if(hasMarkedCrossings(n.arms.size))link(n.id+':side:'+d,a,b,'crossing');
    }
  }
  const buildingsByLot=new Map(buildings.map(b=>[b.lot,b]));
  const lotsByRoad=new Map();
  for(const l of lots){if(!lotsByRoad.has(l.road))lotsByRoad.set(l.road,[]);lotsByRoad.get(l.road).push(l);}
  for(const e of sorted(edges.values()))for(const side of [-1,1]){
    const [ax,az]=DIRECTIONS[e.ports[0]],[bx,bz]=DIRECTIONS[e.ports[1]];
    let prev=(e.a.junction||e.a.continuation)?byId.get(mouth(e.a,e.ports[0],side)):corner(e.a,ax-az*side,az+ax*side),seq=0;
    const end=(e.b.junction||e.b.continuation)?byId.get(mouth(e.b,e.ports[1],-side)):corner(e.b,bx+bz*side,bz-bx*side);
    const these=(lotsByRoad.get(e.id)||[]).filter(l=>l.side===side).sort((a,b)=>a.frontageDistance-b.frontageDistance||(a.id<b.id?-1:a.id>b.id?1:0));
    const knots=e.curved?e.samples.filter(p=>p.s>e.startReach+EPS&&p.s<e.length-e.endReach-EPS):[];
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
      const approach=link(l.id+':approach',at,door,'entrance',building?.navigation.threshold?building.navigation.portalWidth:P.lotApproach);prev=at;
      if(building)links[approach][building.kind==='home'?'homeApproach':'shopApproach']=building.id;
      if(building){
        const nav=building.navigation,inside=add(building.id+':inside',nav.inside.x,nav.inside.z);
        const portal=link(building.id+':doorway',door,inside,'doorway',nav.portalWidth);
        links[portal].building=building.id;links[portal].threshold={...(nav.threshold??building.origin),front:building.front};
        // Single-file stacked stairs share a narrow corridor with their landings.
        // Mark the whole run, from the sidewalk spur to each private entry.
        const hall=building.stairs?.straight&&building.rooms.find(r=>r.use==='hall');
        const passage=hall&&oriented(building.origin,building.right,building.front,hall);
        const stairHall=passage&&{};
        if(stairHall){
          const exterior=links[approach].bounds;
          for(const axis of ['X','Z']){
            stairHall['min'+axis]=Math.min(building.bounds['min'+axis],exterior['min'+axis]);
            stairHall['max'+axis]=Math.max(building.bounds['max'+axis],exterior['max'+axis]);
          }
          links[approach].stairHall=links[portal].stairHall=stairHall;
        }
        if(nav.nodes){
          const nodes=new Map([['inside',inside]]);
          for(const p of nav.nodes)if(p.id!=='inside'){
            const index=add(building.id+':'+p.id,p.x,p.z);
            if(p.level)points[index].level=p.level;
            if(p.balcony)points[index].balcony=true;
            nodes.set(p.id,index);
          }
          for(const [a,b,width,flight] of nav.links){
            const k=link(building.id+':aisle:'+a+':'+b,nodes.get(a),nodes.get(b),'interior',width);
            links[k].building=building.id;
            if(points[nodes.get(a)].level)links[k].level=points[nodes.get(a)].level;
            const p=points[nodes.get(a)],q=points[nodes.get(b)];
            if(p.balcony||q.balcony){
              // This is an exterior space on a private route. Track which
              // side of the slider the Sim is on without counting a home exit.
              const door=building.balconyDoors.find(d=>d.level===p.level);
              links[k].balcony={...door.center,front:building.front};
            }
            if(passage){
              if(inRect(passage,p.x,p.z)||inRect(passage,q.x,q.z))links[k].stairHall=stairHall;
            }
            if(flight)Object.assign(links[k],{flight,stairs:building.stairs});
          }
          if(building.elevator){
            const e=building.elevator;
            // Enter from the front hall and exit through the side aisle.
            // These are independent dead ends. Only the elevator can
            // carry a walker from one to the other with the doors shut.
            const pocket=(minX,maxX,minZ,maxZ)=>oriented(e.center,e.right,e.front,{minX,maxX,minZ,maxZ});
            for(let level=0;level<e.storeys;level++){
              for(const entry of [true,false]){
                const node=nodes.get((entry?'queue-':'lift-')+level);
                if(node===undefined||adj[node].length!==1)throw Error('Invalid elevator landing '+building.id);
                const index=adj[node][0],l=links[index];
                points[node].lift={building:building.id,level,link:index,entry};
                l.lift=node;
                l.pockets=[pocket(-.86,entry ? .31 : 2.08,.49,2.35),pocket(-.31,.31,-.64,.65),pocket(-.81,.81,-1.87,-.53)];
              }
            }
          }
          // A shared household can have one person arriving while another
          // leaves. Connect a waiting spot inside the unit to its own
          // aisles. These pockets get the same wall and furniture checks.
          for(const {waiting} of building.units??[])if(waiting){
            const node=nodes.get(waiting.node),[x,z]=waiting.point;
            const side=plus(plus(building.origin,building.right,x),building.front,z);
            const pocket=corridor(points[node],side,.13);
            for(const j of adj[node])if(!links[j].stairHall){
              const l=links[j];
              (l.pockets??=[]).push(pocket);
              l.hallWait={node,pocket,side};
            }
          }
          if(building.rearDoor){
            const rear=building.rearDoor,y=building.yard,{landing,paths,slots}=yardPaths(building,WALK_RADIUS);
            y.slots=slots;
            const start=add(y.id+':landing',landing.x,landing.z),end=nodes.get('rear-inside');
            if(end===undefined)throw Error('Missing interior rear access '+building.id);
            const gate=link(y.id+':doorway',start,end,'doorway',Math.min(.94,rear.width-.08,y.depth-.01));
            Object.assign(links[gate],{building:building.id,yard:true,door:rear.id,
              threshold:{...rear.center,front:{x:-building.front.x,z:-building.front.z}}});
            // A rear landing has a clear strip along the wall. Let an
            // incoming walker step to either side before passing someone
            // leaving the house. Validate this pocket like any other path.
            if(y.depth>=1.5){
              const side=d=>({x:landing.x-d*building.right.x,z:landing.z-d*building.right.z});
              const left=side(-.93),right=side(.93);
              links[gate].passing={landing,left,right};
              links[gate].pockets=[corridor(left,right,.18)];
            }
            const junctions=new Map([['landing',start]]);
            for(const {from,to,x,z,width,slot} of paths){
              const dest=add(y.id+':path:'+to,x,z);
              const path=link(y.id+':guide:'+to,junctions.get(from),dest,'yard',width);
              Object.assign(links[path],{building:building.id,yard:true});
              if(slot)slot.link=path;
              else junctions.set(to,dest);
            }
          }
        }else{
          const back=add(building.id+':room',nav.back.x,nav.back.z);
          const room=link(building.id+':room',inside,back,'interior',nav.roomWidth);links[room].building=building.id;
        }
      }
    }
    through(Infinity);link(e.id+':walk:'+side+':'+seq,prev,end,'sidewalk',P.walk,true);
  }
  // A connected road network containing a T/X or a terminal must have
  // a connected pavement graph. A standalone closed loop with no such
  // junctions has exactly two sidewalk circuits; do not invent a crossing
  // to join them. Required routes between the circuits can report no path.
  const seen=new Set();let components=0;
  for(let start=0;start<points.length;start++)if(!seen.has(start)){
    components++;const queue=[start];seen.add(start);
    for(let i=0;i<queue.length;i++)for(const k of adj[queue[i]]){
      const l=links[k],n=l.a===queue[i]?l.b:l.a;if(!seen.has(n)){seen.add(n);queue.push(n);}
    }
  }
  if(components!==1&&!(components===2&&[...nodes.values()].every(n=>n.arms.size===2)))throw Error('Disconnected pedestrian network');
  return {points,links,adj,spawnLinks,spawnOffsets,spawnLength};
}

// Sample analytic rear-axle paths. MAX_STEP and PAD bound unsampled body
// movement between poses (translation plus rotation of furthest body corner).
const MAX_STEP=.08,PAD=.12,TERMINAL_TURN_RADIUS=4.5;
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
function envelopeCells(poly,cells,numeric=false){
  // Conservative AABB raster, used only to classify possible conflicts.
  const size=.25,xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]);
  for(let x=Math.floor(Math.min(...xs)/size);x<=Math.floor(Math.max(...xs)/size);x++)
    for(let z=Math.floor(Math.min(...zs)/size);z<=Math.floor(Math.max(...zs)/size);z++)cells.add(numeric?x+z*65536:x+':'+z);
}
const cache=new Map();
export function vehicleTemplate(mask,P){
  const key=mask+':'+JSON.stringify(P);
  if(cache.has(key))return cache.get(key);
  const paths=[],cells=[],crossingMask=hasMarkedCrossings(DIRECTIONS.filter((_,d)=>mask&(1<<d)).length)?mask:0;
  for(let a=0;a<4;a++)if(mask&(1<<a))for(let b=0;b<4;b++)if(a!==b&&(mask&(1<<b))){
    const path=turnPath(a,b,P),occupancy=new Set(),crossArms=new Set(crossingMask?[a,b]:[]);
    for(const [name,v] of Object.entries(VEHICLE_PROFILES)){
      if(path.radius!==null&&path.radius<v.minRadius)throw Error('Turn radius too tight for '+name);
      for(const p of path.poses){
        const body=vehicleBody(p,v,PAD);
        if(!bodyOnRoad(body,mask,P))throw Error('Vehicle '+name+' cannot clear junction '+mask+' '+a+'→'+b);
        if(name==='bus'){
          envelopeCells(body,occupancy);
          const R=P.lane+P.curb+P.verge+P.walk,B=P.lane+P.apron,margin=WALK_RADIUS;
          for(let d=0;d<4;d++)if((crossingMask&(1<<d))&&!crossArms.has(d)){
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
// Arbitrary-heading turn: tangent straight/arc/straight, with a smooth
// lane shift and a real half-circle for the terminal turnaround.
function genericTurn(j,from,to,P){
  const u=j.ports.find(p=>p.d===from).u,v=j.ports.find(p=>p.d===to).u,A=P.lane,R=j.reach,poses=[];
  const f=scale(u,-1),a=portPoint(u,R,-A/2),b=portPoint(v,R,A/2);
  const straight=(a,b,d)=>sampleStraight(poses,[a.x,a.z],[b.x,b.z],d.x,d.z);
  if(from===to){
    const r=TERMINAL_TURN_RADIUS,count=Math.ceil(R/.06),arc=Math.ceil(Math.PI*r/.06);
    function local(x,z,dx,dz){const p=portPoint(u,x,z),d=portPoint(u,dx,dz),length=Math.hypot(d.x,d.z);poses.push({...p,dx:d.x/length,dz:d.z/length});}
    const delta=r-A/2;
    for(let i=0;i<=count;i++){const t=i/count,h=t*t*(3-2*t);local(R*(1-t),-A/2-delta*h,-R,-6*delta*t*(1-t));}
    for(let i=1;i<=arc;i++){const t=i/arc*Math.PI;local(-r*Math.sin(t),-r*Math.cos(t),-Math.cos(t),Math.sin(t));}
    for(let i=1;i<=count;i++){const t=i/count,h=t*t*(3-2*t);local(R*t,r-delta*h,R,-6*delta*t*(1-t));}
    return {kind:'uturn',radius:r,poses};
  }
  const theta=Math.atan2(cross(f,v),f.x*v.x+f.z*v.z);
  if(Math.abs(theta)<EPS){straight(a,b,f);return {kind:'straight',radius:null,poses};}
  const sign=Math.sign(theta),kind=sign>0?'right':'left',r=sign>0?P.rightTurnRadius:P.leftTurnRadius,
    t=cross(plus(b,a,-1),v)/cross(f,v),I=plus(a,f,t),offset=r*Math.tan(Math.abs(theta)/2),
    start=plus(I,f,-offset),end=plus(I,v,offset),C=plus(start,{x:-f.z,z:f.x},sign*r);
  if((start.x-a.x)*f.x+(start.z-a.z)*f.z< -EPS||(b.x-end.x)*v.x+(b.z-end.z)*v.z< -EPS)throw Error('Turn tangent outside angled junction');
  straight(a,start,f);
  const count=Math.ceil(r*Math.abs(theta)/MAX_STEP);
  for(let i=1;i<=count;i++){
    const t=theta*i/count,c=Math.cos(t),s=Math.sin(t),d={x:f.x*c-f.z*s,z:f.x*s+f.z*c};
    poses.push({...plus(C,{x:-d.z,z:d.x},-sign*r),dx:d.x,dz:d.z});
  }
  straight(end,b,v);return {kind,radius:r,poses};
}
// The compact geometry and the eventual turn template use the same
// sampled rear-axle paths, padded bodies and guide clearance predicates.
function bodyFits(road,points){
  return road.some(r=>points.every(p=>shapeContains(r,p.x,p.z)))||
    points.every((p,i)=>coveredSegment(road,p,points[(i+1)%points.length]));
}
// Validate the real sampled motion and the padded car/bus body within
// its own lane. Two opposite directions can then share a bend safely.
export function validateLaneMotion(road,motion,start=0,end=motion.length){
  const steps=Math.max(1,Math.ceil((end-start)/MAX_STEP));
  for(let i=0;i<=steps;i++){
    const p=motionPose(motion,start+(end-start)*i/steps);
    for(const [name,v] of Object.entries(VEHICLE_PROFILES)){
      if(!bodyFits(road,vehicleBody(p,v,PAD).map(([x,z])=>({x,z}))))return name;
    }
  }
  return null;
}
// The minimum radius is derived from the inside lane's padded front
// corner: hypot(r-slack, front) <= r. Actual sampled geometry (including
// entering/exiting straight leads) must also pass the same lane checks.
const continuationCache=new Map();
export function sizeContinuation(n,P){
  const [a,b]=[...n.arms.keys()].sort((a,b)=>a-b),u=arm(n,a),v=arm(n,b),f=scale(u,-1);
  const theta=Math.abs(Math.atan2(cross(f,v),f.x*v.x+f.z*v.z)),straight=theta<EPS;
  const A=P.lane,R=A+P.curb+P.verge+P.walk,key=JSON.stringify([a,b,u,v,P]);
  if(continuationCache.has(key))return continuationCache.get(key);
  const minRadius=Math.max(R+.01,...Object.values(VEHICLE_PROFILES).map(p=>{
    const slack=A/2-p.width/2-PAD;
    if(slack<=0)throw Error('Invalid streets: vehicle wider than lane');
    return Math.max(p.minRadius+A/2,((p.front+PAD)**2+slack**2)/(2*slack));
  }));
  // A bounded search with actual body/offset validation, not an arbitrary
  // fixed bend radius. The road envelope validator checks adjacent length.
  for(let r=Math.ceil(minRadius*4)/4;r<=minRadius+20;r+=.25){
    const radius=straight?null:r,reach=straight?R:Math.max(R,r*Math.tan(theta/2));
    const path=bendRoad(u,v,radius,reach),extended=bendRoad(u,v,radius,reach,8);
    const envelopes=path.strips(0,-R,path.length,R),road=extended.strips(0,-A,extended.length,A),paths=[];
    let fits=true;
    for(const side of [1,-1]){
      const start=side===1?0:path.length,end=side===1?path.length:0,
        lane=laneSamples(path,start,A/2*side,end),motion=laneSamples(extended,side===1?0:extended.length,A/2*side,side===1?extended.length:0),
        half=extended.strips(0,0,extended.length,A*side);
      // 5 m of adjoining lane poses include all body straddling transitions;
      // the additional 3 m + 8 m straight lead cover the complete footprint.
      if(validateLaneMotion(half,motion,4.25,motion.length-4.25)){fits=false;break;}
      const poses=[],steps=Math.ceil(lane.length/MAX_STEP);
      for(let i=0;i<=steps;i++)poses.push(motionPose(lane,lane.length*i/steps));
      const from=side===1?a:b,to=side===1?b:a,dir=side===1?1:-1;
      paths.push({from,to,kind:straight?'straight':'bend',radius:straight?null:r-Math.sign(cross(f,v))*dir*A/2,poses,crossArms:[],conflicts:[]});
    }
    if(fits){
      const result={reach,radius,path,envelopes,road,ports:[a,b],paths};
      if(continuationCache.size>=128)continuationCache.clear();continuationCache.set(key,result);return result;
    }
    if(straight)break;
  }
  throw Error('Invalid streets: no continuous lane clearance '+n.id);
}
function guidesFit(j,P){
  const W=P.lane+P.curb+P.verge+P.walk/2;
  for(const {u} of j.ports)for(const side of [-1,1]){
    const lip=portPoint(u,j.reach,W*side),core=portPoint(u,j.core,W*side);
    if(j.terminal){if(!safeGuideWidth(j.road,lip,core,P))return false;}
    else {
      const at=portPoint(u,j.reach-P.crossing/2,W*side);
      if(!safeGuideWidth(j.road,lip,at,P)||!safeGuideWidth(j.road,at,core,P))return false;
    }
  }
  for(const {points:p} of j.perimeter)for(let i=1;i<p.length;i++)
    if(!safeGuideWidth(j.road,p[i-1],p[i],P))return false;
  return true;
}
const SIZE_STEP=.25,MAX_REACH=18;
// Determine a compact, disjoint throat before road frames, curves or
// lots are compiled. Radius is never tightened to make a candidate fit.
// A map with no valid candidate is rejected, not silently given a bad turn.
export function sizeJunction(n,P){
  const ports=[...n.arms.keys()].map(d=>arm(n,d)),terminal=ports.length===1;
  const B=P.lane+P.apron,R=P.lane+P.curb+P.verge+P.walk;
  const turnRadius=TERMINAL_TURN_RADIUS,bus=VEHICLE_PROFILES.bus;
  // A circular terminal needs room for the outermost front body corner
  // of the turning bus including the sample pad and polygon chord loss.
  const rad=terminal?Math.ceil(Math.hypot(turnRadius+bus.width/2+PAD,bus.front+PAD)/Math.cos(Math.PI/24)/SIZE_STEP)*SIZE_STEP:B+.2;
  // A small non-terminal centre radius above B avoids collinear tangent
  // vertices in offset polygon clipping; this is far smaller than the
  // previous fixed 5.6 m disk plus 14 m core.
  const throat=terminal?1:P.crossing;
  // The smooth cubic lane shift has maximum curvature 6*delta/reach²
  // at its endpoints. Preserve the existing minimum vehicle radius there
  // too; the circular turnaround itself keeps its original radius.
  const shiftReach=terminal?Math.sqrt(6*(turnRadius-P.lane/2)*Math.max(...Object.values(VEHICLE_PROFILES).map(v=>v.minRadius))):0;
  let lower=Math.max(rad,shiftReach-throat);
  if(!terminal)for(let i=0;i<ports.length;i++)for(let k=i+1;k<ports.length;k++){
    const gap=Math.acos(Math.max(-1,Math.min(1,ports[i].x*ports[k].x+ports[i].z*ports[k].z)));
    lower=Math.max(lower,R/Math.tan(gap/2)+.01);
  }
  for(let core=Math.ceil(lower/SIZE_STEP)*SIZE_STEP;core+throat<=MAX_REACH+EPS;core+=SIZE_STEP){
    const reach=core+throat;
    let j;
    try{j=junctionGeometry(n,P,{core,reach,rad});}catch(e){if(!String(e.message).startsWith('Invalid streets:'))throw e;continue;}
    if(!guidesFit(j,P))continue;
    const paths=[];let fits=true;
    turns:for(const {d:a} of j.ports)for(const {d:b} of j.ports)if(a!==b||j.terminal){
      let path;try{path=genericTurn(j,a,b,P);}catch(e){if(e.message!=='Turn tangent outside angled junction')throw e;fits=false;break turns;}
      for(const profile of Object.values(VEHICLE_PROFILES)){
        if(path.radius!==null&&path.radius<profile.minRadius){fits=false;break turns;}
        for(const p of path.poses){
          const points=vehicleBody(p,profile,PAD).map(([x,z])=>({x,z}));
          if(!bodyFits(j.road,points)){fits=false;break turns;}
        }
      }
      paths.push({from:a,to:b,...path});
    }
    if(fits)return {...j,paths};
  }
  throw Error('Invalid streets: no compact junction clearance '+n.id);
}
function genericTemplate(n,P,mask){
  const j=n.junction,paths=[],cells=[];
  for(const path of j.paths){
    const occupancy=new Set(),crossArms=new Set(j.crossings.length?[path.from,path.to]:[]),v=VEHICLE_PROFILES.bus;
    for(const p of path.poses){
      const body=vehicleBody(p,v,PAD);
      envelopeCells(body,occupancy,true);
      if(j.crossings.length){
        const shape=polygon(body.map(([x,z])=>({x,z})));
        for(const c of j.crossings)if(!crossArms.has(c.d)&&overlap(shape,c.shape,WALK_RADIUS,true))crossArms.add(c.d);
      }
    }
    cells.push(occupancy);paths.push({...path,crossArms:[...crossArms].sort((a,b)=>a-b),conflicts:[]});
  }
  for(let i=0;i<paths.length;i++)for(let k=i;k<paths.length;k++){
    let conflict=i===k;
    if(!conflict)for(const cell of cells[i])if(cells[k].has(cell)){conflict=true;break;}
    if(conflict){paths[i].conflicts.push(k);if(i!==k)paths[k].conflicts.push(i);}
  }
  return {mask,paths};
}
function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){for(const v of Object.values(o))deepFreeze(v);Object.freeze(o);}return o;}
export function compileVehicleNetwork(nodes,P){
  const junctions=[],templates={};
  for(const n of sorted(nodes.values())){
    let mask=0;for(const d of n.arms.keys())mask|=1<<d;
    const key=n.continuation?'bend-'+n.id:n.junction?'junction-'+n.id:mask;
    const template=n.continuation?{mask,paths:n.continuation.paths.map((p,i)=>({...p,conflicts:[i]}))}:n.junction?genericTemplate(n,P,mask):vehicleTemplate(mask,P);templates[key]=template;
    const turns=template.paths.map((p,index)=>{
      const a=n.arms.get(p.from),b=n.arms.get(p.to);
      return {id:n.id+':turn:'+p.from+':'+p.to,index,
        fromLane:a.id+'-lane-'+(a.b===n?1:-1),toLane:b.id+'-lane-'+(b.a===n?1:-1)};
    });
    junctions.push({id:n.id,x:n.x,z:n.z,mask,markedCrossings:hasMarkedCrossings(n.arms.size),turns,...(n.continuation?{generic:true,terminal:false,continuation:true,template:key,reach:n.continuation.reach,radius:n.continuation.radius}:n.junction?{generic:true,terminal:n.junction.terminal,template:key,reach:n.junction.reach,core:n.junction.core}:n.angle?{angle:n.angle}:{})});
  }
  return {templates,junctions};
}
