import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleBody,VEHICLE_PROFILES,WALK_RADIUS} from '../src/shared/mobility.js';
import {walkerHitsVehicle,circleOverlaps} from '../src/server/vehicle-collision.js';
import {michelleBus} from './helpers/michelle-bus.js';

test('walker sweep matches circular vehicle corner clearance, stops real collisions and allows separating margin escape',()=>{
  const profile=VEHICLE_PROFILES.bus,pose={x:3,z:5,dx:.6,dz:.8};
  const world=(u,v)=>[pose.x+u*pose.dx-v*pose.dz,pose.z+u*pose.dz+v*pose.dx];
  const hit=(a,b=a)=>walkerHitsVehicle(...world(...a),...world(...b),pose,profile);
  const f=profile.front,w=profile.width/2,r=WALK_RADIUS;
  // A diagonal corner in the old padded square but outside the rounded corner.
  const corner=[f+.30,w+.30];
  assert.equal(circleOverlaps(vehicleBody(pose,profile,.02),...world(...corner)),false);
  assert.equal(hit(corner),false);
  assert.equal(hit(corner,[f+.6,w+.6]),false);
  assert.equal(hit([f+.7,w+.2],[f+.2,w+.7]),false);
  assert.equal(hit(corner,[f+.1,w+.1]),true);
  assert.equal(hit([-4,0],[6,0]),true,'cannot tunnel through body');
  assert.equal(hit([0,w+r+.01]),true,'padding is still a no-entry buffer');
  assert.equal(hit([0,w+r+.01],[0,w+r+.03]),false,'can separate from margin');
  assert.equal(hit([0,w+r+.01],[0,w+r+.005]),true,'not approach body');
  assert.equal(hit([0,w+r+.01],[1,w+r+.01]),true,'no zero-clearance-gain exemption');
  assert.equal(hit([0,w+r+.01],[0,-w-r-.1]),true,'cannot cross body');
  assert.equal(hit([0,w+r+.03],[0,w+r+.01]),true,'cannot enter buffer');
  assert.equal(hit([0,w+r-.01],[0,w+r+.2]),true,'actual body overlap is not exempt');
});

test('Michelle #993 can walk clear of the real turning bus corner without new behaviour',()=>{
  const {k,i,v,turn,goal,p}=michelleBus(),start=v.s;
  assert.equal(circleOverlaps(vehicleBody(v.pose,v.profile,.02),p.x,p.z),false);
  assert.equal(walkerHitsVehicle(p.x,p.z,p.x,p.z,v.pose,v.profile),false);
  let release=0,arrival=0;
  for(let n=0;n<1800;n++){
    const x=k.x[i],z=k.z[i],factor=k.free.factor(i);
    k.step();
    assert.ok(Math.hypot(k.x[i]-x,k.z[i]-z)<=k.speed[i]*factor/k.config.hz+1e-7,'no teleport');
    assert.ok(!circleOverlaps(v.body,k.x[i],k.z[i]),'actual body never overlaps the walker');
    if(!release&&!v.grant){release=k.tick;assert.ok(turn.crossings.every(c=>!c.locks.has(v.slot)));}
    if(k.arrivals){arrival=k.tick;break;}
    assert.equal(k.tx[i],goal.x);assert.equal(k.tz[i],goal.z);
    if(n%60===0)assert.ok(k.verify());
  }
  assert.ok(v.s!==start&&release>0&&release/60<15);
  assert.ok(arrival>release&&arrival/60<30);
  assert.ok(k.verify());
});
