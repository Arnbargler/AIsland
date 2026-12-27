import test from 'node:test';
import assert from 'node:assert/strict';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {compileSurfaceRelief} from '../src/shared/surface-relief.js';
import {vehicleBody,walkPoint} from '../src/shared/mobility.js';
import {lanePose,laneSegment} from '../src/server/traffic-lanes.js';
import {sampledRoad} from '../src/shared/road-path.js';
import {contains} from '../src/shared/planar.js';
import {SURFACE} from '../src/server/walking-space.js';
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
  v.pose=lanePose(l,s);v.body=vehicleBody(v.pose,v.profile);t.grid.move(v.slot,v.pose.x,v.pose.z);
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
  test(label+' is ordinary lane space and lets an unblocked bus pass at lane speed without a grant',()=>{
    const k=new Kernel({...cfg,buses:1},road(angled,straight)),t=k.traffic,v=t.vehicles[0],l=t.lanes[0],join=l.segments.find(s=>s.node==='bend');
    assert.equal(t.lanes.length,2);assert.ok(!t.junctions.some(j=>j.id==='bend'));assert.equal(l.segments.length,3);
    const n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith('road0:walk:')&&l.length>20),p=n.points[n.links[link].b];
    placeWalker(k,link,p);
    placeVehicle(t,v,l,join.start-12,6);
    let inside=false;
    for(let i=0;i<1800;i++){
      k.step();assert.ok(v.speed>5.9,'no imposed turn speed or stop');assert.equal(v.grant,null);assert.equal(v.phase,'lane');assert.equal(v.lane,l);
      if(laneSegment(l,v.s)===join){inside=true;const info=t.inspect(v.id).selected;assert.equal(info.segment,join.id);assert.equal(info.requestSeconds,0);assert.notEqual(info.junction,'bend');}
      if(i%60===0)assert.ok(k.verify());
      if(v.s>join.end+1)break;
    }
    assert.ok(inside&&v.s>join.end&&k.verify());assert.equal(t.statsData.grants,0);
  });
}
test('a blocked downstream road queues multiple cars on the same bend with ordinary following gaps',()=>{
  const k=new Kernel({...cfg,cars:5},road()),t=k.traffic,l=t.lanes.find(l=>l.segments.some(s=>s.node==='bend'&&s.end-s.start>28)),join=l.segments.find(s=>s.node==='bend');
  const [blocker,...followers]=t.vehicles,n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith('road0:walk:')&&l.length>20),p=n.points[n.links[link].b];placeWalker(k,link,p);
  placeVehicle(t,blocker,l,join.end+1);
  for(const [i,v] of followers.entries())placeVehicle(t,v,l,join.start-2-i*8);
  const advance=t.advance.bind(t);t.advance=(o,dt)=>{if(o!==blocker)advance(o,dt);};
  for(let i=0;i<1800;i++){
    k.step();if(i%30===0)assert.ok(k.verify());
    assert.ok(t.vehicles.every(v=>v.phase==='lane'&&!v.grant&&v.lane===l));
  }
  const queued=followers.filter(v=>laneSegment(l,v.s)===join&&v.speed<.05);
  assert.ok(queued.length>=3,'bend queue must hold several vehicles: '+queued.length);
  assert.ok(queued.every(v=>v.waitReason==='leader'));assert.equal(t.statsData.exitWaits,0);assert.equal(t.statsData.conflictWaits,0);assert.equal(t.statsData.grants,0);
  assert.equal(t.stats().waitingOnBends,queued.length);assert.ok(k.verify());
  // Let the lead vehicle continue naturally instead of removing or moving it.
  t.advance=advance;
  for(let i=0;i<2400&&followers.some(v=>v.lane===l&&v.s<join.end);i++){k.step();if(i%30===0)assert.ok(k.verify());}
  assert.ok(followers.every(v=>v.lane!==l||v.s>=join.end));assert.ok(k.verify());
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

test('road ribbons retain the exact cross-section through every bend and carry paint and lamps continuously',()=>{
  for(const angled of [false,true]){
    const w=road(angled),k=new Kernel({...cfg,freeWalking:true},w),c=k.world.streetGeometry,P=c.profile;
    const r=c.ribbons.find(r=>r.kind==='continuation'),e=sampledRoad(r.samples,r.curved),R=P.lane+P.curb+P.verge+P.walk;
    const relief=compileSurfaceRelief(c,w.bounds);
    // At interpolated positions between tessellation knots, use actual
    // relief geometry and the same server surface classification.
    for(let i=1;i<40;i++)for(const side of [-1,1]){
      const s=e.length*i/40;
      for(const [offset,material,height] of [[P.lane-.02,'asphalt',0],[P.lane+P.curb/2,'curb-concrete',.15],
        [P.lane+P.curb+P.verge/2,'sidewalk-brick',.15],[R-P.walk/2,'sidewalk-concrete',.15],[R+.05,'grass',.20]]){
        const p=e.at(s,offset*side),m=relief.sample(p.x,p.z);
        assert.equal(m.material,material,JSON.stringify({angled,s,side,offset,p}));
        assert.ok(Math.abs(relief.heightAt(p.x,p.z)-height)<1e-6);
        assert.equal(k.free.space.surface(p.x,p.z),material==='grass'?SURFACE.grass:material==='asphalt'?SURFACE.road:SURFACE.paving);
      }
    }
    // Follow the complete chain, including both mouths. No centre paint
    // gap larger than the usual 6 m (plus sampling tolerance).
    const a=c.ribbons.find(r=>r.id==='road0'),b=c.ribbons.find(r=>r.id==='road1'),
      parts=[[sampledRoad(a.samples,a.curved),-1],[e,1],[sampledRoad(b.samples,b.curved),1]];
    // Direction of connector is derived from occupied port indices; in
    // this fixture road0 attaches to first port.
    let longest=0,gap=0,travel=0,total=parts.reduce((s,[p])=>s+p.length,0),paint=c.markings.filter(m=>m.kind==='centre');
    for(const [p,d] of parts)for(let s=.025;s<p.length;s+=.05){
      const q=p.at(d>0?s:p.length-s);travel+=.05;
      if(travel<8||travel>total-8)continue;
      if(paint.some(m=>contains(m,q.x,q.z)))gap=0;else gap+=.05;
      longest=Math.max(longest,gap);
    }
    assert.ok(longest<6.2,'no stripe gap at a bend mouth '+longest);
    const bendLamps=c.lamps.filter(l=>l.road===r.id);
    if(e.length>P.lampSpacing)assert.ok(bendLamps.length>0);assert.equal(c.lamps.length,2*(Math.floor((total-8)/P.lampSpacing)+1));assert.ok(bendLamps.every(l=>relief.sample(l.x,l.z).material==='sidewalk-brick'));
    assert.equal(c.crossings.length,0);assert.ok(!c.cornerPockets.length);assert.ok(!relief.chamfers.length);
    const copy=structuredClone(w);copy.streets.nodes.reverse();copy.streets.edges.reverse();
    assert.deepEqual(compileWorld(copy).streetGeometry,c);
  }
});

test('opposing buses can simultaneously traverse unreserved continuous lanes',()=>{
  const k=new Kernel({...cfg,buses:2},road()),t=k.traffic,vehicles=t.vehicles,lanes=t.lanes;
  const link=k.street.net.links.findIndex(l=>l.id.startsWith('road0:walk:')&&l.length>20),p=k.street.net.points[k.street.net.links[link].b];placeWalker(k,link,p);
  const joins=lanes.map(l=>l.segments.find(s=>s.node==='bend'));
  for(const [i,v] of vehicles.entries())placeVehicle(t,v,lanes[i],joins[i].start-12,6);
  let simultaneous=false;
  for(let i=0;i<1800;i++){
    k.step();assert.ok(vehicles.every(v=>!v.grant&&v.phase==='lane'&&v.speed>5.9));
    if(vehicles.every((v,j)=>laneSegment(lanes[j],v.s)===joins[j]))simultaneous=true;
    if(i%15===0)assert.ok(k.verify());
    if(vehicles.every((v,j)=>v.s>joins[j].end+1))break;
  }
  assert.ok(simultaneous&&vehicles.every((v,j)=>v.s>joins[j].end)&&k.verify());
});
test('standalone driving loop wraps its station with following gaps across the seam, no intersection or grant',()=>{
  const w=generateWorld({layout:'streets',size:200,seed:42}),k=new Kernel({...cfg,size:200,cars:2},w),t=k.traffic,l=t.lanes[0],n=k.street.net;
  assert.equal(t.lanes.length,2);assert.ok(t.lanes.every(l=>l.loop&&!l.turns.length));assert.equal(t.junctions.length,0);
  const link=n.spawnLinks[0],p=n.points[n.links[link].a];placeWalker(k,link,p);
  const [leader,follower]=t.vehicles;placeVehicle(t,leader,l,2);placeVehicle(t,follower,l,l.length-10,4);
  const advance=t.advance.bind(t);t.advance=(o,dt)=>{if(o!==leader)advance(o,dt);};
  for(let i=0;i<300;i++){k.step();if(i%30===0)assert.ok(k.verify());}
  assert.equal(follower.speed,0);assert.equal(follower.waitReason,'leader');assert.ok(follower.s>l.length-10&&follower.s<l.length);
  const detail=t.inspect(follower.id).selected;assert.equal(detail.junction,null);assert.equal(detail.remainingToStop,null);assert.equal(detail.requestSeconds,0);
  t.advance=advance;let wrapped=false;
  for(let i=0;i<600;i++){const s=follower.s,p=follower.pose;k.step();if(follower.s<s){wrapped=true;assert.ok(Math.hypot(follower.pose.x-p.x,follower.pose.z-p.z)<.2);}
    if(i%30===0)assert.ok(k.verify());}
  assert.ok(wrapped&&k.verify());assert.equal(t.statsData.grants,0);
});
test('the same authored node becomes a true junction if an editor adds a third road',()=>{
  const w=road(),before=compileWorld(w).streetGeometry;
  assert.ok(before.ribbons.some(r=>r.node==='bend'));
  w.streets.nodes.push({id:'end2',x:-100,z:0});
  w.streets.edges.push({id:'road2',a:'bend',b:'end2'});
  const after=compileWorld(w).streetGeometry;
  assert.ok(!after.ribbons.some(r=>r.node==='bend'));
  const t=new Kernel({...cfg,cars:2},w).traffic,j=t.junctions.find(j=>j.id==='bend');assert.ok(j&&j.turns.length===6);assert.equal(t.lanes.length,6);
  assert.equal(after.crossings.length,3);assert.equal(after.markings.filter(m=>m.kind==='stop').length,3);
  for(const r of before.ribbons.filter(r=>r.kind==='road'))assert.ok(after.ribbons.some(p=>p.id===r.id));
});
test('acute two-port bends are allowed when a real ribbon fits; short approaches reject instead of overlapping',()=>{
  const w=road(true),a=Math.PI/4,node=w.streets.nodes[0],end=w.streets.nodes[2];
  node.headings[1]=a;end.x=100*Math.cos(a);end.z=100*Math.sin(a);end.headings=[a+Math.PI];
  const c=compileWorld(w).streetGeometry,j=c.vehicle.junctions.find(j=>j.id==='bend');
  assert.ok(j.reach>40&&j.continuation&&!c.crossings.length);
  end.x*=.3;end.z*=.3;
  assert.throws(()=>compileWorld(w),/short edge|overlapping|clearance/);
});
test('smooth authored cubic below old 24 m radius accepted only if both vehicle lanes fit',()=>{
  function curve(r){
    const lead=16.25,h=r*4/3*Math.tan(Math.PI/8),w=road();
    w.streets.nodes=[{id:'start',x:-lead,z:0,headings:[0]},{id:'end',x:r,z:r+lead,headings:[-Math.PI/2]}];
    w.streets.edges=[{id:'curve',a:'start',b:'end',ports:[0,0],curve:[{c1:{x:h,z:0},c2:{x:r,z:r-h}}]}];
    return w;
  }
  const c=compileWorld(curve(22)).streetGeometry;assert.equal(c.lanes.filter(l=>l.motion).length,2);
  assert.throws(()=>compileWorld(curve(17)),/cannot clear curve/);
});
