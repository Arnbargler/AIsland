import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {parseOptions} from '../src/server/index.js';
import {transformPoint} from '../src/shared/buildings.js';
import {inRect} from '../src/shared/mobility.js';
import {DecisionScheduler} from '../src/server/decision-scheduler.js';

const config={...DEFAULT_CONFIG,layout:'streets',count:2,cars:0,buses:0,pedestrianRecovery:true};
const place=(k,i,link,p)=>{
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=link;k.grid.move(i,p.x,p.z);
};
const dist=(k,i,p)=>Math.hypot(k.x[i]-p.x,k.z[i]-p.z);
function safeStep(k){
  k.step();
  for(let i=0;i<k.count;i++)assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
  if(k.tick%60===0)assert.ok(k.verify(),'invalid at '+k.tick);
}
test('optional pedestrian recovery is validated; legacy is unchanged and no admission limit is added',()=>{
  assert.deepEqual(validateConfig({...config,pedestrianRecovery:false}),validateConfig({...config,pedestrianRecovery:undefined}));
  assert.equal(parseOptions(['--layout=streets','--pedestrian-recovery=1'],{}).config.pedestrianRecovery,true);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,pedestrianRecovery:true}),/requires streets/);
  assert.throws(()=>validateConfig({...config,pedestrianRecovery:1}),/boolean/);
  assert.throws(()=>parseOptions(['--pedestrian-recovery=2'],{}),/0 or 1/);
  const a=new Kernel({...config,pedestrianRecovery:false}),b=new Kernel({...config,pedestrianRecovery:undefined});
  for(let i=0;i<300;i++){a.step();b.step();}assert.equal(a.digest(),b.digest());
});
test('look-ahead steers two opposing walkers safely around each other on a sidewalk and shop aisle',()=>{
  for(const indoor of [false,true]){
    const k=new Kernel({...config,shops:indoor?1:0}),n=k.street.net,b=k.world.streetGeometry.buildings[0];
    const link=indoor?n.links.findIndex(l=>l.building===b.id&&l.kind==='interior'&&l.length>2):n.links.findIndex(l=>l.kind==='sidewalk'&&l.length>8);
    const l=n.links[link],a=n.points[l.a],q=n.points[l.b],pos=t=>({x:a.x+(q.x-a.x)*t,z:a.z+(q.z-a.z)*t});
    const targets=[pos(.9),pos(.1)],done=[false,false];
    for(let i=0;i<2;i++)place(k,i,link,pos(i?.85:.15));
    for(let i=0;i<2;i++)assert.ok(k.setTarget(k.id[i],targets[i].x,targets[i].z));
    for(let t=0;t<1800&&!done.every(Boolean);t++){
      safeStep(k);
      for(let i=0;i<2;i++)if(!done[i]&&dist(k,i,targets[i])<.08){done[i]=true;k.active[i]=0;}
    }
    assert.deepEqual(done,[true,true]);assert.ok(k.recovery.stats().steers>0);assert.ok(k.verify());
  }
});
test('a physically occupied doorway triggers bounded retreat without changing the requested goal or faking arrival',()=>{
  const k=new Kernel({...config,shops:1}),b=k.world.streetGeometry.buildings[0],n=k.street.net;
  const door=n.links.findIndex(l=>l.id===b.id+':doorway'),approach=n.links.findIndex(l=>l.id===b.lot+':approach');
  const start=b.navigation.outside,block=transformPoint(b,b.navigation.doorX,-.05),target=transformPoint(b,b.navigation.doorX,-5.6);
  place(k,0,approach,start);place(k,1,door,block);
  assert.ok(k.setTarget(k.id[0],target.x,target.z));assert.ok(k.setTarget(k.id[1],b.navigation.back.x,b.navigation.back.z));k.active[1]=0;
  for(let t=0;t<900;t++){
    safeStep(k);
    assert.equal(k.tx[0],target.x);assert.equal(k.tz[0],target.z);assert.equal(k.arrivals,0);
    assert.equal(k.x[1],block.x);assert.equal(k.z[1],block.z);
  }
  assert.ok(k.recovery.stats().retreats>0,JSON.stringify(k.recovery.stats()));
  assert.ok(k.recovery.stats().retreatCompleted>0);
  assert.equal(k.stats().buildings.entries,0);
  // Once the real obstruction moves, the original goal is still actionable.
  k.active[1]=1;
  for(let t=0;t<2400&&dist(k,0,target)>.12;t++){
    safeStep(k);
    if(dist(k,1,b.navigation.back)<.08)k.active[1]=0;
  }
  assert.ok(k.stats().buildings.entries>=1);assert.ok(k.verify());
  const id=k.id[0];assert.ok(k.remove(id));assert.ok(!k.recovery.states.has(id));assert.ok(k.verify());
});
test('a traveling shopper retains its exact furniture claim throughout physical retreats',()=>{
  const k=new Kernel({...config,shops:1,activities:true}),b=k.world.streetGeometry.buildings[0],n=k.street.net,a=k.activities;
  for(let i=0;i<2;i++)a.cancel(k.id[i]);
  const door=n.links.findIndex(l=>l.id===b.id+':doorway'),approach=n.links.findIndex(l=>l.id===b.lot+':approach');
  place(k,0,approach,b.navigation.outside);place(k,1,door,transformPoint(b,b.navigation.doorX,-.05));
  assert.ok(k.setTarget(k.id[1],b.navigation.back.x,b.navigation.back.z));k.active[1]=0;
  const v=a.venues.get(b.id),r=a.record(k.id[0]),slot=v.slots.find(s=>s.role==='browse');
  a.join(r,v);assert.ok(a.travel(0,r,slot,'browse'));assert.ok(k.verify());
  for(let t=0;t<900;t++){
    safeStep(k);
    assert.equal(a.claims.get(slot.id),r.id);assert.equal(r.slot,slot);assert.equal(r.phase,'travel');
    assert.equal(k.tx[0],slot.position.x);assert.equal(k.tz[0],slot.position.z);assert.equal(k.arrivals,0);
  }
  assert.ok(k.recovery.stats().retreatCompleted>0);
  assert.ok(k.verify());assert.equal(a.inspect(r.id).selected.movementRecovery.mode,k.recovery.inspect(r.id).mode);
});
test('dense bidirectional sidewalk procession preserves clearance, uses bounded steering and makes progress',()=>{
  const k=new Kernel({...config,count:16}),n=k.street.net;
  const link=n.links.findIndex(l=>l.kind==='sidewalk'&&l.length>=18),l=n.links[link],a=n.points[l.a],b=n.points[l.b];
  const pos=(s,side=0)=>({x:a.x+(b.x-a.x)*s/l.length-(b.z-a.z)*side/l.length,z:a.z+(b.z-a.z)*s/l.length+(b.x-a.x)*side/l.length});
  const goals=[],passed=new Set();
  for(let i=0;i<16;i++){
    const s=i<8?1+i*.84:l.length-1-(i-8)*.84;
    place(k,i,link,pos(s));
    goals.push(i<8?pos(l.length-1-(i%8)*.84,.40):pos(1+(i%8)*.84,-.40));
  }
  for(let i=0;i<16;i++)assert.ok(k.setTarget(k.id[i],goals[i].x,goals[i].z));
  assert.ok(k.verify());
  const mid=pos(l.length/2),dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
  for(let t=0;t<3600;t++){
    const before=k.recovery.counters.decisions;safeStep(k);
    assert.ok(k.recovery.counters.decisions-before<=k.recovery.budget);
    for(let i=0;i<16;i++)if((k.x[i]-mid.x)*dx+(k.z[i]-mid.z)*dz>0?i<8:i>=8)passed.add(i);
  }
  assert.ok(passed.size>=12,'passed '+passed.size);assert.ok(k.verify());
});
// Shorter bakery forecourt fits three waiting shoppers, Willow fits six.
for(const [recipe,perSide,firstExit] of [['bakery-v1',3,1.2],['willow-foods-v1',6,1.6]])
test(`${2*perSide} opposing shoppers pass through ${recipe} and reach separate destinations`,()=>{
  for(const enabled of [false,true]){
    const count=2*perSide,k=new Kernel({...config,count,shops:4,pedestrianRecovery:enabled}),n=k.street.net;
    const b=k.world.streetGeometry.buildings.find(b=>b.recipe===recipe),x=b.navigation.doorX;
    const goals=[],crossed=new Set(),arrived=new Set();
    for(let i=0;i<count;i++){
      const p=transformPoint(b,x,.8+(i-perSide)*.9);
      const link=n.links.findIndex(l=>(l.building===b.id||l.id===b.lot+':approach')&&inRect(l.safe,p.x,p.z));
      assert.ok(link>=0);place(k,i,link,p);
      goals.push(i<perSide?transformPoint(b,x+.4,firstExit+i*.84):transformPoint(b,x-.4,-7.24+(i-perSide)*.84));
    }
    for(let i=0;i<count;i++)assert.ok(k.setTarget(k.id[i],goals[i].x,goals[i].z));
    assert.ok(k.verify());
    for(let t=0;t<3600&&arrived.size<count;t++){
      safeStep(k);
      for(let i=0;i<count;i++){
        const d=(k.x[i]-b.origin.x)*b.front.x+(k.z[i]-b.origin.z)*b.front.z;
        if(i<perSide?d>.08:d<-.08)crossed.add(i);
        if(!arrived.has(i)&&dist(k,i,goals[i])<.08){arrived.add(i);k.active[i]=0;}
      }
    }
    assert.equal(crossed.size,count);assert.equal(arrived.size,count);assert.ok(k.verify());
    assert.ok(k.stats().maxStoppedSeconds<2);
  }
});
test('opposing streams can pass around the bend just inside Maple Table without backing out',()=>{
  const k=new Kernel({...config,count:6,mediumShops:1,size:500,curvedRoads:true,irregularRoads:true,freeWalking:true});
  const b=k.world.streetGeometry.buildings[0],n=k.street.net,point=(x,z)=>transformPoint(b,x,z);
  assert.equal(b.recipe,'maple-table-v1');
  const inside=[[.85,-2.15],[.85,-3],[.85,-3.82]],destinations=[[-1.9,-3.82],[1.9,-3.82],[.85,-3.82]];
  const goals=[];
  for(let i=0;i<k.count;i++){
    const j=i%3,p=i<3?point(...inside[j]):point(0,.8+j*.87);
    const link=n.links.findIndex(l=>(l.building===b.id||l.shopApproach===b.id)&&inRect(l.safe,p.x,p.z));
    assert.ok(link>=0);place(k,i,link,p);k.free.refresh(i);
    goals.push(i<3?point(-.4,1.65+(2-j)*.85):point(...destinations[j]));
  }
  for(const [i,g] of goals.entries())assert.ok(k.setTarget(k.id[i],g.x,g.z));
  // Keep arrivals at their actual destinations instead of starting a stroll.
  k.street.choose=i=>{k.active[i]=0;return false;};
  assert.ok(k.verify());
  for(let t=0;t<1200&&k.arrivals<k.count;t++)safeStep(k);
  assert.equal(k.arrivals,k.count);
  for(const [i,g] of goals.entries())assert.ok(dist(k,i,g)<=.08);
  assert.equal(k.street.entries,3);assert.equal(k.street.exits,3);assert.ok(k.verify());
});
test('1k mixed walkers and six live shops with optional recovery are deterministic and retain actual visits',()=>{
  const c={...config,count:1000,shops:6,cars:16,buses:4,activities:true},a=new Kernel(c),b=new Kernel(c);
  for(let t=0;t<1800;t++){a.step();b.step();if(t%300===0){assert.ok(a.verify());assert.ok(b.verify());}}
  assert.equal(a.digest(),b.digest());
  for(let t=1800;t<5400;t++){a.step();if(t%300===0)assert.ok(a.verify());}
  const s=a.stats();assert.ok(a.verify());assert.equal(s.failedPlans,0);assert.equal(s.activities.planFailures,0);
  assert.ok(s.buildings.entries>0&&s.buildings.exits>0);assert.ok(s.traffic.turnsCompleted>0);assert.ok(s.pedestrianRecovery.decisions>0);
  assert.equal(s.buildings.entries-s.buildings.exits,s.buildings.inside);
});

