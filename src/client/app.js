import * as THREE from 'three';
import {OrbitControls} from '/vendor/OrbitControls.js';
import {decodeSnapshot,HEADER,STRIDE} from '/protocol.js';
import {makeSolarControls,timeLabel} from '/solar-cycle.js';
import {makeSky} from '/sky.js';
import {makeEnvironmentControls} from '/environment-controls.js';
import {makeGpuTimer} from '/gpu-timer.js';
import {makeSunShadow} from '/sun-shadow.js';
import {makeActorShadows,trackShadowPasses} from '/shadow-passes.js';
import {makeShadowGeometry} from '/shadow-geometry.js';
import {makeStreetView} from '/street-view.js';
import {makeElevatorView} from '/elevator-view.js';
import {makeBuildingView} from '/building-view.js';
import {SEAT_HEIGHT} from '/shared/furniture.js';
import {STOREY_HEIGHT} from '/shared/storeys.js';
import {DOOR_REACH} from '/shared/doors.js';
import {makeLocalLights,supportsLightQuality,supportedLightQuality,LIGHT_QUALITY} from '/local-lights.js';
import {createRenderLoop,resizeRenderBuffer} from '/render-loop.js';
import {makeVehicleView} from '/vehicle-view.js';
import {makeHeadlights} from '/headlights.js';
import {makeVehicleLightControls} from '/vehicle-light-controls.js';
import {createTrafficInspector} from '/traffic-inspector.js';
import {createResidentInspector,mealStatsRow} from '/resident-inspector.js';
import {createReplayExport} from '/replay-export.js';
import {activityText} from '/all-sims.js';
import {createTextureCache} from '/theme-loader.js';
import {BUILDING_CATALOG} from '/shared/buildings.js';
import {HOME_FINISHES} from '/shared/home-finishes.js';
import {coveringLabel} from '/shared/windows.js';
import {makeBuildingControls} from '/building-controls.js';
import {createWalkSpace,createWalkCamera,createWalkMouseLook} from '/walk-camera.js';
import {LAMP_BASE_RADIUS} from '/shared/streets.js';
import {BUILDING_BASE_Y,SURFACE_HEIGHT} from '/shared/surface-relief.js';
import {createSimFollower} from '/sim-follow.js';

const $=id=>document.getElementById(id), fmt=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—';
const vehicleLightControls=makeVehicleLightControls();
let renderer,controls,grid,ground,obstacles=new THREE.Group(),mesh,world,config,meta,serverStats,transport;
let socket,reconnectTimer,lastSequence=0,lastTick=0,lastArrival=0,interval=33.33,offset=null,bestRtt=Infinity;
let count=0,haveFrame=false,dirty=true,markerScale=3,interpolation=true,drawAt=0;
const current=new Float32Array(10000*3),previous=new Float32Array(10000*3),ids=new Uint32Array(10000);
const sitting=new Uint8Array(10000),seatBlend=new Float32Array(10000),seatCompression=.46;
const surfaceBase=new Float32Array(10000),currentHeight=new Float32Array(10000),previousHeight=new Float32Array(10000);
let elevators=null,streetView=null,vehicleView=null,buildingView=null,curtainSequence=0,lightSequence=0,curtainMessageTimer;
const groundHeight=(x,z)=>streetView?.relief.heightAt(x,z)??0;
const buildingControls=makeBuildingControls($,()=>fleetSettings());
let homeDesignCounts=[],shopDesignCounts=[],homeView='front',shopView='front';
function decorateLighting(){
  daylight.decorate(scene);
  headlights.decorate(streetView,buildingView,vehicleView,mesh);
}
function applyVisualTheme(pack){
  headlights.unwrap();
  streetView?.applyVisualTheme(pack);buildingView?.applyVisualTheme(pack);decorateLighting();
}
const themes=createTextureCache({install:applyVisualTheme,onError:message=>{
  $('themeStatus').textContent='Some textures are unavailable · '+message;
}});
const radiusControl=$('instantLightRadius'),radiusKey='aisland.instantLightRadius';
try{
  const saved=localStorage.getItem(radiusKey),metres=Number(saved);
  if(saved?.trim()&&Number.isInteger(metres)&&metres>=Number(radiusControl.min)&&metres<=Number(radiusControl.max))radiusControl.value=String(metres);
}catch{}
let instantLightRadius;
function readLightRadius(){
  instantLightRadius=radiusControl.valueAsNumber;
  const label=instantLightRadius+' m';
  $('instantLightRadiusValue').value=label;
  radiusControl.setAttribute('aria-valuetext',label);
}
readLightRadius();
radiusControl.oninput=readLightRadius;
radiusControl.onchange=()=>{try{localStorage.setItem(radiusKey,radiusControl.value);}catch{}};

const scene=new THREE.Scene();scene.background=new THREE.Color(0x324750);
const localLights=makeLocalLights(),lightFocus=new THREE.Vector3();scene.add(localLights.group);
let realShadowActive=false,lastSourceKey='',shadowPasses,actorShadows=null,staticShadows=null;
const skyLight=new THREE.HemisphereLight(0xe4f3f9,0x748177,2.0);scene.add(skyLight);
const sun=new THREE.DirectionalLight(0xfff2dc,2.1);sun.position.set(100,200,100);scene.add(sun,sun.target,obstacles);
const daylight=makeSunShadow(sun),solar=makeSolarControls(),sky=makeSky();
let gpuTimer,environmentChanged=false;
const environment=makeEnvironmentControls(({weathering,contact,haze,clouds})=>{
  streetView?.setWeathering(weathering);
  buildingView?.setContactShading(contact);
  vehicleView?.setContactShading(contact);
  sky.setAtmosphere({haze,clouds});
  gpuTimer?.clear();environmentChanged=true;
});
function environmentStats(){
  return {enabled:environment.settings.enabled,weathering:streetView.weatheringStats(),
    buildings:buildingView?.contactStats()??null,vehicles:vehicleView?.contactStats()??null,
    atmosphere:sky.atmosphereStats()};
}
const headlights=makeHeadlights();
const vehicleLightStats=()=>headlights.stats(vehicleLightControls.settings);
scene.add(sky.group);
let sunlight=solar.sample(performance.now());
let shadowDirty=true,shadowActive=false;
const camera=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,.2,10000);
camera.position.set(350,450,500);
const geometry=new THREE.CapsuleGeometry(.35,1.0,4,6);
const material=new THREE.MeshLambertMaterial({color:0xffffff});
let walk=null,walkSpace=null,walkDrag=null;
const orbitNear=camera.near;
const matrix=new THREE.Matrix4(),color=new THREE.Color(),forward=new THREE.Vector3(),right=new THREE.Vector3();
function initRenderer(){
  const target=controls?.target.clone()||new THREE.Vector3();
  headlights.resetGPU();gpuTimer?.clear();
  if(controls)controls.dispose();
  if(renderer){renderer.domElement.removeEventListener('webglcontextrestored',initRenderer);shadowPasses.dispose();sun.shadow.map?.dispose();sun.shadow.map=null;renderer.dispose();renderer.domElement.remove();}
  renderer=new THREE.WebGLRenderer({antialias:$('aa').checked,powerPreference:'high-performance'});
  // Three replaces its shadow manager when the context is restored. Reuse
  // the AA rebuild path so no cached depth or partial uploads survive.
  renderer.domElement.addEventListener('webglcontextrestored',initRenderer,{once:true});
  gpuTimer=makeGpuTimer(renderer.getContext());
  shadowPasses=trackShadowPasses(renderer);shadowPasses.bind(actorShadows,staticShadows);
  streetView?.groundLights.resetGPU();
  // The larger pool requires more fragment samplers and shadow varyings.
  // Prefer 16 slots when supported; keep eight for comparison.
  const q=$('lightQuality'),caps=renderer.capabilities;
  for(const option of q.options)option.disabled=!supportsLightQuality(option.value,caps);
  q.value=supportedLightQuality(q.value,caps);
  const max=LIGHT_QUALITY.high16;
  const available=supportsLightQuality('high16',caps);
  $('lightQualityStatus').textContent=available?'16-slot high quality available.':'16-slot unavailable: needs '+max.minTextures+' texture units / '+max.minVaryings+' varying vectors.';
  $('lightQualityStatus').textContent+=' GPU: '+caps.maxTextures+' texture units / '+caps.maxVaryings+' varying vectors.';
  renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;renderer.toneMapping=streetView?THREE.ACESFilmicToneMapping:THREE.NoToneMapping;renderer.toneMappingExposure=1;shadowDirty=true;shadowActive=false;sun.castShadow=false;realShadowActive=false;lastSourceKey='';localLights.configure(streetView?$('lightQuality').value:'distant');buildingView?.realShadows(false);
  streetView?.setCoverage(localLights.coverage);buildingView?.lighting.setCoverage(localLights.coverage);
  resizeRenderBuffer(renderer,innerWidth,innerHeight,devicePixelRatio);
  $('viewport').append(renderer.domElement);
  controls=new OrbitControls(camera,renderer.domElement);
  controls.target.copy(target);controls.enableDamping=true;controls.dampingFactor=.15;
  controls.minDistance=4;controls.maxDistance=7000;controls.maxPolarAngle=Math.PI*.48;
  controls.enabled=!walk;if(!walk)controls.update();else applyWalkPose();
}
try{initRenderer();}catch(e){$('connection').textContent='WebGL unavailable: '+e.message;throw e;}
mesh=new THREE.InstancedMesh(geometry,material,10000);mesh.count=0;
mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;scene.add(mesh);
const residentRing=new THREE.Mesh(new THREE.RingGeometry(.43,.53,24),new THREE.MeshBasicMaterial({color:0xffed63,side:THREE.DoubleSide}));
residentRing.rotation.x=-Math.PI/2;residentRing.visible=false;scene.add(residentRing);
let residentSlot=-1;
const follower=createSimFollower(id=>{
  $('stopFollowing').hidden=!id;$('stopFollowing').textContent=id?'Stop following #'+id:'Stop following';
  residentInspector.syncFollow();dirty=true;
});
$('stopFollowing').onclick=()=>follower.stop();
const orbitHelp='Drag orbit · Right-drag pan · Scroll zoom · WASD move · Q/E elevation · Click a door, window, switch or lamp';
const mouseLook=createWalkMouseLook(document,$('viewport'),{
  onChange:()=>{keys.clear();walkDrag=null;clickStart=null;syncWalkUI();},
  onLook:(dx,dy)=>{if(walk){walk.look(dx,dy);applyWalkPose();}}
});
const walkHelp=()=>mouseLook.locked()?'WASD walk · Shift run · Mouse look · Click home doors within '+DOOR_REACH+' m, windows, switches or lamps · Esc free cursor · F orbit':
  mouseLook.mode()==='fallback'?'WASD walk · Shift run · Drag to look (capture unavailable) · F orbit':
  'WASD walk · Shift run · Click scene to capture mouse · F orbit';
