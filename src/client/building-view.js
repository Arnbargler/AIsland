import {floorIndices,mergeFloorIndices,floorCounts,showThrough} from './cutaway.js';
import {addLoaf} from './loaf.js';
import {emitPlant} from './garden-plants.js';
import {makeContactShading} from './contact-shading.js';
import {SHOP_SIGNS,SIGN_ROWS} from '../shared/shop-signs.js';
import * as THREE from 'three';
import {STOREY_HEIGHT} from '../shared/storeys.js';
import {BUILDING_MATERIALS,transformPoint} from '../shared/buildings.js';
import {themeTint} from '../shared/visual-themes.js';
import {FURNITURE_FINISHES} from '../shared/furniture-finishes.js';
import {FURNITURE_MATERIALS,FURNITURE_TEXTURES} from '../shared/furniture.js';
import {makeAtlasLoader,atlasMaterial} from './street-view.js';
import {makeLightingView,shopInteriorBounds} from './lighting-view.js';
import {makeDoorView} from './door-view.js';
import {makeWindowView} from './window-view.js';
import {homeAppearance,HOME_COLORS,HOME_TEXTURE_IDS,isHomeMaterial} from './home-appearance.js';
import {INTERIOR_SURFACES} from '../shared/home-interiors.js';
import {isInteriorMaterial,emitHomeInteriorFaces,emitHomeCeiling} from './home-interior-view.js';
import {loadInteriorAtlas,interiorAtlasMaterial} from './interior-material.js';
import {loadHomeAtlas,homeAtlasMaterial} from './home-material.js';
const loadAtlas=makeAtlasLoader('/buildings/manifest.json','/buildings/building-atlas.png');
const textured=new Set(['wall-brick','cream-stone','shop-floor','shop-signs','burger-terracotta','burger-concrete','burger-metal','burger-menu','fuel-ribbed-orange','fuel-ribbed-white','fuel-pump-face','fuel-logo',...FURNITURE_TEXTURES]);
const REGION=256;
// Preserve small labels and fruit at pavement distance. Only the shop
// lettering needs to remain legible for a full block.
const readableMaterials=new Map([['shop-signs',[130,170]],['burger-menu',[22,32]],['fuel-logo',[100,140]],['fuel-pump-face',[18,26]],...FURNITURE_TEXTURES.map(id=>[id,[18,26]])]);
function buildingMaterial(m,atlas,id){
  // Both wordmarks share one draw per region and one texture fetch.
  // Cut through the unused area of the quad to reveal the actual facade.
  const letters=fade=>`
    float ink = max(texel.r, texel.g) * (1.0 - ${fade});
    if (ink < .32) discard;
    diffuseColor.rgb *= mix(vec3(.17,.069,.027),vec3(1.,.89,.69),smoothstep(.18,.65,texel.r));
  `;
  atlasMaterial(m,atlas,id,readableMaterials.get(id),id==='shop-signs'?letters:null);
  if(id==='shop-signs')m.customProgramCacheKey=()=> 'shop-lettering-v1';
}
// Static, indexed box/plane batches by material and geographic region.
// No individual brick, letter, window or per-building mesh object.
function recordTint(batch,start,count,flat=false){
  if(!batch.finish||batch.tintHex===undefined)return;
  const runs=batch.tintRuns??(batch.tintRuns=[]),previous=runs.at(-1);
  if(previous&&previous.finish===batch.finish&&previous.base===batch.tintHex&&previous.flat===flat&&previous.start+previous.count===start)previous.count+=count;
  else runs.push({start,count,finish:batch.finish,base:batch.tintHex,flat});
}
function quad(batch,b,points,normal,uv){
  const base=batch.positions.length/3;
  for(let i=0;i<4;i++){
    const [x,y,z]=points[i],p=transformPoint(b,x,z);
    batch.positions.push(p.x,y,p.z);
    batch.normals.push(normal[0]*b.right.x+normal[2]*b.front.x,normal[1],normal[0]*b.right.z+normal[2]*b.front.z);
    batch.uv.push(...uv(points[i]));
    if(batch.colors){
      // Cheap authored contact/underside shading, stored in static vertex
      // colours, not a light per module. Mild gradient near the foundation.
      const shade=normal[1]<-.3?.76:Math.abs(normal[1])<.3?.86+.14*Math.min(1,y/.34):1;
      // Brick needs the pigment colour separate from contact shade, so
      // its shader computes the same shade at the vertices instead.
      const tint=batch.tint,scale=batch.id==='home-brick'?1:shade;batch.colors.push(scale*(tint?.r??1),scale*(tint?.g??1),scale*(tint?.b??1));
    }
  }
  if(batch.lightZones)batch.lightZones.push(...Array(4).fill(batch.zone(b,points,normal)));
  recordTint(batch,base,4);batch.indices.push(base,base+1,base+2,base,base+2,base+3);
}
// A pitched roof uses only two slope quads and two end triangles.
// Winding is oriented by the intended outward normal before batching.
function polygon(batch,b,points,out,uv){
  const [a,c,d]=points,v=c.map((n,i)=>n-a[i]),w=d.map((n,i)=>n-a[i]);
  let n=[v[1]*w[2]-v[2]*w[1],v[2]*w[0]-v[0]*w[2],v[0]*w[1]-v[1]*w[0]];
  if(n.reduce((sum,x,i)=>sum+x*out[i],0)<0){points=[...points].reverse();n=n.map(x=>-x);}
  const len=Math.hypot(...n);n=n.map(x=>x/len);
  if(points.length===4){quad(batch,b,points,n,uv);return;}
  const base=batch.positions.length/3;
  for(const p of points){const q=transformPoint(b,p[0],p[2]);batch.positions.push(q.x,p[1],q.z);
    batch.normals.push(n[0]*b.right.x+n[2]*b.front.x,n[1],n[0]*b.right.z+n[2]*b.front.z);batch.uv.push(...uv(p));if(batch.colors)batch.colors.push(batch.tint?.r??1,batch.tint?.g??1,batch.tint?.b??1);}
  if(batch.lightZones)batch.lightZones.push(...Array(3).fill(batch.zone(b,points,n)));
  recordTint(batch,base,3,true);batch.indices.push(base,base+1,base+2);
}
// Rectangular beam with arbitrary slope: six quads total. Width follows
// the horizontal cross-axis; depth is perpendicular to the beam and width.
function addBeam(batch,b,p){
  const a=new THREE.Vector3(...p.from),c=new THREE.Vector3(...p.to),axis=c.clone().sub(a).normalize();
  const side=new THREE.Vector3(-axis.z,0,axis.x);if(side.lengthSq()<1e-10)side.set(1,0,0);side.normalize().multiplyScalar(p.width/2);
  const up=new THREE.Vector3().crossVectors(axis,side).normalize().multiplyScalar(p.depth/2);
  const pts=[a,c].flatMap(v=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([s,t])=>v.clone().addScaledVector(side,s).addScaledVector(up,t).toArray()));
  const center=a.clone().add(c).multiplyScalar(.5);
  for(const face of [[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]){
    const points=face.map(i=>pts[i]),out=points.reduce((v,q)=>v.add(new THREE.Vector3(...q)),new THREE.Vector3()).multiplyScalar(.25).sub(center).toArray();
    // Timber grain follows the length of the beam, including diagonal rake
    // boards. End caps use a non-degenerate cross-section projection.
    let uv=([x,y,z])=>[x+z,y];
    if(p.material==='home-wood'){
      const endCap=face.every(i=>i<4)||face.every(i=>i>=4);
      const u=endCap?side.clone().normalize():axis;
      const v=new THREE.Vector3(...out).normalize().cross(u).normalize();
      uv=point=>[point[0]*u.x+point[1]*u.y+point[2]*u.z,point[0]*v.x+point[1]*v.y+point[2]*v.z];
    }
    polygon(batch,b,points,out,uv);
  }
}
// Shingle rows run parallel to the eave. Measure the second coordinate
// up the slope, including the two triangular ends of a hip roof.
function shingleUV([x,y,z],[u,,v]){
  const length=Math.hypot(u-x,v-z),dx=(u-x)/length,dz=(v-z)/length;
  return ([a,h,b])=>[(a-x)*dx+(b-z)*dz,Math.hypot((a-x)*dz-(b-z)*dx,h-y)];
}
// Four pitches meet at a short longitudinal ridge. Offset the underside
// only in height so each fascia joins its neighbour without a gap.
function addHip(batch,b,p){
  const {minX:a,maxX:d,minZ:e,maxZ:g,minY:c,maxY:f}=p;
  const y=c+(p.soffit?0:p.thickness),top=f+(p.soffit?0:p.thickness);
  const corners=[[a,y,e],[d,y,e],[d,y,g],[a,y,g]];
  const run=Math.min((g-e)*.5,(d-a)*.44),z=(e+g)/2;
  const left=[a+run,top,z],right=[d-run,top,z],ridge=[left,right,right,left];
  for(let i=0;i<4;i++){
    const j=(i+1)%4,u=corners[i],v=corners[j];
    polygon(batch,b,ridge[i]===ridge[j]?[u,v,ridge[i]]:[u,v,ridge[j],ridge[i]],
      [0,p.soffit?-1:1,0],p.material==='home-shingles'?shingleUV(u,v):([x,,z])=>i%2?[x,z*.55]:[z,x*.55]);
    if(!p.soffit)polygon(batch,b,[u,v,[v[0],c,v[2]],[u[0],c,u[2]]],
      [u[0]-a+v[0]-d,0,u[2]-e+v[2]-g],([x,y,z])=>[i%2?z:x,y]);
  }
}
// Extrude a quarter of a cylinder at the front right of a modular bay.
// Keep each segment in the adjoining material batch, including the caps.
function addArc(batch,b,p){
  const {minX:x,minY:y,minZ:z,maxY:top}=p,r=p.maxX-x;
  const edge=(i,h)=>[x+r*Math.cos(i*Math.PI/12),h,z+r*Math.sin(i*Math.PI/12)];
  const flat=([a,,c])=>[a,c],side=([a,h,c])=>[Math.atan2(c-z,a-x)*r,h];
  for(let i=0;i<6;i++){
    const a=edge(i,y),d=edge(i+1,y),u=edge(i,top),v=edge(i+1,top);
    polygon(batch,b,[a,d,v,u],[1,0,1],side);
    polygon(batch,b,[[x,top,z],u,v],[0,1,0],flat);
    polygon(batch,b,[[x,y,z],a,d],[0,-1,0],flat);
  }
  for(const i of [0,6])polygon(batch,b,[[x,y,z],edge(i,y),edge(i,top),[x,top,z]],
    i?[-1,0,0]:[0,0,-1],([a,h,c])=>[i?c:a,h]);
}
// Extrude the strip between two paths on a facade. The inner return
// is visible both from the street and from a balcony or stair landing.
function openingStrip(batch,b,p,outer,inner,side){
  const {minZ:a,maxZ:d}=p,uv=([x,y])=>[x,y];
  for(let i=1;i<inner.length;i++){
    const [x,y]=inner[i-1],[u,v]=inner[i];
    for(const z of [a,d])polygon(batch,b,
      [[...outer[i-1],z],[...outer[i],z],[u,v,z],[x,y,z]],[0,0,z===a?-1:1],uv);
    polygon(batch,b,[[x,y,a],[u,v,a],[u,v,d],[x,y,d]],
      [side*(y-v),side*(u-x),0],([s,t,z])=>[Math.abs(v-y)>Math.abs(u-x)?t:s,z]);
  }
}
function addArch(batch,b,p){
  const {minX:a,maxX:d,minY:y,maxY:top,radius,rise}=p;
  const curve=[];
  for(let i=0;i<=6;i++){
    const t=i*Math.PI/12;
    curve.push([radius*(1-Math.cos(t)),y+rise*Math.sin(t)]);
  }
  const edge=[...curve.map(([x,y])=>[a+x,y]),...curve.reverse().map(([x,y])=>[d-x,y])];
  openingStrip(batch,b,p,edge.map(([x])=>[x,top]),edge,-1);
}
// Four-lobed breeze blocks. Only the faces surrounding an opening are
// emitted, so courses share edges and can cast a patterned shadow.
function addScreen(batch,b,p){
  const {minX:a,maxX:d,minY:y,maxY:top,columns,rows}=p;
  const w=(d-a)/columns,h=(top-y)/rows;
  for(let i=0;i<columns;i++)for(let j=0;j<rows;j++){
    const x=a+(i+.5)*w,t=y+(j+.5)*h;
    const ring=(r,s)=>[[-r,-r],[0,-s],[r,-r],[s,0],[r,r],[0,s],[-r,r],[-s,0],[-r,-r]]
      .map(([u,v])=>[x+u*w,t+v*h]);
    openingStrip(batch,b,p,ring(.5,.5),ring(.40,.185),1);
  }
}
// Small planted pots share the neutral exterior surface batch and the
// planter's visibility level. The template supplies outward winding.
function addPlant(batch,b,p){
  const {kind,variant,width,height}=p.plant,x=(p.minX+p.maxX)/2,z=(p.minZ+p.maxZ)/2;
  const position=([u,v,w])=>[x+u*width,p.maxY+v*height,z+w*width];
  const tint=new THREE.Color();
  emitPlant(kind,variant,(a,c,d,color,shade=1)=>{
    batch.tint=tint.copy(color).multiplyScalar(shade);
    polygon(batch,b,[position(a),position(c),position(d)],[0,0,0],([x,y,z])=>[x+z,y]);
  });
}
function addPart(batch,b,p){
  if(p.kind==='loaf'){addLoaf(batch,b,p,polygon);return;}
  if(p.kind==='arc'){addArc(batch,b,p);return;}
  if(p.kind==='arch'){addArch(batch,b,p);return;}
  if(p.kind==='screen'){addScreen(batch,b,p);return;}
  if(p.kind==='hip'){addHip(batch,b,p);return;}
  if(p.kind==='beam'){addBeam(batch,b,p);return;}
  const {minX:a,minY:c,minZ:e,maxX:d,maxY:f,maxZ:g}=p;
  if(p.kind==='gable'||p.kind==='gable-end'){
    const mx=(a+d)/2,mz=(e+g)/2,alongZ=p.axis==='z';
    const lowA=alongZ?[[a,p.lowLeft??c,e],[a,p.lowLeft??c,g]]:[[a,c,e],[d,c,e]];
    const lowB=alongZ?[[d,p.lowRight??c,e],[d,p.lowRight??c,g]]:[[a,c,g],[d,c,g]];
    const peak=p.apex??(p.mono?a:mx);
    const ridge=alongZ?[[peak,f,e],[peak,f,g]]:[[a,f,mz],[d,f,mz]];
    if(p.kind==='gable'){
      if(p.thickness){
        // A weather cap per slope, including the visible fascia.
        // The high side of a mono-pitch has a wall instead of a slope.
        const raise=([x,y,z])=>[x,y+p.thickness,z];
        for(const edge of p.mono?[p.riseRight?lowA:lowB]:[lowA,lowB]){
          const slope=[edge[0],edge[1],ridge[1],ridge[0]];
          if(p.soffit){
            polygon(batch,b,slope,[0,-1,0],([x,,z])=>[x,z]);continue;
          }
          const top=slope.map(raise);
          polygon(batch,b,top,[0,1,0],p.material==='home-shingles'?shingleUV(top[0],top[1]):([x,,z])=>[x,z*.55]);
          for(const i of [0,1])polygon(batch,b,[edge[i],ridge[i],raise(ridge[i]),raise(edge[i])],[0,0,i?1:-1],([x,y])=>[x,y]);
        }
        if(p.soffit)return;
        const sides=[p.mono&&!p.riseRight?ridge:lowA,p.riseRight?ridge:lowB];
        for(const [i,side] of sides.entries())
          polygon(batch,b,[side[0],side[1],raise(side[1]),raise(side[0])],[i?1:-1,0,0],([,y,z])=>[z,y]);
        return;
      }
      const uv=p.homeRoof?([x,,z])=>[alongZ?z:x,((alongZ?(d-a)/2:(g-e)/2)-Math.abs(alongZ?x-mx:z-mz))*Math.hypot(1,(f-c)/(alongZ?(d-a)/2:(g-e)/2))]:([x,,z])=>[x,z];
      for(const edge of [lowA,lowB])polygon(batch,b,[edge[0],edge[1],ridge[1],ridge[0]],[0,1,0],uv);
    }else{
      const i=p.end===1?1:0;
      if(p.mono&&i===0){
        const high=p.riseRight?lowB:lowA;
        polygon(batch,b,[high[0],high[1],ridge[1],ridge[0]],[p.riseRight?1:-1,0,0],([,y,z])=>p.verticalBoards?[y*.62,z*1.3]:[z,y]);
      }
      polygon(batch,b,[lowA[i],lowB[i],ridge[i]],alongZ?[0,0,p.end]:[p.end,0,0],([x,y,z])=>p.verticalBoards?[y*.62,x*1.3]:[alongZ?x:z,y]);
    }
    return;
  }
  const front=[[a,c,g],[d,c,g],[d,f,g],[a,f,g]];
  if(p.kind==='decal'){
    const u=([x,y,z])=>[(x-a)/(d-a),p.face==='top'?(z-e)/(g-e):(y-c)/(f-c)];
    if(p.face==='top')quad(batch,b,[[a,f,g],[d,f,g],[d,f,e],[a,f,e]],[0,1,0],u);
    else if(p.face==='back')quad(batch,b,[[d,c,e],[a,c,e],[a,f,e],[d,f,e]],[0,0,-1],pt=>[1-u(pt)[0],u(pt)[1]]);
    else quad(batch,b,front,[0,0,1],u);
    return;
  }
  if(p.kind==='side-sign'){quad(batch,b,[[d,c,g],[d,c,e],[d,f,e],[d,f,g]],[1,0,0],([,y,z])=>[(g-z)/(g-e),(y-c)/(f-c)]);return;}
  if(p.sign){
    const row=SHOP_SIGNS[p.sign].row;
    quad(batch,b,front,[0,0,1],([x,y])=>[(x-a)/(d-a),1-(row+(f-y)/(f-c))/SIGN_ROWS]);
    return;
  }
  if(p.kind==='sign'){quad(batch,b,front,[0,0,1],([x,y])=>[x-a,y-c]);return;}
  if(p.kind==='top'&&p.slope){polygon(batch,b,[[a,f,g],[d,f,g],[d,c,e],[a,c,e]],[0,1,0],([x,,z])=>[x,z]);return;}
  if(p.kind==='top'){quad(batch,b,[[a,f,g],[d,f,g],[d,f,e],[a,f,e]],[0,1,0],([x,,z])=>[x,z]);return;}
  // The neutral wood texture runs along U. On each flat face orient its
  // grain along the longer dimension: vertical jambs/mullions, horizontal
  // header/sill boards. All other surfaces retain their previous metre UV.
  const wood=p.material==='home-wood',xy=([x,y])=>p.verticalBoards?[y*.62,x*1.3]:wood&&f-c>d-a?[y,x]:[x,y],zy=([,y,z])=>p.verticalBoards?[y*.62,z*1.3]:wood&&f-c>g-e?[y,z]:[z,y],xz=([x,,z])=>wood&&g-e>d-a?[z,x]:[x,z];
  quad(batch,b,front,[0,0,1],xy);
  quad(batch,b,[[d,c,e],[a,c,e],[a,f,e],[d,f,e]],[0,0,-1],xy);
  // Retain independent kitchen/dining zones where a shop has multiple
  // rooms. Only split actual shell spans at authored room boundaries.
  function zSpans(z0,z1){
    const cuts=b.kind==='shop'&&b.rooms?.length>1?
      [...new Set(b.rooms.flatMap(r=>[r.minZ,r.maxZ]).filter(z=>z>z0&&z<z1))].sort((a,b)=>a-b):[];
    const zs=[z0,...cuts,z1];return zs.slice(1).map((z,i)=>[zs[i],z]);
  }
  for(const [z0,z1] of zSpans(e,g)){
    quad(batch,b,[[d,c,z1],[d,c,z0],[d,f,z0],[d,f,z1]],[1,0,0],zy);
    quad(batch,b,[[a,c,z0],[a,c,z1],[a,f,z1],[a,f,z0]],[-1,0,0],zy);
  }
  function horizontal(y,sign,split){
    const r=split&&b.kind==='shop'&&shopInteriorBounds(b);
    const rectangles=r?[[a,r.minX,e,g],[r.maxX,d,e,g],[r.minX,r.maxX,e,r.minZ],[r.minX,r.maxX,r.maxZ,g],[r.minX,r.maxX,r.minZ,r.maxZ]]:[[a,d,e,g]];
    for(const [x0,x1,start,end] of rectangles)if(x1>x0&&end>start)for(const [z0,z1] of zSpans(start,end)){
      const points=sign>0?[[x0,y,z1],[x1,y,z1],[x1,y,z0],[x0,y,z0]]:[[x0,y,z0],[x1,y,z0],[x1,y,z1],[x0,y,z1]];
      quad(batch,b,points,[0,sign,0],xz);
    }
  }
  if(!p.topFinishRole)horizontal(f,1,p.id==='floor');
  horizontal(c,-1,p.id==='roof-slab');
}
export function makeBuildingView(buildings,onStatus=()=>{},atlasLoader=loadAtlas,options={}){
  const group=new THREE.Group(),batches=new Map(),materials=new Map(),roofs=[],upperFloor=[],homeMeshes=[],furnitureBatches=new Map(),furnitureInstances=new Map(),tintMeshes=[],tintInstances=[],baseColors=new Map();
  const lighting=makeLightingView(buildings,{...options});
  let disposed=false,visibleLevel=Infinity;
  function material(id){
    if(!materials.has(id)){
      const m=id==='furniture-enamel'?new THREE.MeshStandardMaterial({color:0xffffff,roughness:.38,metalness:0}):isHomeMaterial(id)?new THREE.MeshStandardMaterial({color:HOME_COLORS[id],roughness:id==='home-gutter'?.64:.89,metalness:id==='home-gutter'?.12:0,vertexColors:true}):isInteriorMaterial(id)?new THREE.MeshLambertMaterial({color:INTERIOR_SURFACES[id].color,vertexColors:true}):new THREE.MeshLambertMaterial({color:BUILDING_MATERIALS[id]??FURNITURE_MATERIALS[id]});
      m.name=id;
      // Analytic siding lines fade at distance; no individual planks/texture.
      if(id==='house-siding'){
        m.onBeforeCompile=shader=>{
          shader.vertexShader='varying float sidingHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsidingHeight = position.y;');
          shader.fragmentShader='varying float sidingHeight;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat board = sidingHeight / 0.18; float footprint = fwidth(board); float seam = 1.0-smoothstep(0.02,0.08+footprint,abs(fract(board+0.5)-0.5)); diffuseColor.rgb *= 1.0-0.16*seam*(1.0-smoothstep(0.1,0.7,footprint));');
        };
        m.customProgramCacheKey=()=> 'house-siding-v1';
      }
      materials.set(id,m);baseColors.set(id,m.color.getHex());
    }
    return materials.get(id);
  }
  function geometry(batch){
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(batch.positions,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(batch.normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(batch.uv,2));if(batch.colors)g.setAttribute('color',new THREE.Float32BufferAttribute(batch.colors,3));if(batch.lightZones)g.setAttribute('lightZone',new THREE.Float32BufferAttribute(batch.lightZones,1));g.setIndex(batch.indices);
    g.computeBoundingSphere();return g;
  }
  const identity={origin:{x:0,z:0},right:{x:1,z:0},front:{x:0,z:1}};
  for(const b of buildings){
    const region=Math.floor(b.origin.x/REGION)+':'+Math.floor(b.origin.z/REGION);
    function batchFor(p){
      const key=region+':'+p.material+':'+Number(!!p.roof);
      if(!batches.has(key))batches.set(key,{id:p.material,roof:!!p.roof,lightZones:[],positions:[],normals:[],uv:[],layers:[],...(isHomeMaterial(p.material)||isInteriorMaterial(p.material)?{colors:[]}:{})});
      const batch=batches.get(key);
      // Keep one draw per material and region. Upper-floor indices come
      // last so a cutaway can shorten the draw without uploading a mesh.
      batch.indices=floorIndices(batch.layers,p.roof?0:p.level);
      // Different finish colours share the same surface/region batch.
      batch.zone=(b,points,normal)=>lighting.faceZone(b,p,points,normal);
      batch.tint=p.tint===undefined?null:new THREE.Color(p.tint);batch.finish=p.finish;batch.tintHex=p.tint;
      return batch;
    }
    const emit=(p,points,normal,uv)=>quad(batchFor(p),b,points,normal,uv);
    for(const p of homeAppearance(b)){
      if(p.material==='glass')continue;
      if(!emitHomeInteriorFaces(b,p,emit))addPart(batchFor(p),b,p);
      if(p.plant)addPlant(batchFor({id:p.id,material:'home-stone',level:p.level}),b,p);
    }
    emitHomeCeiling(b,emit);
    for(const f of b.furniture??[]){
      const perMaterial=new Map();
      for(const p of f.parts){
        const finish=FURNITURE_FINISHES[f.appearance?.[p.material]];
        // Keep roles distinct when they use the same texture (e.g. pillow
        // and sheet). Group by surface, not tint, so one instanced draw
        // can show every colour of that surface.
        const surface=finish?.surface??p.material;
        const key=region+':'+f.model+':'+p.material+':'+surface;
        if(!perMaterial.has(key))perMaterial.set(key,{surface,role:p.material,finish,parts:[]});
        perMaterial.get(key).parts.push(finish?{...p,material:surface}:p);
      }
      for(const [key,{surface,role,finish,parts}] of perMaterial){
        if(!furnitureBatches.has(key)){
          const batch={id:surface,role,positions:[],normals:[],uv:[],indices:[],items:[],...(isHomeMaterial(surface)||isInteriorMaterial(surface)?{colors:[]}:{})};
          for(const p of parts)addPart(batch,identity,p);
          furnitureBatches.set(key,batch);
        }
        furnitureBatches.get(key).items.push({f,tint:finish?.color,finishId:f.appearance?.[role],zone:lighting.zoneAt(b,(f.origin.x-b.origin.x)*b.right.x+(f.origin.z-b.origin.z)*b.right.z,(f.origin.x-b.origin.x)*b.front.x+(f.origin.z-b.origin.z)*b.front.z,f.level)});
      }
    }
  }
  for(const batch of batches.values()){
    const {indices,counts}=mergeFloorIndices(batch.layers);batch.indices=indices;
    const mesh=new THREE.Mesh(geometry(batch),material(batch.id));group.add(mesh);
    if(counts){mesh.userData.floorCounts=counts;upperFloor.push(mesh);}
    if(batch.tintRuns?.length)tintMeshes.push({mesh,runs:batch.tintRuns});
    if(batch.roof)roofs.push(mesh);
    if(isHomeMaterial(batch.id)){homeMeshes.push(mesh);mesh.userData.homeExterior=true;}
    if(isInteriorMaterial(batch.id))mesh.userData.homeInterior=true;
  }
  // Furniture has separate instance transforms and a stable ID index. The
  // same catalogue can be reused on every lot and eventually updated by the
  // authoritative movable-object state instead of rebuilding the shell.
  const matrix=new THREE.Matrix4(),instanceTint=new THREE.Color();
  for(const batch of furnitureBatches.values()){
    const mesh=new THREE.InstancedMesh(geometry(batch),material(batch.id),batch.items.length);
    const counts=floorCounts(batch.items,item=>item.f.level);
    if(counts){
      batch.items.sort((a,b)=>(a.f.level??0)-(b.f.level??0));
      mesh.userData.floorCounts=counts;upperFloor.push(mesh);
    }
    mesh.geometry.setAttribute('lightZone',new THREE.InstancedBufferAttribute(Float32Array.from(batch.items,i=>i.zone),1));
    batch.items.forEach(({f,tint},i)=>{
      matrix.set(f.right.x,0,f.front.x,f.origin.x,0,1,0,(f.level??0)*STOREY_HEIGHT,f.right.z,0,f.front.z,f.origin.z,0,0,0,1);
      mesh.setMatrixAt(i,matrix);
      if(tint!==undefined)mesh.setColorAt(i,instanceTint.setHex(tint));
      if(!furnitureInstances.has(f.id))furnitureInstances.set(f.id,[]);
      furnitureInstances.get(f.id).push({mesh,index:i});
    });
    mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor){mesh.instanceColor.needsUpdate=true;mesh.userData.furnitureFinish=true;mesh.userData.finishRole=batch.role;tintInstances.push({mesh,items:batch.items.map(({tint,finishId})=>({tint,finishId}))});}mesh.computeBoundingSphere();group.add(mesh);
  }
  const opaque=group.children.slice(),windows=makeWindowView(buildings,{onStatus:options.onCurtainStatus,loader:options.curtainLoader,regionSize:REGION,themeManaged:options.themeManaged});
  const doors=makeDoorView(buildings,lighting,windows);
  group.add(doors.group);
  const solid=[...opaque,...doors.meshes],doorBlockers=[...opaque,...windows.meshes];
  if(windows.meshes.length)group.add(...windows.meshes);
  lighting.attach(windows);group.add(lighting.group);for(const m of materials.values())lighting.decorate(m);
  const contact=makeContactShading(buildings,options);group.add(contact.group);
  group.position.y=options.baseY??0;group.updateMatrixWorld(true);
  if(!options.themeManaged&&buildings.length)atlasLoader().then(atlas=>{
    if(disposed)return;for(const [id,m] of materials)if(textured.has(id)){lighting.unwrap(m);buildingMaterial(m,atlas,id);lighting.decorate(m);}onStatus('loaded');
  }).catch(e=>{if(!disposed)onStatus('Building texture fallback: '+e.message);});
  if(!options.themeManaged&&HOME_TEXTURE_IDS.some(id=>materials.has(id)))(options.homeAtlasLoader??loadHomeAtlas)().then(atlas=>{
    if(disposed)return;for(const id of HOME_TEXTURE_IDS)if(materials.has(id)){const m=materials.get(id);lighting.unwrap(m);homeAtlasMaterial(m,atlas,id);lighting.decorate(m);}options.onHomeStatus?.('loaded');
  }).catch(e=>{if(!disposed)options.onHomeStatus?.('Home material fallback: '+e.message);});
  if(!options.themeManaged&&Object.keys(INTERIOR_SURFACES).some(id=>materials.has(id)))(options.interiorAtlasLoader??loadInteriorAtlas)().then(atlas=>{
    if(disposed)return;for(const id of Object.keys(INTERIOR_SURFACES))if(materials.has(id)){const m=materials.get(id);lighting.unwrap(m);interiorAtlasMaterial(m,atlas,id);lighting.decorate(m);}options.onInteriorStatus?.('loaded');
  }).catch(e=>{if(!disposed)options.onInteriorStatus?.('Interior material fallback: '+e.message);});
  // Reuse existing attributes and instance transforms. Tint ranges carry
  // stable finish IDs; never infer a finish from a shaded RGB value.
  function applyVisualTheme(pack){
    if(disposed)return;
    const theme=pack.theme,color=new THREE.Color();
    for(const [id,m] of materials){
      lighting.unwrap(m);
      if(textured.has(id))buildingMaterial(m,pack.buildings,id);
      else if(HOME_TEXTURE_IDS.includes(id))homeAtlasMaterial(m,pack.homes,id);
      else if(isInteriorMaterial(id))interiorAtlasMaterial(m,pack.interiors,id);
      else m.color.setHex(theme.materialColors[id]??baseColors.get(id));
      lighting.decorate(m);
    }
    for(const {mesh,runs} of tintMeshes){
      const {position,normal,color:attribute}=mesh.geometry.attributes;
      for(const r of runs){
        color.setHex(themeTint(theme,r.finish,r.base));
        for(let i=r.start;i<r.start+r.count;i++){
          const ny=normal.getY(i),y=position.getY(i);
          const shade=r.flat||mesh.material.name==='home-brick'?1:ny<-.3?.76:Math.abs(ny)<.3?.86+.14*Math.min(1,y/.34):1;
          attribute.setXYZ(i,color.r*shade,color.g*shade,color.b*shade);
        }
      }
      attribute.needsUpdate=true;
    }
    for(const {mesh,items} of tintInstances){
      items.forEach(({tint,finishId},i)=>{if(tint!==undefined)mesh.setColorAt(i,color.setHex(themeTint(theme,finishId,tint)));});
      mesh.instanceColor.needsUpdate=true;
    }
    windows.applyVisualTheme(pack);
    onStatus('loaded');options.onHomeStatus?.('loaded');options.onInteriorStatus?.('loaded');
  }
  function realShadows(enabled){doors.shadows(enabled);for(const m of [...opaque,...windows.meshes]){m.castShadow=m.receiveShadow=enabled;m.material.shadowSide=THREE.DoubleSide;}}
  function homeShadows(enabled){doors.shadows(enabled);for(const mesh of homeMeshes)mesh.castShadow=mesh.receiveShadow=enabled;}
  function hideRoofs(hidden){for(const roof of roofs)roof.visible=!hidden;lighting.hideRoofs(hidden);}
  function showStoreysThrough(level){
    visibleLevel=level;
    for(const mesh of upperFloor)showThrough(mesh,level);
    doors.showStoreysThrough(level);windows.showStoreysThrough(level);lighting.showStoreysThrough(level);contact.showStoreysThrough(level);
  }
  function hideUpperFloor(hidden){showStoreysThrough(hidden?0:Infinity);}
  function night(enabled){lighting.dayNight(enabled);}
  function dispose(){disposed=true;for(const m of opaque){m.geometry.dispose();if(m.isInstancedMesh)m.dispose();}for(const m of materials.values())m.dispose();doors.dispose();windows.dispose();lighting.dispose();contact.dispose();group.removeFromParent();}
  return {group,roofs,get upperFloorHidden(){return visibleLevel===0;},get visibleLevel(){return visibleLevel;},showStoreysThrough,furnitureInstances,windows,doors,lighting,hideRoofs,hideUpperFloor,homeShadows,realShadows,night,dispose,applyVisualTheme,
    setContactShading:contact.setStrength,contactStats:contact.stats,updateContactVisibility:contact.updateVisibility,
    pickDoor:(ray,walking,level)=>doors.pick(ray,doorBlockers,walking,level),
    pickWindow:ray=>windows.pick(ray,solid),setCurtain:(id,closed)=>{if(windows.set(id,closed))lighting.curtain(id,closed);},applyCurtainSnapshot:ids=>{windows.snapshot(ids);lighting.curtainSnapshot(ids);},pickSwitch:ray=>lighting.pick(ray,solid),setLight:lighting.set,applyLightSnapshot:lighting.snapshot};
}
