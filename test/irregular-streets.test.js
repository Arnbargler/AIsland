import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {overlap,contains} from '../src/shared/planar.js';
import {vehicleBody,WALK_RADIUS,walkPoint} from '../src/shared/mobility.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {compileSurfaceRelief,SURFACE_HEIGHT as H} from '../src/shared/surface-relief.js';

function manual(){
  const angles=[.13,2.2,4.1],nodes=[{id:'center',x:0,z:0,headings:angles}],edges=[];
  angles.forEach((a,i)=>{
    nodes.push({id:'end'+i,x:100*Math.cos(a),z:100*Math.sin(a),headings:[a+Math.PI]});
    edges.push({id:'road'+i,a:'center',b:'end'+i});
  });
  return {schemaVersion:2,id:'irregular-fixture',revision:1,seed:42,bounds:{minX:-200,maxX:200,minZ:-200,maxZ:200},terrain:{type:'flat',y:0},obstacles:[],streets:{profile:'main-street-v2',nodes,edges,lots:[{id:'plot',road:'road0',side:1,start:40,width:12,depth:18}]}};
}
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const area=p=>p.reduce((s,q,i)=>{const r=p[(i+1)%p.length];return s+(q.x-p[0].x)*(r.z-p[0].z)-(q.z-p[0].z)*(r.x-p[0].x);},0)/2;
const cfg={...DEFAULT_CONFIG,layout:'streets',count:1,size:400,cars:0,buses:1};
test('authored skewed Y and terminal bulbs share exact asphalt, guides and lane connectors',()=>{
  const w=manual(),c=compileWorld(w).streetGeometry,n=c.pedestrian;
  const shuffled=structuredClone(w);shuffled.streets.nodes.reverse();shuffled.streets.edges.reverse();
  assert.deepEqual(compileWorld(shuffled).streetGeometry,c);
  assert.equal(c.vehicle.junctions.filter(j=>j.terminal).length,3);
  const terminals=c.vehicle.junctions.filter(j=>j.terminal),center=c.vehicle.junctions.find(j=>j.id==='center');
  assert.ok(center.reach<10,'ordinary skewed Y stays compact');
  assert.equal(c.crossings.length,3);
  assert.equal(c.markings.filter(m=>m.kind==='stop').length,3);
  assert.ok(center.markedCrossings&&terminals.every(j=>!j.markedCrossings));
  for(const j of terminals){
    assert.ok(j.reach<10,'terminal bulb is independently compact');
    const envelopes=c.envelopes.filter(r=>r.id===j.id);
    assert.ok(!c.crossings.some(r=>r.id.startsWith(j.id+'-cross-')));
    assert.ok(!c.markings.some(m=>m.kind==='crossing'&&envelopes.some(r=>overlap(r,m))));
    assert.ok(!n.links.some(l=>l.id.startsWith(j.id+':')&&l.kind==='crossing'));
  }
  const relief=compileSurfaceRelief(c,w.bounds);
  near(relief.patches.reduce((sum,p)=>sum+area(p.points),0),400**2,.002);
  const road=c.surfaces.filter(r=>r.material==='asphalt'&&!r.relief);
  for(const j of c.vehicle.junctions){
    const template=c.vehicle.templates[j.template];
    assert.equal(j.turns.length,j.terminal?1:6);
    for(const t of j.turns){
      const a=c.lanes.find(l=>l.id===t.fromLane),b=c.lanes.find(l=>l.id===t.toLane),p=template.paths[t.index],first=p.poses[0],last=p.poses.at(-1);
      near(a.to.x,j.x+first.x);near(a.to.z,j.z+first.z);near(b.from.x,j.x+last.x);near(b.from.z,j.z+last.z);
      assert.equal(j.terminal,p.kind==='uturn');
      if(j.terminal)assert.deepEqual(p.crossArms,[]);
      else assert.ok(p.crossArms.includes(p.from)&&p.crossArms.includes(p.to));
      for(const q of p.poses.filter((_,i)=>i%13===0)){
        const x=j.x+q.x,z=j.z+q.z;
        assert.equal(relief.sample(x,z).material,'asphalt');near(relief.heightAt(x,z),H.road);
      }
      for(const other of p.conflicts)assert.ok(template.paths[other].conflicts.includes(t.index));
    }
  }
  for(const l of n.links.filter(l=>l.id.includes(':perimeter-link:')||l.id.includes(':mouth:'))){
    assert.ok(road.every(r=>!overlap(l.safe,r,WALK_RADIUS,true)),l.id);
    for(const idx of [l.a,l.b])assert.ok(contains(l.safe,n.points[idx].x,n.points[idx].z),l.id);
    const p=n.points[l.a],q=n.points[l.b];for(const t of [0,.25,.5,.75,1])assert.equal(relief.sample(p.x+(q.x-p.x)*t,p.z+(q.z-p.z)*t).material,'sidewalk-concrete',l.id);
  }
  const invalid=structuredClone(w);invalid.streets.nodes[0].headings[1]=.3;
  assert.throws(()=>compileWorld(invalid),/closer than 55/);
});
test('live bus enters a dead end, makes a physical U-turn and releases its turn grant without crossing locks',()=>{
  const k=new Kernel(cfg,manual()),t=k.traffic,v=t.vehicles[0],l=t.lanes.find(l=>l.id==='road0-lane-1'),turn=l.turns[0];
  assert.equal(turn.path.kind,'uturn');assert.notEqual(turn.from,turn.to);assert.deepEqual(turn.crossings,[]);
  v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.s=l.stops.bus-.5;
  v.pose={x:l.from.x+l.dx*v.s,z:l.from.z+l.dz*v.s,dx:l.dx,dz:l.dz};v.body=vehicleBody(v.pose,v.profile);v.speed=0;v.next=turn;t.grid.move(v.slot,v.pose.x,v.pose.z);
  const n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith('road2:walk:')),p=n.points[n.links[link].a];
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);assert.ok(k.setTarget(k.id[0],p.x,p.z));k.active[0]=0;
  let granted=false,prev=v.pose,headings=new Set();
  for(let i=0;i<2400;i++){
    k.step();assert.ok(Math.hypot(v.pose.x-prev.x,v.pose.z-prev.z)<.2);prev=v.pose;
    if(v.grant?.turn===turn){granted=true;assert.ok(turn.crossings.every(c=>c.locks.has(v.slot)));headings.add(Math.atan2(v.pose.dz,v.pose.dx).toFixed(1));}
    if(i%60===0)assert.ok(k.verify());
    if(v.lane===turn.to&&!v.grant)break;
  }
  assert.ok(granted&&headings.size>20&&v.lane===turn.to&&!v.grant&&k.verify());
});
test('walker can travel from one arm of skewed junction to a terminal sidewalk and no graph link crosses walls',()=>{
  const k=new Kernel({...cfg,buses:0},manual()),n=k.street.net;
  const start=n.links.findIndex(l=>l.id.startsWith('road1:walk:')),p=n.points[n.links[start].a];
  const dest=n.points.find(p=>p.id==='end0:mouth:0:1:core');
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=start;k.grid.move(0,p.x,p.z);
  assert.ok(k.setTarget(k.id[0],dest.x,dest.z));
  for(let i=0;i<20000&&!k.arrivals;i++){k.step();assert.ok(walkPoint(n.links[k.walkLink[0]],k.x[0],k.z[0]));}
  assert.equal(k.arrivals,1);assert.ok(k.verify());
});
test('an acute authored intersection expands only as much as needed, with all car and bus turn radius constraints',()=>{
  const w=manual(),angles=[0,55*Math.PI/180,Math.PI,1.5*Math.PI];
  w.streets.nodes=[{id:'center',x:0,z:0,headings:angles}];w.streets.edges=[];w.streets.lots=[];
  angles.forEach((a,i)=>{
    w.streets.nodes.push({id:'end'+i,x:100*Math.cos(a),z:100*Math.sin(a),headings:[a+Math.PI]});
    w.streets.edges.push({id:'road'+i,a:'center',b:'end'+i});
  });
  const c=compileWorld(w).streetGeometry,j=c.vehicle.junctions.find(j=>j.id==='center'),base=compileWorld(manual()).streetGeometry.vehicle.junctions.find(j=>j.id==='center');
  assert.ok(j.reach>base.reach&&j.reach<18);assert.equal(j.turns.length,12);
  assert.equal(c.crossings.length,4);
  assert.equal(c.markings.filter(m=>m.kind==='stop').length,4);
  const paths=c.vehicle.templates[j.template].paths;
  assert.ok(paths.every(p=>p.radius===null||p.radius>=3.6));
  const relief=compileSurfaceRelief(c,w.bounds);
  for(const p of paths)for(const q of p.poses.filter((_,i)=>i%19===0)){
    const body=vehicleBody(q,{width:2.3,front:4.1,rear:1},.12);
    for(const [x,z] of body)assert.equal(relief.sample(x+j.x,z+j.z).material,'asphalt');
  }
});
test('strict pedestrian graph walks around the bulb instead of crossing its road',()=>{
  const k=new Kernel({...cfg,buses:0},manual()),n=k.street.net;
  const from=n.points.find(p=>p.id==='end0:mouth:0:1:core'),to=n.points.find(p=>p.id==='end0:mouth:0:-1:core');
  const start=n.links.findIndex(l=>l.id.startsWith('end0:perimeter-link:')&&[l.a,l.b].some(i=>n.points[i]===from));
  assert.ok(start>=0);
  k.x[0]=k.prevX[0]=from.x;k.z[0]=k.prevZ[0]=from.z;k.walkLink[0]=start;k.grid.move(0,from.x,from.z);
  assert.ok(k.setTarget(k.id[0],to.x,to.z));
  const route=k.street.routes[0].map(p=>n.links[p.link]);
  assert.ok(route.filter(l=>l.id.startsWith('end0:perimeter-link:')).length>3&&route.every(l=>l.id.startsWith('end0:')&&l.kind!=='crossing'),route.map(l=>l.id).join(' → '));
  for(let i=0;i<2400&&!k.arrivals;i++){
    k.step();assert.ok(walkPoint(n.links[k.walkLink[0]],k.x[0],k.z[0]));
  }
  assert.equal(k.arrivals,1);assert.ok(k.verify());
});
test('seeded irregular layout has diagonal, curved and terminal roads and preserves explicit grid mode',()=>{
  const config={layout:'streets',size:500,seed:42,curvedRoads:true,irregularRoads:true,homes:30,shops:10};
  const w=generateWorld(config),c=compileWorld(w).streetGeometry;
  assert.deepEqual(generateWorld(config),w);
  assert.notDeepEqual(generateWorld({...config,seed:7}).streets.nodes,w.streets.nodes);
  assert.ok(w.streets.edges.some(e=>e.id.startsWith('diagonal-')));
  assert.equal(w.streets.edges.filter(e=>e.curve).length,2);
  assert.ok(c.vehicle.junctions.some(j=>j.terminal));
  assert.ok(c.buildings.some(b=>b.bounds.points));assert.equal(c.buildings.length,40);
  assert.equal(c.lanes.length,w.streets.edges.length*2);
  const grid=generateWorld({...config,irregularRoads:false});
  assert.ok(grid.streets.nodes.every(n=>!n.headings));assert.ok(!grid.streets.edges.some(e=>e.id.startsWith('diagonal-')));
});