function applyWalkPose(){
  const p=walk.pose();
  camera.position.set(p.x,p.y,p.z);
  camera.lookAt(p.x+p.dx,p.y+p.dy,p.z+p.dz);
  controls.target.set(p.x+p.dx*6,groundHeight(p.x,p.z),p.z+p.dz*6);
}
function syncWalkUI(){
  $('firstPerson').textContent=walk?'Orbit view':'First person';
  $('firstPerson').setAttribute('aria-pressed',String(!!walk));
  $('cameraHelp').textContent=walk?walkHelp():orbitHelp;
  $('walkAim').hidden=!walk||!mouseLook.locked();
}
function leaveWalk(){
  if(!walk)return;
  const p=walk.pose(),h=Math.hypot(p.dx,p.dz)||1;
  walk=null;mouseLook.release();walkDrag=null;clickStart=null;keys.clear();camera.near=orbitNear;camera.updateProjectionMatrix();
  controls.enabled=true;const base=groundHeight(p.x,p.z);controls.target.set(p.x,base,p.z);
  camera.position.set(p.x-7*p.dx/h,base+6,p.z-7*p.dz/h);controls.update();syncWalkUI();
}
function toggleWalk(){
  if(walk){leaveWalk();return;}
  if(!world)return;
  follower.stop();keys.clear();
  if(!walkSpace){
    const c=streetView?.compiled,rectangles=[...world.obstacles,...(c?.buildings??[]).flatMap(b=>b.walls)];
    for(const p of c?.lamps??[])rectangles.push({minX:p.x-LAMP_BASE_RADIUS,maxX:p.x+LAMP_BASE_RADIUS,minZ:p.z-LAMP_BASE_RADIUS,maxZ:p.z+LAMP_BASE_RADIUS});
    walkSpace=createWalkSpace(world.bounds,rectangles,undefined,buildingView?.doors,c?.buildings,elevators);
  }
  const inspectionLevel=buildingView?.visibleLevel;
  if($('hideRoofs').checked)setRoofVisibility(false);
  camera.getWorldDirection(forward);
  walk=createWalkCamera(walkSpace,camera.position,forward,(x,z)=>walkSpace.elevation?SURFACE_HEIGHT.floor:groundHeight(x,z),inspectionLevel);
  if(!walk){curtainMessage('No clear ground nearby. Move the orbit camera and try again.');return;}
  controls.enabled=false;camera.near=.08;camera.updateProjectionMatrix();applyWalkPose();syncWalkUI();mouseLook.capture();
}
$('firstPerson').onclick=()=>{$('firstPerson').blur();toggleWalk();};

