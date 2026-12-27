// Actual GPU lighting: fixed-size pool of shadowed Three.js spotlights.
// Stable slots keep shader light/shadow counts constant while roaming.
// Sources are client-only views of the authoritative circuits.
import * as THREE from 'three';
const HIGH={count:8,map:1024,refresh:125,range:135,fadeStart:95,altitude:160,minTextures:14,minVaryings:24};
export const LIGHT_QUALITY=Object.freeze({
  high16:{...HIGH,count:16,minTextures:22,minVaryings:28},
  high:HIGH,
  balanced:{count:4,map:512,refresh:250,range:90,fadeStart:65,altitude:120,minTextures:8,minVaryings:12},
  distant:{count:0,map:0,refresh:Infinity,range:0,fadeStart:0,altitude:0,minTextures:0,minVaryings:0}
});
// Leave room for material/room lookup textures, the sun shadow, and
// non-shadow varyings; never silently substitute unshadowed extra slots.
export function supportsLightQuality(quality,caps){
  const q=LIGHT_QUALITY[quality];
  return !!q&&caps.maxTextures>=q.minTextures&&caps.maxVaryings>=q.minVaryings;
}
export function supportedLightQuality(requested,caps){
  if(supportsLightQuality(requested,caps))return requested;
  return ['high','balanced','distant'].find(q=>supportsLightQuality(q,caps))??'distant';
}
export const LIGHT_HANDOVER_MS=1000;
const dist2=(p,q)=>(p.x-q.x)**2+(p.y-q.y)**2+(p.z-q.z)**2;
const sourceDistance2=(s,position,focus)=>Math.min(dist2(s.position,position),dist2(s.position,focus)*1.15);
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function chooseSources(sources,position,focus,limit,previous=new Set(),quality=LIGHT_QUALITY.high16,outdoor=false){
  if(!limit||position.y>=quality.altitude)return [];
  // Outdoor night inspection: guarantee useful lead distance for the
  // nearest street/porch sources even when many indoor lamps are powered.
  // Empty category capacity is always filled by the normal ranked list.
  const chosen=[],street=[],porch=[],streetBudget=outdoor?Math.ceil(limit/3):0,porchBudget=outdoor?Math.floor(limit/4):0;
  const insert=(list,entry,n)=>{
    if(!n)return;
    const i=list.findIndex(p=>entry.score<p.score||entry.score===p.score&&entry.s.id<p.s.id);
    if(i>=0)list.splice(i,0,entry);else if(list.length<n)list.push(entry);
    if(list.length>n)list.pop();
  };
  for(const s of sources){
    if(!(s.intensity>0))continue;
    const d=sourceDistance2(s,position,focus);
    if(d>=quality.range**2)continue;
    const weight=s.kind==='ceiling'?.78:s.kind==='window-in'||s.kind==='window-out'?1.15:1;
    const score=(d+4)*weight*(previous.has(s.id)?.68:1);
    const entry={s,score};insert(chosen,entry,limit);
    if(s.kind==='street')insert(street,entry,streetBudget);
    if(s.kind==='porch')insert(porch,entry,porchBudget);
  }
  const reserved=[...street,...porch].map(v=>v.s),ids=new Set(reserved.map(s=>s.id));
  return reserved.concat(chosen.filter(v=>!ids.has(v.s.id)).map(v=>v.s)).slice(0,limit);
}
export function makeLocalLights(){
  const group=new THREE.Group(),slots=[],coverage=new Map();
  let quality='high16',lastScan=-Infinity,version=-1,lastFocus=new THREE.Vector3(Infinity,0,0),lastPosition=new THREE.Vector3(Infinity,0,0),shadowUpdates=0;
  let sources=[],available=new Map(),desired=[],desiredIds=new Set(),lastOutdoor=false,dirty=true;
  function configure(next){
    if(!Object.hasOwn(LIGHT_QUALITY,next))next='high16';
    quality=next;const q=LIGHT_QUALITY[quality];
    for(const slot of slots){slot.light.dispose();group.remove(slot.light,slot.light.target);}
    slots.length=0;coverage.clear();desired=[];desiredIds.clear();lastOutdoor=false;
    for(let i=0;i<q.count;i++){
      const light=new THREE.SpotLight(0xffffff,0,7,1.25,.55,2);
      light.name='nearby-light-'+i;light.castShadow=true;
      const sh=light.shadow;sh.mapSize.set(q.map,q.map);sh.camera.near=.075;sh.bias=-.00012;sh.normalBias=.012;sh.radius=2;
      sh.autoUpdate=false;sh.needsUpdate=false;group.add(light,light.target);slots.push({light,id:null,source:null,lastShadow:-Infinity,mixFrom:0,mixTo:0,mixAt:0});
    }
    dirty=true;lastScan=-Infinity;version=-1;
  }
  configure(quality);
  function setSources(next){sources=next;available=new Map(next.filter(s=>s.intensity>0).map(s=>[s.id,s]));dirty=true;}
  function invalidate(){dirty=true;for(const s of slots)if(s.id)s.lastShadow=-Infinity;}
  function refreshShadow(slot,now){
    slot.light.shadow.needsUpdate=true;slot.lastShadow=now;shadowUpdates++;
  }
  const blend=(slot,now)=>slot.mixFrom+(slot.mixTo-slot.mixFrom)*smooth(0,LIGHT_HANDOVER_MS,now-slot.mixAt);
  function setGoal(slot,goal,now){
    if(slot.mixTo===goal)return;
    slot.mixFrom=blend(slot,now);slot.mixTo=goal;slot.mixAt=now;
  }
  function clearSlot(slot){
    slot.id=null;slot.source=null;slot.light.intensity=0;slot.light.shadow.needsUpdate=false;slot.mixFrom=slot.mixTo=0;
  }
  function applySource(slot,source,now){
    const light=slot.light;
    if(slot.id!==source.id){slot.id=source.id;slot.mixFrom=0;slot.mixTo=1;slot.mixAt=now;}
    slot.source=source;light.position.copy(source.position);light.target.position.copy(source.position).add(source.direction);light.color.setHex(source.color);
    light.distance=source.range;light.angle=source.angle;light.penumbra=source.penumbra;light.decay=2;
    light.shadow.camera.far=source.range+.1;light.shadow.camera.updateProjectionMatrix();
    refreshShadow(slot,now);
  }
  function update(now,position,focus,renderer,sourceVersion=0,outdoor=false){
    const q=LIGHT_QUALITY[quality];if(!q.count)return;
    const moved=dist2(position,lastPosition)>1.5**2||dist2(focus,lastFocus)>1.5**2;
    if(dirty||version!==sourceVersion||outdoor!==lastOutdoor||moved&&now-lastScan>=200){
      desired=chooseSources(sources,position,focus,q.count,desiredIds,q,outdoor);
      desiredIds=new Set(desired.map(s=>s.id));
      for(const slot of slots)if(slot.source){
        const source=available.get(slot.id);
        // Actual switch-off / circuit changes remain immediate, unlike LOD.
        if(!source){clearSlot(slot);continue;}
        if(slot.source!==source)applySource(slot,source,now);
        setGoal(slot,desiredIds.has(slot.id)?1:0,now);
      }
      lastPosition.copy(position);lastFocus.copy(focus);lastScan=now;version=sourceVersion;lastOutdoor=outdoor;dirty=false;
    }
    // Fade an evicted still-powered light down before reusing its map.
    // The complementary fallback receives that same weight every frame.
    // A reselected retiring source reverses smoothly without a new map.
    for(const slot of slots)if(slot.source&&slot.mixTo===0&&(blend(slot,now)<=0||position.y>=q.altitude||sourceDistance2(slot.source,position,focus)>=q.range**2))clearSlot(slot);
    for(const source of desired){
      if(slots.some(s=>s.id===source.id))continue;
      const slot=slots.find(s=>s.id===null);if(!slot)break;
      applySource(slot,available.get(source.id)??source,now);
    }
    coverage.clear();
    for(const slot of slots)if(slot.source){
      const distance=Math.sqrt(sourceDistance2(slot.source,position,focus));
      const weight=(1-smooth(q.fadeStart,q.range,distance))*(1-smooth(q.altitude-25,q.altitude,position.y))*blend(slot,now);
      slot.light.intensity=slot.source.intensity*weight;
      if(weight>0)coverage.set(slot.id,weight);
    }
    // Moving people/vehicles get regularly refreshed shadows; stagger the
    // periodic work to avoid a burst of eight separate passes per frame.
    const due=slots.filter(s=>s.id&&now-s.lastShadow>=q.refresh).sort((a,b)=>a.lastShadow-b.lastShadow)[0];
    if(due)refreshShadow(due,now);
    if(slots.some(s=>s.light.shadow.needsUpdate))renderer.shadowMap.needsUpdate=true;
  }
  function stats(){return {quality,slots:slots.length,active:slots.filter(s=>s.id).length,retiring:slots.filter(s=>s.id&&s.mixTo===0).length,pending:desired.filter(s=>!slots.some(slot=>slot.id===s.id)).length,outdoor:lastOutdoor,shadowMapSize:LIGHT_QUALITY[quality].map,shadowUpdates,range:LIGHT_QUALITY[quality].range,fadeStart:LIGHT_QUALITY[quality].fadeStart,activeKinds:slots.filter(s=>s.id).map(s=>s.source.kind)};}
  function dispose(){for(const s of slots){s.light.dispose();}slots.length=0;coverage.clear();group.clear();group.removeFromParent();}
  return {group,configure,setSources,invalidate,update,stats,dispose,slots,coverage};
}
