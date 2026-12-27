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
const skyFragment=`
varying vec3 ray;
uniform vec3 solar;
uniform float daylight;
uniform float warmth;
uniform float sunlight;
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
  const uniforms={solar:{value:direction},daylight:{value:1},warmth:{value:0},sunlight:{value:1}};
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),new THREE.ShaderMaterial({
    uniforms,vertexShader:skyVertex,fragmentShader:skyFragment,side:THREE.BackSide,depthWrite:false,toneMapped:false
  }));
  const opacity={value:0};
  const stars=new THREE.Points(starField(),new THREE.ShaderMaterial({
    uniforms:{strength:opacity},transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,
    vertexShader:`attribute vec3 tint; attribute float diameter; varying vec3 starlight;
      void main(){starlight=tint;gl_PointSize=diameter;${project}}`,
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
  function update(state,sun,skyLight,streets){
    const {x,y,z,daylight,warm,direct}=state;
    direction.set(x,y,z);
    uniforms.daylight.value=daylight;uniforms.warmth.value=warm;uniforms.sunlight.value=direct;
    opacity.value=state.stars;stars.visible=state.stars>0;
    skyLight.color.lerpColors(nightSky,daySky,daylight).lerp(rose,warm*.58);
    skyLight.groundColor.lerpColors(nightGround,dayGround,daylight);
    skyLight.intensity=.27+((streets?1.65:2)-.27)*daylight*(1-warm*.25);
    sun.color.lerpColors(ivory,gold,warm);
    sun.intensity=(streets?2.3:2.1)*direct;
  }
  return {group,update,direction};
}