function simSlot(id){
  if(residentSlot>=0&&residentSlot<count&&ids[residentSlot]===id)return residentSlot;
  residentSlot=ids.subarray(0,count).indexOf(id);return residentSlot;
}
function fit(){
  leaveWalk();follower.stop();if(!world)return;
  const b=world.bounds;
  controls.target.set((b.minX+b.maxX)/2,0,(b.minZ+b.maxZ)/2);
  const vfov=THREE.MathUtils.degToRad(camera.fov),hfov=2*Math.atan(Math.tan(vfov/2)*camera.aspect);
  const distance=Math.hypot(b.maxX-b.minX,b.maxZ-b.minZ)*.51/Math.sin(Math.min(vfov,hfov)/2);
  camera.position.copy(controls.target).add(new THREE.Vector3(.48,.75,.70).normalize().multiplyScalar(distance));
  controls.update();
}
function streetClose(){
  leaveWalk();follower.stop();if(!streetView)return;
  const n=world.streets.nodes.reduce((a,b)=>Math.hypot(b.x,b.z)<Math.hypot(a.x,a.z)?b:a);
  controls.target.set(n.x,0,n.z);camera.position.set(n.x+34,26,n.z+40);controls.update();
}
function junctionClose(terminal){
  leaveWalk();follower.stop();const c=streetView?.compiled;if(!c)return;
  const candidates=c.vehicle.junctions.filter(j=>j.generic&&j.terminal===terminal&&(terminal||j.turns.length>=6));
  const score=j=>{const headings=world.streets.nodes.find(n=>n.id===j.id)?.headings??[];return Math.max(0,...headings.map(a=>Math.abs(Math.sin(2*a))));};
  if(!terminal)candidates.sort((a,b)=>score(b)-score(a));
  const j=candidates[0];if(!j)return;
  controls.target.set(j.x,0,j.z);camera.position.set(j.x+45,44,j.z+48);controls.update();
}
function bendClose(){
  leaveWalk();follower.stop();const c=streetView?.compiled;if(!c)return;
  const candidates=c.ribbons.filter(r=>r.kind==='continuation'&&r.curved);
  const r=candidates.sort((a,b)=>Math.hypot(a.samples[0].x,a.samples[0].z)-Math.hypot(b.samples[0].x,b.samples[0].z))[0];if(!r)return;
  const p=r.samples[Math.floor(r.samples.length/2)];
  controls.target.set(p.x,0,p.z);camera.position.set(p.x+p.dx*22-p.dz*18,30,p.z+p.dz*22+p.dx*18);controls.update();
}
function curveClose(){
  leaveWalk();follower.stop();const l=streetView?.compiled.lanes.find(l=>l.motion);if(!l)return;
  const p=l.motion.poses[Math.floor(l.motion.poses.length/2)];
  controls.target.set(p.x,0,p.z);camera.position.set(p.x+p.dx*42-p.dz*30,48,p.z+p.dz*42+p.dx*30);controls.update();
}
// Keep all the inspection views on the same instance of a design.
function selectedBuilding(kind){
  if(kind==='home')return buildingControls.current().home;
  const candidates=streetView?.compiled.buildings.filter(b=>b.kind===kind&&b.recipe===$('shopStyle').value);
  if(!candidates?.length)return;
  return candidates.reduce((a,b)=>Math.hypot(b.origin.x,b.origin.z)<Math.hypot(a.origin.x,a.origin.z)?b:a);
}
function selectHomeDesign(){
  buildingControls.selectDesign(streetView?.compiled.buildings??[]);
  homeView='front';
  updateHomeViews();
}
function updateHomeViews(){
  const {home:b,index,count}=buildingControls.current(),floors=BUILDING_CATALOG[b?.recipe]?.storeys??1;
  const finish=HOME_FINISHES[b?.appearance?.roles.cladding];
  $('homeFinishRow').hidden=!finish;
  $('nextHome').hidden=count<2;
  if(finish){
    const trim=b.appearance.roles;
    const label=b.exterior==='arched-stucco'?'Ivory stucco · Terracotta':
      b.exterior==='maritime-tile'?'Ivory · Porcelain blue & copper':
      b.exterior==='coastal-stucco'?'Ivory stucco · '+[trim.accent,trim.entry].map(id=>id.replaceAll('-',' ')).join(' / '):
      finish.surface==='home-siding-photo'?(finish.horizontal?'Horizontal siding':'Vertical siding'):
      finish.surface==='home-ashlar'?'Limestone & walnut':finish.surface==='home-brick'?'Brick':finish.surface==='home-wood'?'Wood':'Render';
    $('homeFinish').textContent=(index+1)+' / '+count+' · '+label;
  }
  // Retain the familiar single-click cutaways on small homes. Taller
  // buildings get a bounded selector, including every intermediate level.
  $('homeFloorRow').hidden=floors<=4;
  if(floors>4){
    const select=$('homeFloor');
    select.replaceChildren(new Option('Front view',''));
    for(let i=0;i<floors;i++)select.add(new Option(i?'Floor '+(i+1):'Ground floor',String(i)));
  }
  $('homeUpper').hidden=floors<2||floors>4;
  $('homeUpper').textContent=floors>3?'Second floor':floors===3?'Middle floor':'Upper floor';
  $('homeThird').hidden=floors!==4;
  $('homeTop').hidden=floors<3;
  $('homeBackyard').hidden=!b?.yard;
  $('homeInterior').textContent=floors>1?'Ground floor':'Home interior';
}
function setRoofVisibility(hidden,level=0){
  $('hideRoofs').checked=hidden;
  $('homeFloor').value='';
  buildingView?.hideRoofs(hidden);
  buildingView?.showStoreysThrough(hidden?level:Infinity);dirty=true;
  shadowDirty=true;localLights.invalidate();
}
function buildingClose(kind,view='front'){
  const b=selectedBuilding(kind);if(!b||(view==='yard'&&!b.yard))return;
  leaveWalk();follower.stop();
  const level=Number.isInteger(view)?view:view==='top'?b.storeys-1:view==='third'?2:view==='upper'?1:0;
  const interior=level>0||view==='interior'||view===0;
  if(kind==='home')homeView=view;
  else shopView=view;
  const {width,depth,height:roofHeight,fit}=BUILDING_CATALOG[b.recipe];
  const {x,z}=b.origin, f=b.front, r=b.right;
  setRoofVisibility(interior,level);
  if(kind==='home'&&b.storeys>4&&interior)$('homeFloor').value=String(level);
  if(view==='yard'){
    // Look over the rear fence, with the house beyond the lawn.
    const {center:c,width:w,depth:d}=b.yard;
    const distance=Math.max(6.6,d*1.05,w*.97/Math.min(1.4,camera.aspect));
    controls.target.set(c.x+f.x*d*.12,1.2,c.z+f.z*d*.12);
    camera.position.set(c.x-distance*(f.x+.28*r.x),1.2+distance*1.26,c.z-distance*(f.z+.28*r.z));
  }else if(interior){
    // Keep the street at the bottom of the roof-free plan, with a
    // little extra space above the rear wall for the status bar.
    const balcony=b.balconyDoors?.length?(fit?.projection??0):0;
    const height=Math.max(depth+balcony,width/camera.aspect)*1.38+1.9;
    const base=level*STOREY_HEIGHT;
    const centre=depth*.56-balcony/2;
    controls.target.set(x-f.x*centre,base+.5,z-f.z*centre);
    // First person starts under the camera. Keep it over the inspected
    // slab even when a narrow viewport raises the orbit camera.
    const tilt=Math.min(height*.17,centre-1.5);
    camera.position.set(controls.target.x+f.x*tilt,base+height,controls.target.z+f.z*tilt);
  }else if(b.storeys>4){
    // Back away along the street. Moving straight back puts the camera
    // behind a balcony on the opposite side.
    const distance=24.5,offset=roofHeight*1.08;
    controls.target.set(x-f.x*depth*.24,roofHeight*.55,z-f.z*depth*.24);
    camera.position.set(x+distance*f.x+offset*r.x,roofHeight*.71,z+distance*f.z+offset*r.z);
  }else if(b.driveThrough){
    // Show the building and both private driveways together.
    const fuel=b.driveThrough.service==='fuel',offset=fuel?-(b.offsetX??0):0,along=fuel?5:-6;
    controls.target.set(x+f.x*along+r.x*offset,1.0,z+f.z*along+r.z*offset);
    const distance=b.driveThrough.width;
    const side=fuel?-.58:.4;
    camera.position.set(controls.target.x+distance*f.x+distance*side*r.x,distance*.60,controls.target.z+distance*f.z+distance*side*r.z);
  }else{
    const shop=kind==='shop',lift=((b.storeys??1)-1)*1.7;
    const distance=Math.max(shop?9:10+lift*1.55,width*(shop?1.15:.94)/Math.min(1.3,camera.aspect));
    // Look past the nearest streetlamp instead of through its post.
    let offset=distance*(shop?.08:.22);
    for(const lamp of streetView.compiled.lamps){
      const dx=lamp.x-x,dz=lamp.z-z,front=dx*f.x+dz*f.z,side=dx*r.x+dz*r.z;
      if(front>0&&front<distance&&Math.abs(side)<width/2){
        offset=distance*(side<0?.52:-.52);
        break;
      }
    }
    controls.target.set(x-f.x*1.2,shop?roofHeight*.43:1.8+lift,z-f.z*1.2);
    camera.position.set(x+distance*f.x+offset*r.x,shop?2.55:4.4+lift,z+distance*f.z+offset*r.z);
  }
  controls.update();
}
// The sun envelope and the local lamp pool share the same rendered poses.
function updateHomeShadows(now){
  const sunFocus=walk?camera.position:controls.target;
  const direction=sunlight.moving?sky.direction:null;
  // Keep the shader layout stable through dawn and dusk. At night the
  // sun map has zero weight and no refreshes, even in fixed-sun mode.
  const enabled=$('homeShadows').checked&&!$('homeShadowsRow').hidden&&!$('hideRoofs').checked;
  const lit=enabled&&sunlight.direct>0;
  const real=!!streetView&&$('lightQuality').value!=='distant';
  if(enabled!==shadowActive||real!==realShadowActive){
    shadowActive=enabled;realShadowActive=real;sun.castShadow=enabled;
    buildingView?.realShadows(real);
    if(!real)buildingView?.homeShadows(enabled);
    streetView?.realShadows(real||enabled);
    mesh.castShadow=mesh.receiveShadow=real;
    vehicleView?.group.children.forEach(m=>{if(m.isMesh)m.castShadow=m.receiveShadow=real;});
    shadowDirty=true;localLights.invalidate();
  }
  renderer.shadowMap.enabled=real||enabled;
  if(real){
    const key=streetView.lightVersion+':'+(buildingView?.lighting.version??0);
    if(key!==lastSourceKey){
      const lighting=buildingView?.lighting;
      localLights.setSources([...(lighting?.activeSources.values()??[]),...streetView.lightSources],
        lighting?.takeSwitchChanges(),instantLightRadius);
      lastSourceKey=key;
    }
    if(walk)lightFocus.copy(camera.position);
    else lightFocus.copy(controls.target);
    const outdoor=sunlight.darkness>=.35&&!$('hideRoofs').checked&&!buildingView?.lighting.containsInterior(camera.position);
    localLights.update(now,camera.position,lightFocus,renderer,0,outdoor,actorShadows?.hasChanges);
  }
  buildingView?.lighting.setCoverage(localLights.coverage);streetView?.setCoverage(localLights.coverage);
  daylight.update(now,camera.position,sunFocus,renderer,lit,shadowDirty,
    lit&&real&&actorShadows?.sunChanged(sunFocus.x,sunFocus.z,direction),direction);
  shadowDirty=false;
}
function lightQuality(){
  const quality=$('lightQuality').value,real=quality!=='distant';
  localLights.configure(streetView?quality:'distant');lastSourceKey='';
  streetView?.setCoverage(localLights.coverage);buildingView?.lighting.setCoverage(localLights.coverage);
  shadowDirty=true;localLights.invalidate();
}
$('lightQuality').onchange=lightQuality;
function updateClock(clock,reset=false){
  if(!clock)return;
  $('worldDate').textContent=clock.weekday+' '+clock.date;
  $('worldClock').textContent=clock.time.slice(0,5)+' · '+clock.rate+'×';
  solar.sync(clock,performance.now(),reset);
}
function lighting(now){
  sunlight=solar.sample(now);
  scene.fog=sky.update(sunlight,sun,skyLight,!!streetView,now,camera.position.y);
  streetView?.night(sunlight.darkness);
  buildingView?.night(sunlight.darkness);
}
function streetDebug(){
  streetView?.debug($('walkDebug').checked,$('vehicleDebug').checked);
  streetView?.showLots($('showLots').checked);
}
function clearObject(o){o.traverse(x=>{x.geometry?.dispose();if(x.material)x.material.dispose();});o.removeFromParent();}
function setWorld(m){
  leaveWalk();walkSpace=null;follower.stop();const first=!world||world.schemaVersion!==m.definition.schemaVersion||Boolean(world.streets?.buildings?.length)!==Boolean(m.definition.streets?.buildings?.length)||world.bounds.maxX-world.bounds.minX!==m.definition.bounds.maxX-m.definition.bounds.minX;
  world=m.definition;$('clockStatus').textContent='';$('firstPerson').disabled=false;config=m.config;curtainSequence=m.curtains?.sequence??0;lightSequence=m.lighting?.sequence??0;clearTimeout(curtainMessageTimer);$('curtainMessage').hidden=true;haveFrame=false;lastSequence=lastTick=0;count=0;mesh.count=0;lastArrival=0;serverStats=transport=null;
  replayExport.reset(world.revision);
  resetWindow();history.length=0;shadowDirty=true;shadowActive=false;realShadowActive=false;lastSourceKey='';renderer.shadowMap.enabled=false;sun.castShadow=false;
  shadowPasses.bind(null,null);actorShadows?.dispose();staticShadows?.dispose();
  headlights.reset();
  actorShadows=staticShadows=null;
  elevators?.dispose();elevators=null;
  if(buildingView){buildingView.dispose();buildingView=null;}if(vehicleView){vehicleView.dispose();vehicleView=null;}if(streetView){streetView.dispose();streetView=null;}if(ground){clearObject(ground);ground=null;}if(grid)clearObject(grid);clearObject(obstacles);obstacles=new THREE.Group();scene.add(obstacles);
  const b=world.bounds,w=b.maxX-b.minX,h=b.maxZ-b.minZ,cx=(b.minX+b.maxX)/2,cz=(b.minZ+b.maxZ)/2;
  if(world.schemaVersion===2){
    streetView=makeStreetView(world,status=>{$('textureStatus').textContent=status==='loaded'?'Street atlas loaded':status;},undefined,{themeManaged:true});scene.add(streetView.group);
    if(streetView.compiled.buildings.length){
      $('buildingTextureStatus').textContent='Loading building atlas…';$('curtainTextureStatus').textContent='Loading blinds and curtains…';buildingView=makeBuildingView(streetView.compiled.buildings,s=>{$('buildingTextureStatus').textContent=s==='loaded'?'Building/sign atlas loaded':s;},undefined,{themeManaged:true,groundLights:streetView.groundLights,lamps:streetView.compiled.lamps,relief:streetView.relief,baseY:BUILDING_BASE_Y,onInteriorStatus:s=>{$('interiorTextureStatus').textContent=s==='loaded'?'Home interior atlas loaded':s;},onHomeStatus:s=>{$('homeTextureStatus').textContent=s==='loaded'?'Home colour and normal atlases loaded':s;},onCurtainStatus:s=>{$('curtainTextureStatus').textContent=s==='loaded'?'Blinds and curtains loaded · left-click a window':s;}});if(m.curtains)buildingView.applyCurtainSnapshot(m.curtains.closed);if(m.lighting)buildingView.applyLightSnapshot(m.lighting.on);scene.add(buildingView.group);buildingView.hideRoofs($('hideRoofs').checked);buildingView.hideUpperFloor($('hideRoofs').checked);
    }
    if((config.cars??0)+(config.buses??0)>0){
      vehicleView=makeVehicleView(config.cars,config.buses);scene.add(vehicleView.group);
      headlights.install(scene,streetView.compiled.buildings,config.cars,config.buses);
    }
    if(buildingView){
      if(m.elevators){
        elevators=makeElevatorView(streetView.compiled.buildings,command=>{
          if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'elevator',revision:world.revision,...command}));
          else curtainMessage('Not connected');
        },curtainMessage);
        elevators.snapshot(m.elevators);scene.add(elevators.group);
      }
      if(m.doors)buildingView.doors.snapshot(m.doors);
      staticShadows=makeShadowGeometry(buildingView);
    }
    actorShadows=makeActorShadows(mesh,vehicleView,buildingView?.doors);scene.add(actorShadows.group);
    shadowPasses.bind(actorShadows,staticShadows);
    if(first){$('grid').checked=false;$('markerScale').value='1';markerScale=1;}
    $('textureStatus').textContent='Loading street atlas…';
  }else {
  ground=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshLambertMaterial({color:0x7d9389}));
  ground.rotation.x=-Math.PI/2;ground.position.set(cx,-.012,cz);scene.add(ground);$('textureStatus').textContent='';}
  $('environmentControls').hidden=$('environmentPanel').hidden=!streetView;
  if(streetView)environment.update();
  else gpuTimer.clear();
  $('vehicleLightControls').hidden=!vehicleView;
  const buildings=streetView?.compiled.buildings??[],shops=buildings.filter(b=>b.kind==='shop'),homes=buildings.filter(b=>b.kind==='home');
  $('curveClose').hidden=!streetView?.compiled.lanes.some(l=>l.motion);$('bendClose').hidden=!streetView?.compiled.ribbons.some(r=>r.kind==='continuation'&&r.curved);$('angledClose').hidden=!streetView?.compiled.vehicle.junctions.some(j=>j.generic&&!j.terminal&&j.turns.length>=6);$('deadEndClose').hidden=!streetView?.compiled.vehicle.junctions.some(j=>j.terminal);$('streetClose').hidden=$('themeStatus').hidden=!streetView;$('shopStyleRow').hidden=$('shopClose').hidden=$('shopInterior').hidden=!shops.length;
  $('homeStyleRow').hidden=$('homeClose').hidden=$('homeInterior').hidden=$('homeTextureStatus').hidden=$('interiorTextureStatus').hidden=!homes.length;$('homeShadowsRow').hidden=!streetView?.compiled.buildings.length;
  if(homes.length)$('homeTextureStatus').textContent='Loading home material atlases…';
  shopDesignCounts=buildingControls.installShops(shops);shopView='front';
  homeDesignCounts=buildingControls.install(config,homes);selectHomeDesign();
  $('showLotsRow').hidden=!streetView;
  $('roofRow').hidden=$('buildingTextureStatus').hidden=$('curtainTextureStatus').hidden=!buildingView;for(const id of ['walkDebug','vehicleDebug']){$(id).disabled=!streetView;if(!streetView)$(id).checked=false;}renderer.toneMapping=streetView?THREE.ACESFilmicToneMapping:THREE.NoToneMapping;updateClock(m.clock,true);lighting(performance.now());lightQuality();streetDebug();
  grid=new THREE.GridHelper(Math.max(w,h),Math.max(4,Math.min(200,Math.round(Math.max(w,h)/10))),0x4f6e68,0x69847c);
  grid.position.set(cx,streetView?SURFACE_HEIGHT.floor+.006:.002,cz);grid.visible=$('grid').checked;scene.add(grid);
  for(const a of world.obstacles){
    const block=new THREE.Mesh(new THREE.BoxGeometry(a.maxX-a.minX,a.height,a.maxZ-a.minZ),new THREE.MeshLambertMaterial({color:0x405d66}));
    const x=(a.minX+a.maxX)/2,z=(a.minZ+a.maxZ)/2;block.position.set(x,groundHeight(x,z)+a.height/2,z);obstacles.add(block);
  }
  if(first){if(shops.length)buildingClose('shop');else if(homes.length)buildingClose('home');else if(streetView)streetClose();else fit();}
  $('layout').value=world.schemaVersion===2?'streets':'primitive';
  $('activities').checked=!!config.activities;$('residents').checked=!!config.residents;$('life').checked=!!config.life;$('pedestrianRecovery').checked=!!config.pedestrianRecovery;$('freeWalking').checked=!!config.freeWalking;$('curvedRoads').checked=!!config.curvedRoads;$('irregularRoads').checked=!!config.irregularRoads;$('cars').value=config.cars??0;$('buses').value=config.buses??0;$('trafficDistribution').value=config.trafficDistribution??'centralized';fleetSettings();$('fleetSummary').hidden=!vehicleView;$('vehicleCount').textContent='—';
  $('count').value=config.count;$('hz').value=config.hz;$('pub').value=config.publishHz;$('seed').value=config.seed;$('size').value=config.size;
  const total=(n,label)=>n+' '+label+(n===1?'':'s');
  const apartments=homes.filter(b=>b.units);
  const housing=apartments.length?
    [total(homes.length-apartments.length,'house'),total(apartments.reduce((n,b)=>n+b.units.length,0),'apartment')]:
    [total(homes.length,'home')];
  $('worldInfo').textContent='Seed '+world.seed+' · '+w+' × '+h+' m · rev '+world.revision+' · '+(meta?.mode||'')+
    (streetView?' · '+[total(streetView.compiled.lots.length,'lot'),total(streetView.compiled.lamps.length,'lamp'),total(shops.length,'shop'),...housing].join(' · '):'');
  $('population').textContent='—';$('tickrate').textContent='—';$('received').textContent='—';
  inspector.reset(!!vehicleView);residentInspector.reset(!!(config.activities||config.pedestrianRecovery||config.residents));residentSlot=-1;residentRing.visible=false;
  decorateLighting();
  if(streetView){
    $('themeStatus').textContent='';
    themes.apply();
  }
  $('controlResult').textContent='World revision '+world.revision+' installed.';dirty=true;
}
const cap=(a,v)=>{if(a.length<1200)a.push(v);};
function summary(a){
  if(!a.length)return {n:0,mean:0,p50:null,p95:null,p99:null,max:null};
  const s=[...a].sort((a,b)=>a-b),q=p=>s[Math.ceil(p*s.length)-1];
  return {n:s.length,mean:s.reduce((a,b)=>a+b,0)/s.length,p50:q(.5),p95:q(.95),p99:q(.99),max:s.at(-1)};
}
let windowStart=performance.now(),frames=0,received=0,bytes=0,gaps=0,frameTimes=[],arrivalTimes=[],ageTimes=[],decodeTimes=[],lastFrame=windowStart;
let local={},history=[];
function resetWindow(){
  windowStart=performance.now();frames=received=bytes=gaps=0;frameTimes=[];arrivalTimes=[];ageTimes=[];decodeTimes=[];
}
function handleSnapshot(buffer){
  const start=performance.now(),f=decodeSnapshot(buffer);
  if(!world||f.revision!==world.revision||f.sequence<=lastSequence||f.tick<lastTick)return;
  const nominal=1000/f.publishHz, gap=lastSequence?f.sequence-lastSequence-1:0;
  const gapMs=lastArrival?start-lastArrival:0;
  const smooth=haveFrame&&gap===0&&f.tick-lastTick<=Math.ceil(f.hz/f.publishHz)+1&&gapMs<nominal*3;
  // Self-contained keyframes: ordering may change. Only interpolate matching IDs in matching slots.
  if(f.vehicleCount&&!vehicleView)throw Error('Unexpected vehicle snapshot');
  vehicleView?.capture(f,smooth);
  if(f.count!==count)mesh.count=f.count;
  for(let i=0,o=HEADER;i<f.count;i++,o+=STRIDE){
    const id=f.view.getUint32(o,true),x=f.view.getFloat32(o+4,true),z=f.view.getFloat32(o+8,true),angle=f.view.getFloat32(o+12,true),j=i*3;
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(angle)||!id)throw new Error('Invalid pose');
    const match=haveFrame&&ids[i]===id;
    // Terrain plus any stair rise is interpolated with the same snapshots as X/Z.
    if(!match||current[j]!==x||current[j+1]!==z)surfaceBase[i]=groundHeight(x,z);
    // Upper slabs are level even where they project over grass or a path.
    const y=f.elevations?.[i]?SURFACE_HEIGHT.floor+f.elevations[i]/f.elevationUnits:surfaceBase[i];
    sitting[i]=f.seated?.[i]??0;
    // A closed-car transfer is a discontinuity for both the marker and
    // its follow camera. Ordinary stair movement stays interpolated.
    const blend=smooth&&match&&Math.abs(currentHeight[i]-y)<STOREY_HEIGHT/2;
    if(!blend)seatBlend[i]=sitting[i];
    previousHeight[i]=blend?currentHeight[i]:y;currentHeight[i]=y;
    previous[j]=blend?current[j]:x;previous[j+1]=blend?current[j+1]:z;previous[j+2]=blend?current[j+2]:angle;
    current[j]=x;current[j+1]=z;current[j+2]=angle;
    if(!match){ids[i]=id;color.setHSL(((id*.61803398875)%1),.78,.58);mesh.setColorAt(i,color);}
  }
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  count=f.count;mesh.count=count;haveFrame=true;lastSequence=f.sequence;lastTick=f.tick;interval=nominal;
  if(lastArrival)cap(arrivalTimes,gapMs);
  lastArrival=start;drawAt=start;dirty=true;received++;bytes+=f.bytes;gaps+=gap;
  const ageMs=offset===null?null:Math.max(0,Date.now()+offset-f.captured);
  if(ageMs!==null)cap(ageTimes,ageMs);
  cap(decodeTimes,performance.now()-start);
  if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'ack',revision:f.revision,sequence:f.sequence,ageMs}));
}
function connection(text,cls=''){$('connection').className='status '+cls;$('connection').replaceChildren(document.createElement('i'),document.createTextNode(text));}
function connect(){
  clearTimeout(reconnectTimer);connection('Connecting');offset=null;bestRtt=Infinity;
  socket=new WebSocket('ws://'+location.host+'/ws');socket.binaryType='arraybuffer';
  socket.onopen=()=>{connection('Connected','online');ping();};
  socket.onclose=()=>{follower.stop();inspector.disconnect();residentInspector.disconnect();replayExport.reset();$('reset').disabled=false;$('verify').disabled=false;connection('Disconnected · retrying','offline');reconnectTimer=setTimeout(connect,1500);};
  socket.onerror=()=>connection('Connection error','offline');
  socket.onmessage=e=>{
    try{
      if(e.data instanceof ArrayBuffer){handleSnapshot(e.data);return;}
      const m=JSON.parse(e.data);
      switch(m.type){
        case 'hello':meta=m.meta;syncProfile(!!meta.profile);$('tokenRow').hidden=!meta.hostTokenRequired;break;
        case 'world':setWorld(m);break;
        case 'stats':if(m.stats.revision!==world?.revision)break;serverStats=m.stats;transport=m.transport;updateClock(m.stats.clock);if(typeof m.stats.profileEnabled==='boolean')syncProfile(m.stats.profileEnabled);break;
        case 'clock-state':
          if(m.revision===world?.revision){
            updateClock(m.clock,true);
            $('clockStatus').textContent='Applied to the running world.';
          }
          break;
        case 'elevator-state':
          if(m.revision===world?.revision)elevators?.apply(m.changes);
          break;
        case 'elevator-result':
          if(m.revision===world?.revision&&!m.ok)curtainMessage(m.error||'Elevator unavailable');
          break;
        case 'door-state':
          if(m.revision===world?.revision)buildingView?.doors.apply(m);
          break;
        case 'door-result':
          if(m.revision===world?.revision){
            const door=buildingView?.doors.state(m.doorId);
            if(!m.ok)curtainMessage(m.error||'Door change failed');
            else if(door?.automatic)curtainMessage(door.held?'Door held open · Click again to release':'Door released · Closes when clear');
            else if(!buildingView?.doors.obstructed)curtainMessage(m.held?'Door opening':'Door closes when clear');
          }
          break;
        case 'curtain-state':
          if(m.revision===world?.revision&&m.sequence>curtainSequence){curtainSequence=m.sequence;for(const c of m.changes)buildingView?.setCurtain(c.id,c.closed);}
          break;
        case 'curtain-result':
          if(m.revision===world?.revision){
            const state=buildingView?.windows.windows.get(m.windowId);
            if(m.ok&&state)curtainMessage(coveringLabel(state.descriptor.style)+(state.closed?' closed':' opened'));
            else curtainMessage(m.error||'Window covering change failed');
          }
          break;
        case 'light-state':
          if(m.revision===world?.revision&&m.sequence>lightSequence){
            lightSequence=m.sequence;
            const radius=$('lightQuality').value==='distant'?0:instantLightRadius;
            for(const c of m.changes)buildingView?.setLight(c.id,c.on,camera.position,radius);
          }
          break;
        case 'light-result':
          if(m.revision===world?.revision){
            const sw=buildingView?.lighting.switches.get(m.switchId),c=sw&&buildingView.lighting.circuits.get(sw.circuit);
            curtainMessage(m.ok?(c?.label??'Light')+' · '+(c?.on?'On':'Off'):(m.error||'Light change failed'));
          }
          break;
        case 'traffic-inspection':inspector.receive(m);break;
        case 'replay-result':replayExport.receive(m);break;
        case 'resident-inspection':case 'resident-roster':residentInspector.receive(m);break;
        case 'pong':{
          const now=Date.now(),rtt=now-m.clientTime;
          if(rtt>=0&&rtt<=bestRtt+5){bestRtt=Math.min(bestRtt,rtt);offset=m.serverTime-(now+m.clientTime)/2;}break;
        }
        case 'error':connection(m.error,'offline');break;
        case 'control':
          if(typeof m.profile==='boolean')syncProfile(m.profile);
          $('reset').disabled=false;$('verify').disabled=false;
          if(!m.ok&&m.action==='set-clock-rate')$('clockStatus').textContent=m.error||'Server refused the change.';
          $('controlResult').className=m.ok?'muted good':'muted error';
          $('controlResult').textContent=m.ok?(m.message|| (m.digest?'Clearance/identity check passed · '+m.digest.slice(0,12):'Reset succeeded')):(m.error||'Invariant check failed');
          break;
      }
    }catch(e){connection('Protocol error · '+e.message,'offline');socket.close();}
  };
}
function ping(){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'ping',clientTime:Date.now()}));}
setInterval(()=>{bestRtt=Infinity;ping();},5000);
function fleetSettings(defaults=false){
  const streets=$('layout').value==='streets';
  buildingControls.update(streets);
  $('cars').disabled=$('buses').disabled=$('pedestrianRecovery').disabled=$('freeWalking').disabled=$('trafficDistribution').disabled=!streets;
  $('curvedRoads').disabled=$('irregularRoads').disabled=!streets;if(!streets)$('freeWalking').checked=false;
  if($('freeWalking').checked){$('pedestrianRecovery').checked=true;$('pedestrianRecovery').disabled=true;}
  $('freeWalkingHelp').hidden=!$('freeWalking').checked;
  $('residents').disabled=!streets;if(!streets)$('residents').checked=false;$('residentModeHelp').hidden=!$('residents').checked;$('life').disabled=!streets||!$('residents').checked;if($('life').disabled)$('life').checked=false;
  $('activities').disabled=!streets||Number($('shops').value)+Number($('mediumShops').value)<=0;if($('activities').disabled)$('activities').checked=false;
  if(defaults&&streets&&Number($('cars').value)+Number($('buses').value)===0){$('cars').value=16;$('buses').value=4;}
}
$('layout').onchange=()=>fleetSettings(true);$('residents').onchange=()=>fleetSettings();$('freeWalking').onchange=()=>fleetSettings();
function settings(){const layout=$('layout').value;return {clockRate:Number($('clockRate').value),...solar.settings(),count:Number($('count').value),hz:Number($('hz').value),publishHz:Number($('pub').value),seed:Number($('seed').value),size:Number($('size').value),layout,...(layout==='streets'?{cars:Number($('cars').value),buses:Number($('buses').value),trafficDistribution:$('trafficDistribution').value,curvedRoads:$('curvedRoads').checked,irregularRoads:$('irregularRoads').checked,shops:Number($('shops').value),mediumShops:Number($('mediumShops').value),homes:Number($('homes').value),mediumHomes:Number($('mediumHomes').value),smallApartments:Number($('smallApartments').value),mediumApartments:Number($('mediumApartments').value),pedestrianRecovery:$('pedestrianRecovery').checked,freeWalking:$('freeWalking').checked,activities:$('activities').checked,residents:$('residents').checked,life:$('life').checked}:{})};}
function control(type,extra={}){
  if(socket?.readyState!==WebSocket.OPEN){$('controlResult').textContent='Not connected';return false;}
  if(meta?.hostTokenRequired&&!$('token').value){$('controlResult').textContent='Enter the configured host token.';return false;}
  socket.send(JSON.stringify({type,...(meta?.hostTokenRequired?{token:$('token').value}:{}),...extra}));return true;
}
$('resetForm').onsubmit=e=>{e.preventDefault();if(control('reset',{config:settings()})){$('reset').disabled=true;$('controlResult').textContent='Compiling and spawning…';}};
$('applyClockRate').onclick=()=>{
  const sent=control('set-clock-rate',{rate:Number($('clockRate').value),...solar.settings(),revision:world?.revision});
  $('clockStatus').textContent=sent?'Waiting for server…':$('controlResult').textContent;
};
$('verify').onclick=()=>{if(control('verify')){$('verify').disabled=true;$('controlResult').textContent='Checking…';}};
function syncProfile(enabled){
  if(meta)meta.profile=enabled;
  $('profile').checked=$('timingProfile').checked=enabled;
}
function changeProfile(enabled){
  if(control('profile',{enabled})){$('timingStatus').textContent='Waiting for server…';syncProfile(enabled);}
  else{syncProfile(!!meta?.profile);$('timingStatus').textContent=$('controlResult').textContent;}
}
$('profile').onchange=()=>changeProfile($('profile').checked);
$('timingProfile').onchange=()=>changeProfile($('timingProfile').checked);
document.querySelectorAll('[data-count]').forEach(b=>b.onclick=()=>{$('count').value=b.dataset.count;});
$('markerScale').onchange=()=>{markerScale=Number($('markerScale').value);dirty=true;};
$('grid').onchange=()=>{if(grid)grid.visible=$('grid').checked;};
$('interpolate').onchange=()=>{interpolation=$('interpolate').checked;dirty=true;};
$('showLots').onchange=streetDebug;
$('shopStyle').onchange=()=>buildingClose('shop',shopView);
$('shopClose').onclick=()=>buildingClose('shop');
$('shopInterior').onclick=()=>buildingClose('shop','interior');
$('homeStyle').onchange=selectHomeDesign;
$('nextHome').onclick=()=>{buildingControls.next();updateHomeViews();buildingClose('home',homeView);};
$('homeClose').onclick=()=>buildingClose('home');
$('homeInterior').onclick=()=>buildingClose('home','interior');
$('homeUpper').onclick=()=>buildingClose('home','upper');
$('homeThird').onclick=()=>buildingClose('home','third');
$('homeTop').onclick=()=>buildingClose('home','top');
$('homeFloor').onchange=()=>buildingClose('home',$('homeFloor').value===''?'front':Number($('homeFloor').value));
$('homeBackyard').onclick=()=>buildingClose('home','yard');
$('aa').onchange=initRenderer;$('fit').onclick=fit;$('streetClose').onclick=streetClose;$('curveClose').onclick=curveClose;$('bendClose').onclick=bendClose;$('angledClose').onclick=()=>junctionClose(false);$('deadEndClose').onclick=()=>junctionClose(true);$('hideRoofs').onchange=()=>setRoofVisibility($('hideRoofs').checked);$('homeShadows').onchange=()=>{shadowDirty=true;};$('walkDebug').onchange=$('vehicleDebug').onchange=streetDebug;
const keys=new Set();
function toggle(panel,button){const p=$(panel);p.hidden=!p.hidden;$(button).setAttribute('aria-expanded',String(!p.hidden));if(panel==='statsPanel')gpuTimer.clear();if(panel==='settingsPanel'&&!p.hidden){inspector.close();residentInspector.close();}}
$('statsButton').onclick=()=>toggle('statsPanel','statsButton');$('settingsButton').onclick=()=>toggle('settingsPanel','settingsButton');
addEventListener('keydown',e=>{
  const key=e.key.toLowerCase();
  if(key==='escape'&&walk){mouseLook.release();keys.clear();return;}
  if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;
  if(residentInspector.allVisible){if(!e.repeat&&key==='n')residentInspector.toggle();return;}
  if(!e.repeat&&key==='f'){e.preventDefault();toggleWalk();return;}
  if(walk&&key==='shift'){keys.add(key);return;}
  if(!e.repeat&&key==='b')toggle('statsPanel','statsButton');
  if(!e.repeat&&key==='g')toggle('settingsPanel','settingsButton');
  if(!e.repeat&&key==='v')inspector.toggle();
  if(!e.repeat&&key==='n')residentInspector.toggle();
  if('wasdqe'.includes(key)&&key.length===1){follower.stop();keys.add(key);e.preventDefault();}
});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));addEventListener('blur',()=>{keys.clear();walkDrag=null;clickStart=null;if(walk)mouseLook.release();});
addEventListener('resize',()=>{resizeRenderBuffer(renderer,innerWidth,innerHeight,devicePixelRatio);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();residentInspector.resize();});
function sendDiagnostic(m){
  if(socket?.readyState!==WebSocket.OPEN)return false;
  socket.send(JSON.stringify(m));return true;
}
const inspector=createTrafficInspector({
  send:sendDiagnostic,
  view:()=>vehicleView,
  revision:()=>world?.revision,
  metadata:()=>({commit:meta?.commit,config,revision:world?.revision}),
  changed:()=>{dirty=true;},
  closeSettings:()=>{residentInspector.close();$('settingsPanel').hidden=true;$('settingsButton').setAttribute('aria-expanded','false');},
  focus:id=>{
    leaveWalk();follower.stop();const p=vehicleView?.pose(id);if(!p)return;
    controls.target.set(p.x,0,p.z);camera.position.set(p.x+15,12,p.z+17);controls.update();
  }
});
function centerSim(id,data,hideInside=true){
  leaveWalk();const i=simSlot(id),x=i>=0?current[i*3]:data.position.x,z=i>=0?current[i*3+1]:data.position.z;
  const y=i>=0?currentHeight[i]:groundHeight(x,z);
  if(hideInside&&data.building&&buildingView)setRoofVisibility(true,Math.max(0,Math.round((y-SURFACE_HEIGHT.floor)/STOREY_HEIGHT)));
  controls.target.set(x,y,z);camera.position.set(x+7,y+13,z+7);controls.update();
}
const residentInspector=createResidentInspector({
  send:sendDiagnostic,
  revision:()=>world?.revision,
  metadata:()=>({commit:meta?.commit,config,revision:world?.revision}),
  changed:()=>{dirty=true;if(!residentInspector.selected)residentRing.visible=false;},
  closeOther:()=>{inspector.close();$('settingsPanel').hidden=true;$('settingsButton').setAttribute('aria-expanded','false');},
  focus:(id,data)=>{follower.stop();centerSim(id,data);},
  followId:()=>follower.id,
  selectedChanged:id=>{if(follower.id&&follower.id!==id)follower.stop();},
  follow:(id,data)=>{
    if(follower.id===id){follower.stop();return;}
    if(!haveFrame||simSlot(id)<0)return;
    centerSim(id,data,false);follower.start(id);
  }
});
const replayExport=createReplayExport({get:$,send:sendDiagnostic,
  residentId:()=>residentInspector.selected,vehicleId:()=>inspector.selected});
