import test from 'node:test';
import assert from 'node:assert/strict';
import {BUILDING_CATALOG,compileBuildings} from '../src/shared/buildings.js';
import {HOME_FINISHES,compileHomeFinishes} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {makeBuildingView} from '../src/client/building-view.js';

function cove(appearance){
  const recipe='cove-v1',{fit}=BUILDING_CATALOG[recipe];
  const lot={id:'parcel',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-fit.width/2,maxX:fit.width/2,minZ:3-fit.depth,maxZ:3}};
  return compileBuildings([{id:'cove',lot:lot.id,recipe,...(appearance?{appearance}:{})}],[lot],new Set(),42)[0];
}

test('Cove placement and seed choose coordinated trims while the exterior remains ivory',()=>{
  const b=cove();
  const combinations=new Map([['sea-glass','honey-oak'],['terracotta','walnut-natural'],['slate-blue','pale-ash']]);
  const variants=new Set(),seeds=new Set();
  for(let i=0;i<60;i++){
    const {roles}=compileHomeFinishes({...b,id:'placement-'+i},42).appearance;
    assert.equal(roles.cladding,'ivory-render');
    assert.equal(roles.entry,combinations.get(roles.accent));
    assert.equal(roles.entry,roles.door);
    assert.equal(roles.fascia,roles.windowFrame);
    variants.add(roles.accent);
    seeds.add(compileHomeFinishes(b,i).appearance.roles.accent);
  }
  assert.deepEqual(variants,new Set(combinations.keys()));
  assert.deepEqual(variants,seeds);
  assert.deepEqual(compileHomeFinishes(b,42).appearance,b.appearance);
  for(const edit of [{palette:'cedar'},{shell:{cladding:'sea-glass'}}])
    assert.throws(()=>cove(edit),/Invalid building appearance/);
  const parts=homeAppearance(b);
  assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
  for(const p of parts.filter(p=>p.finishRole))assert.ok(HOME_FINISHES[p.finish],p.id);
  for(const unit of b.units){
    const windows=b.windows.filter(w=>w.unit===b.id+':unit:'+unit.id);
    assert.equal(windows.length,5);
    assert.equal(new Set(windows.map(w=>w.style)).size,1);
    for(const w of windows){
      const room=b.lighting.windows.find(r=>r.id===w.id).room;
      assert.ok(room.startsWith(w.unit+':'),w.part);
    }
  }
});

test('rounded balconies, soffits, railings and planters are batched on their own floors',()=>{
  const b=cove(),parts=homeAppearance(b);
  const arcs=parts.filter(p=>p.kind==='arc'&&!p.roof);
  assert.equal(arcs.length,6);
  for(let level=1;level<=3;level++){
    const floor=arcs.find(p=>p.level===level&&p.finishRole==='cladding');
    const soffit=arcs.find(p=>p.level===level&&p.finishRole==='entry');
    assert.equal(floor.minY,soffit.maxY);
    assert.equal(floor.maxZ,soffit.maxZ);
    assert.ok(floor.maxZ>1.5);
    assert.equal(parts.filter(p=>p.level===level&&p.plant).length,2);
    assert.ok(parts.some(p=>p.level===level&&p.kind==='beam'));
  }
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
  try{
    view.hideRoofs(true);
    const meshes=view.group.children.filter(m=>m.isMesh&&m.visible&&m.userData.homeExterior);
    for(const mesh of meshes)for(const key of ['position','normal','uv','color'])
      assert.ok(mesh.geometry.attributes[key].array.every(Number.isFinite),key);
    let previous=0;
    for(let level=0;level<4;level++){
      view.showStoreysThrough(level);
      const count=meshes.reduce((sum,m)=>sum+Math.min(m.geometry.drawRange.count,m.geometry.index.count),0);
      assert.ok(count>previous);previous=count;
    }
  }finally{view.dispose();}
});
