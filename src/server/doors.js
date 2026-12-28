import {contains} from '../shared/planar.js';
import {WALK_RADIUS} from '../shared/mobility.js';
import {exteriorDoorFrames,DOOR_REACH,DOOR_SWING_SECONDS,DOOR_HALF_DEPTH,doorLeafWidth,doorPivotZ,doorSwingSign,doorExtent,crossesDoor} from '../shared/doors.js';
import {profileHash,residentPersonality} from './personality.js';

const margin=WALK_RADIUS+DOOR_HALF_DEPTH+.01;
const rebellious=traits=>traits.rebelliousness>=90;
const depth=(d,x,z)=>(x-d.center.x)*d.front.x+(z-d.center.z)*d.front.z;
const lateral=(d,x,z)=>(x-d.center.x)*d.right.x+(z-d.center.z)*d.right.z;

// One deterministic choice per actual crossing. A missed close stays missed,
// without consuming a movement RNG draw or rerolling every simulation tick.
export function leavesDoorOpen(seed,id,traits,doorId,crossing){
  return rebellious(traits)&&profileHash(seed,id,'door:'+doorId+':'+crossing)%100<10+.25*traits.laziness;
}

export class Doors {
  constructor(k){
    this.k=k;this.sequence=0;this.dirty=new Map();this.waiting=new Set();
    this.leftOpen=0;this.closedByOthers=0;
    this.doors=new Map();this.byLink=new Array(k.street.net.links.length);
    const buildings=new Map();
    for(const b of k.world.streetGeometry.buildings.flatMap(exteriorDoorFrames)){
      const {id,center,width,slide=0,hinge=-1,leaves}=b.door;
      const pivot=doorPivotZ(b),tip=pivot+doorSwingSign(b)*doorLeafWidth(b.door);
      // The pull of an open slider sits on the trailing edge, by the jamb.
      const pull=slide?slide-Math.sign(slide)*width/2:(leaves===2?1:hinge)*width/2;
      // Open only at the aperture, but check the full track for clearance.
      const side=width/2+margin;
      const d={id,b,level:b.door.level??0,home:b.kind==='home',center,front:b.front,right:b.right,side,portal:-1,
        leftEdge:Math.min(0,slide)-side,rightEdge:Math.max(0,slide)+side,search:doorExtent(b)+margin*Math.SQRT2+1,
        inside:Math.min(pivot,tip)-margin,outside:Math.max(pivot,tip)+margin,tip,pull,
        open:false,held:false,readyAt:0,closeAt:0,opener:null,closer:null,crossings:0};
      this.doors.set(id,d);
      if(!buildings.has(b.id))buildings.set(b.id,[]);
      const floors=buildings.get(b.id);
      (floors[d.level]??=[]).push(d);
    }
    k.street.net.links.forEach((l,index)=>{
      // Different apartments can share identical X/Z positions. Only the
      // leaves on this floor can obstruct, open or close on this link.
      const entries=buildings.get(l.building??l.shopApproach??l.homeApproach)?.[l.level??0];
      if(!entries||l.flight)return;
      this.byLink[index]=entries;
      if(l.kind==='doorway'){
        const d=l.door?this.doors.get(l.door):entries[0];
        if(!entries.includes(d)||d.portal!==-1)throw Error('Invalid exterior portal '+l.id);
        d.portal=index;d.passing=l.passing;
      }else if(l.kind==='interior'){
        // Both a private entrance and a balcony threshold stay on this
        // floor's interior network, never the outdoor walking system.
        const a=k.street.net.points[l.a],b=k.street.net.points[l.b];
        for(const d of entries)if(d.b.door.unit&&crossesDoor(d.b,0,a.x,a.z,b.x,b.z,0)){
          if(d.portal!==-1)throw Error('Ambiguous unit portal '+d.id);
          d.portal=index;
        }
      }
    });
    for(const d of this.doors.values())if(d.portal<0)throw Error('Missing door crossing '+d.id);
  }
  traits(id){return this.k.residents?.traits(id)??residentPersonality(this.k.config.seed,id);}
  change(d,open,held=false,actor=null){
    if(open===d.open&&held===d.held)return;
    if(!open&&d.home&&d.closer&&d.opener!==d.closer)this.closedByOthers++;
    if(open!==d.open){
      d.readyAt=open?this.k.tick+Math.ceil((DOOR_SWING_SECONDS+.08)*this.k.config.hz):0;
      d.opener=actor;
    }
    d.open=open;d.held=held;this.sequence++;
    if(!open||held)this.schedule(d,0);
    this.dirty.set(d.id,{id:d.id,open,held});
  }
  // Only pending closes need a deadline. A forgotten or manually opened
  // house door can stay open indefinitely, with no polling.
  schedule(d,at,actor=null){
    d.closeAt=at;d.closer=actor;
    if(at)this.waiting.add(d);else this.waiting.delete(d);
  }
  crossing(d,i,z){
    const k=this.k;
    if(!k.active[i])return false;
    const step=k.street.routes[i][k.walkCursor[i]+(k.walkLink[i]===d.portal?0:1)];
    return step?.link===d.portal&&(z<0)!==(depth(d,step.x,step.z)<0);
  }
  // Called after the route's waypoint transfer. Stop at the handle on entry
  // and just beyond the inward arc on exit. A deliberate pause is neither
  // collision failure nor a reason to start a recovery manoeuvre.
  steer(i,point){
    const k=this.k,link=k.walkLink[i],entries=this.byLink[link];
    if(entries)for(const d of entries){
      if(!d.home)continue;
      if(this.pauseAt(d,i))return null;
      if(d.passing&&link===d.portal&&depth(d,point.x,point.z)<0)return this.yieldToExit(d,i,point);
    }
    return point;
  }
  // Only walkers entering through a narrow garden doorway need to
  // check for someone coming out. Wait on the side opposite their next
  // turn. As soon as they clear the landing, line up to come back in.
  // Keep the live route intact and let ordinary swept steps do the work.
  yieldToExit(d,i,point){
    const k=this.k,g=k.grid,{landing,left,right}=d.passing;
    const link=k.street.net.links[d.portal],x=k.x[i],z=k.z[i],a=depth(d,x,z);
    if(a<d.inside||a<0&&!d.open)return point;
    const c0=g.col(d.center.x-3),c1=g.col(d.center.x+3),r0=g.row(d.center.z-3),r1=g.row(d.center.z+3);
    for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)for(let j=g.head[r*g.width+c];j!==-1;j=g.next[j]){
      if(j===i||!k.active[j])continue;
      const route=k.street.routes[j],next=k.walkCursor[j];
      const gate=k.walkLink[j]===d.portal?next:route[next-1]?.link===d.portal?next-1:next+1;
      const p=route[gate];
      if(p?.link!==d.portal||depth(d,p.x,p.z)<=0)continue;
      const along=depth(d,k.x[j],k.z[j]);
      if(along< -2.5||along>1.55||Math.abs(lateral(d,k.x[j],k.z[j]))>1)continue;
      if(!contains(link.pockets[0],x,z))return landing;
      const after=route[gate+1]??p,wait=lateral(d,after.x,after.z)>0?left:right;
      return Math.hypot(x-wait.x,z-wait.z)<.04?null:wait;
    }
    return contains(link.safe,x,z)?point:landing;
  }
  pauseAt(d,i){
    const k=this.k;
    if(d.open&&k.tick>=d.readyAt)return false;
    const x=k.x[i],z=k.z[i],a=depth(d,x,z);
    // Leave one maximum walking step of clearance on the swing side.
    if(a>.72||a<d.inside-k.speed[i]/k.config.hz||Math.abs(lateral(d,x,z))>d.side||!this.crossing(d,i,a))return false;
    if(!d.open){
      this.change(d,true,false,k.id[i]);
      // If the route changes before crossing, close when the area clears.
      this.schedule(d,d.readyAt+k.config.hz,k.id[i]);
    }
    return true;
  }
  needsClearance(d,i,x,z){
    const k=this.k,a=depth(d,x,z),side=lateral(d,x,z);
    if(side<d.leftEdge||side>d.rightEdge)return false;
    if(a>=d.inside&&a<=d.outside)return true;
    const lead=k.speed[i]*(DOOR_SWING_SECONDS+.13);
    return a>=d.inside-lead&&a<=d.outside+lead&&this.crossing(d,i,a);
  }
  // A recovery step must obey the same solid leaf as a direct walk.
  clear(i,x,z,nx,nz){
    const entries=this.byLink[this.k.walkLink[i]];
    if(!entries)return true;
    for(const d of entries)if(d.home&&!this.clearOf(d,x,z,nx,nz))return false;
    return true;
  }
  clearOf(d,x,z,nx,nz){
    const a=depth(d,nx,nz);
    if(a<d.inside&&depth(d,x,z)<d.inside||a>d.outside&&depth(d,x,z)>d.outside)return true;
    const side=lateral(d,nx,nz);
    if(side<d.leftEdge&&lateral(d,x,z)<d.leftEdge||side>d.rightEdge&&lateral(d,x,z)>d.rightEdge)return true;
    return !crossesDoor(d.b,Number(d.open),x,z,nx,nz,WALK_RADIUS);
  }
  moved(i,x,z){
    const entries=this.byLink[this.k.walkLink[i]];
    if(entries)for(const d of entries)if(!d.home||d.open)this.passed(d,i,x,z);
  }
  passed(d,i,x,z){
    const k=this.k;
    if(!d.home){
      if(d.held||!this.needsClearance(d,i,x,z))return;
      if(!d.open)this.change(d,true);
      this.schedule(d,k.tick+k.config.hz);
      return;
    }
    const a=depth(d,x,z),id=k.id[i];
    if(k.walkLink[i]===d.portal&&(a<0)!==(depth(d,k.x[i],k.z[i])<0)){
      // The last person through takes over, including someone following
      // a forgetful housemate. Honour an explicit pending player close.
      d.crossings++;
      if(d.closeAt&&d.closer===null)return;
      if(leavesDoorOpen(k.config.seed,id,this.traits(id),d.id,d.crossings)){
        this.leftOpen++;this.schedule(d,0);
      }else this.schedule(d,k.tick+k.config.hz,id);
    }else if(!d.closeAt&&k.tick>=d.readyAt&&a<0&&Math.abs(a-d.tip)<DOOR_REACH){
      // Also notice an unattended open panel in passing, e.g. on a trip
      // to the entry light switch. No remote closes from other rooms.
      const side=lateral(d,x,z),dx=(d.b.door.leaves===2?Math.abs(side):side)-d.pull;
      if(side>=d.leftEdge&&side<=d.rightEdge&&dx*dx+(a-d.tip)**2<=DOOR_REACH**2&&!this.crossing(d,i,a)&&!rebellious(this.traits(id)))
        this.schedule(d,k.tick+Math.ceil(k.config.hz*.4),id);
    }
  }
  occupied(d){
    // Query only when attempting to close. Include stopped occupants,
    // people queued at the portal and unrelated walkers in the swing area.
    const k=this.k,g=k.grid,{x,z}=d.center,r=d.search;
    const lastCol=g.col(x+r),lastRow=g.row(z+r),firstCol=g.col(x-r);
    for(let row=g.row(z-r);row<=lastRow;row++)for(let col=g.col(x-r);col<=lastCol;col++){
      for(let i=g.head[row*g.width+col];i!==-1;i=g.next[i]){
        if((k.street.net.links[k.walkLink[i]]?.level??0)===d.level&&this.needsClearance(d,i,k.x[i],k.z[i]))return true;
      }
    }
    return false;
  }
  advance(){
    for(const d of this.waiting)if(d.closeAt<=this.k.tick){
      if(this.occupied(d))d.closeAt=this.k.tick+Math.ceil(this.k.config.hz*.25);
      else this.change(d,false);
    }
  }
  // The existing set-door boolean controls an ordinary open/close at
  // homes and a persistent hold/release at automatic shops.
  set(id,held){
    const d=this.doors.get(id);
    if(!d||typeof held!=='boolean')throw Error('Invalid door or hold state');
    if((d.home?d.open:d.held)===held)return;
    if(held)this.change(d,true,!d.home);
    else if(this.occupied(d)){
      this.change(d,true);this.schedule(d,this.k.tick+Math.ceil(this.k.config.hz*.25));
    }else this.change(d,false);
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
    let open=0,held=0;for(const d of this.doors.values()){if(d.open)open++;if(d.held)held++;}
    return {total:this.doors.size,open,held,leftOpen:this.leftOpen,closedByOthers:this.closedByOthers};
  }
  verify(){
    for(const d of this.doors.values()){
      if(d.portal<0||d.held&&(!d.open||d.home))return false;
      if(this.waiting.has(d)!==!!d.closeAt)return false;
      if(d.closeAt&&(!d.open||d.held||d.closeAt<=this.k.tick))return false;
      if(!d.home&&d.open&&!d.held&&!d.closeAt)return false;
    }
    return true;
  }
  digest(){
    return [this.sequence,this.leftOpen,this.closedByOthers,[...this.doors.values()].map(d=>
      [d.id,d.open,d.held,d.readyAt,d.closeAt,d.opener,d.closer,d.crossings])];
  }
}
