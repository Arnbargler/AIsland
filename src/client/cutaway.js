// Draw only the prefix through a selected storey. The GPU keeps the same
// geometry, instance matrices and material groups across inspection views.
function cumulative(counts){
  if(counts.length<2)return;
  let sum=0;
  return Array.from(counts,count=>sum+=count??0);
}

// For triangles authored in arbitrary order, group indices by level. Keep
// the original vertex order intact for finish, lighting and interaction IDs.
export function floorIndices(layers,level=0){
  return layers[level]??(layers[level]=[]);
}
export function mergeFloorIndices(layers){
  const counts=cumulative(layers.map(layer=>layer?.length));
  return {indices:counts?[].concat(...layers.filter(Boolean)):layers[0],counts};
}

// Windows and instanced batches already arrive sorted by storey.
export function floorCounts(items,levelOf,stride=1){
  const counts=[];
  for(const item of items){
    const level=levelOf(item)??0;
    counts[level]=(counts[level]??0)+stride;
  }
  return cumulative(counts);
}
export function showThrough(mesh,level){
  const end=mesh.userData.floorCounts?.[level];
  if(mesh.isInstancedMesh)mesh.count=end??mesh.instanceMatrix.count;
  else mesh.geometry.setDrawRange(0,end??Infinity);
}
