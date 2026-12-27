import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeDoorMesh} from '../src/client/door-mesh.js';
import {makeLightingView} from '../src/client/lighting-view.js';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {FLOOR_THICKNESS} from '../src/shared/surface-relief.js';

const {buildings}=compileWorld(generateWorld({
  layout:'streets',size:500,irregularRoads:true,curvedRoads:true,homes:4,shops:1
})).streetGeometry;

test('one citywide door batch, both faces clickable, central seam sealed even on angled lots',()=>{
  const lighting=makeLightingView(buildings),view=makeDoorMesh(buildings,lighting);
  try{
    assert.equal(view.meshes.length,1);
    const [mesh]=view.meshes,zone=mesh.geometry.getAttribute('lightZone');
    assert.equal(mesh.count,buildings.length*2);
    assert.ok(buildings.some(b=>Math.abs(b.front.x*b.front.z)>.01));
    const before=mesh.instanceMatrix.version;
    for(const [i,b] of buildings.entries()){
      const {center,width}=b.door;
      assert.ok(zone.getX(2*i)<0);
      assert.equal(zone.getX(2*i+1),-zone.getX(2*i));
      function hit(offset,from){
        const x=center.x+offset*b.right.x+from*b.front.x,z=center.z+offset*b.right.z+from*b.front.z;
        const ray=new THREE.Raycaster(new THREE.Vector3(x,1.65,z),new THREE.Vector3(-from*b.front.x,0,-from*b.front.z),0,2);
        return ray.intersectObject(mesh,false)[0];
      }
      for(const side of [-1,1]){
        assert.equal(hit(-width/4,side).instanceId,2*i);
        assert.equal(hit( width/4,side).instanceId,2*i+1);
        assert.ok(hit(0,side),b.recipe);
      }
      view.setOpen(i,1);
      for(const offset of [0,width/2-.041,.041-width/2])assert.equal(hit(offset,1),undefined);
    }
    view.flush();view.flush();
    assert.equal(mesh.instanceMatrix.version,before+1);
  }finally{view.dispose();lighting.dispose();}
});

test('both hinges stay anchored through the full swing, within their fixed culling bounds',()=>{
  const view=makeDoorMesh(buildings),[mesh]=view.meshes,matrix=new THREE.Matrix4(),v=new THREE.Vector3();
  const positions=mesh.geometry.getAttribute('position');
  try{
    for(const [i,b] of buildings.entries())for(const fraction of [0,.25,.5,.75,1]){
      view.setOpen(i,fraction);
      for(const side of [-1,1]){
        mesh.getMatrixAt(i*2+(side>0?1:0),matrix);
        assert.ok(matrix.determinant()>0);
        const {width,height,center}=b.door;
        v.set(0,0,0).applyMatrix4(matrix);
        assert.ok(Math.abs(v.y-FLOOR_THICKNESS)<1e-6);
        const along=(v.x-center.x)*b.right.x+(v.z-center.z)*b.right.z;
        assert.ok(Math.abs(along-side*width/2)<.0001);
        const tip=v.clone().set(1,1,0).applyMatrix4(matrix);
        assert.ok(Math.abs(tip.y-height)<1e-6);
        const forward=(tip.x-v.x)*b.front.x+(tip.z-v.z)*b.front.z;
        assert.ok(Math.abs(forward-width/2*Math.sin(fraction*Math.PI/2))<.0002);
        for(let j=0;j<positions.count;j++){
          v.fromBufferAttribute(positions,j).applyMatrix4(matrix);
          assert.ok(mesh.boundingSphere.containsPoint(v));
        }
      }
    }
  }finally{view.dispose();}
});
