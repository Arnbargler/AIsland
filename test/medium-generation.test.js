import test from 'node:test';
import assert from 'node:assert/strict';
import {BUILDING_CATALOG,MEDIUM_HOUSES,SMALL_HOUSES,selectHomePlacements} from '../src/shared/buildings.js';
import {generateWorld,compileWorld,rng} from '../src/shared/world.js';
import {VEHICLE_PROFILES,vehicleBody} from '../src/shared/mobility.js';
import {contains,fits,overlap} from '../src/shared/planar.js';
import {compileSurfaceRelief,SURFACE_HEIGHT} from '../src/shared/surface-relief.js';

const config={layout:'streets',size:500,seed:42,curvedRoads:true,irregularRoads:true};
test('mixed homes keep roads, grocery placements and lot centres while fitting shuffled designs',()=>{
  const cfg={...config,shops:6,homes:8,mediumHomes:8};
  const a=generateWorld(cfg).streets,base=generateWorld({...config,shops:6}).streets;
  assert.deepEqual(a,generateWorld(cfg).streets);
  assert.deepEqual(a.nodes,base.nodes);assert.deepEqual(a.edges,base.edges);
  assert.deepEqual(a.buildings.slice(0,6),base.buildings);
  assert.equal(a.buildings.length,22);
  assert.equal(new Set(a.buildings.map(b=>b.lot)).size,22);
  const lots=new Map(base.lots.map(l=>[l.id,l]));
  for(const lot of a.lots){
    const original=lots.get(lot.id);
    assert.ok(Math.abs(lot.start+lot.width/2-original.start-original.width/2)<1e-8);
  }
  for(const group of [SMALL_HOUSES,MEDIUM_HOUSES]){
    const ids=new Set(group.map(d=>d.id)),selected=a.buildings.filter(b=>ids.has(b.recipe)).map(b=>b.recipe);
    assert.equal(selected.length,group.length*2);
    assert.deepEqual(new Set(selected.slice(0,group.length)),ids);
    assert.deepEqual(new Set(selected.slice(group.length)),ids);
  }
});

test('one broad plot is reserved for the widest house, narrow plots still fill after that',()=>{
  const streets=generateWorld({layout:'streets',size:300}).streets;
  streets.lots=streets.lots.slice(0,10);
  for(const [i,l] of streets.lots.entries())l.width=i?12:16;
  const selected=selectHomePlacements(streets,4,[],null,null,rng(1),6);
  assert.equal(selected.length,10);
  assert.equal(selected.find(b=>b.lot===streets.lots[0].id).recipe,'canyon-v1');
  assert.equal(selected.filter(b=>b.recipe==='canyon-v1').length,1);
  assert.throws(()=>selectHomePlacements(streets,4,[],null,null,rng(1),7),/not enough compatible lots/);
  assert.throws(()=>selectHomePlacements(streets,1,[],null,null,rng(1),500),/home count/);
});

test('all four medium homes have one car-sized bay on the right driveway axis and off the entrance path',()=>{
  const w=generateWorld({...config,mediumHomes:12});
  const g=compileWorld(JSON.parse(JSON.stringify(w))).streetGeometry;
  const relief=compileSurfaceRelief(g,w.bounds);
  assert.equal(g.parking.length,12);assert.equal(g.driveways.length,12);
  assert.equal(g.parking.filter(s=>s.local.garage).length,6);
  assert.equal(g.buildings.flatMap(b=>b.slots).filter(s=>s.role==='sleep').length,60);
  for(const b of g.buildings){
    const recipe=BUILDING_CATALOG[b.recipe],lot=g.lots.find(l=>l.id===b.lot);
    const stall=g.parking.find(s=>s.building===b.id),d=g.driveways.find(d=>d.id===stall.driveway);
    assert.equal(b.parking.length,1);
    assert.ok(fits(stall.bounds,lot.bounds));
    const body=vehicleBody({...stall.rearAxle,dx:stall.front.x,dz:stall.front.z},VEHICLE_PROFILES.car,.15);
    assert.ok(body.every(([x,z])=>contains(stall.bounds,x,z)));
    const approach=g.pedestrian.links.find(l=>l.id===b.lot+':approach');
    assert.ok(!overlap(stall.bounds,approach.safe));
    const edge=w.streets.edges.find(e=>e.id===lot.road);
    if(!edge.curve){
      const dx=d.roadPort.x-stall.center.x,dz=d.roadPort.z-stall.center.z;
      assert.ok(Math.abs(dx*b.right.x+dz*b.right.z)<1e-6);
    }
    const {x,z}=stall.center;
    if(stall.local.garage){
      assert.ok(fits(stall.bounds,b.bounds));
      assert.ok(Math.abs(relief.heightAt(x,z)-SURFACE_HEIGHT.floor)<1e-6);
    }else{
      assert.ok(recipe.offsetX>0);
      assert.ok(!overlap(stall.bounds,b.bounds));
      assert.equal(relief.sample(x,z).material,'asphalt');
      assert.ok(Math.abs(relief.heightAt(x,z)-SURFACE_HEIGHT.parking)<1e-6);
    }
  }
});
