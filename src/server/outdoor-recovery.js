// Sparse, bounded second-tier outdoor perception and temporary path search.
// Ordinary walkers keep FreeWalking's original cheap steering. No route,
// activity, collision or vehicle reservation ownership is transferred here.
import {WALK_RADIUS} from '../shared/mobility.js';
import {anyNearby} from './vehicle-collision.js';
import {isRoad,SURFACE_NAMES} from './walking-space.js';

export const OUTDOOR_RECOVERY=Object.freeze({
  after:3,medium:8,wide:18,reaches:Object.freeze([4,6,10]),
  searchesPerSecond:180,retry:1.25,memorySeconds:45,maxMemories:4,
  moved:.65,turned:Math.cos(Math.PI/12),maxNodes:20,maxProbes:110,maxLegs:4,
  refugeHold:.8
});
const P=OUTDOOR_RECOVERY,PI=Math.PI,dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const point=(x,z)=>({x,z}),sideNames=['left','right','front','rear'];
const blank=()=>Object.fromEntries(sideNames.map(s=>[s,{attempts:0,failures:0}]));
const bounds=(x,z,nx,nz,pad)=>({minX:Math.min(x,nx)-pad,maxX:Math.max(x,nx)+pad,minZ:Math.min(z,nz)-pad,maxZ:Math.max(z,nz)+pad});
const passSide=(o,p,dx,dz)=>{
  const x=p.x-o.x,z=p.z-o.z,along=x*(o.dx??dx)+z*(o.dz??dz),side=-x*(o.dz??dz)+z*(o.dx??dx);
  return Math.abs(side)>Math.abs(along)*.65?side>0?'right':'left':along>0?'front':'rear';
};
function rectShape(r){return {kind:'static',id:r.id,x:(r.minX+r.maxX)/2,z:(r.minZ+r.maxZ)/2,dx:1,dz:0,front:(r.maxX-r.minX)/2,rear:(r.maxX-r.minX)/2,half:(r.maxZ-r.minZ)/2};}

