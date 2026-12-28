import {hitsRect} from '../shared/world.js';
import {windowHash} from '../shared/windows.js';
export const CURTAIN_ACTION=Object.freeze({reach:1.65,simCooldownSeconds:120,arrivalChance:8});
export class Curtains{
  constructor(k){
    this.k=k;this.windows=new Map();this.buildings=new Map();this.closedCount=0;this.sequence=0;this.dirty=new Map();
    this.playerChanges=0;this.simChanges=0;
    for(const b of k.world.streetGeometry.buildings){
      this.buildings.set(b.id,b);
      for(const w of b.windows){this.windows.set(w.id,{window:w,closed:w.closed,lastTick:-1});if(w.closed)this.closedCount++;}
    }
  }
  set(id,closed,source='player'){
    const state=this.windows.get(id);
    if(!state||typeof closed!=='boolean')throw Error('Invalid window or curtain state');
    if(state.closed===closed)return false;
    state.closed=closed;state.lastTick=this.k.tick;this.closedCount+=closed?1:-1;this.sequence++;
    if(source==='sim')this.simChanges++;else this.playerChanges++;
    this.dirty.set(id,{id,closed});return true;
  }
  reachDistance(i,w){
    const k=this.k,l=k.street.net.links[k.walkLink[i]];
    if(l?.kind!=='interior'||l.building!==w.building||l.level!==w.level||l.flight)return Infinity;
    const x=k.x[i],z=k.z[i],b=this.buildings.get(w.building);let best=Infinity;
    if(b.units&&k.residents?.people.get(k.id[i])?.home?.unitId!==w.unit)return Infinity;
    // Check the two curtain edges as well as the centre so that a broad
    // shopfront can be operated from a physically accessible end.
    for(const p of w.reachPoints){
      const d=Math.hypot(x-p.x,z-p.z);
      if(d<=CURTAIN_ACTION.reach&&d<best&&!b.walls.some(a=>a.level===w.level&&hitsRect(x,z,p.x,p.z,a,.02)))best=d;
    }
    return best;
  }
  canReach(i,w){return Number.isFinite(this.reachDistance(i,w));}
  setBySim(i,id,closed){
    const s=this.windows.get(id);
    if(!Number.isInteger(i)||i<0||i>=this.k.count||!s||!this.canReach(i,s.window))return false;
    return this.set(id,closed,'sim');
  }
  // Small live test action on genuine indoor destination arrival only.
  // No new trip, claim, schedule, per-actor tick, or movement RNG draw.
  arrived(i){
    const k=this.k,l=k.street.net.links[k.walkLink[i]];
    if(l?.kind!=='interior')return;
    const b=this.buildings.get(l.building);if(!b?.windows.length)return;
    if(windowHash(k.config.seed,k.id[i]+':'+k.tick+':curtain')%CURTAIN_ACTION.arrivalChance)return;
    let best=null,dist=Infinity;
    for(const w of b.windows){
      const s=this.windows.get(w.id);
      if(s.lastTick>=0&&k.tick-s.lastTick<CURTAIN_ACTION.simCooldownSeconds*k.config.hz)continue;
      const d=this.reachDistance(i,w);
      if(d<dist){best=s;dist=d;}
    }
    if(best)this.setBySim(i,best.window.id,!best.closed);
  }
  snapshot(){return {sequence:this.sequence,closed:[...this.windows].filter(([,s])=>s.closed).map(([id])=>id).sort()};}
  drain(){
    if(!this.dirty.size)return null;
    const changes=[...this.dirty.values()];this.dirty.clear();
    return {type:'curtain-state',revision:this.k.world.definition.revision,sequence:this.sequence,changes};
  }
  stats(){return {windows:this.windows.size,closed:this.closedCount,playerChanges:this.playerChanges,simChanges:this.simChanges};}
  verify(){
    let n=0;for(const [id,s] of this.windows){if(id!==s.window.id||typeof s.closed!=='boolean'||s.lastTick>this.k.tick)return false;if(s.closed)n++;}
    return n===this.closedCount&&this.playerChanges+this.simChanges===this.sequence;
  }
  digest(){return [this.sequence,this.playerChanges,this.simChanges,[...this.windows].map(([id,s])=>[id,s.closed,s.lastTick])];}
}
