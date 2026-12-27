import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {compileWorld,generateWorld,hitsRect} from '../src/shared/world.js';
import {contains,vertices,rotate,overlap,rect} from '../src/shared/planar.js';
import {motionPose} from '../src/shared/road-path.js';
import {compileSurfaceRelief,SURFACE_HEIGHT as H} from '../src/shared/surface-relief.js';
import {SHOP_RECIPE,BUNGALOW_RECIPE,transformPoint} from '../src/shared/buildings.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeStreetView} from '../src/client/street-view.js';
import {createWalkSpace} from '../src/client/walk-camera.js';
import {vehicleBody,VEHICLE_PROFILES,walkPoint} from '../src/shared/mobility.js';

const cfg={...DEFAULT_CONFIG,size:500,layout:'streets',curvedRoads:true,shops:6,homes:24,cars:0,buses:0};
const generated=generateWorld(cfg),compiled=compileWorld(generated).streetGeometry;
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const fixture=(k,link,p)=>{k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);};
const area=p=>{const a=p[0];return p.reduce((s,b,i)=>{const c=p[(i+1)%p.length];return s+(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);},0)/2;};
function manual(){
  const angle=.41,coords=[[-80,-80],[80,-80],[80,80],[-80,80]],nodes=coords.map(([x,z],i)=>({id:'n'+i,...rotate({x,z},angle),angle}));
  return {schemaVersion:2,id:'manual',revision:1,seed:42,bounds:{minX:-200,maxX:200,minZ:-200,maxZ:200},terrain:{type:'flat',y:0},obstacles:[],streets:{profile:'main-street-v2',nodes,edges:nodes.map((n,i)=>({id:'e'+i,a:n.id,b:nodes[(i+1)%4].id})),lots:[{id:'l0',road:'e0',side:-1,start:65,width:14,depth:18,setback:4,angle:angle+Math.PI/2+.25},{id:'l1',road:'e2',side:-1,start:65,width:14,depth:18,setback:4}],buildings:[{id:'home',lot:'l0',recipe:BUNGALOW_RECIPE},{id:'shop',lot:'l1',recipe:SHOP_RECIPE}]}};
}

test('curved generated district is deterministic, retains logical edges and attaches exact rotated lots',()=>{
  assert.deepEqual(generateWorld(cfg),generated);
  assert.deepEqual(compileWorld(JSON.parse(JSON.stringify(generated))).streetGeometry,compiled);
  const shuffled=structuredClone(generated);shuffled.streets.edges.reverse();shuffled.streets.lots.reverse();
  assert.deepEqual(compileWorld(shuffled).streetGeometry,compiled);
  assert.equal(generated.streets.edges.filter(e=>e.curve).length,2);
  assert.equal(compiled.lanes.length,2*generated.streets.edges.length);
  assert.equal(compiled.vehicle.junctions.length,generated.streets.nodes.length);
  assert.equal(compiled.lanes.filter(l=>l.motion).length,4);
  assert.ok(compiled.buildings.some(b=>b.bounds.points));
  for(const lot of compiled.lots.filter(l=>l.frame)){
    assert.ok(compiled.envelopes.every(r=>!overlap(r,lot.bounds)));
    assert.ok(compiled.lots.every(l=>l===lot||!overlap(l.bounds,lot.bounds)));
    assert.ok(compiled.walks.some(r=>r.road===lot.road&&contains(r,lot.sidewalkPort.x,lot.sidewalkPort.z)));
  }
});

test('curved asphalt, curb ramps, rotated foundations and rendered road mesh agree with paths',()=>{
  const c=compiled,r=compileSurfaceRelief(c,generated.bounds);
  near(r.patches.reduce((s,p)=>s+area(p.points),0),cfg.size**2,.002);
  const samples=[];
  for(const l of c.lanes.filter(l=>l.motion)){
    assert.ok(l.motion.length>Math.hypot(l.to.x-l.from.x,l.to.z-l.from.z)+.5);
    const headings=new Set();
    for(let i=0;i<=20;i++){
      const p=motionPose(l.motion,l.motion.length*i/20);headings.add(p.dx.toFixed(3)+','+p.dz.toFixed(3));
      near(r.heightAt(p.x,p.z),H.road);assert.equal(r.sample(p.x,p.z).material,'asphalt');samples.push(p);
    }
    assert.ok(headings.size>3);
  }
  for(const b of c.buildings.filter(b=>b.bounds.points)){
    near(r.heightAt(...Object.values(transformPoint(b,0,-3))),H.floor);
    for(const p of b.parking){near(r.heightAt(p.center.x,p.center.z),H.parking);assert.equal(r.sample(p.center.x,p.center.z).material,'asphalt');}
  }
  for(const d of c.driveways.filter(d=>d.ports)){
    const m=d.ports[Math.floor(d.ports.length/2)];
    near(r.heightAt(m.road.x,m.road.z),H.road,.0002);
    near(r.heightAt(m.curb.x,m.curb.z),H.loweredCurb,.0002);
    near(r.heightAt(m.verge.x,m.verge.z),H.sidewalk,.0002);
    assert.equal(r.sample((m.curb.x+m.verge.x)/2,(m.curb.z+m.verge.z)/2).material,'sidewalk-brick');
  }
  const view=makeStreetView(generated,()=>{},undefined,{themeManaged:true});
  try{
    view.group.updateMatrixWorld(true);
    const ray=new THREE.Raycaster(),tops=view.group.children.filter(m=>m.material?.name==='asphalt');
    for(const p of samples.filter((_,i)=>i%6===0)){
      ray.set(new THREE.Vector3(p.x,3,p.z),new THREE.Vector3(0,-1,0));
      near(ray.intersectObjects(tops)[0].point.y,0,.0001);
    }
  }finally{view.dispose();}
});

