import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {leavesDoorOpen} from '../src/server/doors.js';
import {createService} from '../src/server/index.js';
import {compileWorld} from '../src/shared/world.js';
import {crossesDoor,doorLeafWidth,doorPivotZ,doorSwingSign,DOOR_SWING_SECONDS} from '../src/shared/doors.js';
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
  const k=new Kernel({...config,shops:2,hz,publishHz:15,irregularRoads:hz===30,curvedRoads:hz===30});
  const g=k.world.streetGeometry;
  assert.deepEqual(k.stats().doors,{total:6,open:0,held:0,leftOpen:0,closedByOthers:0});
  assert.equal(new Set(g.buildings.map(b=>b.recipe)).size,6);
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
    place(k,0,p,lot.id+':approach');k.speed[0]=1.70;
    const target=b.slots.find(s=>s.role===(b.kind==='home'?'sleep':'browse')).position;
    for(const q of [target,p]){
      const before=k.arrivals;
      assert.ok(k.setTarget(1,q.x,q.z));
      let openAt=null,closedAt=null,lastInSwing=null;
      // At a short setback a shopper can reach the pavement just before
      // the one-second automatic close. Observe that actual deadline too.
      for(let n=0;n<hz*40&&(k.arrivals===before||b.kind==='shop'&&closedAt===null);n++){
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
        const z=(depth(k,b)-doorPivotZ(b))*doorSwingSign(b);
        if(openAt!==null&&k.tick-openAt<hz*DOOR_SWING_SECONDS){
          const stopped=k.prevX[0]===k.x[0]&&k.prevZ[0]===k.z[0];
          assert.equal(stopped,b.kind==='home',b.recipe);
          assert.equal(k.blocked[0],0);
        }
        const side=(k.x[0]-b.door.center.x)*b.right.x+(k.z[0]-b.door.center.z)*b.right.z;
        if(Math.abs(side)<=b.door.width/2+WALK_RADIUS&&z>=-WALK_RADIUS&&z<=doorLeafWidth(b.door)+WALK_RADIUS){
          assert.ok(openAt!==null&&k.tick-openAt>=hz*DOOR_SWING_SECONDS,b.recipe);
          assert.equal(closedAt,null);
          assert.ok(!crossesDoor(b,1,k.prevX[0],k.prevZ[0],k.x[0],k.z[0],WALK_RADIUS),b.recipe);
          lastInSwing=k.tick;
        }
      }
      assert.equal(k.arrivals,before+1);
      assert.ok(lastInSwing!==null&&closedAt>lastInSwing,b.recipe);
      if(b.kind==='shop')assert.ok(closedAt-lastInSwing>=hz);
      assert.equal(k.doors.stats().open,0);
      assert.ok(k.verify());
    }
  }
  assert.equal(k.street.entries,6);assert.equal(k.street.exits,6);
});
test('manual house closing waits for everyone including a stationary Sim by the inward tip',()=>{
  const k=new Kernel({...config,count:2,homes:1,shops:0});
  const b=k.world.streetGeometry.buildings[0],id=b.door.id,hz=k.config.hz;
  const stand=(i,z)=>{
    const p=local(b,z);place(k,i,p,b.id+':doorway');
    assert.ok(k.setTarget(i+1,p.x,p.z));k.active[i]=0;
  };
  const wait=seconds=>{for(let n=0;n<Math.round(seconds*hz);n++)k.step();};
  assert.equal(b.door.leaves,1);
  k.doors.set(id,true);
  stand(0,-.25);stand(1,-1.55);
  k.doors.set(id,false);wait(2);
  assert.equal(k.doors.stats().open,1);
  stand(0,.8);wait(2);
  assert.equal(k.doors.stats().open,1);
  stand(1,-1.85);wait(1);
  assert.equal(k.doors.stats().open,0);
  k.doors.set(id,true);wait(3);
  assert.deepEqual(k.doors.snapshot(),{sequence:3,open:[id],held:[]});
  k.doors.set(id,false);
  assert.equal(k.doors.stats().open,0);
  assert.throws(()=>k.doors.set(id,'false'),/Invalid/);
  assert.throws(()=>k.doors.set('unknown',true),/Invalid/);
  assert.ok(k.verify());
});
test('both automatic shop door styles retain explicit holds independently',()=>{
  const k=new Kernel({...config,shops:2}),shops=k.world.streetGeometry.buildings.filter(b=>b.kind==='shop');
  for(const {door:{id}} of shops){
    k.doors.set(id,true);
    for(let t=0;t<3*k.config.hz;t++)k.step();
    assert.deepEqual(k.doors.snapshot().held,[id]);
    k.doors.set(id,false);
    assert.equal(k.doors.stats().held,0);
    assert.ok(k.verify());
  }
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
for(const mode of ['inline','worker'])test(mode+' house openings replicate, survive reconnect and reset with the world',async()=>{
  const service=await createService({config:{...config,mediumHomes:1},mode,port:0,token:'private-test',log:()=>{}});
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
    const world=a.find('world'),home=compileWorld(world.definition).streetGeometry.buildings.find(b=>b.rearDoor);
    const id=mode==='worker'?home.rearDoor.id:home.door.id;
    assert.deepEqual(world.doors,{sequence:0,open:[],held:[]});
    a.hold(id,true);
    await until(()=>a.find('door-result')&&b.find('door-state'));
    assert.ok(a.find('door-result').ok);
    assert.equal(a.find('door-result').held,true);
    assert.deepEqual(a.find('door-state'),b.find('door-state'));
    assert.deepEqual(b.find('door-state').changes,[{id,open:true,held:false}]);
    const c=connect();await until(()=>c.find('world'));
    for(const path of ['/door-view.js','/door-mesh.js','/shared/doors.js']){
      const r=await fetch('http://127.0.0.1:'+service.address.port+path);
      assert.equal(r.status,200);await r.arrayBuffer();
    }
    assert.deepEqual(c.find('world').doors,{sequence:1,open:[id],held:[]});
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

test('most residents always close, a small rebellious minority sometimes forgets, independently of movement RNG',()=>{
  const sample=traits=>Array.from({length:100},(_,n)=>leavesDoorOpen(42,1,traits,'door',n+1));
  const tidy=sample({rebelliousness:89,laziness:100}),rebel={rebelliousness:96,laziness:100};
  assert.ok(!tidy.some(Boolean));
  const outcomes=sample(rebel);
  assert.ok(outcomes.some(Boolean)&&!outcomes.every(Boolean));
  assert.deepEqual(sample(rebel),outcomes);
  assert.ok(sample({...rebel,laziness:0}).filter(Boolean).length<outcomes.filter(Boolean).length);
});

function twoResidents(){
  const k=new Kernel({...config,count:2,residents:true,freeWalking:true});
  const b=k.world.streetGeometry.buildings.find(b=>b.style==='sage');
  const [first,second]=[1,2].map(id=>k.residents.people.get(id));
  first.traits={...first.traits,rebelliousness:100,laziness:100};
  second.traits={...second.traits,rebelliousness:20};
  assert.ok(leavesDoorOpen(k.config.seed,first.id,first.traits,b.door.id,1));
  const beds=b.slots.filter(s=>s.role==='sleep');
  for(let i=0;i<2;i++){
    place(k,i,local(b,2+i*.9),b.lot+':approach');
    k.speed[i]=1.35;
    const p=beds[i].position;
    assert.ok(k.setTarget(k.id[i],p.x,p.z));
  }
  return {k,b};
}
function walkToTarget(k,i){
  const arrived=k.arrivals;
  for(let t=0;t<2400&&arrived===k.arrivals;t++)k.step();
  assert.equal(k.arrivals,arrived+1);
  k.active[i]=0;
}
test('a forgotten door stays open until someone else uses it, with no timer or owner lock',()=>{
  const {k,b}=twoResidents();
  k.active[1]=0;walkToTarget(k,0);
  for(let i=0;i<600;i++)k.step();
  assert.equal(k.doors.stats().leftOpen,1);
  assert.deepEqual(k.doors.snapshot(),{sequence:1,open:[b.door.id],held:[]});
  k.active[1]=1;walkToTarget(k,1);
  assert.deepEqual(k.doors.snapshot(),{sequence:2,open:[],held:[]});
  assert.equal(k.doors.stats().closedByOthers,1);
  assert.equal(k.street.homeEntries,2);
  assert.ok(k.verify());
});
test('nearby residents can shut an open house door from the entry switch without crossing it',()=>{
  const {k,b}=twoResidents();
  k.active[0]=0;walkToTarget(k,1);
  const sw=b.lighting.switches.find(s=>s.kind==='porch');
  k.doors.set(b.door.id,true);
  for(let i=0;i<300;i++)k.step();
  assert.equal(k.doors.stats().open,1);
  assert.ok(k.setTarget(2,sw.approach.x,sw.approach.z));
  walkToTarget(k,1);
  for(let i=0;i<120;i++)k.step();
  assert.equal(k.doors.stats().closedByOthers,1);
  assert.equal(k.doors.stats().open,0);
  assert.equal(k.street.homeEntries,1);
  assert.equal(k.street.homeExits,0);
  assert.ok(k.verify());
});
test('a close follower uses the same opening, then closes after both clear the threshold',()=>{
  const {k}=twoResidents();
  let entered=0;
  for(let t=0;t<1800&&k.street.homeEntries<2;t++){
    k.step();
    if(k.street.homeEntries===1)entered++;
    if(entered)assert.equal(k.doors.stats().open,1);
  }
  assert.ok(entered>0);
  assert.equal(k.street.homeEntries,2);
  for(let i=0;i<150;i++)k.step();
  assert.equal(k.doors.stats().closedByOthers,1);
  assert.deepEqual(k.doors.snapshot(),{sequence:2,open:[],held:[]});
  assert.ok(k.verify());
});

test('a new route starting in a recessed doorway can back onto the porch and still reach its original goal',()=>{
  const k=new Kernel({...config,count:2,irregularRoads:true,curvedRoads:true,freeWalking:true});
  const b=k.world.streetGeometry.buildings.find(b=>b.style==='twin');
  const sidewalk=k.world.streetGeometry.lots.find(l=>l.id===b.lot).sidewalkPort;
  const targets=[b.slots.find(s=>s.role==='sleep').position,sidewalk];
  for(const [i,p] of [local(b,1.8),b.navigation.inside].entries()){
    place(k,i,p,b.id+':doorway');k.speed[i]=1.4;k.free.refresh(i);
    assert.ok(k.setTarget(i+1,targets[i].x,targets[i].z));
  }
  let backedOut=false;
  for(let t=0;t<7200&&(k.active[0]||k.active[1]);t++){
    k.step();
    if(k.street.net.links[k.walkLink[0]].homeApproach===b.id)backedOut=true;
    for(const [i,target] of targets.entries()){
      assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
      if(Math.hypot(k.x[i]-target.x,k.z[i]-target.z)<.08)k.active[i]=0;
    }
    if(t%60===0)assert.ok(k.verify());
  }
  assert.ok(backedOut);
  assert.equal(k.active[0]+k.active[1],0);
  assert.ok(k.verify());
});

test('rear trips pause, open, cross and close independently of the front entrance',()=>{
  const k=new Kernel({...config,mediumHomes:4,homes:0,shops:0,residents:true,freeWalking:true,irregularRoads:true,curvedRoads:true});
  const n=k.street.net,person=k.residents.people.get(1);
  person.traits={...person.traits,rebelliousness:0};
  assert.equal(k.doors.stats().total,8);
  for(const b of k.world.streetGeometry.buildings){
    const d=k.doors.doors.get(b.rearDoor.id),front=k.doors.doors.get(b.door.id);
    assert.notEqual(front.portal,d.portal);
    assert.equal(n.links[d.portal].door,d.id);
    const inside=b.navigation.nodes.find(p=>p.id==='rear-inside');
    const link=n.links.find(l=>l.kind==='interior'&&l.building===b.id&&
      [l.a,l.b].some(i=>n.points[i].id===b.id+':rear-inside'));
    const garden=b.yard.slots.find(s=>s.role==='explore').position;
    place(k,0,inside,link.id);k.free.refresh(0);k.speed[0]=1.44;
    // The adjacent aisle still checks both leaves during local detours.
    for(const entrance of [front,d]){
      const a=local(entrance.b,-1.85),q=local(entrance.b,.65);
      assert.equal(k.doors.clear(0,a.x,a.z,q.x,q.z),false);
    }
    for(const [trip,p] of [garden,inside].entries()){
      const before=k.arrivals;
      assert.ok(k.setTarget(1,p.x,p.z));
      let opened;
      for(let tick=0;tick<1800&&k.arrivals===before;tick++){
        k.step();
        if(d.open&&opened===undefined)opened=k.tick;
        if(k.tick-opened<k.config.hz*DOOR_SWING_SECONDS){
          assert.equal(k.x[0],k.prevX[0]);assert.equal(k.z[0],k.prevZ[0]);
        }
      }
      assert.ok(opened!==undefined,b.recipe);
      assert.equal(k.arrivals,before+1,b.recipe);
      assert.equal(d.crossings,trip+1,b.recipe);
      k.active[0]=0;
      for(let i=0;i<2*k.config.hz;i++)k.step();
      assert.equal(d.open,false,b.recipe);
      assert.equal(front.crossings,0);
      assert.deepEqual(k.doors.drain().changes,[{id:d.id,open:false,held:false}]);
      assert.ok(k.verify(),b.recipe);
    }
  }
});

test('opposing residents pass at the rear landing without changing routes or crossing twice',()=>{
  const k=new Kernel({...config,mediumHomes:4,homes:0,shops:0,count:8,freeWalking:true,irregularRoads:true,curvedRoads:true});
  const {buildings}=k.world.streetGeometry,n=k.street.net,goals=[];
  for(const [i,b] of buildings.entries()){
    const door=k.doors.doors.get(b.rearDoor.id),gate=n.links[door.portal];
    const lawn=b.yard.slots.find(s=>s.role==='explore');
    place(k,2*i,n.points[gate.b],gate.id);
    place(k,2*i+1,n.points[gate.a],gate.id);
    goals.push(lawn.position,b.navigation.inside);
  }
  for(const [i,p] of goals.entries()){
    k.free.refresh(i);
    assert.ok(k.street.plan(i,p.x,p.z));
  }
  for(let t=0;t<k.config.hz*30&&goals.some((_,i)=>k.active[i]);t++){
    k.step();
    for(const [i,p] of goals.entries()){
      assert.ok(Math.hypot(k.x[i]-k.prevX[i],k.z[i]-k.prevZ[i])<=k.speed[i]/k.config.hz+1e-8);
      if(Math.hypot(k.x[i]-p.x,k.z[i]-p.z)<.08)k.active[i]=0;
    }
    if(t%30===0)assert.ok(k.verify());
  }
  for(const [i,p] of goals.entries())assert.ok(Math.hypot(k.x[i]-p.x,k.z[i]-p.z)<.08);
  for(const b of buildings)assert.equal(k.doors.doors.get(b.rearDoor.id).crossings,2);
});
