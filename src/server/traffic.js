import {DriveThroughs} from './drive-through.js';
import {inspectTraffic} from './traffic-inspection.js';
import {buildDrivingLanes,lanePose,aheadPose,laneSegment,curvedAhead} from './traffic-lanes.js';
export {lanePose} from './traffic-lanes.js';
import {rotate} from '../shared/planar.js';
import {VEHICLE_PROFILES,WALK_RADIUS,vehicleBody,inRect} from '../shared/mobility.js';
import {MAX_SNAPSHOT_VEHICLES,MAX_VEHICLES_PER_TYPE} from '../shared/protocol.js';
import {SpatialGrid} from './grid.js';
import {SURFACE,isRoad} from './walking-space.js';
import {FREE_WALK_POLICY} from './free-walking.js';
import {boundsOf,expand,anyNearby,overlaps,circleOverlaps,sweptBody,segmentRect,segmentRectRange,segmentHitsHull,walkerHitsVehicle} from './vehicle-collision.js';

export {MAX_VEHICLES_PER_TYPE};
export const MAX_VEHICLES=MAX_SNAPSHOT_VEHICLES,DEFAULT_CARS=16,DEFAULT_BUSES=4;
const REVIEW_RADIUS=220;
const SAFE_GAP=1.4,RELEASE_GAP=.25,MAX_SUBSTEP=.08,AXLE_REACH=4.5,EPS=1e-7;
const WAIT_REASONS=['pedestrian','conflict','exit','leader','vehicle-clearance','pedestrian-clearance'];
const SPEED={car:8,bus:6},TURN_SPEED={car:3.5,bus:3},ACCEL={car:2,bus:1.2},BRAKE=3.5;

function buildMotion(path){
  const cumulative=[0];for(let i=1;i<path.poses.length;i++){const a=path.poses[i-1],b=path.poses[i];cumulative.push(cumulative.at(-1)+Math.hypot(b.x-a.x,b.z-a.z));}
  return {poses:path.poses,cumulative,length:cumulative.at(-1)};
}
function turnPose(turn,s){
  const m=turn.motion,cs=m.cumulative;let lo=0,hi=cs.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(cs[mid]<=s)lo=mid;else hi=mid;}
  const a=m.poses[lo],b=m.poses[hi],t=Math.max(0,Math.min(1,(s-cs[lo])/(cs[hi]-cs[lo])));
  const dx=a.dx+(b.dx-a.dx)*t,dz=a.dz+(b.dz-a.dz)*t,d=Math.hypot(dx,dz);
  if(!turn.junction.angle)return {x:turn.junction.x+a.x+(b.x-a.x)*t,z:turn.junction.z+a.z+(b.z-a.z)*t,dx:dx/d,dz:dz/d};
  const p={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},dir={x:dx/d,z:dz/d};
  const r=turn.junction.angle?rotate(p,turn.junction.angle):p,v=turn.junction.angle?rotate(dir,turn.junction.angle):dir;return {x:turn.junction.x+r.x,z:turn.junction.z+r.z,dx:v.x,dz:v.z};
}
const axisDist=(l,p)=>Math.hypot(p.x-l.to.x,p.z-l.to.z);

