import test from 'node:test';
import assert from 'node:assert/strict';
import {SMALL_HOUSES,MEDIUM_HOUSES,BUILDING_CATALOG,compileBuildings} from '../src/shared/buildings.js';
import {HOME_EXTERIORS,HOME_FINISHES,compileHomeFinishes} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {emitHomeInteriorFaces} from '../src/client/home-interior-view.js';
import {makeBuildingView} from '../src/client/building-view.js';

const recipes=[...SMALL_HOUSES,...MEDIUM_HOUSES];
function home(recipe,appearance){
  const {fit}=BUILDING_CATALOG[recipe];
  const lot={id:'parcel',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-fit.width/2,maxX:fit.width/2,minZ:-15,maxZ:3}};
  return compileBuildings([{id:'house',lot:lot.id,recipe,...(appearance?{appearance}:{})}],[lot],new Set(),42)[0];
}

test('every contemporary plan draws the shared schemes by seed and placement, with coherent trim',()=>{
  for(const {id} of recipes){
    const b=home(id);
    const variants=Array.from({length:200},(_,i)=>compileHomeFinishes({...b,id:'lot-'+i},42).appearance);
    assert.deepEqual(new Set(variants.map(v=>v.palette)),new Set(Object.keys(HOME_EXTERIORS)),id);
    assert.ok(new Set(variants.map(v=>v.roles.door)).size>=6);
    const roofs=new Set(variants.map(v=>HOME_FINISHES[v.roles.cover].surface));
    assert.ok(roofs.has('home-siding-photo'));
    assert.equal(roofs.has('home-shingles'),b.parts.some(p=>p.kind==='hip'||p.kind==='gable'&&!p.mono));
    for(const {roles} of variants){
      assert.equal(roles.windowFrame,roles.windowSill);
      assert.equal(roles.fascia,roles.windowFrame);
      assert.ok(Object.values(roles).every(key=>HOME_FINISHES[key]));
    }
    assert.deepEqual(b.appearance,compileHomeFinishes(b,42).appearance);
    assert.notDeepEqual(b.appearance.roles,compileHomeFinishes(b,99).appearance.roles);
  }
});

test('all named schemes fit every shell, including both garages, sides of the entry and rear door',()=>{
  for(const {id} of recipes){
    const base=home(id);
    for(const [palette,roles] of Object.entries(HOME_EXTERIORS)){
      const b=home(id,{palette});
      assert.deepEqual(b.appearance.roles,roles);
      for(const key of ['walls','navigation','bounds','door','rearDoor','lighting','furniture','parking','yard'])
        assert.deepEqual(b[key],base[key],key);
      assert.deepEqual(b.windows.map(({finish,...w})=>w),base.windows.map(({finish,...w})=>w));
      const parts=homeAppearance(b);
      for(const p of parts.filter(p=>p.finishRole)){
        const expected=p.windowPart?b.windows.find(w=>w.part===p.windowPart).finish[p.finishRole]:roles[p.finishRole];
        assert.equal(p.finish,expected);
        assert.equal(p.material,HOME_FINISHES[expected].surface);
      }
    }
  }
});

test('authored changes affect only selected finishes, including per-window edits, and reject unsuitable materials',()=>{
  const id='driftwood-v1',b=home(id),part=b.windows[0].part;
  const edits={shell:{cladding:'brick-copper',cover:'roof-slate-green'},roles:{garage:'stain-walnut',deck:'stain-oak'},
    windows:{[part]:{frame:'paint-cream'}}};
  const c=home(id,JSON.parse(JSON.stringify(edits)));
  assert.deepEqual(c.appearance.roles,{...b.appearance.roles,...edits.shell,...edits.roles});
  assert.equal(c.windows[0].finish.frame,'paint-cream');
  assert.deepEqual(c.windows.slice(1),b.windows.slice(1));
  assert.equal(home(id,{shell:{cladding:'bronze-seam'}}).appearance.roles.cladding,'bronze-seam');
  for(const change of [{palette:'missing'},{roles:{garage:'brick-red'}},{shell:{cover:'ocean-blue'}},
    {shell:{entry:'roof-charcoal'}},{shell:{cladding:'roof-grey'}},{shell:{accent:'unknown'}}])
    assert.throws(()=>home(id,change),/Invalid building appearance/);
});

test('flat roof panels have a single weather surface above the brick parapets',()=>{
  const b=home('clay-v1',{palette:'canyon'}),parts=homeAppearance(b);
  assert.equal(parts.filter(p=>p.kind==='top'&&p.finishRole==='cover').length,3);
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
  try{
    const roof=view.roofs.find(m=>m.material.name==='home-siding-photo');
    assert.equal(roof.geometry.index.count,18);
    const brick=view.roofs.find(m=>m.material.name==='home-brick');
    const {normal}=brick.geometry.attributes;
    for(let i=0;i<normal.count;i++)assert.ok(normal.getY(i)<=0);
  }finally{view.dispose();}
});

test('changing vertical siding to brick leaves inside wall materials and texture coordinates intact',()=>{
  for(const {id} of recipes){
    function inside(palette){
      const b=home(id,{palette}),faces=[];
      for(const p of homeAppearance(b))if(p.wallSide)emitHomeInteriorFaces(b,p,(finish,points,normal,uv)=>{
        if(finish.lightingInterior)faces.push([finish.material,points.map(uv)]);
      });
      return faces;
    }
    const siding=inside('cedar');
    assert.ok(siding.length>0);
    assert.deepEqual(inside('canyon'),siding,id);
  }
});

test('shingle courses follow the eave and use the slope length on hip and gable roofs',()=>{
  for(const id of ['cedar-v1','juniper-v1','driftwood-v1','twin-gables-v1']){
    const b=home(id,{shell:{cover:'roof-brown'}});
    const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
    try{
      const roof=view.roofs.find(m=>m.material.name==='home-shingles');
      const {position,normal,uv}=roof.geometry.attributes;
      const index=roof.geometry.index;
      let faces=0;
      for(let i=0;i<index.count;i+=3){
        const vertices=[0,1,2].map(n=>index.getX(i+n));
        if(normal.getY(vertices[0])<.1)continue;
        faces++;
        for(const [j,a] of vertices.entries()){
          const c=vertices[(j+1)%3],dy=position.getY(a)-position.getY(c);
          const du=uv.getX(a)-uv.getX(c),dv=uv.getY(a)-uv.getY(c);
          if(!dy)assert.equal(dv,0);
          const length=Math.hypot(position.getX(a)-position.getX(c),dy,position.getZ(a)-position.getZ(c));
          assert.ok(Math.abs(length-Math.hypot(du,dv))<1e-5);
        }
      }
      assert.ok(faces>=4);
    }finally{view.dispose();}
  }
});
