import * as THREE from 'three';

// The camera batches can span a whole neighbourhood. A small spotlight
// only needs the triangles near its source. Store exact, position-only,
// double-sided depth geometry once, including the opaque glass blockers.
const TILE=32;

// The surface batches contain separate vertices at UV and normal seams.
// Their bit-identical positions can share a depth-only vertex. Verify all
// coordinates on a collision, so no edge is rounded or moved.
function sharePositions(tile){
  const p=tile.positions,bits=new Uint32Array(p.buffer),n=p.length/3;
  const slots=new Uint32Array(2**Math.ceil(Math.log2(n*2))),mask=slots.length-1;
  const remap=new Uint32Array(n);
  let out=0;
  for(let v=0;v<n;v++){
    const i=3*v,x=bits[i],y=bits[i+1],z=bits[i+2];
    const hash=Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791);
    let at=(hash^(hash>>>16))&mask;
    while(slots[at]){
      const j=3*(slots[at]-1);
      if(bits[j]===x&&bits[j+1]===y&&bits[j+2]===z)break;
      at=(at+1)&mask;
    }
    if(!slots[at]){
      bits[out*3]=x;bits[out*3+1]=y;bits[out*3+2]=z;
      slots[at]=++out;
    }
    remap[v]=slots[at]-1;
  }
  for(let i=0;i<tile.count;i++)tile.indices[i]=remap[tile.indices[i]];
  if(out<n)tile.positions=p.slice(0,out*3);
}

function buildTiles(sources,roofs,material){
  const tiles=[],columns=new Map(),matrix=new THREE.Matrix4(),identity=new THREE.Matrix4(),point=new THREE.Vector3();
  const largest=sources.reduce((n,m)=>Math.max(n,m.geometry.attributes.position.count),0);
  const transformed=new Float32Array(largest*3),owner=new Int32Array(largest),local=new Uint32Array(largest);
  function vertex(tile,i,xyz,write){
    if(owner[i]!==tile.id){
      owner[i]=tile.id;
      const v=tile.vertices++;
      if(write){
        local[i]=v;
        tile.positions[v*3]=xyz[i*3];tile.positions[v*3+1]=xyz[i*3+1];tile.positions[v*3+2]=xyz[i*3+2];
      }
    }
    if(write)tile.indices[tile.count]=local[i];
    tile.count++;
  }
  // Count first to allocate tightly sized buffers. Assign by centroid but
  // retain each entire face. Bounds below include every straddling vertex.
  function emit(mesh,write,level=0){
    const g=mesh.geometry,p=g.attributes.position,index=g.index?.array;
    const count=mesh.isInstancedMesh?mesh.instanceMatrix.count:1,length=index?.length??p.count;
    const ranges=write&&mesh.userData.floorCounts;
    const from=level?ranges[level-1]:0,to=ranges?ranges[level]:undefined;
    const first=mesh.isInstancedMesh?from:0,end=mesh.isInstancedMesh?(to??count):count;
    const start=mesh.isInstancedMesh?0:from,limit=mesh.isInstancedMesh?length:(to??length);
    if(start===limit||first===end)return;
    for(let instance=first;instance<end;instance++){
      if(mesh.isInstancedMesh){mesh.getMatrixAt(instance,matrix);matrix.premultiply(mesh.matrix);}
      else matrix.copy(mesh.matrix);
      owner.fill(-1,0,p.count);
      // Most of the static shell is already in building-group coordinates.
      const xyz=matrix.equals(identity)&&p.itemSize===3&&!p.isInterleavedBufferAttribute?p.array:transformed;
      if(xyz===transformed)for(let i=0;i<p.count;i++)point.fromBufferAttribute(p,i).applyMatrix4(matrix).toArray(xyz,3*i);
      for(let i=start;i<limit;i+=3){
        const a=index?index[i]:i,b=index?index[i+1]:i+1,c=index?index[i+2]:i+2;
        const x=Math.floor((xyz[a*3]+xyz[b*3]+xyz[c*3])/(3*TILE));
        const z=Math.floor((xyz[a*3+2]+xyz[b*3+2]+xyz[c*3+2])/(3*TILE));
        let column=columns.get(x);
        if(!column){column=new Map();columns.set(x,column);}
        let tile=column.get(z);
        if(!tile){tile={id:tiles.length,vertices:0,count:0};tiles.push(tile);column.set(z,tile);}
        vertex(tile,a,xyz,write);vertex(tile,b,xyz,write);vertex(tile,c,xyz,write);
      }
    }
  }
  for(const m of sources)emit(m,false);
  for(const tile of tiles){
    tile.positions=new Float32Array(tile.vertices*3);
    tile.indices=tile.vertices<65535?new Uint16Array(tile.count):new Uint32Array(tile.count);
    tile.count=tile.vertices=0;
  }
  // Each source vertex belongs to one storey. Preserve the same draw
  // prefixes in each tiled shadow caster, including the middle cutaway.
  const levels=sources.reduce((n,m)=>Math.max(n,m.userData.floorCounts?.length??1),1);
  for(const tile of tiles)tile.floorCounts=[];
  for(let level=0;level<levels;level++){
    for(const m of sources)if(!roofs.has(m)&&(!level||m.userData.floorCounts?.length>level))emit(m,true,level);
    for(const tile of tiles)tile.floorCounts.push(tile.count);
  }
  for(const m of roofs)emit(m,true);
  for(const tile of tiles){
    sharePositions(tile);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(tile.positions,3));
    g.setIndex(new THREE.BufferAttribute(tile.indices,1));
    g.computeBoundingBox();g.computeBoundingSphere();
    tile.mesh=new THREE.Mesh(g,material);
    tile.mesh.castShadow=true;
    tile.mesh.matrixAutoUpdate=false;
  }
  return tiles;
}

