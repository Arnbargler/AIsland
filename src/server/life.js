// Domestic intentions and lazy needs. Activity records/physical claims remain
// owned by Activities, and only Kernel can move a resident.
import {roomAt} from '../shared/lighting.js';
import {walkPoint} from '../shared/mobility.js';
import {daylightAt} from '../shared/daylight.js';
import {profileHash} from './personality.js';
const clamp=v=>Math.max(0,Math.min(100,v));
export const NEEDS=Object.freeze({hunger:6,energy:4,hygiene:4,social:3,comfort:5,privacy:2});
const restGains={comfort:115,energy:12,privacy:65};
// Rates are satisfaction points per simulated hour, including passive drain.
// Durations are simulated seconds. Furniture roles are the reusable contract.
export const ACTIONS=Object.freeze({
  control:{role:'control',seconds:0,gains:{}},
  sleep:{role:'sleep',seconds:6*3600,gains:{energy:16,comfort:7,privacy:5}},
  retrieve:{role:'fridge',seconds:60,gains:{}},
  prepare:{role:'cook',seconds:8*60,gains:{}},
  eat:{role:'eat',seconds:15*60,gains:{hunger:260}},
  bathe:{role:'bathe',seconds:15*60,gains:{hygiene:280,comfort:50}},
  wash:{role:'wash',seconds:4*60,gains:{hygiene:360}},
  gardening:{role:'garden',seconds:18*60,gains:{comfort:74,privacy:38}},
  explore:{role:'explore',seconds:4*60,gains:{comfort:55,privacy:40}},
  'outdoor-rest':{role:'yard-seat',seconds:25*60,gains:restGains},
  'balcony-rest':{role:'balcony-seat',seconds:25*60,gains:restGains},
  rest:{role:'sit',seconds:30*60,gains:restGains}
});
const KEYS=Object.keys(NEEDS),BUDGET=4;
const isDomestic=r=>r&&Object.hasOwn(ACTIONS,r.kind)&&r.phase!=='moving';
// Civil-time preferences are independent of daylight, preview and clock
// speed. Only consult them at existing decisions and physical bed arrivals.
const evening=hour=>hour>=17&&hour<20;
const untilWake=(r,hour)=>(r.wakeMinute/60-hour+24)%24;
const timeLabel=minute=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
// Indexed deadline heap: at most one live event per actor; cancellation
// actually removes it. Stable ID tie-breaks make replay deterministic.
class Deadlines{
  constructor(){this.a=[];this.index=new Map();}
  less(a,b){return a.due<b.due||a.due===b.due&&a.id<b.id;}
  swap(i,j){const a=this.a;[a[i],a[j]]=[a[j],a[i]];this.index.set(a[i].id,i);this.index.set(a[j].id,j);}
  up(i){while(i>0){const p=(i-1)>>1;if(!this.less(this.a[i],this.a[p]))break;this.swap(i,p);i=p;}return i;}
  down(i){for(;;){let c=i*2+1;if(c>=this.a.length)return;if(c+1<this.a.length&&this.less(this.a[c+1],this.a[c]))c++;if(!this.less(this.a[c],this.a[i]))return;this.swap(i,c);i=c;}}
  delete(id){const i=this.index.get(id);if(i===undefined)return;const last=this.a.pop();this.index.delete(id);if(i<this.a.length){this.a[i]=last;this.index.set(last.id,i);this.down(this.up(i));}}
  set(id,due){this.delete(id);this.index.set(id,this.a.length);this.a.push({id,due});this.up(this.a.length-1);}
  peek(){return this.a[0];}
  pop(){const e=this.peek();if(e)this.delete(e.id);return e;}
}
export class Life{
  constructor(k){
    this.k=k;this.a=k.activities;this.people=new Map();this.decisions=new Deadlines();this.completions=new Deadlines();
    this.homes=new Map();this.unitSlots=new Map();this.homeEntrances=new Map();this.unitDoors=[];this.restaurants=[];this.shops=[];this.counters={decisions:0,plans:0,unavailable:0,planFailures:0,planFailureReasons:{},commuteInterruptions:{},completed:0,interrupted:0,conversations:0,meals:0,restaurantMeals:0,started:{},finished:{},peakDecisionLagSeconds:0};
    for(const b of k.world.streetGeometry.buildings){
      if(b.kind==='home'){
        const slots=[...this.a.makeSlots(b),...(k.lighting?.slots.get(b.id)??[])];
        for(const s of b.yard?.slots??[])slots.push({...s,yard:true});
        // The same position claim/conflict rule as ordinary furniture use.
        for(const s of slots)s.conflicts=slots.filter(p=>p!==s&&p.level===s.level&&Math.hypot(p.position.x-s.position.x,p.position.z-s.position.z)<.88).map(p=>p.id);
        if(b.units){
          for(const u of b.units)this.unitSlots.set(b.id+':unit:'+u.id,[]);
          for(const s of slots)this.unitSlots.get(s.unit)?.push(s);
        }
        this.homes.set(b.id,slots);
        // An apartment trip crosses the private door on the correct floor.
        // The lobby and lift are still part of the journey.
        for(const d of b.unitDoors??[]){
          const x=d.center.x-d.front.x*.85,z=d.center.z-d.front.z*.85;
          const link=k.doors.doors.get(d.id).portal;
          if(!walkPoint(k.street.net.links[link],x,z))throw Error('Unreachable apartment entry '+d.unit);
          this.unitDoors[link]=d;
          this.homeEntrances.set(d.unit,{building:b.id,x,z,link});
        }
      }else{
        const v=this.a.venues.get(b.id);
        if(v?.dining.length)this.restaurants.push(v);
        if(v?.browse)this.shops.push(v);
      }
    }
    for(const r of k.residents.people.values())this.add(r.id);
  }
  add(id){
    const seed=this.k.config.seed,need={};
    for(const key of KEYS)need[key]=35+profileHash(seed,id,'need:'+key)%51;
    // The world starts at 07:00 after a night's rest. Later arrivals keep
    // the ordinary spread so an exhausted newcomer can still need a nap.
    if(this.k.tick===0)need.energy=90+profileHash(seed,id,'need:energy')%11;
    const wakeMinute=6*60+profileHash(seed,id,'wake-minute')%120;
    const r={id,need,wakeMinute,at:this.k.clock.elapsed,actionStart:null,explicit:false,meal:0,reason:'Initial needs',retry:null};
    const unit=this.k.residents.people.get(id)?.home?.unitId;
    const home=this.k.residents.homes.get(unit);
    const slots=this.unitSlots.get(unit)??this.homes.get(home?.building);
    if(slots?.some(s=>s.yard))r.yardDue=this.k.clock.second+300+profileHash(seed,id,'first-yard')%5400;
    if(slots?.some(s=>s.balcony))r.balconyDue=this.k.clock.second+300+profileHash(seed,id,'first-balcony')%5400;
    this.people.set(id,r);this.decisions.set(id,this.k.clock.second+1+profileHash(seed,id,'first-life')%300);
  }
  action(id){return this.a.people.get(id);}
  values(r,now=this.k.clock.elapsed){
    const dt=Math.max(0,now-r.at)/3600,a=this.action(r.id),g=isDomestic(a)&&a.phase==='using'?ACTIONS[a.kind].gains:{};
    return Object.fromEntries(KEYS.map(key=>[key,clamp(r.need[key]+dt*((g[key]??0)-NEEDS[key]))]));
  }
  settle(r){r.need=this.values(r);r.at=this.k.clock.elapsed;return r.need;}
  schedule(r,delay){this.decisions.set(r.id,this.k.clock.second+Math.max(1,delay));}
  retry(r){this.schedule(r,120+profileHash(this.k.config.seed,r.id,'retry')%180);}
  failedPlan(r,kind,s,reason){
    this.counters.planFailures++;
    this.counters.planFailureReasons[reason]=(this.counters.planFailureReasons[reason]??0)+1;
    r.planFailures=(r.planFailures??0)+1;
    r.lastPlanFailure={tick:this.k.tick,kind,building:s.building??null,slot:s.id??null,reason};
  }
  interruptedCommute(r,reason){
    this.counters.commuteInterruptions[reason]=(this.counters.commuteInterruptions[reason]??0)+1;
    r.lastCommuteInterruption={tick:this.k.tick,reason};
    this.a.note(this.a.record(r.id),'work commute interrupted',reason);
  }
  atHome(i,p){
    const k=this.k,l=k.street.net.links[k.walkLink[i]],home=p.home;
    if(!home||l.building!==k.residents.homes.get(home.unitId)?.building||l.flight||l.lift!==undefined||l.yard||l.balcony)return false;
    if(l.kind!=='interior'&&!this.a.pastDoor(i,l))return false;
    if(!this.homeEntrances.has(home.unitId))return true;
    const door=this.unitDoors[k.walkLink[i]];
    if(door)return door.unit===home.unitId&&(k.x[i]-door.center.x)*door.front.x+(k.z[i]-door.center.z)*door.front.z<0;
    const b=k.lighting.buildings.get(l.building),dx=k.x[i]-b.origin.x,dz=k.z[i]-b.origin.z;
    return roomAt(b,dx*b.right.x+dz*b.right.z,dx*b.front.x+dz*b.front.z,l.level)?.unit===home.unitId;
  }
  localSlot(i,s){
    const k=this.k,p=k.residents.people.get(k.id[i]);
    return s.building===k.street.net.links[k.walkLink[i]].building&&(!s.unit||s.unit===p.home?.unitId)&&this.atHome(i,p);
  }
  wantsMeal(id){
    const r=this.people.get(id);
    return !r.meal&&this.values(r).hunger<(evening(this.k.clock.hour)?75:65);
  }
  restaurantMeal(id){
    const r=this.people.get(id);
    this.settle(r);
    r.need.hunger=clamp(r.need.hunger+ACTIONS.eat.gains.hunger*ACTIONS.eat.seconds/3600);
    r.rejected=null;r.reason='Finished restaurant meal';r.retry=null;
    this.counters.meals++;this.counters.restaurantMeals++;
  }
  recentlyDeclined(id,v){
    return this.people.get(id)?.rejected?.some(e=>e.id===v.id&&e.until>this.k.clock.second);
  }
  decline(id,v,reason){
    const r=this.people.get(id),now=this.k.clock.second;
    // Personal experience only. Another diner can still take a seat here.
    r.rejected=(r.rejected??[]).filter(e=>e.until>now&&e.id!==v.id).slice(-3);
    r.rejected.push({id:v.id,until:now+1800});
    r.retry=reason;this.a.note(this.a.record(id),reason,v.id);
  }
  approach(i,r,entry,kind,reason){
    const diagnostic={};
    if(!this.a.approach(i,this.a.record(r.id),entry,kind,diagnostic)){
      if(diagnostic.reason)this.failedPlan(r,kind,entry,diagnostic.reason);
      return false;
    }
    r.reason=reason;r.retry=null;this.counters.plans++;this.retry(r);return true;
  }
  // Compare places, never remote seats. Distance, personal preference and
  // visible crowds influence the choice without closing any doors.
  destinations(i,r,p,goal,home,reason){
    const food=goal==='meal';
    const venues=food?this.restaurants:goal==='visit'?this.shops:[];
    const k=this.k,choices=[],memory=k.recovery?.memory,here=this.a.inside(i);
    const distance=goal=>Math.hypot(goal.x-k.x[i],goal.z-k.z[i]);
    if(home){
      const entry=this.homeEntrances.get(p.home.unitId)??this.a.entries.get(home);
      choices.push({entry,kind:'home',cost:distance(entry)});
    }
    for(const v of venues){
      const entry=v.entry;
      if(this.recentlyDeclined(r.id,v))continue;
      if(memory?.avoidsGoal(r.id,null,entry.x,entry.z))continue;
      if(v===here){
        if(food&&this.a.dine(i,this.a.record(r.id),v)){
          r.reason='Hungry in restaurant';r.retry=null;this.retry(r);return true;
        }
        if(food)this.decline(r.id,v,'No reachable table');
        continue;
      }
      const d=distance(entry);
      if(d<18&&!this.a.interested(i,v)){
        this.decline(r.id,v,'Crowded entrance');continue;
      }
      // Different people have different favourites. The actual availability
      // of a table or display is unknown until the visitor arrives.
      const preference=profileHash(k.config.seed,r.id,v.id)%60;
      const cost=d+preference+(food?p.traits.frugality*.6:0);
      choices.push({entry,kind:food?'restaurant':'visit',cost});
    }
    choices.sort((a,b)=>a.cost-b.cost);
    for(const {entry,kind} of choices.slice(0,2)){
      if(this.approach(i,r,entry,kind,reason))return true;
    }
    return false;
  }
  // Cancel only after a replacement path has been verified. Claims cannot
  // be taken through an occupied slot; releasing one does not clear bodies.
  travel(i,r,s,kind,reason){
    if(s.unit&&s.unit!==this.k.residents.people.get(r.id)?.home?.unitId)return false;
    if(['retrieve','prepare','eat'].includes(kind)&&!this.localSlot(i,s))return false;
    if(!this.a.available(i,s)){this.counters.unavailable++;return false;}
    const memory=this.k.recovery?.memory;
    if(memory?.avoidsGoal(r.id,s.id,s.position.x,s.position.z)){this.counters.unavailable++;return false;}
    const diagnostic={};
    const steps=this.k.street.findPlan(i,s.position.x,s.position.z,s.link,memory?.avoidance(r.id),diagnostic);
    if(!steps){this.failedPlan(r,kind,s,diagnostic.reason);return false;}
    this.settle(r);if(this.a.active.has(r.id))this.a.cancel(r.id);this.decisions.delete(r.id);
    const a=this.a.record(r.id);
    if(!this.a.travel(i,a,s,kind,steps))throw Error('Interaction claim changed within owner step');
    r.reason=reason;r.retry=null;this.counters.plans++;
    if(s.yard||s.balcony){
      // Space out outings without polling or rerolling a failed approach.
      const due=this.k.clock.second+10800+profileHash(this.k.config.seed,r.id,(s.yard?'yard':'balcony')+'-break:'+s.id)%7200;
      if(s.yard){r.lastYard=s.id;r.yardDue=due;}
      else r.balconyDue=due;
    }
    if(!isDomestic(a))this.schedule(r,180);
    return true;
  }
  outdoorOptions(r,person,home,slots){
    const k=this.k,clock=k.clock,due=r.yardDue??r.balconyDue;
    if(!home||due===undefined||clock.second<due||clock.hour<7||clock.hour>=20||
       (person.jobId&&k.config.activities&&clock.hour<17)||
       daylightAt(clock.hour,clock).daylight<.75)return [];
    // Give a returning resident room to clear the door. Partners can head
    // towards separate balcony chairs together or join someone already seated.
    for(const other of k.residents.members.get(home.id)??[]){
      if(other===r.id)continue;
      const j=k.slots.get(other),action=this.action(other),link=k.active[j]&&k.street.net.links[k.walkLink[j]];
      if((action?.slot?.yard&&action.phase==='travel')||link?.yard||link?.balcony)return [];
    }
    if(r.balconyDue!==undefined){
      const chairs=slots.filter(s=>s.role==='balcony-seat');
      if(profileHash(k.config.seed,r.id,'balcony:'+due)%2)chairs.reverse();
      return chairs.map(s=>({kind:'balcony-rest',s,reason:'Relax on the balcony'}));
    }
    const t=person.traits,key='yard:'+r.yardDue;
    const pick=name=>profileHash(k.config.seed,r.id,key+name);
    const garden=45+(100-t.laziness)*.28,look=18+t.curiosity*.25,rest=20+t.laziness*.25;
    const roll=pick('outing')%10000/10000*(garden+look+rest);
    const first=roll<garden?'gardening':roll<garden+look?'explore':'outdoor-rest';
    const options=[];
    for(const kind of new Set([first,'gardening','explore','outdoor-rest'])){
      const pool=slots.filter(s=>s.role===ACTIONS[kind].role&&s.id!==r.lastYard);
      if(!pool.length)continue;
      const start=pick(kind)%pool.length;
      for(let n=0;n<pool.length;n++){
        const s=pool[(start+n)%pool.length];
        options.push({kind,s,reason:kind==='gardening'?'Tend a plant at home':kind==='explore'?'Explore the backyard':'Relax on the terrace'});
      }
    }
    return options;
  }
  priorities(r,person,need){
    const t=person.traits,hour=this.k.clock.hour,remaining=untilWake(r,hour);
    const bedtime=remaining>=2&&remaining<=8,dinner=evening(hour);
    const deficit=(key,threshold)=>Math.max(0,threshold-need[key]);
    const scores=[
      ['sleep',deficit('energy',(bedtime?80:20)+t.laziness*.08)*1.4],
      ['meal',deficit('hunger',dinner?75:65)*1.35+(r.meal?25:0)],
      ['bathe',deficit('hygiene',42+t.cleanliness*.24)],['wash',deficit('hygiene',40+t.cleanliness*.20)*.85],
      ['rest',Math.max(deficit('comfort',(dinner?54:48)+t.laziness*.18),deficit('privacy',43+t.privacy*.24))]
    ];
    return scores.filter(([,score])=>score>0).sort((a,b)=>b[1]-a[1]);
  }
  options(r,person,need,scores=this.priorities(r,person,need)){
    const home=person.home&&this.k.residents.homes.get(person.home.unitId);
    const slots=this.unitSlots.get(home?.id)??this.homes.get(home?.building)??[];
    // Food already retrieved/prepared is per-resident temporary state, not
    // a real inventory. A meal resumes if a table/counter is busy.
    // Satisfy needs and finish preparing a meal before optional outdoor time.
    const i=this.k.slots.get(r.id),distance=s=>Math.hypot(s.position.x-this.k.x[i],s.position.z-this.k.z[i]);
    const choices=scores.flatMap(([goal,score])=>{
      const kind=goal==='meal'?(r.meal===2?'eat':r.meal===1?'prepare':'retrieve'):goal;
      return slots.filter(s=>s.role===ACTIONS[kind].role&&(kind!=='sleep'||s.id===person.home?.slotId))
        .sort((a,b)=>distance(a)-distance(b)).map(s=>({s,kind,reason:'Need '+kind+' · score '+score.toFixed(1)}));
    });
    return choices.length||r.meal?choices:this.outdoorOptions(r,person,home,slots);
  }
  decide(r){
    const k=this.k,i=k.slots.get(r.id),p=k.residents.people.get(r.id),a=this.action(r.id);
    if(i===undefined||!p)return;
    if(k.elevators?.people.has(r.id)){this.schedule(r,30);return;}
    this.counters.decisions++;const need=this.settle(r);
    // Seeing the crowd on approach is new information. Reconsider while
    // there is still room to turn away, without consulting seat ownership.
    if(a?.kind==='restaurant'||a?.kind==='visit'){
      const v=this.a.venues.get(a.venue);
      if(this.a.inside(i)!==v&&Math.hypot(k.x[i]-v.door.x,k.z[i]-v.door.z)<18&&
          !this.a.interested(i,v)&&this.a.reconsider(i,'Crowded entrance')){
        if(a.phase==='moving'){this.schedule(r,1);return;}
      }
      this.retry(r);return;
    }
    // Finish the current optional shop action/chat before re-evaluating.
    // Domestic travel is arrival-driven, not repeatedly re-planned.
    if(isDomestic(a)||a?.partner||a&&a.phase!=='moving'&&a.kind!=='work'){this.retry(r);return;}
    const hour=k.clock.hour,work=p.jobId&&k.config.activities&&hour>=8&&hour<17;
    const commuting=a?.kind==='work'&&a.phase==='travel',shiftEnded=hour>=17||hour<7;
    const hunger=need.hunger<=15,energy=need.energy<=15,hygiene=need.hygiene<=10;
    if(commuting&&!shiftEnded&&!hunger&&!energy&&!hygiene){this.retry(r);return;}
    const home=k.residents.homes.get(p.home?.unitId)?.building,here=this.atHome(i,p);
    let priorities=this.priorities(r,p,need);
    const reason=shiftEnded?'Shift ended':hunger?'Urgent hunger':energy?'Urgent fatigue':'Urgent hygiene';
    if(commuting&&!shiftEnded)priorities=priorities.filter(([goal])=>
      hunger&&goal==='meal'||energy&&goal==='sleep'||hygiene&&['wash','bathe'].includes(goal));
    const meal=!r.meal&&priorities.some(([goal])=>goal==='meal');
    // Don't enumerate, check or claim household furniture on a commute.
    // Residents without a kitchen can also choose to eat out.
    if(!here){
      const food=meal&&(!home||priorities[0]?.[0]==='meal');
      const outing=(r.yardDue??r.balconyDue)<=k.clock.second&&hour>=7&&hour<20&&!work&&daylightAt(hour,k.clock).daylight>=.75;
      const destination=priorities.length||outing||commuting&&shiftEnded?home:null;
      const why=commuting?reason+' during work commute':food?'Hungry':priorities.length?'Going home for '+priorities[0][0]:'Outdoor break at home';
      if((destination||food)&&this.destinations(i,r,p,food?'meal':'home',destination,why)){
        if(commuting)this.interruptedCommute(r,reason);
        return;
      }
      if(commuting){
        if(shiftEnded&&k.street.choose(i,true)){
          this.a.cancel(r.id);r.reason='Off duty without a reachable home';r.retry=null;
          this.interruptedCommute(r,reason);this.retry(r);return;
        }
        r.retry=reason+'; no viable replacement route';this.retry(r);return;
      }
    }
    const options=here?this.options(r,p,need,priorities):[];
    // At most one switch on the way out and one control at the
    // destination. A completed visit must not spawn more errands.
    const skip=r.skipControls;r.skipControls=false;
    if(here&&k.lighting&&(!skip||skip==='leaving'&&options.length)){
      const next=options.find(({s})=>this.a.available(i,s));
      const leaving=!k.active[i]||work&&a?.kind!=='work';
      const kind=next?.kind??(leaving?'departure':'awake');
      const option=(next||!options.length)&&k.lighting.option(r.id,home,kind,next?.s,skip==='leaving');
      if(option){
        const started=this.travel(i,r,option.slot,'control',option.reason);
        k.lighting.attempted(r.id,option,started);
        if(started){r.control=option;return;}
      }
    }
    // Try up to two domestic paths. Busy slots are cheap to skip.
    let searches=0;
    for(const {s,kind,reason} of options){
      if(!this.a.available(i,s)){this.counters.unavailable++;continue;}
      if(searches++>=2)break;
      if(this.travel(i,r,s,kind,reason))return;
    }
    if(here&&meal&&this.destinations(i,r,p,'meal',null,'Hungry, kitchen unavailable'))return;
    // A clerk with no pressing domestic need prefers their usual counter
    // over a discretionary visit. Initial 07:00 commutes are still seeded.
    if(work&&a?.kind!=='work'&&!options.length){
      const job=k.residents.jobs.get(p.jobId),s=this.a.venues.get(job.building)?.slots.find(s=>s.id===job.slot);
      if(s&&this.travel(i,r,s,'work','Return to assigned counter'))return;
    }
    // If a satisfied clerk has no home trip to make, use the ordinary
    // shop exit after work. Travel and conversations finish first.
    if(a?.kind==='work'&&(hour>=17||hour<7)){
      const venue=this.a.venues.get(a.venue);
      this.a.release(a);this.a.join(a,venue);this.a.leave(i,a,venue);
      r.reason='Leaving work';this.retry(r);return;
    }
    // Existing shop visits supply real conversations, not fictitious social
    // points. If lonely, try a nearby venue when the test is enabled.
    if(need.social<(evening(hour)?46:40)+p.traits.sociability*.25&&this.shops.length&&a?.kind!=='work'&&
       this.destinations(i,r,p,'visit',null,'Seeking company'))return;
    r.retry=!p.home?'No assigned home':options.length?'Use position busy, remembered or unreachable':KEYS.some(key=>need[key]<25)?'Low need but no matching available action':'No urgent available need';
    if(!k.active[i]&&a?.kind!=='work')k.street.choose(i);
    this.retry(r);
  }
  arrived(i,a){
    if(a.kind==='home'){
      const r=this.people.get(a.id);
      this.a.note(a,'arrived home',a.venue);
      this.a.endVisit(a,false);this.a.stop(i,a);
      // Re-score current needs through the ordinary bounded decision queue.
      this.schedule(r,1);return true;
    }
    if(!isDomestic(a))return false;
    const r=this.people.get(a.id);if(!r)return false;
    if(a.kind==='control'){
      this.settle(r);this.a.stop(i,a);this.operate(i,r,a);return true;
    }
    this.settle(r);a.phase='using';this.a.stop(i,a);r.actionStart=this.k.clock.elapsed;
    const t=this.k.residents.traits(a.id);
    // An ordinary night can last until the preferred morning. Exhaustion
    // still allows a daytime sleep or a later wake, within the 2–8 h bounds.
    const wake=untilWake(r,this.k.clock.hour);
    const duration=a.kind==='sleep'?Math.max(2,Math.min(8,(93-r.need.energy)/12),wake<=8?wake:0)*3600:
      ACTIONS[a.kind].seconds*(.9+t.laziness/500);
    this.completions.set(a.id,this.k.clock.elapsed+duration);
    this.counters.started[a.kind]=(this.counters.started[a.kind]??0)+1;
    this.a.note(a,'using '+a.kind,a.slot.furniture);return true;
  }
  operate(i,r,a){
    const option=r.control,l=this.k.lighting,changed=l.perform(i,option);
    this.a.note(a,changed?'operated control':'control unchanged',option.reason+' · '+option.slot.id);
    if(changed&&option.bedtime&&(option.on||option.next)){
      // Wind down at the lamp for two civil minutes. The standing spot
      // remains claimed. On completion recheck reach, company and power.
      a.phase='using';r.reason='Settling down by bedside lamp';
      r.control=option.next??{...option,on:false,reason:'Before bed',version:l.circuits.get(a.slot.circuit).version};
      this.completions.set(r.id,this.k.clock.elapsed+120);
      return;
    }
    this.a.endVisit(a,false);r.control=null;r.skipControls=option.leaving?'leaving':true;this.schedule(r,1);
  }
  finish(r){
    const a=this.action(r.id),i=this.k.slots.get(r.id);if(!isDomestic(a)||a.phase!=='using'||i===undefined)return;
    this.settle(r);const kind=a.kind;
    if(kind==='control'){this.operate(i,r,a);return;}
    if(kind==='retrieve')r.meal=1;
    if(kind==='prepare')r.meal=2;
    if(kind==='eat'){r.meal=0;r.rejected=null;this.counters.meals++;}
    this.counters.completed++;this.counters.finished[kind]=(this.counters.finished[kind]??0)+1;
    this.a.note(a,'finished '+kind,a.slot.furniture);this.a.endVisit(a,false);r.actionStart=null;
    this.schedule(r,1);
  }
  cancel(id,removed=false){
    const r=this.people.get(id);if(!r)return;
    if(isDomestic(this.action(id))){this.settle(r);this.counters.interrupted++;r.actionStart=null;this.completions.delete(id);}
    r.control=null;r.skipControls=false;
    if(removed){this.decisions.delete(id);this.completions.delete(id);this.people.delete(id);}
    else{r.explicit=false;this.retry(r);}
  }
  explicitTarget(id){
    const r=this.people.get(id);if(!r)return;
    r.explicit=true;r.reason='Explicit movement target';this.decisions.delete(id);
  }
  explicitArrival(id){
    const r=this.people.get(id);if(!r?.explicit)return;
    r.explicit=false;this.schedule(r,1);
  }
  conversation(id){
    const r=this.people.get(id);if(!r)return;
    this.settle(r);r.need.social=clamp(r.need.social+15);this.counters.conversations++;
  }
  canReconsider(i){
    const a=this.action(this.k.id[i]);
    return a?.phase==='travel'&&(a.kind==='home'||isDomestic(a)&&this.k.street.net.links[this.k.walkLink[i]]?.building===a.venue);
  }
  reconsider(i,reason){
    if(!this.canReconsider(i))return false;
    const id=this.k.id[i],a=this.action(id),r=this.people.get(id);
    if(!this.k.street.choose(i,true))return false;
    this.a.note(a,'reconsidered '+a.kind,reason);this.cancel(id);this.a.endVisit(a,false);r.retry=reason;
    this.schedule(r,1);return true;
  }
  advance(){
    const now=this.k.clock.second;
    while(this.completions.peek()?.due<=this.k.clock.elapsed){const {id}=this.completions.pop(),r=this.people.get(id);if(r)this.finish(r);}
    for(let n=0;n<BUDGET&&this.decisions.peek()?.due<=now;n++){
      const {id,due}=this.decisions.pop(),r=this.people.get(id);if(!r)continue;
      this.counters.peakDecisionLagSeconds=Math.max(this.counters.peakDecisionLagSeconds,now-due);this.decide(r);
    }
  }
  inspect(id){
    const r=this.people.get(id);if(!r)return null;
    const due=this.completions.a[this.completions.index.get(id)]?.due,decision=this.decisions.a[this.decisions.index.get(id)]?.due;
    return {needs:this.values(r),reason:r.reason,retry:r.retry,mealStage:['none','ingredients retrieved','meal prepared'][r.meal],
      planFailures:r.planFailures??0,lastPlanFailure:r.lastPlanFailure??null,lastCommuteInterruption:r.lastCommuteInterruption??null,
      preferredBedtime:timeLabel(r.wakeMinute+16*60),preferredWake:timeLabel(r.wakeMinute),
      remainingGameSeconds:due===undefined?null:Math.max(0,due-this.k.clock.elapsed),nextDecisionGameSeconds:decision===undefined?null:Math.max(0,decision-this.k.clock.elapsed)};
  }
  stats(){
    const avg=Object.fromEntries(KEYS.map(key=>[key,0])),low={...avg},using={},travel={};
    for(const r of this.people.values()){
      const a=this.action(r.id),need=this.values(r);for(const key of KEYS){avg[key]+=need[key];if(need[key]<25)low[key]++;}
      if(isDomestic(a)){const counts=a.phase==='using'?using:travel;counts[a.kind]=(counts[a.kind]??0)+1;}
    }
    for(const key of KEYS)avg[key]/=Math.max(1,this.people.size);
    return {...this.counters,avg,low,using,travel,decisionsQueued:this.decisions.a.length,dueActions:this.completions.a.length,
      oldestDecisionLagSeconds:Math.max(0,this.k.clock.second-(this.decisions.peek()?.due??this.k.clock.second)),decisionBudget:BUDGET};
  }
  verify(){
    if(this.people.size!==this.k.count)return false;
    for(const [id,r] of this.people){
      const a=this.action(id),due=this.completions.index.has(id),queued=this.decisions.index.has(id);
      if(!this.k.slots.has(id)||r.at>this.k.clock.elapsed||Object.values(r.need).some(v=>!Number.isFinite(v)||v<0||v>100)||![0,1,2].includes(r.meal))return false;
      if(isDomestic(a)){
        if(due!==(a.phase==='using')||queued||!a.slot||ACTIONS[a.kind].role!==a.slot.role)return false;
        const person=this.k.residents.people.get(id),home=this.k.residents.homes.get(person?.home?.unitId);
        if(!home||home.building!==a.slot.building||(a.slot.unit&&a.slot.unit!==home.id)||!this.homes.get(home.building)?.some(s=>s===a.slot))return false;
        if(a.kind==='sleep'&&a.slot.id!==person.home.slotId)return false;
      }else if(due||queued===r.explicit)return false;
    }
    for(const h of [this.decisions,this.completions])if(h.a.length!==h.index.size||h.a.some((e,i)=>!this.people.has(e.id)||h.index.get(e.id)!==i||i>0&&h.less(e,h.a[(i-1)>>1])))return false;
    return true;
  }
  digest(){return [[...this.people.values()],this.decisions.a,this.completions.a,this.counters];}
}
export {isDomestic};
