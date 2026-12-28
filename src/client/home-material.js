import * as THREE from 'three';
import {makeAtlasLoader,atlasMaterial} from './street-view.js';

// The existing brick photo separates saturated warm clay from much less
// saturated mortar. Do the classification in linear RGB (the same colour
// space returned by the sRGB atlas sampler). Smooth edges blend naturally.
// No extra mask texture, atlas channel or texture sample.
export const BRICK_MASK=Object.freeze({low:.40,high:.60});
const LUMA=[.2126,.7152,.0722];
const luminance=(r,g,b)=>r*LUMA[0]+g*LUMA[1]+b*LUMA[2];
export function brickPigmentMask(r,g){
  const t=Math.max(0,Math.min(1,((r-g)/Math.max(r,.001)-BRICK_MASK.low)/(BRICK_MASK.high-BRICK_MASK.low)));
  return t*t*(3-2*t);
}
// Exact average of the same recolour formula at full tile resolution, so
// distant LOD keeps the unchanged mortar contribution rather than tinting a
// merged brick/mortar sample. Runs just once on the already-read tile.
export function brickPigmentStats(rgba){
  let weight=0,weightedLuma=0;
  const mortarMean=new THREE.Vector3(),color=new THREE.Color(),n=rgba.length/4;
  for(let i=0;i<rgba.length;i+=4){
    color.setRGB(rgba[i]/255,rgba[i+1]/255,rgba[i+2]/255,THREE.SRGBColorSpace);
    const {r,g,b}=color,m=brickPigmentMask(r,g);
    weight+=m;weightedLuma+=m*luminance(r,g,b);
    mortarMean.x+=(1-m)*r;mortarMean.y+=(1-m)*g;mortarMean.z+=(1-m)*b;
  }
  mortarMean.divideScalar(n||1);
  return {coverage:weight/(n||1),meanLuminance:weightedLuma/Math.max(weight,.001),mortarMean};
}
const loadColor=makeAtlasLoader('/homes/manifest.json','/homes/home-atlas.png',(id,pixels)=>id==='home-brick'?{brickPigment:brickPigmentStats(pixels)}:null);
let promise;
export function loadHomeAtlas(){
  promise??=Promise.all([loadColor(),new THREE.TextureLoader().loadAsync('/homes/home-normal.png')]).then(([color,normal])=>{
    normal.colorSpace=THREE.NoColorSpace;normal.anisotropy=1;
    return {...color,normal};
  }).catch(e=>{promise=null;throw e;});
  return promise;
}

// Recolour from the *luminance* detail of the source (normalized around
// its own mean), not a darkening-only RGB multiplier. The existing vertex
// colour is the target linear-light albedo and already carries shade for
// siding and shingles, enabling brighter, grey and differently hued roofs.
const lumaGLSL='vec3(0.2126, 0.7152, 0.0722)';
const shellColor=fade=>`
      float homeTone = dot(texel, ${lumaGLSL}) / max(dot(tileMean, ${lumaGLSL}), 0.001);
      diffuseColor.rgb *= mix(homeTone, 1.0, ${fade});
`;
// Brick vertex RGB is unshaded target pigment, and contact shading lives in
// a single vertex varying. Neutral joints stay the original sampled RGB.
const brickColor=fade=>`
      float pigmentMask = smoothstep(${BRICK_MASK.low}, ${BRICK_MASK.high}, (texel.r - texel.g) / max(texel.r, 0.001));
      vec3 pigment = vColor.rgb * (dot(texel, ${lumaGLSL}) / max(brickPigmentLuma, 0.001));
      vec3 detailedBrick = mix(texel, pigment, pigmentMask);
      vec3 distantBrick = brickMortarMean + vColor.rgb * brickPigmentCoverage;
      diffuseColor.rgb *= mix(detailedBrick, distantBrick, ${fade}) * homeBrickShade;
`;

// Reuse the exact padded metre-UV wrapping/LOD used by the original atlas.
// Normal data shares the same tile rectangles. The tangent basis comes from
// Three's standard tangent-space normal implementation, not a second UV
// layout; at distance use the ordinary geometric normal.
export function homeAtlasMaterial(material,atlas,id){
  const brick=id==='home-brick',shell=id==='home-siding-photo'||id==='home-shingles'||id==='home-ashlar'||id==='home-walnut';
  const stats=brick?atlas.tiles.get(id)?.brickPigment:null;
  if(brick&&!stats)throw Error('Missing brick pigment analysis');
  atlasMaterial(material,atlas,id,null,brick?brickColor:shell?shellColor:null);
  material.normalMap=atlas.normal;
  material.normalScale.set(.8,.8);
  const base=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    base(shader);
    if(brick){
      Object.assign(shader.uniforms,{brickPigmentCoverage:{value:stats.coverage},brickPigmentLuma:{value:stats.meanLuminance},brickMortarMean:{value:stats.mortarMean}});
      shader.vertexShader='varying float homeBrickShade;\n'+shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
        homeBrickShade = normal.y < -0.3 ? 0.76 : abs(normal.y) < 0.3 ? 0.86 + 0.14 * min(1.0, position.y / 0.34) : 1.0;`);
      shader.fragmentShader='varying float homeBrickShade; uniform float brickPigmentCoverage; uniform float brickPigmentLuma; uniform vec3 brickMortarMean;\n'+shader.fragmentShader.replace('#include <color_fragment>','// Brick pigment is applied selectively in the atlas colour stage.');
    }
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
  material.customProgramCacheKey=()=>brick?'aisland-home-atlas-brick-v2':shell?'aisland-home-atlas-shell-v2':'aisland-home-atlas-normal-v1';
  material.needsUpdate=true;
}
