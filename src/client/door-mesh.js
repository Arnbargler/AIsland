import * as THREE from 'three';
import {exteriorDoorFrames,DOOR_THICKNESS,doorHinges,doorLeafPose,doorLeafWidth,doorPivotZ} from '../shared/doors.js';
import {GLASS_OPACITY} from '../shared/windows.js';
import {FLOOR_THICKNESS} from '../shared/surface-relief.js';
import {HOME_FINISHES} from '../shared/home-finishes.js';
import {visualTheme,themeTint} from '../shared/visual-themes.js';

// Each leaf runs from the hinge at x=0 to the meeting stile at x=1.
// Scale X/Y per opening and leave Z in metres. The short pulls stay
// within 4 cm of the pivot plane, preserving the clear walking corridor.
function leafGeometry(glazed){
  const g=new THREE.BufferGeometry(),cube=new THREE.BoxGeometry(),p=cube.attributes.position;
  const positions=[],normals=[],colors=[],hardware=[],indices=[],half=DOOR_THICKNESS/2;
  function box(x,y,z,w,h,d,tint){
    const start=positions.length/3,color=new THREE.Color(tint??0xffffff);
    for(let i=0;i<p.count;i++){
      positions.push(x+p.getX(i)*w,y+p.getY(i)*h,z+p.getZ(i)*d);
      colors.push(color.r,color.g,color.b);
      hardware.push(tint===undefined?0:1);
    }
    normals.push(...cube.attributes.normal.array);
    for(const i of cube.index.array)indices.push(start+i);
  }
  if(glazed){
    // Rigid stiles, head rail and kick plate. Leave a real opening
    // through the frame so the stock behind the door stays visible.
    for(const x of [.05,.95])box(x,.5,0,.10,1,DOOR_THICKNESS);
    box(.5,.06,0,.8,.12,DOOR_THICKNESS);
    box(.5,.975,0,.8,.05,DOOR_THICKNESS);
    for(const side of [-1,1]){
      for(const y of [.37,.57])box(.94,y,side*(half+.003),.065,.025,.006,0x492e1a);
      box(.94,.47,side*(half+.010),.033,.23,.009,0xe2ae63);
    }
  }else{
    box(.5,.5,0,1,1,DOOR_THICKNESS);
    for(const side of [-1,1]){
      box(.87,.45,side*(half+.002),.12,.25,.004,0x493325);
      box(.87,.45,side*(half+.009),.052,.232,.011,0xefbb6d);
    }
  }
  cube.dispose();
  for(const [key,values] of Object.entries({position:positions,normal:normals,color:colors,hardware})){
    g.setAttribute(key,new THREE.Float32BufferAttribute(values,key==='hardware'?1:3));
  }
  g.setIndex(indices);
  return g;
}

// A single material for both faces and all finishes. Only the inside face
// sees the adjacent room's indirect light. The sign of the room index identifies
// the mirrored leaf. The reveals fade out below a pixel at street distance.
function leafMaterial(lighting){
  const m=new THREE.MeshStandardMaterial({name:'exterior-door',vertexColors:true,roughness:.66,shadowSide:THREE.DoubleSide});
  m.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float hardware; attribute float boards; varying vec3 vPanel;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`#include <color_vertex>
        if(hardware>0.5) vColor.rgb=color;
        vPanel=vec3(position.xy,hardware>0.5 || abs(normal.z)<0.5 ? 0.0 : boards);`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        ${lighting?'vLightZone=normal.z*lightZone>0.0 ? abs(lightZone) : 0.0;':''}`);
    shader.fragmentShader='varying vec3 vPanel;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 uvPanel=vec2(vPanel.x, vPanel.y*3.0);
      vec2 margins=min(uvPanel,vec2(1.0,3.0)-uvPanel);
      float edge=min(margins.x,margins.y);
      float row=vPanel.z<0.0 ? vPanel.x : vPanel.y;
      float joint=row*abs(vPanel.z);
      float width=fwidth(joint);
      float seam=1.0-smoothstep(0.004,0.013+width,abs(fract(joint+0.5)-0.5));
      float edgeWidth=fwidth(edge);
      float gap=(1.0-smoothstep(0.009,0.016+edgeWidth,edge))*(1.0-smoothstep(0.04,0.18,edgeWidth));
      if(vPanel.z!=0.0) {
        float groove=seam*(1.0-smoothstep(0.04,0.19,width));
        diffuseColor.rgb*=1.0-max(0.59*groove,0.72*gap);
      }`);
  };
  m.customProgramCacheKey=()=> 'exterior-door-v1';
  lighting?.decorate(m);
  return m;
}

// Shop glass and frames share one moving instance transform. The pane
// fills the aperture for picking and depth passes just like a fixed window.
function shopGlass(frame){
  const geometry=new THREE.PlaneGeometry(.82,.85).translate(.5,.535,0);
  const material=new THREE.MeshPhongMaterial({name:'door-glass',color:0x91bbc9,transparent:true,opacity:GLASS_OPACITY,
    depthWrite:false,side:THREE.DoubleSide,shadowSide:THREE.DoubleSide,forceSinglePass:true,shininess:80,specular:0x353f47});
  const glass=new THREE.InstancedMesh(geometry,material,frame.count);
  glass.name='shop-door-glass';
  glass.instanceMatrix=frame.instanceMatrix;
  glass.boundingBox=frame.boundingBox;
  glass.boundingSphere=frame.boundingSphere;
  return glass;
}

