import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {transformPoint} from '../src/shared/buildings.js';
import {MEMORY_POLICY} from '../src/server/navigation-memory.js';
const config={...DEFAULT_CONFIG,layout:'streets',count:2,cars:0,buses:0,shops:2,activities:true,pedestrianRecovery:true};
const place=(k,i,link,p)=>{
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=link;k.grid.move(i,p.x,p.z);
};
function step(k){
  k.step();
  for(let i=0;i<k.count;i++)assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
  if(k.tick%60===0)assert.ok(k.verify(),'invalid at '+k.tick);
}
function shop(){
  const k=new Kernel(config),b=k.world.streetGeometry.buildings.find(b=>b.recipe==='bakery-v1'),a=k.activities,v=a.venues.get(b.id);
  for(let i=0;i<2;i++)a.cancel(k.id[i]);
  return {k,b,a,v,n:k.street.net};
}
test('a rotated doorway measures passing space and remembers only the obstructed stretch',()=>{
  const k=new Kernel({...config,activities:false,shops:0,mediumShops:1,size:500,curvedRoads:true,irregularRoads:true});
  const b=k.world.streetGeometry.buildings[0],n=k.street.net,m=k.recovery.memory;
  const door=n.links.findIndex(l=>l.building===b.id&&l.kind==='doorway'),point=(x,z)=>transformPoint(b,x,z);
  assert.ok(Math.abs(b.front.x)>.1&&Math.abs(b.front.z)>.1);
  const block=point(.15,0);
  place(k,0,door,point(.15,.9));place(k,1,door,block);k.active[1]=0;
  const o=m.observe(0,Math.atan2(-b.front.z,-b.front.x),1.5);
  // Two walkers need 70 cm between their centres. Only 60 cm is available
  // on the clearer side, even though a world-axis slice looks wider.
  assert.equal(o.blocker,k.id[1]);assert.ok(o.narrow&&o.stationary);
  o.attempts++;
  const avoid=m.avoidance(k.id[0]);
  assert.ok(avoid(door,point(.4,1.1),point(.4,-.9)));
  assert.ok(!avoid(door,point(.4,1.1),point(.4,.65)));
  assert.ok(!avoid(door,point(.4,.3),point(.4,1.1)));
});
test('actual clerk at work blocks narrow worker aisle; casual shopper backs up twice then browses another object',()=>{
  const {k,b,a,v}=shop(),worker=v.slots.find(s=>s.role==='work'),link=worker.link;
  const start=transformPoint(b,-2.58,-6.05),goal=transformPoint(b,-2.58,-3.9);
  place(k,0,link,start);place(k,1,link,worker.position);
  const clerk=a.record(k.id[1]);assert.ok(a.travel(1,clerk,worker,'work'));
  k.street.assign(0,[{link,x:goal.x,z:goal.z}],'roam');assert.ok(k.verify());
  const id=k.id[0],clerkId=k.id[1];let changed=false;
  for(let t=0;t<2400;t++){
    step(k);assert.equal(k.x[1],worker.position.x);assert.equal(k.z[1],worker.position.z);
    assert.equal(a.claims.get(worker.id),clerkId);
    if(k.recovery.stats().destinationsReconsidered){changed=true;break;}
  }
  assert.ok(changed);const s=k.recovery.stats(),selected=k.inspectResident(id).selected;
  assert.ok(s.retreatCompleted>=2);assert.ok(s.narrowPassages>=2);assert.equal(s.routeChanges,0);
  assert.equal(selected.movementRecovery.memory.lastDecision.action,'New destination');
  assert.ok(selected.movementRecovery.memory.obstructions.some(o=>o.blocker===clerkId&&o.stationary&&o.confirmed&&o.reason.includes('clearance')));
  assert.notDeepEqual(selected.target,goal);assert.equal(selected.activity,'browse');
  assert.equal(a.counters.completed,0);assert.equal(k.arrivals,1); // only the real clerk arrival
  const slot=a.people.get(id).slot;assert.equal(a.claims.get(slot.id),id);
  for(let t=0;t<1200&&a.people.get(id).phase==='travel';t++)step(k);
  assert.ok(a.counters.browses>0,'shopper reached actual new object');assert.ok(k.verify());
  const digest=k.digest();k.inspectResident(id);k.recovery.stats();assert.equal(k.digest(),digest,'inspection is read-only');
  assert.ok(k.remove(clerkId));assert.ok(!k.recovery.memory.inspect(id).obstructions.some(o=>o.blocker===clerkId));
  assert.ok(k.remove(id));assert.ok(!k.recovery.memory.people.has(id));
});
test('blocked optional furniture claim is retained through retreats and released only on deliberate new action',()=>{
  const {k,b,a,v,n}=shop(),link=n.links.findIndex(l=>l.id===b.id+':aisle:mid-a:display');
  const start=transformPoint(b,.95,-2.32),block=transformPoint(b,-.35,-2.32),slot=v.slots.find(s=>s.role==='browse'&&s.furniture.endsWith(':rolls'));
  place(k,0,link,start);place(k,1,link,block);k.street.assign(1,[{link,x:block.x,z:block.z}]);k.active[1]=0;
  const id=k.id[0],r=a.record(id);a.join(r,v);assert.ok(a.travel(0,r,slot,'browse'));assert.ok(k.verify());
  for(let t=0;t<2400&&!k.recovery.stats().destinationsReconsidered;t++){
    assert.equal(a.claims.get(slot.id),id);assert.equal(r.slot,slot);assert.equal(k.arrivals,0);step(k);
  }
  assert.equal(k.recovery.stats().destinationsReconsidered,1);assert.ok(k.recovery.stats().retreatCompleted>=2);
  assert.equal(a.claims.has(slot.id),false);assert.ok(r.slot&&r.slot!==slot);assert.equal(a.claims.get(r.slot.id),id);
  assert.ok(k.recovery.memory.avoidsGoal(id,slot.id,slot.position.x,slot.position.z));
  assert.equal(a.counters.completed,0);assert.equal(k.arrivals,0);assert.ok(k.verify());
  // Advancing the blocker in a physical straight motion invalidates its
  // observation without invalidating the deliberately cancelled goal memory.
  const m=k.recovery.memory,kid=k.id[1],old=m.inspect(id).obstructions.find(o=>o.blocker===kid);assert.ok(old);
  const moved=transformPoint(b,-1.35,-2.32);assert.ok(k.setTarget(kid,moved.x,moved.z));
  // Check as the blocker clears the recorded point. Its next independent
  // browse can bring it straight back into this same bakery aisle.
  const travelled=()=>Math.hypot(k.x[1]-block.x,k.z[1]-block.z);
  for(let t=0;t<100&&travelled()<MEMORY_POLICY.moveInvalidates;t++)step(k);
  assert.ok(travelled()>=MEMORY_POLICY.moveInvalidates);
  assert.ok(!m.inspect(id).obstructions.some(o=>o.blocker===kid));
  assert.ok(m.avoidsGoal(id,slot.id,slot.position.x,slot.position.z));
  // Test expiration independently of any further activity choices.
  const expiry=m.people.get(id).goals[0].until,now=k.tick;k.tick=expiry;
  assert.equal(m.avoidsGoal(id,slot.id,slot.position.x,slot.position.z),false);k.tick=now;
});
test('blocked sidewalk has a real alternate route; required destination and clearance are preserved',()=>{
  const k=new Kernel({...config,shops:0,activities:false,count:4}),n=k.street.net,link=n.links.findIndex(l=>l.kind==='sidewalk'&&l.length>18&&l.id.startsWith('r-1-1-x:')),l=n.links[link],a=n.points[l.a],b=n.points[l.b];
  const pos=(d,s=0)=>({x:a.x+(b.x-a.x)*d/l.length-(b.z-a.z)*s/l.length,z:a.z+(b.z-a.z)*d/l.length+(b.x-a.x)*s/l.length});
  const target=pos(l.length-1);place(k,0,link,pos(2));
  for(let i=1;i<=3;i++){const p=pos(l.length*.5,(i-2)*.74);place(k,i,link,p);k.street.assign(i,[{link,x:p.x,z:p.z}]);k.active[i]=0;}
  assert.ok(k.setTarget(k.id[0],target.x,target.z));assert.ok(k.verify());
  let rerouted=false,arrived=false;
  for(let t=0;t<18000;t++){
    step(k);
    if(k.recovery.stats().routeChanges&&!rerouted){rerouted=true;assert.ok(k.street.routes[0].some(p=>p.link!==link));}
    if(Math.hypot(k.x[0]-target.x,k.z[0]-target.z)<.08){arrived=true;break;}
    assert.equal(k.tx[0],target.x);assert.equal(k.tz[0],target.z);
  }
  assert.ok(rerouted);assert.ok(arrived,'required goal actually reached');assert.equal(k.recovery.stats().destinationsReconsidered,0);assert.ok(k.verify());
  assert.equal(k.inspectResident(k.id[0]).navigationOnly,true);
});
test('explicit destination at a blocked dead-end is never abandoned, and a memory is private to one stable ID',()=>{
  const {k,b,a,v}=shop(),worker=v.slots.find(s=>s.role==='work'),link=worker.link;
  const start=transformPoint(b,-2.58,-6.05),goal=transformPoint(b,-2.58,-3.9);
  place(k,0,link,start);place(k,1,link,worker.position);
  const clerk=a.record(k.id[1]);assert.ok(a.travel(1,clerk,worker,'work'));assert.ok(k.setTarget(k.id[0],goal.x,goal.z));
  const id=k.id[0];for(let t=0;t<1800;t++){step(k);assert.equal(k.tx[0],goal.x);assert.equal(k.tz[0],goal.z);}
  const s=k.recovery.stats(),m=k.recovery.memory;assert.ok(s.routeUnavailable>0);assert.equal(s.destinationsReconsidered,0);
  assert.ok(m.inspect(id).obstructions.length);assert.equal(m.avoidance(k.id[1]),null);
  assert.equal(m.inspect(id).lastDecision.action,'Retaining destination');
  assert.ok(m.people.get(id).obstructions.length<=MEMORY_POLICY.maxObstructions);assert.ok(k.verify());
});
test('a shopper trying to exit a blocked doorway retains the exit intention and is never marked departed',()=>{
  const {k,b,a,v,n}=shop(),door=n.links.findIndex(l=>l.id===b.id+':doorway'),inside=n.links.findIndex(l=>l.id===b.id+':aisle:mid-a:mid-b');
  const start=transformPoint(b,b.navigation.doorX,-3.2),block=transformPoint(b,b.navigation.doorX,-.05);
  place(k,0,inside,start);place(k,1,door,block);
  k.street.assign(1,[{link:door,x:block.x,z:block.z}]);k.active[1]=0;
  const id=k.id[0],r=a.record(id);a.join(r,v);assert.ok(a.leave(0,r,v));const target={x:k.tx[0],z:k.tz[0]};
  for(let t=0;t<1800;t++){
    step(k);assert.equal(r.kind,'leave');assert.equal(r.phase,'travel');assert.equal(k.tx[0],target.x);assert.equal(k.tz[0],target.z);
    assert.equal(a.counters.departures,0);
  }
  assert.ok(k.recovery.stats().routeAttempts>0);assert.equal(k.recovery.stats().destinationsReconsidered,0);assert.ok(k.verify());
});
