import * as THREE from 'three';
import {lightTransmission,roomAt} from '../shared/lighting.js';
import {SURFACE_HEIGHT} from '../shared/surface-relief.js';
const MAX_WIDTH=256,clamp=x=>Math.max(0,Math.min(1,x));
const warm=(power)=>[power,power*.78,power*.49];
const sky=power=>[power*.83,power*.91,power];
const add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,f)=>a.map(x=>x*f);
export function makeLightingView(buildings,{lamps=[],relief,baseY=0}={}){
  const group=new THREE.Group(),circuits=new Map(),byBuilding=new Map(),switches=new Map(),zones=new Map(),zoneRows=[],windowState=new Map();
  let night=false,windows=null,index=1;
  for(const b of buildings){
    if(!b.lighting)continue;
    byBuilding.set(b.id,b);
    for(const c of b.lighting.circuits)circuits.set(c.id,{...c,on:c.initial,building:b.id});
    for(const r of b.lighting.rooms){zones.set(r.id,index++);zoneRows.push(r.id);}
    for(const w of b.windows){
      // Existing street lamps are the only street sources. Evaluate nearest
      // static influence once, not every frame or every window update.
      let light=0;
      const nx=w.axis==='x'?b.right.x*w.outward:b.front.x*w.outward,nz=w.axis==='x'?b.right.z*w.outward:b.front.z*w.outward;
      for(const p of lamps){
        const dx=p.x-w.center.x,dz=p.z-w.center.z,d=Math.hypot(dx,dz);
        if(d<9&&dx*nx+dz*nz>0)light=Math.max(light,.26*(1-d/9)**2);
      }
      windowState.set(w.id,{closed:w.closed,street:light,b,nx,nz});
    }
  }
  const height=Math.max(1,Math.ceil(index/MAX_WIDTH)),pixels=new Uint8Array(MAX_WIDTH*height*4),texture=new THREE.DataTexture(pixels,MAX_WIDTH,height);
  texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.needsUpdate=true;
  const uniforms={lightingData:{value:texture},lightingSize:{value:new THREE.Vector2(MAX_WIDTH,height)}};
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
      shader.fragmentShader='uniform sampler2D lightingData; uniform vec2 lightingSize; varying float vLightZone;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`if(vLightZone>0.5){
        float zone=floor(vLightZone+0.5);
        vec2 uv=(vec2(mod(zone,lightingSize.x),floor(zone/lightingSize.x))+0.5)/lightingSize;
        vec3 illumination=texture2D(lightingData,uv).rgb;
        // Attenuate the global sky inside the shell and use the room's
        // real fixture/window contribution instead. No point-light loop.
        outgoingLight=outgoingLight*0.065+diffuseColor.rgb*(vec3(0.025)+illumination*1.45);
      }
      #include <opaque_fragment>`);
    };
    // Preserve existing literal shader-cache identity for the base hook and
    // distinguish the zone-enabled program from the old material.
    m.customProgramCacheKey=()=>baseKey+'|room-light-v1';m.needsUpdate=true;
  }
  function zoneAt(b,x,z){return zones.get(roomAt(b,x,z)?.id)??0;}
  function faceZone(b,p,points,normal){
    if(!b.lighting)return 0;
    const x=points.reduce((s,q)=>s+q[0],0)/points.length,z=points.reduce((s,q)=>s+q[2],0)/points.length;
    if(p.lightingRoom)return zones.get(b.lighting.unit+':room:'+p.lightingRoom)??0;
    if(p.lightingInterior)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025)||zoneAt(b,x,z);
    if(b.kind==='shop'){
      const inside=p.id==='floor'&&normal[1]>.5||p.id==='roof-slab'&&normal[1]<-.5||
        p.material==='wall-brick'&&(p.id==='left-wall'&&normal[0]>.5||p.id==='right-wall'&&normal[0]<-.5||p.id==='back-wall'&&normal[2]>.5||p.minZ===-.4&&normal[2]<-.5);
      if(inside)return zoneAt(b,x+normal[0]*.025,z+normal[2]*.025)||zoneAt(b,x,z);
    }
    return 0;
  }
  const matrix=new THREE.Matrix4(),color=new THREE.Color(),records=new Map(),poolsById=new Map(),ceilingMeshes=[];
  function instanceMesh(descriptors,geometry,name,scale,fixture){
    if(!descriptors.length){geometry.dispose();return null;}
    const mesh=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:0xffffff}),descriptors.length);mesh.name=name;mesh.userData.lightIds=descriptors.map(d=>d.id);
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
  // Cheap exterior wash. One instanced ground plane per porch/window,
  // with no shadow, dynamic light source, or per-frame position update.
  const sources=[];
  for(const b of byBuilding.values()){
    const f=b.lighting.fixtures.find(f=>f.model==='porch');
    sources.push({id:f.id,x:f.position.x+b.front.x*1.6,z:f.position.z+b.front.z*1.6,nx:b.front.x,nz:b.front.z,width:3,depth:3});
    for(const w of b.windows){const s=windowState.get(w.id);sources.push({id:w.id,x:w.center.x+s.nx*1.25,z:w.center.z+s.nz*1.25,nx:s.nx,nz:s.nz,width:2.3,depth:2.3});}
  }
  let pools=null;
  if(sources.length){
    const geometry=new THREE.PlaneGeometry(1,1);geometry.rotateX(-Math.PI/2);
    const mat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-2,
      vertexShader:'varying vec2 p; varying vec3 lightColor; void main(){p=uv*2.0-1.0; lightColor=instanceColor; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}',
      fragmentShader:'varying vec2 p; varying vec3 lightColor; void main(){float a=max(0.0,1.0-length(p)); gl_FragColor=vec4(lightColor,a*a*0.25);}'});
    pools=new THREE.InstancedMesh(geometry,mat,sources.length);pools.name='building-light-pools';pools.visible=false;
    for(const [i,p] of sources.entries()){
      const y=(relief?.heightAt(p.x,p.z)??SURFACE_HEIGHT.grass)-baseY+.012;
      matrix.set(p.nz*p.width,0,p.nx*p.depth,p.x,0,1,0,y,-p.nx*p.width,0,p.nz*p.depth,p.z,0,0,0,1);
      pools.setMatrixAt(i,matrix);pools.setColorAt(i,color.setRGB(0,0,0));poolsById.set(p.id,i);
    }
    pools.instanceColor.setUsage(THREE.DynamicDrawUsage);pools.computeBoundingSphere();group.add(pools);
  }
  function pool(id,rgb){const i=poolsById.get(id);if(i===undefined)return;pools.setColorAt(i,color.setRGB(...rgb.map(clamp)));pools.instanceColor.addUpdateRange(i*3,3);pools.instanceColor.needsUpdate=true;}
  function refresh(b){
    const l=b.lighting,roomValue=new Map(),fixtureValue=new Map();
    for(const r of l.rooms)roomValue.set(r.id,[0,0,0]);
    for(const f of l.fixtures){
      const on=circuits.get(f.circuit).on,rec=records.get(f.id),power=on?f.brightness:0;
      if(rec){rec.mesh.setColorAt(rec.i,color.setHex(on?f.color:0x8c8372));rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;}
      if(f.room){const value=warm(power/(b.kind==='shop'?2:1));fixtureValue.set(f.room,add(fixtureValue.get(f.room)??[0,0,0],value));}
      else pool(f.id,warm(power));
    }
    for(const sw of l.switches){const rec=records.get(sw.id);if(rec){const on=circuits.get(sw.circuit).on;rec.mesh.setColorAt(rec.i,color.setHex(on?0xe7e9b8:sw.role==='inside'?0xdedbd2:0x96958c));rec.mesh.instanceColor.addUpdateRange(rec.i*3,3);rec.mesh.instanceColor.needsUpdate=true;}}
    for(const w of l.windows){
      const s=windowState.get(w.id),actual=b.windows.find(p=>p.id===w.id),porch=l.fixtures.find(f=>f.model==='porch'),porchOn=circuits.get(porch.circuit).on;
      const d=Math.hypot(actual.center.x-porch.position.x,actual.center.z-porch.position.z),front=s.nx*b.front.x+s.nz*b.front.z>.9;
      const outdoor=add(night?warm(s.street):sky(.84),warm(porchOn&&front?porch.brightness*Math.max(0,1-d/porch.range):0));
      const indoor=fixtureValue.get(w.room)??[0,0,0],t=lightTransmission(s.closed);
      roomValue.set(w.room,add(roomValue.get(w.room)??[0,0,0],mul(outdoor,t*.45)));
      windows?.setLight(w.id,indoor,outdoor);
      pool(w.id,mul(indoor,t));
    }
    for(const r of l.rooms){
      const value=add(roomValue.get(r.id),fixtureValue.get(r.id)??[0,0,0]),i=zones.get(r.id)*4;
      for(let c=0;c<3;c++)pixels[i+c]=Math.round(clamp(value[c])*255);pixels[i+3]=255;
    }
    texture.needsUpdate=true;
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
  function dispose(){for(const m of group.children){m.geometry.dispose();m.material.dispose();m.dispose?.();}texture.dispose();group.removeFromParent();}
  return {group,circuits,texture,zoneAt,faceZone,unwrap,decorate,attach,set,snapshot,curtain,curtainSnapshot,dayNight,pick,switches,hideRoofs:hidden=>ceilingMeshes.forEach(m=>m.visible=!hidden),dispose};
}