test('authored non-cardinal junctions and independently rotated lots validate real geometry and permit doorway trips',()=>{
  const w=manual(),c=compileWorld(w).streetGeometry,b=c.buildings.find(b=>b.id==='home'),lot=c.lots.find(l=>l.id==='l0');
  near(Math.atan2(b.front.z,b.front.x),w.streets.lots[0].angle);
  assert.ok(b.bounds.points&&b.walls.every(r=>r.points));
  assert.ok(vertices(b.bounds).every(p=>contains(lot.footprint,p.x,p.z)));
  assert.ok(c.crossings.every(r=>r.points));
  const r=compileSurfaceRelief(c,w.bounds);
  near(r.patches.reduce((s,p)=>s+area(p.points),0),400**2,.002);
  // AABB corners are not real building solids; rotated walls must still stop a sweep.
  assert.ok(!contains(b.bounds,b.bounds.minX+.001,b.bounds.minZ+.001));
  const wall=b.walls.find(r=>r.id.includes('back-wall'))??b.walls[0],p=vertices(wall);
  const center={x:p.reduce((s,q)=>s+q.x,0)/p.length,z:p.reduce((s,q)=>s+q.z,0)/p.length};
  assert.ok(hitsRect(center.x,center.z,center.x,center.z,wall,.01));
  const space=createWalkSpace(w.bounds,[wall],.01);assert.equal(space.clear(center.x,center.z),false);
  const k=new Kernel({...DEFAULT_CONFIG,count:1,layout:'streets',cars:0,buses:0},w),n=k.street.net;
  const source=n.links.findIndex(l=>l.id===lot.id+':approach'),slot=b.slots.find(s=>s.role==='sleep');
  fixture(k,source,lot.sidewalkPort);assert.ok(k.setTarget(k.id[0],slot.position.x,slot.position.z));
  assert.ok(k.street.routes[0].some(p=>n.links[p.link].kind==='doorway'));
  for(let i=0;i<4000&&!k.arrivals;i++){k.step();assert.ok(walkPoint(n.links[k.walkLink[0]],k.x[0],k.z[0]));}
  assert.equal(k.arrivals,1);assert.ok(k.verify());
  const invalid=structuredClone(w);invalid.streets.lots[0].setback=0;assert.throws(()=>compileWorld(invalid),/lot overlap/);
  const bad=structuredClone(w);bad.streets.nodes[0].angle+=.1;assert.throws(()=>compileWorld(bad),/port alignment/);
});

test('one walker follows a bent sidewalk into a rotated building and a bus really rounds the curve',()=>{
  const b=compiled.buildings.find(b=>b.bounds.points),lot=compiled.lots.find(l=>l.id===b.lot);
  const k=new Kernel({...cfg,count:1,cars:0,buses:1},generated),n=k.street.net;
  const source=n.links.findIndex(l=>l.id.startsWith(lot.road+':walk:'+lot.side+':')&&l.kind==='sidewalk'),p=n.points[n.links[source].a];
  fixture(k,source,p);
  const slot=b.slots.find(s=>s.role==='sleep'||s.role==='browse');
  assert.ok(k.setTarget(k.id[0],slot.position.x,slot.position.z));
  assert.ok(k.street.routes[0].filter(p=>n.links[p.link].kind==='sidewalk').length>2);
  const v=k.traffic.vehicles[0],l=k.traffic.lanes.find(l=>l.road===lot.road&&l.motion);
  v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.s=2;v.pose=motionPose(l.motion,v.s);v.body=vehicleBody(v.pose,v.profile);v.speed=0;v.next=l.turns[0];k.traffic.grid.move(v.slot,v.pose.x,v.pose.z);
  let headings=new Set(),completed=false;
  for(let i=0;i<6500&&(!k.arrivals||!completed);i++){
    k.step();
    if(v.lane===l&&v.phase==='lane')headings.add(v.pose.dx.toFixed(2)+','+v.pose.dz.toFixed(2));else completed=true;
    if(i%60===0)assert.ok(k.verify());
  }
  assert.ok(k.arrivals>0&&completed&&headings.size>5);assert.ok(k.verify());
});

