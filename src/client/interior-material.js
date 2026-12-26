import {makeAtlasLoader,atlasMaterial} from './street-view.js';
export const loadInteriorAtlas=makeAtlasLoader('/interiors/manifest.json','/interiors/interior-atlas.png');
// Neutral plaster and carpet can take any authored paint/fibre colour,
// preserving sampled luminance detail around the tile mean.
export function interiorAtlasMaterial(material,atlas,id){
  const tintable=['interior-plaster','interior-carpet','interior-fabric','interior-tweed','interior-plaid','interior-laminate'].includes(id);
  atlasMaterial(material,atlas,id,null,tintable?fade=>`
    float interiorTone = dot(texel, vec3(0.2126, 0.7152, 0.0722)) / max(dot(tileMean, vec3(0.2126, 0.7152, 0.0722)), 0.001);
    diffuseColor.rgb *= mix(interiorTone, 1.0, ${fade});
  `:null);
  if(tintable)material.customProgramCacheKey=()=> 'aisland-interior-tint-v1';
}
