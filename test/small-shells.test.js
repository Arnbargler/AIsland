import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BUILDING_CATALOG,compileBuildings,transformPoint} from '../src/shared/buildings.js';
import {SMALL_HOUSES} from '../src/shared/small-houses.js';
import {HOME_FINISHES} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {makeBuildingView} from '../src/client/building-view.js';

const expected={
  cedar:{area:94,panes:6,pitches:1},
  sage:{area:92.72,panes:7,pitches:1},
  clay:{area:102.308,panes:8,pitches:0},
  twin:{area:94.664,panes:8,pitches:2}
};
for(const {id,name} of SMALL_HOUSES)test(name+' shell, glazing, entry clearance and cutaway',()=>{
  const recipe=BUILDING_CATALOG[id],{door,width,depth,fit}=recipe;
  const lot={id:'a',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},bounds:{minX:-fit.width/2,maxX:fit.width/2,minZ:3-fit.depth,maxZ:3}};
  const [b]=compileBuildings([{id:'test',lot:'a',recipe:id,appearance:{palette:recipe.style}}],[lot],new Set());
  const {area,panes,pitches}=expected[b.style],parts=homeAppearance(b);
  assert.equal(b.appearance.palette,b.style);
  assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
  assert.equal(b.windows.length,panes);
  assert.equal(parts.filter(p=>p.kind==='gable'&&!p.soffit).length,pitches);
  assert.equal(parts.some(p=>p.mono),b.style==='sage');
  for(const p of parts){
    if(p.finishRole)assert.ok(HOME_FINISHES[p.finish],p.id);
    assert.ok(p.minX>=-width/2-fit.side&&p.maxX<=width/2+fit.side&&p.minZ>=-depth-fit.back&&p.maxZ<=recipe.frontSetback,p.id);
  }
  const terrace=parts.find(p=>p.id==='terrace');
  const tiled=b.rooms.reduce((n,r)=>n+(r.maxX-r.minX)*(r.maxZ-r.minZ),0);
  assert.ok(Math.abs(tiled-area)<1e-6);
  assert.ok(Math.abs(area+(terrace?(terrace.maxX-terrace.minX)*(terrace.maxZ-terrace.minZ):0)-width*depth)<1e-6);
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
  try{
    const meshes=()=>view.group.children.filter(m=>m.isMesh&&m.visible&&!m.isInstancedMesh);
    for(const m of meshes())for(const a of Object.values(m.geometry.attributes))assert.ok(a.array.every(Number.isFinite),m.material.name);
    // Every window must have a clickable point clear of mullions and shades.
    for(const w of b.windows){
      const p=b.parts.find(p=>p.id===w.part),n=w.axis==='x'?b.right:b.front,t=w.axis==='x'?b.front:b.right;
      const outward=new THREE.Vector3(n.x*w.outward,0,n.z*w.outward);
      const eye=new THREE.Vector3(w.center.x+t.x*.20,(p.minY+p.maxY)/2,w.center.z+t.z*.20).addScaledVector(outward,1);
      assert.equal(view.pickWindow(new THREE.Ray(eye,outward.negate()))?.id,w.id);
    }
    // The brush of a ray on either side of the jamb distinguishes a
    // resized opening from a narrower slab hung in the previous hole.
    assert.equal(door.clearWidth,b.style==='clay'?1.42:1.10);
    const edge=door.clearWidth/2;
    for(const offset of [-edge-.02,-edge+.01,0,edge-.01,edge+.02]){
      const {x,z}=transformPoint(b,door.x+offset,1);
      const ray=new THREE.Raycaster(new THREE.Vector3(x,1.6,z),new THREE.Vector3(-b.front.x,0,-b.front.z),0,1.6-door.z);
      assert.equal(ray.intersectObjects(meshes(),false).length===0,Math.abs(offset)<edge);
    }
    const roomRays=b.rooms.map(r=>{
      const {x,z}=transformPoint(b,(r.minX+r.maxX)/2,(r.minZ+r.maxZ)/2);
      return new THREE.Raycaster(new THREE.Vector3(x,1.6,z),new THREE.Vector3(0,1,0));
    });
    for(const ray of roomRays){
      const hit=ray.intersectObjects(meshes(),false)[0];
      assert.ok(view.roofs.includes(hit?.object));
      assert.ok(Math.abs(hit.point.y-2.81)<1e-5);
    }
    view.hideRoofs(true);
    for(const ray of roomRays)assert.equal(ray.intersectObjects(meshes(),false).length,0);
    assert.ok(view.windows.meshes.every(m=>m.visible));
  }finally{view.dispose();}
});
