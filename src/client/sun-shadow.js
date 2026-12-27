// One orthographic sun map. Its texels stay fixed in world space while
// the soft boundary follows the camera (walk) or orbit target (flight).
import * as THREE from 'three';

const SIZE=1024,WIDTH=84,TEXEL=WIDTH/SIZE;
const STEP=96*TEXEL,RECENTER=STEP/2+8*TEXEL;
const REFRESH_MS=250;
const {smoothstep}=THREE.MathUtils;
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
  let cx=0,cy=0,last=-Infinity,updates=0,pending=false;
  function update(now,position,focus,renderer,enabled,dirty=false,actorsDirty=false){
    const wasActive=shadow.intensity>0;
    shadow.intensity=enabled?sunShadowWeight(position,focus):0;
    if(!shadow.intensity){
      pending=false;shadow.needsUpdate=false;return;
    }
    // For a fixed sun at (45,90,45) relative to its ground target the
    // camera's right and up are (1,0,-1)/sqrt(2) and (-1,1,-1)/sqrt(3).
    // Snapping on these axes avoids changing the PCF phase during flight.
    const x=(focus.x-focus.z)/Math.SQRT2,y=-(focus.x+focus.z)/Math.sqrt(3);
    const shift=!wasActive||Math.abs(x-cx)>RECENTER||Math.abs(y-cy)>RECENTER;
    if(shift){
      cx=Math.round(x/STEP)*STEP;cy=Math.round(y/STEP)*STEP;
      const dx=cx*Math.SQRT2,dz=cy*Math.sqrt(3);
      sun.target.position.set((dx-dz)/2,0,(-dx-dz)/2);
      sun.position.set(sun.target.position.x+45,90,sun.target.position.z+45);
    }
    uniform.value.set(.5+(x-cx)/WIDTH,.5+(y-cy)/WIDTH);
    pending||=actorsDirty;
    if(shift||dirty||(pending&&now-last>=REFRESH_MS)){
      shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;
      pending=false;last=now;updates++;
    }
  }
  return {decorate,update,stats:()=>({sunWeight:shadow.intensity,sunUpdates:updates})};
}
