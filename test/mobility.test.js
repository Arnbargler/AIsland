import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {STREET_PROFILE as P,LOT_PROFILES} from '../src/shared/streets.js';
import {VEHICLE_PROFILES,vehicleBody,vehicleTemplate,inRect,turnPath,WALK_RADIUS} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
const config={...DEFAULT_CONFIG,layout:'streets',cars:0,buses:0};
const kSize=(size,count)=>new Kernel({...config,size,count});
function setFixture(k,i,link,x,z){
  k.x[i]=k.prevX[i]=x;k.z[i]=k.prevZ[i]=z;k.walkLink[i]=link;k.grid.move(i,x,z);
}
const overlap=(a,b)=>{
  // Separating axis theorem for oriented rectangles.
  for(const poly of [a,b])for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],x=q[1]-p[1],z=p[0]-q[0];
    const pa=a.map(v=>v[0]*x+v[1]*z),pb=b.map(v=>v[0]*x+v[1]*z);
    if(Math.max(...pa)<Math.min(...pb)||Math.max(...pb)<Math.min(...pa))return false;
  }
  return true;
};
test('all 11 orthogonal junction arm combinations admit both swept vehicle profiles; incompatible paths marked',()=>{
  const masks=[3,5,6,7,9,10,11,12,13,14,15];
  for(const mask of masks){
    const t=vehicleTemplate(mask,P),n=mask.toString(2).replaceAll('0','').length;
    assert.equal(t.paths.length,n*(n-1));
    for(const [i,p] of t.paths.entries()){
      assert.ok(p.conflicts.includes(i));
      for(const j of p.conflicts)assert.ok(t.paths[j].conflicts.includes(i));
      assert.ok(p.poses.length>100);assert.ok(p.radius===null||p.radius>=VEHICLE_PROFILES.bus.minRadius);
      for(let j=1;j<p.poses.length;j++)assert.ok(Math.hypot(p.poses[j].x-p.poses[j-1].x,p.poses[j].z-p.poses[j-1].z)<=.081);
    }
  }
  assert.throws(()=>vehicleTemplate(15,{...P,apron:0}),/cannot clear/);
  assert.throws(()=>vehicleTemplate(15,{...P,rightTurnRadius:2}),/radius too tight/);
  const t=vehicleTemplate(15,P),idx=(a,b)=>t.paths.findIndex(p=>p.from===a&&p.to===b);
  assert.ok(t.paths[idx(0,2)].conflicts.includes(idx(1,3)),'crossing straight paths conflict');
  assert.ok(!t.paths[idx(0,2)].conflicts.includes(idx(2,0)),'oncoming straight lanes compatible');
  assert.ok(!t.paths[idx(0,3)].conflicts.includes(idx(2,1)),'opposing right turns compatible');
  // Move mixed bodies concurrently through each compatible motion, using
  // actual oriented rectangles rather than just testing centre lines.
  for(const pairs of [[[0,2],[2,0]],[[0,3],[2,1]]]){
    const a=turnPath(...pairs[0],P).poses,b=turnPath(...pairs[1],P).poses;
    for(let i=0;i<Math.max(a.length,b.length);i++){
      const pa=a[Math.min(i,a.length-1)],pb=b[Math.min(i,b.length-1)];
      assert.ok(!overlap(vehicleBody(pa,VEHICLE_PROFILES.bus),vehicleBody(pb,VEHICLE_PROFILES.car)));
    }
  }
});
test('lane connections and actual front-stop clearances derived from compiled lanes',()=>{
  const c=compileWorld(generateWorld({layout:'streets'})).streetGeometry,lanes=new Map(c.lanes.map(l=>[l.id,l]));
  for(const j of c.vehicle.junctions)for(const t of j.turns){
    const from=lanes.get(t.fromLane),to=lanes.get(t.toLane),poses=c.vehicle.templates[j.template??j.mask].paths[t.index].poses;
    assert.ok(from&&to);
    assert.ok(Math.hypot(from.to.x-j.x-poses[0].x,from.to.z-j.z-poses[0].z)<1e-6);
    assert.ok(Math.hypot(to.from.x-j.x-poses.at(-1).x,to.from.z-j.z-poses.at(-1).z)<1e-6);
    for(const [name,v] of Object.entries(VEHICLE_PROFILES)){
      assert.ok(Math.abs(Math.hypot(from.stopAxle[name].x-from.stopLine.x,from.stopAxle[name].z-from.stopLine.z)-v.front-.2)<1e-6);
    }
  }
});
test('all pedestrian nodes, pockets and lot approaches connected with radius-safe edges',()=>{
  const c=compileWorld(generateWorld({layout:'streets'})).streetGeometry,n=c.pedestrian;
  const pointIds=new Map(n.points.map((p,i)=>[p.id,i]));
  for(const l of n.links){
    for(const i of [l.a,l.b])assert.ok(inRect(l.safe,n.points[i].x,n.points[i].z));
    assert.ok(l.width>=2*WALK_RADIUS);
    if(l.kind==='crossing'){
      const a=n.points[l.a],b=n.points[l.b],m={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
      assert.ok(c.crossings.some(r=>inRect(r,m.x,m.z)),'crossings follow actual marked area');
    }
  }
  const profiles=new Set(LOT_PROFILES.map(p=>p.id));assert.ok(c.lots.every(l=>profiles.has(l.profile)));assert.deepEqual(new Set(c.lots.map(l=>l.profile)),profiles);
  for(const lot of c.lots){
    const i=pointIds.get(lot.id+':entrance'),j=pointIds.get(lot.id+':walk');
    assert.ok(Number.isInteger(i)&&Number.isInteger(j));
    assert.equal(n.adj[i].length,1);
    const link=n.links[n.adj[i][0]];assert.equal(link.kind,'entrance');
    assert.ok(inRect(link.safe,lot.entrance.x,lot.entrance.z)&&inRect(link.safe,lot.sidewalkPort.x,lot.sidewalkPort.z));
    assert.ok(link.a===j||link.b===j);
  }
});
test('live walker routes from lot entrance across marked crossing to opposite lot; rejects road target',()=>{
  // A tiny 2×2 road ring has no T/X anymore. Choose lots near an actual
  // three-arm junction on a 3×3 network to exercise the marked crossing.
  const k=kSize(300,1),c=k.world.streetGeometry,n=c.pedestrian;
  const a=c.lots.find(l=>l.road==='r-1-0-z'),b=c.lots.find(l=>l.road===a.road&&l.side!==a.side);assert.ok(b);
  const link=n.links.findIndex(l=>l.id===a.id+':approach');
  setFixture(k,0,link,a.entrance.x,a.entrance.z);
  const road=c.lanes.find(l=>l.road===a.road);
  assert.equal(k.setTarget(k.id[0],(road.from.x+road.to.x)/2,(road.from.z+road.to.z)/2),false);
  assert.ok(k.setTarget(k.id[0],b.entrance.x,b.entrance.z));
  assert.ok(k.street.routes[0].some(p=>n.links[p.link].kind==='crossing'));
  let crossed=false;
  for(let i=0;i<10000&&k.arrivals===0;i++){
    k.step();assert.ok(k.street.clear(0,k.x[0],k.z[0],k.x[0],k.z[0]));
    assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8);
    if(n.links[k.walkLink[0]].kind==='crossing')crossed=true;
  }
  assert.ok(crossed);assert.equal(k.arrivals,1);
  assert.ok(Math.hypot(k.x[0]-b.entrance.x,k.z[0]-b.entrance.z)<.15);assert.ok(k.verify());
  const id=k.id[0];assert.ok(k.remove(id));assert.equal(k.setTarget(id,0,0),false);k.spawn();assert.ok(k.verify());
});
test('1k street walkers are deterministic, obey swept corridors, progress through local trips and retain dense IDs',()=>{
  const a=new Kernel(config),b=new Kernel(config);
  for(let i=0;i<900;i++){a.step();b.step();}
  assert.equal(a.digest(),b.digest());assert.ok(a.verify());assert.ok(a.arrivals>200);
  const old=a.id[99];assert.ok(a.remove(old));assert.equal(a.slots.has(old),false);a.spawn();assert.ok(a.verify());
  for(let i=0;i<2700;i++){
    a.step();
    if(i%120===0){
      for(let j=0;j<a.count;j++)assert.ok(Math.hypot(a.x[j]-a.prevX[j],a.z[j]-a.prevZ[j])<=a.speed[j]/a.config.hz+1e-8);
      assert.ok(a.verify());
    }
  }
  assert.ok(a.arrivals>1800);assert.equal(a.failedPlans,0);
  assert.ok(a.maxStopped/a.config.hz<10,'normal density regression, not a watchdog');
});
