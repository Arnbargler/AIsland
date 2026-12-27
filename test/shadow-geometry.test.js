import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeShadowGeometry} from '../src/client/shadow-geometry.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {BUILDING_BASE_Y} from '../src/shared/surface-relief.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';

// Compare the actual triangle soup, including winding, draw ranges, source
// instance transforms and the building group height. Ordering can change.
function faces(group){
  const result=[],point=new THREE.Vector3(),matrix=new THREE.Matrix4();
  group.traverseVisible(m=>{
    if(!m.isMesh||!m.castShadow)return;
    const g=m.geometry,p=g.attributes.position,index=g.index?.array,{start,count}=g.drawRange;
    for(let n=0;n<(m.isInstancedMesh?m.count:1);n++){
      if(m.isInstancedMesh){m.getMatrixAt(n,matrix);matrix.premultiply(m.matrixWorld);}
      else matrix.copy(m.matrixWorld);
      for(let i=start;i<Math.min(start+count,index?.length??p.count);i+=3){
        const face=[];
        for(let j=i;j<i+3;j++){
          point.fromBufferAttribute(p,index?index[j]:j).applyMatrix4(matrix);
          face.push(Math.fround(point.x),Math.fround(point.y-BUILDING_BASE_Y),Math.fround(point.z));
        }
        result.push(face.join(','));
      }
    }
  });
  return result.sort();
}

test('static depth tiles reproduce building, pane and furniture geometry including roof visibility and restore the camera scene',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:300,count:1,homes:3,shops:1,cars:0,buses:0});
  const view=makeBuildingView(k.world.streetGeometry.buildings,undefined,undefined,{themeManaged:true,baseY:BUILDING_BASE_Y});
  const shadow=makeShadowGeometry(view),sun=new THREE.DirectionalLight();
  try{
    assert.ok(view.windows.meshes.length&&view.furnitureInstances.size&&view.roofs.length);
    view.realShadows(true);view.group.updateMatrixWorld(true);
    const count=shadow.stats().triangles;
    const moving=faces(view.doors.group).length;
    assert.ok(moving>0);
    assert.ok(count>0&&shadow.stats().tiles>1);
    assert.ok(shadow.stats().bytes<24*count,'position sharing removes duplicated vertices at material seams');
    const meshes=new Set();
    for(const hidden of [false,true,false]){
      view.hideRoofs(hidden);
      const original=faces(view.group);
      if(hidden)assert.ok(original.length<count+moving);
      else assert.equal(original.length,count+moving);
      shadow.begin([sun]);
      assert.ok(shadow.group.visible);
      for(const m of shadow.group.children){
        assert.deepEqual(Object.keys(m.geometry.attributes),['position']);
        assert.equal(m.material.shadowSide,THREE.DoubleSide);
        assert.equal(m.matrixWorld.elements[13],BUILDING_BASE_Y);
        meshes.add(m);
      }
      const tiled=faces(view.group);
      assert.equal(tiled.length,original.length);
      assert.equal(tiled.findIndex((face,i)=>face!==original[i]),-1);
      shadow.end();
      assert.equal(shadow.group.visible,false);
      assert.equal(shadow.group.children.length,0);
      assert.equal(faces(view.group).length,original.length);
    }
    assert.equal(meshes.size,shadow.stats().tiles,'geometry reused across requests');
    view.realShadows(false);view.homeShadows(true);
    const homeOnly=faces(view.group);
    assert.ok(homeOnly.length>0&&homeOnly.length<count);
    shadow.begin([sun]);shadow.end();
    assert.deepEqual(faces(view.group),homeOnly);
  }finally{shadow.dispose();view.dispose();}
});

test('small local lights keep straddling triangles, ignore idle maps and clean up even during a pass',()=>{
  const group=new THREE.Group(),roofs=[],g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([
    31,0,0, 40,0,1, 40,0,-1,
    200,0,0, 201,0,1, 201,0,-1
  ],3));
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({shadowSide:THREE.DoubleSide}));
  m.castShadow=true;group.position.set(10,BUILDING_BASE_Y,10);group.add(m);group.updateMatrixWorld(true);
  const shadow=makeShadowGeometry({group,roofs}),spot=new THREE.SpotLight(0xffffff,1,2);
  spot.position.set(41,1,10);spot.updateMatrixWorld();spot.shadow.autoUpdate=false;
  const sun=new THREE.DirectionalLight();sun.shadow.autoUpdate=false;
  shadow.begin([spot,sun]);assert.equal(shadow.group.visible,false);
  spot.shadow.needsUpdate=true;shadow.begin([spot,sun]);
  assert.equal(shadow.group.children.length,1);assert.equal(m.castShadow,false);
  const proxy=shadow.group.children[0];assert.equal(proxy.geometry.drawRange.count,3);
  let geometryDisposals=0,materialDisposals=0;
  proxy.geometry.addEventListener('dispose',()=>geometryDisposals++);
  proxy.material.addEventListener('dispose',()=>materialDisposals++);
  shadow.end();assert.equal(m.castShadow,true);
  sun.shadow.needsUpdate=true;shadow.begin([spot,sun]);
  assert.equal(shadow.group.children.length,2);
  shadow.dispose();shadow.dispose();
  assert.equal(m.castShadow,true);assert.deepEqual(group.children,[m]);
  assert.equal(geometryDisposals,1);assert.equal(materialDisposals,1);
  g.dispose();m.material.dispose();
});

test('ground cutaway omits upstairs furniture, window panes and walls from the same static shadow tiles',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:500,count:1,homes:1,mediumHomes:4,shops:0,cars:0,buses:0});
  const view=makeBuildingView(k.world.streetGeometry.buildings,undefined,undefined,{themeManaged:true,baseY:BUILDING_BASE_Y});
  const shadow=makeShadowGeometry(view);
  try{
    view.realShadows(true);view.group.updateMatrixWorld(true);view.hideRoofs(true);
    let ground;
    for(const hidden of [true,false]){
      view.hideUpperFloor(hidden);
      const original=faces(view.group);
      if(hidden)ground=original.length;else assert.ok(original.length>ground);
      shadow.begin();
      assert.ok(shadow.group.visible);
      const tiled=faces(view.group);
      assert.equal(tiled.length,original.length);
      assert.equal(tiled.findIndex((face,i)=>face!==original[i]),-1);
      shadow.end();
    }
  }finally{shadow.dispose();view.dispose();}
});