test('malformed or physically too tight authored curves fail fast',()=>{
  const w=structuredClone(generated),e=w.streets.edges.find(e=>e.curve);
  e.curve[0].c1.z+=10; e.curve[0].c1.x+=10;
  assert.throws(()=>compileWorld(w),/curve tangent/);
  const tight=structuredClone(generated),r=tight.streets.edges.find(e=>e.curve),p=r.curve[0].end;
  if(r.id.endsWith('-x')){p.z+=45;r.curve[0].c2.z+=45;r.curve[1].c1.z+=45;}else{p.x+=45;r.curve[0].c2.x+=45;r.curve[1].c1.x+=45;}
  assert.throws(()=>compileWorld(tight),/radius|envelope|curve/);
});

test('explicit curve ports join differently rotated junctions, with live bus continuation and protected crossing',()=>{
  const w=manual(),s=w.streets;
  s.lots=[];s.buildings=[];
  const coords=[[-80,-80],[80,-80],[80,80],[-80,80]];
  s.nodes=coords.map(([x,z],i)=>({id:'n'+i,x,z,angle:i===1?.25:0}));
  // Make n1 a true junction; the other two-arm nodes are continuous driving lanes.
  const branch=rotate({x:75,z:0},s.nodes[1].angle);
  s.nodes.push({id:'n4',x:s.nodes[1].x+branch.x,z:s.nodes[1].z+branch.z,angle:s.nodes[1].angle});
  s.edges.push({id:'e4',a:'n1',b:'n4',ports:[0,2]});
  const dirs=[[1,0],[0,1],[-1,0],[0,-1]],lead=6.72+8;
  for(const [i,ports] of [[0,[0,2]],[1,[1,3]]]){
    const e=s.edges[i],a=s.nodes[i],b=s.nodes[i+1],u=rotate({x:dirs[ports[0]][0],z:dirs[ports[0]][1]},a.angle),v=rotate({x:dirs[ports[1]][0],z:dirs[ports[1]][1]},b.angle);
    e.ports=ports;e.curve=[{c1:{x:a.x+u.x*(lead+42),z:a.z+u.z*(lead+42)},c2:{x:b.x+v.x*(lead+42),z:b.z+v.z*(lead+42)}}];
  }
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:400,count:1,cars:0,buses:1},w),c=k.world.streetGeometry,t=k.traffic;
  assert.ok(Object.isFrozen(k.world.definition.streets.edges[0].curve[0].c1));
  const l=t.lanesBySegment.get('e0-lane-1'),out=t.lanesBySegment.get('e1-lane-1'),turn=l.turns.find(t=>t.junction.id==='n1'&&t.to===out);
  assert.ok(turn&&turn.to.motion);
  const v=t.vehicles[0];v.lane.occupants.delete(v.slot);v.lane=l;l.occupants.add(v.slot);v.s=l.stops.bus-.5;v.pose=motionPose(l.motion,v.s);v.body=vehicleBody(v.pose,v.profile);v.speed=0;v.next=turn;t.grid.move(v.slot,v.pose.x,v.pose.z);
  const n=k.street.net,link=n.links.findIndex(l=>l.id.startsWith('e3:walk:')),p=n.points[n.links[link].a];fixture(k,link,p);assert.ok(k.setTarget(k.id[0],p.x,p.z));k.active[0]=0;
  let granted=false;
  for(let i=0;i<1600;i++){
    k.step();if(v.grant?.turn===turn){granted=true;assert.ok(turn.crossings.every(c=>c.locks.has(v.slot)));}
    if(i%30===0)assert.ok(k.verify());
    if(granted&&v.lane===turn.to&&!v.grant)break;
  }
  assert.ok(granted&&v.lane===turn.to&&!v.grant&&k.verify(),JSON.stringify({granted,phase:v.phase,lane:v.lane.id,target:turn.to.id,s:v.s,reason:v.reason,speed:v.speed,pose:v.pose,stop:l.stops.bus,blocker:v.blocker}));
  const relief=compileSurfaceRelief(c,w.bounds);
  near(relief.patches.reduce((s,p)=>s+area(p.points),0),400**2,.002);
});
