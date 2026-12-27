import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {createService} from '../src/server/index.js';
import {compileWorld} from '../src/shared/world.js';
import {crossesDoor,doorLeafWidth,DOOR_SWING_SECONDS} from '../src/shared/doors.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';

const config={...DEFAULT_CONFIG,layout:'streets',homes:4,shops:1,count:1,size:500,cars:0,buses:0};
function place(k,i,p,linkId){
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.grid.move(i,p.x,p.z);
  k.walkLink[i]=k.street.net.links.findIndex(l=>l.id===linkId);
  assert.ok(k.walkLink[i]>=0);
}
function local(b,z){
  return {x:b.door.center.x+z*b.front.x,z:b.door.center.z+z*b.front.z};
}
function depth(k,b){
  return (k.x[0]-b.door.center.x)*b.front.x+(k.z[0]-b.door.center.z)*b.front.z;
}
for(const hz of [30,120])test('exterior doors give full swing lead on entry and exit, '+hz+' Hz',()=>{
  const k=new Kernel({...config,hz,publishHz:15,irregularRoads:hz===30,curvedRoads:hz===30});
  const g=k.world.streetGeometry;
  assert.deepEqual(k.stats().doors,{total:5,open:0,held:0});
  assert.equal(new Set(g.buildings.map(b=>b.recipe)).size,5);
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
    place(k,0,p,lot.id+':approach');k.speed[0]=1.70;
    const target=b.slots.find(s=>s.role===(b.kind==='home'?'sleep':'browse')).position;
    for(const q of [target,p]){
      const before=k.arrivals;
      assert.ok(k.setTarget(1,q.x,q.z));
      let openAt=null,closedAt=null,lastInSwing=null;
      for(let n=0;n<hz*40&&k.arrivals===before;n++){
        k.step();
        const delta=k.doors.drain();
        if(delta){
          const [change]=delta.changes;
          assert.equal(delta.changes.length,1);
          assert.equal(change.id,b.door.id);
          assert.equal(change.held,false);
          if(change.open){assert.equal(openAt,null);openAt=k.tick;}
          else {assert.equal(closedAt,null);closedAt=k.tick;}
        }
        const z=depth(k,b);
        if(z>=-WALK_RADIUS&&z<=doorLeafWidth(b.door)+WALK_RADIUS){
          assert.ok(openAt!==null&&k.tick-openAt>=hz*DOOR_SWING_SECONDS,b.recipe);
          assert.equal(closedAt,null);
          assert.ok(!crossesDoor(b,1,k.prevX[0],k.prevZ[0],k.x[0],k.z[0],WALK_RADIUS),b.recipe);
          lastInSwing=k.tick;
        }
      }
      assert.equal(k.arrivals,before+1);
      assert.ok(lastInSwing!==null&&closedAt-lastInSwing>=hz,b.recipe);
      assert.equal(k.doors.stats().open,0);
      assert.ok(k.verify());
    }
  }
  assert.equal(k.street.entries,5);assert.equal(k.street.exits,5);
});
test('release waits for every body, including a stationary second Sim in the swing, and respects explicit holds',()=>{
  const k=new Kernel({...config,count:2,homes:1,shops:0});
  const b=k.world.streetGeometry.buildings[0],id=b.door.id,hz=k.config.hz;
  const stand=(i,z)=>{
    const p=local(b,z);place(k,i,p,b.id+':doorway');
    assert.ok(k.setTarget(i+1,p.x,p.z));k.active[i]=0;
  };
  const wait=seconds=>{for(let n=0;n<Math.round(seconds*hz);n++)k.step();};
  stand(0,-.25);stand(1,.58);
  k.doors.set(id,true);k.doors.set(id,false);
  wait(2);
  assert.deepEqual(k.doors.stats(),{total:1,open:1,held:0});
  stand(0,-1.1);wait(2);
  assert.equal(k.doors.stats().open,1);
  // In the single-door layout this lies beyond half the aperture, but
  // within a Sim radius of the long leaf during its swing.
  assert.equal(b.door.leaves,1);
  stand(1,1.15);wait(1.1);
  assert.equal(k.doors.stats().open,1);
  const away=k.world.streetGeometry.lots.find(l=>l.id===b.lot).sidewalkPort;
  place(k,1,away,b.lot+':approach');
  assert.ok(k.setTarget(2,away.x,away.z));k.active[1]=0;wait(1.1);
  assert.equal(k.doors.stats().open,0);
  k.doors.set(id,true);wait(3);
  assert.deepEqual(k.doors.stats(),{total:1,open:1,held:1});
  k.doors.set(id,false);
  assert.equal(k.doors.stats().open,0);
  assert.throws(()=>k.doors.set(id,'false'),/Invalid/);
  assert.throws(()=>k.doors.set('unknown',true),/Invalid/);
  assert.ok(k.verify());
});
test('approaching a porch switch from indoors leaves the exterior door closed',()=>{
  const k=new Kernel({...config,shops:0});
  for(const b of k.world.streetGeometry.buildings){
    const link=k.street.net.links.find(l=>l.kind==='interior'&&l.building===b.id);
    const p=k.street.net.points[link.b];
    place(k,0,p,link.id);
    const sw=b.lighting.switches.find(s=>s.kind==='porch');
    const before=k.arrivals;
    assert.ok(k.setTarget(1,sw.approach.x,sw.approach.z));
    for(let n=0;n<1800&&before===k.arrivals;n++)k.step();
    assert.equal(k.arrivals,before+1);
    assert.equal(k.doors.drain(),null,b.recipe);
  }
});
async function until(fn){
  const end=performance.now()+5000;
  while(!fn()){
    if(performance.now()>end)throw Error('Timed out waiting for door state');
    await sleep(10);
  }
}
for(const mode of ['inline','worker'])test(mode+' door holds replicate, survive reconnect and reset with the world',async()=>{
  const service=await createService({config,mode,port:0,token:'private-test',log:()=>{}});
  const sockets=[];
  const connect=()=>{
    const ws=new WebSocket('ws://127.0.0.1:'+service.address.port+'/ws'),messages=[];
    sockets.push(ws);
    ws.on('message',(data,binary)=>{if(!binary)messages.push(JSON.parse(data.toString()));});
    return {
      find:(type,rev=1)=>messages.find(m=>m.type===type&&(m.revision??m.definition?.revision)===rev),
      hold:(doorId,held,revision=1)=>ws.send(JSON.stringify({type:'set-door',revision,doorId,held}))
    };
  };
  try{
    const a=connect(),b=connect();await until(()=>a.find('world')&&b.find('world'));
    const world=a.find('world'),id=compileWorld(world.definition).streetGeometry.buildings[0].door.id;
    assert.deepEqual(world.doors,{sequence:0,open:[],held:[]});
    a.hold(id,true);
    await until(()=>a.find('door-result')&&b.find('door-state'));
    assert.ok(a.find('door-result').ok);
    assert.deepEqual(a.find('door-state'),b.find('door-state'));
    assert.deepEqual(b.find('door-state').changes,[{id,open:true,held:true}]);
    const c=connect();await until(()=>c.find('world'));
    for(const path of ['/door-view.js','/door-mesh.js','/shared/doors.js']){
      const r=await fetch('http://127.0.0.1:'+service.address.port+path);
      assert.equal(r.status,200);await r.arrayBuffer();
    }
    assert.deepEqual(c.find('world').doors,{sequence:1,open:[id],held:[id]});
    c.hold('unknown',true);
    await until(()=>c.find('door-result'));assert.equal(c.find('door-result').ok,false);
    b.hold(id,false);await until(()=>c.find('door-state'));
    assert.deepEqual(c.find('door-state').changes,[{id,open:false,held:false}]);
    assert.ok((await service.command('set-door',{revision:1,doorId:id,held:true})).ok);
    assert.ok((await service.command('reset',{config})).ok);
    await until(()=>a.find('world',2));
    assert.deepEqual(a.find('world',2).doors,{sequence:0,open:[],held:[]});
    const d=connect();await until(()=>d.find('world',2));
    d.hold(id,true,1);await until(()=>d.find('door-result'));
    assert.equal(d.find('door-result').ok,false);
    assert.ok((await service.command('verify')).ok);
  }finally{for(const ws of sockets)ws.terminate();await service.close();}
});
