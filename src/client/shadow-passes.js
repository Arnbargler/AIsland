import * as THREE from 'three';
import {sunCasterRadius} from './sun-shadow.js';

// Visible geometry stays in island-wide batches. For a shadow camera copy
// only the displayed instances within reach, keeping their exact transforms.
// Rigid batches share one root pose per actor (including all four wheels).
export function makeActorShadows(sim,vehicles,doors){
  const batches=[{root:sim,parts:[sim],radius:0},...(vehicles?.shadowBatches??[]),...(doors?.shadowBatches??[])];
  const group=new THREE.Group(),copies=[];
  group.name='actor-shadow-batches';group.visible=false;
  const capacity=batches.reduce((n,b)=>n+b.root.instanceMatrix.count,0);
  const changes=new Float32Array(capacity*6);
  let length=0,tallestChange=0;
  for(const b of batches){
    b.previous=new Float32Array(b.root.instanceMatrix.count*16);
    b.previousCount=0;b.indices=new Uint32Array(b.root.instanceMatrix.count);
  }
  function changed(m,i,radius){
    changes[length++]=m[i+12];changes[length++]=m[i+14];
    changes[length++]=radius||.35*Math.abs(m[i]);
    if(!radius)tallestChange=Math.max(tallestChange,m[i+13]+.85*Math.abs(m[i+5]));
  }
  // Compare rendered poses, including rotation, height and marker size.
  // Mark departures as well as arrivals so an empty street loses its shadow.
  function capture(){
    length=0;tallestChange=0;
    for(const b of batches){
      // A floor cutaway changes the number of visible leaves without
      // uploading new transforms. Static batches otherwise need no scan.
      if(b.trackVersion){
        if(b.version===b.root.instanceMatrix.version&&b.previousCount===b.root.count)continue;
        b.version=b.root.instanceMatrix.version;
        if(b.root.userData.floorCounts)tallestChange=Math.max(tallestChange,b.root.boundingBox.max.y);
      }
      const a=b.root.instanceMatrix.array,p=b.previous,count=b.root.count;
      for(let i=0,n=Math.max(count,b.previousCount);i<n;i++){
        const j=i*16;
        if(i<count&&i<b.previousCount&&a[j+12]===p[j+12]&&a[j+14]===p[j+14]&&
          a[j+13]===p[j+13]&&a[j]===p[j]&&a[j+2]===p[j+2])continue;
        if(i<b.previousCount)changed(p,j,b.radius);
        if(i<count)changed(a,j,b.radius);
      }
      p.set(a.subarray(0,16*count));b.previousCount=count;
    }
  }
  function hasChanges(x,z,radius){
    for(let j=0;j<length;j+=3){
      const dx=x-changes[j],dz=z-changes[j+1],r=radius+changes[j+2];
      if(dx*dx+dz*dz<=r*r)return true;
    }
    return false;
  }
  function sunChanged(x,z,direction){
    return length>0&&hasChanges(x,z,sunCasterRadius(direction?.y??1,Math.max(3,tallestChange)));
  }
  // WebGLObjects uploads an instance matrix at most once per render frame.
  // Simultaneous refreshes therefore use distinct reusable buffers.
  function proxy(pool,part,count){
    let mesh=pool.get(part);
    if(!mesh||mesh.instanceMatrix.count<count){
      mesh?.dispose();
      mesh=new THREE.InstancedMesh(part.geometry,part.material,Math.max(4,2**Math.ceil(Math.log2(count))));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;
      mesh.matrixAutoUpdate=false;mesh.castShadow=true;pool.set(part,mesh);
    }
    mesh.count=count;
    return mesh;
  }
  const origin=new THREE.Vector3(),sunDirection=new THREE.Vector3();
  function begin(light,pass){
    const pool=copies[pass]??=new Map();
    origin.setFromMatrixPosition((light.isDirectionalLight?light.target:light).matrixWorld);
    // Three metres covers bus roofs on the highest road. Overview Sim
    // markers can be taller and need a longer reach while the sun is low.
    const sine=light.isDirectionalLight?sunDirection.subVectors(light.position,light.target.position).normalize().y:1;
    const radius=light.isDirectionalLight?sunCasterRadius(sine,3):light.distance||Infinity;
    group.visible=true;
    for(const b of batches){
      if(!b.root.castShadow)continue;
      const a=b.root.instanceMatrix.array;
      let n=0;
      for(let i=0;i<b.root.count;i++){
        const j=i*16,dx=a[j+12]-origin.x,dz=a[j+14]-origin.z;
        const reach=sine<.25&&(!b.radius||b.root.userData.floorCounts)?
          Math.max(radius,sunCasterRadius(sine,a[j+13]+(b.radius?1:.85)*Math.abs(a[j+5]))):radius;
        const r=reach+(b.radius||.35*Math.abs(a[j]));
        if(dx*dx+dz*dz<=r*r)b.indices[n++]=i;
      }
      for(const part of b.parts){
        part.castShadow=false;
        if(!n)continue;
        const perActor=part===b.wheels?4:1,span=perActor*16,source=part.instanceMatrix.array;
        const m=proxy(pool,part,n*perActor),attr=m.instanceMatrix;
        m.matrixWorld.copy(part.matrixWorld);
        for(let j=0;j<n;j++){
          const offset=b.indices[j]*span;
          attr.array.set(source.subarray(offset,offset+span),j*span);
        }
        attr.clearUpdateRanges();attr.addUpdateRange(0,n*span);attr.needsUpdate=true;
        group.add(m);
      }
      b.casting=true;
    }
  }
  function end(){
    group.visible=false;group.clear();
    for(const b of batches)if(b.casting){for(const m of b.parts)m.castShadow=true;b.casting=false;}
  }
  function dispose(){
    end();group.removeFromParent();
    for(const pool of copies)for(const m of pool.values())m.dispose();
    copies.length=0;
  }
  return {capture,hasChanges,sunChanged,begin,end,dispose,group};
}

// Three r180 resets renderer.info after rendering shadow maps. Measure the
// real calls here, before that reset, leaving camera stats unchanged.
export function trackShadowPasses(renderer){
  const manager=renderer.shadowMap,original=manager.render;
  let actors=null,geometry=null;
  let maps=0,sunMaps=0,calls=0,triangles=0,peakTriangles=0;
  manager.render=function(lights,scene,camera){
    if(!manager.enabled||(!manager.autoUpdate&&!manager.needsUpdate))return;
    const info=renderer.info.render;
    let pass=0;
    for(const light of lights){
      if(!light.shadow?.needsUpdate&&!light.shadow?.autoUpdate)continue;
      const before=info.calls,prior=info.triangles;
      try{
        geometry?.begin([light]);actors?.begin(light,pass++);
        manager.needsUpdate=true;
        original.call(manager,[light],scene,camera);
      }finally{actors?.end();geometry?.end();}
      maps++;if(light.isDirectionalLight)sunMaps++;
      calls+=info.calls-before;triangles+=info.triangles-prior;
      peakTriangles=Math.max(peakTriangles,info.triangles-prior);
    }
    manager.needsUpdate=false;
  };
  function sample(){
    const stats={maps,sunMaps,calls,triangles,peakTriangles,staticGeometry:geometry?.stats()};
    maps=sunMaps=calls=triangles=peakTriangles=0;
    return stats;
  }
  function bind(nextActors,nextGeometry){actors=nextActors;geometry=nextGeometry;sample();}
  function dispose(){manager.render=original;bind(null,null);}
  return {sample,bind,dispose};
}
