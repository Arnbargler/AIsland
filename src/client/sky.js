import * as THREE from 'three';

// Both layers are at the far plane, behind opaque scenery and ahead of
// transparent windows. Ignore camera translation so the sky stays at infinity.
// Colours are authored in linear RGB. Keep the disc and star cores readable
// independent of the surface exposure and tone mapper.
const project=`
  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0);
  gl_Position=clip.xyww;
`;
const skyVertex=`
varying vec3 ray;
void main(){
  ray=position;
  ${project}
}`;
// One periodic, seeded R8 tile for the whole sky. Its mip chain avoids
// shimmer where the projected cloud layer recedes toward the horizon.
function cloudTexture(){
  const size=256,field=new Float32Array(size*size);
  let seed=1943056,weight=1,total=0;
  for(let n=8;n<=size;n*=2){
    const grid=new Float32Array(n*n);
    for(let i=0;i<grid.length;i++){
      seed=(1664525*seed+1013904223)>>>0;
      grid[i]=seed/4294967296;
    }
    for(let y=0;y<size;y++){
      const v=y*n/size,iy=Math.floor(v),row=iy*n,next=((iy+1)%n)*n;
      const fy=v-iy,sy=fy*fy*(3-2*fy);
      for(let x=0;x<size;x++){
        const u=x*n/size,ix=Math.floor(u),right=(ix+1)%n;
        const fx=u-ix,sx=fx*fx*(3-2*fx);
        const a=grid[row+ix]*(1-sx)+grid[row+right]*sx,b=grid[next+ix]*(1-sx)+grid[next+right]*sx;
        field[y*size+x]+=weight*(a*(1-sy)+b*sy);
      }
    }
    total+=weight;weight*=.66;
  }
  const tile=new THREE.DataTexture(Uint8Array.from(field,x=>Math.round(x*255/total)),size,size,THREE.RedFormat);
  tile.name='Cloud noise';tile.wrapS=tile.wrapT=THREE.RepeatWrapping;
  tile.generateMipmaps=true;tile.minFilter=THREE.LinearMipmapLinearFilter;tile.magFilter=THREE.LinearFilter;
  tile.needsUpdate=true;
  return tile;
}

