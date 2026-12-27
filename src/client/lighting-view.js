import * as THREE from 'three';
import {lightTransmission,roomAt} from '../shared/lighting.js';
import {SURFACE_HEIGHT} from '../shared/surface-relief.js';
const MAX_WIDTH=256,FIXTURES_PER_ROOM=2,clamp=x=>Math.max(0,Math.min(1,x));
const warm=(power)=>[power,power*.78,power*.49];
const sky=power=>[power*.83,power*.91,power];
const add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,f)=>a.map(x=>x*f);
// The shop's flat roof and floor continue past its front wall. Their
// exposed portions must retain exterior shading, not the interior bounce.
const shopBounds=new WeakMap();
export function shopInteriorBounds(b){
  if(shopBounds.has(b))return shopBounds.get(b);
  const left=b.parts.find(p=>p.id==='left-wall'),right=b.parts.find(p=>p.id==='right-wall'),back=b.parts.find(p=>p.id==='back-wall'),front=b.parts.find(p=>p.minZ===-.4&&p.material==='wall-brick'&&p.id!=='left-wall'&&p.id!=='right-wall');
  const bounds=left&&right&&back&&front?{minX:left.maxX,maxX:right.minX,minZ:back.maxZ,maxZ:front.minZ}:null;shopBounds.set(b,bounds);return bounds;
}
export function makeLightingView(buildings,{lamps=[],relief,baseY=0}={}){
  const group=new THREE.Group(),activeSources=new Map(),circuits=new Map(),byBuilding=new Map(),switches=new Map(),zones=new Map(),windowState=new Map();
  let night=false,windows=null,index=1,version=0;
  for(const b of buildings){
    if(!b.lighting)continue;
    byBuilding.set(b.id,b);
    for(const c of b.lighting.circuits)circuits.set(c.id,{...c,on:c.initial,building:b.id});
    for(const r of b.lighting.rooms){zones.set(r.id,index++);}
    for(const w of b.windows){
      // Existing street lamps are the only street sources. Evaluate nearest
      // static influence once, not every frame or every window update.
      let light=0;
      const nx=w.axis==='x'?b.right.x*w.outward:b.front.x*w.outward,nz=w.axis==='x'?b.right.z*w.outward:b.front.z*w.outward;
      for(const p of lamps){
        const dx=p.x-w.center.x,dz=p.z-w.center.z,d=Math.hypot(dx,dz);
        if(d<9&&dx*nx+dz*nz>0)light=Math.max(light,.26*(1-d/9)**2);
      }
      const pane=b.parts.find(p=>p.id===w.part);
      windowState.set(w.id,{closed:w.closed,street:light,b,nx,nz,y:(pane.minY+pane.maxY)/2+baseY});
    }
  }
  const height=Math.max(1,Math.ceil(index/MAX_WIDTH)),pixels=new Uint8Array(MAX_WIDTH*height*4),texture=new THREE.DataTexture(pixels,MAX_WIDTH,height);
  texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.needsUpdate=true;
  // RGBA32F, two texels for each of two ceiling spots per room:
  // world XYZ + residual candela, then linear RGB + cutoff distance.
  // One compact lookup, independent of total city fixture count per fragment.
  const sourceHeight=height*FIXTURES_PER_ROOM*2,sourcePixels=new Float32Array(MAX_WIDTH*sourceHeight*4);
  const sourceTexture=new THREE.DataTexture(sourcePixels,MAX_WIDTH,sourceHeight,THREE.RGBAFormat,THREE.FloatType);
  sourceTexture.magFilter=sourceTexture.minFilter=THREE.NearestFilter;sourceTexture.needsUpdate=true;
  const uniforms={lightingData:{value:texture},lightingSize:{value:new THREE.Vector2(MAX_WIDTH,height)},roomSources:{value:sourceTexture}};
  const fallback=new Map(),coverage=new Map();
  const roomCounts=new Map();
  for(const b of byBuilding.values())for(const f of b.lighting.fixtures)if(f.room&&f.model==='ceiling'){
    const slot=roomCounts.get(f.room)??0;roomCounts.set(f.room,slot+1);
    if(slot>=FIXTURES_PER_ROOM)throw new Error('Too many ceiling lights in room '+f.room);
    const zone=zones.get(f.room),x=zone%MAX_WIDTH,row=Math.floor(zone/MAX_WIDTH)*FIXTURES_PER_ROOM*2+slot*2;
    fallback.set(f.id,{offset:(row*MAX_WIDTH+x)*4,power:0});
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
      // Retain the actual Three direct-light BRDF and shadow calculations.
      // A room-local analytical spot supplies the unshadowed fraction of the
      // same light, using Three's native BRDF, material normals and falloff.
      // The room index confines it to interior faces/furniture, not the shell.
      const chunk=THREE.ShaderChunk.lights_fragment_begin
        .replace('IncidentLight directLight;',`IncidentLight directLight;
        #if defined( RE_Direct )
        if(vLightZone>0.5){
          float zone=floor(vLightZone+0.5);
          vec2 size=vec2(lightingSize.x,lightingSize.y*${FIXTURES_PER_ROOM*2}.0);
          float x=mod(zone,lightingSize.x);
          float row=floor(zone/lightingSize.x)*${FIXTURES_PER_ROOM*2}.0;
          for(int i=0;i<${FIXTURES_PER_ROOM};i++){
            vec2 uv=(vec2(x,row+float(i)*2.0)+0.5)/size;
            vec4 spot=texture2D(roomSources,uv);
            if(spot.w>0.0){
              vec4 tint=texture2D(roomSources,uv+vec2(0.0,1.0/size.y));
              vec3 delta=(viewMatrix*vec4(spot.xyz,1.0)).xyz-geometryPosition;
              float d=length(delta);
              directLight.direction=delta/max(d,0.0001);
              float cone=getSpotAttenuation(${Math.cos(Math.PI*.44)},${Math.cos(Math.PI*.44*(1-.45))},dot(directLight.direction,mat3(viewMatrix)*vec3(0.0,1.0,0.0)));
              directLight.color=tint.rgb*spot.w*cone*getDistanceAttenuation(d,tint.w,2.0);
              directLight.visible=cone>0.0;
              RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
            }
          }
        }
        #endif`)
        .replace('getDirectionalLightInfo( directionalLight, directLight );','getDirectionalLightInfo( directionalLight, directLight );\nif(vLightZone>0.5) directLight.color *= 0.025;')
        .replace('#if defined( RE_IndirectSpecular )',`#if defined( RE_IndirectDiffuse )
        if(vLightZone>0.5){
          float zone=floor(vLightZone+0.5);
          vec2 uv=(vec2(mod(zone,lightingSize.x),floor(zone/lightingSize.x))+0.5)/lightingSize;
          vec3 bounce=texture2D(lightingData,uv).rgb;
          irradiance=irradiance*0.045+bounce;
        }
        #endif
        #if defined( RE_IndirectSpecular )`);
      shader.fragmentShader='uniform sampler2D lightingData; uniform sampler2D roomSources; uniform vec2 lightingSize; varying float vLightZone;\n'+shader.fragmentShader.replace('#include <lights_fragment_begin>',chunk);
    };
    // Preserve existing literal shader-cache identity for the base hook and
    // distinguish the zone-enabled program from the old material.
    m.customProgramCacheKey=()=>baseKey+'|room-light-v3';m.needsUpdate=true;
  }
  function zoneAt(b,x,z){return zones.get(roomAt(b,x,z)?.id)??0;}
  function faceZone(b,p,points,normal){
    if(!b.lighting)return 0;
    const x=points.reduce((s,q)=>s+q[0],0)/points.length,z=points.reduce((s,q)=>s+q[2],0)/points.length;
    if(p.lightingRoom)return zones.get(b.lighting.unit+':room:'+p.lightingRoom)??0;
    if(p.lightingInterior)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025)||zoneAt(b,x,z);
    if(b.kind==='shop'){
      const r=shopInteriorBounds(b),insideRect=r&&x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ;
      const inside=insideRect&&(p.id==='floor'&&normal[1]>.5||p.id==='roof-slab'&&normal[1]<-.5)||
        p.material==='wall-brick'&&(p.id==='left-wall'&&normal[0]>.5||p.id==='right-wall'&&normal[0]<-.5||p.id==='back-wall'&&normal[2]>.5||p.minZ===-.4&&normal[2]<-.5);
      if(inside)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025)||zoneAt(b,x,z);
    }
    return 0;
  }
  const matrix=new THREE.Matrix4(),color=new THREE.Color(),records=new Map(),poolsById=new Map(),ceilingMeshes=[];
  function instanceMesh(descriptors,geometry,name,scale,fixture){
    if(!descriptors.length){geometry.dispose();return null;}
    const material=new THREE.MeshStandardMaterial({color:0xffffff,roughness:fixture?.52:.72});
    if(fixture){
      geometry.setAttribute('fixtureOn',new THREE.InstancedBufferAttribute(new Float32Array(descriptors.length),1).setUsage(THREE.DynamicDrawUsage));
      material.onBeforeCompile=shader=>{
        shader.vertexShader='attribute float fixtureOn; varying float vFixtureOn;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFixtureOn=fixtureOn;');
        shader.fragmentShader='varying float vFixtureOn;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vFixtureOn * 2.0;');
      };
      material.customProgramCacheKey=()=> 'fixture-emission-v1';
    }
    const mesh=new THREE.InstancedMesh(geometry,material,descriptors.length);mesh.name=name;mesh.userData.lightIds=descriptors.map(d=>d.id);mesh.receiveShadow=true;
    for(const [i,d] of descriptors.entries()){
      const b=byBuilding.get(d.building),p=d.position,s=scale(d);
      matrix.set(b.right.x*s[0],0,b.front.x*s[2],p.x,0,s[1],0,d.local.y,b.right.z*s[0],0,b.front.z*s[2],p.z,0,0,0,1);
      mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color.setHex(0x8c8372));
      records.set(d.id,{mesh,i,circuit:d.circuit,fixture});
      if(!fixture)switches.set(d.id,d);
    }
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);mesh.computeBoundingSphere();group.add(mesh);return mesh;
  }
  const fixtures=[...byBuilding.values()].flatMap(b=>b.lighting.fixtures.map(f=>({...f,building:b.id})));
  const ceiling=instanceMesh(fixtures.filter(f=>f.model==='ceiling'),new THREE.CylinderGeometry(.5,.5,1,8), 'ceiling-lights',()=>[.34,.13,.34],true);
  if(ceiling)ceilingMeshes.push(ceiling);
  instanceMesh(fixtures.filter(f=>f.model==='porch'),new THREE.BoxGeometry(1,1,1),'porch-lights',()=>[.24,.26,.20],true);
  const switchMesh=instanceMesh([...byBuilding.values()].flatMap(b=>b.lighting.switches),new THREE.BoxGeometry(1,1,1),'light-switches',()=>[.115,.18,.045],false);
  // One instanced ground wash per porch/window; it supplies the fraction
  // not covered by a real shadowed light, even if the camera is nearby.
  const sources=[],poolSourceIds=new Map();
  for(const b of byBuilding.values()){
    const f=b.lighting.fixtures.find(f=>f.model==='porch');
    poolSourceIds.set(f.id,f.id);sources.push({id:f.id,x:f.position.x+b.front.x*1.6,z:f.position.z+b.front.z*1.6,nx:b.front.x,nz:b.front.z,width:3,depth:3});
    for(const w of b.windows){const s=windowState.get(w.id);poolSourceIds.set(w.id+':out',w.id);sources.push({id:w.id,x:w.center.x+s.nx*1.25,z:w.center.z+s.nz*1.25,nx:s.nx,nz:s.nz,width:2.3,depth:2.3});}
  }
  let pools=null;
  if(sources.length){
    const geometry=new THREE.PlaneGeometry(1,1);geometry.rotateX(-Math.PI/2);
    geometry.setAttribute('residualLight',new THREE.InstancedBufferAttribute(new Float32Array(sources.length).fill(1),1).setUsage(THREE.DynamicDrawUsage));
    const mat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-2,
      vertexShader:'varying vec2 p; varying vec3 lightColor; attribute float residualLight; varying float residual; void main(){p=uv*2.0-1.0; lightColor=instanceColor; residual=residualLight; vec4 world=modelMatrix*instanceMatrix*vec4(position,1.0); gl_Position=projectionMatrix*viewMatrix*world;}',
      fragmentShader:'varying vec2 p; varying vec3 lightColor; varying float residual; void main(){float a=max(0.0,1.0-length(p));gl_FragColor=vec4(lightColor,a*a*0.17*residual);}'});
    pools=new THREE.InstancedMesh(geometry,mat,sources.length);pools.name='building-light-pools';pools.visible=false;
    for(const [i,p] of sources.entries()){
      const y=(relief?.heightAt(p.x,p.z)??SURFACE_HEIGHT.grass)-baseY+.012;
      matrix.set(p.nz*p.width,0,p.nx*p.depth,p.x,0,1,0,y,-p.nx*p.width,0,p.nz*p.depth,p.z,0,0,0,1);
      pools.setMatrixAt(i,matrix);pools.setColorAt(i,color.setRGB(0,0,0));poolsById.set(p.id,i);
    }
    pools.instanceColor.setUsage(THREE.DynamicDrawUsage);pools.computeBoundingSphere();group.add(pools);
  }
  function pool(id,rgb){const i=poolsById.get(id);if(i===undefined)return;pools.setColorAt(i,color.setRGB(...rgb.map(clamp)));pools.instanceColor.addUpdateRange(i*3,3);pools.instanceColor.needsUpdate=true;}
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
      const poolId=poolSourceIds.get(id),i=poolsById.get(poolId);
      if(i!==undefined){const attr=pools.geometry.getAttribute('residualLight');attr.setX(i,1-value);attr.addUpdateRange(i,1);attr.needsUpdate=true;}
    }
  }
  function lodStats(){
    let powered=0,approximate=0;
    for(const [id,record] of fallback)if(record.power>0){powered++;if((coverage.get(id)??0)<1)approximate++;}
    return {poweredCeiling:powered,approximateCeiling:approximate};
  }
  // The CPU describes powered sources, not per-pixel brightness. Nearby
  // sources are assigned to a GPU spotlight pool by local-lights.js.
  const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
  const setSource=(id,kind,position,direction,intensity,range,color,angle,penumbra=.55)=>{
    if(intensity>0)activeSources.set(id,{id,kind,position,direction:direction.normalize(),intensity,range,color,angle,penumbra});
    else activeSources.delete(id);
  };
  function refresh(b){
    version++;
    const l=b.lighting,roomValue=new Map(),fixtureValue=new Map();
    for(const r of l.rooms)roomValue.set(r.id,[0,0,0]);
    const porch=l.fixtures.find(f=>f.model==='porch');
    for(const f of l.fixtures){
      const on=circuits.get(f.circuit).on,rec=records.get(f.id),power=on?f.brightness:0;
      if(rec){
        rec.mesh.setColorAt(rec.i,color.setHex(on?f.color:0x8c8372));rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;
        const attr=rec.mesh.geometry.getAttribute('fixtureOn');attr.setX(rec.i,Number(on));attr.addUpdateRange(rec.i,1);attr.needsUpdate=true;
      }
      const position=vec(f.position.x,f.local.y+baseY-(f.room?.075:0),f.position.z);
      if(f.room){
        // 25–32 candela local light with inverse-square falloff, plus a
        // little room bounce. No uniform emissive floor/wall material.
        setSource(f.id,'ceiling',position,vec(0,-1,0),on?(b.kind==='shop'?32:27):0,7,f.color,Math.PI*.44,.45);
        const record=fallback.get(f.id);
        if(record){
          const i=record.offset,c=new THREE.Color(f.color);
          record.power=activeSources.get(f.id)?.intensity??0;
          sourcePixels.set([position.x,position.y,position.z],i);
          sourcePixels.set([c.r,c.g,c.b,7],i+MAX_WIDTH*4);
          residualPower(f.id,record);
        }
        const value=warm(power*.22/(b.kind==='shop'?2:1));fixtureValue.set(f.room,add(fixtureValue.get(f.room)??[0,0,0],value));
      }else{
        position.add(vec(b.front.x*.12,0,b.front.z*.12));
        setSource(f.id,'porch',position,vec(b.front.x*.60,-1,b.front.z*.60),on?34:0,7,f.color,1.17,.6);
        pool(f.id,warm(power));
      }
    }
    for(const sw of l.switches){const rec=records.get(sw.id);if(rec){const on=circuits.get(sw.circuit).on;rec.mesh.setColorAt(rec.i,color.setHex(on?0xe7e9b8:sw.role==='inside'?0xdedbd2:0x96958c));rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;}}
    for(const w of l.windows){
      const s=windowState.get(w.id),actual=b.windows.find(p=>p.id===w.id),porchOn=circuits.get(porch.circuit).on;
      const d=Math.hypot(actual.center.x-porch.position.x,actual.center.z-porch.position.z),front=s.nx*b.front.x+s.nz*b.front.z>.9;
      const incoming=(night?s.street:0.7)+(porchOn&&front?.22*Math.max(0,1-d/porch.range):0);
      const outdoor=night?warm(incoming*.32):sky(incoming*.40);
      let incident=0;
      // Estimate incident irradiance at this pane, from its own room's
      // actual switched ceiling sources, rather than setting a flat glow.
      for(const f of l.fixtures)if(f.room===w.room&&circuits.get(f.circuit).on){
        const distance=Math.hypot(f.position.x-actual.center.x,f.position.z-actual.center.z,f.local.y+baseY-s.y);
        incident+=f.brightness/(1+distance*distance*.65);
      }
      const indoor=warm(Math.min(.30,incident)),t=lightTransmission(s.closed);
      roomValue.set(w.room,add(roomValue.get(w.room)??[0,0,0],mul(outdoor,t*.52)));
      windows?.setLight(w.id,indoor,outdoor);pool(w.id,mul(indoor,t));
      // Opaque shadow casting panes stop the raw direct light at the wall.
      // Transmitted light is represented by a modest source on the other
      // side, scaled by exactly the same open/closed transmission.
      const point=vec(actual.center.x,s.y,actual.center.z),normal=vec(s.nx,0,s.nz);
      setSource(w.id+':out','window-out',point.clone().addScaledVector(normal,.26),vec(s.nx,-.52,s.nz),night?incident*t*14:0,5,0xffe3b9,.9,.72);
      setSource(w.id+':in','window-in',point.clone().addScaledVector(normal,-.26),vec(-s.nx,-.48,-s.nz),incoming*t*(night?9:20),6,night?0xffd9a1:0xd8e9ff,1.03,.65);
    }
    for(const r of l.rooms){
      const value=add(roomValue.get(r.id),fixtureValue.get(r.id)??[0,0,0]),i=zones.get(r.id)*4;
      for(let c=0;c<3;c++)pixels[i+c]=Math.round(clamp(value[c])*255);pixels[i+3]=255;
    }
    texture.needsUpdate=true;sourceTexture.needsUpdate=true;
  }
  function attach(view){windows=view;for(const b of byBuilding.values())refresh(b);}
  function set(id,on){const c=circuits.get(id);if(!c||typeof on!=='boolean'||c.on===on)return false;c.on=on;refresh(byBuilding.get(c.building));return true;}
  function snapshot(on){const active=new Set(on);for(const c of circuits.values())c.on=active.has(c.id);for(const b of byBuilding.values())refresh(b);}
  function curtainSnapshot(ids){const active=new Set(ids);for(const [id,w] of windowState)w.closed=active.has(id);for(const b of byBuilding.values())refresh(b);}
  function curtain(id,closed){const w=windowState.get(id);if(w&&w.closed!==closed){w.closed=closed;refresh(w.b);}}
  function dayNight(enabled){night=enabled;if(pools)pools.visible=enabled;for(const b of byBuilding.values())refresh(b);}
  const raycaster=new THREE.Raycaster();
  function pick(ray,opaque){
    if(!switchMesh)return null;raycaster.ray.copy(ray);raycaster.far=Infinity;
    const hit=raycaster.intersectObject(switchMesh,false)[0];if(!hit)return null;
    raycaster.far=Math.max(0,hit.distance-.002);
    if(raycaster.intersectObjects(opaque.filter(m=>m.visible),false).length)return null;
    const s=switches.get(switchMesh.userData.lightIds[hit.instanceId]);return s?{id:s.id,on:circuits.get(s.circuit).on}:null;
  }
  function dispose(){for(const m of group.children){m.geometry.dispose();m.material.dispose();m.dispose?.();}texture.dispose();sourceTexture.dispose();group.removeFromParent();}
  return {group,circuits,texture,activeSources,get version(){return version;},sourceTexture,setCoverage,lodStats,zoneAt,faceZone,unwrap,decorate,attach,set,snapshot,curtain,curtainSnapshot,dayNight,pick,switches,hideRoofs:hidden=>ceilingMeshes.forEach(m=>m.visible=!hidden),dispose};
}
