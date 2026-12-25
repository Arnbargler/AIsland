import * as THREE from 'three';
import {VEHICLE_PROFILES} from '../shared/mobility.js';
import {readVehiclePose,MAX_SNAPSHOT_VEHICLES} from '../shared/protocol.js';

// Deliberately cheap original test vehicles, in rear-axle coordinates. Body
// dimensions come from the same shared profiles as swept collision checks.
const palette=[0x73938d,0xb6a178,0x8c4642,0x546b86,0xd5c7a5,0x415b55,0x83768e];
function box(x,y,z,ox,oy,oz=0){const g=new THREE.BoxGeometry(x,y,z);g.translate(ox,oy,oz);return g;}
function instance(group,g,color,count){
  const o=new THREE.InstancedMesh(g,new THREE.MeshLambertMaterial({color}),count);
  o.count=0;o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);o.frustumCulled=false;group.add(o);return o;
}
export function makeVehicleView(){
  const group=new THREE.Group(),batches=[],matrix=new THREE.Matrix4(),wheelMatrix=new THREE.Matrix4(),wheelOffset=new THREE.Matrix4(),color=new THREE.Color();
  const MAX=MAX_SNAPSHOT_VEHICLES;
  for(const [name,profile] of Object.entries(VEHICLE_PROFILES)){
    const car=name==='car',length=profile.front+profile.rear,center=(profile.front-profile.rear)/2,w=profile.width;
    const body=instance(group,box(length,car?.64:1.58,w,center,car?.60:1.13),car?0xffffff:0x426e64,MAX);
    const glass=instance(group,box(car?2.05:length-.34,car?.47:.72,w-(car?.23:.10),car?1.03:center,car?1.10:2.17),0x40515b,MAX);
    const roof=instance(group,box(car?1.95:length-.16,.16,w-(car?.20:.04),car?1.03:center,car?1.39:2.60),car?0xffffff:0xe9ddbd,MAX);
    const radius=car?.31:.39,wheelWidth=.22,geometry=new THREE.CylinderGeometry(radius,radius,wheelWidth,10);geometry.rotateX(Math.PI/2);
    const wheels=instance(group,geometry,0x24282a,MAX*4);
    batches.push({body,glass,roof,wheels,profile,car,radius,wheelWidth,coloredIds:new Uint32Array(MAX)});
  }
  let current=[],previous=[],count=0,disposed=false;
  function capture(frame,smooth){
    const next=[],seen=new Set();
    for(let i=0;i<frame.vehicleCount;i++){
      const p=readVehiclePose(frame,i);if(seen.has(p.id))throw Error('Duplicate vehicle pose');seen.add(p.id);next.push(p);
    }
    previous=next.map((p,i)=>smooth&&current[i]?.id===p.id&&current[i]?.type===p.type?current[i]:p);
    current=next;count=next.length;
  }
  function render(alpha){
    const indexes=[0,0];
    for(let i=0;i<count;i++){
      const p=current[i],q=previous[i],b=batches[p.type-1],slot=indexes[p.type-1]++;
      const angle=q.heading+Math.atan2(Math.sin(p.heading-q.heading),Math.cos(p.heading-q.heading))*alpha;
      matrix.makeRotationY(-angle);matrix.setPosition(q.x+(p.x-q.x)*alpha,0,q.z+(p.z-q.z)*alpha);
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
      b.wheels.count=n*4;b.wheels.instanceMatrix.needsUpdate=true;
    }
  }
  function dispose(){
    if(disposed)return;disposed=true;group.traverse(o=>{if(o.isInstancedMesh){o.dispose();o.geometry.dispose();o.material.dispose();}});group.removeFromParent();
  }
  return {group,capture,render,dispose,get count(){return count;}};
}
