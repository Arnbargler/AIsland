import {residentPersonality} from './personality.js';

// Coordinates on the clear floor, relative to the centre of the doors.
// A single line around the edge of the lobby leaves a separate exit aisle.
// Inside, both columns of standing places have access to the centre aisle.
const LINE=[[-.85,.60],[-.85,1.42],[-.85,2.27],[0,2.27]];
const PLACES=[[-.78,-1.78],[.78,-1.78],[-.78,-.69],[.78,-.69]];
const CAPACITY=PLACES.length,QUEUE_LIMIT=LINE.length,DOOR_SECONDS=.55;
function world(e,[x,z]){
  return {x:e.center.x+x*e.right.x+z*e.front.x,z:e.center.z+x*e.right.z+z*e.front.z};
}

// One car per building. Only busy cars take part in the scheduler. Calls,
// passengers and queues are keyed by durable identity, never a dense slot.
export class Elevators{
  constructor(k){
    this.k=k;this.cars=new Map();this.busy=new Set();this.dirty=new Set();this.people=new Map();
    this.totals={trips:0,passengers:0,boarded:0,totalWaitTicks:0,longestWaitTicks:0,peakLoad:0};
    for(const {elevator:e} of k.world.streetGeometry.buildings)if(e){
      const floor=Array.from({length:e.storeys},()=>({queue:[]}));
      const points=path=>path.map(v=>world(e,v));
      const car={building:e.building,floor,level:0,target:0,direction:0,phase:'closed',due:0,since:0,
        calls:new Map(),riders:new Set(),transfer:null,line:points(LINE),places:points(PLACES),
        centre:points(PLACES.map(([,z])=>[0,z])),exit:points([[0,.60],[1.16,.60],[1.20,1.1]])};
      this.cars.set(e.building,car);
    }
    for(const [node,{lift}] of k.street.net.points.entries())if(lift){
      const floor=this.cars.get(lift.building).floor[lift.level];
      if(lift.entry)floor.entry=lift.link;
      else Object.assign(floor,{node,link:lift.link});
    }
  }
  // Compare the estimated wait to the effort of climbing. No movement RNG
  // draws, reservations or calls while searching possible routes.
  offer(i,stop,dst){
    const c=this.cars.get(stop.building),from=stop.level;
    const to=dst.building===stop.building?(dst.level??0):0;
    if(from===to||!c.floor[to]||dst.flight)return null;
    const q=c.floor[from].queue.length;
    if(q>=QUEUE_LIMIT)return null;
    const k=this.k,id=k.id[i],traits=k.residents?.traits(id)??residentPersonality(k.config.seed,id);
    const floors=Math.abs(to-from),load=c.riders.size;
    const wait=Math.max(0,c.due-k.tick)/k.config.hz+Math.abs(from-c.target)+q*2+(load===CAPACITY?6:0);
    const tolerance=(floors-1)*5+traits.laziness*.09+traits.patience*.04-6;
    if(wait>tolerance)return null;
    return {node:c.floor[to].node,cost:2+floors+wait*.4};
  }
  // A hall call and a destination request can share a stop. An observer
  // uses the same car as the Sims but has no physical simulation body.
  request(building,level,action){
    const c=this.cars.get(building);
    if(!c||!Number.isInteger(level)||!c.floor[level]||!['call','ride'].includes(action))
      throw Error('Invalid elevator or floor');
    const now=this.k.tick,hz=this.k.config.hz;
    if(level===c.level&&c.phase==='open'){
      c.due=Math.max(c.due,now+5*hz);
    }else{
      if(!c.calls.has(level))c.calls.set(level,{tick:now,ride:action==='ride'});
      else if(action==='ride')c.calls.get(level).ride=true;
      if(action==='ride'&&c.phase==='open')c.due=Math.min(c.due,now+hz);
    }
    this.busy.add(c);this.dirty.add(c);
  }
  // Entering the dead-end link commits to a place in line. If the lobby
  // filled during the walk here, the caller can still take the stairs.
  join(i,step){
    const k=this.k,id=k.id[i],stop=k.street.net.points[step.node].lift,c=this.cars.get(stop.building);
    const q=c.floor[stop.level].queue;
    if(q.length>=QUEUE_LIMIT)return false;
    // Merge onto the line one at a time. Opposite approaches can
    // otherwise pin each other diagonally against the same corner.
    if(q.at(-1)?.index===c.line.length-1)return true;
    const r={id,car:c,from:stop.level,to:step.rideTo,stage:'waiting',at:k.tick,index:c.line.length-1};
    q.push(r);this.people.set(id,r);this.busy.add(c);this.dirty.add(c);
    k.recovery?.routeChanged(i);k.blocked[i]=0;
    return true;
  }
  remove(id){
    const r=this.people.get(id);if(!r)return;
    const c=r.car,q=c.floor[r.from].queue;
    if(q.includes(r))q.splice(q.indexOf(r),1);
    if(c.transfer===r)c.transfer=null;
    c.riders.delete(r);this.people.delete(id);this.dirty.add(c);
  }
  // Physical walking at each end of the trip uses the usual kernel sweep.
  // The ordered line and one threshold transfer at a time govern right of
  // way here. Waiting, riding and door dwell are intentional stops.
  step(i,r){
    const k=this.k,c=r.car,waiting=r.stage==='waiting';
    if(r.stage==='riding')return;
    const target=waiting?c.line[r.index]:r.path[r.index];
    const dx=target.x-k.x[i],dz=target.z-k.z[i],d=Math.hypot(dx,dz);
    if(d>.008){
      if(k.tryMove(i,Math.atan2(dz,dx),Math.min(d,k.speed[i]/k.config.hz),true)){
        k.moved++;k.blocked[i]=0;
      }
      return;
    }
    if(waiting){
      if(r.index>c.floor[r.from].queue.indexOf(r))r.index--;
      else if(!r.index)r.ready=true;
      return;
    }
    if(++r.index<r.path.length)return;
    c.transfer=null;
    if(r.stage==='boarding'){
      k.walkLink[i]=c.floor[c.level].link;
      c.riders.add(r);r.stage='riding';r.path=null;
      this.totals.peakLoad=Math.max(this.totals.peakLoad,c.riders.size);
    }else{
      this.people.delete(r.id);this.totals.passengers++;
    }
    this.dirty.add(c);
  }
  phase(c,phase,seconds){
    c.phase=phase;c.since=this.k.tick;c.due=c.since+Math.ceil(seconds*this.k.config.hz);
    this.dirty.add(c);
  }
  board(c,q){
    const r=q.shift(),used=new Set([...c.riders].map(p=>p.place));
    r.place=c.places.findIndex((_,i)=>!used.has(i));
    r.stage='boarding';r.path=[c.exit[0],c.centre[r.place],c.places[r.place]];r.index=0;
    c.transfer=r;
    const wait=this.k.tick-r.at,t=this.totals;
    t.boarded++;t.totalWaitTicks+=wait;t.longestWaitTicks=Math.max(t.longestWaitTicks,wait);
    this.dirty.add(c);
  }
  exit(c,r){
    c.riders.delete(r);c.transfer=r;
    r.stage='exiting';r.path=[c.centre[r.place],...c.exit];r.index=0;
    this.dirty.add(c);
  }
  // Each rider retains the original destination, claim and route. Only a
  // closed car at a real stop may transfer between matching shaft links.
  land(c){
    const k=this.k;
    c.level=c.target;this.totals.trips++;
    for(const r of c.riders){
      const i=k.slots.get(r.id);
      k.walkLink[i]=c.floor[c.level].link;
      if(r.to===c.level)k.walkCursor[i]++;
    }
    this.phase(c,'opening',DOOR_SECONDS);
  }
  oldest(c){
    let oldest=Infinity,stop=-1;
    for(const [level,f] of c.floor.entries()){
      const since=Math.min(f.queue[0]?.at??Infinity,c.calls.get(level)?.tick??Infinity);
      if(since<oldest){oldest=since;stop=level;}
    }
    return stop;
  }
  next(c){
    // The oldest hall call gets the next free place. Passengers already
    // aboard keep their stops. Sweep in one direction until the last
    // destination ahead, so nearer calls cannot starve an upper floor.
    const here=c.level;
    let stop=-1,score=Infinity;
    function destination(level){
      const delta=level-here;
      const priority=Math.abs(delta)+(delta*c.direction<0?c.floor.length:0);
      if(priority<score){stop=level;score=priority;}
    }
    for(const r of c.riders)destination(r.to);
    for(const [level,call] of c.calls)if(call.ride)destination(level);
    if(c.riders.size<CAPACITY){
      const first=this.oldest(c);
      if(first>=0)destination(first);
      // Additional pickups en route must leave that place available.
      const end=stop,step=Math.sign(end-here);
      if(end>=0&&step&&c.riders.size<CAPACITY-1){
        for(let level=here+step;level!==end;level+=step){
          if(c.floor[level].queue.length||c.calls.has(level))destination(level);
        }
      }
    }
    return stop;
  }
  advance(){
    const now=this.k.tick;
    for(const c of this.busy){
      if(c.phase==='open'){
        if(c.transfer)continue;
        const leave=[...c.riders].find(r=>r.to===c.level);
        if(leave){this.exit(c,leave);continue;}
        const q=c.floor[c.level].queue;
        if(q.length&&(c.riders.size<CAPACITY-1||c.riders.size===CAPACITY-1&&this.oldest(c)===c.level)){
          if(q[0].ready)this.board(c,q);
          continue;
        }
        if(now>=c.due)this.phase(c,'closing',DOOR_SECONDS);
        continue;
      }
      if(now<c.due)continue;
      if(c.phase==='moving'){this.land(c);continue;}
      if(c.phase==='opening'){
        const called=c.calls.has(c.level);
        c.calls.delete(c.level);
        this.phase(c,'open',called?5:1.25);
        continue;
      }
      const level=this.next(c);
      if(level<0){c.direction=0;this.phase(c,'closed',0);this.busy.delete(c);continue;}
      c.target=level;
      if(level===c.level)this.phase(c,'opening',DOOR_SECONDS);
      else{
        c.direction=Math.sign(level-c.level);
        this.phase(c,'moving',Math.abs(level-c.level));
      }
    }
  }
  state(c){
    const k=this.k,hz=k.config.hz,calls=new Set(c.calls.keys());
    for(const [level,f] of c.floor.entries())if(f.queue.length)calls.add(level);
    for(const r of c.riders)calls.add(r.to);
    return {building:c.building,tick:k.tick,level:c.level,target:c.target,phase:c.phase,passengers:c.riders.size,
      duration:(c.due-c.since)/hz,remaining:Math.max(0,c.due-k.tick)/hz,calls:[...calls]};
  }
  snapshot(){return Array.from(this.cars.values(),c=>this.state(c));}
  drain(){
    if(!this.dirty.size)return null;
    const changes=Array.from(this.dirty,c=>this.state(c));this.dirty.clear();
    return {type:'elevator-state',revision:this.k.world.definition.revision,changes};
  }
  stats(){
    const t=this.totals,k=this.k,hz=k.config.hz;
    let moving=0,waiting=0,riding=0,oldest=0;
    for(const c of this.busy){
      if(c.phase==='moving')moving++;
      riding+=c.riders.size;
      for(const f of c.floor)if(f.queue.length){
        waiting+=f.queue.length;oldest=Math.max(oldest,k.tick-f.queue[0].at);
      }
    }
    return {cars:this.cars.size,moving,waiting,riding,trips:t.trips,passengers:t.passengers,peakLoad:t.peakLoad,
      averageWaitSeconds:t.boarded?t.totalWaitTicks/t.boarded/hz:0,longestWaitSeconds:t.longestWaitTicks/hz,oldestWaitSeconds:oldest/hz};
  }
  verify(){
    const k=this.k,seen=new Set();
    for(const c of this.cars.values()){
      if(c.riders.size>CAPACITY||c.transfer&&c.phase!=='open'||!c.floor[c.level]||!c.floor[c.target])return false;
      const check=(r,level)=>{
        const i=k.slots.get(r.id),f=c.floor[level];
        const link=r.stage==='waiting'||r.stage==='boarding'?f.entry:f.link;
        if(seen.has(r.id)||this.people.get(r.id)!==r||i===undefined||!k.active[i]||k.walkLink[i]!==link)return false;
        seen.add(r.id);return true;
      };
      for(const [level,f] of c.floor.entries()){
        if(f.queue.length>QUEUE_LIMIT)return false;
        for(const r of f.queue)if(!check(r,level)||r.stage!=='waiting'||r.from!==level)return false;
      }
      if(c.transfer&&!check(c.transfer,c.level))return false;
      for(const r of c.riders)if(!check(r,c.level)||r.stage!=='riding')return false;
    }
    return seen.size===this.people.size;
  }
  digest(){
    return [...this.cars.values()].map(c=>[this.state(c),c.direction,[...c.calls],
      [...this.people.values()].filter(r=>r.car===c).map(({id,stage,index,at,from,to,place,ready})=>[id,stage,index,at,from,to,place,ready])]);
  }
}
