import {inRect,walkPoint,walkSegment,WALK_RADIUS} from '../shared/mobility.js';
import {MEMORY_POLICY} from './navigation-memory.js';
import {outdoorLink} from './free-walking.js';
const ARRIVAL=.08,MAX_ROAM_STEPS=32;
const other=(l,n)=>l.a===n?l.b:l.a;
const hasNode=(l,n)=>l.a===n||l.b===n;

// Cold route plans per dense slot; hot link/cursor arrays move with the kernel's
// other slot fields. Each accepted movement stays entirely inside the active
// convex centre-safe corridor, and transitions only occur in shared pockets.
export class StreetWalking {
  constructor(kernel,network){
    this.k=kernel;this.net=network;this.routes=new Array(kernel.x.length);this.intents=kernel.config.pedestrianRecovery?new Array(kernel.x.length):null;this.entries=0;this.exits=0;this.initialVisits=0;this.initialHomeVisits=0;this.homeEntries=0;this.homeExits=0;
    const homes=kernel.world.streetGeometry.buildings.filter(b=>b.kind==='home');
    this.homes=homes.length;
    this.homeIds=new Set(homes.map(b=>b.id));
    this.bedSlots=homes.flatMap(b=>b.slots).filter(s=>s.role==='sleep').length;
    const apartments=homes.filter(b=>b.units);
    this.smallApartments=apartments.filter(b=>b.category==='small-apartment').length;
    this.mediumApartments=apartments.filter(b=>b.category==='medium-apartment').length;
    this.balconySeats=apartments.reduce((n,b)=>n+b.slots.filter(s=>s.balcony).length,0);
    this.apartmentUnits=apartments.reduce((n,b)=>n+b.units.length,0);
    this.hasBuildings=network.links.some(l=>l.kind==='doorway');this.parkingSpaces=kernel.world.streetGeometry.parking.length;this.furnitureCount=kernel.world.streetGeometry.buildings.reduce((n,b)=>n+b.furniture.length,0);this.slotCount=kernel.world.streetGeometry.buildings.reduce((n,b)=>n+b.slots.length,0);
    // The yard is a private branch. After a visit, return through the
    // threshold to a real indoor aisle before ordinary roaming resumes.
    this.yardReturns=new Map();
    const yards=kernel.world.streetGeometry.buildings.filter(b=>b.yard).map(b=>b.yard);
    if(yards.length)this.gardens={
      yards:yards.length,open:yards.filter(y=>!y.items.some(p=>p.kind==='screen')).length,
      seats:yards.reduce((n,y)=>n+y.seats.length,0),
      plants:yards.reduce((n,y)=>n+y.slots.filter(s=>s.role==='garden').length,0)
    };
    for(const l of network.links)if(l.yard&&l.kind==='doorway'){
      const link=network.adj[l.b].find(j=>network.links[j].kind==='interior');
      const aisle=network.links[link];
      this.yardReturns.set(l.building,{link,point:network.points[other(aisle,l.b)]});
    }
    // Keep idle strolls on the way to the street in homes with shared
    // stairs or two exits. Private rooms and gardens are for
    // deliberate visits. Cache the way out once for each indoor node.
    const towers=new Set(apartments.filter(b=>b.elevator).map(b=>b.id));
    this.elevatorExits=new Map();
    this.toStreet=new Map();
    if(kernel.config.life||apartments.length)for(const [i,l] of network.links.entries()){
      if(l.kind!=='doorway'||l.yard||!(l.stairHall||kernel.config.life&&this.yardReturns.has(l.building)))continue;
      if(towers.has(l.building))this.elevatorExits.set(l.building,{link:i,point:network.points[l.a]});
      const queue=[l.b];this.toStreet.set(l.b,i);
      for(const at of queue)for(const j of network.adj[at]){
        const path=network.links[j],to=other(path,at);
        if(path.kind!=='interior'||this.toStreet.has(to))continue;
        this.toStreet.set(to,j);queue.push(to);
      }
    }
  }
  spawn(random){
    const n=this.net,at=random()*n.spawnLength;
    let lo=0,hi=n.spawnOffsets.length-1;while(lo<hi){const m=(lo+hi)>>1;if(n.spawnOffsets[m]>at)hi=m;else lo=m+1;}
    const link=n.spawnLinks[lo],l=n.links[link],a=n.points[l.a],b=n.points[l.b];
    const t=random(),offset=(random()-.5)*(l.width-.9),dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
    return {link,x:a.x+(b.x-a.x)*t-dz*offset,z:a.z+(b.z-a.z)*t+dx*offset};
  }
  clear(i,x,z,nx,nz){
    const l=this.net.links[this.k.walkLink[i]];
    return this.k.free?this.k.free.clear(i,x,z,nx,nz):!!l&&walkSegment(l,x,z,nx,nz);
  }
  seedShopVisits(buildings,used=new Set()){
    // Explicit test destinations, assigned once to existing nearby walkers.
    // No spawn repositioning or special movement. Normal local trips resume.
    const k=this.k;
    for(const b of buildings){
      const order=Array.from({length:k.count},(_,i)=>i).filter(i=>!used.has(i)).sort((i,j)=>{
        const d=i=>(k.x[i]-b.origin.x)**2+(k.z[i]-b.origin.z)**2;
        return d(i)-d(j)||k.id[i]-k.id[j];
      });
      const targets=b.slots.filter(s=>s.role==='browse'||s.role==='dine').map(s=>s.position);
      for(const [n,i] of order.slice(0,3).entries()){
        const p=targets.length?targets[n%targets.length]:b.navigation.back;
        if(this.plan(i,p.x,p.z)){used.add(i);this.initialVisits++;}
      }
    }
    return used;
  }
  seedHomeVisits(buildings,used=new Set()){
    // Only ordinary test visits, not ownership or scripted domestic schedules.
    const k=this.k;
    for(const b of buildings){
      const order=Array.from({length:k.count},(_,i)=>i).filter(i=>!used.has(i)&&!k.activities?.active.has(k.id[i])).sort((i,j)=>{
        const d=i=>(k.x[i]-b.origin.x)**2+(k.z[i]-b.origin.z)**2;
        return d(i)-d(j)||k.id[i]-k.id[j];
      });
      const targets=b.slots.filter(s=>s.role==='sleep');
      for(const [n,i] of order.slice(0,targets.length).entries())if(this.plan(i,targets[n].position.x,targets[n].position.z,targets[n].link)){
        used.add(i);this.initialHomeVisits++;
      }
    }
    return used;
  }
  recordThreshold(i,x,z,nx,nz){
    const link=this.k.walkLink[i],l=this.net.links[link];
    const door=l.threshold??this.k.life?.unitDoors[link];
    if(!door)return;
    const t=door.center??door;
    const d=(x,z)=>(x-t.x)*door.front.x+(z-t.z)*door.front.z;
    const a=d(x,z)<0,b=d(nx,nz)<0;
    if(a===b)return;
    // A private apartment exit ends local use without counting another
    // crossing of the building exterior or switching the porch lights.
    if(!l.threshold){
      if(a)this.k.activities.crossedOut(i,l.building);
      return;
    }
    this.k.lighting?.threshold(i,b,l.building);
    const home=this.homeIds.has(l.building);
    if(b){
      this.entries++;if(home)this.homeEntries++;
    }else{
      this.exits++;if(home)this.homeExits++;
      this.k.activities?.crossedOut(i,l.building);
    }
  }
  buildingStats(){
    let inside=0,homeInside=0,balconyOccupied=0;const k=this.k;
    for(let i=0;i<k.count;i++){
      const l=this.net.links[k.walkLink[i]],t=l.threshold??l.balcony;
      if(l.balcony&&k.activities?.seated.has(k.id[i]))balconyOccupied++;
      if(l.kind==='interior'&&!l.balcony||(t&&(k.x[i]-t.x)*t.front.x+(k.z[i]-t.z)*t.front.z<0)){inside++;if(this.homes&&this.homeIds.has(l.building))homeInside++;}
    }
    return {shops:k.world.streetGeometry.buildings.length-this.homes,inside,
      ...(this.balconySeats?{balconySeats:this.balconySeats,balconyOccupied}:{}),
      ...(this.apartmentUnits?{apartmentUnits:this.apartmentUnits}:{}),
      ...(this.smallApartments?{smallApartments:this.smallApartments}:{}),
      ...(this.mediumApartments?{mediumApartments:this.mediumApartments}:{}),
      ...(this.gardens?{gardens:this.gardens}:{}),...(this.homes?{homes:this.homes,homeInside,homeEntries:this.homeEntries,homeExits:this.homeExits,initialHomeVisits:this.initialHomeVisits,bedSlots:this.bedSlots}:{}),entries:this.entries,exits:this.exits,initialVisits:this.initialVisits,parkingSpaces:this.parkingSpaces,furniture:this.furnitureCount,interactionSlots:this.slotCount};
  }
  remove(i,last){if(i!==last)this.routes[i]=this.routes[last];this.routes[last]=undefined;if(this.intents){this.intents[i]=this.intents[last];this.intents[last]=undefined;}}
  assign(i,steps,intent='required'){
    const k=this.k,last=steps.at(-1);
    if(!last)return false;
    k.recovery?.routeChanged(i);if(this.intents)this.intents[i]=intent;this.routes[i]=steps;k.walkCursor[i]=0;k.tx[i]=last.x;k.tz[i]=last.z;k.active[i]=1;k.detourUntil[i]=0;
    return true;
  }
  endStep(link,node,nextLink=link){
    const l=this.net.links[link],next=this.net.links[nextLink];
    if(!l||!next||!hasNode(l,node)||!hasNode(next,node))return null;
    const b=this.net.points[node],a=this.net.points[other(l,node)];
    // A biased endpoint on a wide guide can miss the next, narrower guide.
    // Aim at the shared node in that case, without changing a live position.
    const dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
    const offset=Math.max(0,Math.min(.4,l.width/2-WALK_RADIUS-.02)),x=b.x-dz*offset,z=b.z+dx*offset;
    if(walkPoint(l,x,z)&&walkPoint(next,x,z))return {link,x,z,node};
    if(walkPoint(l,b.x,b.z)&&walkPoint(next,b.x,b.z))return {link,x:b.x,z:b.z,node};
    return null;
  }
  roamingStep(link,x,z,dx,dz){
    const l=this.net.links[link];
    // x/z is the proposed centreline destination, not the actor position.
    // The original 40 cm right-hand bias fits ordinary sidewalks but can
    // exceed the centre-safe width of a junction throat or corner guide.
    const offset=Math.max(0,Math.min(.4,l.width/2-WALK_RADIUS-.02));
    const nx=x-dz*offset,nz=z+dx*offset;
    if(walkPoint(l,nx,nz))return {link,x:nx,z:nz};
    // The compiled shape, not just its nominal width, is authoritative.
    if(walkPoint(l,x,z))return {link,x,z};
    return null;
  }
  choose(i,strict=false){
    const timing=this.k.timing;
    if(!timing?.inStep)return this.chooseUntimed(i,strict);
    const t=timing.mark();
    try{return this.chooseUntimed(i,strict);}finally{timing.add('tripSelection',t);}
  }
  chooseUntimed(i,strict){
    const src=this.net.links[this.k.walkLink[i]];
    if(src?.level&&!src.flight&&this.elevatorExits.has(src.building)){
      // An idle resident can choose the same stairs or lift on the way
      // out as on a scheduled trip. Resume outdoor roaming at the door.
      const {point,link}=this.elevatorExits.get(src.building);
      if(this.plan(i,point.x,point.z,link))return true;
    }
    if(src?.yard){
      const {point,link}=this.yardReturns.get(src.building);
      return this.plan(i,point.x,point.z,link);
    }
    const memory=this.k.recovery?.memory,avoid=memory?.avoidance(this.k.id[i]);
    if(memory){
      for(let j=0;j<3;j++)if(this.chooseRoute(i,avoid,true))return true;
      if(strict)return false;
    }
    return this.chooseRoute(i,null,false);
  }
  chooseRoute(i,avoid,honorMemory){
    const k=this.k,n=this.net,steps=[],memory=k.recovery?.memory;
    let link=k.walkLink[i],l=n.links[link],a=n.points[l.a],b=n.points[l.b];
    let x=k.x[i],z=k.z[i],at=k.randomFor(i)<.5?l.a:l.b,remain=12+k.randomFor(i)*33;
    if(this.toStreet.get(l.b)===link)at=l.a;
    else if(this.toStreet.get(l.a)===link)at=l.b;
    else if(Math.hypot(x-n.points[at].x,z-n.points[at].z)<.3)at=other(l,at);
    if(avoid?.(link,{x,z},n.points[at])){
      const alternative=other(l,at);
      if(!avoid(link,{x,z},n.points[alternative]))at=alternative;
      else if(honorMemory)return false;
    }
    const finish=steps=>{
      const last=steps.at(-1);
      if(!last||!walkPoint(n.links[last.link],last.x,last.z))return false;
      if(honorMemory&&memory?.avoidsGoal(k.id[i],null,last.x,last.z))return false;
      return this.assign(i,steps,'roam');
    };
    for(let j=0;j<MAX_ROAM_STEPS;j++){
      l=n.links[link];a=n.points[other(l,at)];b=n.points[at];
      const dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
      const d=Math.max(0,Math.min(l.length,(b.x-x)*dx+(b.z-z)*dz));
      if(remain<d-.1){
        const back=d-remain;
        const goal=this.roamingStep(link,b.x-dx*back,b.z-dz*back,dx,dz);
        if(!goal)return false;
        steps.push(goal);
        return finish(steps);
      }
      const exit=this.toStreet.get(at);
      const choices=n.adj[at].filter(j=>{
        const path=n.links[j];
        if(j===link||path.yard||path.lift!==undefined||exit!==undefined&&exit!==j)return false;
        if(path.shopApproach&&l.kind!=='doorway'&&k.activities?.venues.has(path.shopApproach)&&
           !k.activities.interested(i,k.activities.venues.get(path.shopApproach)))return false;
        if(path.homeApproach&&l.kind!=='doorway'&&(path.stairHall||k.life&&this.yardReturns.has(path.homeApproach)))return false;
        return !avoid?.(j,b,n.points[other(path,at)]);
      });
      // An obstruction on the only way out is not a new destination.
      // Let the ordinary retry policy handle it without a zero-length trip.
      if(!choices.length&&exit!==undefined&&honorMemory)return false;
      // Endpoints at future doorways are legal destinations, not teleport
      // arrivals. Next trip leaves the same approach in the other direction.
      if(!choices.length){steps.push({link,x:b.x,z:b.z});return finish(steps);}
      remain=Math.max(.2,remain-d);
      const through=choices.filter(k=>n.links[k].kind!=='entrance');
      const chance=this.hasBuildings&&choices.some(k=>n.links[k].shopApproach) ? .5 : .9;
      const pool=through.length&&k.randomFor(i)<chance?through:choices;
      // At the route cap the last point is a destination, not a transfer.
      const next=pool[Math.floor(k.randomFor(i)*pool.length)];
      const step=this.endStep(link,at,j+1<MAX_ROAM_STEPS?next:link);
      if(!step)return false;
      steps.push(step);x=b.x;z=b.z;at=other(n.links[next],at);link=next;
    }
    // A bounded local trip can end at its last valid waypoint.
    return finish(steps);
  }
  plan(i,x,z,targetHint=-1,avoid=null){
    const steps=this.findPlan(i,x,z,targetHint,avoid);
    return steps?this.assign(i,steps):false;
  }
  findPlan(i,x,z,targetHint=-1,avoid=null,diagnostic=null){
    const timing=this.k.timing;
    if(!timing?.inStep)return this.findPlanUntimed(i,x,z,targetHint,avoid,diagnostic);
    const t=timing.mark();
    try{return this.findPlanUntimed(i,x,z,targetHint,avoid,diagnostic);}finally{timing.add('routeSearch',t);}
  }
  findPlanUntimed(i,x,z,targetHint,avoid,diagnostic){
    const fail=reason=>{if(diagnostic)diagnostic.reason=reason;return false;};
    const k=this.k,n=this.net,source=k.walkLink[i],src=n.links[source];
    if(!src)return fail('No source corridor');
    if(k.elevators?.people.has(k.id[i]))return fail('Elevator journey in progress');
    const hint=n.links[targetHint];
    const target=(!hint||hint.level===src.level)&&walkPoint(src,x,z)?source:
      hint&&walkPoint(hint,x,z)?targetHint:n.links.findIndex(l=>walkPoint(l,x,z));
    if(target<0||n.links[target].lift!==undefined)return fail('Goal outside walkable corridors');
    if(source===target&&this.clear(i,k.x[i],k.z[i],x,z)&&!avoid?.(source,{x:k.x[i],z:k.z[i]},{x,z}))return [{link:source,x,z}];
    const dst=n.links[target],N=n.points.length,dist=new Float64Array(N).fill(Infinity),parent=new Int32Array(N).fill(-1),via=new Int32Array(N).fill(-1);
    const heap=[];
    function push(node,cost){let j=heap.length;heap.push({node,cost});while(j){const p=(j-1)>>1;if(heap[p].cost<=cost)break;heap[j]=heap[p];j=p;}heap[j]={node,cost};}
    function pop(){const first=heap[0],last=heap.pop();if(heap.length){let i=0;for(;;){let j=i*2+1;if(j>=heap.length)break;if(j+1<heap.length&&heap[j+1].cost<heap[j].cost)j++;if(heap[j].cost>=last.cost)break;heap[i]=heap[j];i=j;}heap[i]=last;}return first;}
    for(const a of [src.a,src.b]){if(avoid?.(source,{x:k.x[i],z:k.z[i]},n.points[a]))continue;dist[a]=Math.hypot(n.points[a].x-k.x[i],n.points[a].z-k.z[i]);push(a,dist[a]);}
    let best=-1,bestCost=Infinity,visited=0;
    while(heap.length){
      const {node,cost}=pop();if(cost!==dist[node])continue;if(cost>=bestCost)break;if(avoid&&++visited>MEMORY_POLICY.maxSearchNodes)return fail('Memory-aware search limit');
      if((node===dst.a||node===dst.b)&&!avoid?.(target,n.points[node],{x,z})){const full=cost+Math.hypot(n.points[node].x-x,n.points[node].z-z);if(full<bestCost){best=node;bestCost=full;}}
      // A ride is an optional edge between two landing nodes, only in
      // this search. There is never a normal walking edge up a shaft.
      const stop=n.points[node].lift;
      if(stop?.entry&&(stop.building===src.building||stop.building===dst.building)){
        const ride=k.elevators.offer(i,stop,dst);
        if(ride&&cost+ride.cost<dist[ride.node]){
          dist[ride.node]=cost+ride.cost;parent[ride.node]=node;via[ride.node]=-2;
          push(ride.node,dist[ride.node]);
        }
      }
      for(const edge of n.adj[node]){
        const l=n.links[edge];
        // A private garden cannot shorten a trip between other places.
        if(l.yard&&!(src.yard&&src.building===l.building||dst.yard&&dst.building===l.building))continue;
        const next=other(l,node),d=cost+l.length;if(avoid?.(edge,n.points[node],n.points[next]))continue;
        if(d<dist[next]){dist[next]=d;parent[next]=node;via[next]=edge;push(next,d);}
      }
    }
    if(best<0)return fail(avoid?'No route avoiding remembered obstacles':'No connected route');
    // Reconstruct back from the unchanged destination so each intermediate
    // target can use the actual outgoing corridor, including on replans.
    const reverse=[{link:target,x,z}];let node=best;
    for(;;){
      if(via[node]===-2){
        const to=n.points[node].lift;
        node=parent[node];
        const p=n.points[node];
        reverse.push({link:p.lift.link,x:p.x,z:p.z,node,rideTo:to.level});
        if(parent[node]<0)return reverse.reverse();
        node=parent[node];continue;
      }
      const first=parent[node]<0,step=this.endStep(first?source:via[node],node,reverse.at(-1).link);
      if(!step)return fail('Incompatible corridor transition');
      reverse.push(step);
      if(first)return reverse.reverse();
      node=parent[node];
    }
  }
  // On entry only, look for people already traversing this narrow hall in
  // the opposite direction. Wait on the sidewalk or in the private room.
  // No reservation survives a change of route, removal or a cleared hall.
  opposingInHall(i,hall,inward){
    const k=this.k,g=k.grid;
    const x0=g.col(hall.minX),x1=g.col(hall.maxX),z0=g.row(hall.minZ),z1=g.row(hall.maxZ);
    for(let r=z0;r<=z1;r++)for(let c=x0;c<=x1;c++)for(let j=g.head[r*g.width+c];j!==-1;j=g.next[j]){
      if(j===i||!k.active[j])continue;
      const l=this.net.links[k.walkLink[j]];
      if(l.stairHall!==hall||l.lift!==undefined)continue;
      const step=this.routes[j][k.walkCursor[j]];
      if(step.node!==undefined&&(step.node===l.b)!==inward)return true;
    }
    return false;
  }
  waypoint(i){
    const k=this.k,route=this.routes[i];let cursor=k.walkCursor[i];
    if(!route?.length)return null;
    // Same-link reversals require reaching their end pocket. Different links
    // can transfer once the actor actually fits in the next safe region.
    while(cursor+1<route.length){
      const current=route[cursor],next=route[cursor+1],p=this.net.points[current.node];
      const nextLink=this.net.links[next.link],currentLink=this.net.links[current.link];
      if(current.rideTo!==undefined){
        if(!k.elevators.join(i,current)){
          // The final place in line went to someone else during the
          // approach. Search from the actual position with the full
          // landing excluded and the original destination intact.
          const goal=route.at(-1);
          const alternate=this.findPlan(i,goal.x,goal.z,goal.link);
          if(alternate)this.assign(i,alternate,this.intents?.[i]);
        }
        return null;
      }
      const flexible=k.free&&current.link!==next.link&&outdoorLink(currentLink)&&outdoorLink(nextLink)&&!k.recovery.states.get(k.id[i])?.retreat;
      // Step out of the path of a housemate arriving through the same
      // doorway. Stay on the existing route and walk back once clear.
      const wait=currentLink.hallWait;
      if(wait&&wait.node===current.node&&nextLink.stairHall&&inRect(wait.pocket,k.x[i],k.z[i])&&
          this.opposingInHall(i,nextLink.stairHall,false)){
        return Math.hypot(k.x[i]-wait.side.x,k.z[i]-wait.side.z)<.04?null:wait.side;
      }
      if(!p||(!flexible&&!(p.pocket&&inRect(p.pocket,k.x[i],k.z[i]))&&Math.hypot(k.x[i]-p.x,k.z[i]-p.z)>1.05))break;
      if(!walkPoint(nextLink,k.x[i],k.z[i]))break;
      // A doorway exit must actually be outside the shell before the
      // outdoor controller takes ownership. Never bypass an indoor portal.
      if(k.free&&outdoorLink(nextLink)&&!outdoorLink(currentLink)&&!k.free.space.clear(k.x[i],k.z[i],k.x[i],k.z[i]))break;
      if(nextLink.stairHall&&currentLink.stairHall!==nextLink.stairHall&&
          this.opposingInHall(i,nextLink.stairHall,current.node===nextLink.a))return null;
      cursor++;k.walkCursor[i]=cursor;k.walkLink[i]=next.link;k.detourUntil[i]=0;k.free?.transfer(i,currentLink);
    }
    const p=route[cursor];
    // An admitted escape must physically leave the locked crossing before
    // declaring arrival (including an optional roaming target on the stripes).
    // The original target is retained and can be reached after the vehicle.
    if(cursor===route.length-1&&Math.hypot(p.x-k.x[i],p.z-k.z[i])<=ARRIVAL&&!k.traffic?.egress.has(k.id[i])){
      if(k.recovery?.finishTemporary(i))return null;
      k.recovery?.routeChanged(i);k.arrivals++;if(!k.life)k.curtains?.arrived(i);if(!(k.activities?k.activities.arrived(i):this.choose(i)))return null;return this.routes[i][0];
    }
    return p;
  }
  verify(i){
    const k=this.k,route=this.routes[i],cursor=k.walkCursor[i];
    const riding=k.elevators?.people.get(k.id[i])?.stage==='riding';
    if(!route||cursor>=route.length||(!riding&&route[cursor].link!==k.walkLink[i])||!this.clear(i,k.x[i],k.z[i],k.x[i],k.z[i]))return false;
    for(let j=0;j<route.length;j++){
      const p=route[j],l=this.net.links[p.link];
      if(!l||!walkPoint(l,p.x,p.z))return false;
      if(j+1<route.length){
        const next=this.net.links[route[j+1].link];
        if(p.rideTo!==undefined){
          if(l.lift!==p.node||next?.lift===undefined||l.building!==next.building||(next.level??0)!==p.rideTo)return false;
          continue;
        }
        if(!next||!hasNode(l,p.node)||!hasNode(next,p.node)||!walkPoint(next,p.x,p.z))return false;
      }
    }
    return true;
  }
}
