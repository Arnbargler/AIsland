import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel} from '../src/server/kernel.js';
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
  const k=new Kernel({...parseOptions([],{}).config,count:2000,homes:300,shops:100,cars:0,buses:0});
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
