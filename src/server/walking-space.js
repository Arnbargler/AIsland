// Static outdoor geometry, compiled from the same shapes as the street view.
// Buckets only select candidates; exact shapes determine surface/clearance.
import {inRect,WALK_RADIUS} from '../shared/mobility.js';
import {hitsRect} from '../shared/world.js';
import {LAMP_BASE_RADIUS} from '../shared/streets.js';

export const SURFACE=Object.freeze({grass:0,road:1,parking:2,paving:3,crosswalk:4,floor:5});
export const SURFACE_NAMES=Object.keys(SURFACE);
export const SURFACE_SPEED=Object.freeze([.8,1,1,1,1,1]);
export const isRoad=s=>s===SURFACE.road||s===SURFACE.crosswalk;
const CELL=12;
const EPS=1e-8;
const aabb=(x,z,r)=>({minX:x-r,maxX:x+r,minZ:z-r,maxZ:z+r});
const triangleBounds=p=>({minX:Math.min(...p.map(a=>a.x)),maxX:Math.max(...p.map(a=>a.x)),minZ:Math.min(...p.map(a=>a.z)),maxZ:Math.max(...p.map(a=>a.z))});
function contains(r,x,z){
  if(!inRect(r,x,z))return false;
  if(!r.points)return true;
  let plus=false,minus=false;
  for(let i=0;i<3;i++){
    const a=r.points[i],b=r.points[(i+1)%3],d=(b.x-a.x)*(z-a.z)-(b.z-a.z)*(x-a.x);
    plus||=d>EPS;minus||=d< -EPS;
  }
  return !(plus&&minus);
}
class Buckets{
  constructor(bounds,shapes){
    this.b=bounds;this.w=Math.ceil((bounds.maxX-bounds.minX)/CELL);this.h=Math.ceil((bounds.maxZ-bounds.minZ)/CELL);
    this.cells=new Array(this.w*this.h);
    for(const r of shapes)for(let row=this.row(r.minZ);row<=this.row(r.maxZ);row++)for(let col=this.col(r.minX);col<=this.col(r.maxX);col++){
      const i=row*this.w+col;(this.cells[i]??=[]).push(r);
    }
  }
  col(x){return Math.max(0,Math.min(this.w-1,Math.floor((x-this.b.minX)/CELL)));}
  row(z){return Math.max(0,Math.min(this.h-1,Math.floor((z-this.b.minZ)/CELL)));}
  at(x,z){return this.cells[this.row(z)*this.w+this.col(x)];}
  any(x,z,nx,nz,pad,predicate){
    const x0=this.col(Math.min(x,nx)-pad),x1=this.col(Math.max(x,nx)+pad),z0=this.row(Math.min(z,nz)-pad),z1=this.row(Math.max(z,nz)+pad);
    for(let row=z0;row<=z1;row++)for(let col=x0;col<=x1;col++){
      const a=this.cells[row*this.w+col];if(a)for(const r of a)if(predicate(r))return true;
    }
    return false;
  }
}
export class WalkingSpace{
  constructor(world){
    const g=world.streetGeometry,b=world.bounds;
    this.bounds=b;
    const material=m=>m==='asphalt'?SURFACE.road:SURFACE.paving;
    const surfaces=g.surfaces.map(r=>({...r,surface:material(r.material)}));
    for(const t of g.cornerTriangles)surfaces.push({...triangleBounds(t.points),points:t.points,surface:material(t.material)});
    for(const d of g.driveways)surfaces.push({...d.bounds,surface:SURFACE.parking});
    for(const p of g.parking)surfaces.push({...p.bounds,surface:SURFACE.parking});
    for(const r of g.approaches)surfaces.push({...r,surface:SURFACE.paving});
    for(const r of g.crossings)surfaces.push({...r,surface:SURFACE.crosswalk});
    for(const b of g.buildings)surfaces.push({...b.bounds,surface:SURFACE.floor});
    // Outdoor travel cannot silently enter a building: all building shells
    // have explicit doorway transitions. Inside uses the compiled clear aisles.
    const solids=[...g.buildings.map(b=>({...b.bounds,id:b.id})),...g.lamps.map(l=>({...aabb(l.x,l.z,LAMP_BASE_RADIUS),id:l.id}))];
    this.surfaces=new Buckets(b,surfaces);this.solids=new Buckets(b,solids);
    this.crossings=new Buckets(b,g.crossings.map((r,i)=>({i,minX:r.minX-WALK_RADIUS-.02,maxX:r.maxX+WALK_RADIUS+.02,
      minZ:r.minZ-WALK_RADIUS-.02,maxZ:r.maxZ+WALK_RADIUS+.02})));
  }
  surface(x,z){
    let s=SURFACE.grass;
    const candidates=this.surfaces.at(x,z);
    if(candidates)for(const r of candidates)if(r.surface>s&&contains(r,x,z))s=r.surface;
    return s;
  }
  clear(x,z,nx,nz){
    return !this.solids.any(x,z,nx,nz,WALK_RADIUS,r=>hitsRect(x,z,nx,nz,r,WALK_RADIUS));
  }
  blockingSolid(x,z,nx,nz){
    let best=null,distance=Infinity;
    this.solids.any(x,z,nx,nz,WALK_RADIUS,r=>{
      if(!hitsRect(x,z,nx,nz,r,WALK_RADIUS))return false;
      const d=Math.hypot(Math.max(r.minX-x,0,x-r.maxX),Math.max(r.minZ-z,0,z-r.maxZ));
      if(d<distance||(d===distance&&r.id<best?.id)){distance=d;best=r;}return false;
    });
    return best;
  }
  crossingHit(x,z,nx,nz,predicate){
    return this.crossings.any(x,z,nx,nz,0,r=>hitsRect(x,z,nx,nz,r,0)&&predicate(r.i));
  }
}
