import {STOREY_HEIGHT} from '../shared/storeys.js';
// Server-owned, optional activity experiment. Durable IDs, not dense slots,
// own claims/timers/history. Navigation and physical collision stay in Kernel.
import {inRect,walkPoint,WALK_RADIUS} from '../shared/mobility.js';
import {staticClear} from '../shared/world.js';
import {MEMORY_POLICY} from './navigation-memory.js';
const CLEAR=2*WALK_RADIUS+.12,ARRIVAL=.08,CLAIM_CLEAR=2*WALK_RADIUS+2*ARRIVAL+.02;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
import {isDomestic} from './life.js';
import {mix,initial,personality} from './personality.js';
export {personality} from './personality.js';
export class Activities {
  constructor(k){
    this.k=k;this.street=k.street;this.net=k.street.net;
    this.people=new Map();this.active=new Set();this.seated=new Set();this.claims=new Map();this.events=new Map();this.venues=new Map();this.near=new Map();
    this.counters={decisions:0,visits:0,departures:0,browses:0,wanders:0,sits:0,dines:0,chats:0,clerkChats:0,shopperChats:0,completed:0,planFailures:0};
    this.entries=new Map();
    for(const [i,l] of this.net.links.entries())if(l.kind==='doorway'&&!l.yard){
      // Approach on the usual side of the door. No exclusive claim on an
      // entrance, and no need to know which piece of furniture we'll use.
      const {x,z}=this.street.endStep(i,l.b);
      this.entries.set(l.building,{building:l.building,x,z,link:i});
    }
    this.interiorLinks=new Map();
    for(const [i,l] of this.net.links.entries())if(l.kind==='interior'&&l.building){
      if(!this.interiorLinks.has(l.building))this.interiorLinks.set(l.building,[]);
      this.interiorLinks.get(l.building).push(i);
    }
    for(const b of k.world.streetGeometry.buildings){
      if(b.kind==='home'||!k.config.activities)continue;
      const links=this.interiorLinks.get(b.id)??[];
      const approach=this.net.links.findIndex(l=>l.shopApproach===b.id);
      if(approach<0)continue;
      const outdoors=this.net.links[approach],walkNode=[outdoors.a,outdoors.b].find(n=>this.net.adj[n].some(i=>this.net.links[i].kind==='sidewalk'));
      if(walkNode===undefined)continue;
      const exits=[];
      for(const i of this.net.adj[walkNode]){
        const l=this.net.links[i];if(l.kind!=='sidewalk')continue;
        const a=this.net.points[walkNode],q=this.net.points[l.a===walkNode?l.b:l.a];
        const d=Math.min(3,l.length*.5);
        exits.push({x:a.x+(q.x-a.x)*d/l.length,z:a.z+(q.z-a.z)*d/l.length,link:i});
        if(!this.near.has(i))this.near.set(i,[]);this.near.get(i).push(b.id);
      }
      this.near.set(approach,[b.id]);
      const slots=this.makeSlots(b);
      // Free walking targets come from existing interior corridors, not a
      // scripted store itinerary; virtual claims prevent identical targets.
      for(const i of links){
        const l=this.net.links[i];if(l.width<2||l.length<1.4)continue;
        const a=this.net.points[l.a],q=this.net.points[l.b],position={x:(a.x+q.x)/2,z:(a.z+q.z)/2};
        if(slots.some(s=>dist(s.position,position)<CLEAR))continue;
        slots.push({id:l.id+':wander',building:b.id,role:'wander',position,link:i});
      }
      for(const s of slots)s.conflicts=slots.filter(p=>p!==s&&p.level===s.level&&dist(p.position,s.position)<CLAIM_CLEAR).map(p=>p.id);
      // Larger dining venues can attract one visitor per seat without
      // changing the small-shop spontaneous-visit budget.
      const dining=slots.filter(s=>s.role==='dine'),browse=slots.some(s=>s.role==='browse');
      const visitorLimit=Math.max(4,dining.length);
      this.venues.set(b.id,{id:b.id,slots,exits,visitorLimit,visitors:new Set(),dining,browse,entry:this.entries.get(b.id),door:b.door.center});
    }
  }
  // The same reachable slot/claim descriptor is used for domestic and
  // commercial furniture. A model's role, not its recipe, determines use.
  makeSlots(b){
    const links=this.interiorLinks.get(b.id)??[];
    const slots=b.slots.map(s=>({...s,building:b.id,link:s.link??links.find(i=>inRect(this.net.links[i].safe,s.position.x,s.position.z))??links.find(i=>walkPoint(this.net.links[i],s.position.x,s.position.z))})).filter(s=>s.link!==undefined);
    for(const s of slots)s.conflicts=slots.filter(p=>p!==s&&p.level===s.level&&dist(p.position,s.position)<CLAIM_CLEAR).map(p=>p.id);
    return slots;
  }
  random(r){r.rng=(r.rng+0x6d2b79f5)>>>0;return mix(r.rng)/4294967296;}
  position(i){return {x:this.k.x[i],z:this.k.z[i]};}
  record(id){
    let r=this.people.get(id);
    if(!r){r={id,rng:initial(this.k.config.seed,id),traits:this.k.residents?.traits(id)??personality(this.k.config.seed,id),kind:'outdoor',phase:'moving',venue:null,slot:null,partner:0,due:0,visitSteps:0,visits:0,recent:[],history:[]};this.people.set(id,r);}
    return r;
  }
  note(r,action,detail=''){
    r.history.push({tick:this.k.tick,action,detail});if(r.history.length>10)r.history.shift();
  }
  unschedule(r){
    if(!r.due)return;
    const bucket=this.events.get(r.due);bucket?.delete(r.id);if(bucket&&!bucket.size)this.events.delete(r.due);r.due=0;
  }
  schedule(r,seconds){
    this.unschedule(r);r.due=this.k.tick+Math.max(1,Math.ceil(seconds*this.k.config.hz));
    if(!this.events.has(r.due))this.events.set(r.due,new Set());this.events.get(r.due).add(r.id);
  }
  release(r){
    if(r.slot?.seated)this.seated.delete(r.id);
    if(r.slot&&this.claims.get(r.slot.id)===r.id)this.claims.delete(r.slot.id);
    r.slot=null;
  }
  clearAt(i,p,level){const k=this.k;return k.grid.clear(i,p.x,p.z,p.x,p.z,k.x,k.z,CLEAR,(level??0)*STOREY_HEIGHT);}
  available(i,s){return !this.claims.has(s.id)&&!s.conflicts.some(id=>this.claims.has(id))&&this.clearAt(i,s.position,s.level);}
  stop(i,r){
    const k=this.k;k.active[i]=0;k.detourUntil[i]=0;k.blocked[i]=0;
    if(r.slot?.seated)this.seated.add(r.id);
    if(r.slot?.facing)k.heading[i]=Math.atan2(r.slot.facing.z,r.slot.facing.x);
  }
  travel(i,r,s,kind,steps=null){
    if(s.role==='dine'&&this.inside(i)?.id!==s.building)return false;
    if(['fridge','cook','eat'].includes(s.role)&&this.k.life&&!this.k.life.localSlot(i,s))return false;
    if(!this.available(i,s)||!(steps?this.street.assign(i,steps):this.street.plan(i,s.position.x,s.position.z,s.link))){return false;}
    this.claims.set(s.id,r.id);r.slot=s;r.kind=kind;r.phase='travel';r.venue=s.building;this.active.add(r.id);
    this.note(r,'walk to '+kind,s.furniture??s.id);return true;
  }
  // A physical retreat can carry someone back through the front door.
  // Give up the local action on actual exit, never on a wait deadline.
  crossedOut(i,building){
    const k=this.k,id=k.id[i],r=this.people.get(id);
    if(r?.phase!=='travel'||r.slot?.building!==building)return;
    if(r.kind==='dine'){
      const v=this.venues.get(building);
      this.release(r);k.life?.decline(id,v,'Backed out of restaurant');
      this.leave(i,r,v);
    }else if(isDomestic(r)&&!r.slot.yard){
      this.note(r,'left home before '+r.kind,building);
      this.cancel(id);this.street.choose(i);
    }
  }
  // A destination belongs to the walker. Only a local interaction owns a
  // slot. Check a replacement path before cancelling e.g. a work commute.
  approach(i,r,entry,kind,diagnostic){
    const {x,z,link,building}=entry,memory=this.k.recovery?.memory;
    if(memory?.avoidsGoal(r.id,null,x,z))return false;
    const steps=this.street.findPlan(i,x,z,link,memory?.avoidance(r.id),diagnostic);
    if(!steps)return false;
    if(this.active.has(r.id))this.cancel(r.id);
    const v=this.venues.get(building);
    if(v)this.join(r,v);
    r.venue=building;r.phase='travel';r.kind=kind;this.active.add(r.id);
    this.note(r,'heading to '+kind,building);
    return this.street.assign(i,steps);
  }
  // Only people in the immediate doorway count, including those leaving.
  // A full dining room with a clear entrance is a different situation.
  crowd(i,v){
    const k=this.k,{x,z}=v.door,g=k.grid;
    let count=0;
    for(let row=g.row(z-2.5);row<=g.row(z+2.5);row++)for(let col=g.col(x-2.5);col<=g.col(x+2.5);col++){
      for(let j=g.head[row*g.width+col];j!==-1;j=g.next[j])
        if(j!==i&&(k.x[j]-x)**2+(k.z[j]-z)**2<6.25)count++;
    }
    return count;
  }
  interested(i,v){
    const k=this.k,{x,z}=v.entry;
    if(k.life?.recentlyDeclined(k.id[i],v)||k.recovery?.memory.avoidsGoal(k.id[i],null,x,z))return false;
    const crowd=this.crowd(i,v);
    if(crowd<2)return true;
    const patience=k.residents?.traits(k.id[i])?.patience??50;
    return k.randomFor(i)<(1+patience/100)/(1+crowd*crowd);
  }
  // Try nearby seats after checking hunger again inside the venue,
  // skipping claimed, occupied and personally remembered positions.
  dine(i,r,v){
    if(this.inside(i)!==v)return false;
    const memory=this.k.recovery?.memory,avoid=memory?.avoidance(r.id),here=this.position(i);
    const seats=v.dining.filter(s=>this.available(i,s)&&!memory?.avoidsGoal(r.id,s.id,s.position.x,s.position.z));
    seats.sort((a,b)=>dist(a.position,here)-dist(b.position,here));
    for(const s of seats.slice(0,MEMORY_POLICY.maxReplacementPlans)){
      const steps=this.street.findPlan(i,s.position.x,s.position.z,s.link,avoid);
      if(!steps)continue;
      if(r.kind==='work')this.cancel(r.id);
      if(!v.visitors.has(r.id))this.join(r,v);
      return this.travel(i,r,s,'dine',steps);
    }
    return false;
  }
  join(r,v){
    if(r.venue===v.id&&v.visitors.has(r.id))return;
    v.visitors.add(r.id);r.venue=v.id;r.visitSteps=0;r.recent=[];r.visits++;this.counters.visits++;this.active.add(r.id);
    this.note(r,'visit',v.id);
  }
  leave(i,r,v){
    // Reach an actual sidewalk beyond the approach, not the occupied doorway.
    const shuffled=v.exits.slice();if(this.random(r)<.5)shuffled.reverse();
    const choices=[...shuffled.filter(p=>this.clearAt(i,p)),...shuffled];
    const avoid=this.k.recovery?.memory.avoidance(r.id);
    // An exit remains important: prefer known-clear topology, but retain
    // the physical exit route if memory offers no alternate.
    for(const a of avoid?[avoid,null]:[null])for(const p of choices)if(this.street.plan(i,p.x,p.z,p.link,a)){
      r.kind='leave';r.phase='travel';this.note(r,'leave',v.id);return true;
    }
    this.counters.planFailures++;
    this.endVisit(r,false);return this.street.choose(i);
  }
  endVisit(r,completed=true){
    this.release(r);this.unschedule(r);
    this.venues.get(r.venue)?.visitors.delete(r.id);
    if(completed){this.counters.departures++;this.note(r,'left',r.venue);}
    r.venue=null;r.kind='outdoor';r.phase='moving';r.partner=0;this.active.delete(r.id);
  }
  clerkFor(s,v){
    const work=v.slots.find(p=>p.role==='work'&&p.furniture===s.furniture);
    const id=work&&this.claims.get(work.id),r=this.people.get(id);
    return r?.kind==='work'&&r.phase==='using'&&!r.partner?r:null;
  }
  decide(i,r,v,entering=false,reconsidering=false){
    this.release(r);this.unschedule(r);this.counters.decisions++;
    const t=r.traits,options=[],memory=this.k.recovery?.memory,avoid=memory?.avoidance(r.id);let searches=0;
    for(const s of v.slots){
      if(s.role==='work'||s.role==='dine'&&this.k.life||!this.available(i,s))continue;
      if(memory?.avoidsGoal(r.id,s.id,s.position.x,s.position.z)){memory.counters.rememberedGoalSkips++;continue;}
      let weight=s.role==='browse'?1+t.curiosity/35:s.role==='wander'?(.35+t.restlessness/65):(s.role==='sit'||s.role==='dine')?(.55+(100-t.restlessness)/45):s.role==='checkout'&&this.clerkFor(s,v)?(.45+t.sociability/30):0;
      if(r.recent.includes(s.id))weight*=.14;
      if(weight>0)options.push({s,weight});
    }
    // Soft preference to leave increases with completed activities: never a
    // mandatory sequence or deadline. Other options can still win.
    if(!entering&&!reconsidering)options.push({s:null,weight:.23+r.visitSteps*.43+t.restlessness/150});
    while(options.length){
      let roll=this.random(r)*options.reduce((n,p)=>n+p.weight,0);
      const index=options.findIndex(p=>(roll-=p.weight)<0);
      const {s}=options.splice(index<0?options.length-1:index,1)[0];
      if(!s)return this.leave(i,r,v);
      const kind=s.role==='checkout'?'clerk-chat':s.role;
      if(avoid){
        if(searches++>=MEMORY_POLICY.maxReplacementPlans)break;
        const steps=this.street.findPlan(i,s.position.x,s.position.z,s.link,avoid);
        if(!steps){memory.counters.rememberedGoalSkips++;continue;}
        if(this.travel(i,r,s,kind,steps))return true;
      }else if(this.travel(i,r,s,kind))return true;
      this.counters.planFailures++;
    }
    return this.leave(i,r,v);
  }
  // Optional trips can change before entry too. Work, explicit destinations
  // and a physical exit still need their own completion or cancellation.
  canReconsider(i){
    if(this.k.life?.canReconsider(i))return true;
    const id=this.k.id[i],r=this.people.get(id),v=this.inside(i);
    if(r?.kind==='visit'||r?.kind==='restaurant')return true;
    if(!v)return false;
    if(r?.phase==='travel')return r.venue===v.id&&['browse','wander','clerk-chat','sit','dine'].includes(r.kind);
    return this.street.intents?.[i]==='roam'&&(!r||r.phase==='moving');
  }
  reconsider(i,reason){
    if(this.k.life?.canReconsider(i))return this.k.life.reconsider(i,reason);
    if(!this.canReconsider(i))return false;
    const id=this.k.id[i],v=this.inside(i),r=this.record(id);
    if(r.kind==='visit'||r.kind==='restaurant'){
      // Back out along the approach if already at the door. Farther away
      // take a local walk and let the next needs decision pick a new place.
      const target=this.venues.get(r.venue),link=this.net.links[this.k.walkLink[i]];
      if(this.k.life)this.k.life.decline(id,target,reason);
      else this.note(r,'reconsidered '+r.kind,reason);
      if(link.shopApproach===target.id||link.building===target.id)return this.leave(i,r,target);
      if(!this.street.choose(i,true))return false;
      this.endVisit(r,false);return true;
    }
    if(r.kind==='dine'&&this.k.life){
      this.note(r,'reconsidered table',reason);this.release(r);
      if(this.dine(i,r,v))return true;
      this.k.life.decline(id,v,'No reachable table');
      return this.leave(i,r,v);
    }
    this.join(r,v);
    // This is an intentional cancellation of an optional action, never
    // an expired live claim or a fabricated arrival/completion.
    this.note(r,'reconsidered destination',reason);
    return this.decide(i,r,v,false,true);
  }
  seedResidents(){
    // Only the roster's assigned employee may start the test work action.
    // Assignment and physical arrival still stay separate.
    for(const job of this.k.residents.jobs.values()){
      const id=this.k.residents.jobOwners.get(job.id);if(id===undefined)continue;
      const i=this.k.slots.get(id),v=this.venues.get(job.building),work=v?.slots.find(s=>s.id===job.slot);
      if(!work||i===undefined)continue;
      const r=this.record(id);
      if(this.travel(i,r,work,'work'))this.street.initialVisits++;
      else {this.counters.planFailures++;this.note(r,'initial commute unavailable',job.id);}
    }
  }
  seed(used=new Set()){
    // Anonymous tests only. Staff every checkout before recruiting any
    // shoppers, so one shop can't take a neighbour's nearest clerk.
    const k=this.k;
    function nearest(p,count){
      const best=[],d=i=>(k.x[i]-p.x)**2+(k.z[i]-p.z)**2;
      for(let i=0;i<k.count;i++){
        if(used.has(k.id[i]))continue;
        const dist=d(i);
        let j=best.length;
        while(j>0){
          const other=best[j-1],prev=d(other);
          if(prev<dist||prev===dist&&k.id[other]<k.id[i])break;
          j--;
        }
        if(j<count){best.splice(j,0,i);if(best.length>count)best.pop();}
      }
      return best;
    }
    const visits=[];
    for(const v of this.venues.values()){
      const works=v.slots.filter(s=>s.role==='work'),p=works[0]?.position??v.slots.find(s=>s.role==='browse'||s.role==='dine')?.position;
      if(!p)continue;
      visits.push({v,p});
      for(const work of works){
        const [i]=nearest(work.position,1);
        if(i!==undefined&&this.travel(i,this.record(k.id[i]),work,'work')){
          used.add(k.id[i]);this.street.initialVisits++;
        }
      }
    }
    for(const {v,p} of visits){
      for(const i of nearest(p,4)){
        const r=this.record(k.id[i]);this.visit(i,r,v);
        if(r.kind!=='leave'&&r.kind!=='outdoor'){used.add(r.id);this.street.initialVisits++;}
      }
    }
  }
  pastDoor(i,l){
    const t=l.threshold;
    return t&&(this.k.x[i]-t.x)*t.front.x+(this.k.z[i]-t.z)*t.front.z<0;
  }
  inside(i){
    const l=this.net.links[this.k.walkLink[i]];
    return l.kind==='interior'||this.pastDoor(i,l)?this.venues.get(l.building):null;
  }
  beginChat(i,r,other,clerk){
    const k=this.k,j=k.slots.get(other.id);if(j===undefined||other.partner||r.partner)return false;
    r.partner=other.id;other.partner=r.id;r.kind='chat';r.phase='using';this.stop(i,r);
    if(!clerk){this.unschedule(other);other.kind='chat';this.stop(j,other);}
    k.heading[i]=Math.atan2(k.z[j]-k.z[i],k.x[j]-k.x[i]);
    k.heading[j]=Math.atan2(k.z[i]-k.z[j],k.x[i]-k.x[j]);
    const duration=4+(r.traits.chattiness+other.traits.chattiness)/35+this.random(r)*4;
    this.schedule(r,duration);
    this.counters.chats++;this.counters[clerk?'clerkChats':'shopperChats']++;
    const greetings=clerk?[['How are things today?','Not bad at all.'],['Lovely produce today.','Thank you!'],['Hello there!','Welcome in.']]:[['Hello there!','Nice to see you.'],['How are you doing?','Quite well, thanks.'],['Find anything interesting?','Just looking around.']];
    // Deterministic flavor only; no extra RNG draw alters activity decisions.
    const [line,reply]=greetings[mix(r.rng)%greetings.length];
    this.note(r,'chat','Sim #'+other.id+' · “'+line+'” / “'+reply+'”');
    this.note(other,'chat','Sim #'+r.id+' · “'+line+'” / “'+reply+'”');return true;
  }
  tryShopperChat(i,r,v){
    if(this.random(r)>r.traits.sociability/125)return;
    for(const id of v.visitors){
      const other=this.people.get(id);if(id===r.id||other?.kind!=='browse'||other.phase!=='using'||other.partner)continue;
      const j=this.k.slots.get(id);if(j===undefined)continue;
      const a=this.position(i),b=this.position(j);
      if(dist(a,b)>3||!staticClear(this.k.world,a.x,a.z,b.x,b.z,.01))continue;
      if(this.random(r)<other.traits.sociability/100&&this.beginChat(i,r,other,false))return;
    }
  }
  visit(i,r,v){
    if(this.inside(i)===v)return this.startVisit(i,r,v,true);
    if(this.approach(i,r,v.entry,'visit'))return true;
    return this.street.choose(i);
  }
  startVisit(i,r,v,entering){
    const life=this.k.life;
    this.join(r,v);
    if(v.dining.length&&life){
      if(life.wantsMeal(r.id)){
        if(this.dine(i,r,v))return true;
        life.decline(r.id,v,'No reachable table');
        return this.leave(i,r,v);
      }
      if(r.kind==='restaurant'){
        this.note(r,'changed meal plans','No longer hungry');
        return this.leave(i,r,v);
      }
    }
    return this.decide(i,r,v,entering);
  }
  arrived(i){
    const k=this.k,id=k.id[i];k.life?.explicitArrival(id);let r=this.people.get(id);
    if(r?.phase==='travel'){
      if(k.life?.arrived(i,r))return false;
      const v=this.venues.get(r.venue);
      if(r.kind==='leave'){
        this.endVisit(r);
        const person=k.life?.people.get(id);
        if(person?.rejected&&k.life.wantsMeal(id))k.life.schedule(person,1);
        return this.street.choose(i);
      }
      if(r.kind==='restaurant'||r.kind==='visit'){
        if(this.inside(i)!==v)return this.leave(i,r,v);
        this.note(r,'entered',v.id);
        return this.startVisit(i,r,v,true);
      }
      if(r.kind==='work'){r.phase='using';this.stop(i,r);this.note(r,'working',r.slot.furniture);return false;}
      r.visitSteps++;r.recent.push(r.slot.id);if(r.recent.length>3)r.recent.shift();
      if(r.kind==='wander'){this.counters.wanders++;this.counters.completed++;this.note(r,'wandered');return this.decide(i,r,v);}
      if(r.kind==='clerk-chat'){
        const clerk=this.clerkFor(r.slot,v);
        if(clerk&&this.beginChat(i,r,clerk,true))return false;
        this.note(r,'clerk unavailable');return this.decide(i,r,v);
      }
      if(r.kind==='sit'||r.kind==='dine'){
        const dining=r.kind==='dine';r.phase='using';this.stop(i,r);
        this.counters[dining?'dines':'sits']++;this.note(r,r.kind,r.slot.furniture);
        this.schedule(r,(dining?25:12)+(100-r.traits.restlessness)/8+this.random(r)*(dining?15:12));
        return false;
      }
      if(r.kind==='browse'){
        r.phase='using';this.stop(i,r);this.counters.browses++;this.note(r,'browse',r.slot.furniture);
        this.schedule(r,4+(100-r.traits.restlessness)/16+this.random(r)*7);
        this.tryShopperChat(i,r,v);return false;
      }
    }
    const v=this.inside(i);
    if(v)return this.startVisit(i,r??this.record(id),v,false);
    // Occasional optional visit from adjacent sidewalk. Limit intentionally
    // recruited shoppers; naturally arriving walkers still make their own choices.
    const near=this.near.get(k.walkLink[i]);
    if(near?.length){
      r??=this.record(id);
      if(this.random(r)<.18){
        const v=this.venues.get(near[Math.floor(this.random(r)*near.length)]);
        if(v.visitors.size<v.visitorLimit&&(v.browse||v.dining.length&&(!k.life||k.life.wantsMeal(id)))&&this.interested(i,v))
          return this.visit(i,r,v);
      }
    }
    return this.street.choose(i);
  }
  finish(r){
    const k=this.k,i=k.slots.get(r.id),v=this.venues.get(r.venue);
    if(i===undefined||!v)return;
    const other=this.people.get(r.partner);
    if(other){
      k.life?.conversation(r.id);k.life?.conversation(other.id);
      other.partner=0;r.partner=0;
      this.note(other,'conversation ended','Sim #'+r.id);
      if(other.kind==='chat'&&other.phase==='using'){
        this.unschedule(other);this.counters.completed++;
        const j=k.slots.get(other.id);if(j!==undefined)this.decide(j,other,this.venues.get(other.venue));
      }
    }
    this.counters.completed++;this.note(r,'finished '+r.kind);
    if(r.kind==='dine'&&k.life){
      k.life.restaurantMeal(r.id);
      this.release(r);this.leave(i,r,v);return;
    }
    this.decide(i,r,v);
  }
  advance(){
    const due=this.events.get(this.k.tick);if(!due)return;
    this.events.delete(this.k.tick);
    for(const id of due){const r=this.people.get(id);if(r?.due!==this.k.tick)continue;r.due=0;this.finish(r);}
  }
  cancel(id,removed=false){
    this.k.life?.cancel(id,removed);
    const r=this.people.get(id);if(!r)return;
    const other=this.people.get(r.partner);
    if(other){
      other.partner=0;
      if(other.kind==='chat'&&other.phase==='using'){this.note(other,'conversation interrupted','Sim #'+id);this.schedule(other,1/this.k.config.hz);}
    }
    this.endVisit(r,false);this.note(r,'activity cancelled');
    if(removed)this.people.delete(id);
  }
  stats(){
    let browsing=0,chatting=0,working=0,traveling=0,stationary=0;
    for(const id of this.active){const r=this.people.get(id);if(r.phase==='travel')traveling++;else if(r.phase==='using'){stationary++;if(r.kind==='work')working++;if(r.kind==='browse')browsing++;if(r.partner)chatting++;}}
    return {...this.counters,traveling,stationary,working,browsing,chatting,claims:this.claims.size,timers:[...this.events.values()].reduce((n,s)=>n+s.size,0),participants:this.active.size};
  }
  inspect(id){
    const k=this.k;
    if(id&&!k.slots.has(id))throw Error('Sim not found');
    const summary=r=>({id:r.id,activity:r.kind,phase:r.phase,building:r.venue,partner:r.partner});
    const participants=[];for(const id of this.active){participants.push(summary(this.people.get(id)));if(participants.length===32)break;}
    let selected=null;
    if(id){
      const i=k.slots.get(id),r=this.people.get(id),deadline=r?.due||this.people.get(r?.partner)?.due||0;
      selected={id,activity:r?.kind??'outdoor',phase:r?.phase??'moving',building:r?.venue??this.inside(i)?.id??null,partner:r?.partner??0,
        traits:r?.traits??k.residents?.traits(id)??personality(k.config.seed,id),position:this.position(i),target:{x:k.tx[i],z:k.tz[i]},object:r?.slot?.furniture??null,
        slot:r?.slot?.id??null,remainingSeconds:deadline?Math.max(0,(deadline-k.tick)/k.config.hz):null,visits:r?.visits??0,
        recent:r?.history.slice()??[],blockedSeconds:k.blocked[i]/k.config.hz,active:!!k.active[i],
        ...(k.recovery?{movementRecovery:k.recovery.inspect(id),navigationIntent:this.canReconsider(i)?'Optional activity':k.street.intents[i]}:{})};
    }
    return {revision:k.world.definition.revision,tick:k.tick,count:k.count,stats:this.stats(),participants,selected};
  }
  verify(){
    const k=this.k;
    for(const [id,r] of this.people){
      const i=k.slots.get(id);if(i===undefined)return false;
      if(r.slot&&(this.claims.get(r.slot.id)!==id||r.slot.conflicts.some(s=>this.claims.has(s))))return false;
      if(k.residents&&r.kind==='work'&&k.residents.jobs.get(k.residents.people.get(id)?.jobId)?.slot!==r.slot?.id)return false;
      if(r.due&&!this.events.get(r.due)?.has(id))return false;
      if(r.partner&&this.people.get(r.partner)?.partner!==id)return false;
      if(r.phase==='using'&&(k.active[i]||!r.slot||dist(this.position(i),r.slot.position)>ARRIVAL+1e-6))return false;
      if(this.seated.has(id)!==(r.phase==='using'&&!!r.slot?.seated))return false;
      if((r.phase!=='moving')!==this.active.has(id))return false;
      if(r.phase==='travel'&&!k.active[i])return false;
      if(r.phase==='using'&&r.kind!=='work'&&!r.due&&!this.people.get(r.partner)?.due&&!k.life?.completions.index.has(id))return false;
      if(['home','restaurant','visit'].includes(r.kind)&&(r.slot||r.phase!=='travel'))return false;
      if(this.active.has(id)&&r.kind!=='work'&&r.kind!=='home'&&!isDomestic(r)&&!this.venues.get(r.venue)?.visitors.has(id))return false;
    }
    for(const id of this.active)if(!this.people.has(id))return false;
    for(const id of this.seated)if(!this.active.has(id))return false;
    for(const [s,id] of this.claims)if(this.people.get(id)?.slot?.id!==s)return false;
    for(const [tick,ids] of this.events)for(const id of ids)if(tick<=k.tick||this.people.get(id)?.due!==tick)return false;
    for(const v of this.venues.values())for(const id of v.visitors)if(this.people.get(id)?.venue!==v.id)return false;
    return true;
  }
  digest(){return [[...this.people.values()], [...this.claims], [...this.active], [...this.events].map(([t,ids])=>[t,[...ids]]),[...this.venues].map(([id,v])=>[id,[...v.visitors]]),this.counters];}
}
