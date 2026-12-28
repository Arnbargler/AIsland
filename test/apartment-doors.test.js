import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {DOOR_SWING_SECONDS,crossesDoor} from '../src/shared/doors.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:1,cars:0,buses:0,
  curvedRoads:true,irregularRoads:true,smallApartments:2,hz:30,publishHz:15};

function at(k,link,x,z){
  k.walkLink[0]=link;k.x[0]=k.prevX[0]=x;k.z[0]=k.prevZ[0]=z;k.grid.move(0,x,z);
}

test('each unit door opens and closes on the correct floor on trips to a bed and back',()=>{
  const k=new Kernel(config),g=k.world.streetGeometry;
  k.street.choose=i=>{k.active[i]=0;return false;};
  k.doors.traits=()=>({rebelliousness:0});
  assert.equal(k.doors.doors.size,g.buildings.reduce((n,b)=>n+1+b.units.length+(b.balconyDoors?.length??0),0));
  for(const b of g.buildings){
    const port=g.lots.find(l=>l.id===b.lot).sidewalkPort;
    const approach=k.street.net.links.findIndex(l=>l.id===b.lot+':approach');
    at(k,approach,port.x,port.z);
    assert.equal(b.units.length,b.unitDoors.length);
    for(const panel of b.unitDoors){
      const d=k.doors.doors.get(panel.id);
      const bed=b.slots.find(s=>s.unit===panel.unit&&s.role==='sleep');
      assert.equal(panel.number,b.units.find(u=>panel.unit===b.id+':unit:'+u.id).id);
      assert.equal(d.level,bed.level??0);
      const portal=k.street.net.links[d.portal];
      assert.equal(portal.kind,'interior');assert.equal(portal.level??0,d.level);
      for(const dest of [bed,{position:port,link:approach}]){
        const before=k.arrivals,crossings=d.crossings;
        assert.ok(k.street.plan(0,dest.position.x,dest.position.z,dest.link));
        let opened=0;
        for(let n=0;n<2200&&k.arrivals===before;n++){
          k.step();
          for(const event of k.doors.drain()?.changes??[]){
            if(event.id===b.door.id)continue;
            assert.equal(event.id,d.id);assert.equal(event.held,false);
            if(event.open){
              assert.equal(opened,0);opened=k.tick;
              assert.equal(k.street.net.links[k.walkLink[0]].level??0,d.level);
            }
          }
          if(opened&&k.tick-opened<config.hz*DOOR_SWING_SECONDS){
            assert.equal(k.x[0],k.prevX[0]);assert.equal(k.z[0],k.prevZ[0]);
          }
          if(k.walkLink[0]===d.portal)
            assert.ok(!crossesDoor(d.b,Number(d.open),k.prevX[0],k.prevZ[0],k.x[0],k.z[0],WALK_RADIUS));
        }
        assert.equal(k.arrivals,before+1,d.id);
        assert.ok(opened);assert.equal(d.crossings,crossings+1);
        for(let n=0;n<2*config.hz;n++)k.step();
        assert.deepEqual(k.doors.snapshot().open,[]);
        k.doors.drain();assert.ok(k.verify());
      }
    }
  }
});

test('a private panel can be clicked independently and only same-floor occupants defer closing',()=>{
  const k=new Kernel(config),b=k.world.streetGeometry.buildings[0];
  const bottom=b.unitDoors[0],top=b.unitDoors.find(u=>u.level>0&&u.center.x===bottom.center.x&&u.center.z===bottom.center.z);
  const d=k.doors.doors.get(top.id),{center,front}=top;
  k.active[0]=0;
  const stand=distance=>at(k,d.portal,center.x+distance*front.x,center.z+distance*front.z);
  stand(.1);
  const opposite=[center.x-.53*front.x,center.z-.53*front.z];
  assert.ok(!k.doors.clear(0,k.x[0],k.z[0],...opposite));
  k.doors.set(bottom.id,true);
  assert.ok(!k.doors.clear(0,k.x[0],k.z[0],...opposite));
  k.doors.set(top.id,true);k.doors.set(bottom.id,false);
  assert.deepEqual(k.doors.snapshot(),{sequence:3,open:[top.id],held:[]});
  assert.ok(k.doors.clear(0,k.x[0],k.z[0],...opposite));
  k.doors.set(top.id,false);
  for(let n=0;n<2*config.hz;n++)k.step();
  assert.ok(d.open);
  stand(.56);
  for(let n=0;n<config.hz;n++)k.step();
  assert.deepEqual(k.doors.snapshot(),{sequence:4,open:[],held:[]});
});

test('roommates pass through the same apartment door on simultaneous trips in opposite directions',()=>{
  const k=new Kernel({...config,seed:43,count:14,residents:true,pedestrianRecovery:true,freeWalking:true});
  const b=k.world.streetGeometry.buildings.find(b=>b.recipe==='cove-v1'),net=k.street.net;
  const starts=new Map();
  for(const d of b.unitDoors)for(const id of k.residents.members.get(d.unit)){
    const i=k.slots.get(id);
    starts.set(i,{position:{x:k.x[i],z:k.z[i]},link:k.walkLink[i]});
  }
  // Let each person reach the real target and remain there until the
  // next departure. All movements, including stepping aside, use the kernel.
  k.street.choose=i=>{k.active[i]=0;return false;};
  const yielding=new Set();
  function arrive(total){
    for(let n=0;n<15000&&k.arrivals<total;n++){
      k.step();
      for(const i of starts.keys()){
        const wait=net.links[k.walkLink[i]].hallWait;
        if(wait&&Math.hypot(k.x[i]-wait.side.x,k.z[i]-wait.side.z)<.05)yielding.add(i);
      }
    }
    assert.equal(k.arrivals,total);assert.ok(k.verify());
  }
  arrive(14);
  const port=net.points.findIndex(p=>p.id===b.lot+':walk'),p=net.points[port];
  const outside=net.adj[port].find(j=>net.links[j].kind==='sidewalk'&&net.links[j].length>4);
  const l=net.links[outside],q=net.points[l.a===port?l.b:l.a];
  const destinations=new Map();
  for(const d of b.unitDoors){
    const [a,c]=[...k.residents.members.get(d.unit)].sort((a,b)=>a-b);
    const i=k.slots.get(a),j=k.slots.get(c),t=(4-d.level*.96)/l.length;
    assert.ok(k.street.plan(i,p.x+(q.x-p.x)*t,p.z+(q.z-p.z)*t,outside));
    destinations.set(i,k.residents.bedSlots.get(k.residents.people.get(a).home.slotId));
    destinations.set(j,starts.get(j));
  }
  arrive(18);
  for(const [i,{position,link}] of destinations)assert.ok(k.street.plan(i,position.x,position.z,link));
  arrive(26);
  assert.equal(yielding.size,4);
  for(const door of b.unitDoors)assert.equal(k.doors.doors.get(door.id).crossings,5);
});
