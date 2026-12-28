import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {transformPoint} from '../src/shared/buildings.js';
import {compileSurfaceRelief,BUILDING_BASE_Y,SURFACE_HEIGHT} from '../src/shared/surface-relief.js';
import {makeContactShading} from '../src/client/contact-shading.js';
import {makeBuildingView} from '../src/client/building-view.js';

const world=generateWorld({...DEFAULT_CONFIG,layout:'streets',size:500,homes:8,mediumHomes:4,
  shops:4,mediumShops:3,curvedRoads:true,irregularRoads:true,cars:0,buses:0,count:1});
const streets=compileWorld(world).streetGeometry,{buildings}=streets;
const relief=compileSurfaceRelief(streets,world.bounds),options={baseY:BUILDING_BASE_Y,relief,themeManaged:true};

test('a rotated restaurant has strong contact under legs, soft shade under raised surfaces and clear doors',()=>{
  const b=buildings.find(b=>b.recipe==='maple-table-v1'),view=makeContactShading([b],options);
  try{
    const mesh=view.group.children[0],{uv}=mesh.geometry.attributes;
    const {data,width,height}=mesh.material.uniforms.contactMap.value.image;
    const floor=b.parts.find(p=>p.id==='floor');
    // Interpolate the emitted slab UVs at a world point, independently of
    // the atlas packing or pixel density chosen by the contact baker.
    function sample(p){
      const dx=p.x-b.origin.x,dz=p.z-b.origin.z;
      const x=b.right.x*dx+b.right.z*dz,z=b.front.x*dx+b.front.z*dz;
      const u=uv.getX(0)+(uv.getX(1)-uv.getX(0))*(x-floor.minX)/(floor.maxX-floor.minX);
      const v=uv.getY(0)+(uv.getY(3)-uv.getY(0))*(z-floor.minZ)/(floor.maxZ-floor.minZ);
      return data[Math.floor(u*width)+Math.floor(v*height)*width];
    }
    const table=b.furniture.find(f=>f.model==='restaurant-table-v1');
    const leg=table.parts.find(p=>p.id.startsWith('leg'));
    const foot=transformPoint(table,(leg.minX+leg.maxX)/2,(leg.minZ+leg.maxZ)/2);
    assert.equal(sample(b.door.center),0);
    assert.ok(sample(table.origin)>0);
    assert.ok(sample(foot)>sample(table.origin)*3);
    assert.ok(sample(b.furniture.find(f=>f.model==='fridge-v1').origin)>90);
  }finally{view.dispose();}
});

test('foundation contact conforms to lawn, paved driveways, sloping entrances and floor tops',()=>{
  const view=makeContactShading(buildings.filter(b=>!b.storeys||b.storeys===1),options);
  try{
    const surfaces=new Set();
    for(const m of view.group.children){
      const {position:p,uv}=m.geometry.attributes,index=m.geometry.index.array;
      for(let i=0;i<index.length;i+=3){
        const ids=index.subarray(i,i+3);
        if(uv.getX(ids[0])<0)continue; // vertical strips
        const midpoint=axis=>ids.reduce((sum,id)=>sum+p[axis](id),0)/3;
        const x=midpoint('getX'),z=midpoint('getZ'),y=midpoint('getY')+BUILDING_BASE_Y;
        assert.ok(Math.abs(y-relief.heightAt(x,z))<.001);
        surfaces.add(Number(y.toFixed(3)));
      }
    }
    for(const h of ['grass','parking','floor'])assert.ok(surfaces.has(SURFACE_HEIGHT[h]));
    assert.ok([...surfaces].some(y=>y>SURFACE_HEIGHT.grass&&y<SURFACE_HEIGHT.floor));
  }finally{view.dispose();}
});

test('rotated copies share a floor mask until their furniture layout changes',()=>{
  const pair=buildings.filter(b=>b.recipe==='twin-gables-v1');
  const [a,b]=pair;
  assert.notEqual(a.right.x,b.right.x);
  const copies=makeContactShading(pair,options);
  const edited=makeContactShading([a,{...b,furniture:b.furniture.slice(1)}],options);
  try{
    assert.equal(copies.stats().layouts,1);
    assert.equal(edited.stats().layouts,2);
    assert.equal(edited.stats().furniture,copies.stats().furniture-1);
    assert.ok(edited.stats().atlasBytes<=2048*2048);
  }finally{copies.dispose();edited.dispose();}
});

test('contact respects cutaways and distance, uses no lights, and disappears at zero without recompilation',()=>{
  const b=buildings.find(b=>b.storeys===2);
  const view=makeBuildingView([b],undefined,undefined,options);
  const group=view.group.getObjectByName('building-contact-shading'),mesh=group.children[0];
  const {material,geometry}=mesh,mask=material.uniforms.contactMap.value;
  let disposed=0;
  for(const resource of [material,geometry,mask])resource.addEventListener('dispose',()=>disposed++);
  try{
    view.realShadows(true);view.homeShadows(true);
    assert.ok(!mesh.castShadow&&!mesh.receiveShadow&&!material.lights);
    assert.ok(material.depthTest&&!material.depthWrite&&material.polygonOffset);
    assert.equal(new THREE.Raycaster().intersectObject(group,true).length,0);
    const version=material.version,initial=view.contactStats();
    assert.equal(initial.strength,.8);
    assert.equal(initial.batches,1);
    view.hideUpperFloor(true);assert.ok(view.contactStats().triangles<initial.triangles);
    view.hideUpperFloor(false);assert.equal(view.contactStats().triangles,initial.triangles);
    // Position the eye on both sides of the culling boundary, accounting
    // for the building group's floor offset in the rendered world.
    const {center,radius}=geometry.boundingSphere;
    const eye=group.localToWorld(center.clone());
    eye.y+=radius+initial.fadeEnd+.02;
    view.updateContactVisibility(eye);
    assert.ok(!mesh.visible);
    assert.equal(view.contactStats().batches,0);
    assert.equal(view.contactStats().totalBatches,1);
    assert.equal(view.contactStats().triangles,0);
    eye.y-=.04;
    view.updateContactVisibility(eye);assert.ok(mesh.visible);
    view.setContactShading(0);
    assert.ok(!group.visible);assert.equal(view.contactStats().triangles,0);
    view.setContactShading(1);
    assert.ok(group.visible);assert.equal(material.uniforms.strength.value,1);
    assert.equal(material.version,version);
    assert.equal(view.contactStats().triangles,initial.triangles);
  }finally{view.dispose();}
  assert.equal(disposed,3);
});
