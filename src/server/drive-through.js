// Private destination lane controller. Normal road travel remains unchanged
// except at a prevalidated entry or an actual reserved exit. One writer:
// Traffic.advance integrates every pose with its usual swept-body checks.
import {lanePose} from './traffic-lanes.js';
import {inRect,WALK_RADIUS} from '../shared/mobility.js';
import {expand,segmentRect,anyNearby,walkerHitsVehicle} from './vehicle-collision.js';

const EPS=1e-7,GAP=1.4,MAX_VISITORS=6;
function hash(n){n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return (n^(n>>>16))>>>0;}

export class DriveThroughs{
  constructor(t,geometry){
    this.t=t;this.k=t.k;this.sites=[];this.visitChance=.10;
    this.counters={entered:0,ordered:0,collected:0,completed:0,fuelEntered:0,fueled:0,fuelCompleted:0,fullBypass:0,pedestrianBypass:0,mergeWaitSteps:0};
    const laneById=new Map(geometry.lanes.map(l=>[l.id,l]));
    for(const d of geometry.driveThroughs){
      const road=t.lanesBySegment.get(d.roadLane),raw=laneById.get(d.roadLane),segment=road.segments.find(s=>s.id===d.roadLane);
      const station=p=>segment.start+(p.x-raw.from.x)*p.dx+(p.z-raw.from.z)*p.dz;
      const first=d.motion.poses[0],last=d.motion.poses.at(-1),entry=station(first),exit=station(last);
      for(const [s,p] of [[entry,first],[exit,last]]){
        const q=lanePose(road,s);
        if(s<segment.start+4||s>segment.end-4||Math.hypot(q.x-p.x,q.z-p.z)>1e-5||Math.hypot(q.dx-p.dx,q.dz-p.dz)>1e-5)throw Error('Drive-through port off lane '+d.id);
      }
      const site={...d,road,entry,exit,entryOwner:null,exitOwner:null,entryRect:expand(d.drives[0].pedestrianCrossing,WALK_RADIUS+.08),exitRect:expand(d.drives[1].pedestrianCrossing,WALK_RADIUS+.08)};
      site.walkBounds=expand({minX:Math.min(site.bounds.minX,site.entryRect.minX,site.exitRect.minX),maxX:Math.max(site.bounds.maxX,site.entryRect.maxX,site.exitRect.maxX),minZ:Math.min(site.bounds.minZ,site.entryRect.minZ,site.exitRect.minZ),maxZ:Math.max(site.bounds.maxZ,site.entryRect.maxZ,site.exitRect.maxZ)},5);
      const length=d.motion.length;
      site.lane={id:d.id,i:t.lanes.length,site,from:first,to:last,motion:d.motion,length,stops:{car:length},loop:false,segments:[{id:d.id,start:0,end:length,kind:'drive-through',road:null}],curves:[{start:0,end:length}],turns:[],occupants:new Set()};
      t.lanes.push(site.lane);(road.destinations??=[]).push(site);this.sites.push(site);
    }
    for(const l of t.lanes)l.destinations?.sort((a,b)=>a.entry-b.entry);
  }
  occupancy(rect){let id=0;anyNearby(this.k.grid,rect,i=>{if(!inRect(rect,this.k.x[i],this.k.z[i]))return false;id=this.k.id[i];return true;});return id;}
  room(site){
    if(site.entryOwner!==null||site.lane.occupants.size>=(site.capacity??MAX_VISITORS))return false;
    for(const i of site.lane.occupants){const o=this.t.vehicles[i];if(o.s-o.profile.rear<site.entryClear+3.35+GAP)return false;}
    return true;
  }
  // One seeded decision per passing site. Busy destinations are passed,
  // never queued from the public road or retried every simulation tick.
  candidate(v){
    if(v.name!=='car'||v.grant||!v.lane.destinations)return null;
    if(v.drivePlan){
      if(!this.room(v.drivePlan)){this.counters.fullBypass++;v.drivePlan=null;return null;}
      if(this.occupancy(v.drivePlan.entryRect)){this.counters.pedestrianBypass++;v.drivePlan=null;return null;}
      return v.drivePlan;
    }
    for(const s of v.lane.destinations){
      if(v.driveSeen===s.id||v.s>s.entry+EPS||s.entry-v.s>14)continue;
      v.driveSeen=s.id;
      if(hash(v.id^this.k.tick^this.k.config.seed^s.lane.i)/4294967296>=this.visitChance)continue;
      if(!this.room(s)){this.counters.fullBypass++;continue;}
      if(this.occupancy(s.entryRect)){this.counters.pedestrianBypass++;continue;}
      v.drivePlan=s;return s;
    }
    return null;
  }
  enter(v){
    const s=v.drivePlan;if(!s||Math.abs(v.s-s.entry)>EPS)return false;
    v.drivePlan=null;
    if(!this.room(s)){this.counters.fullBypass++;return false;}
    if(this.occupancy(s.entryRect)){this.counters.pedestrianBypass++;return false;}
    // Preserve the original road turn intention. Enter at the exact shared
    // pose, no respawn, duplicated vehicle, or discontinuous position.
    v.returnNext=v.next;v.next=null;v.lane.occupants.delete(v.slot);
    v.lane=s.lane;v.s=0;v.lane.occupants.add(v.slot);v.driveStage='order';v.driveDue=0;
    if(s.service==='fuel'){
      v.driveStage='fuel';
      // The downstream pump is filled first. Cars never need to pass a
      // parked customer; the upstream customer waits for a clear exit.
      v.fuelStation=[...s.lane.occupants].some(i=>i!==v.slot&&this.t.vehicles[i].fuelStation===s.pickup)?s.order:s.pickup;
      this.counters.fuelEntered++;
    }
    v.driveVisits=(v.driveVisits??0)+1;s.entryOwner=v.slot;this.counters.entered++;return true;
  }
  dwell(v,min,max){return this.k.tick+Math.round((min+(max-min)*(hash(v.id^v.driveVisits^this.k.tick)/4294967296))*this.k.config.hz);}
  mergeCheck(v,s){
    const who=this.occupancy(s.exitRect);
    if(who){this.t.recordBlock(v,'pedestrian',who,s.drives[1].id,'drive-through-crossing');return 'pedestrian';}
    // Reserve the actual receiving lane interval before approaching the
    // sidewalk. Include stopping distance for vehicles behind the merge.
    // Existing road grant holders remain authoritative.
    for(const i of s.road.occupants){
      const o=this.t.vehicles[i];
      const low=s.exit-10-o.profile.front-o.speed*o.speed/7,high=s.exit+3.35+GAP+o.profile.rear;
      if(o.s>=low&&o.s<=high){this.t.recordBlock(v,'vehicle',o.id,s.road.id,'drive-through-merge');return 'exit';}
    }
    for(const other of s.road.destinations??[])if(other!==s&&other.exitOwner!==null&&Math.abs(other.exit-s.exit)<20){
      this.t.recordBlock(v,'vehicle',this.t.vehicles[other.exitOwner].id,s.road.id,'drive-through-reserved');return 'exit';
    }
    return '';
  }
  // Cap any ordinary road follower behind a committed merge. The hold
  // point is upstream of the entire swept joining path, never on sidewalk.
  roadLimit(v){
    if(!v.lane.destinations)return Infinity;
    let limit=Infinity;
    for(const s of v.lane.destinations)if(s.exitOwner!==null){
      const stop=s.exit-10-v.profile.front;
      if(v.s<=stop+EPS){const d=Math.max(0,stop-v.s);if(d<limit){limit=d;if(d<.15){this.t.recordBlock(v,'vehicle',this.t.vehicles[s.exitOwner].id,v.lane.id,'drive-through-reserved');this.t.wait(v,'exit');}}}
    }
    return limit;
  }
  serviceLimit(v){
    const s=v.lane.site;
    if(s.entryOwner===v.slot&&v.s>=s.entryClear-EPS)s.entryOwner=null;
    switch(v.driveStage){
      case 'fuel':
        if(v.s<v.fuelStation-EPS)return v.fuelStation-v.s;
        v.driveStage='fueling';v.driveDue=this.dwell(v,10,18);return 0;
      case 'fueling':
        if(this.k.tick<v.driveDue)return 0;
        this.counters.fueled++;v.driveStage='exit';v.driveDue=0;return s.exitHold-v.s;
      case 'order':
        if(v.s<s.order-EPS)return s.order-v.s;
        v.driveStage='ordering';v.driveDue=this.dwell(v,4,8);return 0;
      case 'ordering':
        if(this.k.tick<v.driveDue)return 0;
        this.counters.ordered++;v.driveStage='pickup';v.driveDue=0;return s.pickup-v.s;
      case 'pickup':
        if(v.s<s.pickup-EPS)return s.pickup-v.s;
        v.driveStage='collecting';v.driveDue=this.dwell(v,8,15);return 0;
      case 'collecting':
        if(this.k.tick<v.driveDue)return 0;
        this.counters.collected++;v.driveStage='exit';v.driveDue=0;return s.exitHold-v.s;
      case 'exit':{
        if(v.s<s.exitHold-EPS)return s.exitHold-v.s;
        const reason=this.mergeCheck(v,s);
        if(reason){this.t.wait(v,reason);this.counters.mergeWaitSteps++;return 0;}
        if(s.exitOwner!==null)return 0;
        s.exitOwner=v.slot;v.driveStage='merging';return s.lane.length-v.s;
      }
      case 'merging':return s.lane.length-v.s;
      default:throw Error('Invalid drive-through stage '+v.driveStage);
    }
  }
  leave(v){
    const s=v.lane.site;
    if(s.exitOwner!==v.slot||v.driveStage!=='merging')throw Error('Unreserved drive-through merge');
    v.lane.occupants.delete(v.slot);v.lane=s.road;v.lane.occupants.add(v.slot);v.s=s.exit;
    v.next=v.returnNext;v.returnNext=null;v.driveStage=null;v.driveDue=0;s.exitOwner=null;
    this.counters.completed++;if(s.service==='fuel')this.counters.fuelCompleted++;v.fuelStation=null;
  }
  near(x,z,nx,nz){return this.sites.some(({walkBounds:r})=>Math.max(x,nx)>=r.minX&&Math.min(x,nx)<=r.maxX&&Math.max(z,nz)>=r.minZ&&Math.min(z,nz)<=r.maxZ);}
  walkClear(x,z,nx,nz){
    for(const s of this.sites){
      if(!segmentRect(x,z,nx,nz,s.walkBounds))continue;
      for(const [i,r] of [[s.entryOwner,s.entryRect],[s.exitOwner,s.exitRect]])if(i!==null&&!inRect(r,x,z)&&segmentRect(x,z,nx,nz,r))return false;
      for(const i of s.lane.occupants){const v=this.t.vehicles[i];if(walkerHitsVehicle(x,z,nx,nz,v.pose,v.profile))return false;}
    }
    return true;
  }
  stats(){return {sites:this.sites.length,fuelSites:this.sites.filter(s=>s.service==='fuel').length,fuelVisiting:this.sites.filter(s=>s.service==='fuel').reduce((n,s)=>n+s.lane.occupants.size,0),visiting:this.sites.reduce((n,s)=>n+s.lane.occupants.size,0),...this.counters};}
  digest(){return [this.sites.map(s=>[s.id,s.entryOwner,s.exitOwner]),this.t.vehicles.filter(v=>v.driveVisits||v.drivePlan||v.driveSeen).map(v=>[v.id,v.driveStage,v.driveDue,v.driveVisits,v.driveSeen,v.drivePlan?.id,v.returnNext?.id,v.fuelStation])];}
  verify(){
    for(const s of this.sites){
      if(s.lane.occupants.size>(s.capacity??MAX_VISITORS)||s.entryOwner!==null&&!s.lane.occupants.has(s.entryOwner)||s.exitOwner!==null&&!s.lane.occupants.has(s.exitOwner))return false;
      for(const i of s.lane.occupants){const v=this.t.vehicles[i];if(v.lane!==s.lane||v.name!=='car'||!v.driveStage||!v.returnNext&& !s.road.loop)return false;}
      if(s.entryOwner!==null&&this.occupancy(s.entryRect)||s.exitOwner!==null&&this.occupancy(s.exitRect))return false;
    }
    return true;
  }
}
