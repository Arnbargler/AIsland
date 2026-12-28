// Only V requests this read-only view. Keep the per-tick controller and
// pose snapshots independent of tracing, sorting and verbose blocker data.
import {laneSegment} from './traffic-lanes.js';

const blocker=v=>v.waitReason?{kind:v.blockerKind,id:v.blockerId,at:v.blockerAt,detail:v.blockerDetail,heldByVehicle:v.blockerLockId||null}:null;

function turnChecks(traffic,v){
  if(v.grant||!v.next)return [];
  return [v.next,...v.lane.turns.filter(t=>t!==v.next)].map(t=>{
    const check={turn:t.id,exitLane:t.to.id,blockers:[]};
    check.eligible=!traffic.grantReason(v,false,t,check);
    return check;
  });
}

// A crossing request can hide a full receiving lane. Follow that physical
// dependency even while the primary wait counter says pedestrian priority.
// Preserve actual leader, clearance and committed-turn blockers elsewhere.
function dependency(traffic,v){
  if(!v.waitReason)return null;
  if(v.waitSince&&v.next&&!v.grant&&(v.waitReason==='pedestrian'||v.waitReason==='conflict')){
    const check={blockers:[]};
    if(!traffic.exitAvailable(v,v.next,false,check)){
      if(check.entryVehicle)return traffic.byId(check.entryVehicle);
      const blocked=check.blockers.find(b=>b.kind==='vehicle');
      if(blocked)return traffic.byId(blocked.id);
    }
  }
  return v.blockerKind==='vehicle'?traffic.byId(v.blockerId):null;
}

// One downstream dependency per vehicle. Visit each waiting vehicle at most
// once. Rotate loops to the smallest ID for comparisons between snapshots.
function fleetCycles(vehicles,next){
  const done=new Set(),cycles=[];
  for(const first of vehicles){
    if(!first.stoppedTicks||done.has(first.id))continue;
    const path=[],index=new Map();
    for(let v=first;v?.stoppedTicks&&!done.has(v.id);v=next[v.slot]){
      if(index.has(v.id)){
        const ids=path.slice(index.get(v.id)),start=ids.indexOf(Math.min(...ids));
        cycles.push([...ids.slice(start),...ids.slice(0,start)]);
        break;
      }
      index.set(v.id,path.length);path.push(v.id);
    }
    for(const id of path)done.add(id);
  }
  return cycles.sort((a,b)=>b.length-a.length||a[0]-b[0]);
}

export function inspectTraffic(traffic,id,reasons){
  const k=traffic.k,hz=k.config.hz,tick=k.tick,vehicles=traffic.vehicles;
  const v=id?traffic.byId(id):null;
  if(id&&!v)throw Error('Vehicle not found in current world');
  const seconds=n=>n/hz,counts=a=>Object.fromEntries(reasons.map((r,i)=>[r,seconds(a[i])]));
  const summary=o=>{
    const peak=o.stoppedTicks>=(o.longest?.ticks??0)?o.waitCounts:o.longest.counts;
    let biggest=0,peakReason='';
    for(let i=0;i<peak.length;i++)if(peak[i]>biggest){biggest=peak[i];peakReason=reasons[i];}
    return {id:o.id,type:o.name,speed:o.speed,reason:o.waitReason,waitSeconds:seconds(o.stoppedTicks),
      peakSeconds:seconds(Math.max(o.stoppedTicks,o.longest?.ticks??0)),peakReason};
  };
  const waiting=vehicles.filter(o=>o.stoppedTicks>0).sort((a,b)=>b.stoppedTicks-a.stoppedTicks||a.id-b.id);
  const peaks=vehicles.filter(o=>o.stoppedTicks||o.longest).sort((a,b)=>Math.max(b.stoppedTicks,b.longest?.ticks??0)-Math.max(a.stoppedTicks,a.longest?.ticks??0)||a.id-b.id);
  const next=vehicles.map(o=>dependency(traffic,o)),cycles=fleetCycles(vehicles,next);
  const chain=[];
  let selected=null,terminal=null,cycleLength=0;
  if(v){
    const t=v.grant?.turn??v.next,segment=v.phase==='lane'?laneSegment(v.lane,v.s):null;
    const peak=v.longest?{seconds:seconds(v.longest.ticks),endTick:v.longest.endTick,junction:v.longest.location,
      reasons:counts(v.longest.counts),blockerChanges:v.longest.blockerChanges,pedestrianRequestSeconds:seconds(v.longest.pedRequests)}:null;
    selected={...summary(v),position:{x:v.pose.x,z:v.pose.z},phase:v.phase==='turn'?'turn':v.grant?.exiting?'rear-clearance':v.grant?'committed-approach':'lane',
      ...(v.lane.site?{driveThrough:{building:v.lane.site.building,name:v.lane.site.name,stage:v.driveStage,secondsRemaining:Math.max(0,(v.driveDue-tick)/hz)}}:{}),
      lane:v.lane.id,segment:segment?.id??null,segmentKind:segment?.kind??null,laneLength:v.lane.length,laneStation:v.s,loop:v.lane.loop,
      junction:t?.junction.id??null,turn:t?.id??null,exitLane:t?.to.id??null,
      remainingToStop:v.phase==='lane'&&!v.grant&&!v.lane.loop&&!v.lane.site?Math.max(0,v.lane.stops[v.name]-v.s):null,
      requestSeconds:v.waitSince?seconds(tick-v.waitSince):0,blocker:blocker(v),waitReasons:counts(v.waitCounts),
      blockerChanges:v.waitBlockerChanges,pedestrianRequestSeconds:seconds(v.waitPedRequests),longestCompleted:peak,
      reservedCrossings:v.grant?v.grant.turn.crossings.map(c=>c.id):[],
      alternateTurns:v.alternateTurns,lastAlternate:v.lastAlternate?{...v.lastAlternate}:null,turnChecks:turnChecks(traffic,v)};
    // Include the closing ID to distinguish a feeder from a member of the
    // loop. No arbitrary depth cutoff: each distinct ID occurs at most once.
    const seen=new Map([[v.id,0]]);
    let o=v;
    while(next[o.slot]){
      const prior=o;
      o=next[prior.slot];
      const link=summary(o);
      if(prior.blockerKind!=='vehicle'||prior.blockerId!==o.id)link.viaExit=prior.next.to.id;
      chain.push(link);
      if(seen.has(o.id)){cycleLength=chain.length-seen.get(o.id);break;}
      seen.set(o.id,chain.length);
    }
    if(!cycleLength)terminal={id:o.id,type:o.name,reason:o.waitReason,blocker:blocker(o)};
  }
  return {tick,revision:k.world.definition.revision,total:vehicles.length,waitingCount:waiting.length,
    waiting:waiting.slice(0,20).map(summary),longest:peaks.slice(0,5).map(summary),selected,chain,
    cycle:cycleLength>0,cycleLength,chainTruncated:false,cycles,terminal,alternateTurns:traffic.statsData.alternateTurns};
}
