import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {validateOccupiedWorkstations} from '../src/shared/streets.js';
import {inRect} from '../src/shared/mobility.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:500,count:3,cars:0,buses:0,shops:0,mediumShops:2,pedestrianRecovery:true,freeWalking:true};
function place(k,i,p,link){
  k.recovery.routeChanged(i);k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;
  k.walkLink[i]=link;k.grid.move(i,p.x,p.z);k.street.assign(i,[{link,x:p.x,z:p.z}]);k.active[i]=0;
  k.walkSurface[i]=k.free.surface(i,p.x,p.z);
}
function walk(k,p,description){
  const before=k.arrivals;
  assert.ok(k.setTarget(k.id[0],p.x,p.z),description+' plan');
  for(let t=0;t<4200&&k.arrivals===before;t++){
    k.step();
    assert.ok(Math.hypot(k.x[0]-k.prevX[0],k.z[0]-k.prevZ[0])<=k.speed[0]/k.config.hz+1e-7,description+' continuous movement');
    if(t%120===0)assert.ok(k.verify(),description+' clearance');
  }
  assert.equal(k.arrivals,before+1,description+' arrival');
  assert.ok(Math.hypot(k.x[0]-p.x,k.z[0]-p.z)<=.11,description+' position');
  assert.ok(k.verify());
}
for(const recipe of ['burger-world-v1','maple-table-v1'])test(recipe+' reaches and leaves every workstation with both colleagues present',()=>{
  const k=new Kernel({...config,count:4}),g=k.world.streetGeometry,b=g.buildings.find(b=>b.recipe===recipe);
  assert.ok(b);const net=k.street.net,lot=g.lots.find(l=>l.id===b.lot),entry=net.links.findIndex(l=>l.id===lot.id+':approach');
  const workers=b.slots.filter(s=>s.role==='work');assert.equal(workers.length,3);
  const interior=net.links.flatMap((l,i)=>l.kind==='interior'&&l.building===b.id?[i]:[]);
  // Keep the spare actor outside the test building on a real valid node.
  k.active[3]=0;
  for(const target of workers){
    place(k,0,lot.sidewalkPort,entry);
    const occupied=workers.filter(s=>s!==target);
    for(const [index,worker] of occupied.entries()){
      const link=interior.find(i=>inRect(net.links[i].safe,worker.position.x,worker.position.z));
      place(k,index+1,worker.position,link);
    }
    assert.ok(k.verify());
    walk(k,target.position,target.id);
    walk(k,lot.sidewalkPort,target.id+' departure');
    for(const [index,w] of occupied.entries())assert.deepEqual([k.x[index+1],k.z[index+1]],[w.position.x,w.position.z]);
  }
  place(k,0,lot.sidewalkPort,entry);
  for(const [i,worker] of workers.entries()){
    place(k,i+1,worker.position,interior.find(j=>inRect(net.links[j].safe,worker.position.x,worker.position.z)));
  }
  for(const p of [b.slots.find(s=>s.role==='fridge').position,b.lighting.switches.find(s=>s.label==='Kitchen').approach]){
    walk(k,p,recipe+' staff facilities');walk(k,lot.sidewalkPort,recipe+' facilities departure');
  }
  // Negative control: putting a work role at the only entrance to a
  // staffed shop must invalidate the interior even though solo walks fit.
  const workAtDoor={...workers[0],position:{...b.navigation.inside}};
  assert.throws(()=>validateOccupiedWorkstations({...b,slots:[workAtDoor,...b.slots.filter(s=>s!==workers[0])]},net,interior),/occupied workstations block/);
});

test('longest-stall reports are bounded, sorted, physical and read-only',()=>{
  const k=new Kernel({...config,count:12,mediumShops:0}),net=k.street.net;
  k.tick=6000;
  for(let i=0;i<k.count;i++){
    const waypoint=k.street.routes[i][k.walkCursor[i]],s=k.recovery.state(i,waypoint,1);
    s.lastForward=6000-(i+1)*120;
  }
  const before=k.digest(),stats=k.stats().pedestrianRecovery,inspection=k.inspectResident(k.id[11]);
  assert.equal(stats.stalls.length,10);assert.equal(stats.stalled,12);
  assert.equal(stats.stalls[0].id,k.id[11]);assert.equal(stats.stalls[0].secondsWithoutProgress,24);
  assert.equal(stats.stalls.at(-1).secondsWithoutProgress,6);
  assert.deepEqual(inspection.stalls,stats.stalls);
  assert.equal(inspection.selected.movementRecovery.stall.link,net.links[k.walkLink[11]].id);
  assert.equal(k.digest(),before);
});
