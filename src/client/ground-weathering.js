import * as THREE from 'three';
import {BUILDING_BASE_Y} from '../shared/surface-relief.js';
import {windowHash} from '../shared/windows.js';

// One bounded, mipmapped RG8 field for the entire island. R records the
// deposits along actual changes in terrain height, and wear on the lane
// traces. G is a repeatable noise source sampled at several physical scales.
// This is built once per street view, without touching the world RNG.
export function makeWeatherField(bounds,walls,lanes,seed){
  const spanX=bounds.maxX-bounds.minX,spanZ=bounds.maxZ-bounds.minZ;
  const scale=Math.min(2,2048/Math.max(spanX,spanZ));
  const width=Math.ceil(spanX*scale),height=Math.ceil(spanZ*scale),data=new Uint8Array(width*height*2);
  let random=windowHash(seed,'ground-weather')||1;
  for(let i=1;i<data.length;i+=2){
    random^=random<<13;random^=random>>>17;random^=random<<5;
    data[i]=random>>>24;
  }
  function stroke(ax,az,bx,bz,radius,opacity){
    const x=(ax-bounds.minX)*scale-.5,z=(az-bounds.minZ)*scale-.5;
    const dx=(bx-ax)*scale,dz=(bz-az)*scale,len2=dx*dx+dz*dz;
    const r=radius*scale,invR2=1/(r*r);
    const left=Math.max(0,Math.ceil(x+Math.min(0,dx)-r)),right=Math.min(width-1,Math.floor(x+Math.max(0,dx)+r));
    const top=Math.max(0,Math.ceil(z+Math.min(0,dz)-r)),bottom=Math.min(height-1,Math.floor(z+Math.max(0,dz)+r));
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const u=i-x,v=j-z,t=len2?Math.max(0,Math.min(1,(u*dx+v*dz)/len2)):0;
      const d=1-((u-dx*t)**2+(v-dz*t)**2)*invR2;
      if(d<=0)continue;
      const k=2*(j*width+i);
      data[k]=Math.max(data[k],Math.round(opacity*d*d));
    }
  }
  let curbSegments=0,foundationSegments=0,repairs=0;
  for(const {points:[a,b,c,d],material} of walls){
    // Skip the artificial perimeter at the edge of the map. Shared patch
    // cuts with equal heights never appear in the relief wall list.
    if((a.x===b.x&&(a.x===bounds.minX||a.x===bounds.maxX))||
       (a.z===b.z&&(a.z===bounds.minZ||a.z===bounds.maxZ)))continue;
    const foundation=Math.abs(Math.max(a.y,b.y,c.y,d.y)-BUILDING_BASE_Y)<1e-5;
    if(foundation)foundationSegments++;
    else if(material==='curb-concrete')curbSegments++;
    stroke(a.x,a.z,b.x,b.z,.84,foundation?175:material==='grass'?185:255);
  }
  for(const lane of lanes){
    const points=lane.motion?.poses??[lane.from,lane.to];
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],x=b.x-a.x,z=b.z-a.z,len=Math.hypot(x,z);
      if(len<1e-5)continue;
      for(const side of [-.77,.77]){
        const sx=-z/len*side,sz=x/len*side;
        stroke(a.x+sx,a.z+sz,b.x+sx,b.z+sz,.63,87);
      }
    }
    // Occasional patches follow the street orientation, including bends.
    const key=windowHash(seed,lane.id);
    if(key%4!==0)continue;
    const i=1+Math.floor((points.length-1)*((key>>>8)%900+50)/1000);
    const a=points[i-1],b=points[i],x=b.x-a.x,z=b.z-a.z,len=Math.hypot(x,z);
    if(len<1e-5)continue;
    const t=.22+((key>>>13)%57)*.01,side=(key>>>22)%3*.6-.6;
    const cx=a.x+x*t-side*z/len,cz=a.z+z*t+side*x/len;
    const half=.45+((key>>>4)%12)*.1;
    stroke(cx-x/len*half,cz-z/len*half,cx+x/len*half,cz+z/len*half,.94,244);
    repairs++;
  }
  const texture=new THREE.DataTexture(data,width,height,THREE.RGFormat);
  texture.generateMipmaps=true;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.needsUpdate=true;
  return {texture,scale,curbSegments,foundationSegments,repairs};
}

