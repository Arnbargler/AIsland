import * as THREE from 'three';
import {VEHICLE_PROFILES} from '../shared/mobility.js';
import {MAX_VEHICLES_PER_TYPE} from '../shared/protocol.js';

// Rear-axle space, +X forward. Both projected beams and the physical
// lenses use the same anchors. The housing stands 4 cm proud of the body.
function layout(profile,height){
  return Object.freeze({front:profile.front+.04,rear:profile.rear+.04,halfGap:profile.width*.37,height});
}
const car=layout(VEHICLE_PROFILES.car,.66),bus=layout(VEHICLE_PROFILES.bus,.84);
export const lampLayout=type=>type===2?bus:car;

export function runningLightPower(id,darkness){
  // A driver's twilight threshold stays the same through reconnects,
  // preview scrubbing and direction reversals. Use no simulation RNG.
  const start=.17+((Math.imul(id,0x9e3779b1)>>>24)/255)*.42;
  return THREE.MathUtils.smoothstep(darkness,start,start+.20);
}

// One indexed lens batch and one billboard batch per vehicle profile.
// Share compact instance data between both. Lamps are unlit surfaces and
// never enter the spotlight selector, shadow passes or picking meshes.
function geometry(type,halo){
  const g=new THREE.InstancedBufferGeometry(),positions=[],uv=[],kind=[],indices=[];
  const p=lampLayout(type);
  function lamp(x,y,z,r,k){
    const base=kind.length,dir=Math.sign(x);
    const radius=halo?0:r;
    function add(u,v,back=0){
      positions.push(x-dir*back,y+v*radius,z+u*radius);
      uv.push(u,v);kind.push(k);
    }
    if(halo){
      add(-1,-1);add(1,-1);add(1,1);add(-1,1);
      indices.push(base,base+1,base+2,base,base+2,base+3);
      return;
    }
    // A short beveled bezel and a flat circular sealed-beam lens.
    add(0,0);
    const n=12;
    for(let j=0;j<n;j++){
      const angle=2*Math.PI*j/n,a=base+1+2*j,b=base+1+2*((j+1)%n);
      const u=Math.cos(angle),v=Math.sin(angle);
      add(u*.84,v*.84);add(u,v,.039);
      indices.push(base,a,b,a,a+1,b,b,a+1,b+1);
    }
  }
  for(const side of [-1,1]){
    lamp(p.front,p.height,side*p.halfGap,type===1?.125:.14,0);
    lamp(-p.rear,p.height,side*p.halfGap,.10,1);
    if(type===2){
      lamp(p.front-.08,2.60,side*.91,.052,2);
      lamp(-p.rear+.08,2.60,side*.91,.052,2);
    }
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('kind',new THREE.Float32BufferAttribute(kind,1));
  g.setIndex(indices);g.instanceCount=0;
  return g;
}

const vertex=`
attribute vec4 axle;
attribute vec2 signal;
attribute float kind;
uniform float brightness;
uniform float darkness;
uniform vec2 pixels;
uniform float glow;
varying vec2 local;
varying vec3 lampColor;
varying float farMix;
varying float aura;
void main(){
  local=uv;
  vec2 axis=axle.zw;
  vec2 xz=axle.xy+axis*position.x+vec2(-axis.y,axis.x)*position.z;
  vec3 world=vec3(xz.x,position.y,xz.y);
  vec3 view=cameraPosition-world;
  float distanceToEye=max(length(view),.01);
  view/=distanceToEye;
  float facing=dot(view.xz,axis)*sign(position.x);
  float overhead=smoothstep(.25,.90,view.y);
  float front=max(0.,facing);
  float day=1.-darkness;
  bool head=kind<.5,tail=kind>.5&&kind<1.5;
  vec3 tint=head?vec3(1.,.665,.34):tail?vec3(1.,.012,.004):vec3(1.,.34,.012);
  float power=head?signal.x*brightness:tail?mix(.21*signal.x,1.,signal.y):.70*signal.x;
  farMix=smoothstep(100.,250.,distanceToEye);
  #ifdef HALO
    // The bright core survives as a tiny point at distance even with
    // glow disabled. Near the camera only a directional halo is needed.
    float distanceFade=smoothstep(30.,120.,distanceToEye);
    float visible=max(smoothstep(-.05,.65,facing),overhead);
    float spread=head?.55:tail?.30:.14;
    vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
    float focal=pixels.y*.5*projectionMatrix[1][1];
    float radius=clamp(spread*focal/max(.1,clip.w),3.,64.);
    // Overhead views see the housings edge-on. Preserve a tiny glint.
    radius=mix(radius,3.,overhead);
    float core=max(max(distanceFade,overhead),1.-smoothstep(3.,6.,radius));
    aura=glow*mix(head?.36:.24,0.,core)*front*front;
    // Amber bus markers fade into the paired white and red lights.
    if(kind>1.5)visible*=1.-distanceFade;
    lampColor=tint*power*visible;
    farMix=core;
    gl_Position=clip;
    gl_Position.xy+=uv*radius*2./pixels*clip.w;
    // A camera-facing glow can intersect its own bumper at oblique
    // angles. Bias only its depth towards the eye, keeping depth testing
    // against nearer traffic and scenery, and the exact lens position.
    float bias=min(.24,.04+spread*sqrt(max(0.,1.-front*front)));
    gl_Position.z+=projectionMatrix[3][2]*bias/max(.1,clip.w-bias);
    if(power<=0.||visible<=0.||(core<=0.&&aura<=0.))gl_Position=vec4(2.,2.,2.,1.);
  #else
    vec3 glass=head?vec3(.29,.33,.35):tail?vec3(.16,.005,.002):vec3(.29,.095,.003);
    lampColor=glass*(.07+.93*day)*max(0.,1.-3.*power)+tint*power;
    aura=0.;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  #endif
}`;
const fragment=`
uniform float darkness;
varying vec2 local;
varying vec3 lampColor;
varying float farMix;
varying float aura;
void main(){
  float r2=dot(local,local);
  #ifdef HALO
    float point=farMix*exp(-7.*r2);
    gl_FragColor=vec4(lampColor,aura*exp(-5.5*r2)+point);
  #else
    float edge=smoothstep(.67,.75,r2);
    vec3 chrome=vec3(.75,.79,.80)*(.07+.93*(1.-darkness))*(.55+.36*local.y);
    vec3 lens=lampColor*(1.-.34*r2+.12*local.y);
    gl_FragColor=vec4(mix(lens,chrome,edge),1.-farMix);
  #endif
  #include <colorspace_fragment>
}`;

export function makeVehicleLamps(cars=MAX_VEHICLES_PER_TYPE,buses=MAX_VEHICLES_PER_TYPE){
  const group=new THREE.Group();
  const uniforms={brightness:{value:1},darkness:{value:0},glow:{value:1},pixels:{value:new THREE.Vector2(1,1)}};
  const material=halo=>new THREE.ShaderMaterial({
    uniforms,defines:halo?{HALO:1}:{},
    vertexShader:vertex,fragmentShader:fragment,
    side:THREE.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:false,toneMapped:false,
    blending:halo?THREE.AdditiveBlending:THREE.NormalBlending
  });
  const lensMaterial=material(false),haloMaterial=material(true);
  function batch(type,capacity){
    const attr=n=>new THREE.InstancedBufferAttribute(new Float32Array(capacity*n),n).setUsage(THREE.DynamicDrawUsage);
    const axle=attr(4),signal=attr(2);
    function mesh(halo){
      const g=geometry(type,halo);
      g.setAttribute('axle',axle);g.setAttribute('signal',signal);
      const m=new THREE.Mesh(g,halo?haloMaterial:lensMaterial);
      m.frustumCulled=false;m.visible=false;
      m.name=(type===1?'Car ':'Bus ')+(halo?'lamp glow':'lamp lenses');
      // Draw in front of opaque vehicle bodies, behind transparent windows.
      m.renderOrder=halo?-9:-10;
      if(halo)m.onBeforeRender=renderer=>renderer.getDrawingBufferSize(uniforms.pixels.value);
      group.add(m);return m;
    }
    return {axle,signal,lens:mesh(false),halo:mesh(true),near:0,far:0,capacity};
  }
  const batches=[batch(1,cars),batch(2,buses)];
  let litVehicles=0,brakingVehicles=0,nearbyFixtures=0;
  function update(poses,camera,darkness,settings){
    const on=settings.mode!=='off';
    group.visible=on;
    uniforms.brightness.value=settings.brightness;uniforms.darkness.value=darkness;uniforms.glow.value=+settings.glow;
    litVehicles=brakingVehicles=nearbyFixtures=0;
    for(const b of batches)b.near=b.far=0;
    for(const p of poses){
      p.power=on?runningLightPower(p.id,darkness):0;
      if(!on)continue;
      const b=batches[p.type-1],eye=camera.position;
      const dx=p.x-eye.x,dz=p.z-eye.z;
      const near=dx*dx+dz*dz+eye.y*eye.y<256**2;
      const slot=near?b.near++:b.capacity-1-b.far++;
      b.axle.setXYZW(slot,p.x,p.z,Math.cos(p.heading),Math.sin(p.heading));
      b.signal.setXY(slot,p.power,p.brake);
      if(p.power>0)litVehicles++;
      if(p.brake>0)brakingVehicles++;
    }
    for(const b of batches){
      nearbyFixtures+=b.near;
      b.lens.visible=b.near>0;b.lens.geometry.instanceCount=b.near;
      b.halo.visible=(litVehicles+brakingVehicles)>0&&b.near+b.far>0;
      // Counts can differ from capacity after a snapshot or test reset.
      // Compact the far suffix behind the near prefix for one glow pass.
      if(b.far&&b.near+b.far<b.capacity){
        for(const a of [b.axle,b.signal])a.array.copyWithin(b.near*a.itemSize,(b.capacity-b.far)*a.itemSize);
      }
      b.halo.geometry.instanceCount=b.near+b.far;
      if(b.near+b.far){b.axle.needsUpdate=true;b.signal.needsUpdate=true;}
    }
  }
  function dispose(){
    group.removeFromParent();
    for(const b of batches){b.lens.geometry.dispose();b.halo.geometry.dispose();}
    lensMaterial.dispose();haloMaterial.dispose();
  }
  return {group,update,dispose,stats:()=>({litVehicles,brakingVehicles,nearbyFixtures})};
}