function makeLeafBatch(entries,lighting,glazed){
  // Pack only the actual leaves. A ray hit identifies a leaf, while
  // animation and network updates address one complete entrance.
  const first=new Uint32Array(entries.length);
  let count=0;
  entries.forEach(({door},i)=>{first[i]=count;count+=doorHinges(door).length;});
  const owner=new Uint32Array(count),entranceIndex=instanceId=>owner[instanceId];
  const geometry=leafGeometry(glazed),material=leafMaterial(lighting);
  const mesh=new THREE.InstancedMesh(geometry,material,count),matrix=new THREE.Matrix4();
  mesh.name=glazed?'shop-door-frames':'exterior-doors';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zones=new Float32Array(count),boards=new Float32Array(count);
  const theme=visualTheme(),color=new THREE.Color(),bounds=new THREE.Box3();
  let dirty=false;
  function setOpen(index,fraction){
    const b=entries[index],{height}=b.door,sides=doorHinges(b.door);
    // Overlap only the meeting seam of a pair by 0.2 mm when closed.
    // Rounding hinge positions to Float32 can leave a click-through gap.
    const reach=doorLeafWidth(b.door)+(sides.length===2 ? .0001*(1-fraction) : 0);
    for(let i=0;i<sides.length;i++){
      const side=sides[i],{x,z,yaw}=doorLeafPose(b,side,fraction);
      // Turn the right leaf through an extra half turn instead of
      // reflecting its matrix, so both normals and picking stay correct.
      const c=-side*Math.cos(yaw),s=-side*Math.sin(yaw);
      matrix.set(c*reach,0,s,x, 0,height-FLOOR_THICKNESS,0,FLOOR_THICKNESS, -s*reach,0,c,z, 0,0,0,1);
      mesh.setMatrixAt(first[index]+i,matrix);
    }
    mesh.instanceMatrix.addUpdateRange(first[index]*16,sides.length*16);
    dirty=true;
  }
  function flush(){
    if(dirty){mesh.instanceMatrix.needsUpdate=true;dirty=false;}
  }
  entries.forEach((b,i)=>{
    const home=b.building??b;
    const {center,width,height}=b.door,id=home.appearance?.roles.door;
    color.setHex(id?themeTint(theme,id,HOME_FINISHES[id].color):b.door.frameColor);
    // Sample just inside this doorway in the original floor-plan frame.
    const sides=doorHinges(b.door),dx=center.x-home.origin.x-.1*b.front.x,dz=center.z-home.origin.z-.1*b.front.z;
    const room=lighting?.zoneAt(home,dx*home.right.x+dz*home.right.z,dx*home.front.x+dz*home.front.z)??0;
    const grooves=glazed?0:id==='honey-oak'?(sides.length===1?-9:-6):id==='deep-teal'?5:4;
    for(let j=0;j<sides.length;j++){
      const leaf=first[i]+j;
      owner[leaf]=i;
      mesh.setColorAt(leaf,color);
      boards[leaf]=grooves;
      zones[leaf]=sides[j]*room;
    }
    // A fully open single leaf reaches further than half the opening.
    const extent=Math.hypot(width/2,doorLeafWidth(b.door)+Math.abs(doorPivotZ(b)))+.1;
    bounds.expandByPoint(new THREE.Vector3(center.x-extent,0,center.z-extent));
    bounds.expandByPoint(new THREE.Vector3(center.x+extent,height+.001,center.z+extent));
    setOpen(i,0);
  });
  geometry.setAttribute('boards',new THREE.InstancedBufferAttribute(boards,1));
  if(lighting)geometry.setAttribute('lightZone',new THREE.InstancedBufferAttribute(zones,1));
  mesh.boundingBox=bounds;
  mesh.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
  mesh.instanceMatrix.clearUpdateRanges();
  flush();
  const meshes=glazed?[mesh,shopGlass(mesh)]:[mesh];
  function dispose(){
    for(const m of meshes){m.removeFromParent();m.dispose();m.geometry.dispose();m.material.dispose();}
  }
  return {meshes,entranceIndex,setOpen,flush,dispose};
}

export function makeDoorMesh(buildings,lighting){
  const entries=buildings.flatMap(exteriorDoorFrames),groups=[],lookup=new Map(),targets=[];
  // Both kinds of entrance can coexist on one map. The click target must
  // identify the same entrance whether it hit the frame, glass or handle.
  for(const glazed of [false,true]){
    const indices=entries.flatMap((b,i)=>(b.kind==='shop')===glazed?[i]:[]);
    if(!indices.length)continue;
    const batch=makeLeafBatch(indices.map(i=>entries[i]),lighting,glazed);
    groups.push(batch);
    indices.forEach((i,j)=>{targets[i]={batch,j};});
    for(const mesh of batch.meshes)lookup.set(mesh,id=>indices[batch.entranceIndex(id)]);
  }
  return {entries,meshes:groups.flatMap(g=>g.meshes),shadowParts:groups.map(g=>g.meshes),
    entranceIndex:(mesh,id)=>lookup.get(mesh)(id),
    setOpen(i,t){const {batch,j}=targets[i];batch.setOpen(j,t);},
    flush(){for(const g of groups)g.flush();},
    dispose(){for(const g of groups)g.dispose();}
  };
}
