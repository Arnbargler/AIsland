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
export function chooseSources(sources,position,focus,limit,previous=new Set(),quality=LIGHT_QUALITY.high16,outdoor=false,lead=null){
  if(!limit||position.y>=quality.altitude)return [];
  // Outdoor night inspection: guarantee useful lead distance for the
  // nearest street/porch sources even when many indoor lamps are powered.
  // Empty category capacity is always filled by the normal ranked list.
  const chosen=[],street=[],porch=[],streetBudget=outdoor?Math.ceil(limit/3):0,porchBudget=outdoor?Math.floor(limit/4):0;
  // Rank along the path of travel, but protect nearby sources. Eligibility
  // and the actual strength of the light always use the current camera.
  const ahead=lead&&lead.lengthSq()>0,eye=ahead&&new THREE.Vector3().addVectors(position,lead),target=ahead&&new THREE.Vector3().addVectors(focus,lead);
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
    // A small shaded lamp keeps its room-local light without a map. At
    // equal distance give a wider ceiling or window pool the shadow first.
    const weight=s.kind==='ceiling'?.78:s.kind==='lamp'?1.65:s.kind==='window-in'||s.kind==='window-out'?1.15:1;
    // A source currently at the eye/target is never ranked farther than
    // 1.5 times its actual distance, even at maximum pan speed.
    const ranked=ahead?Math.min(d*1.5**2,sourceDistance2(s,eye,target)):d;
    const score=(ranked+4)*weight*(previous.has(s.id)?.68:1);
    const entry={s,score};insert(chosen,entry,limit);
    if(s.kind==='street')insert(street,entry,streetBudget);
    if(s.kind==='porch')insert(porch,entry,porchBudget);
  }
  const reserved=[...street,...porch].map(v=>v.s),ids=new Set(reserved.map(s=>s.id));
  return reserved.concat(chosen.filter(v=>!ids.has(v.s.id)).map(v=>v.s)).slice(0,limit);
}
export function makeLocalLights(){
  const group=new THREE.Group(),slots=[],coverage=new Map();
  const previousEye=new THREE.Vector3(),previousTarget=new THREE.Vector3(),lead=new THREE.Vector3(),lastLead=new THREE.Vector3(),aim=new THREE.Vector3();
  let motionTime=-Infinity;
  function predict(now,position,focus){
    const seconds=(now-motionTime)/1000;
    const dx=focus.x-previousTarget.x,dz=focus.z-previousTarget.z;
    const d2=dx*dx+dz*dz;
    // Walking and panning translate the target with the eye. Orbiting about
    // a fixed target, mouse look, camera jumps and tab resumes cannot point
    // the forecast in a spurious direction.
    if(seconds<=0||seconds>.25||d2>36||dist2(position,previousEye)>36){
      lead.set(0,0,0);
    }else if(d2>0||lead.lengthSq()>0){
      const aligned=dx*(position.x-previousEye.x)+dz*(position.z-previousEye.z)>.25*d2;
      // A busy pool takes one second to retire the old source, then half
      // another second to reach half power. Smooth jitter and cap long pans.
      const scale=aligned&&d2>(.25*seconds)**2?Math.min(1.5/seconds,30/Math.sqrt(d2)):0;
      const t=1-Math.exp(-seconds/.18);
      lead.x+=(dx*scale-lead.x)*t;lead.z+=(dz*scale-lead.z)*t;
      if(!scale&&lead.lengthSq()<.01)lead.set(0,0,0);
    }
    motionTime=now;previousEye.copy(position);previousTarget.copy(focus);
  }
  let quality='high16',lastScan=-Infinity,version=-1,lastFocus=new THREE.Vector3(Infinity,0,0),lastPosition=new THREE.Vector3(Infinity,0,0),shadowUpdates=0;
  let sources=[],available=new Map(),desired=[],desiredIds=new Set(),lastOutdoor=false,dirty=true;
  let switchEvent=null;
  function configure(next){
    if(!Object.hasOwn(LIGHT_QUALITY,next))next='high16';
    quality=next;const q=LIGHT_QUALITY[quality];
    for(const slot of slots){slot.light.dispose();group.remove(slot.light,slot.light.target);}
    slots.length=0;coverage.clear();desired=[];desiredIds.clear();switchEvent=null;lastOutdoor=false;
    for(let i=0;i<q.count;i++){
      const light=new THREE.SpotLight(0xffffff,0,7,1.25,.55,2);
      light.name='nearby-light-'+i;light.castShadow=true;
      const sh=light.shadow;sh.mapSize.set(q.map,q.map);sh.camera.near=.075;sh.bias=-.00012;sh.normalBias=.012;sh.radius=2;
      sh.autoUpdate=false;sh.needsUpdate=false;group.add(light,light.target);slots.push({light,id:null,source:null,lastShadow:-Infinity,shadowDirty:false,mixFrom:0,mixTo:0,mixAt:0});
    }
    motionTime=-Infinity;lead.set(0,0,0);lastLead.set(0,0,0);
    dirty=true;lastScan=-Infinity;version=-1;
  }
  configure(quality);
  function setSources(next,changedIds,radius=0){
    const previous=available;
    sources=next;available=new Map(next.filter(s=>s.intensity>0).map(s=>[s.id,s]));dirty=true;
    switchEvent=null;
    if(radius>0&&changedIds?.size){
      // Coalesce rapid toggles between frames. A net-zero power change
      // should leave the original map and any ongoing fade alone.
      const ids=new Set();
      for(const id of changedIds)if(previous.get(id)?.intensity!==available.get(id)?.intensity)ids.add(id);
      if(ids.size)switchEvent={ids,radius,previous};
    }
  }
  function invalidate(){dirty=true;for(const s of slots)if(s.id){s.lastShadow=-Infinity;s.shadowDirty=true;}}
  function refreshShadow(slot,now){
    slot.light.shadow.needsUpdate=true;slot.shadowDirty=false;slot.lastShadow=now;shadowUpdates++;
  }
  const blend=(slot,now)=>slot.mixFrom+(slot.mixTo-slot.mixFrom)*smooth(0,LIGHT_HANDOVER_MS,now-slot.mixAt);
  function setGoal(slot,goal,now){
    if(slot.mixTo===goal)return;
    slot.mixFrom=blend(slot,now);slot.mixTo=goal;slot.mixAt=now;
  }
  function clearSlot(slot){
    slot.id=null;slot.source=null;slot.light.intensity=0;slot.light.shadow.needsUpdate=false;slot.shadowDirty=false;slot.mixFrom=slot.mixTo=0;
  }
  function applySource(slot,source,now){
    const light=slot.light,assigned=slot.id!==source.id;
    if(assigned){slot.id=source.id;slot.mixFrom=0;slot.mixTo=1;slot.mixAt=now;}
    slot.source=source;light.color.setHex(source.color);slot.color=source.color;light.penumbra=source.penumbra;
    // A curtain or power change can replace all source objects in a house
    // without moving a single shadow camera or changing its depth range.
    aim.addVectors(source.position,source.direction);
    if(!assigned&&light.position.equals(source.position)&&light.target.position.equals(aim)&&light.distance===source.range&&light.angle===source.angle)return;
    light.position.copy(source.position);light.target.position.copy(aim);
    light.distance=source.range;light.angle=source.angle;light.decay=2;
    light.shadow.camera.far=source.range+.1;light.shadow.camera.updateProjectionMatrix();
    refreshShadow(slot,now);
  }
  function update(now,position,focus,renderer,sourceVersion=0,outdoor=false,hasChanges=null){
    const q=LIGHT_QUALITY[quality];if(!q.count)return;
    predict(now,position,focus);
    const moved=dist2(position,lastPosition)>1.5**2||dist2(focus,lastFocus)>1.5**2||
      dist2(lead,lastLead)>1.5**2||(lead.lengthSq()===0&&lastLead.lengthSq()>0);
    let assign=dirty||version!==sourceVersion||outdoor!==lastOutdoor||moved&&now-lastScan>=200;
    if(assign){
      const previousIds=desiredIds;
      desired=chooseSources(sources,position,focus,q.count,desiredIds,q,outdoor,lead);
      desiredIds=new Set(desired.map(s=>s.id));
      if(switchEvent){
        const {ids,radius,previous}=switchEvent;
        // On switch-off restore nearby displaced lights immediately, up
        // to the number of maps actually freed by that switch. Leave
        // existing handovers and newly powered distant lights alone.
        let freed=slots.filter(s=>ids.has(s.id)&&!available.has(s.id)).length;
        for(const s of desired){
          if(!freed)break;
          if(!previousIds.has(s.id)&&previous.has(s.id)&&!ids.has(s.id)&&dist2(s.position,position)<=radius**2){
            ids.add(s.id);freed--;
          }
        }
      }
      for(const slot of slots)if(slot.source){
        const source=available.get(slot.id);
        // Actual switch-off / circuit changes remain immediate, unlike LOD.
        if(!source){clearSlot(slot);continue;}
        if(dirty||version!==sourceVersion||slot.source!==source)applySource(slot,source,now);
        setGoal(slot,desiredIds.has(slot.id)?1:0,now);
      }
      lastPosition.copy(position);lastFocus.copy(focus);lastLead.copy(lead);lastScan=now;version=sourceVersion;lastOutdoor=outdoor;dirty=false;
    }
    // Fade an evicted still-powered light down before reusing its map.
    // The complementary fallback receives that same weight every frame.
    // A reselected retiring source reverses smoothly without a new map.
    for(const slot of slots)if(slot.source&&slot.mixTo===0&&(blend(slot,now)<=0||position.y>=q.altitude||sourceDistance2(slot.source,position,focus)>=q.range**2)){
      clearSlot(slot);assign=true;
    }
    // Finish the selected switch contributions on this frame. A window
    // receiving both street and porch light may already own its map.
    if(switchEvent){
      const retiring=slots.filter(s=>s.source&&s.mixTo===0).sort((a,b)=>
        blend(a,now)-blend(b,now)||sourceDistance2(b.source,position,focus)-sourceDistance2(a.source,position,focus));
      for(const source of desired)if(switchEvent.ids.has(source.id)){
        const slot=slots.find(s=>s.id===source.id)??slots.find(s=>s.id===null)??retiring.shift();
        if(!slot)break;
        if(slot.id!==source.id)applySource(slot,source,now);
        slot.mixFrom=slot.mixTo=1;
      }
      switchEvent=null;
    }
    // The desired set can only gain a slot after a scan or a retirement.
    if(assign)for(const source of desired){
      if(slots.some(s=>s.id===source.id))continue;
      const slot=slots.find(s=>s.id===null);if(!slot)break;
      applySource(slot,available.get(source.id)??source,now);
    }
    coverage.clear();
    let due=null;
    for(const slot of slots)if(slot.source){
      const distance=Math.sqrt(sourceDistance2(slot.source,position,focus));
      const weight=(1-smooth(q.fadeStart,q.range,distance))*(1-smooth(q.altitude-25,q.altitude,position.y))*blend(slot,now);
      // Sky tint changes independently of membership and shadow geometry.
      if(slot.color!==slot.source.color){slot.color=slot.source.color;slot.light.color.setHex(slot.color);}
      slot.light.intensity=slot.source.intensity*weight;
      if(weight>0)coverage.set(slot.id,weight);
      // Changes include the old and new footprints of moving casters.
      // Latch them until this map wins the one-refresh-per-frame budget.
      const p=slot.source.position;
      if(!slot.shadowDirty&&slot.lastShadow!==now&&hasChanges?.(p.x,p.z,slot.source.range))slot.shadowDirty=true;
      if(slot.shadowDirty&&now-slot.lastShadow>=q.refresh&&(!due||slot.lastShadow<due.lastShadow))due=slot;
    }
    if(due)refreshShadow(due,now);
    if(slots.some(s=>s.light.shadow.needsUpdate))renderer.shadowMap.needsUpdate=true;
  }
  function stats(){return {quality,slots:slots.length,active:slots.filter(s=>s.id).length,retiring:slots.filter(s=>s.id&&s.mixTo===0).length,pending:desired.filter(s=>!slots.some(slot=>slot.id===s.id)).length,outdoor:lastOutdoor,shadowMapSize:LIGHT_QUALITY[quality].map,shadowUpdates,dirtyShadows:slots.filter(s=>s.shadowDirty).length,motionLeadMeters:lead.length(),range:LIGHT_QUALITY[quality].range,fadeStart:LIGHT_QUALITY[quality].fadeStart,activeKinds:slots.filter(s=>s.id).map(s=>s.source.kind)};}
  function dispose(){for(const s of slots){s.light.dispose();}slots.length=0;coverage.clear();group.clear();group.removeFromParent();}
  return {group,configure,setSources,invalidate,update,stats,dispose,slots,coverage};
}
