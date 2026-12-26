import {vertices,rotate} from './planar.js';
// Derived, at-grade presentation geometry. X/Z navigation stays on the
// existing flat street compiler; no height data is sent in snapshots.
// The same planar pieces drive the surface mesh and the client height query.
export const SURFACE_HEIGHT=Object.freeze({road:0,loweredCurb:.025,sidewalk:.15,parking:.15,grass:.20,floor:.25});
export const FLOOR_THICKNESS=.018;
// Road-facing diagonal, independent of the larger grass-side walking pocket.
export const ROAD_CORNER_CHAMFER=2;
export const BUILDING_BASE_Y=SURFACE_HEIGHT.floor-FLOOR_THICKNESS;
const H=SURFACE_HEIGHT,CELL=32,EPS=1e-8;
const point=(x,z)=>({x,z});
const rect=vertices;
const area=p=>p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+(a.x-p[0].x)*(b.z-p[0].z)-(a.z-p[0].z)*(b.x-p[0].x);},0)/2;
const cross=(a,b,p)=>(b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x);
const boundsOf=p=>({minX:Math.min(...p.map(a=>a.x)),maxX:Math.max(...p.map(a=>a.x)),minZ:Math.min(...p.map(a=>a.z)),maxZ:Math.max(...p.map(a=>a.z))});
const overlaps=(a,b)=>a.minX<b.maxX-EPS&&a.maxX>b.minX+EPS&&a.minZ<b.maxZ-EPS&&a.maxZ>b.minZ+EPS;
const contains=(r,x,z)=>x>=r.minX-EPS&&x<=r.maxX+EPS&&z>=r.minZ-EPS&&z<=r.maxZ+EPS;
const same=(a,b)=>Math.abs(a.x-b.x)<EPS&&Math.abs(a.z-b.z)<EPS;
const valid=p=>p.length>=3&&Math.abs(area(p))>EPS;
function clean(p){
  const q=[];for(const a of p)if(!q.length||!same(q.at(-1),a))q.push(a);
  if(q.length>1&&same(q[0],q.at(-1)))q.pop();
  return q;
}
function clipBy(p,signed){
  const out=[];for(let i=0;i<p.length;i++){
    const u=p[i],v=p[(i+1)%p.length],du=signed(u),dv=signed(v);
    const inA=du>=-EPS,inB=dv>=-EPS;
    if(inA)out.push(u);
    if(inA!==inB){
      const t=Math.max(0,Math.min(1,du/(du-dv)));
      out.push(point(u.x+(v.x-u.x)*t,u.z+(v.z-u.z)*t));
    }
  }
  return clean(out);
}
const clipHalf=(p,a,b,side)=>clipBy(p,q=>side*cross(a,b,q));
function intersect(p,q){
  for(let i=0;i<q.length&&p.length>=3;i++)p=clipHalf(p,q[i],q[(i+1)%q.length],1);
  return valid(p)?p:[];
}
// Subtract a convex polygon from a convex patch into disjoint convex pieces.
function subtract(p,q){
  const pieces=[];for(let i=0;i<q.length&&valid(p);i++){
    const a=q[i],b=q[(i+1)%q.length],outside=clipHalf(p,a,b,-1);
    if(valid(outside))pieces.push(outside);
    p=clipHalf(p,a,b,1);
  }
  return pieces;
}
const flat=y=>({x:0,z:0,y,dx:0,dz:0});
export const elevation=(p,x,z)=>p.plane.y+p.plane.dx*(x-p.plane.x)+p.plane.dz*(z-p.plane.z);
function plane(a,b,c){
  const dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z,det=dx*ez-dz*ex;
  return {x:a.x,z:a.z,y:a.y,dx:((b.y-a.y)*ez-(c.y-a.y)*dz)/det,dz:(dx*(c.y-a.y)-ex*(b.y-a.y))/det};
}
const poly=(material,points,plane,walkOffset=0)=>({material,points:area(points)<0?[...points].reverse():points,plane,walkOffset,bounds:boundsOf(points)});
const withPoints=(p,points)=>({...p,points,bounds:boundsOf(points)});
function containsPoly(p,x,z){
  if(!contains(p.bounds,x,z))return false;
  for(let i=0;i<p.points.length;i++){
    const a=p.points[i],b=p.points[(i+1)%p.points.length];
    if((b.x-a.x)*(z-a.z)-(b.z-a.z)*(x-a.x)<-EPS)return false;
  }
  return true;
}

