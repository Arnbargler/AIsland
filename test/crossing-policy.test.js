import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {walkingPreferences} from '../src/server/free-walking.js';
import {SURFACE} from '../src/server/walking-space.js';
import {roadCornerChamfers} from '../src/shared/junctions.js';
import {compileSurfaceRelief} from '../src/shared/surface-relief.js';
import {vehicleBody,inRect,walkSegment} from '../src/shared/mobility.js';
const config={...DEFAULT_CONFIG,layout:'streets',count:1,cars:0,buses:0,freeWalking:true};
const cautious=walkingPreferences({patience:100,anxiety:100,rebelliousness:0,assertiveness:30,persistence:100});
const bold=walkingPreferences({patience:0,anxiety:0,rebelliousness:100,assertiveness:100,persistence:0});
function place(k,link,p,goal){
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);
  k.street.assign(0,[{link,x:goal.x,z:goal.z}]);k.active[0]=1;k.free.refresh(0);
  k.free.preferences.set(k.id[0],cautious);
}
function basis(k,link){
  const l=k.street.net.links[link],a=k.street.net.points[l.a],b=k.street.net.points[l.b],dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
  return {l,point:(d,side=0)=>({x:a.x+dx*d-dz*side,z:a.z+dz*d+dx*side})};
}
test('legacy chamfer asphalt agrees with rendered relief, including Richard #683 exported detour',()=>{
  const k=new Kernel({...config,curvedRoads:true}),g=k.world.streetGeometry,f=k.free,relief=compileSurfaceRelief(g,k.world.bounds);
  const corners=roadCornerChamfers(g);assert.ok(corners.length>0);
  for(const c of corners){
    const x=c.points.reduce((n,p)=>n+p.x,0)/3,z=c.points.reduce((n,p)=>n+p.z,0)/3;
    if(f.space.surface(x,z)===SURFACE.crosswalk)continue;
    assert.equal(relief.sample(x,z).material,'asphalt');assert.equal(f.space.surface(x,z),SURFACE.road);
    const link=k.street.net.links.findIndex((l,i)=>f.cornerLinks[i]&&inRect(l.safe,x,z)&&l.kind!=='crossing');
    if(link>=0){
      k.walkLink[0]=link;assert.equal(f.surface(0,x,z),SURFACE.road);assert.equal(f.ordinary(0,x,z,x,z),false);
    }
  }
  // This compiled crossing guide includes a short normal paved-to-asphalt
  // transition at its mouth; it isn't a lateral detour from the stripes.
  // n-0-0 is now correctly an unmarked bend. Exercise the same corner
  // transition on an actual T intersection instead.
  const link=k.street.net.links.findIndex(l=>l.id==='n-0-1:side:0');
  const nodes=k.world.definition.streets.nodes,old=nodes.find(n=>n.id==='n-0-0'),tee=nodes.find(n=>n.id==='n-0-1');
  const dx=tee.x-old.x,dz=tee.z-old.z;
  const a={x:-466.2751471862576+dx,z:-465.67514718625756+dz},b={x:-466.36+dx,z:-465.76+dz};
  place(k,link,a,b);
  assert.ok(walkSegment(k.street.net.links[link],a.x,a.z,b.x,b.z));
  assert.equal(f.surface(0,a.x,a.z),SURFACE.paving);
  assert.equal(f.surface(0,b.x,b.z),SURFACE.road);
  assert.equal(f.canStep(0,a.x,a.z,b.x,b.z),false,'discretionary entry still pays preference');
  assert.equal(f.canStep(0,a.x,a.z,b.x,b.z,true),true,'direct guided traversal does not pay an artificial wait');
  assert.equal(f.stats().unmarkedEntries,0,'no entry counted until movement');
  const p={x:229.80057797662548,z:-225.7062657012177};
  assert.equal(relief.sample(p.x,p.z).material,'asphalt');
  assert.equal(f.space.surface(p.x,p.z),SURFACE.road);
});
test('leaving marked crossing is a preference, not a blanket exemption or physical prohibition',()=>{
  const k=new Kernel(config),f=k.free,link=k.street.net.links.findIndex(l=>l.kind==='crossing'),{l,point}=basis(k,link);
  const p=point(l.length/2),q=point(l.length/2,1.8),on=point(l.length/2+.5);
  place(k,link,p,point(l.length-.1));
  assert.equal(f.surface(0,p.x,p.z),SURFACE.crosswalk);
  assert.equal(f.surface(0,q.x,q.z),SURFACE.road);
  assert.ok(cautious.crossingWaitSeconds>bold.crossingWaitSeconds&&cautious.markedExitSeconds>bold.markedExitSeconds&&cautious.markedRoadExtra>bold.markedRoadExtra);
  assert.equal(f.permits(0,p.x,p.z,q.x,q.z),false);
  assert.equal(f.permits(0,p.x,p.z,q.x,q.z,false,true),true,'actual refuge intent removes only the preference gate');
  assert.equal(f.permits(0,q.x,q.z,p.x,p.z),true,'already unmarked, may get off');
  assert.equal(f.permits(0,p.x,p.z,on.x,on.z),true);
  assert.ok(f.targetCost(0,p.x,p.z,q.x,q.z)>f.targetCost(0,p.x,p.z,on.x,on.z));
  k.blocked[0]=Math.ceil(cautious.markedExitSeconds*k.config.hz);
  assert.equal(f.permits(0,p.x,p.z,q.x,q.z),true);
  const approved=f.approvedLeg(0,p.x,p.z,q);
  assert.equal(approved.roadPermission,true);
  k.blocked[0]=0;
  assert.equal(f.permits(0,p.x,p.z,q.x,q.z,false,false,approved.roadPermission),true,'only approved held leg retains road preference');
  assert.equal(f.stats().unmarkedEntries,0,'read-only probes do not count actual entry');
});
test('real committed vehicle induces normal crossing wait; walker resumes marked route after clearance',()=>{
  const k=new Kernel({...config,cars:1}),f=k.free,t=k.traffic,v=t.vehicles[0],turn=t.turns.find(t=>t.path.kind==='straight'&&t.crossings.length),c=turn.crossings[0];
  const link=k.street.net.links.findIndex(l=>l.id===c.id.replace('-cross-',':side:'));
  assert.ok(link>=0,c.id);
  const {l,point}=basis(k,link),goal=point(l.length-.1);
  const lane=turn.from,s=lane.stops.car;
  v.lane.occupants.delete(v.slot);v.lane=lane;lane.occupants.add(v.slot);v.phase='lane';v.s=s;v.next=turn;v.speed=0;
  v.pose={x:lane.from.x+lane.dx*s,z:lane.from.z+lane.dz*s,dx:lane.dx,dz:lane.dz};v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
  // Determine approach point just outside the reservation, on marked guide.
  const r=c.rect;let d=0;
  while(d<l.length&&!inRect(r,point(d).x,point(d).z))d+=.005;
  const p=point(Math.max(0,d-.015));
  assert.ok(!inRect(r,p.x,p.z));assert.ok(d<l.length);
  // Grant before placing pedestrian to represent an already committed car.
  assert.equal(t.grant(v),'');assert.ok(c.locks.has(v.slot));
  place(k,link,p,goal);
  assert.equal(f.surface(0,p.x,p.z),SURFACE.paving);
  assert.ok(k.verify());
  let entered=false,observed=false;
  for(let j=0;j<1800&&Math.hypot(k.x[0]-goal.x,k.z[0]-goal.z)>.08;j++){
    k.step();
    if(k.tick%60===0)assert.ok(k.verify(),'clearance at '+k.tick);
    const stats=f.stats();
    if(stats.crossingWaiting){observed=true;assert.equal(stats.detours,0);assert.equal(stats.unmarkedEntries,0);
      const i=k.inspectResident(k.id[0]).selected.freeWalking;
      assert.ok(i.crossingWait&&!i.crossingWait.expired);assert.equal(i.crossingWait.reason,'crossing reserved');
    }
    if(k.walkSurface[0]===SURFACE.crosswalk)entered=true;
  }
  assert.ok(observed&&entered);assert.ok(Math.hypot(k.x[0]-goal.x,k.z[0]-goal.z)<.081);
  const stats=f.stats();assert.ok(stats.crossingWaitStarts&&stats.crossingWaitSteps&&stats.crossingWaitResumed);
  assert.equal(stats.crossingWaitExpired,0);assert.equal(stats.unmarkedEntries,stats.roadEntryReasons['guide-transition']+stats.roadEntryReasons['corner-route'],'only normal guide transitions after crossing, no discretionary road entry');
  assert.ok(k.verify());
});
