import {vertices,span} from './planar.js';

// Metres from the rear wall. Work in the garden's own frame so a rotated
// plot has exactly the same access, even at the corners of a planter.
export function yardPaths(b,radius){
  const {yard:y,rearDoor:door,right,front}=b,w=y.width,d=y.depth;
  const local=p=>{
    const x=p.x-y.center.x,z=p.z-y.center.z;
    return {x:w/2+x*right.x+z*right.z,z:d/2-x*front.x-z*front.z};
  };
  const world=({x,z})=>({x:y.center.x+right.x*(x-w/2)-front.x*(z-d/2),
    z:y.center.z+right.z*(x-w/2)-front.z*(z-d/2)});
  const solids=y.solids.map(s=>{
    const pts=vertices(s).map(local),xs=pts.map(p=>p.x),zs=pts.map(p=>p.z);
    return {id:s.id,minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};
  });
  const inside=(p,r)=>p.x>=r&&p.x<=w-r&&p.z>=r&&p.z<=d-r;
  const clear=(a,p,pad)=>!solids.some(r=>span(r,a.x,a.z,p.x,p.z,pad));
  const start={id:'landing',x:local(door.center).x,z:Math.min(.76,d/2)};
  const anchors=[start],paths=[],slots=[];
  const distance=(a,p)=>Math.hypot(a.x-p.x,a.z-p.z);
  // A corridor extends past its endpoints. A corner can reach sqrt(2)
  // times its centre-safe half-width from the tested segment.
  function connection(p){
    let best;
    for(const a of anchors){
      const length=distance(a,p);
      if(length<.015||length>=best?.cost)continue;
      for(const half of [.26,.14,.07,.03]){
        const pad=radius+.002+Math.SQRT2*half,cost=length+(.26-half)*2;
        if(best&&cost>=best.cost)break;
        if(inside(a,pad)&&inside(p,pad)&&clear(a,p,pad)){
          best={a,p,cost,width:2*(half+radius)};break;
        }
      }
    }
    return best;
  }
  // Keep through routes independent of claimed work and seating positions.
  function anchor(x,z,id){
    const p={x,z,id};
    if(anchors.some(a=>distance(a,p)<.65))return;
    const edge=connection(p);
    if(edge){paths.push(edge);anchors.push(p);}
  }
  if(d>=1.5){
    const n=Math.ceil(w/2);
    for(let i=0;i<n;i++)anchor(w*(i+.5)/n,.76,'walk-'+i);
    for(let i=0;i<n;i++)anchor(w*(i+.5)/n,Math.min(d-.55,2.05),'lawn-'+i);
    // The narrow aisle between a tree and the neighbouring flower bed
    // needs its own turn, particularly when working on the corner shrub.
    for(const t of y.items)if(t.kind==='tree'){
      const q=local(t);
      for(const dz of [-.68,.06])for(const side of [-1,1])anchor(q.x+side*.8,q.z+dz,t.id+'-turn-'+dz+'-'+side);
    }
    if(d>=4.5)for(let i=0;i<n;i++)anchor(w*(i+.5)/n,d-2,'border-'+i);
  }
  function serve(id,role,furniture,target,p,edge){
    p.id=id;
    const position=world(p),length=Math.hypot(target.x-position.x,target.z-position.z);
    const facing={x:(target.x-position.x)/length,z:(target.z-position.z)/length};
    const slot={id,role,building:b.id,furniture,position,facing};
    paths.push({...edge,slot});slots.push(slot);
  }
  for(const s of y.seats??[]){
    const p=local(s.position),edge=connection(p);
    if(!edge)throw Error('No route to garden seat '+s.id);
    serve(s.id,'yard-seat',s.id,s.target,p,edge);
  }
  for(const item of y.items){
    if(item.kind!=='shrub'&&item.kind!=='flowers')continue;
    const q=local(item);
    // Try the lawn side, then diagonal stances near corners. Retain
    // a clear arm's reach from the actual work position to the plant.
    const angle=Math.atan2(d/2-q.z,w/2-q.x);
    let served=false;
    for(const reach of [.84,1.03,1.24,1.4]){
      for(const turn of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6]){
        const a=angle+turn*Math.PI/6,p={x:q.x+Math.cos(a)*reach,z:q.z+Math.sin(a)*reach};
        if(!inside(p,.4)||distance(start,p)<.94||!clear(p,p,.395))continue;
        if(solids.some(r=>r.id!==item.id&&!(item.base&&r.id===y.id+':trough')&&span(r,p.x,p.z,q.x,q.z)))continue;
        const edge=connection(p);if(!edge)continue;
        serve(item.id+':tend','garden',item.id,item,p,edge);served=true;break;
      }
      if(served)break;
    }
  }
  for(const x of [.23,.52,.77]){
    for(const z of [.53,.36,.68]){
      const p={x:w*x,z:d*z};
      if(distance(start,p)<1.25||!clear(p,p,.54))continue;
      const edge=connection(p);
      if(edge){serve(y.id+':look-'+x,'explore',y.id,world({x:p.x,z:d}),p,edge);break;}
    }
  }
  return {landing:world(start),paths:paths.map(({a,p,width,slot})=>({from:a.id,to:p.id,...world(p),width,slot})),slots};
}
