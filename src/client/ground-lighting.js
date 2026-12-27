// A compact world-space index into the real exterior light definitions.
// Each ground fragment looks up only fixtures touching its 4 m cell. This
// avoids a city-sized irradiance image and rebuilding it during every fade.
import * as THREE from 'three';

const CELL=4,WIDTH=1024,STRIDE=3;
function dataTexture(data,format){
  const channels=format===THREE.RedFormat?1:4;
  const t=new THREE.DataTexture(data,WIDTH,data.length/(channels*WIDTH),format,THREE.FloatType);
  t.needsUpdate=true;
  return t;
}
const shaderSource=`
uniform highp sampler2D groundIndex;
uniform highp sampler2D groundLamps;
uniform vec4 groundGrid;
uniform bool groundLit;
varying vec3 vGroundPosition;
ivec2 groundAddress(int n){return ivec2(n%1024,n/1024);}
int groundRead(int n){return int(texelFetch(groundIndex,groundAddress(n),0).r);}
vec3 groundIrradiance(vec3 normalView){
  ivec2 cell=ivec2(clamp(floor((vGroundPosition.xz-groundGrid.xy)/4.0),vec2(0.0),groundGrid.zw-1.0));
  int n=cell.y*int(groundGrid.z)+cell.x;
  int end=groundRead(n+1);
  vec3 lightSum=vec3(0.0);
  for(int i=groundRead(n);i<end;i++){
    int lamp=groundRead(i);
    vec4 tint=texelFetch(groundLamps,groundAddress(lamp),0);
    if(tint.w==0.0)continue;
    vec4 p=texelFetch(groundLamps,groundAddress(lamp+1),0);
    vec3 delta=vGroundPosition-p.xyz;
    float d2=dot(delta,delta);
    if(d2>=p.w*p.w)continue;
    vec4 axis=texelFetch(groundLamps,groundAddress(lamp+2),0);
    vec3 ray=delta*inversesqrt(max(d2,1e-8));
    float cone=getSpotAttenuation(axis.w,tint.w,dot(ray,axis.xyz));
    float cosine=max(0.0,dot(normalView,mat3(viewMatrix)*(-ray)));
    lightSum+=tint.rgb*(cosine*cone*getDistanceAttenuation(sqrt(d2),p.w,2.0));
  }
  return lightSum;
}
`;
export function makeGroundLighting(bounds){
  const nx=Math.ceil((bounds.maxX-bounds.minX)/CELL),nz=Math.ceil((bounds.maxZ-bounds.minZ)/CELL);
  const records=new Map(),coverage=new Map(),pending=new Set();
  const uniforms={groundGrid:{value:new THREE.Vector4(bounds.minX,bounds.minZ,nx,nz)},
    groundLit:{value:false},groundIndex:{value:null},groundLamps:{value:null}};
  let rebuild=true,powered=0,fullUpload=true;
  // Geometry is fixed for this world. Switches and curtains only change power.
  function set(source,power=source.intensity){
    let r=records.get(source.id);
    if(!r){
      r={index:records.size*STRIDE,source,tint:new THREE.Color(source.color),power:0};
      records.set(source.id,r);rebuild=true;
    }
    if(power===r.power)return;
    powered+=Number(power>0)-Number(r.power>0);r.power=power;pending.add(r);
  }
  function build(){
    const bins=new Array(nx*nz);
    const data=new Float32Array(Math.max(1,Math.ceil(records.size*STRIDE/WIDTH))*WIDTH*4);
    let count=0;
    for(const r of records.values()){
      const {position:p,range,direction,angle}=r.source;
      const x=p.x-bounds.minX,z=p.z-bounds.minZ;
      for(let j=Math.max(0,Math.floor((z-range)/CELL));j<=Math.min(nz-1,Math.floor((z+range)/CELL));j++)
        for(let i=Math.max(0,Math.floor((x-range)/CELL));i<=Math.min(nx-1,Math.floor((x+range)/CELL));i++){
          const dx=Math.max(0,Math.abs(x-(i+.5)*CELL)-CELL/2),dz=Math.max(0,Math.abs(z-(j+.5)*CELL)-CELL/2);
          if(dx*dx+dz*dz>range*range)continue;
          (bins[j*nx+i]??=[]).push(r.index);count++;
        }
      data.set([p.x,p.y,p.z,range,direction.x,direction.y,direction.z,Math.cos(angle)],r.index*4+4);
      pending.add(r);
    }
    // Prefix offsets followed by an untruncated list of nearby lamp indices.
    const index=new Float32Array(Math.ceil((bins.length+1+count)/WIDTH)*WIDTH);
    let cursor=bins.length+1;
    for(let i=0;i<bins.length;i++){
      index[i]=cursor;
      if(bins[i])for(const id of bins[i])index[cursor++]=id;
    }
    index[bins.length]=cursor;
    dispose();
    uniforms.groundIndex.value=dataTexture(index,THREE.RedFormat);
    uniforms.groundLamps.value=dataTexture(data,THREE.RGBAFormat);
    resetGPU();
    uniforms.groundLamps.value.onUpdate=()=>{fullUpload=false;};
    rebuild=false;
  }
  function setCoverage(next){
    if(rebuild)build();
    for(const id of new Set([...coverage.keys(),...next.keys()])){
      const r=records.get(id),w=next.get(id)??0;
      if(!r||w===(coverage.get(id)??0))continue;
      if(w)coverage.set(id,w);else coverage.delete(id);
      pending.add(r);
    }
    if(!pending.size)return;
    const lamps=uniforms.groundLamps.value,data=lamps.image.data;
    const partial=!fullUpload&&pending.size<=64;
    if(!partial)resetGPU();
    for(const {index,source,power,tint} of pending){
      const i=index*4,k=power*(1-(coverage.get(source.id)??0));
      data[i]=k*tint.r;data[i+1]=k*tint.g;data[i+2]=k*tint.b;
      data[i+3]=k>0?Math.cos(source.angle*(1-source.penumbra)):0;
      if(partial)lamps.addUpdateRange(i,4);
    }
    uniforms.groundLit.value=powered>0;
    lamps.needsUpdate=true;pending.clear();
  }
  function resetGPU(){
    fullUpload=true;uniforms.groundLamps.value?.clearUpdateRanges();
  }
  function decorate(material){
    const base=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer){
      base.call(this,shader,renderer);Object.assign(shader.uniforms,uniforms);
      // Terrain and its painted overlays share the same world transform.
      shader.vertexShader='varying vec3 vGroundPosition;\n'+(shader.vertexShader??'').replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundPosition=(modelMatrix*vec4(transformed,1.0)).xyz;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_pars_begin>','#include <lights_pars_begin>\n'+shaderSource)
        .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        if(groundLit)reflectedLight.directDiffuse+=groundIrradiance(geometryNormal)*BRDF_Lambert(material.diffuseColor);`);
    };
    material.customProgramCacheKey=()=>key+'|terrain-irradiance-v1';material.needsUpdate=true;
  }
  function stats(){return {groundSources:records.size,groundPowered:powered,
    groundBytes:(uniforms.groundIndex.value?.image.data.byteLength??0)+(uniforms.groundLamps.value?.image.data.byteLength??0)};}
  function dispose(){uniforms.groundIndex.value?.dispose();uniforms.groundLamps.value?.dispose();}
  return {set,setCoverage,decorate,dispose,stats,resetGPU};
}
