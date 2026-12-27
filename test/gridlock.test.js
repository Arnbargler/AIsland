import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {lanePose} from '../src/server/traffic-lanes.js';
import {vehicleBody} from '../src/shared/mobility.js';

// Three ordinary bends bring traffic back to the same tee. The west arm
// is both the feeder's approach and the only way out of the packed square.
function packedSquare(){
  const nodes=[{id:'tee',x:0,z:0},{id:'east',x:50,z:0},{id:'corner',x:50,z:50},
    {id:'south',x:0,z:50},{id:'west',x:-50,z:0}];
  const edges=[['tee','east'],['east','corner'],['corner','south'],['south','tee'],['west','tee']]
    .map(([a,b])=>({id:a+'-'+b,a,b}));
  const world={schemaVersion:2,id:'gridlock',revision:1,seed:42,bounds:{minX:-100,maxX:100,minZ:-100,maxZ:100},
    terrain:{type:'flat',y:0},obstacles:[],streets:{profile:'main-street-v2',nodes,edges,lots:[]}};
  const k=new Kernel({...DEFAULT_CONFIG,count:1,size:200,cars:27,buses:1,layout:'streets',freeWalking:true,trafficDistribution:'distributed'},world);
  const t=k.traffic,head=t.vehicles[0],feeder=t.vehicles.at(-1),tail=t.vehicles.at(-2);
  const turn=(a,b)=>t.turns.find(p=>p.id==='tee:turn:'+a+':'+b);
  const ring=turn(1,0),escape=turn(1,2),entry=turn(2,0);
  assert.equal(ring.from,ring.to);
  assert.equal(entry.to,ring.to);
  for(const v of t.vehicles){
    v.lane.occupants.delete(v.slot);
    v.next=v===feeder?entry:ring;
    v.lane=v.next.from;v.lane.occupants.add(v.slot);
    const ahead=t.vehicles[v.slot-1];
    v.s=v===head||v===feeder?v.lane.stops[v.name]:ahead.s-ahead.profile.rear-1.4-v.profile.front;
    v.pose=lanePose(v.lane,v.s);v.body=vehicleBody(v.pose,v.profile);
    t.grid.move(v.slot,v.pose.x,v.pose.z);
  }
  // This one pedestrian masks the feeder's full exit and prevents the
  // lead bus taking the empty westbound lane. No mocked grant or movement.
  const crossing=t.crossings.find(c=>c.id==='tee-cross-2'),link=t.walkCross.indexOf(crossing.i);
  const n=k.street.net,l=n.links[link],a=n.points[l.a],b=n.points[l.b];
  k.x[0]=k.prevX[0]=(a.x+b.x)/2;k.z[0]=k.prevZ[0]=(a.z+b.z)/2;
  k.walkLink[0]=link;k.grid.move(0,k.x[0],k.z[0]);k.free.refresh(0);
  assert.ok(k.setTarget(k.id[0],a.x,a.z));k.active[0]=0;
  assert.ok(k.verify());
  for(let i=0;i<60;i++)k.step();
  assert.equal(t.stats().waiting,28);assert.equal(t.statsData.grants,0);assert.ok(k.verify());
  return {k,t,head,tail,feeder,entry,ring,escape,crossing};
}