export function compileSurfaceRelief(c,bounds){
  const cols=Math.ceil((bounds.maxX-bounds.minX)/CELL),rows=Math.ceil((bounds.maxZ-bounds.minZ)/CELL);
  const col=x=>Math.max(0,Math.min(cols-1,Math.floor((x-bounds.minX)/CELL)));
  const row=z=>Math.max(0,Math.min(rows-1,Math.floor((z-bounds.minZ)/CELL)));
  const tiles=Array.from({length:cols*rows},(_,i)=>{
    const x=bounds.minX+i%cols*CELL,z=bounds.minZ+Math.floor(i/cols)*CELL;
    const b={minX:x,maxX:Math.min(bounds.maxX,x+CELL),minZ:z,maxZ:Math.min(bounds.maxZ,z+CELL)};
    const outline=rect(b);return {bounds:b,outline,patches:[poly('grass',outline,flat(H.grass))]};
  });
  function visit(r,fn){
    for(let z=row(r.minZ);z<=row(r.maxZ);z++)for(let x=col(r.minX);x<=col(r.maxX);x++){
      const tile=tiles[z*cols+x];if(overlaps(tile.bounds,r))fn(tile);
    }
  }
  // The old material layers intentionally overlap at tapers and junctions.
  // Cut the lower layer out, rather than depending on depth/polygon offset.
  function insert(p){
    if(!valid(p.points))return;
    visit(p.bounds,tile=>{
      const clipped=intersect(p.points,tile.outline);if(!clipped.length)return;
      const next=[],r=boundsOf(clipped);
      for(const old of tile.patches){
        if(!overlaps(old.bounds,r)||!intersect(old.points,clipped).length){next.push(old);continue;}
        for(const part of subtract(old.points,clipped))next.push(withPoints(old,part));
      }
      next.push(withPoints(p,clipped));tile.patches=next;
    });
  }
  // Deterministic layering reproduces the old plan-view material precedence.
  for(const material of ['sidewalk-brick','sidewalk-concrete','asphalt','curb-concrete']){
    for(const r of c.surfaces)if(r.material===material)insert(poly(material,rect(r),flat(material==='asphalt'?(r.relief==='parking'?H.parking:H.road):H.sidewalk)));
    for(const t of c.cornerTriangles)if(t.material===material)insert(poly(material,t.points,flat(material==='asphalt'?H.road:H.sidewalk)));
  }
  const ramps=[];
  function slope(material,points){
    // Each triangle defines an affine height. A planar centre quad is
    // emitted as one patch; a side flare uses two triangles to avoid a twist.
    const p=plane(points[0],points[1],points[2]),q=points.at(-1);
    if(points.length===3||Math.abs(p.y+p.dx*(q.x-p.x)+p.dz*(q.z-p.z)-q.y)<EPS)
      insert(poly(material,points.map(({x,z})=>point(x,z)),p));
    else{
      for(const t of [[points[0],points[1],points[2]],[points[0],points[2],points[3]]])
        insert(poly(material,t.map(({x,z})=>point(x,z)),plane(...t)));
    }
  }
  function mouth(id,center,out,width,backMaterial){
    // Ramp across the existing curb then the verge / junction paving.
    // Two short flares join the regular curb with no open side gaps.
    const tangent=point(-out.z,out.x),half=width/2,flare=Math.min(.22,width*.08);
    const at=(s,t,y)=>({x:center.x+tangent.x*s+out.x*t,z:center.z+tangent.z*s+out.z*t,y});
    const sections=[{s:0,t:c.profile.curb,a:H.road,b:H.loweredCurb,material:'curb-concrete'},
      {s:c.profile.curb,t:c.profile.curb+c.profile.verge,a:H.loweredCurb,b:H.sidewalk,material:backMaterial}];
    for(const {s,t,a,b,material} of sections){
      const inner=half-flare;
      slope(material,[at(-inner,s,a),at(inner,s,a),at(inner,t,b),at(-inner,t,b)]);
      for(const side of [-1,1])slope(material,[at(side*inner,s,a),at(side*half,s,H.sidewalk),at(side*half,t,H.sidewalk),at(side*inner,t,b)]);
    }
    ramps.push({id,center,out,width,flare,depth:c.profile.curb+c.profile.verge,material:backMaterial});
  }
  for(const d of c.driveways){
    if(d.ports){
      const h=(s,target)=>target+(H.sidewalk-target)*Math.max(0,1-Math.min(s-d.s0,d.s1-s)/.22);
      for(let i=1;i<d.ports.length;i++){
        const a=d.ports[i-1],b=d.ports[i];
        for(const [from,to,h0,h1,material] of [['road','curb',H.road,H.loweredCurb,'curb-concrete'],['curb','verge',H.loweredCurb,H.sidewalk,'sidewalk-brick']]){
          slope(material,[{...a[from],y:h(a.s,h0)},{...b[from],y:h(b.s,h0)},{...b[to],y:h(b.s,h1)},{...a[to],y:h(a.s,h1)}]);
        }
      }
      ramps.push({id:d.id,center:d.roadPort,out:d.out,width:d.width,flare:.22,depth:c.profile.curb+c.profile.verge,material:'sidewalk-brick',curved:true});
      continue;
    }
    const p=d.roadPort,b=d.bounds;
    const out=Math.abs(p.x-b.minX)<EPS?point(1,0):Math.abs(p.x-b.maxX)<EPS?point(-1,0):
      Math.abs(p.z-b.minZ)<EPS?point(0,1):point(0,-1);
    mouth(d.id,p,out,out.x?b.maxZ-b.minZ:b.maxX-b.minX,'sidewalk-brick');
  }
  for(const r of c.crossings){
    if(r.heading){
      const n=point(-r.heading.z,r.heading.x),B=c.profile.lane+c.profile.apron;
      for(const side of [-1,1])mouth(r.id+(side<0?':left':':right'),point(r.center.x+n.x*side*B,r.center.z+n.z*side*B),point(n.x*side,n.z*side),c.profile.crossing,'sidewalk-concrete');
      continue;
    }
    const x=(r.minX+r.maxX)/2,z=(r.minZ+r.maxZ)/2,wx=r.maxX-r.minX,wz=r.maxZ-r.minZ;
    if(wx>wz){
      mouth(r.id+':left',point(r.minX,z),point(-1,0),wz,'sidewalk-concrete');
      mouth(r.id+':right',point(r.maxX,z),point(1,0),wz,'sidewalk-concrete');
    }else{
      mouth(r.id+':low',point(x,r.minZ),point(0,-1),wx,'sidewalk-concrete');
      mouth(r.id+':high',point(x,r.maxZ),point(0,1),wx,'sidewalk-concrete');
    }
  }
  // At a real two-arm corner, cut off the road-facing concrete triangle.
  // This is *visual* asphalt only; neither the outer grass chamfer nor the
  // crossing/vehicle/pedestrian graph is changed. The new diagonal curb
  // is parallel to the original grass-side chamfer.
  const chamfers=[],B=c.profile.lane+c.profile.apron;
  const available=c.profile.lane+c.profile.curb+c.profile.verge+c.profile.walk-B;
  const leg=Math.min(ROAD_CORNER_CHAMFER,available-.4);
  function collect(region,clip=null){
    const result=[],r=boundsOf(region);
    visit(r,tile=>{for(const p of tile.patches){
      if(p.material==='asphalt'||p.material==='grass'||!overlaps(p.bounds,r))continue;
      let cut=intersect(p.points,region);if(clip&&cut.length)cut=clip(cut);
      if(valid(cut))result.push(withPoints(p,cut));
    }});
    return result;
  }
  if(leg>0)for(const j of c.vehicle.junctions)for(const sx of [-1,1])for(const sz of [-1,1]){
    const xArm=sx>0?0:2,zArm=sz>0?1:3;
    if(j.generic||!(j.mask&(1<<xArm))||!(j.mask&(1<<zArm)))continue;
    const du=j.angle?rotate(point(sx,0),j.angle):point(sx,0),dv=j.angle?rotate(point(0,sz),j.angle):point(0,sz);
    const origin=point(j.x+(du.x+dv.x)*B,j.z+(du.z+dv.z)*B),at=(u,v)=>point(origin.x+du.x*u+dv.x*v,origin.z+du.z*u+dv.z*v);
    const ccw=p=>area(p)<0?p.reverse():p;
    const region=ccw([at(0,0),at(available,0),at(available,available),at(0,available)]);
    const cut=ccw([at(0,0),at(leg,0),at(0,leg)]);
    insert(poly('asphalt',cut,flat(H.road)));
    // A diagonal lowered curb and ramp follow the cut. Cap the previous
    // ramp surface with a continuous piecewise-planar profile, never raise
    // an existing accessible crossing. The caps slope back up at the
    // outer junction boundary so the straight curb/taper stays untouched.
    const fromEdge=q=>((du.x+dv.x)*(q.x-origin.x)+(du.z+dv.z)*(q.z-origin.z)-leg)/Math.SQRT2;
    const m1=H.loweredCurb/c.profile.curb,m2=(H.sidewalk-H.loweredCurb)/c.profile.verge;
    const diagonal=(m,offset)=>({x:origin.x,z:origin.z,y:offset-leg*m/Math.SQRT2,dx:(du.x+dv.x)*m/Math.SQRT2,dz:(du.z+dv.z)*m/Math.SQRT2});
    const side=H.sidewalk/(available-leg);
    const caps=[diagonal(m1,0),diagonal(m2,H.loweredCurb-m2*c.profile.curb),
      {x:origin.x,z:origin.z,y:-leg*side,dx:du.x*side,dz:du.z*side},
      {x:origin.x,z:origin.z,y:-leg*side,dx:dv.x*side,dz:dv.z*side}];
    const value=(p,q)=>elevation({plane:p},q.x,q.z);
    // max of these planes gives the diagonal ramp with side flares;
    // min with the old surface preserves the existing lowered portions.
    for(const p of collect(region,q=>clipBy(q,fromEdge)))for(const cap of caps){
      let part=p.points;
      for(const other of caps)if(other!==cap&&part.length>=3)part=clipBy(part,q=>value(cap,q)-value(other,q));
      if(!valid(part))continue;
      part=clipBy(part,q=>elevation(p,q.x,q.z)-value(cap,q));
      if(valid(part))insert(poly(p.material,part,cap,p.walkOffset));
    }
    // Use the existing concrete curb tile across the new diagonal band,
    // with its exact lowered height, not a second raised obstacle.
    for(const p of collect(region,q=>clipBy(clipBy(q,fromEdge),a=>c.profile.curb-fromEdge(a))))
      if(p.material!=='curb-concrete')insert(poly('curb-concrete',p.points,p.plane,p.walkOffset));
    chamfers.push({id:j.id+':road-corner:'+sx+':'+sz,origin,sx,sz,leg,points:cut});
  }
  const occupied=new Set(c.buildings.map(b=>b.lot));
  // Approach runs from the outer sidewalk edge to the real door plane.
  c.approaches.forEach((r,i)=>{
    const l=c.lots[i];
    if(r.pieces){const target=occupied.has(l.id)?H.floor:H.grass;
      for(const piece of r.pieces)slope('curb-concrete',piece.ends.map((p,i)=>({...p,y:i<2?H.sidewalk:target})));return;
    }
    const dx=Math.sign(l.entrance.x-l.sidewalkPort.x),dz=Math.sign(l.entrance.z-l.sidewalkPort.z),
      length=dx?r.maxX-r.minX:r.maxZ-r.minZ;
    const x=dx<0?r.maxX:r.minX,z=dz<0?r.maxZ:r.minZ,
      gradient=((occupied.has(l.id)?H.floor:H.grass)-H.sidewalk)/length;
    insert(poly('curb-concrete',rect(r),{x,z,y:H.sidewalk,dx:dx*gradient,dz:dz*gradient}));
  });
  // Solid foundation to the underside of the existing floor slab; the
  // sampler includes that slab thickness so the actor stands on its top.
  for(const b of c.buildings)insert(poly('curb-concrete',rect(b.bounds),flat(BUILDING_BASE_Y),FLOOR_THICKNESS));
  const patches=tiles.flatMap(t=>t.patches);
  function sample(x,z){
    const list=tiles[row(z)*cols+col(x)]?.patches;
    for(let i=(list?.length??0)-1;i>=0;i--)if(containsPoly(list[i],x,z))return list[i];
    return null;
  }
  function heightAt(x,z){const p=sample(x,z);return p?elevation(p,x,z)+p.walkOffset:H.grass;}
  function clipRect(r){
    const parts=[],outline=rect(r);
    visit(r,tile=>{for(const p of tile.patches)if(overlaps(r,p.bounds)){
      const cut=intersect(p.points,outline);if(cut.length)parts.push(withPoints(p,cut));
    }});
    return parts;
  }
  return {patches,ramps,chamfers,heightAt,sample,clipRect,walls:()=>surfaceWalls(patches)};
}

