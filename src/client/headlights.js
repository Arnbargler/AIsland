// Draw nearby low beams into a single north-up image. The shaders that
// receive it use world position, so road paint, ramps and curbs stay aligned.
// No Three light, shadow camera or per-vehicle draw call enters the scene.
import * as THREE from 'three';
import {makeBeamGeometry,BEAM_BASE,BEAM_SPREAD} from './beam-geometry.js';
import {makeVehicleLamps} from './vehicle-lamps.js';

const SIZE=1024,WIDTH=200,STEP=WIDTH/SIZE;

// Store incident power from +/- X and +/- Z independently. Opposite streams
// then illuminate opposite faces even where the two footprints overlap.
// Squared direction cosines give unit total energy at every heading.
const vertexShader=`
uniform vec2 headlightCenter;
attribute vec4 beam;
attribute vec2 axis;
varying vec4 vBeam;
varying vec4 vDirections;
void main(){
  vBeam=beam;
  vec4 facing=max(vec4(axis.x,-axis.x,axis.y,-axis.y),vec4(0.0));
  vDirections=facing*facing;
  gl_Position=vec4((position.xz-headlightCenter)*${2/WIDTH},0.,1.);
}`;
const fragmentShader=`
uniform float beamRange;
varying vec4 vBeam;
varying vec4 vDirections;
void main(){
  float d=vBeam.x;
  float side=abs(vBeam.y)/(${BEAM_BASE}+${BEAM_SPREAD}*d);
  float lateral=1.-smoothstep(.10,1.,side);
  float longitudinal=(.44+.56*smoothstep(0.,5.,d))*(1.-smoothstep(.27,1.,d/beamRange));
  // A blocked ray still reaches its impact point at full strength.
  float cut=smoothstep(0.,.18,vBeam.w-d);
  gl_FragColor=vDirections*(.42*vBeam.z*lateral*longitudinal*cut);
}`;

// Lit materials already have the interpolated view-space position and
// normal (including normal maps). Recover world space without a new varying.
const receiver=`
uniform highp sampler2D headlightMap;
uniform vec2 headlightCenter;
uniform float headlightGain;
float headlightIrradiance(vec3 pos,vec3 n){
  vec2 d=(pos.xz-headlightCenter)*${1/WIDTH};
  float r2=dot(d,d);
  if(pos.y>=1.85 || r2>=.25)return 0.;
  vec4 power=texture2D(headlightMap,d+.5);
  vec4 facing=max(vec4(-n.x,n.x,-n.z,n.z),vec4(0.));
  float ground=max(n.y,0.)*dot(power,vec4(1.));
  float face=dot(power,facing);
  float value=ground+1.3*face;
  // Restrict the wash to the bottom of facades and taper at the image
  // boundary. A soft shoulder caps brightness at crowded intersections.
  return (value/(.82+.56*value))*(1.-smoothstep(.82,1.85,pos.y))*(1.-smoothstep(.16,.25,r2));
}
`;

