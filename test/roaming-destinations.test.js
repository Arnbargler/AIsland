import {legacyWorld} from './legacy-homes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {parseOptions} from '../src/server/index.js';
import {StreetWalking} from '../src/server/street-walking.js';
import {walkPoint,WALK_RADIUS} from '../src/shared/mobility.js';
import {corridor} from '../src/shared/planar.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);

test('roaming destinations retain the right-hand bias only as far as the compiled safe shape permits',()=>{
  // The same centre-safe geometry construction as the navigation compiler.
  for(const angle of [0,.079]){
    const dx=Math.cos(angle),dz=Math.sin(angle),a={x:0,z:0},b={x:10*dx,z:10*dz};
    const x=5*dx,z=5*dz;
    for(const width of [2.2,1.4,.73]){
      const l={width,safe:corridor(a,b,width/2-WALK_RADIUS)};
      const walking={net:{links:[l]}};
      const goal=StreetWalking.prototype.roamingStep.call(walking,0,x,z,dx,dz);
      assert.ok(goal&&walkPoint(l,goal.x,goal.z));
      near((goal.x-x)*dx+(goal.z-z)*dz,0); // same longitudinal target
      near(-(goal.x-x)*dz+(goal.z-z)*dx,Math.max(0,Math.min(.4,width/2-WALK_RADIUS-.02)));
      if(width===1.4)assert.equal(walkPoint(l,x-dz*.4,z+dx*.4),false,'old fixed offset fails here');
    }
    // A real shape can be narrower than the nominal width. Fallback is
    // the same centreline station, not an arbitrary off-path waypoint.
    const l={width:2.2,safe:corridor(a,b,.05)},walking={net:{links:[l]}};
    assert.deepEqual(StreetWalking.prototype.roamingStep.call(walking,0,x,z,dx,dz),{link:0,x,z});
    assert.equal(StreetWalking.prototype.roamingStep.call(walking,0,100,100,dx,dz),null);
  }
});

test('Colossus seed-42 narrow corner/throat roaming destinations are valid at population 2,000',()=>{
  // Same city and residents as the original failing run, without vehicles
  // (fleet creation occurs after initial destination selection).
  const config={...parseOptions(['--homes=300'],{}).config,count:2000,shops:100,cars:0,buses:0};
  const k=new Kernel(config,legacyWorld(config));
  const n=k.street.net;
  for(const [id,linkId] of [
    [819,'n-4-8:mouth:0:-1:throat'],
    [1148,'n-1-7:perimeter-link:0:1'],
    [1333,'n-7-6:mouth:3:-1:throat'],
    [1623,'n-4-5:mouth:3:1:throat'],
    [1724,'n-3-7:perimeter-link:0:1']
  ]){
    const i=k.slots.get(id),goal=k.street.routes[i].at(-1),l=n.links[goal.link];
    assert.equal(l.id,linkId,'same original destination corridor for sim '+id);
    assert.ok(walkPoint(l,goal.x,goal.z),'roaming destination for sim '+id);
    assert.equal(k.tx[i],goal.x);assert.equal(k.tz[i],goal.z);
    assert.ok(k.street.verify(i));
  }
  assert.ok(k.verify(),'all initial pedestrian routes and physical clearance');
});

test('seed-42 intermediate targets fit both guides and walkers leave the old stall points physically',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,seed:42,layout:'streets',count:1,curvedRoads:true,irregularRoads:true,freeWalking:true,cars:0,buses:0});
  const street=k.street,n=street.net;
  // Check both directions at every junction, including same-link reversals.
  for(const [node,adj] of n.adj.entries())for(const link of adj){
    const biased=street.endStep(link,node);
    for(const next of adj){
      const p=street.endStep(link,node,next);
      assert.ok(p&&walkPoint(n.links[link],p.x,p.z)&&walkPoint(n.links[next],p.x,p.z));
      if(walkPoint(n.links[next],biased.x,biased.z))assert.deepEqual(p,biased);
    }
  }
  for(const [from,to,roam] of [
    ['n-4-6:mouth:0:1:lip','n-4-6:mouth:0:1:throat',false],
    ['n-4-6:side:1','n-4-6:mouth:1:-1:throat',false],
    ['n-5-7:perimeter-link:1:2','n-5-7:perimeter-link:1:3',true]
  ]){
    const link=n.links.findIndex(l=>l.id===from),next=n.links.findIndex(l=>l.id===to);
    const node=n.links[link].b,old=street.endStep(link,node),out=n.links[next];
    assert.equal(walkPoint(out,old.x,old.z),false);
    k.x[0]=k.prevX[0]=old.x;k.z[0]=k.prevZ[0]=old.z;k.walkLink[0]=link;
    k.grid.move(0,old.x,old.z);k.free.refresh(0);
    if(roam){
      const random=k.randomFor;
      k.randomFor=()=>.99; // choose the reported outgoing perimeter guide
      assert.ok(street.choose(0));k.randomFor=random;
    }else{
      const goal=n.points[out.a===node?out.b:out.a];
      assert.ok(street.plan(0,goal.x,goal.z,next));
    }
    const route=street.routes[0],fixed=route[0];
    assert.equal(route[1].link,next);
    assert.equal(k.x[0],old.x);assert.equal(k.z[0],old.z);
    route[0]=old;assert.equal(street.verify(0),false);
    const before=k.stats().stalledTransferSteps;
    k.step();
    assert.equal(k.stats().stalledTransfers,1);
    assert.equal(k.stats().stalledTransferSteps,before+1);
    assert.equal(k.stats().lastStalledWalker,k.id[0]);
    route[0]=fixed;assert.ok(street.verify(0));
    assert.equal(street.waypoint(0),fixed,'cannot transfer from the old point');
    for(let tick=0;tick<90&&k.walkLink[0]===link;tick++){
      const x=k.x[0],z=k.z[0];k.step();
      assert.ok(Math.hypot(k.x[0]-x,k.z[0]-z)<=k.speed[0]/k.config.hz+1e-8);
    }
    assert.equal(k.walkLink[0],next,from);assert.ok(street.verify(0));
    assert.equal(k.stats().stalledTransfers,0);assert.equal(k.stats().stalledTransferSteps,before+1);
  }
});
