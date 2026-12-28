import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {BUILDING_CATALOG,SMALL_SHOPS,MEDIUM_SHOPS} from '../src/shared/buildings.js';
import {WALK_RADIUS,VEHICLE_PROFILES,vehicleBody,inRect} from '../src/shared/mobility.js';
import {overlap,fits} from '../src/shared/planar.js';
import {makeBuildingView} from '../src/client/building-view.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:500,shops:4,mediumShops:1,curvedRoads:true,irregularRoads:true,cars:0,buses:0,count:1};
test('medium shop placement shares the compiler, fits four bays and keeps street geometry independent',()=>{
  const w=generateWorld(config),base=generateWorld({...config,shops:0,mediumShops:0});
  assert.deepEqual(w,generateWorld(config));
  assert.deepEqual(w.streets.nodes,base.streets.nodes);assert.deepEqual(w.streets.edges,base.streets.edges);
  const g=compileWorld(w).streetGeometry;
  assert.deepEqual(g,compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry);
  assert.deepEqual(new Set(g.buildings.map(b=>b.recipe)),new Set([...SMALL_SHOPS,...MEDIUM_SHOPS].map(d=>d.id)));
  const b=g.buildings.find(b=>b.size==='medium'),r=BUILDING_CATALOG[b.recipe],lot=g.lots.find(l=>l.id===b.lot);
  assert.deepEqual([r.width,r.depth],[12,10]);assert.equal(b.parking.length,4);assert.equal(b.door.leaves,2);
  const tables=b.furniture.filter(f=>f.model==='restaurant-table-v1');assert.equal(tables.length,5);
  for(const f of tables){assert.equal(f.slots.filter(s=>s.role==='dine').length,4);assert.equal(f.parts.filter(p=>/^chair-\d-seat$/.test(p.id)).length,4);}
  assert.deepEqual(b.slots.filter(s=>s.role==='work').map(s=>s.job).sort(),['cook','server','server']);
  for(const stall of g.parking.filter(s=>s.building===b.id)){
    assert.ok(fits(stall.bounds,lot.bounds));assert.ok(!overlap(stall.bounds,b.bounds));
    const car=vehicleBody({...stall.rearAxle,dx:stall.front.x,dz:stall.front.z},VEHICLE_PROFILES.car,.15);
    assert.ok(car.every(([x,z])=>inRect(stall.bounds,x,z)));
    const d=g.driveways.find(d=>d.id===stall.driveway);assert.ok(d);
    assert.ok(!g.crossings.some(r=>overlap(r,d.bounds)));
    assert.ok(!g.lamps.some(l=>inRect(d.bounds,l.x,l.z)));
    assert.ok(!overlap(stall.bounds,g.pedestrian.links.find(l=>l.id===lot.id+':approach').bounds));
  }
});
test('every Maple Table chair, service counter and kitchen work position is reachable through the real entrance and back',()=>{
  const k=new Kernel(config),g=k.world.streetGeometry,b=g.buildings.find(b=>b.recipe==='maple-table-v1');
  const lot=g.lots.find(l=>l.id===b.lot),link=k.street.net.links.findIndex(l=>l.id===lot.id+':approach'),p=lot.sidewalkPort;
  k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=link;k.grid.move(0,p.x,p.z);
  for(const s of b.slots)for(const target of [s.position,p]){
    const before=k.arrivals;assert.ok(k.setTarget(k.id[0],target.x,target.z),s.id);
    for(let t=0;t<3600&&k.arrivals===before;t++){
      k.step();assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-8);
    }
    assert.equal(k.arrivals,before+1,s.id);assert.ok(Math.hypot(k.x[0]-target.x,k.z[0]-target.z)<.15,s.id);assert.ok(k.verify(),s.id);
  }
  assert.equal(k.stats().buildings.entries,b.slots.length);assert.equal(k.stats().buildings.exits,b.slots.length);
});
test('restaurant uses independent switch IDs, separate room shading, and actual reachable switches',()=>{
  const k=new Kernel(config),b=k.world.streetGeometry.buildings.find(b=>b.recipe==='maple-table-v1');
  const view=makeBuildingView([b],()=>{},undefined,{themeManaged:true});
  try{
    assert.equal(b.lighting.circuits.length,3);assert.equal(new Set(b.lighting.circuits.map(c=>c.id)).size,3);
    view.group.updateMatrixWorld(true);
    const meshes=view.group.children.filter(m=>m.isMesh&&!m.isInstancedMesh&&!m.material.transparent);
    const samples=[-4,-8.6].map(z=>{
      const start=new THREE.Vector3(b.origin.x+b.front.x*z,1.3,b.origin.z+b.front.z*z);
      return new THREE.Raycaster(start,new THREE.Vector3(0,-1,0)).intersectObjects(meshes,false)[0];
    });
    assert.ok(samples.every(h=>h&&h.object.geometry.attributes.lightZone.getX(h.face.a)>0));
    assert.notEqual(...samples.map(h=>h.object.geometry.attributes.lightZone.getX(h.face.a)));
    for(const sw of b.lighting.switches){
      const f=b.lighting.fixtures.filter(x=>x.circuit===sw.circuit);
      const eye=new THREE.Vector3(sw.approach.x,1.65,sw.approach.z),target=new THREE.Vector3(sw.position.x,sw.local.y,sw.position.z);
      const on=sw.role==='inside',ray=new THREE.Ray(eye,target.sub(eye).normalize());
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on});
      const others=b.lighting.fixtures.filter(s=>s.circuit!==sw.circuit).map(f=>[f.id,view.lighting.activeSources.has(f.id)]);
      assert.ok(view.setLight(sw.circuit,!on));assert.ok(f.every(x=>view.lighting.activeSources.has(x.id)===!on));
      assert.ok(others.every(([id,on])=>view.lighting.activeSources.has(id)===on));
      assert.ok(view.setLight(sw.circuit,on));
    }
  }finally{view.dispose();}
});
test('restaurant hires three distinct staff, and diners claim a real seat and finish a timed visit',()=>{
  const k=new Kernel({...config,count:10,shops:0,activities:true,residents:true}),a=k.activities;
  const b=k.world.streetGeometry.buildings[0],v=a.venues.get(b.id),s=v.slots.find(s=>s.role==='dine');
  assert.equal(v.visitorLimit,20);
  assert.equal(k.residents.jobs.size,3);assert.equal(k.residents.jobOwners.size,3);
  for(let i=0;i<k.count;i++){a.cancel(k.id[i]);k.active[i]=0;}
  const i=0,id=k.id[i],r=a.record(id),link=k.street.net.links[s.link],p=k.street.net.points[link.a];
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=s.link;k.grid.move(i,p.x,p.z);
  a.join(r,v);assert.ok(a.travel(i,r,s,'dine'));assert.equal(a.travel(1,a.record(k.id[1]),s,'dine'),false);
  for(let t=0;t<1800&&r.phase==='travel';t++)k.step();
  assert.equal(r.kind,'dine');assert.equal(r.phase,'using');assert.equal(k.active[i],0);
  assert.equal(a.counters.dines,1);assert.equal(a.claims.get(s.id),id);assert.ok(k.verify());
  const due=r.due;while(k.tick<due)k.step();
  assert.ok(r.history.some(h=>h.action==='finished dine'));assert.ok(k.verify());
});
