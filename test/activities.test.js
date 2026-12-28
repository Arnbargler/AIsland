import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {personality} from '../src/server/activities.js';
import {parseOptions} from '../src/server/index.js';
const config={...DEFAULT_CONFIG,layout:'streets',shops:6,cars:16,buses:4,activities:true};
test('live activity mode explicit; legacy configs and CLI opt-in preserved',()=>{
  assert.equal(validateConfig({...DEFAULT_CONFIG}).activities,undefined);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,activities:true}),/require test shops/);
  assert.throws(()=>validateConfig({...config,activities:1}),/require test shops/);
  assert.equal(parseOptions(['--layout=streets','--shops=6','--activities=1'],{}).config.activities,true);
  assert.equal(parseOptions(['--layout=streets','--shops=6'],{}).config.activities,undefined);
  assert.throws(()=>parseOptions(['--activities=2'],{}),/0 or 1/);
  assert.deepEqual(personality(42,100),personality(42,100));
  assert.notDeepEqual(personality(42,100),personality(42,101));
});
test('anonymous shop visits staff neighbouring checkouts before choosing shoppers',()=>{
  const k=new Kernel({...config,count:6,cars:0,buses:0});
  assert.equal(k.street.initialVisits,6);
  const workers=[...k.activities.people.values()].filter(r=>r.kind==='work');
  assert.equal(workers.length,6);
  assert.equal(new Set(workers.map(r=>r.venue)).size,6);
  assert.ok(workers.every(r=>r.phase==='travel'&&r.slot.role==='work'));
  assert.ok(k.verify());
});
test('mixed 1k walkers, 20 vehicles, six stores: independent browsing, social visits and departures',()=>{
  const k=new Kernel(config);
  assert.equal(k.stats().buildings.initialVisits,30);
  for(let t=0;t<10800;t++){
    k.step();if(t%120===0)assert.ok(k.verify(),'clearance at tick '+k.tick);
  }
  const s=k.stats().activities;
  assert.ok(k.verify());assert.equal(s.working,6);
  assert.ok(s.browses>40&&s.wanders>0&&s.clerkChats>0&&s.shopperChats>0&&s.departures>10,JSON.stringify(s));
  assert.equal(s.planFailures,0);assert.equal(k.failedPlans,0);
  assert.ok(s.stationary>0&&s.stationary+s.traveling===s.participants);
  assert.ok(s.chats===s.clerkChats+s.shopperChats);
  const before=k.digest(),list=k.activities.inspect(0);
  assert.ok(list.participants.length<=32);assert.ok(list.selected===null);
  const clerk=[...k.activities.active].map(id=>k.activities.people.get(id)).find(r=>r.kind==='work');
  const detail=k.activities.inspect(clerk.id).selected;
  assert.equal(detail.active,false);assert.equal(detail.phase,'using');assert.ok(detail.slot);
  assert.ok(detail.recent.length<=10);assert.equal(k.digest(),before,'inspection is read-only');
  const i=k.slots.get(clerk.id),p=[k.x[i],k.z[i]];
  for(let t=0;t<120;t++)k.step();
  assert.deepEqual([k.x[i],k.z[i]],p,'stationary clerk is not moved by walking controller');
  assert.ok(k.verify());
  // Interrupt a real paired encounter. Removing a clerk must not strand
  // their customer in a passive conversation or leave a stale slot claim.
  let chattingClerk;
  for(let t=0;t<3600&&!chattingClerk;t++){
    chattingClerk=[...k.activities.active].map(id=>k.activities.people.get(id)).find(r=>r.kind==='work'&&r.partner);
    if(!chattingClerk)k.step();
  }
  assert.ok(chattingClerk);
  const customer=k.activities.people.get(chattingClerk.partner),workerClaim=chattingClerk.slot.id;
  assert.ok(k.remove(chattingClerk.id));assert.equal(customer.partner,0);
  assert.equal(customer.due,k.tick+1);assert.equal(k.activities.claims.has(workerClaim),false);
  k.step();assert.ok(k.verify());assert.ok(k.active[k.slots.get(customer.id)]);
});
test('event-driven activity replay is deterministic; identity removal releases claims and timers',()=>{
  const c={...config,count:100,cars:0,buses:0,shops:2},a=new Kernel(c),b=new Kernel(c);
  for(let t=0;t<7200;t++){a.step();b.step();if(t%300===0){assert.ok(a.verify());assert.ok(b.verify());}}
  assert.equal(a.digest(),b.digest());assert.ok(a.stats().activities.completed>0);
  const using=[...a.activities.active].map(id=>a.activities.people.get(id)).find(r=>r.phase==='using'&&r.kind==='browse'&&r.due)
    ??[...a.activities.active].map(id=>a.activities.people.get(id)).find(r=>r.phase==='using');
  assert.ok(using);const slot=using.slot.id,deadline=using.due,id=using.id;
  assert.equal(a.activities.claims.get(slot),id);assert.ok(a.remove(id));
  assert.equal(a.activities.claims.has(slot),false);assert.equal(a.activities.events.get(deadline)?.has(id)??false,false);
  assert.throws(()=>a.activities.inspect(id),/not found/);assert.ok(a.verify());
  for(let t=0;t<600;t++)a.step();
  assert.ok(a.verify());
});
test('a live use position cannot be claimed by two Sims; release does not bypass physical occupancy',()=>{
  const k=new Kernel({...config,count:30,shops:1,cars:0,buses:0});
  const a=k.activities,v=[...a.venues.values()][0],s=v.slots.find(s=>s.role==='browse'&&!a.claims.has(s.id)&&!s.conflicts.some(id=>a.claims.has(id)));
  assert.ok(s);
  const candidates=Array.from({length:k.count},(_,i)=>i).filter(i=>!a.active.has(k.id[i]));
  const [i,j]=candidates,r=a.record(k.id[i]),other=a.record(k.id[j]);a.join(r,v);
  // Controlled initial fixture on the existing safe corridor, not a runtime
  // reposition or recovery. The actor must still walk to the actual slot.
  const link=k.street.net.links[s.link],p=[link.a,link.b].map(n=>k.street.net.points[n]).sort((a,b)=>Math.hypot(b.x-s.position.x,b.z-s.position.z)-Math.hypot(a.x-s.position.x,a.z-s.position.z))[0];
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=s.link;k.grid.move(i,p.x,p.z);
  assert.ok(a.travel(i,r,s,'browse'));assert.equal(a.travel(j,other,s,'browse'),false);assert.equal(a.claims.get(s.id),r.id);assert.ok(k.verify());
  // Actually move into the claimed slot, then cancel/remove; never force a pose.
  for(let t=0;t<600&&r.phase==='travel';t++)k.step();
  assert.equal(r.phase,'using');assert.equal(k.active[k.slots.get(r.id)],0);
  const idx=k.slots.get(r.id);
  a.release(r);assert.equal(a.available(k.slots.get(other.id),s),false,'physical presence remains after release');
  // Restore the claim before verifying. Intent cancellation via explicit
  // target retains physical occupancy but clears ownership and deadline.
  r.slot=s;a.claims.set(s.id,r.id);
  const exit=v.exits[0];assert.ok(k.setTarget(r.id,exit.x,exit.z));
  assert.equal(a.claims.has(s.id),false);assert.equal(k.active[idx],1);assert.ok(k.verify());
});
test('Roast King cafe seats are exclusive timed shop activities with real walking arrivals',()=>{
  const k=new Kernel({...config,count:12,shops:3,cars:0,buses:0}),a=k.activities;
  const b=k.world.streetGeometry.buildings.find(b=>b.recipe==='roast-king-v1'),v=a.venues.get(b.id);
  const seats=v.slots.filter(s=>s.role==='sit');
  assert.equal(seats.length,4);
  const i=0,id=k.id[i],r=a.record(id);
  for(let j=0;j<k.count;j++){a.cancel(k.id[j]);k.active[j]=0;}
  const s=seats[0],l=k.street.net.links[s.link],p=k.street.net.points[l.a];
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=s.link;k.grid.move(i,p.x,p.z);
  a.join(r,v);assert.ok(a.travel(i,r,s,'sit'));assert.equal(a.travel(1,a.record(k.id[1]),s,'sit'),false);
  for(let t=0;t<1800&&r.phase==='travel';t++)k.step();
  assert.equal(r.phase,'using');assert.equal(r.kind,'sit');assert.equal(k.active[i],0);
  assert.equal(a.stats().sits,1);assert.equal(a.claims.get(s.id),id);assert.ok(k.verify());
  const due=r.due;assert.ok(due-k.tick>=12*k.config.hz);
  while(k.tick<due)k.step();
  assert.ok(r.history.some(h=>h.action==='finished sit'));
  assert.ok(k.verify());
});