const picker=new THREE.Raycaster(),cursor=new THREE.Vector2();
const pickBase=new THREE.Vector3(),pickTop=new THREE.Vector3(),pickRayPoint=new THREE.Vector3(),pickSegmentPoint=new THREE.Vector3();
function visibleWalkerHeight(){
  return SURFACE_HEIGHT.floor+((buildingView?.visibleLevel??Infinity)+.5)*STOREY_HEIGHT;
}
function pickSim(ray){
  const cutHeight=visibleWalkerHeight();
  let best=Infinity,id=0;
  for(let i=0;i<count;i++){
    if(currentHeight[i]>cutHeight)continue;
    const x=current[i*3],z=current[i*3+1],y=currentHeight[i]+seatBlend[i]*SEAT_HEIGHT;
    pickBase.set(x,y+.35*markerScale,z);pickTop.set(x,y+(1.35-1.7*seatCompression*seatBlend[i])*markerScale,z);
    const distance=ray.distanceSqToSegment(pickBase,pickTop,pickRayPoint,pickSegmentPoint);
    const along=ray.origin.distanceToSquared(pickRayPoint);
    if(distance<=(.35*markerScale)**2&&along<best){best=along;id=ids[i];}
  }
  return id;
}
function curtainMessage(message){clearTimeout(curtainMessageTimer);$('curtainMessage').textContent=message;$('curtainMessage').hidden=false;curtainMessageTimer=setTimeout(()=>{$('curtainMessage').hidden=true;},2800);}
let clickStart=null;
$('viewport').addEventListener('pointerdown',e=>{
  if(walk&&e.pointerType==='mouse'&&mouseLook.mode()==='idle'){
    clickStart=null;mouseLook.capture();return; // a capture click is not an interaction
  }
  if(walk&&mouseLook.mode()==='requesting')return;
  if(e.button===2)follower.stop();clickStart=e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY,locked:mouseLook.locked()}:null;
  if(walk&&!mouseLook.locked()&&(e.button===0||e.button===2)){
    walkDrag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,distance:0};
    $('viewport').setPointerCapture(e.pointerId);
  }
});
$('viewport').addEventListener('pointermove',e=>{
  if(!walk||mouseLook.locked()||walkDrag?.id!==e.pointerId)return;
  const dx=e.clientX-walkDrag.x,dy=e.clientY-walkDrag.y;walkDrag.x=e.clientX;walkDrag.y=e.clientY;
  walkDrag.distance+=Math.hypot(dx,dy);if(walkDrag.distance>4)walkDrag.moved=true;
  if(walkDrag.moved){walk.look(dx,dy);applyWalkPose();}
});
$('viewport').addEventListener('contextmenu',e=>{if(walk)e.preventDefault();});
$('viewport').addEventListener('pointercancel',()=>{clickStart=null;walkDrag=null;});
$('viewport').addEventListener('pointerup',e=>{
  const start=clickStart,dragged=walkDrag?.moved;clickStart=null;walkDrag=null;
  if(dragged||!start||start.id!==e.pointerId||start.locked!==mouseLook.locked()||(!start.locked&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)||(!buildingView&&!vehicleView&&!residentInspector.visible))return;
  const rect=renderer.domElement.getBoundingClientRect();
  if(start.locked)cursor.set(0,0);else cursor.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
  camera.updateMatrixWorld();picker.setFromCamera(cursor,camera);
  if(elevators?.click(picker.ray,walk,walkSpace?.level))return;
  const switchHit=buildingView?.pickSwitch(picker.ray);
  if(switchHit){
    if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'set-light',revision:world.revision,switchId:switchHit.id,on:!switchHit.on}));
    else curtainMessage('Not connected');
    return;
  }
  const door=buildingView?.pickDoor(picker.ray,!!walk,walkSpace?.level);
  if(door){
    if(door.tooFar)curtainMessage('Move within '+DOOR_REACH+' m of the door to open or close it');
    else if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'set-door',revision:world.revision,doorId:door.id,held:door.requested}));
    else curtainMessage('Not connected');
    return;
  }
  const windowHit=buildingView?.pickWindow(picker.ray);
  if(windowHit){
    if(socket?.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type:'set-curtain',revision:world.revision,windowId:windowHit.id,closed:!windowHit.closed}));}
    else curtainMessage('Not connected');
    return;
  }
  if(!haveFrame)return;
  if(residentInspector.visible){const id=pickSim(picker.ray);if(id)residentInspector.select(id);return;}
  const id=vehicleView?.pick(picker.ray);if(id)inspector.select(id);
});
function render(now){
  const dt=Math.max(0,Math.min(.1,(now-lastFrame)/1000));if(frames)cap(frameTimes,now-lastFrame);lastFrame=now;frames++;
  elevators?.update(dt,walk,camera.position,buildingView?.visibleLevel);
  if(walk){walk.move(keys,dt);applyWalkPose();}
  else if(keys.size){
    camera.getWorldDirection(forward);forward.y=0;forward.normalize();right.crossVectors(forward,camera.up).normalize();
    const speed=Math.max(4,camera.position.distanceTo(controls.target)*.65)*dt;
    const x=(keys.has('d')?1:0)-(keys.has('a')?1:0),z=(keys.has('w')?1:0)-(keys.has('s')?1:0),y=(keys.has('e')?1:0)-(keys.has('q')?1:0);
    forward.multiplyScalar(z*speed).addScaledVector(right,x*speed);forward.y=y*speed;
    camera.position.add(forward);controls.target.add(forward);
  }
  const a=interpolation?Math.min(1,Math.max(0,(now-drawAt)/interval)):1;
  if(!walk){if(haveFrame)follower.update(ids,count,previous,current,a,controls.target,camera.position,previousHeight,currentHeight);controls.update();}
  const cutHeight=visibleWalkerHeight();
  if(haveFrame&&(dirty||a<1)){
    let seating=false;
    for(let i=0,j=0;i<count;i++,j+=3){
      const x=previous[j]+(current[j]-previous[j])*a,z=previous[j+1]+(current[j+1]-previous[j+1])*a;
      // Capsule is yaw-symmetric; no need to ship arm/heading animation yet.
      const y=previousHeight[i]+(currentHeight[i]-previousHeight[i])*a;
      const scale=y>cutHeight?0:markerScale;
      // Settle onto the seat without moving the Sim's physical centre.
      if(seatBlend[i]!==sitting[i]){
        seatBlend[i]+=Math.sign(sitting[i]-seatBlend[i])*Math.min(dt*5,Math.abs(sitting[i]-seatBlend[i]));
        seating=true;
      }
      const sy=scale*(1-seatCompression*seatBlend[i]);
      matrix.makeScale(scale,sy,scale);matrix.setPosition(x,y+SEAT_HEIGHT*seatBlend[i]+.85*sy,z);mesh.setMatrixAt(i,matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;vehicleView?.render(a);dirty=seating||a<1;
  }
  const highlight=residentInspector.selected||follower.id;
  if(highlight&&haveFrame){
    const i=simSlot(highlight),j=i*3;
    residentRing.visible=i>=0&&currentHeight[i]<=cutHeight;
    if(i>=0){residentRing.position.set(previous[j]+(current[j]-previous[j])*a,previousHeight[i]+(currentHeight[i]-previousHeight[i])*a+.036,previous[j+1]+(current[j+1]-previous[j+1])*a);residentRing.scale.setScalar(markerScale);}
  }else residentRing.visible=false;
  const doors=buildingView?.doors,wasBlocked=doors?.obstructed;
  const doorMotion=doors?.update(dt,walk?camera.position:null,walkSpace?.level);
  if(!wasBlocked&&doors?.obstructed)curtainMessage('Step clear to let the door move');
  if(actorShadows&&$('lightQuality').value!=='distant')actorShadows.capture();
  else if(doorMotion)shadowDirty=true;
  lighting(now);
  buildingView?.updateContactVisibility(camera.position);
  const profile=!$('statsPanel').hidden;
  if(profile&&streetView)gpuTimer.begin(now);
  try{
    if(vehicleView)headlights.update(renderer,vehicleView.poses,camera,walk?camera.position:controls.target,
      sunlight.darkness,vehicleLightControls.settings,profile);
    updateHomeShadows(now);renderer.render(scene,camera);
  }finally{gpuTimer.end();}
}
function rows(id,values){
  const dl=$(id);dl.replaceChildren();
  for(const [label,value] of values){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;dl.append(dt,dd);}
}
function renderResolutionStats(){
  return {width:renderer.domElement.width,height:renderer.domElement.height,viewportWidth:innerWidth,viewportHeight:innerHeight,pixelRatio:renderer.getPixelRatio(),devicePixelRatio};
}
function updateUI(){
  const s=serverStats||{},t=transport||{},now=performance.now(),duration=(now-windowStart)/1000;
  local={windowSeconds:duration,visualTheme:themes.current?.theme.id??null,fps:frames/duration,visibility:document.visibilityState,vehicles:vehicleView?.count??0,renderMode:$('uncapped').checked?'uncapped-submission':'display-sync',night:sunlight.phase==='night',sky:solar.stats(),camera:{mode:walk?'first-person':'orbit',position:camera.position.toArray(),target:controls.target.toArray()},receivedHz:received/duration,bytesPerSecond:bytes/duration,gaps,
    frame:summary(frameTimes),arrival:summary(arrivalTimes),age:summary(ageTimes),decode:summary(decodeTimes),
    vehicleLighting:vehicleLightStats(),
    environment:streetView?{...environmentStats(),changedInWindow:environmentChanged,gpuFrame:gpuTimer.sample()}:null,
    renderResolution:renderResolutionStats(),lighting:{instantLightRadius,...localLights.stats(),...daylight.stats(),...streetView?.groundLights.stats(),shadowPasses:shadowPasses.sample(),...buildingView?.lighting.lodStats(),maxTextures:renderer.capabilities.maxTextures,maxVaryings:renderer.capabilities.maxVaryings},drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,instances:count,
    instanceUploadBytes:(count+(vehicleView?.count??0)*7)*64,geometryCount:renderer.info.memory.geometries,textureCount:renderer.info.memory.textures,rttMs:Number.isFinite(bestRtt)?bestRtt:null};
  $('population').textContent=haveFrame?count.toLocaleString():'—';$('vehicleCount').textContent=vehicleView?.count??0;$('tickrate').textContent=fmt(s.tickRate);$('received').textContent=fmt(local.receivedHz);$('fps').textContent=fmt(local.fps,0);
  $('stale').textContent=haveFrame&&now-lastArrival>250?'Stale snapshot · '+fmt(now-lastArrival,0)+' ms':'';
  const timing=v=>v?fmt(v.mean,2)+' / '+fmt(v.p95,2)+' / '+fmt(v.p99,2)+' ms':'—';
  if(!$('statsPanel').hidden){
    $('runInfo').textContent=(meta?.mode||'—')+' · Node '+(meta?.node||'—')+' · '+(meta?.commit||'—')+' · '+(meta?.cpu||'');
    rows('kernelStats',[
      ...(s.clock?[['World clock',s.clock.date+' '+s.clock.time+' · '+s.clock.rate+'×']]:[]),
      ['Tick / revision',(s.tick??'—')+' / '+(world?.revision??'—')],['Actual / target ticks/s',fmt(s.tickRate)+' / '+(config?.hz??'—')],
      ['Step mean / p95 / p99',timing(s.step)],['Worst step',fmt(s.step?.max,2)+' ms'],['Step duty',fmt(s.stepDuty)+'%'],
      ['Scheduler lag p95',fmt(s.lag?.p95,2)+' ms'],['Debt / late ticks',fmt(s.debtMs,2)+' ms / '+(s.lateTicks??'—')],
      ['Catch-up steps',s.catchupTicks??'—'],['Movers / blocked now',(s.moved??'—')+' / '+(s.blockedNow??'—')],...(s.routeLinks?[['Pedestrian nodes / links',s.routeNodes+' / '+s.routeLinks]]:[]),
      ['Arrivals / failed plans',(s.arrivals??'—')+' / '+(s.failedPlans??'—')],['Blocked steps / max wait',(s.blockedSteps??'—')+' / '+fmt(s.maxStoppedSeconds)+' s'],
      ...(s.stalledTransfers!==undefined?[['Stalled transfers now / total steps',s.stalledTransfers+' / '+s.stalledTransferSteps],
        ...(s.lastStalledWalker?[['Last stalled Sim',s.lastStalledWalker]]:[])]:[]),
      ['Nearby collision candidates',s.candidates??'—'],['Hot arrays + grid',fmt(s.hotBytes/1048576,2)+' MiB'],
      ['Process RSS / owner heap',fmt(s.memory?.rss/1048576)+' / '+fmt(s.memory?.heapUsed/1048576)+' MiB'],['Owner CPU / window',fmt(s.threadCpuMs)+' ms']]);
    const d=s.diagnostics,detailTiming=v=>v?.n?fmt(v.mean,2)+' / '+fmt(v.p95,2)+' / '+fmt(v.max,2)+' ms':'—';
    $('timingStats').hidden=$('timingHelp').hidden=!d;
    $('timingStatus').textContent=d?d.steps+' profiled steps · '+fmt(d.windowEndMs-d.windowStartMs,0)+' ms window':
      (meta?.profile?'Waiting for first diagnostic window…':'Enable to measure where step time is spent. No reset needed.');
    if(d){
      const p=d.phases,w=d.worstStep,g=d.gc,c=d.collision;
      rows('timingStats',[
        ['Elapsed step',detailTiming(d.wall)],['Thread CPU in step',detailTiming(d.cpu)],['Non-CPU time in step',detailTiming(d.nonCpu)],
        ['Tick setup',detailTiming(p.setup)],['Activity timers',detailTiming(p.activities)],
        ['Pedestrian loop (total)',detailTiming(p.pedestrians)],['Vehicle update (total)',detailTiming(p.vehicles)],
        ['Recovery decision (inclusive)',detailTiming(p.localDecisions)],['Route searches (inclusive)',detailTiming(p.routeSearch)],
        ['Local trip selection (inclusive)',detailTiming(p.tripSelection)],
        ['Decision / search / trip calls',d.calls.localDecisions+' / '+d.calls.routeSearch+' / '+d.calls.tripSelection],
        ['Ped. clearance estimate / step',fmt(c.estimatedMsPerStep,2)+' ms'],
        ['Sampled actors / checks',c.actorSamples.toLocaleString()+' / '+c.sampledChecks.toLocaleString()],
        ['Collision candidates mean / max',fmt(d.candidates.mean,0)+' / '+d.candidates.max],
        ['Snapshot encode',detailTiming(s.encode)],['Stats build (outside step)',fmt(d.statsBuildMs,2)+' ms'],
        ['GC count / total / max',g.count+' / '+fmt(g.totalMs,2)+' / '+fmt(g.maxMs,2)+' ms'],
        ...(w?[['Worst step tick',w.tick],['Worst elapsed / CPU / non-CPU',fmt(w.wallMs,2)+' / '+fmt(w.cpuMs,2)+' / '+fmt(w.nonCpuMs,2)+' ms'],
          ['Worst pedestrian / vehicle',fmt(w.phases.pedestrians,2)+' / '+fmt(w.phases.vehicles,2)+' ms'],['Worst candidates / blocked',w.candidates+' / '+w.blockedNow]]:[])]);
    }
    $('lightingPanel').hidden=!s.lighting;
    if(s.lighting){
      const l=s.lighting;
      rows('lightingStats',[
        ['Interior / exterior circuits on',l.insideOn+' / '+l.outsideOn],['Lamps on',l.lampOn??0],
        ['Lit / total fixtures',l.litFixtures+' / '+l.fixtures],['Switches / circuits',l.switches+' / '+l.circuits],
        ['Switch changes (player / Sim)',l.playerChanges+' / '+l.simChanges],['Control trips / unavailable',l.controlTrips+' / '+l.controlFailures],
        ['Bedtime lamp uses',l.bedroomLampUses??0],['Switch-offs stopped at arrival',l.protectedOff??0],
        ['Bedtime off / relit by another Sim',l.bedtimeOff+' / '+l.relit],['Sim blind / curtain changes',l.curtainOperations]]);
    }
    $('buildingPanel').hidden=!s.buildings;if(s.buildings){const b=s.buildings;rows('buildingStats',[['Shops / residential buildings',b.shops+' / '+(b.homes??0)],...(b.shops?shopDesignCounts:[]),['Total indoors / in homes',b.inside+' / '+(b.homeInside??0)],...(b.homes?[...homeDesignCounts,
      ...(b.apartmentUnits?[['Small / medium apartment buildings',(b.smallApartments??0)+' / '+(b.mediumApartments??0)],['Apartment units',b.apartmentUnits]]:[]),['Home bed positions',b.bedSlots],
      ...(s.elevators?[
        ['Elevators / moving',s.elevators.cars+' / '+s.elevators.moving],
        ['Waiting / riding',s.elevators.waiting+' / '+s.elevators.riding],
        ['Peak elevator load',s.elevators.peakLoad],
        ['Elevator trips / passengers',s.elevators.trips+' / '+s.elevators.passengers],
        ['Average / longest wait',fmt(s.elevators.averageWaitSeconds,1)+' / '+fmt(s.elevators.longestWaitSeconds,1)+' s'],
        ['Oldest current wait',fmt(s.elevators.oldestWaitSeconds,1)+' s']]:[]),
      ...(b.balconySeats?[['Balcony seats occupied / total',b.balconyOccupied+' / '+b.balconySeats]]:[]),
      ...(b.gardens?[['Backyards / unfenced',b.gardens.yards+' / '+b.gardens.open],['Outdoor seats / garden plants',b.gardens.seats+' / '+b.gardens.plants]]:[]),
      ['Initial home test visits',b.initialHomeVisits],['Home entries / exits',b.homeEntries+' / '+b.homeExits]]:[]),['Initial test visits',b.initialVisits],['Door entries / exits',b.entries+' / '+b.exits],...(s.doors?[['Doors open / held / total',[s.doors.open,s.doors.held,s.doors.total].join(' / ')],['Home doors left open / closed by others',s.doors.leftOpen+' / '+s.doors.closedByOthers]]:[]),['Parking spaces',b.parkingSpaces??0],['Furniture / use positions',(b.furniture??0)+' / '+(b.interactionSlots??0)],...(s.curtains?[['Windows / coverings closed',s.curtains.windows+' / '+s.curtains.closed],['Covering changes (player / Sim)',s.curtains.playerChanges+' / '+s.curtains.simChanges]]:[])]);}
    $('rosterPanel').hidden=!s.residents;
    if(s.residents){const r=s.residents;rows('rosterStats',[
      ['Residents (male / female)',r.total+' ('+r.male+' / '+r.female+')'],['Housed / no home assigned',r.housed+' / '+r.unassignedHome],
      ['Occupied / total units',r.occupiedUnits+' / '+r.homeUnits],['Bed positions / vacant',r.bedPositions+' / '+r.vacantBeds],
      ['Employed / no job assigned',r.employed+' / '+r.unassignedJob],['Job positions / vacant',r.jobPositions+' / '+r.vacantJobs],['Residents with partners',r.paired]]);}
    $('lifeStatsPanel').hidden=!s.life;
    if(s.life){const l=s.life,summary=o=>Object.entries(o).map(([k,v])=>k+' '+v).join(' · ')||'—';rows('lifeStats',[
      ...Object.entries(l.avg).map(([key,value])=>[key+' (mean / below 25)',fmt(value,1)+' / '+l.low[key]]),
      ['Domestic travel',summary(l.travel)],['Using objects',summary(l.using)],['Started',summary(l.started)],['Completed',summary(l.finished)],
      mealStatsRow(l),['Conversation participants',l.conversations],['Plans / unavailable / failed',l.plans+' / '+l.unavailable+' / '+l.planFailures],
      ['Life route failure reasons',summary(l.planFailureReasons??{})],['Work commutes interrupted',summary(l.commuteInterruptions??{})],
      ['Completed / interrupted',l.completed+' / '+l.interrupted],['Decisions / budget per tick',l.decisions+' / '+l.decisionBudget],
      ['Scheduled decisions / use timers',l.decisionsQueued+' / '+l.dueActions],
      ['Current / peak overdue (game s)',fmt(l.oldestDecisionLagSeconds,1)+' / '+fmt(l.peakDecisionLagSeconds,1)]]);}
    $('activitiesPanel').hidden=!s.activities;
    if(s.activities){const v=s.activities;rows('activitiesStats',[
      ['Participants / traveling',v.participants+' / '+v.traveling],['Idle controllers / shop staff',v.stationary+' / '+v.working],
      ['Browsing / chatting Sims',v.browsing+' / '+v.chatting],['Claims / timers',v.claims+' / '+v.timers],
      ['Decisions / completed',v.decisions+' / '+v.completed],['Visits / departures',v.visits+' / '+v.departures],
      ['Browse starts / wanders',v.browses+' / '+v.wanders],['Cafe seat uses / dining starts',(v.sits??0)+' / '+(v.dines??0)],['Clerk chats / shopper chats',v.clerkChats+' / '+v.shopperChats],
      ['Activity plan failures',v.planFailures]]);}
    $('freeWalkPanel').hidden=!s.freeWalking;
    if(s.freeWalking){const f=s.freeWalking,c=f.surfaces;rows('freeWalkStats',[
      ['Paving / grass / parking',c.paving+' / '+c.grass+' / '+c.parking],
      ['Marked crossing / road',c.crosswalk+' / '+c.road],['Building floors',c.floor],
      ['Outside route strip / detouring',f.offCorridor+' / '+f.detouring],
      ['Strip departures / rejoins',f.departures+' / '+f.rejoins],['Grass entries',f.grassEntries],
      ['Road entries / unmarked entries',f.roadEntries+' / '+f.unmarkedEntries],
      ['Waiting at marked crossings',f.crossingWaiting??'—'],
      ['Crossing waits started / resumed / reconsidered',(f.crossingWaitStarts??0)+' / '+(f.crossingWaitResumed??0)+' / '+(f.crossingWaitExpired??0)],
      ['Normal crossing wait steps',f.crossingWaitSteps??0],
      ['Marked → unmarked / off-road → unmarked',(f.roadFromMarked??0)+' / '+(f.roadFromOffRoad??0)],
      ['Marked departure preference vetoes',f.markedDepartureVetoes??0],
      ...Object.entries(f.roadEntryReasons??{}).map(([reason,n])=>['Unmarked · '+reason.replaceAll('-',' '),n]),
      ['Detours started / reached / blocked',f.detours+' / '+f.detoursFinished+' / '+f.detoursBlocked],
      ['Road preference / approaching car vetoes',f.roadPreferenceWaits+' / '+f.approachingVehicleWaits],
      ['Vehicle pedestrian braking steps',f.driverBrakeSteps],['Unmarked-road yield steps',f.driverRoadYields],
      ...(f.expanded?[
        ['Expanded searches / failed / deferred',f.expanded.searches+' / '+f.expanded.searchFailures+' / '+f.expanded.searchDeferred],
        ['4 / 6 / 10 m searches',f.expanded.expanded4+' / '+f.expanded.expanded6+' / '+f.expanded.expanded10],
        ['Expanded search budget / tick',f.expanded.searchBudget],['Expanded swept probes',f.expanded.probes],
        ['Object-shaped / wide / vehicle-yield plans',f.expanded.shapedPlans+' / '+f.expanded.widePlans+' / '+f.expanded.yieldPlans],
        ['Expanded plans active / completed',f.expanded.active+' / '+f.expanded.completed],
        ['Expanded blocked / cancelled',f.expanded.blocked+' / '+f.expanded.cancelled],
        ['Approach changes / remembered obstacles invalidated',f.expanded.sideChanges+' / '+f.expanded.memoriesInvalidated],
        ['Sims remembering local obstacles',f.expanded.remembering],
        ['Reserved-crossing escapes / active Sims',f.expanded.reservedEscapes+' / '+f.expanded.escaping],
        ['Stopped-vehicle escape yield steps',f.expanded.egressYieldSteps]]:[])]);}
    $('recoveryPanel').hidden=!s.pedestrianRecovery;
    if(s.pedestrianRecovery){const r=s.pedestrianRecovery;rows('recoveryStats',[
      ['Tracked / stalled (2s+)',r.tracked+' / '+r.stalled],['Yield holding / retreating',r.yielding+' / '+r.retreating],
      ['Longest current / historical no progress',fmt(r.longestNoProgressSeconds,1)+' / '+fmt(r.maxNoProgressSeconds,1)+' s'],
      ['Steering / yield decisions',r.steers+' / '+r.yields],['Retreat starts / completed / aborted',r.retreats+' / '+r.retreatCompleted+' / '+r.retreatAborted],
      ['Scored decisions / queued requests',r.decisions+' / '+r.deferred],
      ['Decision budget / tick',r.decisionBudget??'—'],['Waiting for decision',r.decisionQueue??'—'],
      ['Oldest pending / max served wait',fmt(r.oldestDecisionWaitSeconds,2)+' / '+fmt(r.maxServedDecisionWaitSeconds,2)+' s'],
      ['Cancelled decision requests',r.cancelledDecisionRequests??'—'],['Look-ahead probes',r.lookaheads],
      ['Passing clearance checks / narrow',r.clearanceChecks+' / '+r.narrowPassages],
      ['Remembering Sims / obstructions',r.rememberingSims+' / '+r.rememberedObstructions],
      ['Remembered destinations / skipped',r.rememberedDestinations+' / '+r.rememberedGoalSkips],
      ['Alternative route checks / installed',r.routeAttempts+' / '+r.routeChanges],
      ['No alternative / deferred',r.routeUnavailable+' / '+r.routeDeferred],
      ['Destinations reconsidered',r.destinationsReconsidered],
      ...(r.stalls??[]).map(w=>[(w.name??'Sim')+' #'+w.id+' · '+fmt(w.secondsWithoutProgress,1)+' s',activityText(w.activity,w.phase)+' · '+(w.building??w.link??'—')+' · '+(w.blocker?'Body ahead #'+w.blocker.id:w.rememberedBlocker?.blocker?'Remembered #'+w.rememberedBlocker.blocker:w.lastVeto??w.mode)+(w.lastPlanFailure?' · Last failed route: '+w.lastPlanFailure.reason:'')])]);}
    $('trafficPanel').hidden=!s.traffic;
    if(s.traffic){const v=s.traffic;rows('trafficStats',[
      ['Distribution',v.distribution??'centralized'],['Vehicles within 220 m of center',v.centerVehicles??'—'],
      ['Cars / buses',v.cars+' / '+v.buses],['Moving / waiting',v.moving+' / '+v.waiting],
      ...(v.drivingLanes!==undefined?[['Driving lanes / closed loops',v.drivingLanes+' / '+v.loopLanes],['Vehicles on bends / stopped',v.onBends+' / '+v.waitingOnBends]]:[]),
      ['Committed turns / completed',v.committed+' / '+v.turnsCompleted],['Turn grants / compatible',v.grants+' / '+v.compatibleGrants],
      ['Alternate turns granted',v.alternateTurns??0],['Last turn completed',v.lastTurnSecondsAgo==null?'None yet':fmt(v.lastTurnSecondsAgo,1)+' s ago'],
      ...(v.driveThrough?[['Private service sites / visiting',v.driveThrough.sites+' / '+v.driveThrough.visiting],['Fuel Box sites / visiting',v.driveThrough.fuelSites+' / '+v.driveThrough.fuelVisiting],['Fuel entries / stops / completed',v.driveThrough.fuelEntered+' / '+v.driveThrough.fueled+' / '+v.driveThrough.fuelCompleted],['Drive-through entries / orders',(v.driveThrough.entered-v.driveThrough.fuelEntered)+' / '+v.driveThrough.ordered],['Drive-through pickups / completed',v.driveThrough.collected+' / '+(v.driveThrough.completed-v.driveThrough.fuelCompleted)],['Drive-through merge wait steps',v.driveThrough.mergeWaitSteps],['Drive-through bypasses (full / walkers)',v.driveThrough.fullBypass+' / '+v.driveThrough.pedestrianBypass]]:[]),
      ['Pedestrians waiting',v.pedestriansWaiting],['Vehicle-yield / pedestrian-yield steps',v.vehicleYields+' / '+v.pedestrianYields],
      ['Exit / conflict wait steps',v.exitWaits+' / '+v.conflictWaits],['Collision clearance vetoes',v.collisionStops],
      ['Longest vehicle / pedestrian wait',fmt(v.maxVehicleWaitSeconds,1)+' / '+fmt(v.maxPedestrianWaitSeconds,1)+' s']]);}
    if(local.environment){
      const {enabled,weathering:w,buildings:b,vehicles:v,atmosphere:a,gpuFrame:gpu,changedInWindow}=local.environment;
      const percent=n=>fmt(n*100,0)+'%';
      rows('environmentStats',[
        ['Effects',enabled?'On':'Off'],
        ['Ground / contact',percent(w.strength)+' / '+percent(b?.strength??v?.strength??0)],
        ['Distance haze / cloud cover',percent(a.haze)+' / '+percent(a.clouds)],
        ['Haze at 400 m',percent(a.hazeAt400m)],
        ['Direct sun through clouds',percent(a.sunTransmission)],
        ['Road repairs / curb sections',w.repairs+' / '+w.curbSegments],
        ['Weather / contact maps',fmt(w.dataBytes/1048576,2)+' / '+fmt((b?.atlasBytes??0)/1048576,2)+' MiB'],
        ['Contact layouts / furniture', (b?.layouts??0)+' / '+(b?.furniture??0).toLocaleString()],
        ['Contact batches / triangles',((b?.batches??0)+(v?.batches??0))+' / '+((b?.triangles??0)+2*(v?.instances??0)).toLocaleString()],
        ['Frame mean / p95 (ms)',changedInWindow?'Settings changed':!local.frame.n?'Waiting for frames':fmt(local.frame.mean,2)+' / '+fmt(local.frame.p95,2)],
        ['GPU frame mean',!gpu.supported?'Unavailable':gpu.n?fmt(gpu.meanMs,2)+' ms · '+gpu.n+' samples':'Waiting for samples']
      ]);
    }
    $('vehicleLightPanel').hidden=!vehicleView;
    if(vehicleView){
      const v=local.vehicleLighting;
      rows('vehicleLightStats',[
        ['Mode',{off:'Off',fixtures:'Fixtures only',full:'Full'}[v.mode]],
        ['Range / brightness',v.range+' m / '+fmt(v.brightness*100,0)+'%'],
        ['Obstruction / glow',(v.obstruction?'On':'Off')+' / '+(v.glow?'On':'Off')],
        ['Headlights on / braking',(v.litVehicles??0)+' / '+(v.brakingVehicles??0)],
        ['Vehicles casting beams',v.projectedVehicles??0],
        ['Blocked / total beams',(v.blockedBeams??0)+' / '+(v.beams??0)],
        ['Beam triangles / upload',(v.beamTriangles??0).toLocaleString()+' / '+fmt((v.beamUploadBytes??0)/1024,1)+' KiB'],
        ['Beam map',fmt((v.mapBytes??0)/1048576,1)+' MiB'],
        ['Map updates (total)',(v.mapUpdates??0).toLocaleString()],
        ['Shadow slots used',v.shadowSlots??0],
        ['Mean CPU per frame',Number.isFinite(v.cpuMs)?fmt(v.cpuMs,3)+' ms':'—']]);
    }
    rows('networkStats',[
      ['Encode mean / p95 / p99',timing(s.encode)],['Owner handoff p95',fmt(s.handoff?.p95,2)+' ms'],
      ['Published / target Hz',fmt(s.publicationHz)+' / '+(config?.publishHz??'—')],['Owner busy skips',s.publishSkip??'—'],['Sent / ACK Hz',fmt(t.sentHz)+' / '+fmt(t.ackHz)],
      ['Browser receive Hz',fmt(local.receivedHz)],['Arrival p95',fmt(local.arrival.p95,2)+' ms'],['Estimated pose age p95',fmt(local.age.p95,2)+' ms'],
      ['Packet sequence gaps',gaps],['Client skip / outstanding',(t.skipped??'—')+' / '+(t.outstanding??'—')],['Bytes received/s',fmt(bytes/duration/1024)+' KiB'],
      ['Host loop lag p95',fmt(t.hostLoop?.p95Ms,2)+' ms'],['Clock-sync RTT',fmt(local.rttMs,1)+' ms']]);
    const shadow=local.lighting.shadowPasses;
    rows('browserStats',[
      ['Drawing buffer',local.renderResolution.width+' × '+local.renderResolution.height],['Render pixel ratio',fmt(local.renderResolution.pixelRatio,2)],['Frame mean / p95 / p99',timing(local.frame)],['Decode p95',fmt(local.decode.p95,2)+' ms'],['Render mode',local.renderMode],['Camera draw calls',local.drawCalls],
      ['Shadow maps / sun maps this window',shadow.maps+' / '+shadow.sunMaps],
      ['Shadow calls / triangles this window',shadow.calls.toLocaleString()+' / '+shadow.triangles.toLocaleString()],
      ['Peak triangles per shadow map',shadow.peakTriangles.toLocaleString()],
      ['Shadow tiles / geometry MiB',(shadow.staticGeometry?.tiles??0)+' / '+fmt((shadow.staticGeometry?.bytes??0)/1048576)],
      ['Sky time / phase',timeLabel(local.sky.hour)+' · '+local.sky.phase+(local.sky.followClock?'':' (preview)')],
      ['Daylight / stars',fmt(local.sky.daylight*100,0)+'% / '+fmt(local.sky.stars*100,0)+'%'],
      ['Sun direction',local.sky.movingSun?'Moving':'Fixed'],
      ['Sun shadow strength',fmt(local.lighting.sunWeight*100,0)+'%'],
      ['Instant light radius',local.lighting.instantLightRadius+' m'],
      ['Changed maps queued',local.lighting.dirtyShadows],['Light selection lead',fmt(local.lighting.motionLeadMeters)+' m'],
      ['Powered ground sources',local.lighting.groundPowered??0],
      ['Approximate / powered lamps',(local.lighting.approximateLamps??0)+' / '+(local.lighting.poweredLamps??0)],
      ['Lighting quality',local.lighting.quality],['GPU lights / slots',local.lighting.active+' / '+local.lighting.slots],['Light handover / queued',local.lighting.retiring+' / '+local.lighting.pending],['Light selection',local.lighting.outdoor?'Exterior priority':'Normal'],['GPU texture units / varying vectors',local.lighting.maxTextures+' / '+local.lighting.maxVaryings],['GPU light range',local.lighting.range+' m'],['Approximate / powered ceiling lights',(local.lighting.approximateCeiling??0)+' / '+(local.lighting.poweredCeiling??0)],['Shadow map resolution',local.lighting.shadowMapSize+' px'],['Shadow refreshes (total)',local.lighting.shadowUpdates],['Camera triangles',local.triangles.toLocaleString()],['Instances',count],['GPU textures',local.textureCount],['Matrix bytes/update',local.instanceUploadBytes.toLocaleString()]]);
  }
  environmentChanged=false;
  history.push({timestamp:new Date().toISOString(),server:s,transport:t,client:local});
  if(history.length>60)history.shift();
  resetWindow();
}
setInterval(updateUI,1000);
$('export').onclick=()=>{
  const data={schema:1,timestamp:new Date().toISOString(),meta,world,config,localGraphics:{environment:{...environment.settings},vehicleLighting:{...vehicleLightControls.settings},visualTheme:themes.current?.theme.id??null,markerScale,interpolation,antialias:$('aa').checked,homeShadows:$('homeShadows').checked,homeShadowsActive:sun.shadow.intensity>0,lightingQuality:$('lightQuality').value,instantLightRadius,localLightStats:{...localLights.stats(),...daylight.stats(),...streetView?.groundLights.stats(),...buildingView?.lighting.lodStats(),maxTextures:renderer.capabilities.maxTextures,maxVaryings:renderer.capabilities.maxVaryings},grid:$('grid').checked,night:sunlight.phase==='night',sky:solar.stats(),uncapped:$('uncapped').checked,walkDebug:$('walkDebug').checked,vehicleDebug:$('vehicleDebug').checked,hideRoofs:$('hideRoofs').checked,pixelRatio:renderer.getPixelRatio(),renderResolution:renderResolutionStats()},
    browser:navigator.userAgent,server:serverStats,transport,client:local,windows:history};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='aisland-profile-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
const renderLoop=createRenderLoop(render);
$('uncapped').onchange=()=>{const enabled=$('uncapped').checked;renderLoop.setUncapped(enabled);$('fpsLabel').textContent=enabled?'Render/s':'FPS';history.length=0;shadowPasses.sample();gpuTimer.clear();resetWindow();};
connect();renderLoop.start();