export function makeHeadlights(){
  const center=new THREE.Vector2(),uniforms={
    headlightMap:{value:null},headlightCenter:{value:center},headlightGain:{value:0}
  };
  const projection=new THREE.Scene(),camera=new THREE.Camera(),clearColor=new THREE.Color();
  const range={value:30},hooks=new Map();
  const material=new THREE.ShaderMaterial({
    uniforms:{headlightCenter:uniforms.headlightCenter,beamRange:range},
    vertexShader,fragmentShader,side:THREE.DoubleSide,depthTest:false,depthWrite:false,toneMapped:false,
    transparent:true,forceSinglePass:true,blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,
    blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor
  });
  let lamps=null,beams=null,map=null,mapUpdates=0,cpuTime=0,samples=0;
  function decorateMaterial(m,wall){
    if(!(m?.isMeshLambertMaterial||m?.isMeshStandardMaterial)||hooks.has(m))return;
    const base=m.onBeforeCompile,key=m.customProgramCacheKey();
    hooks.set(m,{base,program:m.customProgramCacheKey});
    m.onBeforeCompile=function(shader,renderer){
      base.call(this,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      const guard=wall?' && vLightZone<.5':'';
      shader.fragmentShader=receiver+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        if(headlightGain>0.${guard}){
          vec3 pos=cameraPosition+geometryPosition*mat3(viewMatrix);
          float level=headlightIrradiance(pos,geometryNormal*mat3(viewMatrix));
          reflectedLight.directDiffuse+=BRDF_Lambert(diffuseColor.rgb)*vec3(1.,.66,.36)*(5.4*level*headlightGain);
        }`);
    };
    m.customProgramCacheKey=()=>key+'|headlights-v1-'+Number(wall);m.needsUpdate=true;
  }
  // Restore the previous (sun + room + atlas) hooks before a live theme
  // change so shared materials never accumulate nested shader wrappers.
  function unwrap(){
    for(const [m,{base,program}] of hooks){
      m.onBeforeCompile=base;m.customProgramCacheKey=program;m.needsUpdate=true;
    }
    hooks.clear();
  }
  function decorate(streets,buildings,vehicles,people){
    if(!beams)return;
    for(const part of streets.group.children)decorateMaterial(part.material,false);
    for(const part of vehicles.group.children)decorateMaterial(part.material,false);
    decorateMaterial(people.material,false);
    // Only the opaque shell batches have per-vertex zones. Interior faces
    // can share their material with an exterior wall, so gate by zone too.
    if(buildings)for(const part of buildings.group.children){
      if(!part.isInstancedMesh&&part.geometry?.hasAttribute('lightZone')&&!part.userData.homeInterior&&!buildings.roofs.includes(part))
        decorateMaterial(part.material,true);
    }
  }
  function resetGPU(){
    uniforms.headlightGain.value=0;uniforms.headlightMap.value=null;
    map?.dispose();map=null;
  }
  function reset(){
    unwrap();resetGPU();
    lamps?.group.removeFromParent();lamps?.dispose();lamps=null;
    projection.clear();beams?.dispose();beams=null;
    mapUpdates=cpuTime=samples=0;
  }
  function install(scene,buildings,cars,buses){
    lamps=makeVehicleLamps(cars,buses);scene.add(lamps.group);
    beams=makeBeamGeometry(buildings,cars+buses);
    const mesh=new THREE.Mesh(beams.geometry,material);
    mesh.frustumCulled=false;projection.add(mesh);
  }
  function project(renderer,focus,settings){
    center.set(Math.round(focus.x/STEP)*STEP,Math.round(focus.z/STEP)*STEP);
    range.value=settings.range;
    if(!map){
      map=new THREE.WebGLRenderTarget(SIZE,SIZE,{depthBuffer:false,stencilBuffer:false,generateMipmaps:false});
      map.texture.name='Low beams';uniforms.headlightMap.value=map.texture;
    }
    const prior=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),shadows=renderer.shadowMap.enabled;
    renderer.getClearColor(clearColor);
    try{
      // All four channels are additive data, including alpha. Keep this pass
      // away from the scene shadow scheduler and preserve pending map work.
      renderer.shadowMap.enabled=false;
      renderer.setRenderTarget(map);renderer.setClearColor(0,0);
      renderer.render(projection,camera);mapUpdates++;
      uniforms.headlightGain.value=settings.brightness;
    }finally{
      renderer.setRenderTarget(prior);renderer.setClearColor(clearColor,alpha);renderer.shadowMap.enabled=shadows;
    }
  }
  function update(renderer,poses,eyeCamera,focus,darkness,settings,profile){
    if(!lamps)return;
    const start=profile?performance.now():0;
    lamps.update(poses,eyeCamera,darkness,settings);
    beams.update(poses,eyeCamera.position,focus,settings);
    uniforms.headlightGain.value=0;
    if(settings.mode==='full'&&beams.geometry.drawRange.count)project(renderer,focus,settings);
    else if(map&&settings.mode!=='full')resetGPU();
    if(profile){cpuTime+=performance.now()-start;samples++;}
  }
  function stats(settings){
    const b=beams?.stats();
    const result={...settings,litVehicles:0,brakingVehicles:0,projectedVehicles:0,blockedBeams:0,...lamps?.stats(),...b,
      beams:b?.projectedBeams??0,shadowSlots:0,mapBytes:map?SIZE*SIZE*4:0,mapUpdates,
      cpuMs:samples?cpuTime/samples:null};
    cpuTime=samples=0;
    return result;
  }
  function dispose(){reset();material.dispose();}
  return {install,decorate,unwrap,update,stats,resetGPU,reset,dispose};
}
