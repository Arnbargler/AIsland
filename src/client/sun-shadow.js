// One orthographic sun map. Snapping follows the light's axes while
// the soft boundary follows the camera (walk) or orbit target (flight).
import * as THREE from 'three';

const SIZE=1024,WIDTH=84,TEXEL=WIDTH/SIZE;
const STEP=96*TEXEL,RECENTER=STEP/2+8*TEXEL;
const REFRESH_MS=250;
const FIXED=new THREE.Vector3(45,90,45),FIXED_DISTANCE=FIXED.length();
FIXED.normalize();
// Fade before the sun reaches the horizon and the projection collapses.
const MIN_HEIGHT=.045,FULL_HEIGHT=.105;
// 42 m half-width plus the projection of the tallest 5× Sim marker
// (under 9 m) at the lowest sampled elevation still fits the depth range.
const SUN_DISTANCE=250;
const JUMP_SQ=.015**2; // ~0.86 degrees, beyond normal 250 ms clock advance
const {smoothstep}=THREE.MathUtils;
// Low sun lets a tall actor outside the receiver footprint cast onto it.
// Bound the extra distance by height / sin(elevation), even for 5× Sims.
export function sunCasterRadius(sine,height){
  return sine>=.25?90:Math.max(90,Math.hypot(WIDTH/2,WIDTH/2+height/Math.max(MIN_HEIGHT,sine)));
}
export function sunShadowWeight(position,focus){
  return 1-Math.max(smoothstep(position.y,75,100),smoothstep(position.distanceTo(focus),90,120));
}

// At most 4.594 m of displacement per axis between the continuous focus
// and the snapped map. Finish fading at 37 m, leaving the PCF taps room
// inside the 42 m half-width even immediately before recentering.
const edgeShader=`
uniform vec2 islandSunFocus;
float islandSunEdge(vec2 uv){
  vec2 delta=abs(uv-islandSunFocus)*84.0;
  return 1.0-smoothstep(30.0,37.0,max(delta.x,delta.y));
}
`;
function receiver(shader,uniform){
  // Room lighting may have expanded the lighting chunk already. Apply
  // only to the directional shadow and preserve that earlier composition.
  const body=shader.fragmentShader.replace('#include <lights_fragment_begin>',THREE.ShaderChunk.lights_fragment_begin);
  if(body.includes('float islandSunEdge('))return;
  const marker='directionalLightShadow = directionalLightShadows[ i ];';
  if(!body.includes(marker))return;
  shader.uniforms.islandSunFocus=uniform;
  shader.fragmentShader=edgeShader+body
    .replace(marker,marker+'\n directionalLightShadow.shadowIntensity *= islandSunEdge(vDirectionalShadowCoord[ i ].xy);')
    .replace('receiveShadow ) ? getShadow( directionalShadowMap','receiveShadow && directionalLightShadow.shadowIntensity > 0.0 ) ? getShadow( directionalShadowMap');
}

export function makeSunShadow(sun){
  const shadow=sun.shadow;
  shadow.mapSize.set(SIZE,SIZE);
  Object.assign(shadow.camera,{left:-WIDTH/2,right:WIDTH/2,top:WIDTH/2,bottom:-WIDTH/2,near:1,far:170});
  shadow.camera.updateProjectionMatrix();
  shadow.bias=-.00015;shadow.normalBias=.035;shadow.radius=2;
  shadow.autoUpdate=false;shadow.intensity=0;
  const uniform={value:new THREE.Vector2(.5,.5)},hooks=new WeakSet();
  // Called only at world/theme installation. Themes can replace a hook,
  // and many different meshes can share a single material.
  function decorate(root){
    root.traverse(object=>{
      const m=object.material;
      if(!(m?.isMeshLambertMaterial||m?.isMeshStandardMaterial||m?.isMeshPhongMaterial)||hooks.has(m.onBeforeCompile))return;
      const base=m.onBeforeCompile,key=m.customProgramCacheKey();
      m.onBeforeCompile=function(shader,renderer){
        base.call(this,shader,renderer);receiver(shader,uniform);
      };
      hooks.add(m.onBeforeCompile);
      m.customProgramCacheKey=()=>key+'|sun-edge-v1';m.needsUpdate=true;
    });
  }
  // The sampled axes belong to the depth map. Direct lighting can move
  // between captures without sliding the lookup across the cached image.
  const sampled=new THREE.Vector3(),center=sun.target.position;
  let rx=0,rz=0,scale=1,moving=false,last=-Infinity,updates=0,pending=false;
  let x=0,y=0;
  function locate(focus){
    const dx=focus.x-center.x,dz=focus.z-center.z;
    x=dx*rx+dz*rz;
    y=(dx*rz-dz*rx)*scale;
    return Math.abs(x)>RECENTER||Math.abs(y)>RECENTER;
  }
  function aim(dir,dynamic){
    sampled.copy(dir);moving=dynamic;
    const camera=shadow.camera,h=Math.hypot(dir.x,dir.z);
    // Orthographic right = world up × sun. The solar path peaks at
    // 60°. A vertical input uses north as camera up instead.
    if(h<1e-10){rx=1;rz=0;camera.up.set(0,0,-1);}
    else{rx=dir.z/h;rz=-dir.x/h;camera.up.set(0,1,0);}
    // Foreshorten the vertical axis by sin(elevation) so low sun still
    // covers 84 m of ground, not hundreds of metres of stretched texels.
    // Keep the original square projection in the fixed-sun comparison.
    scale=moving?1:dir.y;
    const top=WIDTH/2*(moving?dir.y:1),far=moving?SUN_DISTANCE+60:170;
    if(camera.top!==top||camera.far!==far){
      camera.top=top;camera.bottom=-top;camera.far=far;
      camera.updateProjectionMatrix();
      shadow.bias=-.00015*169/(far-camera.near);
    }
  }
  function update(now,position,focus,renderer,enabled,dirty=false,actorsDirty=false,direction=null){
    const dir=direction??FIXED,dynamic=direction!==null;
    const wasActive=shadow.intensity>0;
    shadow.intensity=enabled?sunShadowWeight(position,focus)*smoothstep(dir.y,MIN_HEIGHT,FULL_HEIGHT):0;
    const distance=dynamic?SUN_DISTANCE:FIXED_DISTANCE;
    sun.position.copy(center).addScaledVector(dir,distance);
    if(!shadow.intensity){
      pending=false;shadow.needsUpdate=false;return;
    }
    const turn=sampled.distanceToSquared(dir);
    const immediate=!wasActive||dirty||moving!==dynamic||turn>JUMP_SQ||locate(focus);
    pending||=actorsDirty;
    if(immediate||((pending||turn>1e-14)&&now-last>=REFRESH_MS)){
      aim(dir,dynamic);
      if(locate(focus)){
        // Shift relative to the last centre. A small rotation of the sun
        // should not swing the grid about the distant world origin.
        const sx=Math.round(x/STEP)*STEP,sy=Math.round(y/STEP)*STEP/scale;
        center.x+=rx*sx+rz*sy;
        center.z+=rz*sx-rx*sy;
        sun.position.copy(center).addScaledVector(dir,distance);
        locate(focus);
      }
      shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;
      pending=false;last=now;updates++;
    }
    uniform.value.set(.5+x/WIDTH,.5+y/WIDTH);
  }
  return {decorate,update,stats:()=>({sunWeight:shadow.intensity,sunUpdates:updates})};
}