test('a pedestrian can mask a full exit and a 27-vehicle cycle behind it',()=>{
  const {k,t,head,tail,feeder,entry,escape,crossing}=packedSquare();
  const before=k.digest(),info=t.inspect(feeder.id),v=info.selected;
  assert.equal(v.reason,'pedestrian');
  assert.equal(v.blocker.id,k.id[0]);
  const [intended,other]=v.turnChecks;
  assert.equal(intended.turn,entry.id);
  assert.equal(intended.eligible,false);
  assert.ok(intended.blockers.some(b=>b.detail==='crossing-occupied'&&b.id===k.id[0]&&b.at===crossing.id));
  assert.ok(intended.blockers.some(b=>b.detail==='exit-occupied'&&b.id===tail.id));
  assert.ok(Math.abs(intended.availableMeters-(tail.s-tail.profile.rear))<1e-6);
  assert.ok(Math.abs(intended.requiredMeters-5.9)<1e-6);
  assert.equal(other.eligible,false);
  const queue=t.vehicles.slice(0,-1).reverse().map(o=>o.id);
  assert.deepEqual(info.chain.map(o=>o.id),[...queue,tail.id]);
  assert.equal(info.chain[0].viaExit,entry.to.id);
  assert.equal(info.chain[1].viaExit,undefined);
  assert.equal(info.chainTruncated,false);assert.equal(info.cycle,true);
  assert.equal(info.cycleLength,queue.length);assert.equal(info.terminal,null);
  const fleet=t.inspect();
  assert.equal(fleet.cycles.length,1);
  assert.equal(fleet.cycles[0].length,queue.length);
  assert.deepEqual(new Set(fleet.cycles[0]),new Set(queue));
  const bus=t.inspect(head.id).selected;
  assert.equal(bus.reason,'exit');
  assert.ok(Math.abs(bus.turnChecks[0].requiredMeters-6.75)<1e-6);
  // Both rear bumpers intrude on the space a bus needs. The nearest
  // controls admission even though the other car entered the lane first.
  const occupied=bus.turnChecks[0].blockers.filter(b=>b.detail==='exit-occupied');
  assert.deepEqual(new Set(occupied.map(b=>b.id)),new Set(queue.slice(0,2)));
  assert.equal(bus.blocker.id,tail.id);
  assert.equal(bus.turnChecks[1].turn,escape.id);
  assert.ok(bus.turnChecks[1].blockers.some(b=>b.id===k.id[0]));
  assert.equal(k.digest(),before,'inspection must leave the simulation unchanged');
});

test('the lead bus can take a safe alternative only after the crossing clears',()=>{
  const {k,t,head,feeder,tail,ring,escape,crossing}=packedSquare();
  const random=t.randomState;
  assert.equal(head.next,ring);
  assert.equal(t.stats().alternateTurns,0);
  assert.equal(t.stats().lastTurnSecondsAgo,null);
  k.active[0]=1;
  for(let i=0;i<600&&!head.grant;i++){
    k.step();
    if(t.crossOccupied(crossing)){
      assert.equal(head.grant,null);assert.equal(head.next,ring);
    }
  }
  assert.equal(head.grant?.turn,escape);
  assert.equal(t.randomState,random,'retrying the blocked turn must not redraw the fleet route RNG');
  assert.equal(t.crossOccupied(crossing),false);assert.ok(crossing.locks.has(head.slot));
  const info=t.inspect(head.id);
  assert.deepEqual(info.cycles,[]);assert.equal(info.alternateTurns,1);
  assert.equal(info.selected.alternateTurns,1);
  assert.deepEqual(info.selected.lastAlternate,{tick:k.tick,from:ring.id,to:escape.id});
  assert.deepEqual(info.selected.turnChecks,[]);
  // The bus's new reservation conflicts with the feeder's original turn.
  // The tail of the queue has not physically cleared that exit either.
  const released=t.inspect(feeder.id),{blockers}=released.selected.turnChecks[0];
  assert.equal(released.cycle,false);assert.equal(released.terminal.id,head.id);
  assert.ok(blockers.some(b=>b.detail==='conflicting-turn'&&b.id===head.id));
  assert.ok(blockers.some(b=>b.detail==='exit-occupied'&&b.id===tail.id));
  for(let i=0;i<900&&head.grant;i++){
    assert.equal(head.grant.turn,escape);
    k.step();if(k.tick%30===0)assert.ok(k.verify());
  }
  assert.equal(head.grant,null);assert.equal(head.lane,escape.to);
  assert.ok(!crossing.locks.has(head.slot));
  assert.ok(t.stats().turnsCompleted>0);assert.ok(k.verify());
  assert.ok(t.stats().lastTurnSecondsAgo>0);
  assert.equal(t.stats().collisionStops,0);
});
