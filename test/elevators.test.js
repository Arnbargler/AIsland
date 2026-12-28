import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {WebSocket} from 'ws';
import {createService} from '../src/server/index.js';
import {Runner} from '../src/server/runner.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';

const config={...DEFAULT_CONFIG,hz:30,publishHz:15,seed:42,size:300,layout:'streets',
  curvedRoads:true,irregularRoads:true,mediumApartments:2,cars:0,buses:0,residents:true,count:30,freeWalking:true};

test('a full move-in uses both stairs and shared cars without changing assigned beds',()=>{
  const k=new Kernel(config),lifts=k.elevators,arrived=new Set(),riding=new Set(),stairs=new Set(),stops=new Set(),boarding=new Set();
  assert.equal(k.street.initialHomeVisits,30);
  // Stop each resident at the end of their first planned trip.
  k.street.choose=i=>{
    const id=k.id[i],home=k.residents.people.get(id).home,bed=k.residents.bedSlots.get(home.slotId);
    assert.ok(Math.hypot(bed.position.x-k.x[i],bed.position.z-k.z[i])<.1);
    assert.equal(k.grid.elevation(i),(k.street.net.links[bed.link].level??0)*STOREY_HEIGHT);
    arrived.add(id);k.active[i]=0;return false;
  };
  for(let tick=0;tick<15000&&arrived.size<30;tick++){
    const previous=[...lifts.cars.values()].map(c=>[c,c.level,c.phase,c.floor[c.level].queue[0]]);
    k.step();
    if(!(tick%120))assert.ok(k.verify());
    for(const [c,level,phase,head] of previous){
      if(c.level!==level){
        assert.equal(phase,'moving');assert.equal(c.phase,'opening');
        stops.add(c.building);
      }
      if(c.transfer){
        assert.equal(c.phase,'open');
        if(c.transfer.stage==='boarding'){
          assert.ok(![...c.riders].some(r=>r.to===c.level));
          if(!boarding.has(c.transfer))assert.equal(c.transfer,head);
          boarding.add(c.transfer);
        }
      }
      for(const r of c.riders){
        const i=k.slots.get(r.id);
        assert.equal(k.grid.elevation(i),c.level*STOREY_HEIGHT);
        assert.equal(k.walkLink[i],c.floor[c.level].link);
        riding.add(r.id);
      }
    }
    for(let i=0;i<k.count;i++)if(k.street.net.links[k.walkLink[i]].flight)stairs.add(k.id[i]);
  }
  assert.equal(arrived.size,30);assert.ok(stairs.size>0&&riding.size>0);
  assert.equal(stops.size,2);assert.equal(lifts.people.size,0);
  const s=lifts.stats();
  assert.equal(s.passengers,riding.size);assert.equal(s.peakLoad,4);
  assert.ok(s.averageWaitSeconds>0&&s.longestWaitSeconds>=s.averageWaitSeconds);
  assert.equal(s.waiting+s.riding,0);assert.ok(k.verify());
});

test('the owner shares calls, rejects stale floors and runs one second per floor behind closed doors',()=>{
  const messages=[],r=new Runner({...config,count:1},m=>messages.push(m)),k=r.kernel;
  k.remove(k.id[0]);
  const c=[...k.elevators.cars.values()].find(c=>c.floor.length===8);
  const send=(level,action='call',revision=1,building=c.building)=>{
    r.command({type:'elevator',building,revision,action,level,requestId:1});
    return messages.at(-1).ok;
  };
  const until=(phase,level)=>{
    for(let j=0;j<k.config.hz*20;j++){
      k.step();r.flushElevators();
      if(c.level===level&&c.phase===phase)return;
    }
    assert.fail('Car missed '+phase+' on '+level);
  };
  assert.equal(messages[0].elevators.length,2);
  assert.ok(!send(1,'call',0)&&!send(8)&&!send(-1)&&!send(1.2)&&!send(1,'warp')&&!send(0,'call',1,'unknown'));
  assert.equal(k.elevators.busy.size,0);
  assert.ok(send(0)&&send(0));assert.equal(c.calls.size,1);
  until('open',0);
  assert.ok(send(7,'ride'));
  until('closing',0);until('moving',0);
  const start=k.tick;
  for(let t=0;t<60;t++)k.step();
  assert.equal(k.elevators.state(c).remaining,5);
  assert.equal(c.level,0);assert.equal(c.target,7);
  assert.ok(send(2)); // call during a committed trip
  until('opening',7);assert.equal(k.tick-start,210);
  until('open',7);until('open',2);until('closed',2);
  assert.equal(k.elevators.stats().trips,2);
  assert.equal(k.elevators.busy.size,0);
  assert.equal(k.elevators.drain(),null);
  assert.ok(messages.some(m=>m.type==='elevator-state'&&m.revision===1&&m.changes[0].phase==='moving'));
  r.command({type:'reset',config:{...config,mediumApartments:0},requestId:2});
  assert.equal(r.kernel.elevators,null);assert.equal(send(2,'ride',2),false);
});