// Match collinear edges including T-junctions from clipping. Each interval
// is emitted only for a real height difference, not a skirt per polygon.
// This avoids hidden interior faces and shares the five terrain batches.
function surfaceWalls(patches){
  const groups=new Map(),snap=n=>Math.round(n*1e6);
  for(const p of patches)for(let i=0;i<p.points.length;i++){
    const a=p.points[i],b=p.points[(i+1)%p.points.length],len=Math.hypot(b.x-a.x,b.z-a.z);
    if(len<EPS)continue;
    let dx=(b.x-a.x)/len,dz=(b.z-a.z)/len,side=1;
    if(dx<-EPS||Math.abs(dx)<EPS&&dz<0){dx=-dx;dz=-dz;side=-1;}
    const offset=-dz*a.x+dx*a.z,key=[snap(dx),snap(dz),snap(offset)].join(':');
    let g=groups.get(key);if(!g)groups.set(key,g={dx,dz,offset,events:[]});
    const u=a.x*g.dx+a.z*g.dz,v=b.x*g.dx+b.z*g.dz;
    const e={p,side};g.events.push({t:Math.min(u,v),e,start:true},{t:Math.max(u,v),e,start:false});
  }
  const walls=[];
  for(const g of groups.values()){
    const {dx,dz,offset,events}=g;events.sort((a,b)=>a.t-b.t);
    const active=[new Set(),new Set()],at=t=>point(dx*t-dz*offset,dz*t+dx*offset);
    function emit(lo,hi,left,right){
      if(hi-lo<EPS)return;
      const a=at(lo),b=at(hi),y=(p,q)=>p?elevation(p,q.x,q.z):H.road;
      const la=y(left,a),lb=y(left,b),ra=y(right,a),rb=y(right,b),da=la-ra,db=lb-rb;
      if(Math.abs(da)<EPS&&Math.abs(db)<EPS)return;
      function face(a,b,la,lb,ra,rb){
        if(Math.hypot(b.x-a.x,b.z-a.z)<EPS)return;
        const highLeft=la+lb>ra+rb,high=highLeft?left:right;
        const points=[{...a,y:Math.max(la,ra)},{...b,y:Math.max(lb,rb)},{...b,y:Math.min(lb,rb)},{...a,y:Math.min(la,ra)}];
        if(!highLeft)points.reverse();
        walls.push({material:high?.material==='grass'?'grass':'curb-concrete',points});
      }
      if(da*db< -EPS*EPS){const f=da/(da-db),m=at(lo+(hi-lo)*f),h=la+(lb-la)*f;face(a,m,la,h,ra,h);face(m,b,h,lb,h,rb);}
      else face(a,b,la,lb,ra,rb);
    }
    let j=0;
    while(j<events.length){
      const t=events[j].t;
      while(j<events.length&&Math.abs(events[j].t-t)<EPS){
        const e=events[j++],set=active[e.e.side===1?0:1];if(e.start)set.add(e.e);else set.delete(e.e);
      }
      if(j<events.length&&(active[0].size||active[1].size)){
        const left=active[0].values().next().value?.p,right=active[1].values().next().value?.p;
        emit(t,events[j].t,left,right);
      }
    }
  }
  return walls;
}
