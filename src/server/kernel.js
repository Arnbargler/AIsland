import {linkElevation} from '../shared/storeys.js';
import {createHash} from 'node:crypto';
import {compileWorld,generateWorld,staticClear,RADIUS,MAX_POPULATION} from '../shared/world.js';
import {SpatialGrid} from './grid.js';
import {Elevators} from './elevators.js';
import {Doors} from './doors.js';
import {Curtains} from './curtains.js';
import {Lighting} from './lighting.js';
import {Residents} from './residents.js';
import {PedestrianRecovery} from './pedestrian-recovery.js';
import {StreetWalking} from './street-walking.js';
import {Activities,personality} from './activities.js';
import {residentPersonality} from './personality.js';
import {MAX_TEST_SHOPS,MAX_TEST_MEDIUM_SHOPS,MAX_TEST_HOMES,MAX_TEST_SMALL_APARTMENTS,MAX_TEST_MEDIUM_APARTMENTS} from '../shared/buildings.js';
import {Traffic,MAX_VEHICLES_PER_TYPE,DEFAULT_CARS,DEFAULT_BUSES} from './traffic.js';
import {WorldClock,DEFAULT_CLOCK_RATE,validateClockRate} from './world-clock.js';
import {DEFAULT_DAYLIGHT_HOURS,DEFAULT_TWILIGHT_HOURS,validateDaylight} from '../shared/daylight.js';
import {Life} from './life.js';
import {FreeWalking} from './free-walking.js';
const DIAMETER=2*RADIUS, ARRIVAL=.08;
const ANGLES=[Math.PI/4,Math.PI/2,3*Math.PI/4];
const num=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
// Reflect a proposed destination, never a live position. The local trip length
// is less than the usable width of either axis, so at most one fold is needed.
const reflectTarget=(v,lo,hi)=>v<lo?2*lo-v:v>hi?2*hi-v:v;
export function validateConfig(c) {
  if(!c||!num(c.count,1,MAX_POPULATION)||![30,60,120].includes(c.hz)||
     ![15,30,60].includes(c.publishHz)||c.publishHz>c.hz||
     !num(c.seed,0,0xffffffff)||!num(c.size,40,2000)|| (c.layout!==undefined&&!["primitive","streets"].includes(c.layout)) || (c.layout==="streets"&&c.size<120)) throw new Error('Invalid simulation configuration');
  const streets=c.layout==="streets",cars=c.cars??(streets?DEFAULT_CARS:0),buses=c.buses??(streets?DEFAULT_BUSES:0);
  if(!num(cars,0,MAX_VEHICLES_PER_TYPE)||!num(buses,0,MAX_VEHICLES_PER_TYPE)||(!streets&&(cars||buses)))throw new Error('Invalid vehicle count (0–1000 of each type, streets only)');
  const shops=c.shops??0;if(!num(shops,0,MAX_TEST_SHOPS)||(!streets&&shops))throw Error('Invalid test shop count (0–'+MAX_TEST_SHOPS+', streets only)');
  const mediumShops=c.mediumShops??0;if(!num(mediumShops,0,MAX_TEST_MEDIUM_SHOPS)||(!streets&&mediumShops))throw Error('Invalid medium shop count (0–'+MAX_TEST_MEDIUM_SHOPS+', streets only)');
  const homes=c.homes??0,mediumHomes=c.mediumHomes??0;
  if(!num(homes,0,MAX_TEST_HOMES)||!num(mediumHomes,0,MAX_TEST_HOMES-homes)||(!streets&&(homes||mediumHomes)))
    throw Error('Invalid test home count (0–'+MAX_TEST_HOMES+' small and medium combined, streets only)');
  const smallApartments=c.smallApartments??0;
  if(!num(smallApartments,0,MAX_TEST_SMALL_APARTMENTS)||(!streets&&smallApartments))
    throw Error('Invalid small apartment count (0–'+MAX_TEST_SMALL_APARTMENTS+' buildings, streets only)');
  const mediumApartments=c.mediumApartments??0;
  if(!num(mediumApartments,0,MAX_TEST_MEDIUM_APARTMENTS)||(!streets&&mediumApartments))
    throw Error('Invalid medium apartment count (0–'+MAX_TEST_MEDIUM_APARTMENTS+' buildings, streets only)');
  const irregularRoads=c.irregularRoads??false;if(typeof irregularRoads!=='boolean'||(irregularRoads&&!streets))throw Error('Irregular roads require streets (boolean option)');
  const curvedRoads=c.curvedRoads??false;if(typeof curvedRoads!=='boolean'||(curvedRoads&&!streets))throw Error('Curved roads require streets (boolean option)');
  const freeWalking=c.freeWalking??false;
  if(typeof freeWalking!=='boolean'||(freeWalking&&!streets))throw Error('Free outdoor walking requires streets (boolean option)');
  const pedestrianRecovery=c.pedestrianRecovery??false;
  if(typeof pedestrianRecovery!=='boolean'||(pedestrianRecovery&&!streets))throw Error('Pedestrian recovery requires streets (boolean option)');
  const residents=c.residents??false;
  if(typeof residents!=='boolean'||(residents&&!streets))throw Error('Resident identities require streets (boolean option)');
  const life=c.life??false;if(typeof life!=='boolean'||life&&(!streets||!residents))throw Error('Domestic life requires resident identities');
  const clockRate=validateClockRate(c.clockRate??DEFAULT_CLOCK_RATE);
  const {daylightHours,twilightHours}=validateDaylight(c);
  const activities=c.activities??false;
  if(typeof activities!=='boolean'||(activities&&(!streets||!(shops||mediumShops))))throw Error('Live activities require test shops');
  const trafficDistribution=c.trafficDistribution===undefined?'centralized':c.trafficDistribution;
  if(!['centralized','distributed'].includes(trafficDistribution)||(!streets&&trafficDistribution==='distributed'))throw Error('Invalid traffic distribution (centralized or distributed; distributed requires streets)');
  // Omit default/disabled settings to preserve canonical test configs.
  return {count:c.count,hz:c.hz,publishHz:c.publishHz,seed:c.seed,size:c.size,...(clockRate!==DEFAULT_CLOCK_RATE?{clockRate}:{}),
    ...(daylightHours!==DEFAULT_DAYLIGHT_HOURS?{daylightHours}:{}),...(twilightHours!==DEFAULT_TWILIGHT_HOURS?{twilightHours}:{}),
    ...(streets?{layout:c.layout,cars,buses,...(curvedRoads?{curvedRoads:true}:{}),...(irregularRoads?{irregularRoads:true}:{}),...(trafficDistribution==='distributed'?{trafficDistribution}:{}),...(shops?{shops}:{}),...(mediumShops?{mediumShops}:{}),...(homes?{homes}:{}),...(mediumHomes?{mediumHomes}:{}),...(smallApartments?{smallApartments}:{}),...(mediumApartments?{mediumApartments}:{}),...(pedestrianRecovery||freeWalking?{pedestrianRecovery:true}:{}),...(freeWalking?{freeWalking:true}:{}),...(activities?{activities:true}:{}),...(residents?{residents:true}:{}),...(life?{life:true}:{})}:{})};
}
export const DEFAULT_CONFIG=Object.freeze({count:1000,hz:60,publishHz:30,seed:42,size:1000});
export class Kernel {
  constructor(config=DEFAULT_CONFIG,definition=generateWorld(config)){
    this.config=validateConfig(config);this.world=compileWorld(definition);
    this.clock=new WorldClock(this.config.clockRate,this.config);this.count=0;this.tick=0;this.nextId=1;this.slots=new Map();this.timing=null;
    this.fields={};
    for(const key of ['x','z','prevX','prevZ','speed','heading','tx','tz','detourHeading'])this.fields[key]=new Float64Array(MAX_POPULATION);
    for(const key of ['id','random','detourUntil','blocked'])this.fields[key]=new Uint32Array(MAX_POPULATION);
    for(const key of ['corner','exit'])this.fields[key]=new Int16Array(MAX_POPULATION);
    this.fields.active=new Uint8Array(MAX_POPULATION);
    if(this.world.streetGeometry){this.fields.walkLink=new Int32Array(MAX_POPULATION);this.fields.walkCursor=new Uint16Array(MAX_POPULATION);}
    if(this.config.freeWalking){this.fields.walkSurface=new Uint8Array(MAX_POPULATION);this.fields.walkVeto=new Uint8Array(MAX_POPULATION);this.fields.walkVetoTick=new Uint32Array(MAX_POPULATION);}
    Object.assign(this,this.fields);
    this.street=this.world.streetGeometry?new StreetWalking(this,this.world.streetGeometry.pedestrian):null;
    this.grid=new SpatialGrid(this.world.bounds,MAX_POPULATION);
    this.maxStoreys=this.world.streetGeometry?.buildings.reduce((n,b)=>Math.max(n,b.storeys??1),1)??1;
    if(this.maxStoreys>1){
      // Keep the same X/Z spatial buckets, rejecting vertically separated
      // candidates only after a projected overlap. No resident height cache.
      this.grid.elevation=i=>linkElevation(this.street.net.links[this.walkLink[i]],this.x[i],this.z[i]);
    }
    this.elevators=this.world.streetGeometry?.buildings.some(b=>b.elevator)?new Elevators(this):null;
    this.free=this.config.freeWalking?new FreeWalking(this):null;
    this.recovery=this.config.pedestrianRecovery?new PedestrianRecovery(this):null;
    this.curtains=this.world.streetGeometry?.buildings.length?new Curtains(this):null;
    this.arrivals=0;this.failedPlans=0;this.blockedSteps=0;this.blockedNow=0;this.maxStopped=0;this.moved=0;
    this.stalledTransfers=0;this.stalledTransferSteps=0;this.lastStalledWalker=null;
    this.spawnState=(this.config.seed^0xa9d38e51)>>>0;
    for(let i=0;i<config.count;i++) this.spawn();
    this.residents=this.config.residents?new Residents(this):null;
    this.activities=this.config.activities||this.config.life?new Activities(this):null;
    this.doors=this.curtains?new Doors(this):null;
    this.lighting=this.curtains?new Lighting(this):null;
    this.life=this.config.life?new Life(this):null;
    // Reserve nearby existing walkers for the new residential inspection
    // before the commercial test recruits its own movers. No new actors.
    if(this.residents){
      // Initial work experiment uses real employees. A small first physical
      // trip home for other housed residents previews assignments, not sleep.
      if(this.config.activities)this.activities.seedResidents();
      for(const r of this.residents.people.values()){
        // The life simulation chooses its own first trip. Only the
        // assignment preview sends everyone directly to their bed.
        if(this.life||!r.home||this.activities?.active.has(r.id))continue;
        const i=this.slots.get(r.id),slot=this.residents.bedSlots.get(r.home.slotId);
        if(this.street.plan(i,slot.position.x,slot.position.z,slot.link))this.street.initialHomeVisits++;
      }
    }else{
      const homeVisitors=this.street?.homes?this.street.seedHomeVisits(this.world.streetGeometry.buildings.filter(b=>b.kind==='home')):undefined;
      if(this.activities)this.activities.seed(homeVisitors?new Set([...homeVisitors].map(i=>this.id[i])):undefined);
      else if(this.street?.hasBuildings)this.street.seedShopVisits(this.world.streetGeometry.buildings.filter(b=>b.kind==='shop'),homeVisitors);
    }
    this.traffic=this.street&&(this.config.cars+this.config.buses)>0?new Traffic(this,this.config.cars,this.config.buses):null;
  }
  randomFor(i){
    let t=this.random[i]=(this.random[i]+0x6d2b79f5)>>>0;
    t=Math.imul(t^(t>>>15),1|t);t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  }
  spawnRandom(){
    let t=this.spawnState=(this.spawnState+0x6d2b79f5)>>>0;
    t=Math.imul(t^(t>>>15),1|t);t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  }
  spawn(){
    if(this.count>=MAX_POPULATION||this.nextId>0xffffffff)throw new Error('Entity capacity exhausted');
    const i=this.count, b=this.world.bounds;
    // Bounded rejection sampling; impossible dense configurations fail rather than overlap.
    for(let attempt=0;attempt<2000;attempt++){
      const onStreet=this.street?.spawn(()=>this.spawnRandom());
      const x=onStreet?onStreet.x:b.minX+RADIUS+this.spawnRandom()*(b.maxX-b.minX-2*RADIUS);
      const z=onStreet?onStreet.z:b.minZ+RADIUS+this.spawnRandom()*(b.maxZ-b.minZ-2*RADIUS);
      if(!staticClear(this.world,x,z,x,z)||!this.grid.clear(i,x,z,x,z,this.x,this.z,DIAMETER))continue;
      for(const a of Object.values(this.fields))a[i]=0;
      this.id[i]=this.nextId++;this.slots.set(this.id[i],i);
      this.random[i]=(Math.imul(this.id[i],0x9e3779b1)^this.config.seed)>>>0;
      this.x[i]=this.prevX[i]=x;this.z[i]=this.prevZ[i]=z;this.speed[i]=1.05+this.randomFor(i)*.65;
      this.corner[i]=this.exit[i]=-1;if(onStreet)this.walkLink[i]=onStreet.link;this.grid.insert(i,x,z);this.count++;
      this.free?.init(i);this.chooseTarget(i);this.residents?.add(this.id[i]);this.life?.add(this.id[i]);return this.id[i];
    }
    throw new Error('Cannot spawn population with clearance in this map; increase map size or lower count');
  }
  remove(id){
    const i=this.slots.get(id);if(i===undefined)return false;
    this.elevators?.remove(id);this.lighting?.remove(id);this.free?.remove(id);this.recovery?.clear(id);this.recovery?.memory.clear(id);this.activities?.cancel(id,true);this.residents?.remove(id);const last=this.count-1;this.grid.remove(i);this.slots.delete(id);
    if(i!==last){
      this.grid.remove(last);
      for(const a of Object.values(this.fields))a[i]=a[last];
      this.slots.set(this.id[i],i);this.grid.insert(i,this.x[i],this.z[i]);
    }
    this.street?.remove(i,last);this.count--;return true;
  }
  // Target decisions occur only at spawn/arrival (or explicit command), not every tick.
  chooseTarget(i){
    if(this.street)return this.street.choose(i);
    const b=this.world.bounds;
    // Local destinations, frequent trips even on a kilometre-wide map.
    const maxTrip=Math.min(45,(b.maxX-b.minX)/3,(b.maxZ-b.minZ)/3);
    for(let a=0;a<80;a++){
      const angle=this.randomFor(i)*Math.PI*2, distance=4+this.randomFor(i)*maxTrip;
      // Do not clamp random endpoints to an identical edge/corner coordinate.
      const x=reflectTarget(this.x[i]+Math.cos(angle)*distance,b.minX+RADIUS+.1,b.maxX-RADIUS-.1);
      const z=reflectTarget(this.z[i]+Math.sin(angle)*distance,b.minZ+RADIUS+.1,b.maxZ-RADIUS-.1);
      if(Math.hypot(x-this.x[i],z-this.z[i])<2||!staticClear(this.world,x,z,x,z,RADIUS+.04))continue;
      if(this.plan(i,x,z))return true;
    }
    this.failedPlans++;this.active[i]=0;this.corner[i]=this.exit[i]=-1;this.tx[i]=this.x[i];this.tz[i]=this.z[i];
    // Explicit failed plan, stationary until a later command; no repeated busy loop.
    return false;
  }
  plan(i,x,z){
    if(this.street)return this.street.plan(i,x,z);
    const w=this.world, sx=this.x[i], sz=this.z[i], n=w.corners.length;
    if(!staticClear(w,x,z,x,z,RADIUS+.04))return false;
    if(staticClear(w,sx,sz,x,z,RADIUS)){
      this.active[i]=1;this.tx[i]=x;this.tz[i]=z;this.corner[i]=this.exit[i]=-1;this.detourUntil[i]=0;
      return true;
    }
    let best=Infinity,first=-1,last=-1;
    for(let a=0;a<n;a++){
      const p=w.corners[a];
      if(!staticClear(w,sx,sz,p.x,p.z,RADIUS))continue;
      const d=Math.hypot(p.x-sx,p.z-sz);
      for(let b=0;b<n;b++){
        const q=w.corners[b], cost=d+w.dist[a*n+b]+Math.hypot(x-q.x,z-q.z);
        if(cost>=best||!staticClear(w,q.x,q.z,x,z,RADIUS))continue;
        best=cost;first=a;last=b;
      }
    }
    if(first<0)return false;
    this.active[i]=1;this.tx[i]=x;this.tz[i]=z;this.corner[i]=first;this.exit[i]=last;this.detourUntil[i]=0;
    return true;
  }
  setTarget(id,x,z){
    const i=this.slots.get(id);
    if(i===undefined||this.elevators?.people.has(id)||!Number.isFinite(x)||!Number.isFinite(z)||!this.plan(i,x,z))return false;
    this.activities?.cancel(id);this.life?.explicitTarget(id);return true;
  }
  tryMove(i,angle,step,guided=false){
    const x=this.x[i],z=this.z[i],nx=x+Math.cos(angle)*step,nz=z+Math.sin(angle)*step;
    const timing=this.timing?.sample?this.timing:null,t=timing?.mark();
    // In the free mode request crossing arbitration only after the actual
    // step clears other Sims. Failed crowd probes cannot issue road requests.
    const blocked=this.free?!this.free.canStep(i,x,z,nx,nz,guided):
      ((this.street&&!this.street.clear(i,x,z,nx,nz))||!staticClear(this.world,x,z,nx,nz)||(this.traffic&&!this.traffic.canWalk(i,x,z,nx,nz))||!this.grid.clear(i,x,z,nx,nz,this.x,this.z,DIAMETER));
    if(timing)timing.collision(t);
    if(blocked||this.doors&&!this.doors.clear(i,x,z,nx,nz))return false;
    this.doors?.moved(i,nx,nz);
    this.free?.moved(i,x,z,nx,nz,guided);
    this.x[i]=nx;this.z[i]=nz;this.heading[i]=angle;this.grid.move(i,nx,nz);
    if(this.street?.hasBuildings)this.street.recordThreshold(i,x,z,nx,nz);
    return true;
  }
  step(){
    const timing=this.timing;
    timing?.beginStep(this.tick+1,this.count);
    this.tick++;this.clock.step(this.config.hz);this.traffic?.beginTick();this.blockedNow=0;this.stalledTransfers=0;this.moved=0;this.grid.candidates=0;this.recovery?.beginTick();
    timing?.phase('setup');
    this.elevators?.advance();this.activities?.advance();this.life?.advance();
    timing?.phase('activities');
    const dt=1/this.config.hz,n=this.count, start=n?this.tick%n:0;
    // Rotating deterministic serial arbitration: every accepted swept move sees all other current poses.
    for(let k=0;k<n;k++){
      const i=(start+k)%n;
      if(timing)timing.actor(i);
      this.prevX[i]=this.x[i];this.prevZ[i]=this.z[i];
      if(!this.active[i]){this.recovery?.cancelDecision(this.id[i]);continue;}
      const passenger=this.elevators?.people.get(this.id[i]);
      if(passenger){this.elevators.step(i,passenger);continue;}
      let dx,dz,distance,waypoint;
      if(this.street){
        waypoint=this.street.waypoint(i);
        if(waypoint&&this.doors)waypoint=this.doors.steer(i,waypoint);
        if(!waypoint){this.recovery?.cancelDecision(this.id[i]);continue;}
        dx=waypoint.x-this.x[i];dz=waypoint.z-this.z[i];distance=Math.hypot(dx,dz);
        if(distance<=1e-8&&!this.traffic?.egress.has(this.id[i])){
          // A transfer that leaves no steering distance bypasses the normal
          // blocked-move counters. Count it separately from final arrivals.
          if(this.walkCursor[i]+1<this.street.routes[i].length){
            this.stalledTransfers++;this.stalledTransferSteps++;this.lastStalledWalker=this.id[i];
          }
          this.recovery?.cancelDecision(this.id[i]);continue;
        }
      }else{
        let c=this.corner[i], p=c<0?null:this.world.corners[c];
        dx=(p?p.x:this.tx[i])-this.x[i],dz=(p?p.z:this.tz[i])-this.z[i], distance=Math.hypot(dx,dz);
        if(distance<=ARRIVAL){
          if(c>=0){
            this.corner[i]=c===this.exit[i]?-1:this.world.next[c*this.world.corners.length+this.exit[i]];
            this.detourUntil[i]=0;
          }else {
            this.arrivals++;if(!this.chooseTarget(i))continue;
          }
          c=this.corner[i];p=c<0?null:this.world.corners[c];
          dx=(p?p.x:this.tx[i])-this.x[i];dz=(p?p.z:this.tz[i])-this.z[i];distance=Math.hypot(dx,dz);
          if(distance<=ARRIVAL)continue;
        }
      }
      const angle=Math.atan2(dz,dx), length=Math.min(this.speed[i]*dt*(this.free?.factor(i)??1),distance);
      let ok=false;
      if(this.recovery&&(this.free||this.street.net.links[this.walkLink[i]].kind!=='crossing')){
        ok=this.recovery.move(i,waypoint,angle,distance,length);
      }else{
        if(this.recovery)this.recovery.routeChanged(i);
        if(this.detourUntil[i]>this.tick)ok=this.tryMove(i,this.detourHeading[i],length);
        if(!ok&&!this.traffic?.walkDenied(i))ok=this.tryMove(i,angle,length);
        if(!ok&&!this.traffic?.walkDenied(i)){
          const side=this.street?1:(this.id[i]%2?1:-1);
          for(const a of ANGLES){
            let turn=angle+a*side;
            if(!(ok=this.tryMove(i,turn,length))){if(this.traffic?.walkDenied(i))break;turn=angle-a*side;ok=this.tryMove(i,turn,length);}
            if(!ok&&this.traffic?.walkDenied(i))break;
            if(ok){this.detourHeading[i]=turn;this.detourUntil[i]=this.tick+Math.ceil(this.config.hz*.25);break;}
          }
        }
        if(!ok&&this.traffic?.walkDenied(i))this.detourUntil[i]=0;
      }
      if(ok){this.moved++;this.blocked[i]=0;}
      else {this.blockedSteps++;this.blockedNow++;this.blocked[i]++;this.maxStopped=Math.max(this.maxStopped,this.blocked[i]);}
    }
    this.doors?.advance();
    if(timing){timing.sample=false;timing.phase('pedestrians');}
    this.traffic?.step(dt);
    if(timing){timing.phase('vehicles');timing.endStep(this.grid.candidates,this.moved,this.blockedNow);}
  }
  stats(){
    return {tick:this.tick,clock:this.clock.snapshot(),...(this.life?{life:this.life.stats()}:{}),count:this.count,moved:this.moved,arrivals:this.arrivals,failedPlans:this.failedPlans,
      blockedNow:this.blockedNow,blockedSteps:this.blockedSteps,maxStoppedSeconds:this.maxStopped/this.config.hz,
      ...(this.street?{routeLinks:this.street.net.links.length,routeNodes:this.street.net.points.length,
        stalledTransfers:this.stalledTransfers,stalledTransferSteps:this.stalledTransferSteps,lastStalledWalker:this.lastStalledWalker}:{}),
      ...(this.traffic?{traffic:this.traffic.stats()}:{}),
      ...(this.activities?{activities:this.activities.stats()}:{}),
      ...(this.residents?{residents:this.residents.stats()}:{}),
      ...(this.recovery?{pedestrianRecovery:this.recovery.stats()}:{}),
      ...(this.free?{freeWalking:this.free.stats()}:{}),
      ...(this.elevators?{elevators:this.elevators.stats()}:{}),
      ...(this.doors?{doors:this.doors.stats()}:{}),
      ...(this.curtains?{curtains:this.curtains.stats()}:{}),
      ...(this.lighting?{lighting:this.lighting.stats()}:{}),
      ...(this.world.streetGeometry?.buildings.length?{buildings:this.street.buildingStats()}:{}),
      candidates:this.grid.candidates,hotBytes:Object.values(this.fields).reduce((a,b)=>a+b.byteLength,0)+
      this.grid.head.byteLength+this.grid.cell.byteLength+this.grid.next.byteLength+this.grid.prev.byteLength+(this.traffic?.hotBytes()??0)};
  }
  residentActivity(i){
    const id=this.id[i],r=this.residents?.people.get(id),action=this.activities?.people.get(id);
    const trip=this.elevators?.people.get(id);
    if(trip)return {activity:'elevator',phase:trip.stage};
    if(action&&action.kind!=='outdoor'&&this.activities.active.has(id))return {activity:action.kind,phase:action.phase};
    if(!this.active[i])return {activity:'idle',phase:'idle'};
    if(r?.home){
      const p=this.residents.bedSlots.get(r.home.slotId)?.position,route=this.street?.routes[i]?.at(-1);
      if(p&&route&&Math.hypot(p.x-route.x,p.z-route.z)<.01)return {activity:'home',phase:'travel'};
    }
    const link=this.street?.net.links[this.walkLink[i]];
    if(link?.kind==='yard')return {activity:'yard',phase:'moving'};
    if(link?.kind==='interior')return {activity:'indoors',phase:'moving'};
    return {activity:'outdoor',phase:'moving'};
  }
  inspectResidentRoster(){
    // A bounded compact read of current living actors, no history, traits,
    // detailed geometry or persistent subscription. Only on explicit request.
    const rows=[];
    for(let i=0;i<this.count;i++){
      const id=this.id[i],r=this.residents?.people.get(id);
      if(r&&r.lifeStatus!=='alive')continue;
      const {activity,phase}=this.residentActivity(i);
      rows.push([id,r?.firstName??'',r?.lastName??'',activity,phase,r?.sex??'']);
    }
    return {revision:this.world.definition.revision,tick:this.tick,rows};
  }
  inspectResident(id,offset=0){
    if(!Number.isInteger(offset)||offset<0||offset>MAX_POPULATION)throw Error('Invalid roster offset');
    if(id&&!this.slots.has(id))throw Error('Sim not found');
    if(!this.activities&&!this.recovery&&!this.residents)throw Error('Live activities, resident identities and pedestrian recovery are disabled');
    let data;
    if(this.activities)data=this.activities.inspect(id);
    else{
      const participants=[];
      for(const [rid,s] of this.recovery?.states??[]){
        if(!this.active[this.slots.get(rid)])continue;
        participants.push({id:rid,activity:'outdoor',phase:s.mode,building:null,partner:0});
        if(participants.length===32)break;
      }
      let selected=null;
      if(id){
        const i=this.slots.get(id);
        selected={id,activity:'outdoor',phase:'moving',building:this.street.net.links[this.walkLink[i]].building??null,partner:0,
          position:{x:this.x[i],z:this.z[i]},target:{x:this.tx[i],z:this.tz[i]},object:null,slot:null,
          remainingSeconds:null,visits:0,traits:this.residents?.traits(id)??personality(this.config.seed,id),recent:[],blockedSeconds:this.blocked[i]/this.config.hz,
          active:!!this.active[i],...(this.recovery?{navigationIntent:this.street.intents[i],movementRecovery:this.recovery.inspect(id)}:{})};
      }
      data={revision:this.world.definition.revision,tick:this.tick,count:this.count,stats:{participants:this.recovery?.states.size??0,chats:0},
        participants,selected,navigationOnly:!this.residents};
    }
    if(this.residents){
      const {participants,...roster}=this.residents.page(offset);
      data.participants=participants.map(r=>({...r,...this.residentActivity(this.slots.get(r.id))}));data.roster={...roster,stats:this.residents.stats()};
      if(data.selected){data.selected.identity=this.residents.inspect(id);data.selected.traits=this.residents.traits(id);}
    }
    if(this.recovery)data.stalls=this.recovery.longestStalls();
    if(data.selected){const i=this.slots.get(id);Object.assign(data.selected,this.residentActivity(i));if(this.life)data.selected.life=this.life.inspect(id);if(this.lighting)data.selected.lighting=this.lighting.inspect(id);if(this.free){data.selected.freeWalking=this.free.inspect(i);if(!this.residents)data.selected.traits=residentPersonality(this.config.seed,id);}}
    return data;
  }
  verify(){
    if(this.slots.size!==this.count)return false;
    const seen=new Uint8Array(this.count);let membership=0;
    for(let c=0;c<this.grid.head.length;c++){
      let prev=-1;
      for(let i=this.grid.head[c];i!==-1;i=this.grid.next[i]){
        if(i<0||i>=this.count||seen[i]||this.grid.cell[i]!==c||this.grid.prev[i]!==prev)return false;
        seen[i]=1;membership++;prev=i;
      }
    }
    if(membership!==this.count)return false;
    for(let i=0;i<this.count;i++){
      if(!this.id[i]||this.slots.get(this.id[i])!==i||!Number.isFinite(this.heading[i])||!Number.isFinite(this.speed[i])||
        this.grid.cell[i]!==this.grid.col(this.x[i])+this.grid.row(this.z[i])*this.grid.width||
        !staticClear(this.world,this.x[i],this.z[i],this.x[i],this.z[i])||
        (this.street&&!this.street.verify(i))||(this.free&&!this.free.verify(i))||
        !this.grid.clear(i,this.x[i],this.z[i],this.x[i],this.z[i],this.x,this.z,DIAMETER))return false;
    }
    return (!this.elevators||this.elevators.verify())&&(!this.life||this.life.verify())&&(!this.traffic||this.traffic.verify())&&(!this.activities||this.activities.verify())&&(!this.recovery||this.recovery.verify())&&(!this.curtains||this.curtains.verify())&&(!this.doors||this.doors.verify())&&(!this.lighting||this.lighting.verify())&&(!this.residents||this.residents.verify())&&(!this.free||this.free.advanced.verify());
  }
  digest(){
    const hash=createHash('sha256');
    hash.update(JSON.stringify([this.config,this.world.definition,this.tick,this.nextId,this.spawnState,this.arrivals,this.failedPlans]));
    for(const a of Object.values(this.fields))hash.update(Buffer.from(a.buffer,0,this.count*a.BYTES_PER_ELEMENT));
    if(this.street)hash.update(JSON.stringify(this.street.routes.slice(0,this.count)));
    if(this.traffic)hash.update(JSON.stringify(this.traffic.digest()));
    if(this.activities)hash.update(JSON.stringify(this.activities.digest()));
    if(this.recovery)hash.update(JSON.stringify(this.recovery.digest()));
    if(this.free)hash.update(JSON.stringify(this.free.digest()));
    if(this.elevators)hash.update(JSON.stringify(this.elevators.digest()));
    if(this.doors)hash.update(JSON.stringify(this.doors.digest()));
    if(this.curtains)hash.update(JSON.stringify(this.curtains.digest()));
    if(this.lighting)hash.update(JSON.stringify(this.lighting.digest()));
    if(this.residents)hash.update(JSON.stringify(this.residents.digest()));
    hash.update(JSON.stringify(this.clock.digest()));
    if(this.life)hash.update(JSON.stringify(this.life.digest()));
    return hash.digest('hex');
  }
}