// The same projected density masks the stars in their vertex shader.
// A rotated, smaller sample supplies wispy edges without a large texture.
const cloudLayer=`
uniform sampler2D cloudNoise;
uniform vec2 cloudWind;
uniform float cloudCover;
vec2 cloudUV(vec3 dir){
  return dir.xz*(.27/(.12+max(0.,dir.y)))+cloudWind;
}
float cloudField(vec2 p){
  float mass=texture2D(cloudNoise,p).r;
  float detail=texture2D(cloudNoise,vec2(p.x+p.y,p.x-p.y)*3.1).r;
  return .82*mass+.18*detail;
}
float cloudOpacity(float density,float height){
  float edge=.75-.49*cloudCover;
  return smoothstep(edge-.095,edge+.105,density)*smoothstep(0.,.16,cloudCover)*smoothstep(.012,.18,height);
}
`;
const skyFragment=`
varying vec3 ray;
uniform vec3 solar;
uniform float daylight;
uniform float warmth;
uniform float sunlight;
uniform float overcast;
${cloudLayer}
void main(){
  vec3 dir=normalize(ray);
  float height=max(0.0,dir.y);
  float toward=max(0.0,dot(dir,solar));
  float band=1.0-smoothstep(0.0,.55,height);
  float twilight=4.0*daylight*(1.0-daylight);
  vec3 midnight=mix(vec3(.009,.017,.043),vec3(.001,.002,.011),smoothstep(0.0,.65,height));
  vec3 noon=mix(vec3(.65,.81,.92),vec3(.055,.25,.57),sqrt(height));
  vec3 sky=mix(midnight,noon,daylight);
  // Violet twilight, with a warmer band of light toward the solar azimuth.
  sky=mix(sky,mix(vec3(.39,.115,.125),vec3(.053,.041,.17),smoothstep(.02,.46,height)),twilight*.82);
  float amber=max(twilight,warmth*.74)*band;
  sky=mix(sky,vec3(1.0,.37,.085),amber*(.15+.84*toward*toward));
  float disc=length(dir-solar);
  float width=max(.0006,fwidth(disc));
  float halo=.018/(.012+disc*disc*4.0);
  vec3 radiance=mix(vec3(1.,.67,.27),vec3(1.,.94,.79),1.0-warmth);
  sky+=radiance*halo*(.34+.66*warmth)*sunlight;
  sky=mix(sky,vec3(1.,.98,.78),smoothstep(0.,.32,sunlight)*(1.-smoothstep(.014-width,.014+width,disc)));
  if(cloudCover>0.){
    vec2 p=cloudUV(dir);
    float density=cloudField(p);
    // The falloff toward the sun highlights exposed edges and cools the
    // interiors. Keep some contrast even under a full overcast.
    float shelter=texture2D(cloudNoise,p+.014*solar.xz).r;
    float rim=clamp(.48+2.65*(density-shelter)-1.12*(density-.53),0.,1.);
    float light=clamp(.82*rim+.29*toward*toward,0.,1.);
    vec3 lit=mix(vec3(.42,.51,.63),vec3(1.02,1.,.97),light);
    lit=mix(lit,vec3(1.,.49,.24)*(.4+.72*light),warmth*(.4+.58*toward));
    lit*=1.-.22*overcast;
    vec3 night=mix(vec3(.006,.009,.019),vec3(.019,.025,.045),light);
    vec3 cloud=mix(night,lit,daylight);
    sky=mix(sky,cloud,cloudOpacity(density,height)*(.89+.1*overcast));
  }
  // Continue below the edge of the finite map without drawing sky overhead
  // colours directly underneath an orbiting camera.
  vec3 below=mix(vec3(.0024,.0044,.0116),vec3(.032,.063,.08),daylight);
  gl_FragColor=vec4(mix(below,sky,smoothstep(-.19,.002,dir.y)),1.);
  #include <colorspace_fragment>
}`;

