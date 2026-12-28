import * as THREE from 'three';
import {exteriorDoorFrames,DOOR_THICKNESS,DOOR_HALF_DEPTH,doorHinges,doorLeafPose,doorLeafWidth,doorExtent} from '../shared/doors.js';
import {GLASS_OPACITY} from '../shared/windows.js';
import {FLOOR_THICKNESS} from '../shared/surface-relief.js';
import {STOREY_HEIGHT} from '../shared/storeys.js';
import {HOME_FINISHES} from '../shared/home-finishes.js';
import {visualTheme,themeTint} from '../shared/visual-themes.js';
import {floorCounts,showThrough} from './cutaway.js';

// Each leaf runs from its pivot or track origin at x=0 to the pull at x=1.
// Scale X/Y per opening and leave Z in metres. The short pulls stay
// within 4 cm of the pivot plane, preserving the clear walking corridor.
function leafGeometry(type){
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
  if(type==='slider'){
    // Slim metal frame and a pair of shallow bronze pulls on the closing
    // stile. Keep the inside pull clear of the fixed pane behind the track.
    for(const x of [.024,.976])box(x,.5,0,.048,1,DOOR_THICKNESS);
    for(const y of [.013,.987])box(.5,y,0,.904,.026,DOOR_THICKNESS);
    // Brush seals meet the jambs so daylight cannot leak past the stiles.
    for(const x of [.006,.994])box(x,.5,-(half+DOOR_HALF_DEPTH)/2,.012,1,DOOR_HALF_DEPTH-half);
    for(const side of [-1,1]){
      for(const y of [.359,.501])box(.967,y,side*(half+.004),.034,.014,.008,0x775537);
      box(.957,.43,side*(half+.011),.021,.158,.007,0xd6ac73);
    }
  }else if(type==='shop'){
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
      if(type==='unit'){
        // Recessed bronze lock set and a short lever on each face.
        box(.91,.465,side*(half+.002),.048,.093,.004,0x41322a);
        box(.91,.494,side*(half+.006),.022,.011,.005,0xd4a95d);
        box(.91,.442,side*(half+.007),.021,.011,.007,0x342823);
        box(.862,.442,side*(half+.012),.117,.010,.006,0xc59351);
        continue;
      }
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

// A signed number selects the hall face and undoes right-hinge mirroring.
// Draw the brass plaque and its digits in the leaf's own UVs, with no
// separate text objects, texture sampler or draw call per apartment.
const unitPanel=`
  if(vPanel.z!=0.0) {
    float grain=sin(vPanel.x*195.0+sin(vPanel.y*5.0+vPanel.x*30.0)*1.5);
    diffuseColor.rgb*=1.0+0.047*grain*(1.0-smoothstep(0.003,0.02,fwidth(vPanel.x)));
  }
  vec2 uv=(vPanel.xy-vec2(0.5,0.706))*vec2(1.06,2.22);
  float aa=max(0.0002,fwidth(uv.x)+fwidth(uv.y));
  if(vPanel.w!=0.0&&abs(uv.x)<0.122&&abs(uv.y)<0.060){
    vec3 brass=vec3(0.89,0.59,0.26);
    vec3 plate=abs(uv.x)>0.119||abs(uv.y)>0.057 ? brass : vec3(0.048,0.026,0.016);
    float x=uv.x*sign(vPanel.w);
    int place=x< -0.031 ? 100 : x>0.031 ? 1 : 10;
    int digit=int(abs(vPanel.w)+0.5)/place%10;
    // Stroke bits in clockwise order from the top, with the centre last.
    const int masks[10]=int[10](63,6,91,79,102,109,125,7,127,111);
    vec2 p=vec2(mod(x+0.031,0.062)-0.031,uv.y);
    if(digit==1)p.x+=0.019;
    int horizontal=abs(p.y)<0.0175 ? 64 : p.y>0.0 ? 1 : 8;
    int vertical=p.y>0.0 ? (p.x>0.0 ? 2 : 32) : (p.x>0.0 ? 4 : 16);
    float stroke=1.0;
    if((masks[digit]&horizontal)!=0)
      stroke=length(vec2(max(0.0,abs(p.x)-0.017),abs(p.y)-(horizontal==64 ? 0.0 : 0.035)));
    if((masks[digit]&vertical)!=0)
      stroke=min(stroke,length(vec2(abs(p.x)-0.019,max(0.0,abs(abs(p.y)-0.0175)-0.0155))));
    float ink=abs(x)<0.093 ? 1.0-smoothstep(0.004-aa*0.5,0.004+aa*0.5,stroke) : 0.0;
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(plate,brass,ink),1.0-smoothstep(0.015,0.05,aa));
  }`;

// The signed room index accounts for mirrored leaves. Private doors
// sample a different room on each side, the street side uses zone zero.
function leafMaterial(lighting,unit){
  const m=new THREE.MeshStandardMaterial({name:'exterior-door',vertexColors:true,roughness:.66,shadowSide:THREE.DoubleSide});
  m.onBeforeCompile=shader=>{
    const landing=unit?'landing.x':'0.0';
    shader.vertexShader=(unit?'attribute vec2 landing; ':'')+'attribute float hardware; attribute float boards; varying vec4 vPanel;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`#include <color_vertex>
        if(hardware>0.5) vColor.rgb=color;
        vPanel=vec4(position.xy,hardware>0.5 || abs(normal.z)<0.5 ? 0.0 : boards,
          ${unit?'normal.z*landing.y>0.0 && hardware<0.5 ? landing.y : 0.0':'0.0'});`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        ${lighting?'vLightZone=normal.z*lightZone>0.0 ? abs(lightZone) : '+landing+';':''}`);
    shader.fragmentShader='varying vec4 vPanel;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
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
      }
      ${unit?unitPanel:''}`);
  };
  m.customProgramCacheKey=()=>unit?'unit-door-v1':'exterior-door-v1';
  lighting?.decorate(m);
  return m;
}

// Door glass and frames share one moving instance transform. The pane
// fills the aperture for picking and depth passes just like a fixed window.
function doorGlass(frame,type){
  const geometry=type==='slider'?new THREE.PlaneGeometry(.91,.95).translate(.5,.5,0):
    new THREE.PlaneGeometry(.82,.85).translate(.5,.535,0);
  const material=new THREE.MeshPhongMaterial({name:'door-glass',color:0x91bbc9,transparent:true,opacity:GLASS_OPACITY,
    depthWrite:false,side:THREE.DoubleSide,shadowSide:THREE.DoubleSide,forceSinglePass:true,shininess:80,specular:0x353f47});
  const glass=new THREE.InstancedMesh(geometry,material,frame.count);
  glass.name=type+'-door-glass';
  glass.instanceMatrix=frame.instanceMatrix;
  glass.boundingBox=frame.boundingBox;
  glass.boundingSphere=frame.boundingSphere;
  return glass;
}

function makeLeafBatch(entries,lighting,type){
  // Pack only the actual leaves. A ray hit identifies a leaf, while
  // animation and network updates address one complete entrance.
  const first=new Uint32Array(entries.length);
  let count=0;
  entries.forEach(({door},i)=>{first[i]=count;count+=doorHinges(door).length;});
  const owner=new Uint32Array(count),entranceIndex=instanceId=>owner[instanceId];
  const unit=type==='unit',slider=type==='slider',glazed=type==='shop'||slider;
  const geometry=leafGeometry(type),material=leafMaterial(lighting,unit);
  const mesh=new THREE.InstancedMesh(geometry,material,count),matrix=new THREE.Matrix4();
  mesh.name=unit?'unit-doors':glazed?type+'-door-frames':'exterior-doors';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zones=new Float32Array(count),boards=new Float32Array(count);
  const landing=unit?new Float32Array(count*2):null;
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
      const base=FLOOR_THICKNESS+(b.door.level??0)*STOREY_HEIGHT;
      matrix.set(c*reach,0,s,x, 0,height-FLOOR_THICKNESS,0,base, -s*reach,0,c,z, 0,0,0,1);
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
    const {center,height,level=0}=b.door,roles=home.appearance?.roles,id=unit?roles?.deck:slider?roles?.windowFrame:roles?.door;
    color.setHex(id?themeTint(theme,id,HOME_FINISHES[id].color):b.door.frameColor);
    // Sample just inside this doorway in the original floor-plan frame.
    const sides=doorHinges(b.door);
    function zone(offset){
      const dx=center.x-home.origin.x+offset*b.front.x,dz=center.z-home.origin.z+offset*b.front.z;
      return lighting?.zoneAt(home,dx*home.right.x+dz*home.right.z,dx*home.front.x+dz*home.front.z,level)??0;
    }
    const room=zone(unit?-b.door.jambDepth-.1:-.1);
    const grooves=glazed?0:unit?-5:id==='honey-oak'?(sides.length===1?-9:-6):id==='deep-teal'?5:4;
    for(let j=0;j<sides.length;j++){
      const leaf=first[i]+j;
      owner[leaf]=i;
      mesh.setColorAt(leaf,color);
      boards[leaf]=grooves;
      zones[leaf]=sides[j]*room;
      if(unit){landing[2*leaf]=zone(.1);landing[2*leaf+1]=-sides[j]*Number(b.door.number);}
    }
    const extent=doorExtent(b)+.1;
    bounds.expandByPoint(new THREE.Vector3(center.x-extent,level*STOREY_HEIGHT,center.z-extent));
    bounds.expandByPoint(new THREE.Vector3(center.x+extent,level*STOREY_HEIGHT+height+.001,center.z+extent));
    setOpen(i,0);
  });
  geometry.setAttribute('boards',new THREE.InstancedBufferAttribute(boards,1));
  if(unit)geometry.setAttribute('landing',new THREE.InstancedBufferAttribute(landing,2));
  if(lighting)geometry.setAttribute('lightZone',new THREE.InstancedBufferAttribute(zones,1));
  mesh.boundingBox=bounds;
  mesh.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
  mesh.instanceMatrix.clearUpdateRanges();
  flush();
  const meshes=glazed?[mesh,doorGlass(mesh,type)]:[mesh];
  if(unit||slider){
    const counts=floorCounts(entries,b=>b.door.level);
    for(const m of meshes)m.userData.floorCounts=counts;
  }
  function dispose(){
    for(const m of meshes){m.removeFromParent();m.dispose();m.geometry.dispose();m.material.dispose();}
  }
  return {meshes,entranceIndex,setOpen,flush,dispose};
}

export function makeDoorMesh(buildings,lighting){
  const entries=buildings.flatMap(exteriorDoorFrames),groups=[],lookup=new Map(),targets=[];
  // All kinds of entrance can coexist on one map. The click target must
  // identify the same entrance whether it hit the frame, glass or handle.
  for(const type of ['home','shop','unit','slider']){
    const indices=entries.flatMap((b,i)=>(b.door.sliding?'slider':b.door.unit?'unit':b.kind)===type?[i]:[]);
    if(!indices.length)continue;
    if(type==='unit'||type==='slider')indices.sort((i,j)=>entries[i].door.level-entries[j].door.level);
    const batch=makeLeafBatch(indices.map(i=>entries[i]),lighting,type);
    groups.push(batch);
    indices.forEach((i,j)=>{targets[i]={batch,j};});
    for(const mesh of batch.meshes)lookup.set(mesh,id=>indices[batch.entranceIndex(id)]);
  }
  return {entries,meshes:groups.flatMap(g=>g.meshes),shadowParts:groups.map(g=>g.meshes),
    showStoreysThrough(level){
      for(const m of lookup.keys())if(m.userData.floorCounts)showThrough(m,level);
    },
    entranceIndex:(mesh,id)=>lookup.get(mesh)(id),
    setOpen(i,t){const {batch,j}=targets[i];batch.setOpen(j,t);},
    flush(){for(const g of groups)g.flush();},
    dispose(){for(const g of groups)g.dispose();}
  };
}