export function makeShadowGeometry(view){
  const group=new THREE.Group(),roofs=new Set(view.roofs);
  group.name='static-shadow-tiles';group.visible=false;
  const sources=view.group.children.filter(m=>m.isMesh);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,shadowSide:THREE.DoubleSide});
  const tiles=buildTiles(sources,roofs,material);
  const triangles=tiles.reduce((n,t)=>n+t.count/3,0);
  const bytes=tiles.reduce((n,t)=>n+t.positions.byteLength+t.indices.byteLength,0);
  const bounds=new THREE.Box3(),sphere=new THREE.Sphere();
  view.group.add(group);
  let disposed=false;
  // Called after camera projection and before Three's shadow pass. The
  // group is empty outside that pass. It never enters the camera draw list.
  function begin(lights){
    if(disposed||group.visible||!tiles.length)return;
    const hide=!!view.roofs.length&&!view.roofs[0].visible;
    if(Number.isFinite(view.visibleLevel)&&!hide)return;
    // Preserve the original home-only sun mode and any selective casting
    // configuration which cannot be represented by the inspection draw ranges.
    for(const m of sources){
      const visible=!hide||!roofs.has(m);
      if(!m.castShadow||m.visible!==visible||!m.material.visible||m.material.shadowSide!==THREE.DoubleSide)return;
    }
    const active=lights?.filter(l=>l.shadow&&(l.shadow.autoUpdate||l.shadow.needsUpdate));
    if(active&&!active.length)return;
    const all=!active||active.some(l=>!l.isSpotLight||!l.distance);
    group.visible=true;
    for(const m of sources)m.castShadow=false;
    const world=view.group.matrixWorld;
    for(const t of tiles){
      const count=hide?(t.floorCounts[view.visibleLevel]??t.floorCounts.at(-1)):t.count;
      if(!count)continue;
      // One set for the requested passes. Three then frustum-culls each
      // light independently, including the unrestricted directional sun.
      if(!all){
        bounds.copy(t.mesh.geometry.boundingBox).applyMatrix4(world);
        let near=false;
        for(const light of active){
          sphere.center.setFromMatrixPosition(light.matrixWorld);sphere.radius=light.distance;
          if(bounds.intersectsSphere(sphere)){near=true;break;}
        }
        if(!near)continue;
      }
      t.mesh.geometry.setDrawRange(0,count);
      t.mesh.matrixWorld.copy(world);
      group.add(t.mesh);
    }
  }
  function end(){
    if(!group.visible)return;
    for(const m of sources)m.castShadow=true;
    group.clear();group.visible=false;
  }
  function dispose(){
    if(disposed)return;
    end();disposed=true;group.removeFromParent();
    for(const t of tiles)t.mesh.geometry.dispose();
    material.dispose();tiles.length=0;
  }
  return {begin,end,dispose,group,stats:()=>({tiles:tiles.length,triangles,bytes})};
}
