// Local outdoor freedom; the route graph still owns long trips and portals.
// Decisions are called by the existing fair recovery scheduler, not a new
// per-actor search/timer. All actual motion goes through Kernel.tryMove.
import {walkPoint,walkSegment,inRect,WALK_RADIUS} from '../shared/mobility.js';
import {staticClear} from '../shared/world.js';
import {residentPersonality} from './personality.js';
import {OutdoorRecovery} from './outdoor-recovery.js';
import {WalkingSpace,SURFACE,SURFACE_NAMES,SURFACE_SPEED,isRoad} from './walking-space.js';

export const WALK_VETO=Object.freeze({static:1,person:2,'road preference':3,'crossing reserved':4,'vehicle body':5,'approaching vehicle':6});
const vetoNames=Object.keys(WALK_VETO);
const ROAD_REASONS=['crossing-detour','traffic-detour','person-detour','vehicle-detour','static-detour','road-preference-detour','vehicle-refuge','corner-route','guide-transition','other'];
export const FREE_WALK_POLICY=Object.freeze({maxReach:2.8,rejoinDistance:.16,roadLookAhead:.35,grassCost:1.25});
const angles=[0,Math.PI/6,-Math.PI/6,Math.PI/3,-Math.PI/3,Math.PI/2,-Math.PI/2,2*Math.PI/3,-2*Math.PI/3,5*Math.PI/6,-5*Math.PI/6,Math.PI];
export const outdoorLink=l=>!!l&&l.kind!=='doorway'&&l.kind!=='interior'&&l.kind!=='yard';
export function walkingPreferences(t){
  const patience=t.patience/100,anxiety=t.anxiety/100,rebellious=t.rebelliousness/100,assertive=t.assertiveness/100,persistence=t.persistence/100;
  const roadWaitSeconds=Math.max(0,1.5+5*patience+5*anxiety-6*rebellious);
  return {roadWaitSeconds,
    crossingWaitSeconds:Math.max(.8,2+6*patience+3*anxiety-3*rebellious),
    markedExitSeconds:Math.max(roadWaitSeconds,.75+2.5*(1-rebellious)+2*patience+anxiety),
    markedRoadExtra:.6+1.2*(1-rebellious)+.4*anxiety,
    roadCost:1.25+.9*anxiety+.6*(1-rebellious)+.25*patience,
    grassCost:FREE_WALK_POLICY.grassCost+.2*patience,
    reach:1.8+assertive*(FREE_WALK_POLICY.maxReach-1.8),patience,
    reconsiderSeconds:5+7*persistence+3*patience,assertive};
}
export class FreeWalking{
  constructor(k){
    this.k=k;this.space=new WalkingSpace(k.world);this.preferences=new Map();this.last=new Map();this.advanced=new OutdoorRecovery(this);
    this.crossingWaits=new Map();this.lastCrossingWait=new Map();this.lastRoadEntry=new Map();
    // Preserve the cheap proven-pavement path everywhere except the
    // handful of legacy guides whose safe region intersects a visual cut.
    this.cornerLinks=Uint8Array.from(k.street.net.links,l=>outdoorLink(l)&&[l.safe,...(l.pockets??[])].some(r=>this.space.roadCornerOverlap(r))?1:0);
    this.counters={departures:0,rejoins:0,grassEntries:0,roadEntries:0,unmarkedEntries:0,roadPreferenceWaits:0,detours:0,detoursFinished:0,detoursBlocked:0,
      approachingVehicleWaits:0,driverBrakeSteps:0,driverRoadYields:0,markedDepartureVetoes:0,
      crossingWaitStarts:0,crossingWaitSteps:0,crossingWaitExpired:0,crossingWaitResumed:0,
      roadFromMarked:0,roadFromOffRoad:0};
    this.roadReasons=Object.fromEntries(ROAD_REASONS.map(r=>[r,0]));
  }
  init(i){
    const k=this.k,id=k.id[i];this.preferences.set(id,walkingPreferences(residentPersonality(k.config.seed,id)));
    this.refresh(i);
  }
  remove(id){this.preferences.delete(id);this.last.delete(id);this.crossingWaits.delete(id);this.lastCrossingWait.delete(id);this.lastRoadEntry.delete(id);this.advanced.remove(id);this.k.traffic?.forgetWalker(id);}
  outdoor(i){return outdoorLink(this.k.street.net.links[this.k.walkLink[i]]);}
  surface(i,x,z){
    const l=this.k.street.net.links[this.k.walkLink[i]];
    // Base sidewalk rectangles are known clear concrete. General positions
    // and crossings use exact indexed geometry; no map-wide surface scan.
    if(l?.kind==='sidewalk'&&inRect(l.safe,x,z)&&(!this.cornerLinks[this.k.walkLink[i]]||!this.space.roadCornerHit(x,z,x,z)))return SURFACE.paving;
    if(l?.kind==='interior')return SURFACE.floor;
    return this.space.surface(x,z);
  }
  refresh(i){const k=this.k;k.walkSurface[i]=this.surface(i,k.x[i],k.z[i]);}
  factor(i){return SURFACE_SPEED[this.k.walkSurface[i]];}
  deny(i,reason){const k=this.k;k.walkVeto[i]=WALK_VETO[reason];k.walkVetoTick[i]=k.tick;return false;}
  clear(i,x,z,nx,nz){
    const l=this.k.street.net.links[this.k.walkLink[i]];
    if(!outdoorLink(l))return !!l&&walkSegment(l,x,z,nx,nz);
    // Existing compiled corridors have wall clearance and avoid lamp bases.
    // All excursions beyond them must check real nearby static solids.
    return walkSegment(l,x,z,nx,nz)||this.space.clear(x,z,nx,nz);
  }
  waitSeconds(i){
    const k=this.k,s=k.recovery?.states.get(k.id[i]);
    return Math.max(k.blocked[i],s?k.tick-s.lastForward:0)/k.config.hz;
  }
  // Ordinary non-crossing guides are known safe except the asphalt wedges
  // trimmed from legacy corners. A wedge uses the same physical checks as
  // any other road; it does not change the route or vehicle sweep geometry.
  ordinary(i,x,z,nx,nz,inside){
    const k=this.k,l=k.street.net.links[k.walkLink[i]];
    return l.kind!=='crossing'&&(inside??walkSegment(l,x,z,nx,nz))&&
      !k.traffic?.driveThroughs?.near(x,z,nx,nz)&&
      (!this.cornerLinks[k.walkLink[i]]||!this.space.roadCornerHit(x,z,nx,nz));
  }
  veto(i){return this.k.walkVetoTick[i]===this.k.tick?vetoNames[this.k.walkVeto[i]-1]:null;}
  endCrossingWait(id,resumed=false){
    const w=this.crossingWaits.get(id);if(!w)return;
    this.crossingWaits.delete(id);
    if(resumed)this.counters.crossingWaitResumed++;
    this.lastCrossingWait.set(id,{...w,result:resumed?'direct movement resumed':w.expired?'reconsidered route':'wait ended'});
  }
  // Normal entry wait applies only while safely off the carriageway. A
  // direct veto in the same tick proves that traffic, not a stale memory,
  // is the immediate blocker. Never make someone wait on asphalt.
  waitAtCrossing(i,angle,length){
    const k=this.k,id=k.id[i],link=k.walkLink[i],reason=this.veto(i),x=k.x[i],z=k.z[i];
    const eligible=!isRoad(k.walkSurface[i])&&!k.traffic?.egress.has(id)&&
      (reason==='crossing reserved'||reason==='approaching vehicle'&&
        (k.street.net.links[link].kind==='crossing'||this.space.crossingHit(x,z,x+Math.cos(angle)*length,z+Math.sin(angle)*length,()=>true)));
    if(!eligible){this.endCrossingWait(id);return false;}
    let w=this.crossingWaits.get(id);
    if(!w||w.link!==link||w.lastTick<k.tick-1){
      this.endCrossingWait(id);w={link,since:k.tick,lastTick:k.tick,reason,limit:this.preferences.get(id).crossingWaitSeconds,expired:false};
      this.crossingWaits.set(id,w);this.counters.crossingWaitStarts++;
    }
    w.lastTick=k.tick;w.reason=reason;
    if((k.tick-w.since)/k.config.hz<w.limit){this.counters.crossingWaitSteps++;return true;}
    if(!w.expired){w.expired=true;this.counters.crossingWaitExpired++;}
    return false;
  }
  // Short actual steps use midpoint/end as before. Longer speculative
  // segments also sample their intervening space so a paved destination
  // cannot make metres of roadway cost-free.
  sampleCount(x,z,nx,nz){return Math.max(2,Math.ceil(Math.hypot(nx-x,nz-z)/.65));}
  permits(i,x,z,nx,nz,record=false,refuge=false,authorized=false){
    if(!this.outdoor(i))return true;
    const k=this.k,l=k.street.net.links[k.walkLink[i]];
    if(this.ordinary(i,x,z,nx,nz))return true;
    const from=this.surface(i,x,z);
    // Already on UNMARKED road: always permit physical egress. A marked
    // crossing is not blanket jaywalking permission. A genuine refuge
    // plan may leave it, still subject to all physical and grant checks.
    if(from===SURFACE.road||authorized)return true;
    const n=this.sampleCount(x,z,nx,nz);let marked=from===SURFACE.crosswalk;
    for(let j=1;j<=n;j++){
      const s=this.surface(i,x+(nx-x)*j/n,z+(nz-z)*j/n);
      if(s===SURFACE.crosswalk){marked=true;continue;}
      if(s!==SURFACE.road)continue;
      if(from===SURFACE.crosswalk&&refuge)return true;
      const prefs=this.preferences.get(k.id[i]),limit=marked||l.kind==='crossing'?prefs.markedExitSeconds:prefs.roadWaitSeconds;
      const allowed=this.waitSeconds(i)>=limit;
      if(!allowed&&record){this.counters.roadPreferenceWaits++;if(marked||l.kind==='crossing')this.counters.markedDepartureVetoes++;this.deny(i,'road preference');}
      return allowed;
    }
    return true;
  }
  canStep(i,x,z,nx,nz,guided=false){
    const k=this.k,l=k.street.net.links[k.walkLink[i]],inside=walkSegment(l,x,z,nx,nz);
    if((!inside&&(!outdoorLink(l)||!this.space.clear(x,z,nx,nz)))||!staticClear(k.world,x,z,nx,nz))return this.deny(i,'static');
    const ordinary=this.ordinary(i,x,z,nx,nz,inside);
    const state=k.recovery.states.get(k.id[i]),plan=state?.freePlan,refuge=plan?.kind==='yield'||k.traffic?.egress.has(k.id[i]);
    // The unmarked preference is for discretionary exits, not the
    // already compiled direct guide (e.g. a normal corner transition
    // over a visible asphalt wedge). Still run actual traffic clearance.
    const authorized=guided&&inside||!!(state?.freeReason&&state.freeTarget?.roadPermission);
    if(!ordinary&&!this.permits(i,x,z,nx,nz,true,refuge,authorized))return false;
    if(!k.grid.clear(i,x,z,nx,nz,k.x,k.z,2*WALK_RADIUS))return this.deny(i,'person');
    if(k.traffic&&(!ordinary||k.traffic.egress.has(k.id[i]))){
      const egress=k.recovery.states.get(k.id[i])?.freePlan?.egressVehicle??0;
      if(!k.traffic.canWalkFree(i,x,z,nx,nz,true,egress))return false;
    }
    return true;
  }
  probe(i,x,z,nx,nz,egress=0,refuge=false){
    const k=this.k;
    return this.clear(i,x,z,nx,nz)&&staticClear(k.world,x,z,nx,nz)&&this.permits(i,x,z,nx,nz,false,refuge||!!egress)&&
      k.grid.clear(i,x,z,nx,nz,k.x,k.z,2*WALK_RADIUS)&&(!k.traffic||k.traffic.canWalkFree(i,x,z,nx,nz,false,egress));
  }
  moved(i,x,z,nx,nz,guided=false){
    const k=this.k,l=k.street.net.links[k.walkLink[i]],from=k.walkSurface[i],to=this.surface(i,nx,nz);
    k.walkSurface[i]=to;k.traffic?.noteWalkingMove(k.id[i],nx,nz);
    if(to!==from){
      if(to===SURFACE.grass)this.counters.grassEntries++;
      if(!isRoad(from)&&isRoad(to))this.counters.roadEntries++;
      if(to===SURFACE.road){
        this.counters.unmarkedEntries++;
        if(from===SURFACE.crosswalk)this.counters.roadFromMarked++;else this.counters.roadFromOffRoad++;
        const s=k.recovery.states.get(k.id[i]),reason=s?.freeReason??(this.space.roadCornerHit(nx,nz,nx,nz)?'corner-route':guided&&walkSegment(l,x,z,nx,nz)?'guide-transition':'other');
        this.roadReasons[reason]++;
        this.lastRoadEntry.set(k.id[i],{tick:k.tick,from:SURFACE_NAMES[from],reason,blocker:s?.freeReason?s.lastDirectVeto??null:null,anchor:l.id,position:{x:nx,z:nz}});
      }
    }
    if(outdoorLink(l)&&!(inRect(l.safe,x,z)&&inRect(l.safe,nx,nz))){
      const was=walkPoint(l,x,z),now=walkPoint(l,nx,nz);
      if(was&&!now)this.counters.departures++;
      if(!was&&now)this.counters.rejoins++;
    }
  }
  decisionReason(i,s,refuge=false){
    if(refuge)return 'vehicle-refuge';
    switch(s.lastDirectVeto){
      case 'crossing reserved':case 'approaching vehicle':return 'traffic-detour';
      case 'person':return 'person-detour';
      case 'vehicle body':return 'vehicle-detour';
      case 'static':return 'static-detour';
      case 'road preference':return 'road-preference-detour';
      default:return this.k.street.net.links[this.k.walkLink[i]].kind==='crossing'?'crossing-detour':'other';
    }
  }
  // Preserve the road-preference approval of an already scored leg while
  // walking it. A small improvement in progress shouldn't revoke the
  // permission halfway to the chosen bypass. This is not traffic clearance.
  approvedLeg(i,x,z,target,next=null){
    const n=this.sampleCount(x,z,target.x,target.z);let roadPermission=false;
    if(this.surface(i,x,z)!==SURFACE.road)for(let j=1;j<=n;j++){
      if(this.surface(i,x+(target.x-x)*j/n,z+(target.z-z)*j/n)===SURFACE.road){roadPermission=true;break;}
    }
    return {x:target.x,z:target.z,...(roadPermission?{roadPermission:true}:{}),...(next?{next}:{})};
  }
  targetCost(i,x,z,nx,nz){
    const k=this.k,prefs=this.preferences.get(k.id[i]),marked=k.street.net.links[k.walkLink[i]].kind==='crossing'||this.surface(i,x,z)===SURFACE.crosswalk;
    const cost=s=>s===SURFACE.grass?prefs.grassCost:s===SURFACE.road?prefs.roadCost+(marked?prefs.markedRoadExtra:0):s===SURFACE.parking?1.12:1;
    const n=this.sampleCount(x,z,nx,nz);let total=0;
    for(let j=1;j<=n;j++)total+=cost(this.surface(i,x+(nx-x)*(j-.5)/n,z+(nz-z)*(j-.5)/n));
    return total/n;
  }
  detour(i,s,angle,distance,stale,yielding){
    const k=this.k,id=k.id[i],x=k.x[i],z=k.z[i],p=this.preferences.get(id);
    // Short sweeps to candidate temporary targets, evaluated only when the
    // fair budget grants a score. A held target gives lateral motion time
    // to actually pass a crowd instead of reversing on the next tick.
    let best=null,score=-Infinity;
    const fx=Math.cos(angle),fz=Math.sin(angle),follow=Math.min(2,Math.max(.75,distance));
    for(const delta of angles){
      if(Math.abs(delta)>Math.PI/2&&stale<.8)continue;
      const a=angle+delta,dx=Math.cos(a),dz=Math.sin(a);
      for(const scale of [1,.55,.28]){
        const d=p.reach*scale,nx=x+dx*d,nz=z+dz*d;
        if(!this.probe(i,x,z,nx,nz))continue;
        const forward=Math.cos(delta),side=yielding?.5:1;
        // A cheap sideways point can be a cul-de-sac. Test one continuation
        // parallel to the desired motion, and commit to both legs if it
        // actually opens forward space. Never skip the original waypoint.
        const tx=nx+fx*follow,tz=nz+fz*follow;
        const next=this.probe(i,nx,nz,tx,tz)?{x:tx,z:tz}:null;
        const value=d*(.85+.65*forward*side)/this.targetCost(i,x,z,nx,nz)+(next?2.0*Math.max(0,d*forward+follow)/this.targetCost(i,nx,nz,tx,tz):0)+(delta>0?.04:0);
        if(value>score){score=value;best={x:nx,z:nz,angle:a,next};}
        break;
      }
    }
    if(!best)return false;
    const length=Math.min(k.speed[i]*this.factor(i)/k.config.hz,Math.hypot(best.x-x,best.z-z));
    s.freeReason=this.decisionReason(i,s);
    const next=best.next?this.approvedLeg(i,best.x,best.z,best.next):null;
    s.freeTarget=this.approvedLeg(i,x,z,best,next);
    if(!k.tryMove(i,best.angle,length)){s.freeTarget=null;s.freeReason=null;return false;}
    this.endCrossingWait(id);s.headingUntil=s.holdUntil=0;s.mode='free-detour';
    this.counters.detours++;
    this.last.set(id,{tick:k.tick,reason:yielding?'Yield around walker':'Find physical way around obstruction',
      target:s.freeTarget,surface:SURFACE_NAMES[this.surface(i,best.x,best.z)]});
    return true;
  }
  continueDetour(i,s){
    const k=this.k;let p=s.freeTarget,dx=p.x-k.x[i],dz=p.z-k.z[i],distance=Math.hypot(dx,dz);
    if(distance<=(s.freePlan?.kind? .025:FREE_WALK_POLICY.rejoinDistance)){
      if(!p.next){
        s.freeTarget=null;s.freeReason=null;this.counters.detoursFinished++;
        this.advanced.finish(i,s,'completed');return false;
      }
      p=s.freeTarget=p.next;dx=p.x-k.x[i];dz=p.z-k.z[i];distance=Math.hypot(dx,dz);
    }
    if(k.tryMove(i,Math.atan2(dz,dx),Math.min(k.speed[i]*this.factor(i)/k.config.hz,distance)))return true;
    s.freeTarget=null;s.freeReason=null;this.counters.detoursBlocked++;this.advanced.finish(i,s,'blocked');return false;
  }
  transfer(i,previous){const k=this.k;if(outdoorLink(previous)&&this.outdoor(i)&&!walkPoint(previous,k.x[i],k.z[i]))this.counters.rejoins++;this.refresh(i);}
  stats(){
    const k=this.k,on=Object.fromEntries(SURFACE_NAMES.map(s=>[s,0]));let outside=0,detouring=0;
    for(let i=0;i<k.count;i++){
      on[SURFACE_NAMES[k.walkSurface[i]]]++;
      if(this.outdoor(i)&&!walkPoint(k.street.net.links[k.walkLink[i]],k.x[i],k.z[i]))outside++;
      if(k.recovery.states.get(k.id[i])?.freeTarget)detouring++;
    }
    const crossingWaiting=[...this.crossingWaits.values()].filter(w=>w.lastTick===k.tick&&!w.expired).length;
    return {...this.counters,crossingWaiting,roadEntryReasons:{...this.roadReasons},surfaces:on,offCorridor:outside,detouring,expanded:this.advanced.stats()};
  }
  inspect(i){
    const k=this.k,id=k.id[i],l=k.street.net.links[k.walkLink[i]],s=k.recovery.states.get(id);
    const w=this.crossingWaits.get(id),active=w&&w.lastTick===k.tick;
    const formatWait=q=>q?{...q,anchor:k.street.net.links[q.link].id,seconds:(q.lastTick-q.since)/k.config.hz}:null;
    return {crossingWait:active?formatWait(w):null,lastCrossingWait:formatWait(this.lastCrossingWait.get(id)),
      lastUnmarkedEntry:this.lastRoadEntry.get(id)??null,
      surface:SURFACE_NAMES[k.walkSurface[i]],speedFactor:this.factor(i),outdoor:this.outdoor(i),offCorridor:this.outdoor(i)&&!walkPoint(l,k.x[i],k.z[i]),
      anchor:l.id,lastVeto:k.walkVeto[i]?{reason:vetoNames[k.walkVeto[i]-1],secondsAgo:(k.tick-k.walkVetoTick[i])/k.config.hz}:null,preferences:this.preferences.get(id),noProgressSeconds:this.waitSeconds(i),detourTarget:s?.freeTarget??null,lastDetour:this.last.get(id)??null,expanded:this.advanced.inspect(id),expandedPlan:s?.freePlan??null,escaping:!!k.traffic?.egress.has(id)};
  }
  digest(){return [this.advanced.digest(),[...this.crossingWaits].sort((a,b)=>a[0]-b[0])];}
  verify(i){
    const k=this.k,id=k.id[i];
    return this.preferences.has(id)&&k.walkSurface[i]===this.surface(i,k.x[i],k.z[i])&&(!this.outdoor(i)||this.space.clear(k.x[i],k.z[i],k.x[i],k.z[i]));
  }
}
