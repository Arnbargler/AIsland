import {floorCounts,showThrough} from './cutaway.js';
import * as THREE from 'three';
import {transformPoint} from '../shared/buildings.js';
import {CURTAIN_STYLES,curtainRegion,GLASS_OPACITY,CURTAIN_OPACITY} from '../shared/windows.js';

let texturePromise;
function loadCurtainAtlas(){
  if(typeof document==='undefined')return Promise.reject(Error('No browser texture loader'));
  texturePromise??=new THREE.TextureLoader().loadAsync('/curtains/curtain-atlas.png').then(t=>{
    t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=1;return t;
  }).catch(e=>{texturePromise=null;throw e;});
  return texturePromise;
}
// One true, double-sided transparent quad per physical window, region
// batched; no box sides, curtains, rods, or extra per-window mesh objects.
export function makeWindowView(buildings,{onStatus=()=>{},loader=loadCurtainAtlas,regionSize=256,themeManaged=false}={}){
  const meshes=[],windows=new Map(),batches=new Map(),raycaster=new THREE.Raycaster(),color=new THREE.Color();
  const fallback=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);fallback.needsUpdate=true;
  const atlas={value:fallback},ready={value:0},darkness={value:0};
  const material=new THREE.MeshPhongMaterial({name:'transparent-window-curtain',color:0x91bbc9,transparent:true,opacity:GLASS_OPACITY,
    depthWrite:false,side:THREE.DoubleSide,shadowSide:THREE.DoubleSide,forceSinglePass:true,shininess:80,specular:0x353f47,emissive:0x000000,emissiveIntensity:0});
  material.onBeforeCompile=shader=>{
    shader.uniforms.curtainAtlas=atlas;shader.uniforms.curtainAtlasReady=ready;shader.uniforms.paneDarkness=darkness;
    shader.vertexShader=`attribute float curtainClosed;
uniform float paneDarkness;
attribute vec4 curtainRegion;
attribute vec3 curtainTint;
attribute vec3 paneInside;
attribute vec3 paneOutside;
varying vec3 vPaneInside;
varying vec3 vPaneOutside;
varying float vCurtainClosed;
varying vec2 vPaneUv;
varying vec2 vCurtainUv;
varying vec3 vCurtainTint;
`+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
vPaneUv = uv;
vCurtainUv = curtainRegion.xy + uv * curtainRegion.zw;
vCurtainClosed = curtainClosed;
vCurtainTint = curtainTint;
vPaneInside = paneInside;
// Per-pane incident light, matching illuminatePane's room bounce. Keep
// porch, street and photocell terms static across an entire twilight.
float paneDay = (0.7 + paneOutside.x) * (1.0 - paneDarkness);
float paneStreet = paneOutside.y * smoothstep(paneOutside.z, paneOutside.z + 0.24, paneDarkness);
float paneWarm = paneStreet + paneOutside.x * paneDarkness;
vPaneOutside = vec3(0.83,0.91,1.0)*(paneDay*0.40) + vec3(1.0,0.78,0.49)*(paneWarm*0.32);`);
    shader.fragmentShader=`uniform sampler2D curtainAtlas;
uniform float curtainAtlasReady;
varying vec3 vPaneInside;
varying vec3 vPaneOutside;
varying float vCurtainClosed;
varying vec2 vPaneUv;
varying vec2 vCurtainUv;
varying vec3 vCurtainTint;
`+shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
float closedCurtain = step(0.5, vCurtainClosed);
if (closedCurtain > 0.5) {
  vec3 textile = vCurtainTint;
  if (curtainAtlasReady > 0.5) {
    float clothDetail = 1.0 - smoothstep(35.0, 75.0, length(vViewPosition));
    textile = mix(vCurtainTint, texture2D(curtainAtlas, vCurtainUv).rgb, clothDetail);
  }
  diffuseColor.rgb = textile;
  diffuseColor.a = ${CURTAIN_OPACITY.toFixed(2)};
  specularStrength *= 0.10;
} else {
  float facing = clamp(abs(dot(normalize(vViewPosition), normalize(normal))), 0.0, 1.0);
  float edgeReflection = pow(1.0 - facing, 3.0);
  float glintDistance = (vPaneUv.x + vPaneUv.y * 0.45 - 0.52) * 25.0;
  float glint = exp(-glintDistance * glintDistance);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.86, 0.94), 0.18 * edgeReflection + 0.06 * glint);
  diffuseColor.a = ${GLASS_OPACITY.toFixed(2)} + 0.17 * edgeReflection + 0.04 * glint;
}`).replace('#include <opaque_fragment>',`// A closed textile transmits a little of the opposite-side source,
  // tinted by the textile. Clear panes show the actual lit room, with
  // only a subtle distance cue, never a flat bright rectangle.
  vec3 transmitted=(gl_FrontFacing ? vPaneInside : vPaneOutside) * mix(${(1-GLASS_OPACITY).toFixed(2)}, ${(1-CURTAIN_OPACITY).toFixed(2)}, step(0.5,vCurtainClosed));
  float paneDistanceFade=smoothstep(18.0,45.0,length(vViewPosition));
  outgoingLight += transmitted * mix(0.04+0.28*paneDistanceFade,0.48,step(0.5,vCurtainClosed)) * mix(vec3(1.0),diffuseColor.rgb,step(0.5,vCurtainClosed));
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey=()=> 'aisland-window-curtain-v4';
  let disposed=false;
  const storeys=buildings.reduce((n,b)=>Math.max(n,b.storeys??1),1);
  for(let level=0;level<storeys;level++)for(const b of buildings){
    if(level>=(b.storeys??1)||!b.windows?.length)continue;
    const key=Math.floor(b.origin.x/regionSize)+':'+Math.floor(b.origin.z/regionSize),parts=new Map(b.parts.map(p=>[p.id,p]));
    if(!batches.has(key))batches.set(key,{positions:[],normals:[],uv:[],flags:[],regions:[],tints:[],indices:[],ids:[]});
    const batch=batches.get(key);
    for(const w of b.windows){
      if((w.level??0)!==level)continue;
      const p=parts.get(w.part),{minX:a,maxX:d,minY:c,maxY:f,minZ:e,maxZ:g}=p,s=w.outward;
      let points,nx,nz;
      if(w.axis==='x'){
        const x=(a+d)/2,z0=s===1?g:e,z1=s===1?e:g;
        points=[[x,c,z0],[x,c,z1],[x,f,z1],[x,f,z0]];nx=s;nz=0;
      }else{
        const z=(e+g)/2,x0=s===1?a:d,x1=s===1?d:a;
        points=[[x0,c,z],[x1,c,z],[x1,f,z],[x0,f,z]];nx=0;nz=s;
      }
      const base=batch.positions.length/3,region=curtainRegion(w.style,Math.max(d-a,g-e),f-c);
      color.setHex(CURTAIN_STYLES[w.style].color);
      for(const [i,[x,y,z]] of points.entries()){
        const q=transformPoint(b,x,z);batch.positions.push(q.x,y,q.z);batch.normals.push(nx*b.right.x+nz*b.front.x,0,nx*b.right.z+nz*b.front.z);
        batch.uv.push(i===1||i===2?1:0,i>=2?1:0);batch.flags.push(Number(w.closed));batch.regions.push(...region);batch.tints.push(color.r,color.g,color.b);
      }
      batch.indices.push(base,base+1,base+2,base,base+2,base+3);batch.ids.push(w.id);
      windows.set(w.id,{closed:w.closed,base,batch,descriptor:w});
    }
  }
  for(const batch of batches.values()){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(batch.positions,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(batch.normals,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(batch.uv,2));g.setAttribute('curtainRegion',new THREE.Float32BufferAttribute(batch.regions,4));
    g.setAttribute('curtainTint',new THREE.Float32BufferAttribute(batch.tints,3));g.setAttribute('curtainClosed',new THREE.Float32BufferAttribute(batch.flags,1).setUsage(THREE.DynamicDrawUsage));
    for(const name of ['paneInside','paneOutside'])g.setAttribute(name,new THREE.BufferAttribute(new Float32Array(batch.flags.length*3),3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(batch.indices);g.computeBoundingBox();g.computeBoundingSphere();
    const mesh=new THREE.Mesh(g,material);mesh.userData.windowIds=batch.ids;
    mesh.userData.floorCounts=floorCounts(batch.ids,id=>windows.get(id).descriptor.level,6);batch.mesh=mesh;meshes.push(mesh);
    for(const id of batch.ids){const s=windows.get(id);s.attribute=g.getAttribute('curtainClosed');s.tintAttribute=g.getAttribute('curtainTint');s.inside=g.getAttribute('paneInside');s.outside=g.getAttribute('paneOutside');delete s.batch;}
  }
  if(!themeManaged&&windows.size)loader().then(t=>{if(!disposed){atlas.value=t;ready.value=1;onStatus('loaded');}}).catch(e=>{if(!disposed)onStatus('Window covering colour fallback: '+e.message);});
  function set(id,closed){
    const s=windows.get(id);if(!s||typeof closed!=='boolean'||s.closed===closed)return false;
    s.closed=closed;
    for(let j=0;j<4;j++)s.attribute.setX(s.base+j,Number(closed));
    s.attribute.addUpdateRange(s.base,4);s.attribute.needsUpdate=true;return true;
  }
  function snapshot(closed){const ids=new Set(closed);for(const id of windows.keys())set(id,ids.has(id));}
  function windowAt(hit){
    return windows.get(hit.object.userData.windowIds?.[Math.floor(hit.faceIndex/2)]);
  }
  function pick(ray,opaque){
    raycaster.ray.copy(ray);raycaster.near=0;raycaster.far=Infinity;
    const hit=raycaster.intersectObjects(meshes,false)[0];if(!hit)return null;
    // Do not toggle invisible windows through an intervening wall, frame,
    // furniture or roof. The expensive opaque test only runs on a pane hit.
    raycaster.far=Math.max(0,hit.distance-.002);
    if(raycaster.intersectObjects(opaque.filter(m=>m.visible),false).length)return null;
    const s=windowAt(hit);
    return s?{id:s.descriptor.id,closed:s.closed}:null;
  }
  function applyVisualTheme(pack){
    if(disposed)return;
    atlas.value=pack.curtains;ready.value=1;
    for(const s of windows.values()){
      color.setHex(pack.theme.curtainStyles[s.descriptor.style].color);
      for(let j=0;j<4;j++)s.tintAttribute.setXYZ(s.base+j,color.r,color.g,color.b);
      s.tintAttribute.needsUpdate=true;
    }
    onStatus('loaded');
  }
  function setLight(id,inside,outside){
    const s=windows.get(id);if(!s)return;
    for(const [a,v] of [[s.inside,inside],[s.outside,outside]]){
      if(v.every((x,i)=>Math.abs(a.array[s.base*3+i]-x)<1e-6))continue;
      for(let j=0;j<4;j++)a.setXYZ(s.base+j,...v);
      a.addUpdateRange(s.base*3,12);a.needsUpdate=true;
    }
  }
  function night(level){darkness.value=level;}
  function dispose(){disposed=true;material.dispose();fallback.dispose();for(const mesh of meshes)mesh.geometry.dispose();}
  function showStoreysThrough(level){for(const mesh of meshes)showThrough(mesh,level);}
  return {meshes,windows,material,showStoreysThrough,set,setLight,snapshot,windowAt,pick,night,dispose,applyVisualTheme};
}