export class OutdoorRecovery{
  constructor(f){
    this.f=f;this.k=f.k;this.people=new Map();this.budget=Math.ceil(P.searchesPerSecond/this.k.config.hz);this.remaining=this.budget;
    this.counters={searches:0,searchDeferred:0,searchFailures:0,probes:0,expanded4:0,expanded6:0,expanded10:0,
      shapedPlans:0,widePlans:0,yieldPlans:0,completed:0,blocked:0,cancelled:0,sideChanges:0,
      memoriesInvalidated:0,reservedEscapes:0,egressYieldSteps:0};
  }
  ticks(s){return Math.max(1,Math.ceil(s*this.k.config.hz));}
  beginTick(){
    this.remaining=this.budget;
    if(this.k.tick%this.ticks(5)===0)for(const [id,r] of this.people){
      const before=r.entries.length;r.entries=r.entries.filter(o=>this.valid(o));this.counters.memoriesInvalidated+=before-r.entries.length;
      if(!r.entries.length&&this.k.tick-(r.last?.tick??0)>this.ticks(60))this.people.delete(id);
    }
  }
  remove(id){this.people.delete(id);}
  valid(o){
    if(o.until<=this.k.tick)return false;
    if(o.kind==='vehicle'){
      const v=this.k.traffic?.byId(o.id);return !!v&&dist(v.pose,o)<P.moved&&v.pose.dx*o.dx+v.pose.dz*o.dz>P.turned;
    }
    if(o.kind==='person'){
      const i=this.k.slots.get(o.id);return i!==undefined&&Math.hypot(this.k.x[i]-o.x,this.k.z[i]-o.z)<P.moved;
    }
    return true;
  }
  perception(i,angle,distance,reach){
    const k=this.k,x=k.x[i],z=k.z[i],dx=Math.cos(angle),dz=Math.sin(angle),d=Math.min(reach,distance),nx=x+dx*d,nz=z+dz*d;
    const found=k.traffic?.walkingObstacle(i,x,z,nx,nz,reach);
    if(found){
      const {v,yielding}=found,p=v.pose;
      return {kind:'vehicle',id:v.id,type:v.name,x:p.x,z:p.z,dx:p.dx,dz:p.dz,front:v.profile.front,rear:v.profile.rear,half:v.profile.width/2,yielding};
    }
    let best=null,score=Infinity;
    anyNearby(k.grid,bounds(x,z,nx,nz,2*WALK_RADIUS),j=>{
      if(i===j)return false;
      const ax=k.x[j]-x,az=k.z[j]-z,t=Math.max(0,Math.min(d,ax*dx+az*dz));
      if((ax-t*dx)**2+(az-t*dz)**2>=(2*WALK_RADIUS+.03)**2)return false;
      const n=Math.hypot(ax,az);
      if(n<score||(n===score&&k.id[j]<best.id)){score=n;best={kind:'person',id:k.id[j],x:k.x[j],z:k.z[j],dx,dz,front:WALK_RADIUS,rear:WALK_RADIUS,half:WALK_RADIUS};}
      return false;
    });
    const solid=this.f.space.blockingSolid(x,z,nx,nz);
    if(solid){const o=rectShape(solid);if(!best||Math.max(0,dist(o,{x,z})-Math.hypot(o.front,o.half))<score)best=o;}
    // Unknown obstruction (crowd, boundary, or a locked crossing). Keep
    // the memory local to its physical position, not the entire graph link.
    return best??{kind:'space',id:k.street.net.links[k.walkLink[i]].id,x:x+dx*.4,z:z+dz*.4,dx,dz};
  }
  memory(id,o){
    let r=this.people.get(id);if(!r)this.people.set(id,r={entries:[],nextSearch:0,last:null});
    const before=r.entries.length;r.entries=r.entries.filter(e=>this.valid(e));this.counters.memoriesInvalidated+=before-r.entries.length;
    const old=r.entries.find(e=>e.kind===o.kind&&e.id===o.id&&(o.kind!=='space'||dist(e,o)<1.2));
    if(old){old.until=this.k.tick+this.ticks(P.memorySeconds);return old;}
    if(r.entries.length>=P.maxMemories)r.entries.shift();
    const e={kind:o.kind,id:o.id,type:o.type,x:o.x,z:o.z,dx:o.dx,dz:o.dz,until:this.k.tick+this.ticks(P.memorySeconds),sides:blank(),lastSide:null,failedSearches:0};
    r.entries.push(e);return e;
  }
  // Candidate goals are either a real refuge, or a point that advances
  // toward the existing waypoint. The bounded visibility search can bend
  // around corners; only the already-authoritative sweep probe creates edges.
  search(i,o,mem,angle,distance,reach,egressVehicle){
    const k=this.k,f=this.f,x=k.x[i],z=k.z[i],origin=point(x,z),dx=Math.cos(angle),dz=Math.sin(angle);
    const goal=point(x+dx*distance,z+dz*distance),v=o.yielding?k.traffic.byId(o.id):null;
    const nodes=[origin],add=(p)=>{
      if(nodes.length>=P.maxNodes||dist(origin,p)>reach+.0001||nodes.some(q=>dist(q,p)<.14))return;
      nodes.push(p);
    };
    // Actual waypoint when local, then padded outline corners and the
    // nearest points along each side (rectangle or conservative person box).
    add(point(x+dx*Math.min(distance,reach),z+dz*Math.min(distance,reach)));
    if(o.front!==undefined){
      const pad=WALK_RADIUS+.19,a=-o.rear-pad,b=o.front+pad,w=o.half+pad,
        world=(u,t)=>point(o.x+u*o.dx-t*o.dz,o.z+u*o.dz+t*o.dx),
        u=(x-o.x)*o.dx+(z-o.z)*o.dz,t=-(x-o.x)*o.dz+(z-o.z)*o.dx;
      for(const side of [-1,1]){
        add(world(Math.max(a,Math.min(b,u)),side*w));add(world(a,side*w));add(world(b,side*w));
      }
      add(world(a,Math.max(-w,Math.min(w,t))));add(world(b,Math.max(-w,Math.min(w,t))));
    }
    // Directional refuges and short intermediate points for packed crowds.
    // Prioritize radial candidates at full range; alternate sides.
    for(const d of [reach,Math.min(1.3,reach*.4)])for(const a of [PI/3,-PI/3,PI/2,-PI/2,2*PI/3,-2*PI/3,PI,0]){
      if(nodes.length>=P.maxNodes)break;
      add(point(x+Math.cos(angle+a)*d,z+Math.sin(angle+a)*d));
    }
    // Shortest paths over this small set. Direction matters for entry
    // rules, so probe directed edges; one fixed global per-search cap.
    const n=nodes.length,cost=new Float64Array(n).fill(Infinity),parent=new Int16Array(n).fill(-1),legs=new Uint8Array(n),visited=new Uint8Array(n);
    cost[0]=0;let probes=0,best=null,score=-Infinity;
    const check=(a,b)=>{
      if(probes>=P.maxProbes)return false;
      probes++;return f.probe(i,a.x,a.z,b.x,b.z,egressVehicle,!!v);
    };
    for(let iter=0;iter<n;iter++){
      let a=-1;for(let j=0;j<n;j++)if(!visited[j]&&Number.isFinite(cost[j])&&(a<0||cost[j]<cost[a]))a=j;
      if(a<0)break;visited[a]=1;
      if(a){
        const p=nodes[a],forward=distance-dist(p,goal),surface=f.surface(i,p.x,p.z),progress=dist(origin,p);
        const path=[];let j=a;while(j>0){path.push(nodes[j]);j=parent[j];}path.reverse();
        // Remember the actual flank used, not merely the final point;
        // two different paths can reach the same forward-side refuge.
        const flank=o.half===undefined?null:path.find(q=>{
          const ax=q.x-o.x,az=q.z-o.z,u=ax*o.dx+az*o.dz,w=-ax*o.dz+az*o.dx;
          return Math.abs(w)>=o.half+WALK_RADIUS&&u>=-o.rear-WALK_RADIUS-.3&&u<=o.front+WALK_RADIUS+.3;
        });
        const side=flank?(-(flank.x-o.x)*o.dz+(flank.z-o.z)*o.dx>0?'right':'left'):passSide(o,path[0],dx,dz);
        const refuge=v&&progress>.45&&k.traffic.remainingClear(v,p.x,p.z,p.x,p.z,v.grant?Infinity:3)&&
          !v.grant?.turn.crossings.some(c=>p.x>=c.rect.minX-.12&&p.x<=c.rect.maxX+.12&&p.z>=c.rect.minZ-.12&&p.z<=c.rect.maxZ+.12);
        // Never deliberately park in the other vehicle's future path.
        // Pavement is preferred, especially when yielding to a moving lane.
        const leads=forward>.30&&check(p,point(p.x+(goal.x-p.x)*Math.min(1,1.2/Math.max(.001,dist(p,goal))),p.z+(goal.z-p.z)*Math.min(1,1.2/Math.max(.001,dist(p,goal)))));
        const value=v?(refuge?100-cost[a]+(isRoad(surface)?-2:2)+.2*forward:-Infinity):
          forward>.30?3*forward+(leads?2:0)-.45*cost[a]:
          progress>1.2?-.8*cost[a]+.3*progress:-Infinity;
        const penalty=mem.sides[side].failures*1.1+mem.sides[side].attempts*.12;
        if(value-penalty>score){
          if(j===0&&path.length<=P.maxLegs){best={path,side,surface:SURFACE_NAMES[surface],kind:v?'yield':o.kind==='space'?'wide':'shape',egressVehicle};score=value-penalty;}
        }
      }
      if(legs[a]>=P.maxLegs||probes>=P.maxProbes)continue;
      for(let b=1;b<n&&probes<P.maxProbes;b++){
        if(visited[b]||b===a)continue;const span=dist(nodes[a],nodes[b]);
        if(span<.14)continue;
        const c=cost[a]+span*f.targetCost(i,nodes[a].x,nodes[a].z,nodes[b].x,nodes[b].z);
        if(c>=cost[b]||c>reach*3||!check(nodes[a],nodes[b]))continue;
        cost[b]=c;parent[b]=a;legs[b]=legs[a]+1;
      }
    }
    this.counters.probes+=probes;return best;
  }
  attempt(i,s,angle,distance,stale){
    const k=this.k,id=k.id[i],prefs=this.f.preferences.get(id),admitted=k.traffic?.egress.has(id);
    // Personality increases the willingness to spend longer on the cheap
    // approach; physical clearance is never altered by personality.
    const multiplier=.85+.3*prefs.patience;
    if(!admitted&&stale<P.after*multiplier)return false;
    const r=this.people.get(id);if(r&&r.nextSearch>k.tick)return false;
    if(this.remaining<=0){this.counters.searchDeferred++;return false;}
    this.remaining--;const reach=stale>=P.wide*multiplier?10:stale>=P.medium*multiplier?6:4;
    this.counters.searches++;this.counters['expanded'+reach]++;
    const o=this.perception(i,angle,distance,reach),mem=this.memory(id,o),record=this.people.get(id);
    record.nextSearch=k.tick+this.ticks(P.retry+.5*prefs.patience);
    const v=o.yielding?k.traffic.byId(o.id):null;
    // Escape through a locked marked crossing is reserved for the actual
    // mutually blocked stopped holder, not a shortcut for other walkers.
    const egressVehicle=v&&k.traffic.canOfferEscape(v,id)?v.id:0;
    const candidate=this.search(i,o,mem,angle,distance,reach,egressVehicle);
    record.last={tick:k.tick,reach,obstacle:{kind:o.kind,id:o.id,type:o.type,x:o.x,z:o.z},kind:candidate?.kind??'unavailable',
      side:candidate?.side??null,path:candidate?.path??[],result:candidate?'planned':'No clear local path'};
    if(!candidate){mem.failedSearches++;this.counters.searchFailures++;return false;}
    const {path,side,kind}=candidate,first=path[0];
    if(mem.lastSide&&mem.lastSide!==side)this.counters.sideChanges++;
    mem.lastSide=side;mem.sides[side].attempts++;
    // A linked list keeps the existing temporary detour ownership and
    // read-only N inspector. Actual steps re-test all hard constraints.
    let target=null;for(let j=path.length-1;j>=0;j--){
      const from=j?path[j-1]:{x:k.x[i],z:k.z[i]};
      target=this.f.approvedLeg(i,from.x,from.z,path[j],target);
    }
    s.freePlan={kind,egressVehicle,side,obstacle:record.last.obstacle,started:k.tick,forward:s.bestForward,reach};
    s.freeReason=this.f.decisionReason(i,s,kind==='yield');s.freeTarget=target;s.headingUntil=s.holdUntil=0;s.mode=kind==='yield'?'vehicle-yield':'expanded-detour';
    const dx=first.x-k.x[i],dz=first.z-k.z[i];
    if(!k.tryMove(i,Math.atan2(dz,dx),Math.min(k.speed[i]*this.f.factor(i)/k.config.hz,Math.hypot(dx,dz)))){
      this.finish(i,s,'blocked');s.freeTarget=null;s.freeReason=null;return false;
    }
    this.f.endCrossingWait(id);
    this.counters[kind==='yield'?'yieldPlans':kind==='shape'?'shapedPlans':'widePlans']++;
    this.f.counters.detours++;
    this.f.last.set(id,{tick:k.tick,reason:kind==='yield'?'Step aside for obstructed vehicle':'Expanded physical detour',target,surface:candidate.surface});
    return true;
  }
  finish(i,s,result){
    const plan=s.freePlan;if(!plan)return;s.freePlan=null;
    const k=this.k,id=k.id[i],r=this.people.get(id),mem=r?.entries.find(e=>e.kind===plan.obstacle.kind&&e.id===plan.obstacle.id&&(e.kind!=='space'||dist(e,plan.obstacle)<1.2));
    this.counters[result]++;
    if(mem&&this.valid(mem)&&(result==='blocked'||result==='completed'&&plan.kind!=='yield'&&s.bestForward>=plan.forward-.2))mem.sides[plan.side].failures++;
    if(r?.last)r.last.result=result;
    if(result==='completed'&&plan.kind==='yield'){
      // Brief personality-dependent pause at a real refuge; no forced
      // vehicle release or guaranteed clearance. Resume normal goal.
      s.holdUntil=k.tick+this.ticks(P.refugeHold+.9*this.f.preferences.get(id).patience);s.mode='vehicle-yield';
    }
  }
  inspect(id){
    const r=this.people.get(id);return {last:r?.last??null,memories:(r?.entries??[]).filter(o=>this.valid(o)).map(o=>({kind:o.kind,id:o.id,type:o.type,position:{x:o.x,z:o.z},
      sides:o.sides,lastSide:o.lastSide,failedSearches:o.failedSearches,remainingSeconds:(o.until-this.k.tick)/this.k.config.hz}))};
  }
  stats(){
    let remembering=0,active=0;for(const r of this.people.values())if(r.entries.some(o=>this.valid(o)))remembering++;
    for(const s of this.k.recovery.states.values())if(s.freePlan)active++;
    return {...this.counters,searchBudget:this.budget,remembering,active,escaping:this.k.traffic?.egress.size??0};
  }
  verify(){return [...this.people].every(([id,r])=>this.k.slots.has(id)&&r.entries.length<=P.maxMemories);}
  digest(){return [...this.people].sort((a,b)=>a[0]-b[0]);}
}
