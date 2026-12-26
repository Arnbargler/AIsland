import test from 'node:test';
import assert from 'node:assert/strict';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {compileSurfaceRelief} from '../src/shared/surface-relief.js';
import {vehicleBody,walkPoint} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';

const cfg={...DEFAULT_CONFIG,layout:'streets',count:1,size:400,cars:0,buses:0};
function road(angled=false,straight=false){
  const a=0,b=straight?Math.PI:angled?2.2:Math.PI/2;
  const nodes=[{id:'bend',x:0,z:0,...(angled?{headings:[a,b]}:{})},
    ...[a,b].map((heading,i)=>({id:'end'+i,x:Math.round(100*Math.cos(heading)*1e8)/1e8,z:Math.round(100*Math.sin(heading)*1e8)/1e8,...(angled?{headings:[heading+Math.PI]}:{})}))];
  const edges=[0,1].map(i=>({id:'road'+i,a:'bend',b:'end'+i}));
  return {schemaVersion:2,id:'continuation',revision:1,seed:42,bounds:{minX:-200,maxX:200,minZ:-200,maxZ:200},terrain:{type:'flat',y:0},obstacles:[],streets:{profile:'main-street-v2',nodes,edges,lots:[]}};
}
function placeWalker(k,link,p){
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);
  assert.ok(k.setTarget(k.id[0],p.x,p.z));k.active[0]=0;
}
function placeVehicle(t,v,l,s,speed=0,next=l.turns[0]){
  v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.phase='lane';v.s=s;v.next=next;v.speed=speed;
  v.pose={x:l.from.x+l.dx*s,z:l.from.z+l.dz*s,dx:l.dx,dz:l.dz};v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
}
for(const [label,angled,straight] of [['cardinal bend',false,false],['angled bend',true,false],['straight continuation',false,true]]){
  test(label+' has no crossing, stop paint, ramp or phantom crossing lock; sidewalks are continuous',()=>{
    const w=road(angled,straight),k=new Kernel(cfg,w),c=k.world.streetGeometry,n=c.pedestrian;
    assert.equal(c.crossings.length,0);assert.ok(!c.markings.some(m=>m.kind==='crossing'||m.kind==='stop'));
    assert.ok(c.markings.some(m=>m.kind==='centre'));assert.equal(compileSurfaceRelief(c,w.bounds).ramps.length,0);
    assert.ok(!n.links.some(l=>l.kind==='crossing'));
    const j=c.vehicle.junctions.find(j=>j.id==='bend');assert.equal(j.markedCrossings,false);
    assert.equal(j.turns.length,2);
    assert.ok(c.vehicle.templates[j.template??j.mask].paths.every(p=>p.crossArms.length===0));
    // Start on one sidewalk of the first road; reach the other road by
    // actual shared sidewalk links, never a crossing masquerading as paving.
    const source=n.links.findIndex(l=>l.id==='road0:walk:1:0'),p=n.points[n.links[source].a];
    const target=n.links.findIndex(l=>l.id==='road1:walk:-1:0'),q=n.points[n.links[target].a];
    placeWalker(k,source,p);k.active[0]=1;assert.ok(k.setTarget(k.id[0],q.x,q.z));
    assert.ok(k.street.routes[0].every(p=>n.links[p.link].kind!=='crossing'));
    for(let i=0;i<5000&&!k.arrivals;i++){k.step();assert.ok(walkPoint(n.links[k.walkLink[0]],k.x[0],k.z[0]));}
    assert.equal(k.arrivals,1);assert.ok(k.verify());
  });
  test(label+' lets an unblocked moving bus pass without stopping',()=>{
    const k=new Kernel({...cfg,buses:1},road(angled,straight)),t=k.traffic,v=t.vehicles[0],turn=t.junctions.find(j=>j.id==='bend').turns[0];
    const n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith(turn.to.road+':walk:')),p=n.points[n.links[link].b];
    placeWalker(k,link,p);
    placeVehicle(t,v,turn.from,turn.from.stops.bus-12,6,turn);
    let granted=false,completed=false,minSpeed=Infinity;
    for(let i=0;i<1800;i++){
      k.step();minSpeed=Math.min(minSpeed,v.speed);
      if(v.grant?.turn===turn){if(!granted)assert.ok(v.s>0&&v.s<turn.from.stops.bus,'grant obtained before hold point');granted=true;assert.deepEqual(turn.crossings,[]);}
      if(i%60===0)assert.ok(k.verify());
      if(v.lane===turn.to&&!v.grant){completed=true;break;}
    }
    assert.ok(granted&&completed&&k.verify());assert.ok(minSpeed>2.9,'no forced stop, minimum '+minSpeed);
  });
}
test('blocked exit on a bend still prevents entry until a real exit gap is available',()=>{
  const k=new Kernel({...cfg,cars:2},road(true)),t=k.traffic,[v,blocker]=t.vehicles,turn=t.junctions.find(j=>j.id==='bend').turns[0];
  const n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith(turn.from.road+':walk:')),p=n.points[n.links[link].b];placeWalker(k,link,p);
  placeVehicle(t,v,turn.from,turn.from.stops.car-2,2,turn);
  placeVehicle(t,blocker,turn.to,blocker.profile.rear+.3);
  assert.equal(t.grantReason(v),'exit');
  // Fixture only: keep the downstream vehicle stationary while running
  // the real scheduler and movement on the approaching vehicle.
  const advance=t.advance.bind(t);t.advance=(o,dt)=>{if(o!==blocker)advance(o,dt);};
  for(let i=0;i<180;i++){k.step();assert.ok(!v.grant&&v.s<=turn.from.stops.car+1e-7);}
  assert.equal(v.speed,0);assert.equal(v.waitReason,'exit');assert.ok(k.verify());
  t.advance=advance;
  placeVehicle(t,blocker,turn.to,20);
  k.step();assert.ok(v.grant&&k.verify());
});
test('a standalone closed road loop has two sidewalk circuits and no invented crossing',()=>{
  const w=generateWorld({layout:'streets',size:200,seed:42}),k=new Kernel({...cfg,size:200},w),n=k.street.net;
  assert.ok(!k.world.streetGeometry.crossings.length);
  const source=n.spawnLinks[0],p=n.points[n.links[source].a];placeWalker(k,source,p);
  const reached=new Set([n.links[source].a]),queue=[...reached];
  for(const u of queue)for(const edge of n.adj[u]){const l=n.links[edge],v=l.a===u?l.b:l.a;if(!reached.has(v)){reached.add(v);queue.push(v);}}
  const q=n.points.find((_,i)=>!reached.has(i));assert.ok(q);
  assert.equal(k.setTarget(k.id[0],q.x,q.z),false);assert.ok(k.verify());
});