function starField(){
  // A fixed seed keeps the same sky during reconnect, scrubbing and AA rebuild.
  let seed=19550101;
  function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;}
  const p=[],colors=[],size=[];
  for(let i=0;i<1955;i++){
    const y=.018+random()*.982,r=Math.sqrt(1-y*y),a=random()*Math.PI*2;
    const m=random()**4,tint=random(),power=(.23+.77*m)*Math.min(1,(y-.018)*6);
    p.push(r*Math.cos(a),y,r*Math.sin(a));
    colors.push((.69+.31*tint)*power,(.79+.15*tint)*power,(1-.29*tint)*power);
    size.push(1.25+1.85*m);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('tint',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('diameter',new THREE.Float32BufferAttribute(size,1));
  return g;
}

export function makeSky(){
  const group=new THREE.Group(),direction=new THREE.Vector3(0,1,0);
  const cloudUniforms={cloudNoise:{value:null},cloudWind:{value:new THREE.Vector2()},cloudCover:{value:0}};
  const uniforms={...cloudUniforms,overcast:{value:0},solar:{value:direction},daylight:{value:1},warmth:{value:0},sunlight:{value:1}};
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),new THREE.ShaderMaterial({
    uniforms,vertexShader:skyVertex,fragmentShader:skyFragment,side:THREE.BackSide,depthWrite:false,toneMapped:false
  }));
  const opacity={value:0};
  const stars=new THREE.Points(starField(),new THREE.ShaderMaterial({
    uniforms:{...cloudUniforms,strength:opacity},transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,
    vertexShader:`${cloudLayer}
      attribute vec3 tint; attribute float diameter; varying vec3 starlight;
      void main(){
        starlight=tint;
        if(cloudCover>0.)starlight*=1.-cloudOpacity(cloudField(cloudUV(position)),position.y);
        gl_PointSize=diameter;
        ${project}
      }`,
    fragmentShader:`uniform float strength; varying vec3 starlight;
      void main(){
        vec2 d=gl_PointCoord-.5;
        float core=1.-smoothstep(.004,.245,dot(d,d));
        gl_FragColor=vec4(starlight,core*strength);
        #include <colorspace_fragment>
      }`
  }));
  sky.name='Sky';stars.name='Stars';
  // Opaque sky draws last to avoid shading hidden pixels. Stars are the
  // first transparent pass so glazing and curtains layer over the stars.
  sky.renderOrder=10000;stars.renderOrder=-10000;
  sky.frustumCulled=stars.frustumCulled=false;stars.visible=false;
  group.add(sky,stars);
  const nightSky=new THREE.Color(0x7896be),daySky=new THREE.Color(0xe4f3f9),rose=new THREE.Color(0xffc69c);
  const nightGround=new THREE.Color(0x343848),dayGround=new THREE.Color(0x748177);
  const ivory=new THREE.Color(0xfff2dc),gold=new THREE.Color(0xff9645);
  const mist=new THREE.FogExp2(0,0);
  const nightHorizon=new THREE.Color(.009,.017,.043),dayHorizon=new THREE.Color(.65,.81,.92);
  const violet=new THREE.Color(.39,.115,.125),amber=new THREE.Color(1,.37,.085);
  let haze=0,clouds=0,sunTransmission=1;
  function setAtmosphere(settings){
    const level=x=>Number.isFinite(x)?THREE.MathUtils.clamp(x,0,1):0;
    haze=level(settings.haze);clouds=level(settings.clouds);
    if(clouds&&!cloudUniforms.cloudNoise.value)cloudUniforms.cloudNoise.value=cloudTexture();
  }
  function atmosphereStats(){
    return {haze,clouds,fogDensity:mist.density,hazeAt400m:1-Math.exp(-((400*mist.density)**2)),
      sunTransmission,cloudSamples:cloudUniforms.cloudCover.value?3:0};
  }
  function update(state,sun,skyLight,streets,now=0,altitude=0){
    const {x,y,z,daylight,warm,direct}=state;
    // Real seconds keep the wind gentle even at 120x civil speed. Wrap
    // the large displacement over whole periods of both cloud octaves.
    cloudUniforms.cloudWind.value.set((now/720000)%10,(now/2400000)%10);
    cloudUniforms.cloudCover.value=streets?clouds:0;
    const overcast=THREE.MathUtils.smoothstep(cloudUniforms.cloudCover.value,.56,1);
    uniforms.overcast.value=overcast;
    sunTransmission=1-.74*overcast;
    // Match the sky opposite the sun. Thin the layer at altitude so the
    // whole island stays legible in the high map view. Keep one fog object
    // on street worlds even at zero to avoid recompiling lit materials.
    const twilight=4*daylight*(1-daylight);
    mist.color.lerpColors(nightHorizon,dayHorizon,daylight).lerp(violet,twilight*.82).lerp(amber,Math.max(twilight,warm*.74)*.15);
    mist.density=streets ? .0022*haze*(1+.2*twilight)/Math.hypot(1,Math.max(0,altitude)/220) : 0;
    direction.set(x,y,z);
    uniforms.daylight.value=daylight;uniforms.warmth.value=warm;uniforms.sunlight.value=direct*sunTransmission;
    opacity.value=state.stars;stars.visible=state.stars>0;
    skyLight.color.lerpColors(nightSky,daySky,daylight).lerp(rose,warm*.58);
    skyLight.groundColor.lerpColors(nightGround,dayGround,daylight);
    skyLight.intensity=.27+((streets?1.65:2)-.27)*daylight*(1-warm*.25);
    sun.color.lerpColors(ivory,gold,warm);
    skyLight.intensity+=overcast*.28*daylight;
    sun.intensity=(streets?2.3:2.1)*direct*sunTransmission;
    return streets?mist:null;
  }
  return {group,update,direction,setAtmosphere,atmosphereStats};
}
