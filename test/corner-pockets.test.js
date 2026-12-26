import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {STREET_PROFILE as P,CORNER_CHAMFER} from '../src/shared/streets.js';
import {inRect,walkPoint,walkSegment,walkSection,WALK_RADIUS} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {overlap,vertices} from '../src/shared/planar.js';

const R=P.lane+P.curb+P.verge+P.walk;

const config={...DEFAULT_CONFIG,layout:'streets',count:1,cars:0,buses:0};
test('chamfered corner paving and shared radius-safe space agree, outside roads and lots',()=>{
  const w=generateWorld(config),c=compileWorld(w).streetGeometry,n=c.pedestrian;
  assert.equal(c.cornerPockets.length,252);
  for(const p of c.cornerPockets){
    const a=p.points[0],b=p.points[1],d=p.points[2],sx=Math.sign(b.x-a.x),sz=Math.sign(d.z-a.z);
    assert.equal(p.depth,CORNER_CHAMFER);
    assert.ok(c.cornerTriangles.some(t=>t.material==='sidewalk-concrete'&&t.points===p.points));
    assert.ok(!c.envelopes.some(r=>overlap(r,p.bounds)));assert.ok(!c.lots.some(l=>overlap(l.bounds,p.bounds)));
    const outer={x:sx>0?p.safe.maxX:p.safe.minX,z:sz>0?p.safe.maxZ:p.safe.minZ};
    assert.ok((outer.x-a.x)*sx+(outer.z-a.z)*sz+WALK_RADIUS*Math.SQRT2<=p.depth+1e-7);
    assert.ok(p.safe.maxX-p.safe.minX>=3&&p.safe.maxZ-p.safe.minZ>=3);
    const node=n.points.findIndex(v=>v.id===p.id);assert.ok(node>=0);
    assert.equal(n.points[node].pocket,p.safe);
    for(const i of n.adj[node]){
      const l=n.links[i];assert.ok(l.pockets.includes(p.safe)&&walkPoint(l,outer.x,outer.z));
      assert.ok(!inRect(l.safe,outer.x,outer.z));
      assert.ok(walkSegment(l,n.points[node].x,n.points[node].z,outer.x,outer.z));
    }
  }
  for(const l of c.lamps)assert.ok(c.surfaces.some(s=>s.material==='sidewalk-brick'&&inRect(s,l.x,l.z))&&!c.surfaces.some(s=>s.material==='sidewalk-concrete'&&inRect(s,l.x,l.z)));
  for(const r of c.walks){const p=vertices(r),x=p.reduce((a,b)=>a+b.x,0)/p.length,z=p.reduce((a,b)=>a+b.z,0)/p.length;assert.ok(c.surfaces.some(s=>s.material==='sidewalk-concrete'&&inRect(s,x,z)));}
});
test('manual close-by lot shrinks or omits a grass chamfer without moving anything',()=>{
  const w=generateWorld({...config,size:300}),c=compileWorld(w).streetGeometry;
  const p=c.cornerPockets.find(p=>p.id==='n-0-1:corner:1:1'),node=w.streets.nodes.find(n=>p.id.startsWith(n.id+':'));
  const sx=Math.sign(p.points[1].x-p.points[0].x);
  const road=w.streets.edges.find(e=>e.a===node.id&&w.streets.nodes.some(n=>n.id===e.b&&Math.sign(n.x-node.x)===sx));
  assert.ok(road);
  // This generated corner is positive X/Z; positive road side is block-side.
  w.streets.lots=w.streets.lots.filter(l=>l.road!==road.id||l.side!==1);
  w.streets.lots.push({id:'tight-corner-lot',road:road.id,side:1,start:R+1,width:8,depth:8});
  const changed=compileWorld(w).streetGeometry;
  assert.ok(!changed.cornerPockets.some(q=>q.id===p.id));assert.ok(changed.lots.some(l=>l.id==='tight-corner-lot'));
  assert.deepEqual(changed.lanes,c.lanes);assert.deepEqual(changed.crossings,c.crossings);assert.deepEqual(changed.vehicle,c.vehicle);
});
test('non-convex strip/pocket union rejects a diagonal chord crossing grass',()=>{
  const l={safe:{minX:0,maxX:8,minZ:0,maxZ:1.5},pockets:[{minX:0,maxX:3,minZ:0,maxZ:3}]};
  assert.ok(walkPoint(l,1,2.5)&&walkPoint(l,7,1.4));
  assert.ok(!walkSegment(l,1,2.5,7,1.4));
  assert.ok(walkSegment(l,1,2.5,2,1)&&walkSegment(l,2,1,7,1.4));
  assert.deepEqual(walkSection(l,true,1),{lo:0,hi:3});
  assert.deepEqual(walkSection(l,true,5),{lo:0,hi:1.5});
});
test('live walker can enter a new pocket via normal physical steps and turn onto the other sidewalk',()=>{
  for(const recovery of [false,true]){
    const k=new Kernel({...config,pedestrianRecovery:recovery}),c=k.world.streetGeometry,n=c.pedestrian,p=c.cornerPockets.find(p=>p.id==='n-1-1:corner:1:1');
    const i=n.points.findIndex(v=>v.id===p.id),at=n.points[i],links=n.adj[i].filter(j=>n.links[j].kind==='sidewalk');
    assert.equal(links.length,2);
    const horizontal=links.find(j=>{const l=n.links[j];return n.points[l.a].z===n.points[l.b].z;}),vertical=links.find(j=>j!==horizontal);
    const a=p.points[0],start={x:a.x+.5,z:a.z-.4},goal={x:a.x+.5,z:a.z+.6};
    k.x[0]=k.prevX[0]=start.x;k.z[0]=k.prevZ[0]=start.z;k.walkLink[0]=horizontal;k.grid.move(0,start.x,start.z);
    assert.ok(inRect(n.links[horizontal].safe,start.x,start.z));
    assert.ok(!inRect(n.links[horizontal].safe,goal.x,goal.z));
    assert.ok(k.setTarget(k.id[0],goal.x,goal.z));assert.ok(k.verify());
    const step=()=>{k.step();assert.ok(k.street.clear(0,k.x[0],k.z[0],k.x[0],k.z[0]));assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8);};
    for(let t=0;t<300&&k.arrivals===0;t++)step();
    assert.equal(k.arrivals,1);assert.ok(Math.hypot(k.x[0]-goal.x,k.z[0]-goal.z)<.11);assert.ok(k.verify());
    // Real corridor transfer from shared enlarged region; no snapping to centre.
    const target={x:a.x-.5,z:a.z+1};
    assert.ok(k.street.assign(0,[{link:horizontal,x:at.x,z:at.z,node:i},{link:vertical,...target}]));
    step();assert.equal(k.walkLink[0],vertical);
    for(let t=0;t<300&&k.arrivals===1;t++)step();
    assert.equal(k.arrivals,2);assert.ok(k.verify());
  }
});
