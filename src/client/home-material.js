import * as THREE from 'three';
import {makeAtlasLoader,atlasMaterial} from './street-view.js';

const loadColor=makeAtlasLoader('/homes/manifest.json','/homes/home-atlas.png');
let promise;
export function loadHomeAtlas(){
  promise??=Promise.all([loadColor(),new THREE.TextureLoader().loadAsync('/homes/home-normal.png')]).then(([color,normal])=>{
    normal.colorSpace=THREE.NoColorSpace;normal.anisotropy=1;
    return {...color,normal};
  }).catch(e=>{promise=null;throw e;});
  return promise;
}
// Reuse the exact padded metre-UV wrapping/LOD used by the original atlas.
// Normal data shares the same tile rectangles. The tangent basis comes from
// Three's standard tangent-space normal implementation, not a second UV
// layout; at distance use the ordinary geometric normal.
export function homeAtlasMaterial(material,atlas,id){
  atlasMaterial(material,atlas,id);
  material.normalMap=atlas.normal;
  material.normalScale.set(.8,.8);
  const base=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    base(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
#ifdef USE_NORMALMAP_TANGENTSPACE
      float homeRelief = (1.0 - smoothstep(28.0, 75.0, length(vViewPosition))) *
                        (1.0 - smoothstep(tileSafe * 0.5, tileSafe * 1.5, footprint));
      if (homeRelief > 0.001) {
        vec3 homeNormal = textureGrad(normalMap, sampleUV, gx * tileRegion.zw * clampGrad, gy * tileRegion.zw * clampGrad).xyz * 2.0 - 1.0;
        homeNormal.xy *= normalScale * homeRelief;
        normal = normalize(tbn * normalize(homeNormal));
      }
#endif
    `);
  };
  material.customProgramCacheKey=()=> 'aisland-home-atlas-normal-v1';
  material.needsUpdate=true;
}
