import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CONFIG,Kernel} from '../src/server/kernel.js';
import {MEDIUM_APARTMENTS} from '../src/shared/medium-apartments.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {HOME_FINISHES} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {makeBuildingView} from '../src/client/building-view.js';

const config={...DEFAULT_CONFIG,layout:'streets',size:300,seed:43,mediumApartments:2,
  curvedRoads:true,irregularRoads:true,count:30,residents:true,life:true,cars:0,buses:0};

test('Solana studios and Beacon suites have independent doors, beds, facilities and controls',()=>{
  const k=new Kernel(config);
  assert.equal(k.residents.members.size,22);
  for(const b of k.world.streetGeometry.buildings){
    const studio=b.style==='solana',beds=studio?1:2;
    const r=MEDIUM_APARTMENTS.find(r=>r.id===b.recipe);
    assert.deepEqual([r.width,r.depth,r.fit.width,r.fit.depth,r.storeys],studio?[16,10,18,18,7]:[12,11,17,19,8]);
    assert.equal(b.units.length,studio?14:8);
    assert.equal(b.unitDoors.length,b.units.length);
    assert.equal(b.balconyDoors.length,studio?12:7);
    assert.ok(b.balconyDoors.every(d=>d.sliding&&d.level>0));
    for(const {local:p} of b.parking){
      assert.ok(p.maxX<=r.door.x-.95||p.minX>=r.door.x+.95);
      assert.ok(p.minZ>Math.max(...b.parts.map(p=>p.maxZ)));
    }
    for(const u of b.units){
      const key=b.id+':unit:'+u.id,slots=b.slots.filter(s=>s.unit===key);
      assert.equal(k.residents.members.get(key).size,beds);
      assert.equal(slots.filter(s=>s.role==='sleep').length,beds);
      assert.equal(slots.filter(s=>s.balcony&&s.seated).length,u.level?2:0);
      for(const role of ['cook','fridge','wash','bathe','sit','eat','toilet'])
        assert.ok(slots.some(s=>s.role===role),key+' '+role);
      const windows=b.windows.filter(w=>w.unit===key),switches=b.lighting.switches.filter(s=>s.unit===key);
      assert.equal(new Set(windows.map(w=>w.style)).size,1);
      const controls=k.lighting.unitSlots.get(key);
      for(const s of [...windows,...switches])assert.ok(controls.some(c=>c.id===s.id),s.id);
      for(const s of [...slots,...controls]){
        const link=k.street.net.links[s.link];
        assert.equal(link.level??0,u.level,s.id);
        assert.equal(link.lift,undefined,s.id);
      }
    }
  }
  assert.ok(k.verify());
});

test('the stair route reaches every fixture and balcony seat and returns to the pavement',()=>{
  const k=new Kernel({...config,count:1,residents:false,life:false});
  const g=k.world.streetGeometry,net=k.street.net;
  k.elevators.offer=()=>null;
  k.street.choose=i=>{k.active[i]=0;return false;};
  for(const b of g.buildings){
    const lot=g.lots.find(l=>l.id===b.lot),p=lot.sidewalkPort;
    const start=net.links.findIndex(l=>l.id===lot.id+':approach');
    k.x[0]=k.prevX[0]=p.x;k.z[0]=k.prevZ[0]=p.z;k.walkLink[0]=start;k.grid.move(0,p.x,p.z);
    const targets=[...b.slots,...k.lighting.slots.get(b.id)].sort((a,b)=>(a.level??0)-(b.level??0));
    targets.push({id:'street',position:p,link:start});
    for(const target of targets){
      const {id,position:q}=target,before=k.arrivals;
      assert.ok(k.street.plan(0,q.x,q.z,target.link),id);
      let height=k.grid.elevation(0);
      for(let n=0;n<8500&&k.arrivals===before;n++){
        k.step();
        const next=k.grid.elevation(0);
        assert.ok(Math.abs(next-height)<.06,id);
        height=next;
      }
      assert.equal(k.arrivals,before+1,id);
      assert.equal(height,(target.level??0)*STOREY_HEIGHT,id);
      if(target.device==='switch')assert.ok(k.lighting.setBySim(0,id,!k.lighting.circuits.get(target.circuit).on),id);
    }
    assert.ok(k.verify());
  }
});

test('the archways, breeze blocks and rounded balcony soffits render on their own storeys',()=>{
  const buildings=new Kernel(config).world.streetGeometry.buildings;
  for(const b of buildings){
    const parts=homeAppearance(b);
    assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
    for(const p of parts.filter(p=>p.finishRole))assert.ok(HOME_FINISHES[p.finish],p.id);
    for(let level=1;level<b.storeys;level++){
      const floor=parts.filter(p=>p.level===level&&!p.roof);
      if(b.style==='solana'){
        assert.equal(floor.filter(p=>p.kind==='arch').length,2);
        assert.ok(floor.some(p=>p.kind==='screen'));
      }else{
        const slab=floor.find(p=>p.kind==='arc'&&p.finishRole==='cladding');
        assert.equal(slab.minY,floor.find(p=>p.kind==='arc'&&p.finishRole==='entry').maxY);
      }
      assert.equal(floor.filter(p=>p.plant).length,b.style==='solana'?4:2);
    }
    const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
    try{
      view.hideRoofs(true);
      const meshes=view.group.children.filter(m=>m.isMesh&&m.visible&&m.userData.homeExterior);
      for(const m of meshes)for(const key of ['position','normal','uv','color'])
        assert.ok(m.geometry.attributes[key].array.every(Number.isFinite),key);
      let previous=0;
      for(let i=0;i<b.storeys;i++){
        view.showStoreysThrough(i);
        const count=meshes.reduce((sum,m)=>sum+Math.min(m.geometry.drawRange.count,m.geometry.index.count),0);
        assert.ok(count>previous);previous=count;
      }
    }finally{view.dispose();}
  }
});
