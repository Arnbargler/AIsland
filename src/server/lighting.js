import {walkPoint} from '../shared/mobility.js';
import {hitsRect,staticClear} from '../shared/world.js';
import {profileHash} from './personality.js';
const COOLDOWN=20*60,REACH=1.65;
// Stable preferences are derived from resident traits and an independent seed;
// no extra draws from movement, domestic or shop decision RNG.
export function lightPreferences(seed,p){
  const t=p.traits,roll=key=>profileHash(seed,p.id,'lighting:'+key)%101;
  return {outdoorOn:roll('porch')<45+t.anxiety*.48-t.frugality*.40,
    bright:roll('bright')<65-t.frugality*.30+t.anxiety*.18,
    curtainsClosed:roll('curtain')<15+t.privacy*.65+t.anxiety*.20,
    curtainsNightClosed:roll('night-curtain')<35+t.privacy*.55+t.anxiety*.18};
}
export class Lighting{
  constructor(k){
    this.k=k;this.buildings=new Map();this.circuits=new Map();this.switches=new Map();this.slots=new Map();this.people=new Map();this.sequence=0;this.dirty=new Map();
    this.counters={playerChanges:0,simChanges:0,controlTrips:0,controlFailures:0,bedtimeOff:0,relit:0,curtainOperations:0};
    const n=k.street.net,links=new Map();
    for(const [i,l] of n.links.entries())if(l.building){if(!links.has(l.building))links.set(l.building,[]);links.get(l.building).push(i);}
    for(const b of k.world.streetGeometry.buildings){
      this.buildings.set(b.id,b);const group=[];
      for(const c of b.lighting.circuits)this.circuits.set(c.id,{...c,building:b.id,on:c.initial,lastBy:null,lastTick:-1});
      for(const sw of b.lighting.switches){
        this.switches.set(sw.id,sw);
        const link=links.get(b.id)?.find(i=>walkPoint(n.links[i],sw.approach.x,sw.approach.z));
        if(link!==undefined&&staticClear(k.world,sw.approach.x,sw.approach.z,sw.approach.x,sw.approach.z)&&this.reach(b,sw.approach,sw.position))
          group.push({id:sw.id,building:b.id,role:'control',device:'switch',position:sw.approach,link,facing:{x:b.front.x,z:b.front.z}});
      }
      // Find an actual reachable indoor point for each curtain. Static
      // projections onto existing interior link centres; no new graph edges.
      if(b.kind==='home')for(const w of b.windows){
        let best=null;
        for(const i of links.get(b.id)??[]){
          const l=n.links[i];if(l.kind!=='interior')continue;
          const a=n.points[l.a],q=n.points[l.b],dx=q.x-a.x,dz=q.z-a.z;
          for(const target of w.reachPoints){
            const t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.z-a.z)*dz)/(l.length*l.length)));
            const p={x:a.x+t*dx,z:a.z+t*dz},d=Math.hypot(p.x-target.x,p.z-target.z);
            if(d>= (best?.d??Infinity)||!walkPoint(l,p.x,p.z)||!this.reach(b,p,target)||!staticClear(k.world,p.x,p.z,p.x,p.z))continue;
            best={position:p,link:i,d};
          }
        }
        if(best)group.push({id:w.id,building:b.id,role:'control',device:'curtain',position:best.position,link:best.link});
      }
      this.slots.set(b.id,group);
    }
  }
  reach(b,p,target){return Math.hypot(p.x-target.x,p.z-target.z)<=REACH&&!b.walls.some(a=>hitsRect(p.x,p.z,target.x,target.z,a,.02));}
  set(id,on,source='player',actor=null){
    const sw=this.switches.get(id),c=sw&&this.circuits.get(sw.circuit);
    if(!c||typeof on!=='boolean')throw Error('Invalid light switch or state');
    if(c.on===on)return false;
    if(source==='sim'&&on&&c.role==='inside'&&c.lastBy&&c.lastBy!==actor)this.counters.relit++;
    c.on=on;c.lastTick=this.k.tick;c.lastBy=actor;this.sequence++;
    this.counters[source==='sim'?'simChanges':'playerChanges']++;
    this.dirty.set(c.id,{id:c.id,on});return true;
  }
  setBySim(i,id,on){
    const sw=this.switches.get(id),k=this.k,b=sw&&this.buildings.get(sw.building),l=k.street.net.links[k.walkLink[i]],p={x:k.x[i],z:k.z[i]};
    if(!b||i<0||i>=k.count||l?.building!==b.id||!(l.kind==='interior'||l.kind==='doorway'&&(p.x-b.origin.x)*b.front.x+(p.z-b.origin.z)*b.front.z<-.35)||!this.reach(b,p,sw.position))return false;
    return this.set(id,on,'sim',k.id[i]);
  }
  person(id){
    let state=this.people.get(id);if(state)return state;
    const p=this.k.residents?.people.get(id);if(!p)return null;
    state={preferences:lightPreferences(this.k.config.seed,p),last:{},bedAttempt:false,lastAction:null,entry:-1};this.people.set(id,state);return state;
  }
  threshold(i,entered,building){
    if(!this.k.life)return;
    const p=this.k.residents?.people.get(this.k.id[i]);
    if(!p||this.k.residents.homes.get(p.home?.unitId)?.building!==building)return;
    const s=this.person(p.id);if(entered){s.entry=this.k.clock.second;for(const key of Object.keys(s.last))if(key!=='bed')delete s.last[key];}
  }
  // Existing staggered Life decision is the only opportunity evaluator. No
  // per-tick actor/window scans, interrupts, or forced switches on clock change.
  option(id,home,kind){
    const k=this.k,s=this.person(id),b=this.buildings.get(home);if(!s||!b)return null;
    const slots=this.slots.get(home),night=k.clock.hour>=18||k.clock.hour<6,p=s.preferences;
    const slotFor=role=>slots.find(x=>x.id===b.lighting.switches.find(w=>w.role===role)?.id);
    const stage=(slot,on,reason,key)=>slot&&({slot,on,reason,key});
    const inside=slotFor('inside'),outside=slotFor('outside'),on=role=>this.circuits.get(b.lighting.circuits.find(c=>c.role===role).id).on;
    const due=key=>s.last[key]===undefined||k.clock.second-s.last[key]>=COOLDOWN;
    if(kind==='sleep'){
      // One actual switch visit before bed. An awake roommate is free
      // to relight it at their next opportunity; no forced consensus.
      if(!s.bedAttempt&&on('inside'))return stage(inside,false,'Before bed','bed');
      return null;
    }
    s.bedAttempt=false;
    if(kind==='departure'){
      if(on('inside')&&k.residents.traits(id).frugality>65&&due('departure'))return stage(inside,false,'Leaving home','departure');
      return null;
    }
    // Only when actually at home or planning a domestic action there.
    if(night&&p.bright!==on('inside')&&due('inside'))return stage(inside,p.bright,p.bright?'Awake in the dark':'Prefers dim','inside');
    if(!night&&on('inside')&&k.residents.traits(id).frugality>65&&due('inside'))return stage(inside,false,'Daylight','inside');
    if(on('outside')!==(night&&p.outdoorOn)&&due('outside'))return stage(outside,night&&p.outdoorOn,'Exterior preference','outside');
    const closed=night?p.curtainsNightClosed:p.curtainsClosed;
    for(const slot of slots)if(slot.device==='curtain'&&k.curtains.windows.get(slot.id).closed!==closed&&due(slot.id))return stage(slot,closed,'Curtain preference',slot.id);
    return null;
  }
  attempted(id,option,success){const s=this.person(id);s.last[option.key]=this.k.clock.second;if(option.key==='bed')s.bedAttempt=true;if(success)this.counters.controlTrips++;else this.counters.controlFailures++;}
  perform(i,option){
    const id=this.k.id[i],slot=option.slot;
    const changed=slot.device==='switch'?this.setBySim(i,slot.id,option.on):this.k.curtains.setBySim(i,slot.id,option.on);
    const s=this.person(id);s.lastAction={device:slot.id,on:option.on,reason:option.reason,changed,tick:this.k.tick};
    if(changed&&option.key==='bed')this.counters.bedtimeOff++;
    if(changed&&slot.device==='curtain')this.counters.curtainOperations++;
    return changed;
  }
  remove(id){this.people.delete(id);}
  snapshot(){return {sequence:this.sequence,on:[...this.circuits.values()].filter(c=>c.on).map(c=>c.id).sort()};}
  drain(){if(!this.dirty.size)return null;const changes=[...this.dirty.values()];this.dirty.clear();return {type:'light-state',revision:this.k.world.definition.revision,sequence:this.sequence,changes};}
  stats(){
    let inside=0,outside=0,fixtures=0,litFixtures=0;
    for(const c of this.circuits.values())if(c.on)c.role==='inside'?inside++:outside++;
    for(const b of this.buildings.values())for(const f of b.lighting.fixtures){fixtures++;if(this.circuits.get(f.circuit).on)litFixtures++;}
    return {circuits:this.circuits.size,fixtures,litFixtures,insideOn:inside,outsideOn:outside,switches:this.switches.size,...this.counters};
  }
  inspect(id){
    const p=this.k.residents?.people.get(id),home=this.k.residents?.homes.get(p?.home?.unitId),b=this.buildings.get(home?.building),s=this.people.get(id);
    return p?{preferences:s?.preferences??lightPreferences(this.k.config.seed,p),home:b?.id??null,circuits:b?.lighting.circuits.map(c=>({role:c.role,on:this.circuits.get(c.id).on})),lastAction:s?.lastAction??null}:null;
  }
  verify(){return [...this.circuits.values()].every(c=>typeof c.on==='boolean'&&c.lastTick<=this.k.tick)&&this.sequence===this.counters.playerChanges+this.counters.simChanges&&[...this.people.keys()].every(id=>this.k.slots.has(id));}
  digest(){return [this.sequence,[...this.circuits.values()].map(c=>[c.id,c.on,c.lastTick,c.lastBy]),[...this.people],this.counters];}
}
