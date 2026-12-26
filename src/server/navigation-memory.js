// Sparse, private navigation observations. This is advisory routing memory,
// never a collision override, global closure, admission rule or claim timer.
import {WALK_RADIUS} from '../shared/mobility.js';
const D=2*WALK_RADIUS;
export const MEMORY_POLICY=Object.freeze({attempts:2,seconds:45,goalSeconds:45,moveInvalidates:.65,
  maxObstructions:4,maxGoals:4,routeRetry:10,routeDecisionsPerSecond:60,maxSearchNodes:2048,maxReplacementPlans:4});
const dist=(x,z,a,b)=>Math.hypot(x-a,z-b);
export class NavigationMemory{
  constructor(k){this.k=k;this.net=k.street.net;this.people=new Map();this.counters={clearanceChecks:0,narrowPassages:0,
    observations:0,routeAttempts:0,routeChanges:0,routeUnavailable:0,routeDeferred:0,destinationsReconsidered:0,rememberedGoalSkips:0};}
  ticks(s){return Math.max(1,Math.ceil(s*this.k.config.hz));}
  beginTick(){
    this.remaining=Math.ceil(MEMORY_POLICY.routeDecisionsPerSecond/this.k.config.hz);
    // Low-frequency cleanup; validity is checked lazily at every actual use.
    if(this.k.tick%this.ticks(5)===0)for(const [id,r] of this.people){
      r.obstructions=r.obstructions.filter(o=>this.valid(o));r.goals=r.goals.filter(g=>g.until>this.k.tick);
      if(!r.obstructions.length&&!r.goals.length&&(!r.last||this.k.tick-r.last.tick>this.ticks(120)))this.people.delete(id);
    }
  }
  clear(id){this.people.delete(id);}
  record(id){let r=this.people.get(id);if(!r){r={obstructions:[],goals:[],last:null};this.people.set(id,r);}return r;}
  valid(o){
    const k=this.k;if(o.until<=k.tick)return false;
    if(!o.blocker)return true;
    const j=k.slots.get(o.blocker);
    return j!==undefined&&dist(k.x[j],k.z[j],o.x,o.z)<MEMORY_POLICY.moveInvalidates;
  }
  // Check the actual swept forward segment for a nearby physical body.
  // An axis-aligned corridor's safe rectangle already subtracts our radius.
  // If both extreme centre positions at the body's cross-section are less
  // than two radii from the blocker, no centre can pass that cross-section.
  observe(i,angle,distance){
    const k=this.k,id=k.id[i],link=k.walkLink[i],l=this.net.links[link],a=this.net.points[l.a],b=this.net.points[l.b];
    const horizontal=Math.abs(a.x-b.x)>1e-6,x=k.x[i],z=k.z[i],dx=Math.cos(angle),dz=Math.sin(angle);
    const reach=Math.min(1.6,Math.max(.25,distance)),g=k.grid;let jBest=-1,best=Infinity;
    this.counters.clearanceChecks++;
    for(let row=g.row(z-2.3);row<=g.row(z+2.3);row++)for(let col=g.col(x-2.3);col<=g.col(x+2.3);col++){
      for(let j=g.head[row*g.width+col];j!==-1;j=g.next[j]){
        if(j===i)continue;
        const qx=k.x[j]-x,qz=k.z[j]-z,along=qx*dx+qz*dz;
        if(along<=0||along>reach+D)continue;
        const t=Math.min(reach,along);if(dist(qx,qz,dx*t,dz*t)>=D+.025)continue;
        if(along<best||(along===best&&k.id[j]<k.id[jBest])){best=along;jBest=j;}
      }
    }
    const px=jBest>=0?k.x[jBest]:x+dx*.25,pz=jBest>=0?k.z[jBest]:z+dz*.25;
    const axis=horizontal?px:pz,side=horizontal?pz:px,lo=horizontal?l.safe.minZ:l.safe.minX,hi=horizontal?l.safe.maxZ:l.safe.maxX;
    const axisLo=horizontal?l.safe.minX:l.safe.minZ,axisHi=horizontal?l.safe.maxX:l.safe.maxZ;
    const narrow=jBest>=0&&axis>=axisLo&&axis<=axisHi&&Math.max(Math.abs(side-lo),Math.abs(side-hi))<D-.015;
    const blocker=jBest>=0?k.id[jBest]:0,stationary=jBest>=0&&!k.active[jBest];
    if(narrow)this.counters.narrowPassages++;
    const r=this.record(id);r.obstructions=r.obstructions.filter(o=>this.valid(o));
    // Group the same failed passage even if a different member of a
    // stationary crowd is the nearest blocker on the next approach.
    const existing=r.obstructions.find(o=>o.link===link&&(
      o.blocker===blocker?dist(o.x,o.z,px,pz)<(blocker?MEMORY_POLICY.moveInvalidates:.9):
      o.blocker&&blocker&&Math.abs(o.axis-axis)<.75&&dist(o.x,o.z,px,pz)<1.8));

    const o=existing??{link,blocker,x:px,z:pz,axis,horizontal,attempts:0,nextRoute:0};
    if(!existing){if(r.obstructions.length>=MEMORY_POLICY.maxObstructions)r.obstructions.shift();r.obstructions.push(o);}
    else if(o.blocker!==blocker)Object.assign(o,{blocker,x:px,z:pz,axis});
    // Keep the original observed body position as the invalidation anchor.
    o.narrow=narrow;o.stationary=stationary;o.reason=narrow?'Insufficient passing clearance':blocker?'Repeatedly blocked by a Sim':'Repeated obstruction or corridor boundary';
    o.until=k.tick+this.ticks(MEMORY_POLICY.seconds);this.counters.observations++;
    return o;
  }
  // A confirmed observation excludes a local axial interval, not an entire
  // building. Partial segments on either side of a blocked aisle remain
  // usable; an actor already inside the interval can move away from it.
  confirmed(o){return o.attempts>=MEMORY_POLICY.attempts||(o.narrow&&o.stationary&&o.attempts>0);}
  avoidance(id){
    const obs=this.people.get(id)?.obstructions.filter(o=>this.confirmed(o)&&this.valid(o));
    if(!obs?.length)return null;
    const byLink=new Map();for(const o of obs){if(!byLink.has(o.link))byLink.set(o.link,[]);byLink.get(o.link).push(o);}
    return (link,a,b)=>{
      for(const o of byLink.get(link)||[]){
        const from=(o.horizontal?a.x:a.z)-o.axis,to=(o.horizontal?b.x:b.z)-o.axis,pad=o.blocker?D*.85:.38;
        if(Math.abs(to-from)<1e-7)continue;
        if(Math.min(from,to)>pad||Math.max(from,to)<-pad)continue;
        if(Math.abs(from)<=pad&&Math.abs(to)>Math.abs(from)&&from*to>=0)continue;
        return true;
      }
      return false;
    };
  }
  rememberGoal(id,slot,x,z){
    const r=this.record(id);r.goals=r.goals.filter(g=>g.until>this.k.tick&&!(slot?g.slot===slot:dist(g.x,g.z,x,z)<.6));
    if(r.goals.length>=MEMORY_POLICY.maxGoals)r.goals.shift();
    r.goals.push({slot:slot??null,x,z,until:this.k.tick+this.ticks(MEMORY_POLICY.goalSeconds)});
  }
  avoidsGoal(id,slot,x,z){
    return !!this.people.get(id)?.goals.some(g=>g.until>this.k.tick&&(slot&&g.slot===slot||dist(g.x,g.z,x,z)<.6));
  }
  reconsider(i,o){
    const k=this.k,id=k.id[i],street=k.street;
    if(k.tick<o.nextRoute)return false;
    if(this.remaining<=0){this.counters.routeDeferred++;return false;}
    this.remaining--;o.nextRoute=k.tick+this.ticks(MEMORY_POLICY.routeRetry);
    const r=this.record(id),avoid=this.avoidance(id),x=k.tx[i],z=k.tz[i],route=street.routes[i],goal=route.at(-1);
    this.counters.routeAttempts++;
    const remaining=route.slice(k.walkCursor[i]);
    const affected=avoid&&remaining.some((p,j)=>avoid(p.link,j?remaining[j-1]:{x:k.x[i],z:k.z[i]},p));
    const next=affected?street.findPlan(i,x,z,goal.link,avoid):false;
    const detail=o.reason+(o.blocker?' · Sim #'+o.blocker:'');
    const same=next&&next.length===remaining.length&&next.every((p,j)=>p.link===remaining[j].link&&p.node===remaining[j].node&&p.x===remaining[j].x&&p.z===remaining[j].z);
    if(next&&!same){
      street.assign(i,next,street.intents[i]);this.counters.routeChanges++;
      r.last={tick:k.tick,action:'Alternative route',reason:detail,from:{x,z},to:{x,z}};
      return true;
    }
    this.counters.routeUnavailable++;
    // Deliberately distinguish optional activity destinations from required
    // travel (explicit target, clerk reporting to work, exit, home visit).
    const activity=k.activities?.people.get(id),casual=street.intents[i]==='roam';
    const optional=k.activities?.canReconsider(i)||casual;
    if(optional){
      this.rememberGoal(id,activity?.slot?.id,x,z);
      const changed=k.activities?.reconsider(i,detail)|| (casual&&street.choose(i,true));
      if(changed){
        this.counters.destinationsReconsidered++;
        r.last={tick:k.tick,action:'New destination',reason:detail,from:{x,z},to:{x:k.tx[i],z:k.tz[i]}};
        return true;
      }
    }
    r.last={tick:k.tick,action:'Retaining destination',reason:detail+' · no known alternative',from:{x,z},to:{x,z}};
    return false;
  }
  stats(){
    let rememberedObstructions=0,rememberedDestinations=0,rememberingSims=0;
    for(const r of this.people.values()){
      const a=r.obstructions.filter(o=>this.valid(o)).length,b=r.goals.filter(g=>g.until>this.k.tick).length;
      rememberedObstructions+=a;rememberedDestinations+=b;if(a||b)rememberingSims++;
    }
    return {...this.counters,rememberedObstructions,rememberedDestinations,rememberingSims};
  }
  inspect(id){
    const r=this.people.get(id);if(!r)return null;
    const k=this.k;
    return {lastDecision:r.last,obstructions:r.obstructions.filter(o=>this.valid(o)).map(o=>({
      link:this.net.links[o.link].id,blocker:o.blocker,reason:o.reason,stationary:o.stationary,attempts:o.attempts,
      confirmed:this.confirmed(o),remainingSeconds:(o.until-k.tick)/k.config.hz
    })),goals:r.goals.filter(g=>g.until>k.tick).map(g=>({...g,remainingSeconds:(g.until-k.tick)/k.config.hz}))};
  }
  verify(){
    const k=this.k;
    for(const [id,r] of this.people){
      if(!k.slots.has(id)||r.obstructions.length>MEMORY_POLICY.maxObstructions||r.goals.length>MEMORY_POLICY.maxGoals)return false;
      for(const o of r.obstructions)if(!this.net.links[o.link]||!Number.isFinite(o.axis)||!Number.isFinite(o.x)||!Number.isFinite(o.z)||!Number.isInteger(o.attempts)||o.attempts<0)return false;
      for(const g of r.goals)if(!Number.isFinite(g.x)||!Number.isFinite(g.z)||!Number.isFinite(g.until))return false;
    }
    return true;
  }
  digest(){return [...this.people.entries()].sort((a,b)=>a[0]-b[0]);}
}
