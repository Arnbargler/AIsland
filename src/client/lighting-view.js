import {floorCounts,showThrough} from './cutaway.js';
import {STOREY_HEIGHT} from '../shared/storeys.js';
import * as THREE from 'three';
import {FIXTURES_PER_ROOM,lightTransmission,roomAt} from '../shared/lighting.js';
import {makeGroundLightWashes,darknessStep,lampThreshold,streetPower} from './street-view.js';
const MAX_WIDTH=256,clamp=x=>Math.max(0,Math.min(1,x));
const warm=(power)=>[power,power*.78,power*.49];
const add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,f)=>a.map(x=>x*f);
// All room sources use the same downward axis. The cutoff sign in the
// room texture selects the cone, without another sampler or texture row.
const ceilingCone={angle:Math.PI*.44,penumbra:.45};
const lampCone={angle:Math.PI*.36,penumbra:.52};
const coneGLSL=({angle,penumbra})=>'vec2('+Math.cos(angle)+','+Math.cos(angle*(1-penumbra))+')';

// One small indexed model per lamp style. Geometry is relative to the
// bulb, so its foot reaches the actual furniture surface. Only the
// diffuser and shade glow when switched on, never the base or stem.
function lampGeometry(model,drop){
  const positions=[],normals=[],colors=[],glow=[],indices=[],color=new THREE.Color();
  function part(g,tint,emission=0){
    const offset=glow.length;
    positions.push(...g.attributes.position.array);normals.push(...g.attributes.normal.array);
    color.setHex(tint);
    for(let i=0;i<g.attributes.position.count;i++){colors.push(color.r,color.g,color.b);glow.push(emission);}
    for(const i of g.index.array)indices.push(offset+i);
    g.dispose();
  }
  const brass=0xb78c50,iron=0x544b40;
  function turned(bottom,top,r0,r1,tint,emission=0,open=true,x=0){
    part(new THREE.CylinderGeometry(r1,r0,top-bottom,8,1,open).translate(x,(top+bottom)*.5,0),tint,emission);
  }
  const floor=model==='floor',foot=floor?.15:.093;
  turned(-drop,-drop+.035,foot,foot*.83,iron,0,false);
  turned(-drop+.035,-drop+.048,foot*.83,.03,brass);
  turned(-drop+.047,0,floor?.017:.014,.014,brass);
  if(model==='desk'){
    // Banker's lamp, with a green half-cylinder hood and brass yoke.
    part(new THREE.BoxGeometry(.282,.018,.023).translate(0,-.104,0),brass);
    for(const x of [-.135,.135])turned(-.10,.026,.009,.009,brass,0,true,x);
    part(new THREE.CylinderGeometry(.077,.077,.254,8,1,false,0,Math.PI).rotateZ(Math.PI/2).translate(0,.01,0),0x2f8468,.34);
    part(new THREE.BoxGeometry(.248,.024,.143),0xffdfa6,1.2);
  }else if(model==='table'){
    // Opal glass globe in a shallow ribbed brass cup.
    turned(-.176,-.107,.023,.088,brass);
    part(new THREE.SphereGeometry(.142,10,6).scale(1,.94,1),0xffe7bf,1);
  }else{
    if(!floor){
      turned(-drop+.043,-.29,.062,.095,0x3b8181);
      turned(-.29,-.19,.095,.033,0x528f86);
      turned(-.19,-.17,.035,.025,brass);
    }
    // A piped drum for the tall lamp, tapered linen for the bedside lamp.
    const h=floor?.151:.105,lower=floor?.203:.169,upper=floor?.183:.109;
    turned(-h,h,lower,upper,floor?0xf4deb2:0xffd499,.88,false);
    turned(-h,-h+.012,lower+.002,lower+.002,iron);
    turned(h-.012,h,upper+.003,upper+.002,iron);
    turned(h,h+.025,.019,.012,brass,0,false);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('shadeGlow',new THREE.Float32BufferAttribute(glow,1));
  geometry.setIndex(indices);
  return geometry;
}
// The shop's flat roof and floor continue past its front wall. Their
// exposed portions must retain exterior shading, not the interior bounce.
const shopBounds=new WeakMap();
export function shopInteriorBounds(b){
  if(shopBounds.has(b))return shopBounds.get(b);
  const left=b.parts.find(p=>p.id==='left-wall'),right=b.parts.find(p=>p.id==='right-wall'),back=b.parts.find(p=>p.id==='back-wall'),front=b.parts.find(p=>p.id==='door-header');
  const bounds=left&&right&&back&&front?{minX:left.maxX,maxX:right.minX,minZ:back.maxZ,maxZ:front.minZ}:null;shopBounds.set(b,bounds);return bounds;
}
export function makeLightingView(buildings,{lamps=[],relief,baseY=0,groundLights=null}={}){
  const group=new THREE.Group(),activeSources=new Map(),circuits=new Map(),byBuilding=new Map(),switches=new Map(),zones=new Map(),windowState=new Map();
  let darkness=0,windows=null,index=1,version=0,switchChanges=null;
  const skyTint=new THREE.Color(0xd8e9ff),warmTint=new THREE.Color(0xffd9a1),windowTint=skyTint.clone();
  let incomingColor=skyTint.getHex();
  const interiorCells=new Map(),cell=32;
  const cellKey=(x,z)=>x+':'+z;
  for(const b of buildings){
    if(!b.lighting)continue;
    byBuilding.set(b.id,b);
    const bounds=b.bounds;
    for(let x=Math.floor(bounds.minX/cell);x<=Math.floor(bounds.maxX/cell);x++)for(let z=Math.floor(bounds.minZ/cell);z<=Math.floor(bounds.maxZ/cell);z++){
      const key=cellKey(x,z);if(!interiorCells.has(key))interiorCells.set(key,[]);interiorCells.get(key).push(b);
    }
    for(const c of b.lighting.circuits)circuits.set(c.id,{...c,on:c.initial,building:b.id});
    for(const r of b.lighting.rooms){zones.set(r.id,index++);}
    const porches=b.lighting.fixtures.filter(f=>f.model==='porch');
    for(const w of b.windows){
      // Existing street lamps are the only street sources. Evaluate nearest
      // static influence once, not every frame or every window update.
      let light=0,start=0;
      const nx=w.axis==='x'?b.right.x*w.outward:b.front.x*w.outward,nz=w.axis==='x'?b.right.z*w.outward:b.front.z*w.outward;
      for(const p of lamps){
        const dx=p.x-w.center.x,dz=p.z-w.center.z,d=Math.hypot(dx,dz);
        if(d<9&&dx*nx+dz*nz>0){
          const amount=.26*(1-d/9)**2;
          if(amount>light){light=amount;start=lampThreshold(p.id??'');}
        }
      }
      // The sconces share one switch. Cache their combined influence
      // once, including the depth of an inset entry relative to the glass.
      let porchPower=0;
      if(nx*b.front.x+nz*b.front.z>.9)for(const f of porches){
        const dx=f.position.x-w.center.x,dz=f.position.z-w.center.z;
        if(dx*nx+dz*nz>0)porchPower+=.22*Math.max(0,1-Math.hypot(dx,dz)/f.range);
      }
      const pane=b.parts.find(p=>p.id===w.part);
      windowState.set(w.id,{closed:w.closed,street:light,start,b,nx,nz,porchPower,y:(pane.minY+pane.maxY)/2+baseY});
    }
  }
  // Local camera context, independent of simulation and look direction.
  function containsInterior(p){
    if(p.y<baseY)return false;
    const candidates=interiorCells.get(cellKey(Math.floor(p.x/cell),Math.floor(p.z/cell)))??[];
    return candidates.some(b=>{
      const dx=p.x-b.origin.x,dz=p.z-b.origin.z;
      return !!roomAt(b,dx*b.right.x+dz*b.right.z,dx*b.front.x+dz*b.front.z,Math.floor((p.y-baseY)/STOREY_HEIGHT));
    });
  }
  const height=Math.max(1,Math.ceil(index/MAX_WIDTH)),pixels=new Uint8Array(MAX_WIDTH*height*4),texture=new THREE.DataTexture(pixels,MAX_WIDTH,height);
  const fixtureBounce=new Float32Array(pixels.length),roomBounce=new Float32Array(pixels.length);
  texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.needsUpdate=true;
  // RGBA32F, two texels for each downward spot per room:
  // world XYZ + residual candela, then linear RGB + cutoff distance.
  // One compact lookup, independent of total city fixture count per fragment.
  const sourceHeight=height*FIXTURES_PER_ROOM*2,sourcePixels=new Float32Array(MAX_WIDTH*sourceHeight*4);
  const sourceTexture=new THREE.DataTexture(sourcePixels,MAX_WIDTH,sourceHeight,THREE.RGBAFormat,THREE.FloatType);
  sourceTexture.magFilter=sourceTexture.minFilter=THREE.NearestFilter;sourceTexture.needsUpdate=true;
  const uniforms={lightingData:{value:texture},lightingSize:{value:new THREE.Vector2(MAX_WIDTH,height)},roomSources:{value:sourceTexture}};
  const fallback=new Map(),coverage=new Map();
  const roomCounts=new Map();
  for(const b of byBuilding.values())for(const f of b.lighting.fixtures)if(f.room){
    const slot=roomCounts.get(f.room)??0;roomCounts.set(f.room,slot+1);
    if(slot>=FIXTURES_PER_ROOM)throw new Error('Too many downward lights in room '+f.room);
    const zone=zones.get(f.room),x=zone%MAX_WIDTH,row=Math.floor(zone/MAX_WIDTH)*FIXTURES_PER_ROOM*2+slot*2;
    fallback.set(f.id,{offset:(row*MAX_WIDTH+x)*4,zone,bit:1<<slot,power:0,lamp:f.model!=='ceiling'});
  }
  const wrapped=new WeakMap();
  // Compose with the existing texture/normal hooks. Restore before any
  // theme replaces a hook, so swaps never accumulate shader declarations.
  function unwrap(m){const w=wrapped.get(m);if(!w)return;m.onBeforeCompile=w.base;m.customProgramCacheKey=w.key;wrapped.delete(m);}
  function decorate(m){
    if(wrapped.has(m))return;
    const base=m.onBeforeCompile,key=m.customProgramCacheKey,baseKey=key.call(m);
    wrapped.set(m,{base,key});
    m.onBeforeCompile=shader=>{
      base.call(m,shader);Object.assign(shader.uniforms,uniforms);
      shader.vertexShader='attribute float lightZone; varying float vLightZone;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLightZone=lightZone;');
      if(m.name==='shop-signs'||m.name==='burger-menu'||m.name==='fuel-logo'){
        // Read the ceiling circuit's existing power mask. Lettering glows
        // with the shop open for display and casts no additional light.
        shader.fragmentShader='uniform sampler2D lightingData; uniform vec2 lightingSize; varying float vLightZone;\n'+
          shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          float zone=floor(vLightZone+0.5);
          vec2 pixel=vec2(mod(zone,lightingSize.x),floor(zone/lightingSize.x));
          if(texture2D(lightingData,(pixel+0.5)/lightingSize).a>0.0)
            totalEmissiveRadiance += diffuseColor.rgb * 0.32;`);
        return;
      }
      // Retain the actual Three direct-light BRDF and shadow calculations.
      // A room-local analytical spot supplies the unshadowed fraction of the
      // same light, using Three's native BRDF, material normals and falloff.
      // The room index confines it to interior faces/furniture, not the shell.
      const chunk=THREE.ShaderChunk.lights_fragment_begin
        .replace('IncidentLight directLight;',`IncidentLight directLight;
        vec3 bounce=vec3(0.0);
        if(vLightZone>0.5){
          float zone=floor(vLightZone+0.5);
          vec2 size=vec2(lightingSize.x,lightingSize.y*${FIXTURES_PER_ROOM*2}.0);
          float x=mod(zone,lightingSize.x);
          vec4 roomValue=texture2D(lightingData,(vec2(x,floor(zone/lightingSize.x))+0.5)/lightingSize);
          bounce=roomValue.rgb;
          #if defined( RE_Direct )
          int sourceMask=int(roomValue.a*255.0+0.5);
          float row=floor(zone/lightingSize.x)*${FIXTURES_PER_ROOM*2}.0;
          for(int i=0;i<${FIXTURES_PER_ROOM};i++){
            if((sourceMask & (1<<i))==0)continue;
            vec2 uv=(vec2(x,row+float(i)*2.0)+0.5)/size;
            vec4 spot=texture2D(roomSources,uv);
            if(spot.w>0.0){
              vec4 tint=texture2D(roomSources,uv+vec2(0.0,1.0/size.y));
              vec3 delta=(viewMatrix*vec4(spot.xyz,1.0)).xyz-geometryPosition;
              float d=length(delta);
              directLight.direction=delta/max(d,0.0001);
              vec2 limits=tint.w<0.0?${coneGLSL(lampCone)}:${coneGLSL(ceilingCone)};
              tint.w=abs(tint.w);
              float cone=getSpotAttenuation(limits.x,limits.y,dot(directLight.direction,mat3(viewMatrix)*vec3(0.0,1.0,0.0)));
              directLight.color=tint.rgb*spot.w*cone*getDistanceAttenuation(d,tint.w,2.0);
              directLight.visible=cone>0.0;
              RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
            }
          }
          #endif
        }`)
        .replace('getDirectionalLightInfo( directionalLight, directLight );','getDirectionalLightInfo( directionalLight, directLight );\nif(vLightZone>0.5) directLight.color *= 0.025;')
        .replace('#if defined( RE_IndirectSpecular )',`#if defined( RE_IndirectDiffuse )
        if(vLightZone>0.5){
          irradiance=irradiance*0.045+bounce;
        }
        #endif
        #if defined( RE_IndirectSpecular )`);
      shader.fragmentShader='uniform sampler2D lightingData; uniform sampler2D roomSources; uniform vec2 lightingSize; varying float vLightZone;\n'+shader.fragmentShader.replace('#include <lights_fragment_begin>',chunk);
    };
    // Preserve existing literal shader-cache identity for the base hook and
    // distinguish the zone-enabled program from the old material.
    m.customProgramCacheKey=()=>baseKey+'|room-light-v4';m.needsUpdate=true;
  }
  function zoneAt(b,x,z,level){return zones.get(roomAt(b,x,z,level)?.id)??0;}
  function faceZone(b,p,points,normal){
    if(!b.lighting)return 0;
    const x=points.reduce((s,q)=>s+q[0],0)/points.length,z=points.reduce((s,q)=>s+q[2],0)/points.length;
    if(p.lightingRoom){
      const id=b.units?b.lighting.rooms.find(r=>r.room===p.lightingRoom)?.id:b.lighting.unit+':room:'+p.lightingRoom;
      return zones.get(id)??0;
    }
    if(p.lightingInterior||p.stair)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025,p.level)||zoneAt(b,x,z,p.level);
    if(b.kind==='shop'){
      const r=shopInteriorBounds(b),insideRect=r&&x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ;
      const inside=insideRect&&(p.id==='floor'&&normal[1]>.5||p.id==='roof-slab'&&normal[1]<-.5)||
        (p.material==='wall-brick'||p.material==='burger-concrete'||p.material==='burger-terracotta')&&((p.id==='left-wall'||p.id.startsWith('left-back')||p.id.startsWith('left-front')||p.id==='pickup-sill'||p.id==='pickup-header')&&normal[0]>.5||p.id==='right-wall'&&normal[0]<-.5||p.id==='back-wall'&&normal[2]>.5||p.minZ===r?.maxZ&&normal[2]<-.5);
      if(inside)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025)||zoneAt(b,x,z);
    }
    return 0;
  }
  const matrix=new THREE.Matrix4(),color=new THREE.Color(),records=new Map(),ceilingMeshes=[],controls=[];
  function instanceMesh(descriptors,geometry,name,scale,fixture){
    if(!descriptors.length){geometry.dispose();return null;}
    // Keep cutaway inspection a draw-count change. No extra batches.
    descriptors.sort((a,b)=>(a.level??0)-(b.level??0));
    const lamp=geometry.hasAttribute('shadeGlow');
    const material=new THREE.MeshStandardMaterial({color:0xffffff,roughness:fixture?.52:.72,vertexColors:lamp});
    if(fixture){
      geometry.setAttribute('fixtureOn',new THREE.InstancedBufferAttribute(new Float32Array(descriptors.length),1).setUsage(THREE.DynamicDrawUsage));
      material.onBeforeCompile=shader=>{
        shader.vertexShader=(lamp?'attribute float shadeGlow;\n':'')+'attribute float fixtureOn; varying float vFixtureOn;\n'+
          shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFixtureOn='+(lamp?'shadeGlow * ':'')+'fixtureOn;');
        shader.fragmentShader='varying float vFixtureOn;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vFixtureOn * 2.0;');
      };
      material.customProgramCacheKey=()=>lamp?'shade-emission-v1':'fixture-emission-v1';
      if(lamp){
        geometry.setAttribute('lightZone',new THREE.InstancedBufferAttribute(Float32Array.from(descriptors,d=>zones.get(d.room)),1));
        decorate(material);
      }
    }
    const mesh=new THREE.InstancedMesh(geometry,material,descriptors.length);mesh.name=name;mesh.userData.floorCounts=floorCounts(descriptors,d=>d.level);mesh.userData.lightIds=descriptors.map(d=>d.id);mesh.receiveShadow=true;
    for(const [i,d] of descriptors.entries()){
      const b=byBuilding.get(d.building),p=d.position,s=scale(d);
      // A banker's shade follows the desk, including side-wall desks.
      const {right,front}=lamp?b.furniture.find(f=>f.id===d.support):b;
      matrix.set(right.x*s[0],0,front.x*s[2],p.x,0,s[1],0,d.local.y,right.z*s[0],0,front.z*s[2],p.z,0,0,0,1);
      mesh.setMatrixAt(i,matrix);
      if(!lamp)mesh.setColorAt(i,color.setHex(0x8c8372));
      records.set(d.id,{mesh,i});
    }
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);mesh.computeBoundingSphere();group.add(mesh);return mesh;
  }
  const fixtures=[...byBuilding.values()].flatMap(b=>b.lighting.fixtures.map(f=>({...f,building:b.id})));
  const ceiling=instanceMesh(fixtures.filter(f=>f.model==='ceiling'),new THREE.CylinderGeometry(.5,.5,1,8), 'ceiling-lights',()=>[.34,.13,.34],true);
  if(ceiling)ceilingMeshes.push(ceiling);
  instanceMesh(fixtures.filter(f=>f.model==='porch'),new THREE.BoxGeometry(1,1,1),'porch-lights',f=>f.canopy?[.54,.12,.54]:f.sconce?[.16,.32,.14]:[.24,.26,.20],true);
  const lampControls=new Map(),plates=[];
  for(const b of byBuilding.values())for(const sw of b.lighting.switches){
    switches.set(sw.id,sw);
    if(sw.kind==='lamp')lampControls.set(sw.fixture,sw.id);
    else plates.push(sw);
  }
  const switchMesh=instanceMesh(plates,new THREE.BoxGeometry(1,1,1),'light-switches',s=>s.axis==='x'?[.045,.18,.115]:[.115,.18,.045],false);
  if(switchMesh){switchMesh.userData.controlIds=switchMesh.userData.lightIds;controls.push(switchMesh);}
  // Batch by geographic region as well as by style. No table lamp gets
  // its own draw call or separate, invisible wall switch.
  const batches=new Map();
  for(const f of fixtures)if(lampControls.has(f.id)){
    const key=f.model+':'+Math.floor(f.position.x/256)+':'+Math.floor(f.position.z/256);
    if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(f);
  }
  for(const batch of batches.values()){
    const f=batch[0],drop=f.local.y-f.baseY;
    const mesh=instanceMesh(batch,lampGeometry(f.model,drop),f.model+'-lamps',d=>[1,(d.local.y-d.baseY)/drop,1],true);
    mesh.userData.controlIds=batch.map(d=>lampControls.get(d.id));
    controls.push(mesh);
  }
  // Project the outward window pools farther into the yard and drape
  // them over real slopes/curbs instead of letting a flat plane sink into
  // taller ground. One batch for all building washes, keyed by source ID.
  const sources=[];
  for(const b of byBuilding.values()){
    for(const f of b.lighting.fixtures)if(f.model==='porch'){
      sources.push({id:f.id,x:f.position.x+(f.canopy?0:b.front.x*2.65),z:f.position.z+(f.canopy?0:b.front.z*2.65),nx:b.front.x,nz:b.front.z,width:f.canopy?6:4.8,depth:f.canopy?6:5.3});
    }
    for(const w of b.windows){
      const s=windowState.get(w.id);
      sources.push({id:w.id+':out',x:w.center.x+s.nx*2.8,z:w.center.z+s.nz*2.8,nx:s.nx,nz:s.nz,width:4.2,depth:5.6});
    }
  }
  const groundWashes=sources.length?makeGroundLightWashes(sources,relief,{name:'building-light-pools',baseY,strength:.30}):null;
  const pools=groundWashes?.mesh;if(pools)group.add(pools);
  function pool(id,rgb){groundWashes?.setColor(id,rgb.map(clamp));}
  function residualPower(id,record){
    const value=record.power*(1-(coverage.get(id)??0)),i=record.offset+3;
    if(Math.fround(value)!==sourcePixels[i]){sourcePixels[i]=value;sourceTexture.needsUpdate=true;}
  }
  // Only previously or currently covered sources need changing each frame.
  // A dropped slot immediately restores the complete analytical light.
  function setCoverage(next){
    for(const id of new Set([...coverage.keys(),...next.keys()])){
      const value=next.get(id)??0;
      if(value===(coverage.get(id)??0))continue;
      if(value)coverage.set(id,value);else coverage.delete(id);
      const record=fallback.get(id);if(record)residualPower(id,record);
    }

  }
  function lodStats(){
    let poweredCeiling=0,approximateCeiling=0,poweredLamps=0,approximateLamps=0;
    for(const [id,record] of fallback)if(record.power>0){
      const partial=Number((coverage.get(id)??0)<1);
      if(record.lamp){poweredLamps++;approximateLamps+=partial;}
      else{poweredCeiling++;approximateCeiling+=partial;}
    }
    return {poweredCeiling,approximateCeiling,poweredLamps,approximateLamps};
  }
  // The CPU describes powered sources, not per-pixel brightness. Nearby
  // sources are assigned to a GPU spotlight pool by local-lights.js.
  const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
  const setSource=(changes,id,kind,position,direction,intensity,range,color,angle,penumbra=.55)=>{
    // Include transmitted light, even when a street lamp still supplies
    // part of the same window's power after the porch turns off.
    if(changes&&(activeSources.get(id)?.intensity??0)!==intensity)changes.add(id);
    const source={id,kind,position,direction:direction.normalize(),intensity,range,color,angle,penumbra};
    if(kind==='porch'||kind==='window-out')groundLights?.set(source);
    if(intensity>0)activeSources.set(id,source);
    else activeSources.delete(id);
    return source;
  };
  // Cache the control-dependent terms at switch/curtain time. A changing
  // sky only touches numeric values, never the fixture graph or shadow maps.
  function illuminatePane(s){
    const day=(.7+s.porch)*(1-darkness),warm=s.porch*darkness+s.street*streetPower(darkness,s.start);
    const r=day*.40*.83+warm*.32,g=day*.40*.91+warm*.32*.78,b=day*.40+warm*.32*.49;
    const i=s.offset,t=s.transmission*.52;
    roomBounce[i]+=r*t;roomBounce[i+1]+=g*t;roomBounce[i+2]+=b*t;
    return (day*20+warm*9)*s.transmission;
  }
  function publishRoom(i){
    for(let c=i;c<i+3;c++)pixels[c]=Math.round(clamp(roomBounce[c])*255);
  }
  function refresh(b,changes){
    version++;
    const l=b.lighting,fixtureValue=new Map();
    const porchOn=circuits.get(l.fixtures.find(f=>f.model==='porch').circuit).on;
    for(const f of l.fixtures){
      const on=circuits.get(f.circuit).on,rec=records.get(f.id),power=on?f.brightness:0;
      if(rec&&rec.on!==on){
        rec.on=on;
        if(rec.mesh.instanceColor){
          rec.mesh.setColorAt(rec.i,color.setHex(on?f.color:0x8c8372));rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;
        }
        const attr=rec.mesh.geometry.getAttribute('fixtureOn');attr.setX(rec.i,Number(on));attr.addUpdateRange(rec.i,1);attr.needsUpdate=true;
      }
      const position=vec(f.position.x,f.local.y+baseY-(f.model==='ceiling'?.075:0),f.position.z);
      if(f.room){
        const lamp=f.model!=='ceiling',cone=lamp?lampCone:ceilingCone,range=lamp?f.range:7;
        const intensity=lamp?f.candela:b.kind==='shop'?32:27;
        setSource(changes,f.id,lamp?'lamp':'ceiling',position,vec(0,-1,0),on?intensity:0,range,f.color,cone.angle,cone.penumbra);
        const record=fallback.get(f.id);
        if(record){
          const i=record.offset,c=new THREE.Color(f.color);
          // The existing bounce lookup's spare alpha byte is a powered
          // fixture mask. Skip texture reads for missing and dark sources.
          const mask=record.zone*4+3;
          if(on)pixels[mask]|=record.bit;else pixels[mask]&=~record.bit;
          record.power=activeSources.get(f.id)?.intensity??0;
          sourcePixels.set([position.x,position.y,position.z],i);
          sourcePixels.set([c.r,c.g,c.b,lamp?-range:range],i+MAX_WIDTH*4);
          residualPower(f.id,record);
        }
        const value=warm(power*.22/(b.kind==='shop'?roomCounts.get(f.room):1));fixtureValue.set(f.room,add(fixtureValue.get(f.room)??[0,0,0],value));
      }else{
        if(!f.canopy)position.add(vec(b.front.x*.12,0,b.front.z*.12));
        else position.y-=.08;
        setSource(changes,f.id,'porch',position,f.canopy?vec(0,-1,0):vec(b.front.x*.60,-1,b.front.z*.60),on?(f.canopy?48:34):0,f.canopy?9:7,f.color,1.17,.6);
        pool(f.id,warm(power*1.25));
      }
    }
    for(const sw of l.switches){
      const rec=records.get(sw.id),on=circuits.get(sw.circuit).on;
      if(!rec||rec.on===on)continue;
      rec.on=on;
      rec.mesh.setColorAt(rec.i,color.setHex(on?0xe7e9b8:sw.role==='inside'?0xdedbd2:0x96958c));
      rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;
    }
    for(const r of l.rooms){
      const value=fixtureValue.get(r.id)??[0,0,0],i=zones.get(r.id)*4;
      fixtureBounce.set(value,i);roomBounce.set(value,i);
    }
    for(const w of l.windows){
      const s=windowState.get(w.id),actual=b.windows.find(p=>p.id===w.id);
      s.porch=porchOn?s.porchPower:0;
      s.offset=zones.get(w.room)*4;s.transmission=lightTransmission(s.closed);
      const incoming=illuminatePane(s);
      let incident=0;
      // Estimate incident irradiance at this pane, from its own room's
      // powered ceiling light and shaded lamp in that room.
      for(const f of l.fixtures)if(f.room===w.room&&circuits.get(f.circuit).on){
        const distance=Math.hypot(f.position.x-actual.center.x,f.position.z-actual.center.z,f.local.y+baseY-s.y);
        incident+=f.brightness/(1+distance*distance*.65);
      }
      const indoor=warm(Math.min(.30,incident)),t=s.transmission;
      windows?.setLight(w.id,indoor,[s.porch,s.street,s.start]);pool(w.id+':out',mul(indoor,t*3.5));
      // Opaque shadow casting panes stop the raw direct light at the wall.
      // Transmitted light is represented by a modest source on the other
      // side, scaled by exactly the same open/closed transmission.
      const point=vec(actual.center.x,s.y,actual.center.z),normal=vec(s.nx,0,s.nz);
      s.outPower=incident*t*14;
      s.out=setSource(changes,w.id+':out','window-out',point.clone().addScaledVector(normal,.26),vec(s.nx,-.52,s.nz),darkness*s.outPower,8,0xffe3b9,.9,.72);
      s.into=setSource(changes,w.id+':in','window-in',point.clone().addScaledVector(normal,-.26),vec(-s.nx,-.48,-s.nz),incoming,6,incomingColor,1.03,.65);
    }
    for(const r of l.rooms)publishRoom(zones.get(r.id)*4);
    texture.needsUpdate=true;sourceTexture.needsUpdate=true;
  }
  function attach(view){windows=view;windows.night(darkness);for(const b of byBuilding.values())refresh(b);}
  function set(id,on,eye,radius=0){
    const c=circuits.get(id);
    if(!c||typeof on!=='boolean'||c.on===on)return false;
    const b=byBuilding.get(c.building);
    // Only authoritative circuit events qualify. Evaluate the physical
    // switch once, independent of camera mode, room, focus or viewing angle.
    const near=radius>0&&eye&&b.lighting.switches.some(sw=>sw.circuit===id&&
      (sw.position.x-eye.x)**2+(sw.local.y+baseY-eye.y)**2+(sw.position.z-eye.z)**2<=radius**2);
    c.on=on;
    refresh(b,near?(switchChanges??=new Set()):null);
    return true;
  }
  function takeSwitchChanges(){const ids=switchChanges;switchChanges=null;return ids;}
  function snapshot(on){switchChanges=null;const active=new Set(on);for(const c of circuits.values())c.on=active.has(c.id);for(const b of byBuilding.values())refresh(b);}
  function curtainSnapshot(ids){const active=new Set(ids);for(const [id,w] of windowState)w.closed=active.has(id);for(const b of byBuilding.values())refresh(b);}
  function curtain(id,closed){const w=windowState.get(id);if(w&&w.closed!==closed){w.closed=closed;refresh(w.b);}}
  function updatePower(source,intensity){
    if((source.intensity>0)!==(intensity>0)){
      if(intensity>0)activeSources.set(source.id,source);else activeSources.delete(source.id);
      version++;
    }
    source.intensity=intensity;
  }
  function dayNight(value){
    const next=darknessStep(value);if(next===darkness)return;
    darkness=next;windows?.night(darkness);
    if(pools){pools.visible=darkness>0;pools.material.uniforms.strength.value=.30*darkness;}
    incomingColor=windowTint.lerpColors(skyTint,warmTint,darkness).getHex();
    roomBounce.set(fixtureBounce);
    for(const s of windowState.values()){
      if(!s.into)continue;
      updatePower(s.into,illuminatePane(s));s.into.color=incomingColor;
      if(s.outPower){
        updatePower(s.out,s.outPower*darkness);
        groundLights?.set(s.out);
      }
    }
    for(let i=1;i<index;i++)publishRoom(i*4);
    texture.needsUpdate=true;
  }
  const raycaster=new THREE.Raycaster();
  function pick(ray,opaque){
    if(!controls.length)return null;raycaster.ray.copy(ray);raycaster.far=Infinity;
    const hit=raycaster.intersectObjects(controls,false)[0];if(!hit)return null;
    raycaster.far=Math.max(0,hit.distance-.002);
    if(raycaster.intersectObjects(opaque.filter(m=>m.visible),false).length)return null;
    const s=switches.get(hit.object.userData.controlIds[hit.instanceId]);return s?{id:s.id,on:circuits.get(s.circuit).on}:null;
  }
  function dispose(){for(const m of group.children){m.geometry.dispose();m.material.dispose();m.dispose?.();}texture.dispose();sourceTexture.dispose();group.removeFromParent();}
  function showStoreysThrough(level){
    for(const mesh of group.children)if(mesh.userData.lightIds)showThrough(mesh,level);
  }
  return {group,showStoreysThrough,circuits,texture,activeSources,get version(){return version;},sourceTexture,setCoverage,lodStats,groundWashes,containsInterior,zoneAt,faceZone,unwrap,decorate,attach,set,takeSwitchChanges,snapshot,curtain,curtainSnapshot,dayNight,pick,switches,hideRoofs:hidden=>ceilingMeshes.forEach(m=>m.visible=!hidden),dispose};
}
