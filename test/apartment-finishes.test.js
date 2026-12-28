import test from 'node:test';
import assert from 'node:assert/strict';
import {HOME_FINISHES,compileHomeFinishes} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {BUILDING_CATALOG,compileBuildings} from '../src/shared/buildings.js';

function apartment(appearance){
  const recipe='kiln-v1',{fit}=BUILDING_CATALOG[recipe];
  const lot={id:'parcel',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-fit.width/2,maxX:fit.width/2,minZ:3-fit.depth,maxZ:3}};
  return compileBuildings([{id:'apartments',lot:lot.id,recipe,...(appearance?{appearance}:{})}],[lot],new Set(),42)[0];
}

test('apartment masonry stays limestone while walnut stain varies by placement and seed',()=>{
  const b=apartment(),ids=new Set(),stains=new Set();
  for(let i=0;i<80;i++){
    const {roles}=compileHomeFinishes({...b,id:'apts-'+i},42).appearance;
    assert.equal(HOME_FINISHES[roles.cladding].surface,'home-ashlar');
    assert.equal(HOME_FINISHES[roles.accent].surface,'home-walnut');
    assert.equal(roles.entry,roles.accent);
    assert.equal(roles.windowFrame,'blackened-bronze');
    ids.add(roles.accent);
    stains.add(compileHomeFinishes(b,i).appearance.roles.accent);
  }
  assert.ok(ids.size>1);assert.deepEqual(ids,stains);
  assert.deepEqual(compileHomeFinishes(b,42).appearance,b.appearance);
  const parts=homeAppearance(b);
  assert.ok(parts.some(p=>p.material==='home-ashlar'&&p.wallSide==='front'));
  assert.ok(parts.some(p=>p.material==='home-walnut'));
  for(const p of parts.filter(p=>p.finishRole))assert.ok(HOME_FINISHES[p.finish],p.id);
  for(const w of b.windows)assert.equal(w.finish.frame,'blackened-bronze');
});

test('authored apartment overrides accept a walnut choice and reject non-limestone shells',()=>{
  const c=apartment({shell:{accent:'walnut-natural'}});
  assert.equal(c.appearance.roles.accent,'walnut-natural');
  for(const edit of [{palette:'cedar'},{shell:{cladding:'brick-red'}},{shell:{accent:'siding-blue'}}])
    assert.throws(()=>apartment(edit),/Invalid building appearance/);
});
