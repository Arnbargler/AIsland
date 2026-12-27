import * as THREE from 'three';
import {lightTransmission,roomAt} from '../shared/lighting.js';
import {makeGroundLightWashes} from './street-view.js';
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
export function makeLightingView(buildings,{lamps=[],relief,baseY=0,groundLights=null}={}){
  const group=new THREE.Group(),activeSources=new Map(),circuits=new Map(),byBuilding=new Map(),switches=new Map(),zones=new Map(),windowState=new Map();
  let night=false,windows=null,index=1,version=0,switchChanges=null;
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
  // Local camera context, independent of simulation and look direction.
  function containsInterior(p){
    if(p.y<baseY||p.y>baseY+3.0)return false;
    const candidates=interiorCells.get(cellKey(Math.floor(p.x/cell),Math.floor(p.z/cell)))??[];
    return candidates.some(b=>{
      const dx=p.x-b.origin.x,dz=p.z-b.origin.z;
      return !!roomAt(b,dx*b.right.x+dz*b.right.z,dx*b.front.x+dz*b.front.z);
    });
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
  const matrix=new THREE.Matrix4(),color=new THREE.Color(),records=new Map(),ceilingMeshes=[];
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
  // Project the outward window pools farther into the yard and drape
  // them over real slopes/curbs instead of letting a flat plane sink into
  // taller ground. One batch for all building washes, keyed by source ID.
  const sources=[];
  for(const b of byBuilding.values()){
    const f=b.lighting.fixtures.find(f=>f.model==='porch');
    sources.push({id:f.id,x:f.position.x+b.front.x*2.65,z:f.position.z+b.front.z*2.65,nx:b.front.x,nz:b.front.z,width:4.8,depth:5.3});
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
    let powered=0,approximate=0;
    for(const [id,record] of fallback)if(record.power>0){powered++;if((coverage.get(id)??0)<1)approximate++;}
    return {poweredCeiling:powered,approximateCeiling:approximate};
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
  };
  function refresh(b,changes){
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
        setSource(changes,f.id,'ceiling',position,vec(0,-1,0),on?(b.kind==='shop'?32:27):0,7,f.color,Math.PI*.44,.45);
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
        setSource(changes,f.id,'porch',position,vec(b.front.x*.60,-1,b.front.z*.60),on?34:0,7,f.color,1.17,.6);
        pool(f.id,warm(power*1.25));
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
      windows?.setLight(w.id,indoor,outdoor);pool(w.id+':out',mul(indoor,t*3.5));
      // Opaque shadow casting panes stop the raw direct light at the wall.
      // Transmitted light is represented by a modest source on the other
      // side, scaled by exactly the same open/closed transmission.
      const point=vec(actual.center.x,s.y,actual.center.z),normal=vec(s.nx,0,s.nz);
      setSource(changes,w.id+':out','window-out',point.clone().addScaledVector(normal,.26),vec(s.nx,-.52,s.nz),night?incident*t*14:0,8,0xffe3b9,.9,.72);
      setSource(changes,w.id+':in','window-in',point.clone().addScaledVector(normal,-.26),vec(-s.nx,-.48,-s.nz),incoming*t*(night?9:20),6,night?0xffd9a1:0xd8e9ff,1.03,.65);
    }
    for(const r of l.rooms){
      const value=add(roomValue.get(r.id),fixtureValue.get(r.id)??[0,0,0]),i=zones.get(r.id)*4;
      for(let c=0;c<3;c++)pixels[i+c]=Math.round(clamp(value[c])*255);pixels[i+3]=255;
    }
    texture.needsUpdate=true;sourceTexture.needsUpdate=true;
  }
  function attach(view){windows=view;for(const b of byBuilding.values())refresh(b);}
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
  return {group,circuits,texture,activeSources,get version(){return version;},sourceTexture,setCoverage,lodStats,groundWashes,containsInterior,zoneAt,faceZone,unwrap,decorate,attach,set,takeSwitchChanges,snapshot,curtain,curtainSnapshot,dayNight,pick,switches,hideRoofs:hidden=>ceilingMeshes.forEach(m=>m.visible=!hidden),dispose};
}
