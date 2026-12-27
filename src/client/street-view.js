import {vertices,polygon,rotate} from '../shared/planar.js';
import * as THREE from 'three';
import {compileStreets,LAMP_BASE_RADIUS} from '../shared/streets.js';
import {compileSurfaceRelief,elevation,SURFACE_HEIGHT} from '../shared/surface-relief.js';

const painted={centre:0xc9a856,stop:0xd7d3c7,crossing:0xd7d3c7,parking:0xd6d1c4};
const fallback={asphalt:0x48494a,'sidewalk-brick':0x99604d,'sidewalk-concrete':0xb5b5b2,'curb-concrete':0xa6a299,grass:0x596f3f};
export function makeAtlasLoader(manifestUrl,atlasUrl,analyzeTile){
  let atlasPromise;return function loadAtlas(){
  if(!atlasPromise)atlasPromise=(async()=>{
    const response=await fetch(manifestUrl);
    if(!response.ok)throw new Error('Material manifest unavailable');
    const manifest=await response.json();
    const texture=await new THREE.TextureLoader().loadAsync(atlasUrl);
    texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=1;
    return analyzeAtlas(texture,manifest,analyzeTile);
  })().catch(e=>{atlasPromise=null;throw e;});
  return atlasPromise;
  };
}
export function analyzeAtlas(texture,manifest,analyzeTile){
    // Calculate each tile's linear-light mean once, for distant minification.
    // The packed atlas is shared; no per-lot textures or runtime image generation.
    const canvas=document.createElement('canvas');canvas.width=manifest.atlas.width;canvas.height=manifest.atlas.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(texture.image,0,0);
    const tiles=new Map(),color=new THREE.Color();
    for(const m of manifest.materials){
      const r=m.atlasRegionPx,data=ctx.getImageData(r.x,r.y,r.width,r.height).data,mean=new THREE.Vector3();
      for(let i=0;i<data.length;i+=4){color.setRGB(data[i]/255,data[i+1]/255,data[i+2]/255,THREE.SRGBColorSpace);mean.x+=color.r;mean.y+=color.g;mean.z+=color.b;}
      mean.divideScalar(data.length/4);
      tiles.set(m.id,{mean,metres:new THREE.Vector2(...m.tileMeters),pixels:new THREE.Vector2(r.width,r.height),
        region:new THREE.Vector4(r.x/canvas.width,1-(r.y+r.height)/canvas.height,r.width/canvas.width,r.height/canvas.height),...analyzeTile?.(m.id,data)});
    }
    return {texture,tiles,padding:manifest.atlas.paddingPixels};
}
const loadAtlas=makeAtlasLoader('/street/manifest.json','/street/street-atlas.png');
// Optional readable-sign policy preserves fine lettering by limiting its
// mip footprint and postponing the mean-colour blend to a camera distance.
// Ordinary surfaces retain the original derivative-driven policy.
export function atlasMaterial(material,atlas,id,detailRange=null,applyColor=null){
  const t=atlas.tiles.get(id);if(!t)throw Error('Missing material '+id);
  // Three caches onBeforeCompile uniforms per material/program. A live
  // atlas replacement must release that cache even when shader source
  // and program key are identical. Material object/mesh identity stays.
  if(material.map&&material.map!==atlas.texture)material.dispose();
  material.color.set(0xffffff);material.map=atlas.texture;
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{tileRegion:{value:t.region},tileMeters:{value:t.metres},tilePixels:{value:t.pixels},tileMean:{value:t.mean},tileSafe:{value:atlas.padding/2}});
    if(detailRange)shader.uniforms.tileDetailRange={value:new THREE.Vector2(...detailRange)};
    shader.fragmentShader='uniform vec4 tileRegion; uniform vec2 tileMeters; uniform vec2 tilePixels; uniform vec3 tileMean; uniform float tileSafe;\n'+
      (detailRange?'uniform vec2 tileDetailRange;\n':'')+shader.fragmentShader;
    // Derivatives MUST come from the unwrapped metre UV, never fract().
    // Wrapped gutters protect the filtered sample; blend to per-tile mean
    // before a deep global atlas mip could sample neighbouring materials.
    const fade=detailRange?'smoothstep(tileDetailRange.x,tileDetailRange.y,length(vViewPosition))':'smoothstep(tileSafe*0.5,tileSafe*1.5,footprint)';
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 tileUV = vMapUv / tileMeters;
      vec2 gx = dFdx(tileUV), gy = dFdy(tileUV);
      float footprint = max(length(gx * tilePixels), length(gy * tilePixels));
      float clampGrad = min(1.0, ${detailRange?'min(tileSafe, 2.0)':'tileSafe'} / max(footprint, 0.001));
      vec2 sampleUV = tileRegion.xy + fract(tileUV) * tileRegion.zw;
      vec3 texel = textureGrad(map, sampleUV, gx*tileRegion.zw*clampGrad, gy*tileRegion.zw*clampGrad).rgb;
      ${applyColor?applyColor(fade):`diffuseColor.rgb *= mix(texel,tileMean,${fade});`}
    `);
  };
  material.customProgramCacheKey=()=> detailRange?'street-atlas-readable-v1':'street-atlas-v1';material.needsUpdate=true;
}
function batch(){return {positions:[],uv:[],normals:[],indices:[]};}
function face(g,points,normal,uv){
  const p=[];for(const q of points)if(!p.length||Math.hypot(q.x-p.at(-1).x,q.y-p.at(-1).y,q.z-p.at(-1).z)>1e-8)p.push(q);
  if(p.length>2&&Math.hypot(p[0].x-p.at(-1).x,p[0].y-p.at(-1).y,p[0].z-p.at(-1).z)<1e-8)p.pop();
  if(p.length<3)return;
  const base=g.positions.length/3;
  for(const q of p){g.positions.push(q.x,q.y,q.z);g.normals.push(...normal);g.uv.push(...uv(q));}
  for(let i=1;i<p.length-1;i++)g.indices.push(base,base+i,base+i+1);
}
function top(g,p,offset=0,uv=q=>[q.x,q.z]){
  const {dx,dz}=p.plane,len=Math.hypot(dx,1,dz);
  // Relief polygons are CCW in X/Z; reverse for upward-facing Three.js triangles.
  face(g,[...p.points].reverse().map(q=>({...q,y:elevation(p,q.x,q.z)+offset})),[-dx/len,1/len,-dz/len],uv);
}
function wall(g,p){
  const [a,b,c,d]=p.points,x=b.x-a.x,z=b.z-a.z,len=Math.hypot(x,z);
  if(len<1e-8)return;
  const sign=(a.y+b.y>c.y+d.y)?1:-1;
  face(g,p.points,[z/len*sign,0,-x/len*sign],q=>[q.x*x/len+q.z*z/len,q.y]);
}
function meshOf(g,mat){
  const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(g.positions,3));geom.setAttribute('normal',new THREE.Float32BufferAttribute(g.normals,3));geom.setAttribute('uv',new THREE.Float32BufferAttribute(g.uv,2));geom.setIndex(g.indices);geom.computeBoundingSphere();
  return new THREE.Mesh(geom,mat);
}
function patches(r,w){
  if(r.points){
    const p=vertices(r);return p.map((a,i)=>{const b=p[(i+1)%p.length],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz),x=-dz*w/d,z=dx*w/d;return polygon([a,b,{x:b.x+x,z:b.z+z},{x:a.x+x,z:a.z+z}]);});
  }
  return [{...r,maxX:r.minX+w},{...r,minX:r.maxX-w},{...r,maxZ:r.minZ+w,minX:r.minX+w,maxX:r.maxX-w},{...r,minZ:r.maxZ-w,minX:r.minX+w,maxX:r.maxX-w}];
}
function instances(geometry,material,lamps,y){
  const mesh=new THREE.InstancedMesh(geometry,material,lamps.length),m=new THREE.Matrix4();
  lamps.forEach((p,i)=>mesh.setMatrixAt(i,m.makeTranslation(p.x,y,p.z)));mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();return mesh;
}
export function makeStreetView(world,onTextureStatus=()=>{},atlasLoader=loadAtlas,options={}){
  const c=compileStreets(world.streets,world.bounds,world.seed),relief=compileSurfaceRelief(c,world.bounds),group=new THREE.Group(),materials=new Map();
  let disposed=false;
  const batches=new Map(Object.keys(fallback).map(id=>[id,batch()]));
  for(const p of relief.patches)top(batches.get(p.material),p);
  for(const p of relief.walls())wall(batches.get(p.material),p);
  for(const [id,g] of batches){
    const mat=new THREE.MeshLambertMaterial({name:id,color:fallback[id]});materials.set(id,mat);group.add(meshOf(g,mat));
  }
  // Clip paint and lot outlines against the very same top polygons. Paint
  // follows a slope, never disappears into a taller lawn or floats over a curb.
  function overlay(rects,material,offset){
    const g=batch();
    for(const r of rects)for(const p of relief.clipRect(r))top(g,p,offset);
    group.add(meshOf(g,material));
  }
  for(const kind of ['centre','stop','crossing',...(c.parking.length?['parking']:[])])
    overlay(c.markings.filter(r=>r.kind===kind),new THREE.MeshLambertMaterial({name:kind+'-paint',color:painted[kind]}),.006);
  const occupied=new Set(c.buildings.map(b=>b.lot));
  overlay(c.lots.flatMap(l=>patches(l.bounds,.12)),new THREE.MeshLambertMaterial({name:'lot-boundary',color:0xaaa08a}),.004);
  overlay(c.lots.filter(l=>!occupied.has(l.id)).map(l=>l.footprint),new THREE.MeshLambertMaterial({name:'vacant-footprint',color:0x7e8074}),.003);
  const iron=new THREE.MeshLambertMaterial({color:0x20292a});
  const light=new THREE.MeshLambertMaterial({color:0xffe5b8,emissive:0xffbb61,emissiveIntensity:0});
  const pole=new THREE.LatheGeometry([[LAMP_BASE_RADIUS,0],[LAMP_BASE_RADIUS,.20],[.12,.24],[.095,.64],[.075,3.65],[.14,3.74],[.14,3.83]].map(v=>new THREE.Vector2(...v)),8);
  const globe=new THREE.LatheGeometry([[0,0],[.13,.02],[.20,.16],[.22,.32],[.15,.49],[.05,.57],[0,.58]].map(v=>new THREE.Vector2(...v)),8);
  const lampY=SURFACE_HEIGHT.sidewalk;
  group.add(instances(pole,iron,c.lamps,lampY),instances(globe,light,c.lamps,lampY+3.83),
    instances(new THREE.ConeGeometry(.17,.15,8),iron,c.lamps,lampY+4.45));
  // Cheap stylized pool: no per-lamp real-time light, shadow map, or server update.
  // Drape the existing cheap light pools onto the top polygons once.
  // Still one static draw, no lights, shadows or per-frame rebuild.
  const poolBatch=batch(),radius=4.2;
  for(const p of c.lamps){
    const r={minX:p.x-radius,maxX:p.x+radius,minZ:p.z-radius,maxZ:p.z+radius};
    for(const part of relief.clipRect(r))if(!part.walkOffset)top(poolBatch,part,.012,q=>[(q.x-r.minX)/(radius*2),(q.z-r.minZ)/(radius*2)]);
  }
  const useLocal={value:1};
  const poolMat=new THREE.ShaderMaterial({uniforms:{useLocal},transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-8,polygonOffsetUnits:-8,blending:THREE.AdditiveBlending,
    vertexShader:'varying vec2 p; varying float lightDistance; void main(){p=uv*2.0-1.0;vec4 world=modelMatrix*vec4(position,1.0);lightDistance=distance(cameraPosition,world.xyz);gl_Position=projectionMatrix*viewMatrix*world;}',
    fragmentShader:'uniform float useLocal; varying float lightDistance; varying vec2 p; void main(){float a=max(0.0,1.0-length(p));float fade=mix(1.0,smoothstep(20.0,38.0,lightDistance),useLocal);gl_FragColor=vec4(1.0,0.69,0.30,a*a*0.26*fade);}'});poolMat.name='lamp-pools';
  const pools=meshOf(poolBatch,poolMat);group.add(pools);
  const dotsG=new THREE.BufferGeometry();dotsG.setAttribute('position',new THREE.Float32BufferAttribute(c.lamps.flatMap(p=>[p.x,lampY+4.13,p.z]),3));
  const dots=new THREE.Points(dotsG,new THREE.PointsMaterial({color:0xffd18b,size:1.6,sizeAttenuation:false}));group.add(dots);
  const lightSources=c.lamps.map(p=>({id:p.id,kind:'street',position:new THREE.Vector3(p.x,lampY+4.07,p.z),direction:new THREE.Vector3(0,-1,0),intensity:84,range:12,color:0xffd18b,angle:1.22,penumbra:.64}));
  function realShadows(enabled){for(const m of group.children)if(m.isMesh&&m.material.isMeshLambertMaterial)m.receiveShadow=enabled;}
  function night(enabled){light.emissiveIntensity=enabled?1.7:0;pools.visible=enabled;dots.visible=enabled;}
  night(false);
  function lines(positions,color){
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    const o=new THREE.LineSegments(g,new THREE.LineBasicMaterial({color,depthTest:false,transparent:true,opacity:.85}));
    o.visible=false;o.renderOrder=5;group.add(o);return o;
  }
  const walkLines=[],vehicleLines=[];
  const segment=(arr,a,b,y,ox=0,oz=0)=>arr.push(a.x+ox,y,a.z+oz,b.x+ox,y,b.z+oz);
  for(const l of c.pedestrian.links)segment(walkLines,c.pedestrian.points[l.a],c.pedestrian.points[l.b],.06);
  // Show the true centre-safe pocket in the existing optional route debug.
  for(const {safe:r} of c.cornerPockets){
    const pts=vertices(r);
    for(let i=0;i<4;i++)segment(walkLines,pts[i],pts[(i+1)%4],.06);
  }
  for(const l of c.lanes){const p=l.motion?.poses??[l.from,l.to];for(let i=1;i<p.length;i++)segment(vehicleLines,p[i-1],p[i],.07);}
  for(const j of c.vehicle.junctions)for(const t of c.vehicle.templates[j.template??j.mask].paths)
    for(let i=0;i<t.poses.length-1;i+=8)segment(vehicleLines,j.angle?rotate(t.poses[i],j.angle):t.poses[i],j.angle?rotate(t.poses[Math.min(i+8,t.poses.length-1)],j.angle):t.poses[Math.min(i+8,t.poses.length-1)],.07,j.x,j.z);
  const walkDebug=lines(walkLines,0x66e9b1),vehicleDebug=lines(vehicleLines,0xffb456);
  function debug(walk,vehicle){walkDebug.visible=walk;vehicleDebug.visible=vehicle;}

  function applyVisualTheme(pack){
    if(disposed)return;for(const [id,m] of materials)atlasMaterial(m,pack.street,id);
    iron.color.setHex(pack.theme.materialColors['lamp-metal']??0x20292a);onTextureStatus('loaded');
  }
  if(!options.themeManaged)atlasLoader().then(atlas=>{if(disposed)return;for(const [id,m] of materials)atlasMaterial(m,atlas,id);onTextureStatus('loaded');})
    .catch(e=>{if(!disposed)onTextureStatus('Texture fallback: '+e.message);});
  function dispose(){disposed=true;const gs=new Set(),ms=new Set();group.traverse(o=>{if(o.geometry)gs.add(o.geometry);if(o.material)ms.add(o.material);if(o.isInstancedMesh)o.dispose();});gs.forEach(g=>g.dispose());ms.forEach(m=>m.dispose());group.removeFromParent();}
  return {group,compiled:c,relief,night,debug,dispose,applyVisualTheme,lightSources,realShadows,localQuality:enabled=>{useLocal.value=Number(enabled);}};
}
