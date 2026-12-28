import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeDoorMesh} from '../src/client/door-mesh.js';
import {makeLightingView} from '../src/client/lighting-view.js';
import {compileWorld,generateWorld} from '../src/shared/world.js';
import {crossesDoor} from '../src/shared/doors.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {FLOOR_THICKNESS} from '../src/shared/surface-relief.js';

const {buildings}=compileWorld(generateWorld({
  layout:'streets',size:500,irregularRoads:true,curvedRoads:true,homes:4,shops:2
})).streetGeometry;

test('instanced doors, glazing and both frame faces clickable, central seam sealed even on angled lots',()=>{
  const lighting=makeLightingView(buildings),view=makeDoorMesh(buildings,lighting);
  try{
    assert.equal(view.meshes.length,3);
    const [wood,frame,glass]=view.meshes;
    assert.equal(wood.count,5);
    assert.equal(frame.count,3);
    assert.equal(glass.count,3);
    assert.equal(frame.instanceMatrix,glass.instanceMatrix);
    assert.ok(glass.material.transparent&&!glass.material.depthWrite);
    assert.ok(buildings.some(b=>Math.abs(b.front.x*b.front.z)>.01));
    const before=view.meshes.map(m=>m.instanceMatrix.version);
    const offsets={home:0,shop:0};
    for(const [i,b] of buildings.entries()){
      const {center,width,leaves}=b.door,shop=b.kind==='shop';
      const mesh=shop?frame:wood,zone=mesh.geometry.getAttribute('lightZone'),first=offsets[b.kind];
      assert.equal(leaves,b.recipe==='willow-foods-v1'||b.style==='clay'?2:1,b.recipe);
      if(shop){
        const c=new THREE.Color();
        mesh.getColorAt(first,c);
        assert.equal(c.getHex(),leaves===1?0xeda828:0x174e48);
      }
      assert.ok(zone.getX(first)<0);
      if(leaves===2)assert.equal(zone.getX(first+1),-zone.getX(first));
      function hit(offset,from){
        const x=center.x+offset*b.right.x+from*b.front.x,z=center.z+offset*b.right.z+from*b.front.z;
        const ray=new THREE.Raycaster(new THREE.Vector3(x,1.65,z),new THREE.Vector3(-from*b.front.x,0,-from*b.front.z),0,2);
        return ray.intersectObjects(view.meshes,false)[0];
      }
      for(const side of [-1,1]){
        assert.equal(hit(-width/4,side).instanceId,first);
        assert.equal(hit( width/4,side).instanceId,first+leaves-1);
        for(const offset of [-width/4,0,width/4,width*.48]){
          const h=hit(offset,side);
          assert.equal(view.entranceIndex(h.object,h.instanceId),i,b.recipe);
          if(shop)assert.equal(h.object,Math.abs(offset)===width/4||!offset&&leaves===1?glass:frame);
        }
      }
      view.setOpen(i,1);
      assert.deepEqual(mesh.instanceMatrix.updateRanges.at(-1),{start:first*16,count:leaves*16});
      for(const offset of [0,width/2-.041,.041-width/2])assert.equal(hit(offset,1),undefined);
      offsets[b.kind]+=leaves;
    }
    view.flush();view.flush();
    assert.deepEqual(view.meshes.map(m=>m.instanceMatrix.version),before.map(v=>v+1));
  }finally{view.dispose();lighting.dispose();}
});

test('single and paired hinges stay anchored through the full swing, within their fixed culling bounds',()=>{
  const matrix=new THREE.Matrix4(),v=new THREE.Vector3();
  for(const b of buildings){
    // Isolate one building so other lots cannot pad out a too-small bound.
    const view=makeDoorMesh([b]),[mesh]=view.meshes;
    const positions=mesh.geometry.getAttribute('position');
    try{
      const {width,height,center,leaves}=b.door;
      for(const fraction of [0,.25,.5,.75,1]){
        view.setOpen(0,fraction);
        for(let i=0;i<leaves;i++){
          const side=i?1:-1;
          mesh.getMatrixAt(i,matrix);
          assert.ok(matrix.determinant()>0);
          v.set(0,0,0).applyMatrix4(matrix);
          assert.ok(Math.abs(v.y-FLOOR_THICKNESS)<1e-6);
          const along=(v.x-center.x)*b.right.x+(v.z-center.z)*b.right.z;
          assert.ok(Math.abs(along-side*width/2)<.0001);
          const tip=v.clone().set(1,1,0).applyMatrix4(matrix);
          assert.ok(Math.abs(tip.y-height)<1e-6);
          const outward=b.kind==='home'?-1:1;
          const hinge=(v.x-center.x)*b.front.x+(v.z-center.z)*b.front.z;
          assert.ok(Math.abs(hinge-(b.kind==='home'?-.17:.01))<.0001);
          const forward=(tip.x-v.x)*b.front.x+(tip.z-v.z)*b.front.z;
          assert.ok(Math.abs(forward-outward*width/leaves*Math.sin(fraction*Math.PI/2))<.0002);
          for(let j=0;j<positions.count;j++){
            v.fromBufferAttribute(positions,j).applyMatrix4(matrix);
            assert.ok(mesh.boundingBox.containsPoint(v));
            assert.ok(mesh.boundingSphere.containsPoint(v));
          }
        }
      }
    }finally{view.dispose();}
  }
});

test('inward arcs clear the interior paths and leave the switches within reach',()=>{
  for(const b of buildings.filter(b=>b.kind==='home')){
    const nodes=new Map(b.navigation.nodes.map(p=>[p.id,p]));
    for(const sw of b.lighting.switches){
      const {approach:a,position:p}=sw;
      assert.equal(crossesDoor(b,1,a.x,a.z,p.x,p.z,0),false,sw.id+' blocked by open panel');
    }
    for(let step=0;step<=24;step++){
      for(const {id,approach:p} of b.lighting.switches){
        assert.equal(crossesDoor(b,step/24,p.x,p.z,p.x,p.z,WALK_RADIUS),false,id);
      }
      for(const [from,to] of b.navigation.links){
        const a=nodes.get(from),p=nodes.get(to);
        assert.equal(crossesDoor(b,step/24,a.x,a.z,p.x,p.z,WALK_RADIUS),false,b.style+' '+from+' to '+to);
      }
    }
  }
});