// Ground lighting already supplies vGroundPosition. Weathering modifies
// albedo before the Lambert lighting, local shadows and vehicle beams.
const surface={
  grass:`
    float dry=smoothstep(-.28,.55,weatherPatch+.35*weatherEdge);
    vec3 weatherTint=mix(vec3(.83,.97,.91),vec3(1.43,1.12,.91),dry);
    weatherTint*=1.+.22*weatherPatch+.24*weatherGrain;
    weatherTint*=mix(vec3(1.),vec3(1.09,.78,.71),weatherEdge);`,
  asphalt:`
    vec3 weatherTint=vec3(1.+.19*weatherPatch+.105*weatherGrain);
    weatherTint*=mix(vec3(1.),vec3(.70,.67,.64),weatherEdge);`,
  concrete:`
    vec3 weatherTint=vec3(1.+.12*weatherPatch+.075*weatherGrain);
    weatherTint*=mix(vec3(1.),vec3(.78,.73,.68),weatherEdge);`,
  paint:`
    float chips=smoothstep(.16,.5,weatherGrain+.34*weatherPatch);
    vec3 weatherTint=vec3(.94-.49*chips-.25*weatherEdge+.08*weatherPatch);`
};
export function makeGroundWeathering(bounds,walls,lanes,seed){
  const field=makeWeatherField(bounds,walls,lanes,seed),texture=field.texture;
  const {width,height,data}=texture.image;
  const uniforms={weatherField:{value:texture},weatherStrength:{value:.75},
    weatherGrid:{value:new THREE.Vector4(bounds.minX,bounds.minZ,field.scale/width,field.scale/height)}};
  const materials=new Set();
  function decorate(material){
    const id=material.name;
    const kind=id==='grass'||id==='asphalt'?id:id.endsWith('-paint')?'paint':id.startsWith('curb-')||id.startsWith('sidewalk-')?'concrete':null;
    if(!kind)return;
    materials.add(material);
    const base=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer){
      base.call(this,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader=`uniform sampler2D weatherField;
uniform vec4 weatherGrid;
uniform float weatherStrength;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
  if(weatherStrength>0.){
    vec2 weatherP=vGroundPosition.xz;
    vec2 weatherPixel=1./vec2(textureSize(weatherField,0));
    vec2 weatherUV=(weatherP-weatherGrid.xy)*weatherGrid.zw;
    float weatherEdge=texture2D(weatherField,clamp(weatherUV,.5*weatherPixel,1.-.5*weatherPixel)).r;
    vec2 weatherRot=mat2(.8,.6,-.6,.8)*weatherP;
    float weatherPatch=(texture2D(weatherField,weatherRot*weatherPixel*.078).g-.5)
                      +.52*(texture2D(weatherField,weatherP*weatherPixel*.86).g-.5);
    float weatherGrain=texture2D(weatherField,weatherRot*weatherPixel*17.).g-.5;
    weatherEdge=clamp(weatherEdge*(1.+.60*weatherPatch+.45*weatherGrain),0.,1.);
    ${surface[kind]}
    diffuseColor.rgb*=mix(vec3(1.),weatherTint,weatherStrength);
  }`);
    };
    material.customProgramCacheKey=()=>key+'|ground-weather-v1-'+kind;
    material.needsUpdate=true;
  }
  function setWeathering(value){
    if(Number.isFinite(value))uniforms.weatherStrength.value=Math.max(0,Math.min(1,value));
  }
  function weatheringStats(){
    return {strength:uniforms.weatherStrength.value,materials:materials.size,dataBytes:data.byteLength,
      curbSegments:field.curbSegments,foundationSegments:field.foundationSegments,repairs:field.repairs};
  }
  function dispose(){texture.dispose();materials.clear();}
  return {decorate,setWeathering,weatheringStats,dispose};
}
