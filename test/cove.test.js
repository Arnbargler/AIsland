import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {BUILDING_CATALOG,transformPoint} from '../src/shared/buildings.js';
import {encodeSnapshot,decodeSnapshot,readPose,readVehiclePose,FOUR_STOREY_VERSION,HEADER,STRIDE,VEHICLE_STRIDE} from '../src/shared/protocol.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {createWalkSpace} from '../src/client/walk-camera.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,seed:42,count:1,smallApartments:2,
  cars:0,buses:0,curvedRoads:true,irregularRoads:true};
function cove(k){
  return k.world.streetGeometry.buildings.find(b=>b.recipe==='cove-v1');
}
test('a two-building draw includes one Cove with four independent double-bed households',()=>{
  const k=new Kernel({...config,residents:true,life:true,count:18});
  const b=cove(k),r=BUILDING_CATALOG[b.recipe],residents=k.residents;
  assert.deepEqual([r.width,r.depth,r.storeys,r.beds],[11,10,4,8]);
  assert.equal(b.parking.length,0);
  assert.equal(k.stats().buildings.apartmentUnits,10);
  assert.equal(k.stats().buildings.bedSlots,14);
  assert.deepEqual(b.units.map(u=>u.id),['101','201','301','401']);
  for(const u of b.units){
    const unit=b.id+':unit:'+u.id,home=residents.homes.get(unit);
    assert.equal(home.beds.length,1);
    const bed=residents.beds.get(home.beds[0]);
    assert.equal(bed.capacity,2);
    assert.equal(new Set(bed.slots.map(s=>s.id)).size,2);
    const pair=[...residents.members.get(unit)];
    assert.equal(pair.length,2);
    for(const id of pair){
      const p=residents.people.get(id);
      assert.equal(p.home.bedId,bed.id);
      assert.equal(p.partnerId,pair.find(other=>other!==id));
      assert.equal(residents.bedSlots.get(p.home.slotId).level,u.level);
      assert.ok(k.lighting.inspect(id).circuits.every(c=>c.unit===unit||c.unit===b.lighting.unit));
    }
    const devices=k.lighting.unitSlots.get(unit),windows=b.windows.filter(w=>w.unit===unit);
    assert.equal(new Set(windows.map(w=>w.style)).size,1);
    assert.ok(windows.length>=4&&windows.every(w=>devices.some(d=>d.id===w.id)));
    assert.equal(devices.filter(d=>d.device==='switch').length,7);
    const rooms=b.lighting.rooms.filter(v=>v.unit===unit);
    assert.deepEqual(rooms.map(r=>r.use).sort(),['bath','bedroom','kitchen','living']);
    assert.ok(windows.every(w=>rooms.some(r=>r.id===b.lighting.windows.find(l=>l.id===w.id).room)));
  }
  assert.ok(k.verify());
});

test('all four Cove floors are reachable, including both sides of each bed and every light switch',()=>{
  const k=new Kernel({...config,hz:30,publishHz:15,freeWalking:true}),b=cove(k);
  const all=k.lighting.slots.get(b.id).filter(s=>s.device==='switch');
  assert.equal(all.length,b.lighting.switches.length);
  k.street.choose=i=>{k.active[i]=0;return false;};
  // Use the complete walk from the seeded sidewalk spawn through the street entrance.
  for(const u of b.units){
    const unit=b.id+':unit:'+u.id;
    const targets=[...b.slots,...all].filter(s=>s.unit===unit||s.unit===b.lighting.unit&&(s.level??0)===u.level);
    for(const s of targets){
      const before=k.arrivals;
      assert.ok(k.street.plan(0,s.position.x,s.position.z,s.link),s.id);
      for(let n=0;n<6000&&k.arrivals===before;n++){
        k.step();
        if(n%16===0){
          const frame=decodeSnapshot(encodeSnapshot(k,1));
          assert.equal(frame.view.getUint16(4,true),FOUR_STOREY_VERSION);
          assert.ok(Math.abs(readPose(frame,0).elevation-k.grid.elevation(0))<.017);
        }
      }
      assert.equal(k.arrivals,before+1,s.id);
      assert.equal(k.grid.elevation(0),u.level*STOREY_HEIGHT);
      if(s.device==='switch')assert.ok(k.lighting.setBySim(0,s.id,!k.lighting.circuits.get(s.circuit).on),s.id);
      assert.ok(k.verify());
    }
  }
});

test('the fourth floor uses a single elevation byte without shifting vehicle poses',()=>{
  const k=new Kernel({...config,cars:1,count:4}),b=cove(k);
  for(let i=0;i<4;i++){
    const bed=b.slots.find(s=>s.role==='sleep'&&(s.level??0)===i);
    k.walkLink[i]=bed.link;
  }
  const frame=decodeSnapshot(encodeSnapshot(k,1));
  assert.equal(frame.bytes,HEADER+4*(STRIDE+1)+VEHICLE_STRIDE);
  assert.deepEqual([...frame.elevations],[0,85,170,255]);
  assert.deepEqual([0,1,2,3].map(i=>readPose(frame,i).elevation),[0,2.85,5.7,8.55]);
  assert.equal(readVehiclePose(frame,0).id,k.traffic.vehicles[0].id);
});

test('first person can climb all three Cove flights and descend without falling through the landings',()=>{
  const k=new Kernel(config),b=cove(k),space=createWalkSpace(k.world.bounds,b.walls,undefined,null,[b]);
  const q=(x,y)=>transformPoint(b,x-5.5,-y);
  const base=q(2.06,2.14),top=q(2.06,8.58),back=q(.77,8.58),front=q(.77,2.14);
  let p=space.drop(base.x,base.z);
  function walk(end){
    const dx=(end.x-p.x)/100,dz=(end.z-p.z)/100;
    for(let n=0;n<100;n++){
      const h=space.elevation;
      p=space.step(p.x,p.z,dx,dz);
      assert.ok(Math.abs(space.elevation-h)<.05);
    }
    assert.ok(Math.hypot(p.x-end.x,p.z-end.z)<1e-5);
  }
  for(let level=1;level<=3;level++){
    walk(top);assert.equal(space.level,level);assert.equal(space.elevation,level*STOREY_HEIGHT);
    if(level!==3){walk(back);walk(front);walk(base);}
  }
  for(let level=2;level>=0;level--){
    walk(base);assert.equal(space.level,level);
    if(level){walk(front);walk(back);walk(top);}
  }
});
