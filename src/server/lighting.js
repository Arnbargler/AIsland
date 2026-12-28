import {walkPoint} from '../shared/mobility.js';
import {hitsRect,staticClear} from '../shared/world.js';
import {roomAt} from '../shared/lighting.js';
import {coveringLabel} from '../shared/windows.js';
import {daylightAt} from '../shared/daylight.js';
import {profileHash} from './personality.js';
const COOLDOWN=20*60,REACH=1.65;
const dark=(clock,preferences)=>daylightAt(clock.hour,clock).ambient<preferences.lightThreshold;
function roomFor(b,p,level){
  const x=p.x-b.origin.x,z=p.z-b.origin.z;
  return roomAt(b,x*b.right.x+z*b.right.z,x*b.front.x+z*b.front.z,level)?.id;
}
// Stable preferences are derived from resident traits and an independent seed;
// no extra draws from movement, domestic or shop decision RNG.
export function lightPreferences(seed,p){
  const t=p.traits,roll=key=>profileHash(seed,p.id,'lighting:'+key)%101;
  const bright=roll('bright')<65-t.frugality*.30+t.anxiety*.18;
  return {outdoorOn:roll('porch')<45+t.anxiety*.48-t.frugality*.40,
    bright,lightThreshold:.20+roll('ambient')*.0027+(bright?.10:0)-t.frugality*.0003,
    curtainsClosed:roll('curtain')<15+t.privacy*.65+t.anxiety*.20,
    curtainsNightClosed:roll('night-curtain')<35+t.privacy*.55+t.anxiety*.18};
}
export class Lighting{
  constructor(k){
    this.k=k;this.buildings=new Map();this.circuits=new Map();this.switches=new Map();this.slots=new Map();this.unitSlots=new Map();this.people=new Map();this.sequence=0;this.dirty=new Map();
    this.counters={playerChanges:0,simChanges:0,controlTrips:0,controlFailures:0,bedtimeOff:0,relit:0,curtainOperations:0,protectedOff:0,bedroomLampUses:0};
    const n=k.street.net,links=new Map();
    for(const [i,l] of n.links.entries())if(l.building&&l.kind!=='yard'&&!l.balcony){if(!links.has(l.building))links.set(l.building,[]);links.get(l.building).push(i);}
    for(const b of k.world.streetGeometry.buildings){
      this.buildings.set(b.id,b);const group=[];
      for(const c of b.lighting.circuits)this.circuits.set(c.id,{...c,building:b.id,on:c.initial,lastBy:null,lastTick:-1,version:0});
      for(const sw of b.lighting.switches){
        this.switches.set(sw.id,sw);
        const link=links.get(b.id)?.find(i=>!n.links[i].flight&&n.links[i].level===sw.level&&walkPoint(n.links[i],sw.approach.x,sw.approach.z));
        if(link!==undefined&&staticClear(k.world,sw.approach.x,sw.approach.z,sw.approach.x,sw.approach.z)&&this.reach(b,sw.approach,sw.position,sw.support,sw.level)){
          const dx=sw.position.x-sw.approach.x,dz=sw.position.z-sw.approach.z,d=Math.hypot(dx,dz);
          group.push({id:sw.id,...(b.units?{unit:sw.unit}:{}),level:sw.level,building:b.id,role:'control',device:'switch',circuit:sw.circuit,room:sw.room,kind:sw.kind,
            position:sw.approach,link,facing:d?{x:dx/d,z:dz/d}:b.front});
        }
      }
      // Find an actual reachable indoor point for each curtain. Static
      // projections onto existing interior link centres; no new graph edges.
      if(b.kind==='home')for(const w of b.windows){
        let best=null;
        for(const i of links.get(b.id)??[]){
          const l=n.links[i];if(l.kind!=='interior'||l.flight||l.level!==w.level)continue;
          const a=n.points[l.a],q=n.points[l.b],dx=q.x-a.x,dz=q.z-a.z;
          for(const target of w.reachPoints){
            const t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.z-a.z)*dz)/(l.length*l.length)));
            const p={x:a.x+t*dx,z:a.z+t*dz},d=Math.hypot(p.x-target.x,p.z-target.z);
            if(d>= (best?.d??Infinity)||!walkPoint(l,p.x,p.z)||!this.reach(b,p,target,null,w.level)||!staticClear(k.world,p.x,p.z,p.x,p.z))continue;
            best={position:p,link:i,d};
          }
        }
        if(best)group.push({id:w.id,...(b.units?{unit:w.unit}:{}),level:w.level,building:b.id,role:'control',device:'curtain',position:best.position,link:best.link});
      }
      this.slots.set(b.id,group);
      if(b.units)for(const slot of group){
        if(!this.unitSlots.has(slot.unit))this.unitSlots.set(slot.unit,[]);
        this.unitSlots.get(slot.unit).push(slot);
      }
    }
  }
  // A lamp's own tabletop can support the target. Movement still checks
  // the complete footprint of every furnishing, including this one.
  reach(b,p,target,support,level){return Math.hypot(p.x-target.x,p.z-target.z)<=REACH&&!b.walls.some(a=>a.level===level&&(!support||a.id!==support)&&hitsRect(p.x,p.z,target.x,target.z,a,.02));}
  set(id,on,source='player',actor=null){
    const sw=this.switches.get(id),c=sw&&this.circuits.get(sw.circuit);
    if(!c||typeof on!=='boolean')throw Error('Invalid light switch or state');
    if(c.on===on)return false;
    if(source==='sim'&&on&&c.role==='inside'&&c.lastBy&&c.lastBy!==actor)this.counters.relit++;
    c.on=on;c.lastTick=this.k.tick;c.lastBy=actor;c.version=++this.sequence;
    this.counters[source==='sim'?'simChanges':'playerChanges']++;
    this.dirty.set(c.id,{id:c.id,on});return true;
  }
  // Check only this household at a decision or an actual control visit.
  // An awake housemate can enter a room while a switch trip is underway.
  occupied(b,room,actor,sleeping=false){
    const k=this.k;
    const unit=b.units?b.lighting.rooms.find(r=>r.id===room)?.unit:b.lighting.unit;
    for(const id of k.residents?.members.get(unit)??[]){
      if(id===actor||!k.slots.has(id))continue;
      const i=k.slots.get(id),a=k.activities?.people.get(id);
      if((a?.kind==='sleep'&&a.phase==='using')!==sleeping)continue;
      if(roomFor(b,{x:k.x[i],z:k.z[i]},k.street.net.links[k.walkLink[i]]?.level)===room)return true;
    }
    return false;
  }
  setBySim(i,id,on){
    const sw=this.switches.get(id),k=this.k,b=sw&&this.buildings.get(sw.building),l=k.street.net.links[k.walkLink[i]],p={x:k.x[i],z:k.z[i]};
    if(!b||i<0||i>=k.count||l?.building!==b.id)return false;
    if(b.units&&k.residents&&sw.unit!==k.residents?.people.get(k.id[i])?.home?.unitId)return false;
    const door=l.threshold;
    const inside=l.kind==='interior'&&!l.balcony||l.kind==='doorway'&&
      (p.x-door.x)*door.front.x+(p.z-door.z)*door.front.z<-.35;
    if(!inside||l.level!==sw.level||!this.reach(b,p,sw.position,sw.support,sw.level))return false;
    if(sw.room&&this.occupied(b,sw.room,k.id[i],on)){
      if(!on)this.counters.protectedOff++;
      return false;
    }
    return this.set(id,on,'sim',k.id[i]);
  }
  person(id){
    let state=this.people.get(id);if(state)return state;
    const p=this.k.residents?.people.get(id);if(!p)return null;
    state={preferences:lightPreferences(this.k.config.seed,p),last:{},lastAction:null,entry:-1};this.people.set(id,state);return state;
  }
  threshold(i,entered,building){
    if(!this.k.life)return;
    const p=this.k.residents?.people.get(this.k.id[i]);
    if(!p||this.k.residents.homes.get(p.home?.unitId)?.building!==building)return;
    const s=this.person(p.id);if(entered){s.entry=this.k.clock.second;s.last={};}
  }
  // Existing staggered Life decision is the only opportunity evaluator. No
  // per-tick actor/window scans, interrupts, or forced switches on clock change.
  option(id,home,kind,target,destinationOnly=false){
    const k=this.k,b=this.buildings.get(home),resident=k.residents?.people.get(id);
    const unit=resident?.home?.unitId;
    if(!b||!unit||k.residents.homes.get(unit)?.building!==b.id)return null;
    const slots=b.units?this.unitSlots.get(unit):this.slots.get(home);
    if(!slots)return null;
    const s=this.person(id),p=s.preferences,night=dark(k.clock,p),t=resident.traits;
    const i=k.slots.get(id),here=roomFor(b,{x:k.x[i],z:k.z[i]},k.street.net.links[k.walkLink[i]]?.level);
    const room=target?roomFor(b,target.position,target.level):here;
    const due=slot=>s.last[slot.id]===undefined||k.clock.second-s.last[slot.id]>=COOLDOWN;
    const state=slot=>this.circuits.get(slot.circuit);
    const stage=(slot,on,reason)=>({slot,on,reason,version:state(slot).version,night});
    const lit=r=>slots.find(slot=>slot.device==='switch'&&slot.room===r&&state(slot).on);
    // One bounded opportunity to leave a room dark. The independent hash
    // keeps a forgotten light forgotten until another genuine opportunity.
    if(!destinationOnly&&here&&(here!==room||kind==='departure')){
      const leaving=lit(here);
      if(leaving&&(due(leaving)||state(leaving).lastBy===id)&&!this.occupied(b,here,id)){
        const roll=profileHash(k.config.seed,id,'leave:'+here+':'+Math.floor(k.clock.second/COOLDOWN))%100;
        if(roll<55+.4*t.frugality-.45*t.laziness)
          return {...stage(leaving,false,kind==='departure'?'Leaving home':'Leaving room'),leaving:true};
      }
    }
    if(room&&kind!=='departure'){
      // Use the approach nearest this resident's assigned side of the
      // double bed. Never reserve the opposite side by catalogue order.
      let lamp,distance=Infinity;
      for(const slot of slots)if(slot.room===room&&slot.kind==='lamp'){
        const d=target?(slot.position.x-target.position.x)**2+(slot.position.z-target.position.z)**2:0;
        if(d<distance){lamp=slot;distance=d;}
      }
      const ceiling=slots.find(x=>x.room===room&&x.kind==='ceiling');
      let current=lit(room);
      if(kind==='sleep'){
        if(this.occupied(b,room,id))return null;
        if(current){
          // If both nightstands are lit, visit this side first even
          // when the other lamp appears earlier in the fixture list.
          if(current.kind==='lamp'&&lamp&&state(lamp).on)current=lamp;
          const off=slot=>({...stage(slot,false,'Before bed'),bedtime:true});
          const request=off(current);
          // A ceiling switch and a bedside lamp can share one stance.
          // Never add a second trip just to shut down a second light.
          if(lamp&&lamp!==current&&state(lamp).on&&current.conflicts?.includes(lamp.id))request.next=off(lamp);
          return request;
        }
        if(night&&lamp&&due(lamp)&&!this.occupied(b,room,id,true))
          return {...stage(lamp,true,'Bedside lamp'),bedtime:true};
        return null;
      }
      // Roaming through a room is not a reason to leave its light on.
      if(night&&!current&&target&&!this.occupied(b,room,id,true)){
        const choice=lamp&&(!p.bright||kind==='eat')?lamp:ceiling;
        if(choice&&due(choice))return stage(choice,true,'Awake in the dark');
      }
      if(current&&due(current)&&(!night&&t.frugality>65||night&&!target&&!p.bright)&&!this.occupied(b,room,id))
        return stage(current,false,night?'Prefers dim':'Daylight');
    }
    if(destinationOnly||kind==='sleep')return null;
    const outside=slots.find(x=>x.kind==='porch');
    if(outside&&state(outside).on!==(night&&p.outdoorOn)&&due(outside))return stage(outside,night&&p.outdoorOn,'Exterior preference');
    const closed=night?p.curtainsNightClosed:p.curtainsClosed;
    for(const slot of slots)if(slot.device==='curtain'&&k.curtains.windows.get(slot.id).closed!==closed&&due(slot))
      return {slot,on:closed,reason:'Window covering preference',night};
    return null;
  }
  attempted(id,option,success){
    this.person(id).last[option.slot.id]=this.k.clock.second;
    if(success)this.counters.controlTrips++;else this.counters.controlFailures++;
  }
  perform(i,option){
    const id=this.k.id[i],slot=option.slot,c=this.circuits.get(slot.circuit);
    // A player or roommate may have used the same switch during travel.
    // Never override a new choice with a stale request, even after on/off.
    const s=this.person(id),stillRelevant=option.bedtime&&!option.on||option.night===dark(this.k.clock,s.preferences);
    const unchanged=c&&c.version===option.version&&stillRelevant;
    const alreadyLit=c?.room&&option.on&&this.slots.get(c.building).some(s=>s.room===c.room&&this.circuits.get(s.circuit).on);
    const changed=c?unchanged&&!alreadyLit&&this.setBySim(i,slot.id,option.on):
      stillRelevant&&this.k.curtains.setBySim(i,slot.id,option.on);
    s.last[slot.id]=this.k.clock.second;
    s.lastAction={device:slot.id,kind:slot.device,label:c?.label??coveringLabel(this.k.curtains.windows.get(slot.id).window.style),on:option.on,reason:option.reason,changed,tick:this.k.tick};
    if(changed&&option.bedtime){
      if(option.on)this.counters.bedroomLampUses++;else this.counters.bedtimeOff++;
    }
    if(changed&&slot.device==='curtain')this.counters.curtainOperations++;
    return changed;
  }
  remove(id){this.people.delete(id);}
  snapshot(){return {sequence:this.sequence,on:[...this.circuits.values()].filter(c=>c.on).map(c=>c.id).sort()};}
  drain(){if(!this.dirty.size)return null;const changes=[...this.dirty.values()];this.dirty.clear();return {type:'light-state',revision:this.k.world.definition.revision,sequence:this.sequence,changes};}
  stats(){
    let inside=0,outside=0,fixtures=0,litFixtures=0,lampOn=0;
    for(const c of this.circuits.values())if(c.on){c.role==='inside'?inside++:outside++;if(c.kind==='lamp')lampOn++;}
    for(const b of this.buildings.values())for(const f of b.lighting.fixtures){fixtures++;if(this.circuits.get(f.circuit).on)litFixtures++;}
    return {circuits:this.circuits.size,fixtures,litFixtures,insideOn:inside,outsideOn:outside,lampOn,switches:this.switches.size,...this.counters};
  }
  inspect(id){
    const p=this.k.residents?.people.get(id),home=this.k.residents?.homes.get(p?.home?.unitId),b=this.buildings.get(home?.building),s=this.people.get(id);
    return p?{preferences:s?.preferences??lightPreferences(this.k.config.seed,p),home:b?.id??null,circuits:b?.lighting.circuits.filter(c=>!b.units||c.unit===home.id||c.unit===b.lighting.unit).map(c=>({id:c.id,unit:c.unit,room:c.room,kind:c.kind,label:c.label,role:c.role,on:this.circuits.get(c.id).on})),lastAction:s?.lastAction??null}:null;
  }
  verify(){return [...this.circuits.values()].every(c=>typeof c.on==='boolean'&&c.lastTick<=this.k.tick)&&this.sequence===this.counters.playerChanges+this.counters.simChanges&&[...this.people.keys()].every(id=>this.k.slots.has(id));}
  digest(){return [this.sequence,[...this.circuits.values()].map(c=>[c.id,c.on,c.lastTick,c.lastBy,c.version]),[...this.people],this.counters];}
}