test('removing a waiting or riding resident clears their place even across a dense slot swap',()=>{
  const k=new Kernel(config),removed=new Set();
  for(let t=0;t<9000&&removed.size<2;t++){
    k.step();
    for(const p of k.elevators.people.values()){
      if(removed.has(p.stage)||!['waiting','riding'].includes(p.stage))continue;
      assert.equal(k.setTarget(p.id,0,0),false);
      assert.ok(k.remove(p.id));removed.add(p.stage);
      assert.ok(!k.elevators.people.has(p.id)&&k.verify());
      break;
    }
  }
  assert.equal(removed.size,2);
  for(let t=0;t<1000;t++)k.step();
  assert.ok(k.verify());
});

test('rush-hour riders cross the lobby both ways and finish competing trips',()=>{
  const k=new Kernel({...config,seed:50,life:true});
  const outstanding=new Set(),directions=new Set();
  for(let tick=1;tick<=21000;tick++){
    k.step();
    for(const trip of k.elevators.people.values()){
      if(tick<=15000)outstanding.add(trip);
      directions.add(Math.sign(trip.to-trip.from));
    }
    if(!(tick%300)){
      assert.ok(k.verify());
      for(const trip of outstanding)if(k.elevators.people.get(trip.id)!==trip)outstanding.delete(trip);
    }
  }
  assert.equal(directions.size,2);
  assert.ok(k.elevators.stats().passengers>10);
  assert.equal(outstanding.size,0);
});

test('worker sends one shared car to live observers and a late joiner',async()=>{
  const service=await createService({config:{...config,count:1},port:0,mode:'worker',log:()=>{}});
  const clients=[];
  function observe(){
    const ws=new WebSocket('ws://127.0.0.1:'+service.address.port+'/ws');
    clients.push(ws);
    const inbox=[];
    ws.on('message',(data,binary)=>{if(!binary)inbox.push(JSON.parse(data));});
    return {ws,async receive(type){
      for(let tries=0;tries<300;tries++){
        const found=inbox.find(m=>m.type===type);
        if(found)return found;
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      assert.fail('Missing '+type);
    }};
  }
  try{
    const a=observe(),b=observe();
    const {definition,elevators}=await a.receive('world');
    await b.receive('world');
    const building=elevators[0].building,revision=definition.revision;
    a.ws.send(JSON.stringify({type:'elevator',building,revision,action:'call',level:6}));
    assert.ok((await a.receive('elevator-result')).ok);
    const {changes}=await b.receive('elevator-state');
    assert.equal(changes[0].building,building);
    assert.deepEqual(changes[0].calls,[6]);
    await new Promise(resolve=>setTimeout(resolve,350));
    const late=await observe().receive('world'),car=late.elevators.find(e=>e.building===building);
    assert.equal(car.phase,'moving');
    assert.ok(car.remaining>0&&car.remaining<car.duration);
    assert.equal(car.target,6);
  }finally{
    for(const ws of clients)ws.terminate();
    await service.close();
  }
});
