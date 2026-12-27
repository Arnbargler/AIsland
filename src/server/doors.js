import {WALK_RADIUS} from '../shared/mobility.js';
import {DOOR_SWING_SECONDS,DOOR_PIVOT_Z,DOOR_THICKNESS,doorLeafWidth} from '../shared/doors.js';

const margin=WALK_RADIUS+DOOR_THICKNESS+DOOR_PIVOT_Z;

// Door leaves swing onto the porch. A route that will actually use the
// portal awakens its door one swing ahead. Any body in the sweep keeps it
// open even if that Sim has stopped, changed routes or abandoned a trip.
export class Doors {
  constructor(k){
    this.k=k;this.sequence=0;this.dirty=new Map();this.waiting=new Set();
    this.doors=new Map();this.byLink=new Array(k.street.net.links.length);
    const buildings=new Map();
    for(const b of k.world.streetGeometry.buildings){
      const {id,center,width}=b.door;
      const d={id,center,front:b.front,right:b.right,side:width/2+margin,reach:doorLeafWidth(b.door)+margin,portal:-1,
        open:false,held:false,closeAt:0};
      this.doors.set(id,d);buildings.set(b.id,d);
    }
    k.street.net.links.forEach((l,index)=>{
      const d=buildings.get(l.building??l.shopApproach??l.homeApproach);
      if(!d)return;
      this.byLink[index]=d;
      if(l.kind==='doorway')d.portal=index;
    });
  }
  change(d,open,held){
    if(open===d.open&&held===d.held)return;
    d.open=open;d.held=held;this.sequence++;
    if(open&&!held)this.waiting.add(d);else this.waiting.delete(d);
    this.dirty.set(d.id,{id:d.id,open,held});
  }
  needsClearance(d,i,x,z){
    const dx=x-d.center.x,dz=z-d.center.z,k=this.k;
    const depth=dx*d.front.x+dz*d.front.z;
    if(Math.abs(dx*d.right.x+dz*d.right.z)>d.side)return false;
    if(depth>=-margin&&depth<=d.reach)return true;
    // Allow a little lead for the tick, wire and client interpolation.
    const lead=k.speed[i]*(DOOR_SWING_SECONDS+.13);
    if(depth< -margin-lead||depth>d.reach+lead||!k.active[i])return false;
    const step=k.street.routes[i][k.walkCursor[i]+(k.walkLink[i]===d.portal?0:1)];
    if(step?.link!==d.portal)return false;
    const goal=(step.x-d.center.x)*d.front.x+(step.z-d.center.z)*d.front.z;
    // A Sim visiting the porch switch from inside won't cross the door.
    return depth<0?goal>=-margin:goal<=d.reach;
  }
  moved(i,x,z){
    const k=this.k,d=this.byLink[k.walkLink[i]];
    if(!d||!this.needsClearance(d,i,x,z))return;
    d.closeAt=k.tick+k.config.hz;
    if(!d.open)this.change(d,true,false);
  }
  occupied(d){
    // Query only when attempting to close. Include stopped occupants,
    // people queued at the portal and unrelated walkers in the swing area.
    const k=this.k,g=k.grid,{x,z}=d.center,r=d.reach*Math.SQRT2+1;
    const lastCol=g.col(x+r),lastRow=g.row(z+r),firstCol=g.col(x-r);
    for(let row=g.row(z-r);row<=lastRow;row++)for(let col=firstCol;col<=lastCol;col++){
      for(let i=g.head[row*g.width+col];i!==-1;i=g.next[i]){
        if(this.needsClearance(d,i,k.x[i],k.z[i]))return true;
      }
    }
    return false;
  }
  advance(){
    for(const d of this.waiting)if(d.closeAt<=this.k.tick){
      if(this.occupied(d))d.closeAt=this.k.tick+this.k.config.hz;
      else this.change(d,false,false);
    }
  }
  set(id,held){
    const d=this.doors.get(id);
    if(!d||typeof held!=='boolean')throw Error('Invalid exterior door or hold state');
    if(d.held===held)return;
    if(!held&&this.occupied(d))d.closeAt=this.k.tick+this.k.config.hz;
    this.change(d,held||d.closeAt>this.k.tick,held);
  }
  snapshot(){
    const open=[],held=[];
    for(const d of this.doors.values()){if(d.open)open.push(d.id);if(d.held)held.push(d.id);}
    return {sequence:this.sequence,open:open.sort(),held:held.sort()};
  }
  drain(){
    if(!this.dirty.size)return null;
    const changes=[...this.dirty.values()];this.dirty.clear();
    return {type:'door-state',revision:this.k.world.definition.revision,sequence:this.sequence,changes};
  }
  stats(){
    let held=0;for(const d of this.doors.values())if(d.held)held++;
    return {total:this.doors.size,open:this.waiting.size+held,held};
  }
  verify(){
    for(const d of this.doors.values()){
      if(d.portal<0||d.open!==(d.held||this.waiting.has(d))||this.waiting.has(d)!==(!d.held&&d.closeAt>this.k.tick))return false;
    }
    return true;
  }
  digest(){
    return [this.sequence,[...this.doors.values()].map(d=>[d.id,d.open,d.held,d.closeAt])];
  }
}