test('queued sidewalk decision is cancelled on real clearance, replacement route or stable ID removal',()=>{
  for(const outcome of ['clear','replace','remove']){
    const k=new Kernel({...config,count:4}),n=k.street.net;
    // Tiny compute allowance to reproduce queueing with only four physical
    // actors. Two distinct stationary bodies block two ordinary walkers.
    k.recovery.scheduler=new DecisionScheduler(1);
    const link=n.links.findIndex(l=>l.kind==='sidewalk'&&l.length>=18),l=n.links[link],a=n.points[l.a],b=n.points[l.b];
    const pos=d=>({x:a.x+(b.x-a.x)*d/l.length,z:a.z+(b.z-a.z)*d/l.length});
    for(let i=0;i<2;i++){
      const d=2+i*6,goal=pos(d+3),block=pos(d+.705);
      place(k,i,link,pos(d));place(k,i+2,link,block);
      k.street.assign(i+2,[{link,x:block.x,z:block.z}]);k.active[i+2]=0;
      assert.ok(k.setTarget(k.id[i],goal.x,goal.z));
    }
    assert.ok(k.verify());safeStep(k);
    const q=k.recovery.scheduler;
    assert.equal(q.pending.size,1);
    const id=q.pending.keys().next().value,i=k.slots.get(id),blocker=k.id[i+2];
    assert.equal(k.inspectResident(id).selected.movementRecovery.decisionQueueSeconds,0);
    const before=k.digest();k.stats();k.inspectResident(id);assert.equal(k.digest(),before);
    if(outcome==='clear'){
      const p={x:k.x[i],z:k.z[i]};
      assert.ok(k.remove(blocker));safeStep(k);
      assert.ok(dist(k,k.slots.get(id),p)>0,'direct step resumes on the next tick without scoring');
    }else if(outcome==='replace'){
      const p=pos(1);assert.ok(k.setTarget(id,p.x,p.z));
    }else assert.ok(k.remove(id));
    assert.ok(!q.pending.has(id));assert.ok(k.verify());
    assert.ok(q.cancelled>0);
  }
});
