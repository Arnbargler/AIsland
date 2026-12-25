import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {RADIUS,staticClear} from '../src/shared/world.js';
import {SpatialGrid} from '../src/server/grid.js';
const config=(count=120,size=100,hz=60)=>({...DEFAULT_CONFIG,count,size,hz});
function exhaustive(k){
  for(let i=0;i<k.count;i++)for(let j=0;j<i;j++){
    assert.ok(Math.hypot(k.x[i]-k.x[j],k.z[i]-k.z[j])>=2*RADIUS-1e-9,'overlap');
  }
}
test('deterministic dense movement, valid spawn, bounded displacement and arrivals',()=>{
  const a=new Kernel(config()),b=new Kernel(config());
  assert.equal(new Set(a.id.slice(0,a.count)).size,a.count);exhaustive(a);
  for(let t=0;t<900;t++){
    a.step();b.step();
    if(t%30===0){
      assert.ok(a.verify());exhaustive(a);
      for(let i=0;i<a.count;i++){
        assert.ok(Math.hypot(a.x[i]-a.prevX[i],a.z[i]-a.prevZ[i])<=a.speed[i]/60+1e-9);
        assert.ok(staticClear(a.world,a.prevX[i],a.prevZ[i],a.x[i],a.z[i]));
      }
    }
  }
  assert.equal(a.digest(),b.digest());assert.ok(a.arrivals>10);assert.ok(a.moved>100);
});
test('1,000 primitive smoke: independent movement and valid stable state',()=>{
  const k=new Kernel(DEFAULT_CONFIG);
  for(let tick=0;tick<300;tick++)k.step();
  assert.ok(k.verify());assert.ok(k.moved>950);assert.ok(k.arrivals>0);
});
test('stable IDs survive dense-slot removal; stale IDs rejected',()=>{
  const k=new Kernel(config(4));const removed=k.id[1],other=k.id[3];
  assert.ok(k.remove(removed));assert.equal(k.slots.get(other),1);
  const id=k.spawn();assert.ok(id>other);assert.equal(k.setTarget(removed,0,0),false);
  assert.equal(k.remove(removed),false);assert.ok(k.verify());
});
test('swept grid rejects tunnelling across a stationary circle',()=>{
  const g=new SpatialGrid({minX:-20,maxX:20,minZ:-20,maxZ:20},2);
  const xs=[-5,0],zs=[0,0];g.insert(0,-5,0);g.insert(1,0,0);
  assert.equal(g.clear(0,-5,0,5,0,xs,zs,.7),false);
  assert.equal(g.clear(0,-5,0,-5,5,xs,zs,.7),true);
});
test('static wall detour completes without crossing obstacles or teleporting',()=>{
  const w={schemaVersion:1,id:'wall',revision:1,seed:1,bounds:{minX:-30,maxX:30,minZ:-30,maxZ:30},terrain:{type:'flat',y:0},
    obstacles:[{id:'wall',minX:-1,maxX:1,minZ:-4,maxZ:4,height:2}]};
  const k=new Kernel(config(1,60),w);
  k.grid.remove(0);k.x[0]=-5;k.z[0]=0;k.grid.insert(0,-5,0);
  assert.ok(k.setTarget(k.id[0],5,0));assert.ok(k.corner[0]>=0);
  assert.equal(k.tryMove(0,0,10),false);
  assert.equal(k.tryMove(0,Math.PI,100),false);
  let arrived=false;
  for(let t=0;t<1200;t++){
    k.step();assert.ok(k.verify());
    if(k.arrivals){arrived=true;break;}
  }
  assert.ok(arrived,'must finish detour');assert.ok(Math.hypot(k.x[0]-5,k.z[0])<.15);
});
test('fixed rate changes do not change speed or simulated elapsed time',()=>{
  const w={schemaVersion:1,id:'flat',revision:1,seed:1,bounds:{minX:-50,maxX:50,minZ:-50,maxZ:50},terrain:{type:'flat',y:0},obstacles:[]};
  const positions=[];
  for(const hz of [30,60,120]){
    const k=new Kernel({...config(1,100,hz),publishHz:30},w);
    k.grid.remove(0);k.x[0]=0;k.z[0]=0;k.grid.insert(0,0,0);
    assert.ok(k.setTarget(k.id[0],20,0));
    for(let n=0;n<hz;n++)k.step();
    positions.push(k.x[0]);
  }
  assert.ok(Math.max(...positions)-Math.min(...positions)<1e-9);
});
