import {inRect} from '../shared/mobility.js';
const ARRIVAL=.08;
const other=(l,n)=>l.a===n?l.b:l.a;

// Cold route plans per dense slot; hot link/cursor arrays move with the kernel's
// other slot fields. Each accepted movement stays entirely inside the active
// convex centre-safe corridor, and transitions only occur in shared pockets.
export class StreetWalking {
  constructor(kernel,network){
    this.k=kernel;this.net=network;this.routes=new Array(kernel.x.length);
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
    return !!l&&inRect(l.safe,x,z)&&inRect(l.safe,nx,nz);
  }
  remove(i,last){if(i!==last)this.routes[i]=this.routes[last];this.routes[last]=undefined;}
  assign(i,steps){
    const k=this.k,last=steps.at(-1);
    if(!last)return false;
    this.routes[i]=steps;k.walkCursor[i]=0;k.tx[i]=last.x;k.tz[i]=last.z;k.active[i]=1;k.detourUntil[i]=0;
    return true;
  }
  endStep(link,node){
    const l=this.net.links[link],b=this.net.points[node],a=this.net.points[other(l,node)];
    // Right-hand bias within the walk strip. The target is inside both the
    // link end pocket and any adjacent link at the node.
    const dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
    return {link,x:b.x-dz*.4,z:b.z+dx*.4,node};
  }
  choose(i){
    const k=this.k,n=this.net,steps=[];
    let link=k.walkLink[i],l=n.links[link],a=n.points[l.a],b=n.points[l.b];
    let x=k.x[i],z=k.z[i],at=k.randomFor(i)<.5?l.a:l.b,remain=12+k.randomFor(i)*33;
    if(Math.hypot(x-n.points[at].x,z-n.points[at].z)<.3)at=other(l,at);
    for(let j=0;j<32;j++){
      l=n.links[link];a=n.points[other(l,at)];b=n.points[at];
      const dx=(b.x-a.x)/l.length,dz=(b.z-a.z)/l.length;
      const d=Math.max(0,Math.min(l.length,(b.x-x)*dx+(b.z-z)*dz));
      if(remain<d-.1){
        const back=d-remain;
        steps.push({link,x:b.x-dx*back-dz*.4,z:b.z-dz*back+dx*.4});
        return this.assign(i,steps);
      }
      const choices=n.adj[at].filter(k=>k!==link);
      // Endpoints at future doorways are legal destinations, not teleport
      // arrivals. Next trip leaves the same approach in the other direction.
      if(!choices.length){steps.push({link,x:b.x,z:b.z});return this.assign(i,steps);}
      remain=Math.max(.2,remain-d);
      steps.push(this.endStep(link,at));
      const through=choices.filter(k=>n.links[k].kind!=='entrance');
      const pool=through.length&&k.randomFor(i)<.9?through:choices;
      const next=pool[Math.floor(k.randomFor(i)*pool.length)];x=b.x;z=b.z;at=other(n.links[next],at);link=next;
    }
    // A bounded local trip can end at its last valid waypoint.
    return this.assign(i,steps);
  }
  plan(i,x,z){
    const k=this.k,n=this.net,source=k.walkLink[i],src=n.links[source];
    if(!src)return false;
    const target=inRect(src.safe,x,z)?source:n.links.findIndex(l=>inRect(l.safe,x,z));
    if(target<0)return false;
    if(source===target)return this.assign(i,[{link:source,x,z}]);
    const dst=n.links[target],N=n.points.length,dist=new Float64Array(N).fill(Infinity),parent=new Int32Array(N).fill(-1),via=new Int32Array(N).fill(-1);
    const heap=[];
    function push(node,cost){let j=heap.length;heap.push({node,cost});while(j){const p=(j-1)>>1;if(heap[p].cost<=cost)break;heap[j]=heap[p];j=p;}heap[j]={node,cost};}
    function pop(){const first=heap[0],last=heap.pop();if(heap.length){let i=0;for(;;){let j=i*2+1;if(j>=heap.length)break;if(j+1<heap.length&&heap[j+1].cost<heap[j].cost)j++;if(heap[j].cost>=last.cost)break;heap[i]=heap[j];i=j;}heap[i]=last;}return first;}
    for(const a of [src.a,src.b]){dist[a]=Math.hypot(n.points[a].x-k.x[i],n.points[a].z-k.z[i]);push(a,dist[a]);}
    let best=-1,bestCost=Infinity;
    while(heap.length){
      const {node,cost}=pop();if(cost!==dist[node])continue;if(cost>=bestCost)break;
      if(node===dst.a||node===dst.b){const full=cost+Math.hypot(n.points[node].x-x,n.points[node].z-z);if(full<bestCost){best=node;bestCost=full;}}
      for(const edge of n.adj[node]){
        const l=n.links[edge],next=other(l,node),d=cost+l.length;
        if(d<dist[next]){dist[next]=d;parent[next]=node;via[next]=edge;push(next,d);}
      }
    }
    if(best<0)return false;
    const reverse=[];let node=best;
    while(parent[node]>=0){reverse.push(this.endStep(via[node],node));node=parent[node];}
    const steps=[this.endStep(source,node),...reverse.reverse(),{link:target,x,z}];
    return this.assign(i,steps);
  }
  waypoint(i){
    const k=this.k,route=this.routes[i];let cursor=k.walkCursor[i];
    if(!route?.length)return null;
    // Same-link reversals require reaching their end pocket. Different links
    // can transfer once the actor actually fits in the next safe rectangle.
    while(cursor+1<route.length){
      const current=route[cursor],next=route[cursor+1],p=this.net.points[current.node];
      if(!p||Math.hypot(k.x[i]-p.x,k.z[i]-p.z[i])>1.05)break;
      if(!inRect(this.net.links[next.link].safe,k.x[i],k.z[i]))break;
      cursor++;k.walkCursor[i]=cursor;k.walkLink[i]=next.link;k.detourUntil[i]=0;
    }
    const p=route[cursor];
    if(cursor===route.length-1&&Math.hypot(p.x-k.x[i],p.z-k.z[i])<=ARRIVAL){
      k.arrivals++;if(!this.choose(i))return null;return this.routes[i][0];
    }
    return p;
  }
  verify(i){
    const k=this.k,route=this.routes[i],cursor=k.walkCursor[i];
    if(!route||cursor>=route.length||route[cursor].link!==k.walkLink[i]||!this.clear(i,k.x[i],k.z[i],k.x[i],k.z[i]))return false;
    for(let j=0;j<route.length;j++){
      const p=route[j],l=this.net.links[p.link];
      if(!l||!inRect(l.safe,p.x,p.z))return false;
      if(j+1<route.length){const next=this.net.links[route[j+1].link];if(!next||![l.a,l.b].some(a=>a===next.a||a===next.b))return false;}
    }
    return true;
  }
}
