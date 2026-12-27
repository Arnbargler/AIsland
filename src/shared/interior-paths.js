// Cold pass once per catalogue plan, in local metres. Keep the authored
// circulation spine separate from furniture targets so, for example, no
// through path has to visit a sleeping Sim to get to the other bedside.
import {compileFurniture} from './furniture.js';
import {corridor,overlap,contains,expanded} from './planar.js';
import {DOOR_HALF_DEPTH,doorPivotZ} from './doors.js';
import {WALK_RADIUS} from './mobility.js';

export function interiorPaths(recipe,spine){
  const {width,depth,door,parts,id}=recipe;
  const walls=parts.filter(p=>p.solid);
  const furniture=compileFurniture(recipe.furniture,{id,origin:{x:0,z:0},right:{x:1,z:0},front:{x:0,z:1},
    walls,bounds:{minX:-width/2,maxX:width/2,minZ:-depth,maxZ:0}});
  // Match the square corner clearance used by swept Sim collisions.
  const obstacles=[...walls,...furniture.map(f=>f.bounds)].map(w=>expanded(w,WALK_RADIUS+.002));
  // Keep the interior branch points and control stances beyond the whole
  // inward swing. Only the straight threshold link should enter this area.
  const pivot=door.z+doorPivotZ(recipe);
  obstacles.push(expanded({minX:door.x-door.clearWidth/2,maxX:door.x+door.clearWidth/2,
    minZ:pivot-door.clearWidth/(door.leaves??1),maxZ:pivot},WALK_RADIUS+DOOR_HALF_DEPTH));
  const nodes=[],links=[],regions=[];
  function connect(point,anchors){
    let best;
    for(const a of anchors){
      const d=Math.hypot(point.x-a.x,point.z-a.z);
      if(d<1e-6)return;
      // Prefer generous guides over a short squeeze between obstacles.
      for(const width of [1.65,1.44,1.25,1.05,.92,.84,.78]){
        const score=d+1.8*(1.65-width);
        if(best&&score>=best.score)break;
        const safe=corridor(a,point,width/2-WALK_RADIUS);
        if(!obstacles.some(w=>overlap(safe,w,0,true))){
          best={a,width,safe,score};break;
        }
      }
    }
    if(!best)throw Error('No clear aisle in '+id+' to '+point.id+' at '+[point.x+width/2,point.z+depth]);
    links.push([best.a.id,point.id,best.width]);regions.push(best.safe);nodes.push(point);
  }
  const inside={id:'inside',x:door.x,z:door.z-1.85};
  nodes.push(inside);
  for(const [key,x,z] of spine)connect({id:key,x,z},nodes);
  const anchors=nodes.slice();
  function serve(key,p){
    if(!regions.some(r=>contains(r,p.x,p.z)))connect({id:key,...p},anchors);
  }
  for(const f of furniture){
    for(const s of f.slots)serve(s.id,s.position);
    if(f.lamp)serve(f.id+'-lamp',f.lamp.approach);
  }
  for(const sw of [...recipe.lightControls,recipe.porchControl]){
    const [x,z]=sw.approach;serve('switch-'+(sw.room??'porch'),{x,z});
  }
  // Approach remains outside the full shell bounds, including on a recessed
  // porch. One continuous doorway link spans the recess to the real threshold.
  return {outside:1.15,inside:inside.z,back:inside.z,portalWidth:door.clearWidth-2*DOOR_HALF_DEPTH,nodes,links};
}
