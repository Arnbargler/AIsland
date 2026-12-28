// Cold pass once per catalogue plan, in local metres. Keep the authored
// circulation spine separate from furniture targets so, for example, no
// through path has to visit a sleeping Sim to get to the other bedside.
import {compileFurniture} from './furniture.js';
import {corridor,overlap,contains,expanded} from './planar.js';
import {DOOR_HALF_DEPTH,doorPivotZ} from './doors.js';
import {WALK_RADIUS} from './mobility.js';

// Compile each floor independently. Join them only at physical stair runs.
export function interiorPaths(recipe,spine){
  if(!recipe.stairs)return floorPaths(recipe,spine);
  const ground=floorPaths(recipe,spine.filter(p=>!p[3]));
  if(recipe.stairs.straight){
    for(let level=1;level<recipe.storeys;level++){
      const upper=floorPaths(recipe,spine.filter(p=>p[3]===level),level);
      const lower=ground.nodes.find(p=>p.id==='stairs-'+(level-1)),landing=upper.nodes[0];
      if(!lower||lower.x!==landing.x)throw Error('Misaligned straight stairs in '+recipe.id);
      // Split at half height so the two ends are checked against the
      // correct floor's walls and guards, even when flights overlap in X/Z.
      const mid={id:'stair-mid-'+level,x:lower.x,z:(recipe.stairs.minZ+recipe.stairs.maxZ)/2,level};
      ground.nodes.push(mid,...upper.nodes);
      ground.links.push([lower.id,mid.id,1.06,'lower'],[mid.id,landing.id,1.06,'upper'],...upper.links);
    }
    return ground;
  }
  const upper=floorPaths(recipe,spine.filter(p=>p[3]===1),1);
  const {minX:x,minZ:z}=recipe.stairs;
  ground.nodes.push({id:'lower-turn',x:x+.61,z:z+.66},{id:'upper-turn',x:x+1.75,z:z+.66,level:1},...upper.nodes);
  ground.links.push(['stairs','lower-turn',.84,'lower'],['lower-turn','upper-turn',.84,'turn'],
    ['upper-turn','landing',.84,'upper'],...upper.links);
  return ground;
}
function floorPaths(recipe,spine,level=0){
  const onFloor=p=>(p.level??0)===level;
  const {width,depth,door,rearDoor,parts,id}=recipe;
  const walls=parts.filter(p=>p.solid&&onFloor(p));
  const furniture=compileFurniture(recipe.furniture.filter(onFloor),{id,storeys:recipe.storeys??1,origin:{x:0,z:0},right:{x:1,z:0},front:{x:0,z:1},
    walls,bounds:{minX:-width/2,maxX:width/2,minZ:-depth,maxZ:0}});
  // Match the square corner clearance used by swept Sim collisions.
  const obstacles=[...walls,...furniture.map(f=>f.bounds)].map(w=>expanded(w,WALK_RADIUS+.002));
  // Keep the interior branch points and control stances beyond the whole
  // inward swing. Only the straight threshold link should enter this area.
  if(recipe.stairs)obstacles.push(expanded(recipe.stairs,WALK_RADIUS+.002));
  function reserveSwing(d,sign){
    const pivot=d.z+sign*doorPivotZ({kind:recipe.kind,door:d}),tip=pivot-sign*d.clearWidth/d.leaves;
    obstacles.push(expanded({minX:d.x-d.clearWidth/2,maxX:d.x+d.clearWidth/2,
      minZ:Math.min(pivot,tip),maxZ:Math.max(pivot,tip)},WALK_RADIUS+DOOR_HALF_DEPTH));
  }
  if(!level){
    reserveSwing(door,1);
    if(rearDoor)reserveSwing(rearDoor,-1);
  }
  // Reserve the hinge-side strip of an open apartment door. A Sim
  // following the edge of its guide must pass the handle as well.
  for(const u of recipe.units??[])if(onFloor(u)&&u.door){
    const d=u.door,[nx,nz]=d.normal,side=(d.hinge??-1)*d.width/2;
    const pivot=doorPivotZ({kind:recipe.kind,door:d});
    const x=d.x+nx*pivot+nz*side,z=d.z+nz*pivot-nx*side;
    const endX=x-nx*d.width,endZ=z-nz*d.width;
    obstacles.push(expanded({minX:Math.min(x,endX),maxX:Math.max(x,endX),
      minZ:Math.min(z,endZ),maxZ:Math.max(z,endZ)},WALK_RADIUS+DOOR_HALF_DEPTH+.002));
  }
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
  if(level){
    const [id,x,z]=spine[0];
    if(id!==(recipe.stairs.straight?'landing-'+level:'landing'))throw Error('No stair landing for '+recipe.id);
    nodes.push({id,x,z});
  }else nodes.push(inside);
  for(const [key,x,z] of spine)connect({id:key,x,z},nodes);
  if(!level&&rearDoor)connect({id:'rear-inside',x:rearDoor.x,z:rearDoor.z+1.85},nodes);
  const anchors=nodes.slice();
  function serve(key,p){
    if(!regions.some(r=>contains(r,p.x,p.z)))connect({id:key,...p},anchors);
  }
  for(const f of furniture){
    for(const s of f.slots)serve(s.id,s.position);
    if(f.lamp)serve(f.id+'-lamp',f.lamp.approach);
  }
  for(const sw of [...recipe.lightControls,recipe.porchControl].filter(onFloor)){
    const [x,z]=sw.approach;serve('switch-'+(sw.room??'porch'),{x,z});
  }
  // Approach remains outside the full shell bounds, including on a recessed
  // porch. One continuous doorway link spans the recess to the real threshold.
  if(level)for(const p of nodes)p.level=level;
  return {outside:1.15,inside:inside.z,back:inside.z,portalWidth:door.clearWidth-2*DOOR_HALF_DEPTH,nodes,links};
}
