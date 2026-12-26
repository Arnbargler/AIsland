// Focused deterministic reconstruction from Colossus seed 42, Dec 26:
// Michelle (#993) at the rounded front corner of a stopped bus,
// committed to the actual n-4-4 turn, with the same crossing locks.
import {Kernel,DEFAULT_CONFIG} from '../../src/server/kernel.js';
import {vehicleBody} from '../../src/shared/mobility.js';

export function michelleBus(){
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',count:993,cars:0,buses:1,freeWalking:true});
  for(let id=1;id<993;id++)k.remove(id);
  const i=k.slots.get(993),traffic=k.traffic,v=traffic.vehicles[0],turn=traffic.turns.find(t=>t.id==='n-4-4:turn:1:0');
  const anchor=k.street.net.links.findIndex(l=>l.id==='n-4-4:side:0'),link=k.street.net.links[anchor];
  const corner=k.street.endStep(anchor,link.a),onward=k.street.net.links.findIndex(l=>l.id==='r-4-4-z:walk:-1:0');
  // Use a local required destination beyond the corner on the way home (representative local route);
  // the full 600-building city and all its other actors are unnecessary.
  const goal={link:onward,x:corner.x,z:corner.z+10};
  // Grant while crossing is clear, exactly as a real committed vehicle.
  v.lane.occupants.delete(v.slot);v.lane=turn.from;v.lane.occupants.add(v.slot);
  v.phase='lane';v.s=v.lane.stops.bus;v.speed=0;v.next=turn;
  v.pose={x:v.lane.from.x+v.lane.dx*v.s,z:v.lane.from.z+v.lane.dz*v.s,dx:v.lane.dx,dz:v.lane.dz};
  v.body=vehicleBody(v.pose,v.profile);traffic.grid.move(v.slot,v.pose.x,v.pose.z);
  if(traffic.grant(v))throw Error('Fixture could not grant clear turn');
  // Project the exported axle position onto the real compiled turn polyline.
  const bus={x:6.29497052633338,z:6.943443321167183},m=turn.motion;
  let best=null;
  for(let j=1;j<m.poses.length;j++){
    const a=m.poses[j-1],b=m.poses[j],dx=b.x-a.x,dz=b.z-a.z;
    const t=Math.max(0,Math.min(1,((bus.x-turn.junction.x-a.x)*dx+(bus.z-turn.junction.z-a.z)*dz)/(dx*dx+dz*dz)));
    const x=turn.junction.x+a.x+dx*t,z=turn.junction.z+a.z+dz*t,d=Math.hypot(bus.x-x,bus.z-z);
    const fx=a.dx+(b.dx-a.dx)*t,fz=a.dz+(b.dz-a.dz)*t,len=Math.hypot(fx,fz);
    if(!best||d<best.d)best={d,s:m.cumulative[j-1]+(m.cumulative[j]-m.cumulative[j-1])*t,pose:{x,z,dx:fx/len,dz:fz/len}};
  }
  v.lane.occupants.delete(v.slot);v.phase='turn';v.s=best.s;v.pose=best.pose;v.body=vehicleBody(v.pose,v.profile);traffic.grid.move(v.slot,v.pose.x,v.pose.z);
  // The later N export records Michelle still trapped beside the same bus.
  const p={x:5.806568178248288,z:2.3410993848568413};
  k.x[i]=k.prevX[i]=p.x;k.z[i]=k.prevZ[i]=p.z;k.walkLink[i]=anchor;k.grid.move(i,p.x,p.z);k.free.refresh(i);
  k.street.assign(i,[corner,goal],'required');
  if(!k.verify())throw Error('Michelle fixture starts without clearance');
  return {k,i,v,turn,anchor,goal,p};
}
