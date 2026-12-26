import * as THREE from 'three';
import {compileStreets,LAMP_BASE_RADIUS} from '../shared/streets.js';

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
function quads(rects,y,material,layer=0,triangles=[]){
  if(layer){material.polygonOffset=true;material.polygonOffsetFactor=-layer;material.polygonOffsetUnits=-layer;}
  const positions=[],uv=[],indices=[],normals=[];
  for(const r of rects){
    const base=positions.length/3;
    for(const [x,z] of [[r.minX,r.minZ],[r.minX,r.maxZ],[r.maxX,r.maxZ],[r.maxX,r.minZ]]){
      positions.push(x,y,z);uv.push(x,z);normals.push(0,1,0);
    }
    indices.push(base,base+1,base+2,base,base+2,base+3);
  }
  for(const tri of triangles){
    const base=positions.length/3,[a,b,c]=tri.points;
    const order=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)>0?[a,b,c]:[a,c,b];
    for(const p of order){positions.push(p.x,y,p.z);uv.push(p.x,p.z);normals.push(0,1,0);}
    indices.push(base,base+1,base+2);
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);
  return new THREE.Mesh(g,material);
}
function patches(r,w){
  return [{...r,maxX:r.minX+w},{...r,minX:r.maxX-w},{...r,maxZ:r.minZ+w,minX:r.minX+w,maxX:r.maxX-w},{...r,minZ:r.maxZ-w,minX:r.minX+w,maxX:r.maxX-w}];
}
function instances(geometry,material,lamps,y){
  const mesh=new THREE.InstancedMesh(geometry,material,lamps.length),m=new THREE.Matrix4();
  lamps.forEach((p,i)=>mesh.setMatrixAt(i,m.makeTranslation(p.x,y,p.z)));mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();return mesh;
}
export function makeStreetView(world,onTextureStatus=()=>{},atlasLoader=loadAtlas,options={}){
  const c=compileStreets(world.streets,world.bounds,world.seed),group=new THREE.Group(),materials=new Map();
  let disposed=false;
  function surface(id,rects,y){
    const mat=new THREE.MeshLambertMaterial({color:fallback[id]});materials.set(id,mat);group.add(quads(rects,y,mat,id==='grass'?0:id==='curb-concrete'?4:id==='asphalt'?3:2,c.cornerTriangles.filter(t=>t.material===id)));
  }
  surface('grass',[world.bounds],-.012);
  for(const id of ['asphalt','sidewalk-brick','sidewalk-concrete','curb-concrete'])surface(id,[...c.surfaces.filter(r=>r.material===id),...(id==='curb-concrete'?c.approaches:[])],id==='curb-concrete'?.009:0);
  for(const kind of ['centre','stop','crossing',...(c.parking.length?['parking']:[])])group.add(quads(c.markings.filter(r=>r.kind===kind),.015,new THREE.MeshLambertMaterial({color:painted[kind]}),6));
  // Empty parcels: visible boundary and future building footprint, not buildings or collision.
  group.add(quads(c.lots.flatMap(l=>patches(l.bounds,.12)),.003,new THREE.MeshLambertMaterial({color:0xaaa08a}),4));
  const occupied=new Set(c.buildings.map(b=>b.lot));
  group.add(quads(c.lots.filter(l=>!occupied.has(l.id)).map(l=>l.footprint),.002,new THREE.MeshLambertMaterial({color:0x7e8074}),2));
  const iron=new THREE.MeshLambertMaterial({color:0x20292a});
  const light=new THREE.MeshLambertMaterial({color:0xffe5b8,emissive:0xffbb61,emissiveIntensity:0});
  const pole=new THREE.LatheGeometry([[LAMP_BASE_RADIUS,0],[LAMP_BASE_RADIUS,.20],[.12,.24],[.095,.64],[.075,3.65],[.14,3.74],[.14,3.83]].map(v=>new THREE.Vector2(...v)),8);
  const globe=new THREE.LatheGeometry([[0,0],[.13,.02],[.20,.16],[.22,.32],[.15,.49],[.05,.57],[0,.58]].map(v=>new THREE.Vector2(...v)),8);
  group.add(instances(pole,iron,c.lamps,0),instances(globe,light,c.lamps,3.83),
    instances(new THREE.ConeGeometry(.17,.15,8),iron,c.lamps,4.45));
  // Cheap stylized pool: no per-lamp real-time light, shadow map, or server update.
  const poolGeometry=new THREE.PlaneGeometry(8.4,8.4);poolGeometry.rotateX(-Math.PI/2);
  const poolMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-8,polygonOffsetUnits:-8,blending:THREE.AdditiveBlending,
    vertexShader:'varying vec2 p; void main(){p=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}',
    fragmentShader:'varying vec2 p; void main(){float a=max(0.0,1.0-length(p));gl_FragColor=vec4(1.0,0.69,0.30,a*a*0.26);}'});
  const pools=instances(poolGeometry,poolMat,c.lamps,.025);group.add(pools);
  const dotsG=new THREE.BufferGeometry();dotsG.setAttribute('position',new THREE.Float32BufferAttribute(c.lamps.flatMap(p=>[p.x,4.13,p.z]),3));
  const dots=new THREE.Points(dotsG,new THREE.PointsMaterial({color:0xffd18b,size:1.6,sizeAttenuation:false}));group.add(dots);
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
    const pts=[{x:r.minX,z:r.minZ},{x:r.minX,z:r.maxZ},{x:r.maxX,z:r.maxZ},{x:r.maxX,z:r.minZ}];
    for(let i=0;i<4;i++)segment(walkLines,pts[i],pts[(i+1)%4],.06);
  }
  for(const l of c.lanes)segment(vehicleLines,l.from,l.to,.07);
  for(const j of c.vehicle.junctions)for(const t of c.vehicle.templates[j.mask].paths)
    for(let i=0;i<t.poses.length-1;i+=8)segment(vehicleLines,t.poses[i],t.poses[Math.min(i+8,t.poses.length-1)],.07,j.x,j.z);
  const walkDebug=lines(walkLines,0x66e9b1),vehicleDebug=lines(vehicleLines,0xffb456);
  function debug(walk,vehicle){walkDebug.visible=walk;vehicleDebug.visible=vehicle;}

  function applyVisualTheme(pack){
    if(disposed)return;for(const [id,m] of materials)atlasMaterial(m,pack.street,id);
    iron.color.setHex(pack.theme.materialColors['lamp-metal']??0x20292a);onTextureStatus('loaded');
  }
  if(!options.themeManaged)atlasLoader().then(atlas=>{if(disposed)return;for(const [id,m] of materials)atlasMaterial(m,atlas,id);onTextureStatus('loaded');})
    .catch(e=>{if(!disposed)onTextureStatus('Texture fallback: '+e.message);});
  function dispose(){disposed=true;const gs=new Set(),ms=new Set();group.traverse(o=>{if(o.geometry)gs.add(o.geometry);if(o.material)ms.add(o.material);if(o.isInstancedMesh)o.dispose();});gs.forEach(g=>g.dispose());ms.forEach(m=>m.dispose());group.removeFromParent();}
  return {group,compiled:c,night,debug,dispose,applyVisualTheme};
}
