// Optional local steering experiment, owned exclusively by the kernel.
// No admission policy, teleport, reservation expiry, or forced required-goal cancellation.
// All actual movement goes through Kernel.tryMove and the existing corridor,
// static, vehicle and swept-circle checks. Probes are read-only (no traffic
// request/grant side effects). Times are in simulated seconds.
import {inRect,walkSegment,WALK_RADIUS} from '../shared/mobility.js';
import {staticClear} from '../shared/world.js';
import {NavigationMemory,MEMORY_POLICY} from './navigation-memory.js';
import {DecisionScheduler} from './decision-scheduler.js';

export const RECOVERY_POLICY=Object.freeze({
  lookInterval:.2,lookDistance:.85,decisionInterval:.16,headingHold:.25,
  progressDistance:.20,clearAfter:.8,yieldAfter:.8,yieldSeconds:.30,
  retreatAfter:4,retreatRetry:5,retreatTimeout:3.5,retreatHold:.45,
  stalledAfter:2,decisionsPerSecond:1440
});
const D=2*WALK_RADIUS, PI=Math.PI, angles=[PI/6,-PI/6,PI/3,-PI/3,PI/2,-PI/2,2*PI/3,-2*PI/3];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const other=(l,n)=>l.a===n?l.b:l.a;

export class PedestrianRecovery {
  constructor(k){
    this.k=k;this.street=k.street;this.net=k.street.net;this.states=new Map();this.memory=new NavigationMemory(k);
    this.policy=RECOVERY_POLICY;this.lookTicks=this.ticks(this.policy.lookInterval);
    this.scheduler=new DecisionScheduler(Math.ceil(this.policy.decisionsPerSecond/k.config.hz));
    this.counters={lookaheads:0,decisions:0,steers:0,yields:0,retreats:0,retreatCompleted:0,retreatAborted:0,maxNoProgressSeconds:0};
  }
  get budget(){return this.scheduler.budget;}
  ticks(seconds){return Math.max(1,Math.ceil(seconds*this.k.config.hz));}
  beginTick(){this.scheduler.beginTick(this.k.tick);this.memory.beginTick();this.k.free?.advanced.beginTick();}
  cancelDecision(id){this.scheduler.cancel(id);}
  clear(id){this.cancelDecision(id);this.states.delete(id);}
  // Only called when a normal route is replaced or actually arrives.
  routeChanged(i){this.k.free?.endCrossingWait(this.k.id[i]);const s=this.states.get(this.k.id[i]);if(s)this.k.free?.advanced.finish(i,s,'cancelled');this.clear(this.k.id[i]);}
  state(i,p,d){
    const k=this.k,id=k.id[i];
    let s=this.states.get(id);
    if(!s){
      const route=this.street.routes[i],tail=new Array(route.length).fill(0);
      for(let j=route.length-2;j>=0;j--)tail[j]=tail[j+1]+Math.hypot(route[j].x-route[j+1].x,route[j].z-route[j+1].z);
      s={waypoint:p,best:d,lastProgress:k.tick,tail,bestForward:d+tail[k.walkCursor[i]],lastForward:k.tick,goodSince:0,nextDecision:k.tick,heading:0,headingUntil:0,holdUntil:0,nextRetreat:k.tick,retreat:null,mode:'steer'};
      this.states.set(id,s);
    }
    return s;
  }
  probe(i,x,z,nx,nz){
    const k=this.k,l=this.net.links[k.walkLink[i]];
    const timing=k.timing?.sample?k.timing:null,t=timing?.mark();
    const clear=k.free?.outdoor(i)?k.free.probe(i,x,z,nx,nz):walkSegment(l,x,z,nx,nz)&&staticClear(k.world,x,z,nx,nz)&&k.grid.clear(i,x,z,nx,nz,k.x,k.z,D);
    if(timing)timing.collision(t);
    return clear;
  }
  // Short, conservative visibility of a candidate heading. A smaller probe
  // can still be worthwhile where a longer one would reach a corridor edge.
  reach(i,x,z,a,d){
    const dx=Math.cos(a),dz=Math.sin(a);
    for(const scale of [1,.5,.25]){
      const l=d*scale;if(this.probe(i,x,z,x+dx*l,z+dz*l))return l;
    }
    return 0;
  }
  // A local opposing walker, not a global priority queue. Stable ID breaks
  // symmetry only for this encounter; no actor is required to give up a goal.
  oncoming(i,angle){
    const k=this.k,g=k.grid,x=k.x[i],z=k.z[i],dx=Math.cos(angle),dz=Math.sin(angle);
    let best=1.5**2,jBest=-1;
    for(let r=g.row(z-1.5);r<=g.row(z+1.5);r++)for(let c=g.col(x-1.5);c<=g.col(x+1.5);c++){
      for(let j=g.head[r*g.width+c];j!==-1;j=g.next[j]){
        if(j===i||!k.active[j])continue;
        const a=k.x[j]-x,b=k.z[j]-z,d=a*a+b*b,forward=a*dx+b*dz;
        if(forward<=.05||Math.abs(a*dz-b*dx)>.78||d>best)continue;
        const p=this.street.routes[j]?.[k.walkCursor[j]];if(!p)continue;
        const qx=p.x-k.x[j],qz=p.z-k.z[j],len=Math.hypot(qx,qz);
        if(len<.1||(qx*dx+qz*dz)/len>-.35)continue;
        if(d<best||jBest<0||k.id[j]<k.id[jBest]){best=d;jBest=j;}
      }
    }
    return jBest;
  }
  // A retreat is a temporary physical route along the current corridor, or
  // back through its actual previous link. The original route and goal stay
  // intact. No arrival/claim callback is fired at a temporary retreat target.
  tryRetreat(i,s,angle){
    const k=this.k,n=this.net,route=this.street.routes[i],cursor=k.walkCursor[i],link=k.walkLink[i],l=n.links[link];
    if(!route||l.kind==='crossing')return false;
    const x=k.x[i],z=k.z[i],a=n.points[l.a],b=n.points[l.b],ux=(b.x-a.x)/l.length,uz=(b.z-a.z)/l.length;
    const sign=ux*Math.cos(angle)+uz*Math.sin(angle)>=0?1:-1,fx=ux*sign,fz=uz*sign;
    const rear=sign>0?l.a:l.b,at=n.points[rear],offset=Math.max(.05,l.width/2-WALK_RADIUS-.04);
    const points=(link,origin,dx,dz,trips)=>{
      const l=n.links[link],safe=l.pockets?.find(r=>inRect(r,origin.x,origin.z))??l.safe,out=[];
      for(const d of trips)for(const side of [1,-1,0]){
        const px=clamp(origin.x+dx*d-dz*offset*side,safe.minX+.015,safe.maxX-.015);
        const pz=clamp(origin.z+dz*d+dx*offset*side,safe.minZ+.015,safe.maxZ-.015);
        out.push({link,x:px,z:pz});
      }
      return out;
    };
    const candidates=[];
    // Earlier route link, if it really shares the passed endpoint and no
    // traffic crossing is involved. Restore to that prior route cursor.
    let previous=route[cursor-1];
    // A new trip or replan can start in the doorway with no prior link
    // to retreat along. Use the actual porch approach if it joins this
    // end of the doorway, with the same clearance checks as a return trip.
    if(!previous&&l.kind==='doorway'){
      const porch=n.adj[rear].find(j=>n.links[j].homeApproach===l.building);
      if(porch!==undefined)previous=this.street.endStep(porch,rear,link);
    }
    if(previous&&previous.node===rear&&previous.link!==link&&Math.hypot(x-at.x,z-at.z)<2.4){
      const pl=n.links[previous.link];
      if(pl.kind!=='crossing'&&[pl.a,pl.b].includes(rear)&&this.probe(i,x,z,at.x,at.z)){
        const p=n.points[other(pl,rear)],dx=(p.x-at.x)/pl.length,dz=(p.z-at.z)/pl.length;
        for(const target of points(previous.link,at,dx,dz,[Math.min(1.35,pl.length*.65),Math.min(.8,pl.length*.5)])){
          if(Math.hypot(target.x-at.x,target.z-at.z)<.45||!walkSegment(pl,at.x,at.z,target.x,target.z)||!k.grid.clear(i,at.x,at.z,target.x,target.z,k.x,k.z,D))continue;
          candidates.push([{link,x:at.x,z:at.z,node:rear},target]);break;
        }
      }
    }
    // Prefer the actor's right-hand side while yielding/backing up. Points
    // remain within the compiled physical corridor; no imaginary side rooms.
    for(const distance of [1.6,1,.65]){
      const along=Math.min(distance,Math.max(0,(x-at.x)*fx+(z-at.z)*fz));
      const cx=x-fx*along,cz=z-fz*along;
      const lateral=(cx-a.x)*(-fz)+(cz-a.z)*fx;
      for(const side of [1,-1,0]){
        const safe=l.pockets?.find(r=>inRect(r,x,z))??l.safe;
        const delta=side*offset-lateral,px=clamp(cx-fz*delta,safe.minX+.015,safe.maxX-.015),pz=clamp(cz+fx*delta,safe.minZ+.015,safe.maxZ-.015);
        if(Math.hypot(px-x,pz-z)<.5||!this.probe(i,x,z,px,pz))continue;
        candidates.push([{link,x:px,z:pz}]);break;
      }
      if(candidates.length)break;
    }
    if(!candidates.length)return false;
    if(!cursor&&candidates[0].length===2){
      // The return through the porch must be walked too. Preserve the
      // original goal, route steps and remaining-distance comparisons.
      s.tail.unshift(s.tail[0]+Math.hypot(previous.x-route[0].x,previous.z-route[0].z));
      s.retreat={route:[previous,...route],cursor:1,started:k.tick};
    }else s.retreat={route,cursor,started:k.tick};
    this.street.routes[i]=candidates[0];k.walkCursor[i]=0;
    s.mode='retreat';s.headingUntil=s.holdUntil=0;s.waypoint=null;s.best=Infinity;s.lastProgress=k.tick;s.nextDecision=k.tick;
    this.counters.retreats++;return true;
  }
  restore(i,s,completed){
    const k=this.k,r=s.retreat;if(!r)return;
    // Temporary route can only have used the starting link or the preceding
    // original link. Restore at actual position, never skip ahead.
    const link=k.walkLink[i],cursor=r.route[r.cursor].link===link?r.cursor:r.cursor-1;
    if(cursor<0||r.route[cursor].link!==link)throw Error('Retreat lost original corridor');
    this.street.routes[i]=r.route;k.walkCursor[i]=cursor;s.retreat=null;s.waypoint=null;
    this.cancelDecision(k.id[i]);
    s.mode='yield';s.holdUntil=k.tick+this.ticks(this.policy.retreatHold);s.headingUntil=0;
    s.nextDecision=s.holdUntil;s.nextRetreat=k.tick+this.ticks(this.policy.retreatRetry);s.goodSince=0;
    if(completed)this.counters.retreatCompleted++;else this.counters.retreatAborted++;
  }
  // Called by street.waypoint BEFORE its ordinary arrival callback.
  finishTemporary(i){
    const s=this.states.get(this.k.id[i]);if(!s?.retreat)return false;
    this.restore(i,s,true);return true;
  }
  decide(i,s,angle,distance,length,stale){
    const k=this.k,p=this.policy,x=k.x[i],z=k.z[i],id=k.id[i];
    const waited=this.scheduler.request(id);if(waited===null)return false;
    s.lastDecisionTick=k.tick;s.lastDecisionWaitTicks=waited;this.counters.decisions++;s.nextDecision=k.tick+this.ticks(p.decisionInterval)+id%3;
    const opposing=this.oncoming(i,angle),yielding=opposing>=0&&id>k.id[opposing];
    if(k.free?.outdoor(i)&&!s.retreat){
      // The outdoor corridor is only a route anchor now. Prefer a real
      // held detour (including backwards), then use existing bounded memory
      // and optional-goal policy when meaningful progress repeatedly fails.
      const prefs=k.free.preferences.get(id);
      if(k.free.advanced.attempt(i,s,angle,distance,stale)){this.counters.steers++;return true;}
      if(k.traffic?.egress.has(id))return false; // keep finding physical egress, not a new trip
      if(!s.retreat&&stale>=prefs.reconsiderSeconds&&k.tick>=s.nextRetreat){
        s.nextRetreat=k.tick+this.ticks(p.retreatRetry)+id%this.lookTicks;
        const obstruction=this.memory.observe(i,angle,distance);
        if(obstruction.attempts>=MEMORY_POLICY.attempts&&this.memory.reconsider(i,obstruction))return false;
        obstruction.attempts++;
      }
      if(k.free.detour(i,s,angle,distance,stale,yielding)){this.counters.steers++;return true;}
      if(yielding&&stale>=p.yieldAfter){s.mode='yield';s.holdUntil=k.tick+this.ticks(p.yieldSeconds);this.counters.yields++;}
      return false;
    }
    if(!s.retreat&&stale>=p.retreatAfter+(opposing>=0&&!yielding?1.5:0)&&k.tick>=s.nextRetreat){
      s.nextRetreat=k.tick+this.ticks(p.retreatRetry)+id%this.lookTicks;
      const obstruction=this.memory.observe(i,angle,distance);
      if(obstruction.attempts>=MEMORY_POLICY.attempts&&this.memory.reconsider(i,obstruction))return false;
      obstruction.attempts++;
      if(this.tryRetreat(i,s,angle))return false;
    }
    // Keep the proven right/left detour ordering for ordinary brief
    // encounters. It is evaluated on a deadline rather than every tick.
    if(stale<p.yieldAfter&&!s.retreat){
      for(const delta of [PI/4,-PI/4,PI/2,-PI/2,3*PI/4,-3*PI/4]){
        if(k.tryMove(i,angle+delta,length)){
          s.mode='steer';this.counters.steers++;s.heading=angle+delta;s.headingUntil=k.tick+this.ticks(p.headingHold);s.holdUntil=0;return true;
        }
        if(k.traffic?.walkDenied(i))return false;
      }
      return false;
    }
    const canSide=stale>=p.yieldAfter&&yielding,limit=Math.min(p.lookDistance,Math.max(.35,distance));
    let best=-Infinity,bestAngle=0,bestReach=0;
    // Positive angles follow the existing right-hand bias in local X/Z.
    for(const delta of angles){
      if(Math.abs(delta)>PI/2&&stale<p.yieldAfter)continue;
      const a=angle+delta,reach=this.reach(i,x,z,a,limit)|| (this.probe(i,x,z,x+Math.cos(a)*length,z+Math.sin(a)*length)?length:0);
      if(reach<length)continue;
      const forward=Math.cos(delta);
      const score=reach*(1.0+(canSide?.12:.7)*forward)+(delta>0?.055:0)-(Math.abs(delta)>PI/2?.15:0);
      if(score>best){best=score;bestAngle=a;bestReach=reach;}
    }
    if(bestReach&&k.tryMove(i,bestAngle,length)){
      s.mode=s.retreat?'retreat':canSide?'yield':'steer';
      if(canSide)this.counters.yields++;else this.counters.steers++;
      s.heading=bestAngle;s.headingUntil=k.tick+this.ticks(p.headingHold);s.holdUntil=0;return true;
    }
    if(k.traffic?.walkDenied(i)){s.headingUntil=0;return false;}
    if(canSide&&!s.retreat){
      s.mode='yield';s.holdUntil=k.tick+this.ticks(p.yieldSeconds)+id%3;s.headingUntil=0;this.counters.yields++;
    }
    return false;
  }
  move(i,waypoint,angle,distance,length){
    const k=this.k,p=this.policy,id=k.id[i];let s=this.states.get(id);const free=k.free?.outdoor(i)&&!s?.retreat;
    // Crossing arbitration is unchanged; the caller uses legacy movement.
    if(s){
      if(s.waypoint!==waypoint){s.waypoint=waypoint;s.best=distance;s.lastProgress=k.tick;s.goodSince=0;if(k.free&&!(free&&s.freePlan?.kind==='yield')){k.free.advanced.finish(i,s,'cancelled');s.freeTarget=null;s.freeReason=null;}}
      if(distance<s.best-p.progressDistance){s.best=distance;s.lastProgress=k.tick;}
      if(!s.retreat){
        const forward=distance+s.tail[k.walkCursor[i]];
        if(forward<s.bestForward-p.progressDistance){s.bestForward=forward;s.lastForward=k.tick;if(!s.goodSince)s.goodSince=k.tick;}
        else if(k.tick-s.lastForward>this.ticks(p.clearAfter))s.goodSince=0;
      }
      this.counters.maxNoProgressSeconds=Math.max(this.counters.maxNoProgressSeconds,(k.tick-s.lastForward)/k.config.hz);
      if(s.retreat&&(k.tick-s.lastProgress)/k.config.hz>=p.retreatTimeout){this.restore(i,s,false);return false;}
      if(free&&s.freeTarget&&k.free.continueDetour(i,s)){this.cancelDecision(id);return true;}
      if(s.holdUntil>k.tick){this.cancelDecision(id);return false;}
      if(s.headingUntil>k.tick&&k.tryMove(i,s.heading,length)){this.cancelDecision(id);return true;}
      if(!free&&k.traffic?.walkDenied(i)){this.cancelDecision(id);s.headingUntil=0;return false;}
      s.headingUntil=0;
    }
    // Look ahead at staggered 5 Hz; after a failed physical direct move
    // enter the bounded decision loop. Ordinary motion is one swept step.
    if(!free&&!s&&(k.tick+id)%this.lookTicks===0&&distance>.75){
      this.counters.lookaheads++;
      const d=Math.min(p.lookDistance,distance);
      // Queue followers keep walking normally; anticipation is limited
      // to genuine head-on encounters, not every occupied distant position.
      const anticipate=!this.probe(i,k.x[i],k.z[i],k.x[i]+Math.cos(angle)*d,k.z[i]+Math.sin(angle)*d)&&this.oncoming(i,angle)>=0;
      if(anticipate){
        const a=angle+PI/4;
        if(this.probe(i,k.x[i],k.z[i],k.x[i]+Math.cos(a)*.25,k.z[i]+Math.sin(a)*.25)&&k.tryMove(i,a,length)){
          s=this.state(i,waypoint,distance);s.mode='steer';s.heading=a;s.headingUntil=k.tick+this.ticks(p.headingHold);
          s.nextDecision=s.headingUntil;this.counters.steers++;return true;
        }
      }
    }
    if(free&&k.traffic?.egress.has(id)){
      // If a detour was interrupted inside a reserved crossing, continue
      // looking for a refuge instead of stopping at the original waypoint.
      s??=this.state(i,waypoint,distance);
      if(k.tick>=s.nextDecision&&this.scheduler.ready(id)){
        const timing=k.timing,t=timing?.mark(),moved=this.decide(i,s,angle,distance,length,(k.tick-s.lastForward)/k.config.hz);
        if(timing)timing.add('localDecisions',t);return moved;
      }
      return false;
    }
    if(free&&s)s.freeReason=null;
    if(k.tryMove(i,angle,length,!!free)){
      if(free)k.free.endCrossingWait(id,true);
      if(s)this.cancelDecision(id);
      if(s&&!s.retreat&&s.goodSince&&k.tick-s.goodSince>=this.ticks(p.clearAfter))this.clear(id);
      return true;
    }
    if(!free&&k.traffic?.walkDenied(i)){if(s)this.cancelDecision(id);return false;}
    if(free&&k.free.waitAtCrossing(i,angle,length)){
      if(s)s.mode='crossing-wait';this.cancelDecision(id);return false;
    }
    s??=this.state(i,waypoint,distance);
    if(free)s.lastDirectVeto=k.free.veto(i);
    if(k.tick>=s.nextDecision&&this.scheduler.ready(id)){
      const stale=(k.tick-(s.retreat?s.lastProgress:s.lastForward))/k.config.hz;
      const timing=k.timing,t=timing?.mark(),moved=this.decide(i,s,angle,distance,length,stale);
      if(timing)timing.add('localDecisions',t);
      if(moved)return true;
      if(s.retreat&&s.waypoint===null)return false; // newly installed retreat
    }
    // Resume direct movement on the very next tick if a blocker clears.
    return false;
  }
  // Reporting only: never feed the ranked list or ages into movement.
  stallDetail(id,s){
    const k=this.k,i=k.slots.get(id),link=this.net.links[k.walkLink[i]],a=k.activities?.people.get(id),person=k.residents?.people.get(id);
    const memory=this.memory.inspect(id),remembered=memory?.obstructions.find(o=>o.link===link?.id);
    const p=this.street.routes[i]?.[k.walkCursor[i]],x=k.x[i],z=k.z[i],g=k.grid;
    let blocker=null,best=Infinity;
    // Identify a body actually in the next short swept segment. A remembered
    // obstacle is labelled separately; it need not be the current blocker.
    if(p){
      const d=Math.hypot(p.x-x,p.z-z),dx=d?(p.x-x)/d:0,dz=d?(p.z-z)/d:0,reach=Math.min(1.6,d);
      for(let row=g.row(z-2.3);row<=g.row(z+2.3);row++)for(let col=g.col(x-2.3);col<=g.col(x+2.3);col++){
        for(let j=g.head[row*g.width+col];j!==-1;j=g.next[j]){
          if(j===i||g.verticallySeparate(i,j))continue;
          const qx=k.x[j]-x,qz=k.z[j]-z,along=qx*dx+qz*dz,t=Math.min(reach,along);
          if(along<=0||along>reach+D||Math.hypot(qx-dx*t,qz-dz*t)>=D+.025)continue;
          if(along<best||along===best&&k.id[j]<blocker.id){
            best=along;const b=k.residents?.people.get(k.id[j]);
            blocker={id:k.id[j],name:b?b.firstName+' '+b.lastName:null,stationary:!k.active[j],activity:k.activities?.people.get(k.id[j])?.kind??null};
          }
        }
      }
    }
    return {id,name:person?person.firstName+' '+person.lastName:null,secondsWithoutProgress:(k.tick-s.lastForward)/k.config.hz,
      mode:s.mode,link:link?.id??null,building:link?.building??null,position:{x,z},destinationBuilding:a?.venue??null,
      activity:a?.kind??'outdoor',phase:a?.phase??'moving',blocker,rememberedBlocker:remembered??null,
      lastVeto:s.lastDirectVeto??null,lastPlanFailure:k.life?.people.get(id)?.lastPlanFailure??null};
  }
  longestStalls(limit=10){
    const k=this.k;
    return [...this.states].filter(([id,s])=>k.active[k.slots.get(id)]&&(k.tick-s.lastForward)/k.config.hz>=this.policy.stalledAfter)
      .sort((a,b)=>a[1].lastForward-b[1].lastForward||a[0]-b[0]).slice(0,limit).map(([id,s])=>this.stallDetail(id,s));
  }
  stats(){
    const k=this.k,p=this.policy;let tracked=0,stalled=0,yielding=0,retreating=0,longest=0;
    for(const [id,s] of this.states){
      if(!k.active[k.slots.get(id)])continue;
      tracked++;
      const age=(k.tick-s.lastForward)/k.config.hz;
      if(s.retreat)retreating++;longest=Math.max(longest,age);if(age>=p.stalledAfter)stalled++;
      if(s.holdUntil>k.tick)yielding++;
    }
    return {...this.counters,...this.scheduler.stats(k.config.hz),...this.memory.stats(),tracked,stalled,yielding,retreating,longestNoProgressSeconds:longest,stalls:this.longestStalls()};
  }
  inspect(id){
    const k=this.k,s=this.states.get(id),memory=this.memory.inspect(id),wait=this.scheduler.wait(id);
    return s||memory?{mode:s?.mode??'normal',secondsWithoutProgress:s?(k.tick-s.lastForward)/k.config.hz:0,retreating:!!s?.retreat,memory,stall:s&&k.active[k.slots.get(id)]?this.stallDetail(id,s):null,
      decisionQueueSeconds:wait===null?null:wait/k.config.hz,
      lastScoredDecisionSeconds:s?.lastDecisionTick===undefined?null:(k.tick-s.lastDecisionTick)/k.config.hz,
      lastDecisionWaitSeconds:s?.lastDecisionWaitTicks===undefined?null:s.lastDecisionWaitTicks/k.config.hz}:null;
  }
  verify(){return this.memory.verify()&&this.scheduler.verify(id=>this.states.has(id)&&!!this.k.active[this.k.slots.get(id)]);}
  digest(){return [[...this.states.entries()].sort((a,b)=>a[0]-b[0]),this.memory.digest(),this.street.intents.slice(0,this.k.count),this.scheduler.digest()];}
}
