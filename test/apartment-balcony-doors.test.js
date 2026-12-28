import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {doorLeafPose,doorExtent,crossesDoor,DOOR_SWING_SECONDS} from '../src/shared/doors.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';

function fixture(){
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:300,seed:43,count:1,cars:0,buses:0,
    curvedRoads:true,irregularRoads:true,smallApartments:2,hz:30,publishHz:15});
  const b=k.world.streetGeometry.buildings.find(b=>b.recipe==='cove-v1');
  k.street.choose=i=>{k.active[i]=0;return false;};
  k.doors.traits=()=>({rebelliousness:0});
  assert.deepEqual(b.balconyDoors.map(d=>d.level),[1,2,3]);
  return {k,b,doors:b.balconyDoors.map(d=>k.doors.doors.get(d.id))};
}
function at(k,link,x,z){
  k.walkLink[0]=link;k.x[0]=k.prevX[0]=x;k.z[0]=k.prevZ[0]=z;k.grid.move(0,x,z);
}
function local({front,right,door},x,z){
  return [door.center.x+x*right.x+z*front.x,door.center.z+x*right.z+z*front.z];
}

test('a balcony panel translates along a rotated track and blocks the actual moving slab',()=>{
  const {doors:[d]}=fixture();
  const frame={...d.b,right:{x:.8,z:-.6},front:{x:.6,z:.8}}, {slide,width}=frame.door;
  const through=(t,x)=>crossesDoor(frame,t,...local(frame,x,-1),...local(frame,x,1),WALK_RADIUS);
  assert.ok(slide<=-width);
  for(const t of [0,.5,1]){
    const p=doorLeafPose(frame,-1,t),[x,z]=local(frame,slide*t-width/2,0);
    assert.ok(Math.hypot(x-p.x,z-p.z)<1e-8);
    assert.equal(p.yaw,doorLeafPose(frame,-1,0).yaw);
    assert.ok(through(t,slide*t));
    assert.ok(Math.hypot(x-d.center.x,z-d.center.z)<=doorExtent(frame)+1e-8);
  }
  assert.ok(through(.5,0));assert.ok(!through(1,0));
});

test('a stopped occupant delays only their own balcony panel and the open leaf stays solid',()=>{
  const {k,doors:[d,other]}=fixture(),{slide}=d.b.door;
  k.active[0]=0;at(k,d.portal,...local(d.b,0,.1));
  const clear=x=>k.doors.clear(0,...local(d.b,x,-.6),...local(d.b,x,.6));
  k.doors.set(other.id,true);
  assert.ok(!clear(0));
  k.doors.set(d.id,true);k.doors.set(other.id,false);
  assert.ok(clear(0));assert.ok(!clear(slide));
  k.doors.set(d.id,false);
  for(let i=0;i<k.config.hz;i++)k.step();
  assert.deepEqual(k.doors.snapshot(),{sequence:3,open:[d.id],held:[]});
  at(k,d.portal,...local(d.b,0,-.6));
  for(let i=0;i<k.config.hz;i++)k.step();
  assert.deepEqual(k.doors.snapshot(),{sequence:4,open:[],held:[]});
});

test('an unattended slider stays open until a tidy resident passes within reach indoors',()=>{
  const {k,b,doors:[d,upstairs]}=fixture();
  const bed=b.slots.find(s=>s.unit===d.b.door.unit&&s.role==='sleep');
  at(k,bed.link,bed.position.x,bed.position.z);k.active[0]=0;
  k.doors.set(d.id,true);k.doors.set(upstairs.id,true);
  for(let i=0;i<4*k.config.hz;i++)k.step();
  assert.ok(d.open&&upstairs.open);
  const {a,b:end}=k.street.net.links[d.portal];
  const p=[a,end].map(j=>k.street.net.points[j]).find(p=>!p.balcony);
  assert.ok(k.street.plan(0,p.x,p.z,d.portal));
  for(let i=0;i<900&&!k.arrivals;i++)k.step();
  for(let i=0;i<k.config.hz;i++)k.step();
  assert.equal(k.arrivals,1);assert.equal(d.crossings,0);
  assert.equal(k.doors.stats().closedByOthers,1);
  assert.deepEqual(k.doors.snapshot().open,[upstairs.id]);
});

test('each Cove chair is reachable from the bed and back through only its own slider',()=>{
  const {k,b,doors}=fixture();
  for(const d of doors){
    const slots=b.slots.filter(s=>s.unit===d.b.door.unit);
    const bed=slots.find(s=>s.role==='sleep'),chairs=slots.filter(s=>s.role==='balcony-seat');
    assert.equal(chairs.length,2);
    assert.equal(k.street.net.links[d.portal].level,d.level);
    at(k,bed.link,bed.position.x,bed.position.z);
    for(const target of [chairs[0],bed,chairs[1],bed]){
      const before=k.arrivals,sequence=k.doors.sequence,crossings=d.crossings;
      assert.ok(k.street.plan(0,target.position.x,target.position.z,target.link));
      let paused=0;
      for(let n=0;n<900&&k.arrivals===before;n++){
        k.step();
        if(d.open&&k.tick<d.readyAt){
          assert.equal(k.x[0],k.prevX[0]);assert.equal(k.z[0],k.prevZ[0]);
          paused++;
        }
        assert.ok(!crossesDoor(d.b,Number(d.open),k.prevX[0],k.prevZ[0],k.x[0],k.z[0],WALK_RADIUS));
      }
      assert.equal(k.arrivals,before+1,target.id);
      assert.ok(paused>=DOOR_SWING_SECONDS*k.config.hz);
      assert.equal(d.crossings,crossings+1);
      for(let n=0;n<2*k.config.hz;n++)k.step();
      assert.deepEqual(k.doors.snapshot(),{sequence:sequence+2,open:[],held:[]});
      assert.ok(k.verify());
    }
  }
});
