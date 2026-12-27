// Actual GPU lighting: fixed-size pool of shadowed Three.js spotlights.
// Stable slots keep shader light/shadow counts constant while roaming.
// Sources are client-only views of the authoritative circuits.
import * as THREE from 'three';
export const LIGHT_QUALITY=Object.freeze({high:{count:8,map:1024,refresh:125},balanced:{count:4,map:512,refresh:250},distant:{count:0,map:0,refresh:Infinity}});
const dist2=(p,q)=>(p.x-q.x)**2+(p.y-q.y)**2+(p.z-q.z)**2;
export function chooseSources(sources,position,focus,limit,previous=new Set()){
  if(!limit||position.y>75)return [];
  // Close camera and inspection/orbit focus receive priority. Hysteresis
  // avoids swapping two equally distant lamps each time the camera moves.
  const chosen=[];
  for(const s of sources){
    if(!(s.intensity>0))continue;
    const d=Math.min(dist2(s.position,position),dist2(s.position,focus)*1.15);
    if(d>36*36)continue;
    const weight=s.kind==='ceiling'?.78:s.kind==='window-in'||s.kind==='window-out'?1.15:1;
    const score=(d+4)*weight*(previous.has(s.id)?.78:1);
    const entry={s,score};
    const i=chosen.findIndex(p=>score<p.score||score===p.score&&s.id<p.s.id);
    if(i>=0)chosen.splice(i,0,entry);else if(chosen.length<limit)chosen.push(entry);
    if(chosen.length>limit)chosen.pop();
  }
  return chosen.map(v=>v.s);
}
export function makeLocalLights(){
  const group=new THREE.Group(),slots=[];
  let quality='high',lastScan=-Infinity,version=-1,lastFocus=new THREE.Vector3(Infinity,0,0),lastPosition=new THREE.Vector3(Infinity,0,0),shadowUpdates=0;
  let sources=[],dirty=true;
  function configure(next){
    if(!Object.hasOwn(LIGHT_QUALITY,next))next='high';
    quality=next;const q=LIGHT_QUALITY[quality];
    for(const slot of slots){slot.light.dispose();group.remove(slot.light,slot.light.target);}
    slots.length=0;
    for(let i=0;i<q.count;i++){
      const light=new THREE.SpotLight(0xffffff,0,7,1.25,.55,2);
      light.name='nearby-light-'+i;light.castShadow=true;
      const sh=light.shadow;sh.mapSize.set(q.map,q.map);sh.camera.near=.075;sh.bias=-.00012;sh.normalBias=.012;sh.radius=2;
      sh.autoUpdate=false;sh.needsUpdate=false;group.add(light,light.target);slots.push({light,id:null,source:null,lastShadow:-Infinity});
    }
    dirty=true;lastScan=-Infinity;version=-1;
  }
  configure(quality);
  function setSources(next){sources=next;dirty=true;}
  function invalidate(){dirty=true;for(const s of slots)if(s.id)s.lastShadow=-Infinity;}
  function refreshShadow(slot,now){
    slot.light.shadow.needsUpdate=true;slot.lastShadow=now;shadowUpdates++;
  }
  function update(now,position,focus,renderer,sourceVersion=0){
    const q=LIGHT_QUALITY[quality];if(!q.count)return;
    const moved=dist2(position,lastPosition)>1.5**2||dist2(focus,lastFocus)>1.5**2;
    // React immediately to a switch/curtain, day/night or geometry change.
    // Small camera motion is sampled at 5 Hz, not on every render submission.
    if(dirty||version!==sourceVersion||moved&&now-lastScan>=200){
      const selected=chooseSources(sources,position,focus,q.count,new Set(slots.map(s=>s.id))),byId=new Map(selected.map(s=>[s.id,s]));
      for(const slot of slots)if(slot.id&&!byId.has(slot.id)){slot.id=null;slot.source=null;slot.light.intensity=0;slot.light.shadow.needsUpdate=false;}
      for(const source of selected){
        const slot=slots.find(s=>s.id===source.id)??slots.find(s=>s.id===null);
        const changed=slot.id!==source.id||slot.source!==source;
        if(!changed)continue;
        const light=slot.light;slot.id=source.id;slot.source=source;
        light.position.copy(source.position);light.target.position.copy(source.position).add(source.direction);light.color.setHex(source.color);light.intensity=source.intensity;
        light.distance=source.range;light.angle=source.angle;light.penumbra=source.penumbra;light.decay=2;
        light.shadow.camera.far=source.range+.1;light.shadow.camera.updateProjectionMatrix();
        // Never display the previous source's shadow map on a reused slot.
        refreshShadow(slot,now);
      }
      lastPosition.copy(position);lastFocus.copy(focus);lastScan=now;version=sourceVersion;dirty=false;
    }
    // Moving people/vehicles get regularly refreshed shadows; stagger the
    // periodic work to avoid a burst of eight separate passes per frame.
    const due=slots.filter(s=>s.id&&now-s.lastShadow>=q.refresh).sort((a,b)=>a.lastShadow-b.lastShadow)[0];
    if(due)refreshShadow(due,now);
    if(slots.some(s=>s.light.shadow.needsUpdate))renderer.shadowMap.needsUpdate=true;
  }
  function stats(){return {quality,slots:slots.length,active:slots.filter(s=>s.id).length,shadowMapSize:LIGHT_QUALITY[quality].map,shadowUpdates,activeKinds:slots.filter(s=>s.id).map(s=>s.source.kind)};}
  function dispose(){for(const s of slots){s.light.dispose();}slots.length=0;group.clear();group.removeFromParent();}
  return {group,configure,setSources,invalidate,update,stats,dispose,slots};
}
