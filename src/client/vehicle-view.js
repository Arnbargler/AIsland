import * as THREE from 'three';
import {VEHICLE_PROFILES} from '../shared/mobility.js';
import {readVehiclePose,MAX_VEHICLES_PER_TYPE} from '../shared/protocol.js';

// Deliberately cheap original test vehicles, in rear-axle coordinates. Body
// dimensions come from the same shared profiles as swept collision checks.
const palette=[0x73938d,0xb6a178,0x8c4642,0x546b86,0xd5c7a5,0x415b55,0x83768e];
function box(x,y,z,ox,oy,oz=0){const g=new THREE.BoxGeometry(x,y,z);g.translate(ox,oy,oz);return g;}
function instance(group,g,color,count){
  const o=new THREE.InstancedMesh(g,new THREE.MeshLambertMaterial({color}),count);
  o.count=0;o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);o.frustumCulled=false;group.add(o);return o;
}
// A depth-tested footprint under each chassis, with a smaller contact at
// each tyre. Share the body's exact interpolated matrix buffer, so turning,
// braking and stationary vehicles need no additional pose upload or light.
function contactMesh(body,profile,strength){
  const {front,rear,width,wheelbase}=profile,halfLength=(front+rear)/2,center=(front-rear)/2;
  const g=new THREE.PlaneGeometry(2*halfLength+1,width+1);
  g.rotateX(-Math.PI/2);g.translate(center,.011,0);
  const material=new THREE.ShaderMaterial({
    uniforms:{strength,shape:{value:new THREE.Vector4(center,halfLength,width/2,wheelbase)}},
    transparent:true,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`
      varying vec2 local;
      varying float fade;
      void main(){
        vec4 pos=modelViewMatrix*instanceMatrix*vec4(position,1.);
        local=position.xz;
        fade=1.-smoothstep(45.,100.,length(pos.xyz));
        gl_Position=projectionMatrix*pos;
      }`,
    fragmentShader:`
      uniform vec4 shape;
      uniform float strength;
      varying vec2 local;
      varying float fade;
      void main(){
        if(fade<=0.)discard;
        vec2 offset=abs(local-vec2(shape.x,0.))-shape.yz+vec2(.53,.35);
        float belly=1.-smoothstep(.02,.82,length(max(offset,vec2(0.))));
        float axle=min(abs(local.x),abs(local.x-shape.w));
        vec2 tyre=vec2(.78*axle,abs(local.y)-shape.z+.11);
        float rubber=1.-smoothstep(.06,.38,length(tyre));
        gl_FragColor=vec4(0.,0.,0.,(.48*belly+.34*rubber)*strength*fade);
      }`
  });
  const m=new THREE.InstancedMesh(g,material,0);
  m.instanceMatrix=body.instanceMatrix;m.frustumCulled=false;m.renderOrder=-2;
  m.name='Vehicle contact';m.raycast=()=>{};
  return m;
}
// Snapshots carry the stopped bit and a rear-axle position. Compare speeds
// at the midpoints of two tick intervals, independent of network arrival
// times, render interpolation and the island's accelerated civil clock.
function brakeState(p,q,dt){
  p.dt=dt;
  p.speed=dt>0?Math.hypot(p.x-q.x,p.z-q.z)/dt:0;
  const slowing=dt>0&&q.dt>0&&!q.stopped&&q.speed-p.speed>1.5*(dt+q.dt)/2;
  // Bridge small variations in the sampled speed without flashing at turns.
  // Release on departure. A stopped first sample needs no history.
  p.brakeHold=slowing?.15:dt>0&&!q.stopped?Math.max(0,q.brakeHold-dt):0;
  p.brake=p.stopped||p.brakeHold>0?1:0;
}
export function makeVehicleView(cars=MAX_VEHICLES_PER_TYPE,buses=MAX_VEHICLES_PER_TYPE){
  const group=new THREE.Group(),batches=[],matrix=new THREE.Matrix4(),wheelMatrix=new THREE.Matrix4(),wheelOffset=new THREE.Matrix4(),color=new THREE.Color();
  const contacts=new THREE.Group(),strength={value:0};
  contacts.visible=false;group.add(contacts);
  for(const [name,profile] of Object.entries(VEHICLE_PROFILES)){
    const car=name==='car',MAX=Math.max(1,car?cars:buses),length=profile.front+profile.rear,center=(profile.front-profile.rear)/2,w=profile.width;
    const body=instance(group,box(length,car?.64:1.58,w,center,car?.60:1.13),car?0xffffff:0x426e64,MAX);
    const glass=instance(group,box(car?2.05:length-.34,car?.47:.72,w-(car?.23:.10),car?1.03:center,car?1.10:2.17),0x40515b,MAX);
    const roof=instance(group,box(car?1.95:length-.16,.16,w-(car?.20:.04),car?1.03:center,car?1.39:2.60),car?0xffffff:0xe9ddbd,MAX);
    const radius=car?.31:.39,wheelWidth=.22,geometry=new THREE.CylinderGeometry(radius,radius,wheelWidth,10);geometry.rotateX(Math.PI/2);
    const wheels=instance(group,geometry,0x24282a,MAX*4);
    const contact=contactMesh(body,profile,strength);contacts.add(contact);
    batches.push({body,glass,roof,wheels,profile,car,radius,wheelWidth,contact,coloredIds:new Uint32Array(MAX)});
  }
  // One selection outline, excluded from ordinary fleet batch counts.
  const outline=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-.5,0,-.5),new THREE.Vector3(.5,0,-.5),new THREE.Vector3(.5,0,.5),new THREE.Vector3(-.5,0,.5)
  ]),new THREE.LineBasicMaterial({color:0xffed63,depthTest:false}));
  outline.visible=false;outline.renderOrder=100;group.add(outline);
  let current=[],previous=[],count=0,disposed=false,selected=0;
  const displayed=[];
  let lastTick=0,lastHz=0,lastRevision=0;
  // Interpolated poses used for both rasterized instances and click hit testing.
  const ray=new THREE.Ray(),inv=new THREE.Matrix4(),hit=new THREE.Vector3(),hitWorld=new THREE.Vector3(),bounds=new THREE.Box3();
  function capture(frame,smooth){
    const next=[],seen=new Set(),counts=[0,0];
    for(let i=0;i<frame.vehicleCount;i++){
      const p=readVehiclePose(frame,i);if(seen.has(p.id))throw Error('Duplicate vehicle pose');seen.add(p.id);if(++counts[p.type-1]>batches[p.type-1].coloredIds.length)throw Error('Fleet exceeds render capacity');next.push(p);
    }
    const dt=(frame.tick-lastTick)/frame.hz;
    const continuous=lastRevision===frame.revision&&lastHz===frame.hz&&dt>0&&dt<=.25;
    previous=next.map((p,i)=>{
      const q=current[i],match=continuous&&q?.id===p.id&&q.type===p.type;
      brakeState(p,q,match?dt:0);
      return smooth&&match?q:p;
    });
    lastTick=frame.tick;lastHz=frame.hz;lastRevision=frame.revision;
    current=next;count=next.length;
  }
  function render(alpha){
    const indexes=[0,0];outline.visible=false;displayed.length=count;
    for(let i=0;i<count;i++){
      const p=current[i],q=previous[i],b=batches[p.type-1],slot=indexes[p.type-1]++;
      const angle=q.heading+Math.atan2(Math.sin(p.heading-q.heading),Math.cos(p.heading-q.heading))*alpha;
      const x=q.x+(p.x-q.x)*alpha,z=q.z+(p.z-q.z)*alpha;
      matrix.makeRotationY(-angle);matrix.setPosition(x,0,z);
      const d=displayed[i]??(displayed[i]={});d.id=p.id;d.type=p.type;d.x=x;d.z=z;d.heading=angle;
      d.brake=q.brake+(p.brake-q.brake)*alpha;
      if(p.id===selected){
        const center=(b.profile.front-b.profile.rear)/2;
        outline.position.set(x+Math.cos(angle)*center,.06,z+Math.sin(angle)*center);
        outline.rotation.y=-angle;outline.scale.set(b.profile.front+b.profile.rear+.7,1,b.profile.width+.7);outline.visible=true;
      }
      for(const m of [b.body,b.glass,b.roof])m.setMatrixAt(slot,matrix);
      if(b.car&&b.coloredIds[slot]!==p.id){
        color.set(palette[p.id%palette.length]);b.body.setColorAt(slot,color);b.roof.setColorAt(slot,color);
        b.body.instanceColor.needsUpdate=true;b.roof.instanceColor.needsUpdate=true;b.coloredIds[slot]=p.id;
      }
      let w=slot*4;for(const axle of [0,b.profile.wheelbase])for(const side of [-1,1]){
        wheelOffset.makeTranslation(axle,b.radius,side*(b.profile.width/2-b.wheelWidth/2));
        wheelMatrix.multiplyMatrices(matrix,wheelOffset);b.wheels.setMatrixAt(w++,wheelMatrix);
      }
    }
    for(let i=0;i<2;i++){
      const b=batches[i],n=indexes[i];for(const m of [b.body,b.glass,b.roof]){m.count=n;m.instanceMatrix.needsUpdate=true;}
      b.contact.count=n;b.contact.visible=n>0;
      b.wheels.count=n*4;b.wheels.instanceMatrix.needsUpdate=true;
    }
  }
  function setContactShading(value){
    strength.value=Number.isFinite(value)?THREE.MathUtils.clamp(value,0,1):0;contacts.visible=strength.value>0;
  }
  function contactStats(){
    return {strength:strength.value,instances:contacts.visible?count:0,batches:contacts.visible?batches.filter(b=>b.contact.count).length:0};
  }
  function pick(worldRay){
    let best=Infinity,id=0;
    for(const p of displayed){
      const b=batches[p.type-1],profile=b.profile;
      matrix.makeRotationY(-p.heading);matrix.setPosition(p.x,0,p.z);
      inv.copy(matrix).invert();ray.copy(worldRay).applyMatrix4(inv);
      bounds.min.set(-profile.rear,0,-profile.width/2);bounds.max.set(profile.front,b.car?1.47:2.68,profile.width/2);
      if(ray.intersectBox(bounds,hit)){
        hitWorld.copy(hit).applyMatrix4(matrix);const d=worldRay.origin.distanceToSquared(hitWorld);
        if(d<best){best=d;id=p.id;}
      }
    }
    return id;
  }
  function dispose(){
    if(disposed)return;disposed=true;group.traverse(o=>{if(o.isInstancedMesh){o.dispose();o.geometry.dispose();o.material.dispose();}});outline.geometry.dispose();outline.material.dispose();group.removeFromParent();
  }
  const shadowBatches=batches.map(b=>({root:b.body,wheels:b.wheels,parts:[b.body,b.glass,b.roof,b.wheels],
    radius:Math.hypot(Math.max(b.profile.rear,b.profile.front),b.profile.width/2)}));
  return {group,shadowBatches,setContactShading,contactStats,capture,render,dispose,pick,poses:displayed,select(id){selected=id;if(!id)outline.visible=false;},pose(id){return displayed.find(p=>p.id===id);},get count(){return count;}};
}