// Small single-writer test fleet. All poses come from the road compiler's
// lanes and rear-axle connectors. Reservations are held until actual clearance.
export class Traffic {
  constructor(kernel,cars,buses){
    this.k=kernel;const c=kernel.world.streetGeometry;
    this.randomState=(kernel.config.seed^0xb7d5a829)>>>0;this.vehicles=[];this.junctions=[];this.turns=[];
    const driving=buildDrivingLanes(c);this.lanes=driving.lanes;
    this.lanesBySegment=driving.bySegment;
    const lanesById=this.lanesBySegment;
    this.crossings=c.crossings.map((r,i)=>({id:r.id,i,rect:expand(r,WALK_RADIUS+.02),locks:new Set(),requested:0}));
    const crossingById=new Map(this.crossings.map(c=>[c.id,c]));
    this.walkCross=new Int32Array(c.pedestrian.links.length).fill(-1);
    for(const [i,l] of c.pedestrian.links.entries())if(l.kind==='crossing'){
      const r=crossingById.get(l.id.replace(/:side:(\d)$/,'-cross-$1'));
      if(!r)throw Error('Crossing has no physical region '+l.id);this.walkCross[i]=r.i;
    }
    const motions=new Map();
    for(const j of c.vehicle.junctions){
      if(j.continuation)continue; // ordinary lane, no grant, hold point or exit reservation
      const junction={id:j.id,x:j.x,z:j.z,angle:j.angle,markedCrossings:j.markedCrossings,grants:new Set(),turns:[]};this.junctions.push(junction);
      const template=c.vehicle.templates[j.template??j.mask];
      for(const record of j.turns){
        const p=template.paths[record.index];
        if(!motions.has(p))motions.set(p,buildMotion(p));
        const from=lanesById.get(record.fromLane),to=lanesById.get(record.toLane);
        const turn={id:record.id,index:record.index,junction,from,to,path:p,motion:motions.get(p),
          crossings:p.crossArms.map(d=>crossingById.get(j.id+'-cross-'+d))};
        if(turn.crossings.some(x=>!x))throw Error('Unmapped turn crossing '+turn.id);
        from.turns.push(turn);junction.turns.push(turn);this.turns.push(turn);
      }
    }
    for(const l of this.lanes)if(l.loop?l.turns.length:!l.turns.length)throw Error('Invalid driving chain terminus '+l.id);
    this.grid=new SpatialGrid(kernel.world.bounds,Math.max(64,cars+buses),12);
    this.waitingPedIds=new Set();this.egress=new Map();this.egressHolders=new Map();this.grantSweeps=new WeakMap();
    this.lastTurnTick=null;
    this.statsData={turnsCompleted:0,grants:0,alternateTurns:0,pedestrianYields:0,vehicleYields:0,crossingsCleared:0,compatibleGrants:0,collisionStops:0,exitWaits:0,conflictWaits:0,leaderWaits:0,maxVehicleWaitSeconds:0,maxPedestrianWaitSeconds:0};
    this.pedWaitRun=new Map();this.pedWaitingNow=0;this.vehicleWaitingNow=0;
    const total=cars+buses,types=Array.from({length:total},(_,i)=>i<buses?'bus':'car');
    this.center={x:(kernel.world.bounds.minX+kernel.world.bounds.maxX)/2,z:(kernel.world.bounds.minZ+kernel.world.bounds.maxZ)/2};
    this.distribution=kernel.config.trafficDistribution??'centralized';
    // Centralized preserves the original seeded stress experiment. Distributed
    // samples the entire lane network even for a small fleet.
    const pool=this.lanes.flatMap(lane=>lane.segments.map(segment=>({lane,segment,to:lanePose(lane,segment.end),i:lane.i})))
      .sort((a,b)=>axisDist(a,this.center)-axisDist(b,this.center)||a.i-b.i||a.segment.start-b.segment.start);
    const preferred=this.distribution==='distributed'?pool:pool.slice(0,Math.min(pool.length,Math.max(12,total*3)));
    for(const name of types)this.spawn(name,preferred,pool);
    this.driveThroughs=c.driveThroughs?.length?new DriveThroughs(this,c):null;
  }
  random(){
    let t=this.randomState=(this.randomState+0x6d2b79f5)>>>0;
    t=Math.imul(t^(t>>>15),1|t);t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  }
  hotBytes(){return this.grid.head.byteLength+this.grid.next.byteLength+this.grid.prev.byteLength+this.grid.cell.byteLength+this.walkCross.byteLength+this.vehicles.length*WAIT_REASONS.length*4;}
  pose(v){return v.pose;}
  chooseTurn(v){
    if(this.driveThroughs){v.drivePlan=null;v.driveSeen=null;}
    if(v.lane.loop){v.next=null;return;}
    let choices=v.lane.turns;if(!choices.length)throw Error('Lane has no validated continuation '+v.lane.id);
    // Test fleet stays broadly around the review area, not a passenger route.
    if(this.distribution==='centralized'&&axisDist(v.lane,this.center)>REVIEW_RADIUS){
      const closer=choices.filter(t=>axisDist(t.to,this.center)<axisDist(v.lane,this.center)-1);
      if(closer.length)choices=closer;
    }
    v.next=choices[Math.floor(this.random()*choices.length)];
  }
  spawn(name,preferred,pool=preferred){
    if(this.vehicles.length>=MAX_VEHICLES)throw Error('Vehicle capacity exhausted');
    const profile=VEHICLE_PROFILES[name];if(!profile)throw Error('Unknown vehicle profile');
    for(let i=0;i<1200;i++){
      const choices=i<600?preferred:pool,{lane:l,segment}=choices[Math.floor(this.random()*choices.length)];
      const min=Math.max(segment.start,l.loop?0:profile.rear+RELEASE_GAP),max=Math.min(segment.end,l.loop?l.length-.25:l.stops[name]-.25);if(max<min)continue;
      const s=min+this.random()*(max-min),p=lanePose(l,s);
      const body=vehicleBody(p,profile);
      if(this.bodyBlocked(-1,vehicleBody(p,profile,.25),true))continue;
      // Reserve a normal rear/front following gap for initial same-lane placement.
      if([...l.occupants].some(j=>{const v=this.vehicles[j];if(l.loop){const forward=(v.s-s+l.length)%l.length,back=(s-v.s+l.length)%l.length;return forward-v.profile.rear-profile.front<SAFE_GAP||back-profile.rear-v.profile.front<SAFE_GAP;}return s>=v.s?s-profile.rear-v.s-v.profile.front<SAFE_GAP:v.s-v.profile.rear-s-profile.front<SAFE_GAP;}))continue;
      const slot=this.vehicles.length,v={slot,id:0x80000001+slot,type:name==='car'?1:2,name,profile,lane:l,s,phase:'lane',pose:p,body,speed:0,next:null,grant:null,alternateTurns:0,lastAlternate:null,waitSince:0,waitReason:'',stoppedTicks:0,blockerId:0,blockerKind:'',blockerAt:'',blockerDetail:'',blockerLockId:0,leaderId:0,waitBlockerChanges:0,lastWaitBlockerId:0,lastWaitBlockerAt:'',lastWaitBlockerKind:'',waitPedRequests:0,waitCounts:new Uint32Array(WAIT_REASONS.length),waitLocation:'',longest:null};
      this.chooseTurn(v);this.vehicles.push(v);l.occupants.add(slot);this.grid.insert(slot,p.x,p.z);return v;
    }
    throw Error('Cannot spawn test fleet with clearance; lower car/bus count or increase map size');
  }
  beginTick(){
    for(const c of this.crossings)c.requested=0;
    this.waitingPedIds.clear();this.pedWaitingNow=0;this.vehicleWaitingNow=0;
    for(const v of this.vehicles)this.clearBlock(v);
  }
  clearBlock(v){
    v.waitReason='';v.blockerId=v.blockerLockId=0;v.blockerKind=v.blockerAt=v.blockerDetail='';
  }
  crossOccupant(c,check=null){
    const k=this.k,r=c.rect;let id=0;
    anyNearby(k.grid,r,i=>{
      if(!inRect(r,k.x[i],k.z[i]))return false;
      id=k.id[i];
      if(!check)return true;
      check.blockers.push({kind:'pedestrian',id,at:c.id,detail:'crossing-occupied'});
      return false;
    });
    return id;
  }
  crossOccupied(c){return !!this.crossOccupant(c);}
  safeLockedOccupants(c){
    const k=this.k;
    return !anyNearby(k.grid,c.rect,i=>inRect(c.rect,k.x[i],k.z[i])&&
      (()=>{
        const owner=this.byId(this.egress.get(k.id[i])?.get(c.i));
        return !owner||!c.locks.has(owner.slot)||owner.speed>=.05||!this.egressHolders.get(owner.id)?.has(k.id[i])||
          !this.reservedEscapeClear(c,k.x[i],k.z[i],k.x[i],k.z[i],owner.slot);
      })());
  }
  recordBlock(v,kind,id,at,detail){
    if(v.waitReason)return;
    v.blockerKind=kind;v.blockerId=id;v.blockerAt=at;v.blockerDetail=detail;
  }
  canWalk(i,x,z,nx,nz){
    const k=this.k,ci=this.walkCross[k.walkLink[i]];
    // Noncrossing corridors were compiled wholly outside swept road space.
    if(ci<0)return !this.driveThroughs||this.driveThroughs.walkClear(x,z,nx,nz);
    const c=this.crossings[ci],r=c.rect,enter=!inRect(r,x,z)&&segmentRect(x,z,nx,nz,r);
    if(enter){
      if(!c.requested)c.requested=k.id[i];
      if(c.locks.size){
        if(!this.waitingPedIds.has(k.id[i])){this.waitingPedIds.add(k.id[i]);this.statsData.pedestrianYields++;this.pedWaitingNow++;}
        return false;
      }
    }
    const query={minX:Math.min(x,nx)-AXLE_REACH-WALK_RADIUS,maxX:Math.max(x,nx)+AXLE_REACH+WALK_RADIUS,minZ:Math.min(z,nz)-AXLE_REACH-WALK_RADIUS,maxZ:Math.max(z,nz)+AXLE_REACH+WALK_RADIUS};
    return !anyNearby(this.grid,query,j=>walkerHitsVehicle(x,z,nx,nz,this.vehicles[j].pose,this.vehicles[j].profile));
  }
  // Free walkers are classified by their actual swept positions, not
  // the graph link they happen to be following. Read-only probes never
  // request a crossing or count a wait.
  // Cold, read-only obstacle query. The previous tick's wait identity
  // survives beginTick; the current live block fields are reset before Sims.
  walkingObstacle(i,x,z,nx,nz,reach){
    const k=this.k,id=k.id[i],radius=reach+AXLE_REACH+WALK_RADIUS;
    let best=null,score=Infinity;
    anyNearby(this.grid,{minX:x-radius,maxX:x+radius,minZ:z-radius,maxZ:z+radius},j=>{
      const v=this.vehicles[j],p=v.pose,d=Math.hypot(p.x-x,p.z-z);
      if(d>radius)return false;
      const yielding=isRoad(k.walkSurface[i])&&(this.egressHolders.get(v.id)?.has(id)||
        v.stoppedTicks>0&&v.lastWaitBlockerKind==='pedestrian'&&v.lastWaitBlockerId===id&&!this.remainingClear(v,x,z,x,z,1));
      if(!yielding&&!walkerHitsVehicle(x,z,nx,nz,p,v.profile))return false;
      const value=d-(yielding?100:0);
      if(value<score||(value===score&&v.id<best.v.id)){score=value;best={v,yielding};}
      return false;
    });
    return best;
  }
  // Refuges and cooperative escapes must respect the remainder of other
  // committed movements. Cache the conservative swept
  // hulls for the whole grant (including approach and rear-clearance).
  // The cache is derived data; it is never a reservation or wait timeout.
  grantProgress(v){
    const t=v.grant.turn;return v.phase==='turn'?v.s:v.grant.exiting?t.motion.length+v.s:v.s-t.from.length;
  }
  grantEnvelope(v){
    let shapes=this.grantSweeps.get(v.grant);if(shapes)return shapes;
    const t=v.grant.turn,start=t.from.stops[v.name]-t.from.length,end=t.motion.length+v.profile.rear+RELEASE_GAP;
    const pose=s=>s<0?lanePose(t.from,t.from.length+s):s<=t.motion.length?turnPose(t,s):lanePose(t.to,s-t.motion.length);
    shapes=[];
    for(const [from,to] of [[start,0],[0,t.motion.length],[t.motion.length,end]]){
      for(let a=from;a<to-EPS;){
        const b=Math.min(to,a+MAX_SUBSTEP),poly=sweptBody(pose(a),pose(b),v.profile);
        shapes.push({from:a,to:b,poly,bounds:boundsOf(poly,WALK_RADIUS+.05)});a=b;
      }
    }
    this.grantSweeps.set(v.grant,shapes);return shapes;
  }
  remainingClear(v,x,z,nx,nz,horizon=Infinity){
    if(!v.grant){
      const end=v.lane.loop?v.s+Math.min(3,horizon):Math.min(v.lane.length,v.s+Math.min(3,horizon));
      if(curvedAhead(v.lane,v.s,end)){
        for(let s=v.s;s<end-EPS;){const next=Math.min(s+.25,end),poly=sweptBody(aheadPose(v.lane,s),aheadPose(v.lane,next),v.profile);if(segmentHitsHull(x,z,nx,nz,poly,WALK_RADIUS+.05))return false;s=next;}
        return !walkerHitsVehicle(x,z,nx,nz,v.pose,v.profile);
      }
      const poly=sweptBody(v.pose,aheadPose(v.lane,end),v.profile);
      return !segmentHitsHull(x,z,nx,nz,poly,WALK_RADIUS+.05);
    }
    const s=this.grantProgress(v),end=s+horizon;
    for(const a of this.grantEnvelope(v)){
      if(a.to<s-EPS||a.from>end+EPS||!segmentRect(x,z,nx,nz,a.bounds))continue;
      if(segmentHitsHull(x,z,nx,nz,a.poly,WALK_RADIUS+.05))return false;
    }
    return true;
  }
  // The portion inside the reserved rectangle must be outside all other
  // lock holders' remaining envelopes. The cooperating owner stays stopped
  // while the admitted walker occupies its crossing. The ordinary body
  // and moving-vehicle sweeps still check the ENTIRE movement.
  reservedEscapeClear(c,x,z,nx,nz,stoppedSlot=-1){
    const r=segmentRectRange(x,z,nx,nz,c.rect);if(!r)return true;
    const dx=nx-x,dz=nz-z,a=x+dx*r[0],b=z+dz*r[0],p=x+dx*r[1],q=z+dz*r[1];
    for(const slot of c.locks)if(slot!==stoppedSlot&&!this.remainingClear(this.vehicles[slot],a,b,p,q))return false;
    return true;
  }
  noteWalkingMove(id,x,z){
    const records=this.egress.get(id);if(!records)return;
    for(const [ci,owner] of records)if(!this.crossings[ci].locks.size||!inRect(this.crossings[ci].rect,x,z)){
      records.delete(ci);
      if(![...records.values()].includes(owner)){
        const holders=this.egressHolders.get(owner);holders?.delete(id);if(!holders?.size)this.egressHolders.delete(owner);
      }
    }
    if(!records.size)this.egress.delete(id);
  }
  forgetWalker(id){
    for(const owner of this.egress.get(id)?.values()??[]){
      const holders=this.egressHolders.get(owner);holders?.delete(id);if(!holders?.size)this.egressHolders.delete(owner);
    }
    this.egress.delete(id);
  }
  // A stopped vehicle may cooperate with the specific road walker it
  // cannot pass. Once the walker enters its locked crossing, the grant
  // remains owned but the vehicle yields until real physical egress.
  // Other compatible grant holders must have a clear remaining sweep.
  canOfferEscape(v,id){
    return !!v?.grant&&v.speed<.05&&(this.egressHolders.get(v.id)?.has(id)||
      v.stoppedTicks>0&&v.lastWaitBlockerKind==='pedestrian'&&v.lastWaitBlockerId===id);
  }
  canWalkFree(i,x,z,nx,nz,record=false,egressVehicle=0){
    const k=this.k,f=k.free,l=k.street.net.links[k.walkLink[i]];
    if(!f.outdoor(i))return true;
    if(this.driveThroughs&&!this.driveThroughs.walkClear(x,z,nx,nz)){if(record)f.deny(i,'vehicle body');return false;} // strict compiled doorway/interior
    const id=k.id[i],admitted=this.egress.get(id);
    if(f.ordinary(i,x,z,nx,nz)&&!admitted&&!egressVehicle)return true; // proven non-road path, excluding cut-out asphalt
    // A live marked-crossing grant is still an actual protected region,
    // even when approached from a different link or off the network.
    let crossed=-1,escapes=null;
    const from=f.surface(i,x,z),to=f.surface(i,nx,nz);
    const escape=egressVehicle&&this.byId(egressVehicle),offer=this.canOfferEscape(escape,id);
    const locked=f.space.crossingHit(x,z,nx,nz,ci=>{
      const c=this.crossings[ci];
      const inside=inRect(c.rect,x,z);
      if(c.locks.size){
        // Ordinary entries are still forbidden. A cooperating stopped
        // holder yields to its admitted escapee; all other swept paths
        // remain excluded, including while moving inside the rectangle.
        const owner=this.byId(admitted?.get(ci));
        const cooperating=owner&&c.locks.has(owner.slot)&&owner.speed<.05?owner:offer&&c.locks.has(escape.slot)?escape:null;
        if(inside)return !this.reservedEscapeClear(c,x,z,nx,nz,cooperating?.slot);
        if(!cooperating||!isRoad(from)||!this.reservedEscapeClear(c,x,z,nx,nz,cooperating.slot))return true;
        if(record&&inRect(c.rect,nx,nz)){escapes??=new Map();escapes.set(ci,cooperating.id);}
        return false;
      }
      if(!inside)crossed=ci;return false;
    });
    if(locked){
      if(record)f.deny(i,'crossing reserved');
      if(record&&!this.waitingPedIds.has(k.id[i])){this.waitingPedIds.add(k.id[i]);this.statsData.pedestrianYields++;this.pedWaitingNow++;}
      return false;
    }
    // For a new roadway entry, allow braking room for approaching traffic.
    // A walker already in the road must be able to escape; only actual
    // swept-body/marked-reservation clearance applies to further steps.
    const road=isRoad(from)||isRoad(to)||isRoad(f.surface(i,(x+nx)*.5,(z+nz)*.5));
    const reaction=FREE_WALK_POLICY.roadLookAhead;
    const bodyPad=AXLE_REACH+WALK_RADIUS;
    const pad=bodyPad+(road?SPEED.car*SPEED.car/(2*BRAKE)+SPEED.car*reaction:0);
    const minX=Math.min(x,nx),maxX=Math.max(x,nx),minZ=Math.min(z,nz),maxZ=Math.max(z,nz);
    const query={minX:minX-pad,maxX:maxX+pad,minZ:minZ-pad,maxZ:maxZ+pad};
    let approaching=false;
    const blocked=anyNearby(this.grid,query,j=>{
      const v=this.vehicles[j],p=v.pose;
      // The bucket may include vehicles well beyond the query. Reject
      // those centres cheaply before doing the local-coordinate sweep.
      if(!inRect(query,p.x,p.z))return false;
      if(p.x>=minX-bodyPad&&p.x<=maxX+bodyPad&&p.z>=minZ-bodyPad&&p.z<=maxZ+bodyPad&&walkerHitsVehicle(x,z,nx,nz,p,v.profile))return true;
      if(!road||v.speed<.05)return false;
      const dx=x-p.x,dz=z-p.z,ex=nx-p.x,ez=nz-p.z;
      const a=dx*p.dx+dz*p.dz,b=-dx*p.dz+dz*p.dx,na=ex*p.dx+ez*p.dz,nb=-ex*p.dz+ez*p.dx;
      const reach=v.profile.front+WALK_RADIUS+v.speed*v.speed/(2*BRAKE)+v.speed*reaction,half=v.profile.width/2+WALK_RADIUS+.08;
      const danger={minX:v.profile.front-WALK_RADIUS,maxX:reach,minZ:-half,maxZ:half};
      // Do not enter an approaching vehicle's stopping corridor from the
      // side, even after stepping off the curb. Once in it, allow physical
      // escape. The same restriction applies regardless of rule-following.
      if(!inRect(danger,a,b)&&segmentRect(a,b,na,nb,danger)){approaching=true;return true;}
      return false;
    });
    if(blocked){
      if(record){if(approaching)f.counters.approachingVehicleWaits++;f.deny(i,approaching?'approaching vehicle':'vehicle body');}
      return false;
    }
    if(record&&crossed>=0&&!this.crossings[crossed].requested)this.crossings[crossed].requested=k.id[i];
    if(escapes){
      let entries=this.egress.get(id);if(!entries)this.egress.set(id,entries=new Map());
      for(const [ci,owner] of escapes)if(!entries.has(ci)){
        entries.set(ci,owner);let holders=this.egressHolders.get(owner);
        if(!holders)this.egressHolders.set(owner,holders=new Set());holders.add(id);
        f.advanced.counters.reservedEscapes++;
      }
    }
    return true;
  }
  walkDenied(i){return this.waitingPedIds.has(this.k.id[i]);}
  bodyBlocked(slot,poly,checkPedestrians=true,record=null){
    const bounds=boundsOf(poly),k=this.k;
    if(anyNearby(this.grid,expand(bounds,AXLE_REACH),j=>{if(j===slot||!overlaps(poly,this.vehicles[j].body))return false;if(record)this.recordBlock(record,'vehicle',this.vehicles[j].id,record.lane.id,'swept-body');return true;}))return 'vehicle-clearance';
    if(checkPedestrians&&anyNearby(k.grid,expand(bounds,WALK_RADIUS),i=>{if(!circleOverlaps(poly,k.x[i],k.z[i]))return false;if(record)this.recordBlock(record,'pedestrian',k.id[i],record.lane.id,'swept-body');return true;}))return 'pedestrian-clearance';
    return '';
  }
  // Live admission short-circuits at the first veto. An optional inspection
  // collects all vetoes using the same predicates, without recording a wait.
  exitAvailable(v,t,record=false,check=null){
    const need=v.profile.rear+RELEASE_GAP+v.profile.front+SAFE_GAP;
    if(check){check.requiredMeters=need;check.availableMeters=t.to.length;}
    // A long vehicle can be blocked by two cars. Trace the actual tail
    // of the queue, regardless of the order vehicles entered this lane.
    let nearest=null,minRear=Infinity;
    for(const i of t.to.occupants){
      const o=this.vehicles[i],space=o.s-o.profile.rear;
      if(check)check.availableMeters=Math.min(check.availableMeters,Math.max(0,space));
      if(space>=need)continue;
      if(!check&&!record)return false;
      if(space<minRear){minRear=space;nearest=o;}
      if(check)check.blockers.push({kind:'vehicle',id:o.id,at:t.to.id,detail:'exit-occupied'});
    }
    if(nearest){
      if(record)this.recordBlock(v,'vehicle',nearest.id,t.to.id,'exit-occupied');
      if(!check)return false;
      check.entryVehicle=nearest.id;
    }
    let clear=!nearest;
    for(const i of t.junction.grants){
      const o=this.vehicles[i];
      if(o.grant.turn.to!==t.to)continue;
      if(record)this.recordBlock(v,'vehicle',o.id,t.to.id,'exit-reserved');
      if(!check)return false;
      check.blockers.push({kind:'vehicle',id:o.id,at:t.to.id,detail:'exit-reserved'});
      clear=false;
    }
    if(t.to.length<need){
      if(record)this.recordBlock(v,'lane',0,t.to.id,'exit-too-short');
      if(check)check.blockers.push({kind:'lane',id:0,at:t.to.id,detail:'exit-too-short'});
      return false;
    }
    return clear;
  }
  grantReason(v,record=false,t=v.next,check=null){
    let reason='';
    for(const c of t.crossings){
      const id=c.requested||this.crossOccupant(c,check);
      if(!id)continue;
      const detail=c.requested?'crossing-request':'crossing-occupied';
      const holder=c.requested&&c.locks.size?this.vehicles[c.locks.values().next().value].id:0;
      if(record){this.recordBlock(v,'pedestrian',id,c.id,detail);v.blockerLockId=holder;}
      if(!check)return 'pedestrian';
      if(c.requested){
        check.blockers.push({kind:'pedestrian',id,at:c.id,detail,heldByVehicle:holder||null});
        this.crossOccupant(c,check); // a request can coincide with occupants
      }
      reason='pedestrian';
    }
    for(const i of t.junction.grants){
      const other=this.vehicles[i];
      if(!t.path.conflicts.includes(other.grant.turn.index))continue;
      if(record)this.recordBlock(v,'vehicle',other.id,t.junction.id,'conflicting-turn');
      if(!check)return 'conflict';
      check.blockers.push({kind:'vehicle',id:other.id,at:t.junction.id,detail:'conflicting-turn'});
      reason||='conflict';
    }
    if(!this.exitAvailable(v,t,record,check))reason||='exit';
    return reason;
  }
  // Wanderers have no scheduled stops. Try the other compiled connectors
  // in a stable order, alternating the direction of search across drivers.
  // Never change an intention or consume random draws on an unsuccessful probe.
  alternateTurn(v){
    const choices=v.lane.turns,n=choices.length,at=choices.indexOf(v.next);
    const direction=(v.slot+v.lane.i+this.k.config.seed)%2?1:-1;
    for(let i=1;i<n;i++){
      const t=choices[(at+n+i*direction)%n];
      if(!this.grantReason(v,false,t))return t;
    }
    return null;
  }
  grant(v,wandering=false){
    const reason=this.grantReason(v,true);
    if(reason){
      if(!wandering||reason!=='exit'||v.grant)return reason;
      const other=this.alternateTurn(v);
      if(!other)return reason;
      // Admission and commitment are one serial operation. Don't report
      // the rejected exit as a blocker of this newly granted turn.
      v.lastAlternate={tick:this.k.tick,from:v.next.id,to:other.id};
      v.next=other;v.alternateTurns++;this.statsData.alternateTurns++;
      this.clearBlock(v);
    }
    const turn=v.next,j=turn.junction;
    if(j.grants.size)this.statsData.compatibleGrants++;
    v.grant={turn,exiting:false};j.grants.add(v.slot);for(const c of turn.crossings)c.locks.add(v.slot);
    v.waitSince=0;this.statsData.grants++;return '';
  }
  release(v){
    const t=v.grant.turn;t.junction.grants.delete(v.slot);for(const c of t.crossings)c.locks.delete(v.slot);
    v.grant=null;this.statsData.crossingsCleared++;
  }
  wait(v,reason){
    if(v.waitReason)return;v.waitReason=reason;
    if(reason==='pedestrian')this.statsData.vehicleYields++;
    else if(reason==='conflict')this.statsData.conflictWaits++;
    else if(reason==='exit')this.statsData.exitWaits++;
    else if(reason==='leader')this.statsData.leaderWaits++;
    else if(reason.endsWith('clearance'))this.statsData.collisionStops++;
  }
  leaderDistance(v){
    let best=Infinity;v.leaderId=0;
    for(const i of v.lane.occupants){
      if(i===v.slot)continue;const o=this.vehicles[i];
      if(o.s>v.s||v.lane.loop){const ahead=o.s-v.s+(v.lane.loop&&o.s<v.s?v.lane.length:0),d=ahead-o.profile.rear-v.profile.front-SAFE_GAP;if(d<best){best=d;v.leaderId=o.id;}}
    }
    return Math.max(0,best);
  }
  step(dt){
    // Oldest *eligible* requests first; independent compatible turns may
    // proceed together. No time-out grants, forced release or queue skipping.
    const requests=[];
    for(const v of this.vehicles)if(v.phase==='lane'&&!v.grant&&!v.lane.loop&&!v.lane.site){
      const distance=v.lane.stops[v.name]-v.s;
      // Only terminal turnarounds use rolling admission. Two-port
      // joins are inside the lane and never request a grant.
      const rolling=!v.next.junction.markedCrossings&&distance<=v.speed*v.speed/(2*BRAKE)+v.speed*dt+.5&&this.leaderDistance(v)>=distance;
      if(distance>EPS&&!rolling)continue;
      if(!v.waitSince)v.waitSince=this.k.tick;requests.push(v);
    }
    requests.sort((a,b)=>a.waitSince-b.waitSince||a.id-b.id);
    for(const v of requests){const why=this.grant(v,true);if(why)this.wait(v,why);}
    const n=this.vehicles.length,start=this.k.tick%n;
    for(let j=0;j<n;j++)this.advance(this.vehicles[(start+j)%n],dt);
    // Track actual continuous stopped/waiting durations, not busy attempts.
    for(const v of this.vehicles){
      if(v.waitReason&&v.speed<.05){
        this.vehicleWaitingNow++;
        if(!v.stoppedTicks)v.waitLocation=v.grant?.turn.junction.id??v.next?.junction.id??laneSegment(v.lane,v.s).id;
        else if(v.lastWaitBlockerId!==v.blockerId||v.lastWaitBlockerAt!==v.blockerAt||v.lastWaitBlockerKind!==v.blockerKind)v.waitBlockerChanges++;
        v.lastWaitBlockerId=v.blockerId;v.lastWaitBlockerAt=v.blockerAt;v.lastWaitBlockerKind=v.blockerKind;
        if(v.waitReason==='pedestrian'&&v.blockerDetail==='crossing-request')v.waitPedRequests++;
        v.stoppedTicks++;v.waitCounts[WAIT_REASONS.indexOf(v.waitReason)]++;
        this.statsData.maxVehicleWaitSeconds=Math.max(this.statsData.maxVehicleWaitSeconds,v.stoppedTicks*dt);
      }else if(v.stoppedTicks){
        if(v.stoppedTicks>(v.longest?.ticks??0))v.longest={ticks:v.stoppedTicks,endTick:this.k.tick-1,location:v.waitLocation,counts:Array.from(v.waitCounts),blockerChanges:v.waitBlockerChanges,pedRequests:v.waitPedRequests};
        v.stoppedTicks=v.waitBlockerChanges=v.waitPedRequests=0;v.waitCounts.fill(0);
      }
    }
    // Only crossing waiters need cold duration records. Stable pedestrian IDs
    // prevent a swapped dense slot from inheriting another person's wait.
    for(const id of this.waitingPedIds){const n=(this.pedWaitRun.get(id)||0)+1;this.pedWaitRun.set(id,n);this.statsData.maxPedestrianWaitSeconds=Math.max(this.statsData.maxPedestrianWaitSeconds,n*dt);}
    for(const id of this.pedWaitRun.keys())if(!this.waitingPedIds.has(id))this.pedWaitRun.delete(id);
  }
  pedestrianAhead(v,limit,dt){
    const k=this.k,f=k.free,p=v.pose,r=WALK_RADIUS,look=Math.min(limit,Math.max(.5,v.speed*v.speed/(2*BRAKE)+v.speed*dt+.7));
    if(look<=EPS)return null;
    let best=Infinity,id=0,unmarked=false;
    if(v.phase==='lane'&&!curvedAhead(v.lane,v.s,v.s+look+v.profile.front+r)){
      const endX=p.x+p.dx*(look+v.profile.front+r+.3),endZ=p.z+p.dz*(look+v.profile.front+r+.3);
      const half=v.profile.width/2+r+.08;
      const rect={minX:Math.min(p.x,endX)-half,maxX:Math.max(p.x,endX)+half,minZ:Math.min(p.z,endZ)-half,maxZ:Math.max(p.z,endZ)+half};
      anyNearby(k.grid,rect,i=>{
        const dx=k.x[i]-p.x,dz=k.z[i]-p.z,along=dx*p.dx+dz*p.dz,side=-dx*p.dz+dz*p.dx;
        if(along<v.profile.front-r||Math.abs(side)>half)return false;
        const d=Math.max(0,along-v.profile.front-r-.25);
        if(d<=look&&d<best){best=d;id=k.id[i];unmarked=k.walkSurface[i]===SURFACE.road;}
        return false;
      });
    }else{
      // Cheap bounded preview along the *actual* curved turn, not a global
      // intersection exclusion radius. Swept microsteps remain authoritative.
      const turn=v.phase==='turn'?v.grant.turn:null,end=turn?Math.min(look,turn.motion.length-v.s):v.lane.loop?look:Math.min(look,v.lane.length-v.s);
      for(let prev=0,d=Math.min(.5,end);d>EPS;prev=d,d=Math.min(end,d+.5)){
        const shape=vehicleBody(turn?turnPose(turn,v.s+d):aheadPose(v.lane,v.s+d),v.profile,.12);
        if(anyNearby(k.grid,expand(boundsOf(shape),r),i=>{
          if(!circleOverlaps(shape,k.x[i],k.z[i]))return false;
          id=k.id[i];unmarked=k.walkSurface[i]===SURFACE.road;return true;
        })){best=prev;break;}
        if(d>=end-EPS)break;
      }
    }
    return id?{distance:best,id,unmarked}:null;
  }
  advance(v,dt){
    let limit=Infinity,target=SPEED[v.name];
    const escapees=this.egressHolders.get(v.id);
    if(escapees?.size){
      const id=escapees.values().next().value;
      this.recordBlock(v,'pedestrian',id,v.grant.turn.junction.id,'pedestrian-egress');
      this.wait(v,'pedestrian');this.k.free.advanced.counters.egressYieldSteps++;
      v.speed=0;return; // actual admitted pedestrian physically in a locked crossing
    }
    if(v.phase==='lane'){
      const drive=this.driveThroughs,site=v.lane.site;
      if(site){
        limit=drive.serviceLimit(v);target=TURN_SPEED.car;
      }else if(drive){
        const choice=drive.candidate(v);
        if(choice){limit=Math.max(0,choice.entry-v.s);if(limit<=EPS&&drive.enter(v)){v.speed=0;return;}}
        limit=Math.min(limit,drive.roadLimit(v));
      }
      const upcoming=!v.grant&&!v.lane.loop,enter=v.grant&&!v.grant.exiting;
      if(upcoming&&!site)limit=Math.min(limit,Math.max(0,v.lane.stops[v.name]-v.s));
      if(enter)target=TURN_SPEED[v.name];
      const leader=this.leaderDistance(v);
      if(leader<limit){limit=leader;if(leader<.15){this.recordBlock(v,'vehicle',v.leaderId,v.lane.id,'following-gap');this.wait(v,'leader');}}
      target=Math.min(target,Math.sqrt(2*BRAKE*limit));
    }else target=TURN_SPEED[v.name];
    if(this.k.free&&limit>EPS){
      const p=this.pedestrianAhead(v,limit,dt);
      if(p&&p.distance<limit){
        limit=p.distance;target=Math.min(target,Math.sqrt(2*BRAKE*limit));
        this.k.free.counters.driverBrakeSteps++;
        if(limit<.15){
          this.recordBlock(v,'pedestrian',p.id,v.lane.id,p.unmarked?'unmarked-road-ahead':'pedestrian-ahead');this.wait(v,'pedestrian');
          if(p.unmarked)this.k.free.counters.driverRoadYields++;
        }
      }
    }
    const before=v.speed;
    v.speed=target<before?Math.max(target,before-BRAKE*dt):Math.min(target,before+ACCEL[v.name]*dt);
    let remaining=Math.min(v.speed*dt,limit),travelled=0;
    // A finite distance budget is consumed in collision-checked microsteps.
    for(let sub=0;remaining>EPS&&sub<16;sub++){
      const turn=v.phase==='turn'?v.grant.turn:null,cap=turn?turn.motion.length:v.lane.length;
      const nextS=Math.min(cap,v.s+Math.min(MAX_SUBSTEP,remaining)),d=nextS-v.s;
      if(d>EPS){
        const p=turn?turnPose(turn,nextS):lanePose(v.lane,nextS);
        const blocked=this.bodyBlocked(v.slot,sweptBody(v.pose,p,v.profile),true,v);
        if(blocked){this.wait(v,blocked);v.speed=0;break;}
        v.s=nextS;v.pose=p;v.body=vehicleBody(p,v.profile);this.grid.move(v.slot,p.x,p.z);remaining-=d;travelled+=d;
      }
      if(v.phase==='lane'&&v.grant?.exiting&&v.s>=v.profile.rear+RELEASE_GAP-EPS)this.release(v);
      if(v.s>=cap-EPS){
        if(v.lane.site){this.driveThroughs.leave(v);remaining=0;}
        else if(turn){
          v.phase='lane';v.lane=turn.to;v.s=0;v.lane.occupants.add(v.slot);v.grant.exiting=true;this.statsData.turnsCompleted++;this.lastTurnTick=this.k.tick;this.chooseTurn(v);
        }else if(v.lane.loop){
          v.s=0; // same physical point/tangent; continuation of circular station
        }else if(v.grant&&!v.grant.exiting){
          v.lane.occupants.delete(v.slot);v.phase='turn';v.s=0;
        }else{v.speed=0;break;}
      }else if(d<=EPS)break;
    }
    if(travelled+EPS<v.speed*dt)v.speed=travelled/dt;
    if(v.phase==='lane'&&!v.grant&&!v.lane.loop&&!v.lane.site&&v.s>=v.lane.stops[v.name]-EPS){v.speed=0;if(!v.waitSince)v.waitSince=this.k.tick;}
  }
  byId(id){const v=this.vehicles[id-0x80000001];return v?.id===id?v:null;}
  inspect(id=0){return inspectTraffic(this,id,WAIT_REASONS);}
  stats(){
    // Sample current rear-axle locations for diagnostics, not on every tick.
    const centerVehicles=this.vehicles.filter(v=>(v.pose.x-this.center.x)**2+(v.pose.z-this.center.z)**2<=REVIEW_RADIUS**2).length;
    let onBends=0,waitingOnBends=0;
    for(const v of this.vehicles)if(v.phase==='lane'&&laneSegment(v.lane,v.s).kind==='bend'){onBends++;if(v.speed<.05)waitingOnBends++;}
    return {distribution:this.distribution,centerVehicles,drivingLanes:this.lanes.length,loopLanes:this.lanes.filter(l=>l.loop).length,onBends,waitingOnBends,cars:this.vehicles.filter(v=>v.type===1).length,buses:this.vehicles.filter(v=>v.type===2).length,
      moving:this.vehicles.filter(v=>v.speed>.05).length,waiting:this.vehicleWaitingNow,pedestriansWaiting:this.pedWaitingNow,
      committed:this.vehicles.filter(v=>v.grant).length,
      lastTurnSecondsAgo:this.lastTurnTick===null?null:(this.k.tick-this.lastTurnTick)/this.k.config.hz,...this.statsData,...(this.driveThroughs?{driveThrough:this.driveThroughs.stats()}: {})};
  }
  digest(){return [this.randomState,this.vehicles.map(v=>[v.id,v.type,v.lane.id,v.phase,v.s,v.pose.x,v.pose.z,v.pose.dx,v.pose.dz,v.speed,v.next?.id??null,v.grant?.turn.id,v.grant?.exiting,v.waitSince,v.stoppedTicks,v.waitReason,...(this.k.free?[v.lastWaitBlockerId,v.lastWaitBlockerKind]:[])]),...(this.k.free?[[...this.egress].map(([id,set])=>[id,[...set]])]:[]),...(this.driveThroughs?[this.driveThroughs.digest()]:[])];}
  verify(){
    const ids=new Set(),k=this.k;
    for(const v of this.vehicles){
      if(ids.has(v.id)||!Number.isFinite(v.s)||!Number.isFinite(v.speed)||v.speed<0||(v.lane.loop||v.lane.site?!!v.next||!!v.grant:!v.next||!v.lane.turns.includes(v.next)))return false;ids.add(v.id);
      const t=v.phase==='turn'?v.grant?.turn:null;
      if(v.phase==='turn'&&(!t||v.grant.exiting))return false;
      const cap=t?t.motion.length:v.lane.length;
      if(v.s< -EPS||v.s>cap+EPS||(!t&&!v.lane.occupants.has(v.slot)))return false;
      const p=t?turnPose(t,v.s):lanePose(v.lane,v.s);
      if(Math.hypot(v.pose.x-p.x,v.pose.z-p.z)>1e-5||Math.hypot(v.pose.dx-p.dx,v.pose.dz-p.dz)>1e-5)return false;
      if(this.grid.cell[v.slot]!==this.grid.col(p.x)+this.grid.row(p.z)*this.grid.width||this.bodyBlocked(v.slot,v.body))return false;
      if(v.grant){
        const t=v.grant.turn;
        if(!t.junction.grants.has(v.slot)||t.crossings.some(c=>!c.locks.has(v.slot)||!this.safeLockedOccupants(c)))return false;
        for(const i of t.junction.grants)if(i!==v.slot&&t.path.conflicts.includes(this.vehicles[i].grant.turn.index))return false;
      }
    }
    for(const l of this.lanes)for(const i of l.occupants){const v=this.vehicles[i];if(!v||v.phase!=='lane'||v.lane!==l)return false;}
    for(const j of this.junctions)for(const i of j.grants)if(this.vehicles[i]?.grant?.turn.junction!==j)return false;
    for(const c of this.crossings)for(const i of c.locks)if(!this.vehicles[i]?.grant?.turn.crossings.includes(c))return false;
    for(const [id,records] of this.egress){
      const i=k.slots.get(id);if(i===undefined||!records.size)return false;
      for(const [ci,owner] of records){
        const c=this.crossings[ci],v=this.byId(owner);
        if(!c||!v||!c.locks.has(v.slot)||!inRect(c.rect,k.x[i],k.z[i])||!this.egressHolders.get(owner)?.has(id))return false;
      }
    }
    for(const [owner,ids] of this.egressHolders){
      if(!ids.size)return false;
      for(const id of ids)if(![...this.egress.get(id)?.values()??[]].includes(owner))return false;
    }
    return !this.driveThroughs||this.driveThroughs.verify();
  }
}
