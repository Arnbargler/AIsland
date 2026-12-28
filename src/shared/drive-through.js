// A reusable local rear-axle drive-through guide. The same lot coordinates
// drive paving, curb mouths, queue stations, collision validation and traffic.
import {oriented,rect,coveredSegment,overlap,polygon,fits} from './planar.js';
import {VEHICLE_PROFILES,vehicleBody} from './mobility.js';
import {motionPose} from './road-path.js';

export function compileDriveThrough(b,lot,edge,P){
  const d=b.driveThrough,fail=t=>{throw Error('Invalid drive-through '+b.id+': '+t);};
  const buildingStation=lot.frontageDistance+lot.side*(b.navigation.doorX??0),tangent=edge.at(buildingStation);
  // Such a deep site has two straight frontage ports. Curved/skew-authored
  // lots need their own validated access guide rather than a guessed turn.
  if(edge.curved||Math.abs(b.right.x*tangent.dx+b.right.z*tangent.dz)<.99999)fail('requires aligned straight frontage');
  const R=P.lane+P.curb+P.verge+P.walk,setback=b.navigation.setback,zRoad=setback+R-P.lane/2;
  const zEdge=setback+R-P.lane,x=d.trackX,r=d.turnRadius,accessR=d.accessRadius,back=d.backTurnZ;
  const fuel=d.service==='fuel',centre={x:b.origin.x-b.right.x*(b.offsetX??0),z:b.origin.z-b.right.z*(b.offsetX??0)};
  const xform=(u,v)=>({x:centre.x+b.right.x*u+b.front.x*v,z:centre.z+b.right.z*u+b.front.z*v});
  const local=[],cumulative=[];let length=0;
  function point(x,z,dx,dz){
    const last=local.at(-1);if(last){const n=Math.hypot(x-last.x,z-last.z);if(n<1e-8)return;length+=n;}
    local.push({x,z,dx,dz});cumulative.push(length);
  }
  function line(a,c,vx,vz){const n=Math.ceil(Math.hypot(c[0]-a[0],c[1]-a[1])/.2);for(let i=1;i<=n;i++){const f=i/n;point(a[0]+(c[0]-a[0])*f,a[1]+(c[1]-a[1])*f,vx,vz);}}
  function arc(cx,cz,from,to,radius=r){const n=Math.ceil(Math.abs(to-from)*radius/.10),dir=Math.sign(to-from);for(let i=0;i<=n;i++){const a=from+(to-from)*i/n;point(cx+radius*Math.cos(a),cz+radius*Math.sin(a),-Math.sin(a)*dir,Math.cos(a)*dir);}}
  point(x+accessR,zRoad,-1,0);
  arc(x+accessR,zRoad-accessR,Math.PI/2,Math.PI,accessR);
  const down=zRoad-accessR;
  const clearZ=Math.min(down,setback-VEHICLE_PROFILES.car.rear-.25);
  line([x,down],[x,clearZ],0,-1);const entryClear=length;
  let order,pickup;
  if(fuel){
    line([x,clearZ],[x,back],0,-1);
    arc(x-r,back,0,-Math.PI/2);order=length;
    line([x-r,back-r],[d.fuelDownstreamX,back-r],-1,0);pickup=length;
    line([d.fuelDownstreamX,back-r],[-x+r,back-r],-1,0);
    arc(-x+r,back,-Math.PI/2,-Math.PI);
    line([-x,back],[-x,setback-VEHICLE_PROFILES.car.front-.65],0,1);
  }else{
    line([x,clearZ],[x,d.orderZ+1.4],0,-1);order=length;
    line([x,d.orderZ+1.4],[x,back],0,-1);
    arc(x-r,back,0,-Math.PI/2);
    line([x-r,back-r],[-x+r,back-r],-1,0);
    arc(-x+r,back,-Math.PI/2,-Math.PI);
    line([-x,back],[-x,d.pickupZ-1.4],0,1);pickup=length;
    line([-x,d.pickupZ-1.4],[-x,setback-VEHICLE_PROFILES.car.front-.65],0,1);
  }
  const exitHold=length;
  line([-x,setback-VEHICLE_PROFILES.car.front-.65],[-x,down],0,1);
  arc(-x-accessR,zRoad-accessR,0,Math.PI/2,accessR);
  const localMotion={poses:local,cumulative,length};
  const half=d.laneWidth/2,inner=x-half,outer=x+half,rearOuter=x+2.35,rear=d.rearPavementZ;
  // Keep each straight lane narrow; only the entrance flare and rear
  // turning pockets take extra asphalt. All three share the swept guide.
  const paving=fuel?[rect(-rearOuter,rear,rearOuter,setback)]:[rect(inner,rear,outer,setback),rect(-outer,rear,-inner,setback),
    rect(x-2.2,-3.8,inner,setback),rect(outer,rear,rearOuter,-7),
    rect(-rearOuter,rear,-outer,-7),rect(-inner,rear,inner,-11.1)];
  // Mouths use the original sidewalk pavement and flush driveway ramps.
  const mouths=[rect(x-d.mouthInner,setback,x+d.mouthOuter,zEdge),rect(-x-d.mouthOuter,setback,-x+d.mouthInner,zEdge)];
  const asphalt=[...paving,...mouths,rect(-x-accessR-5,zEdge,x+accessR+5,setback+R)];
  // Verify padded car through every sampled pose and interpolation. No
  // private lane may rely on grass, the building or the opposite road lane.
  for(let t=0;t<=length+.05;t+=.10){
    const p=motionPose(localMotion,Math.min(t,length)),body=vehicleBody(p,VEHICLE_PROFILES.car,.08).map(([x,z])=>({x,z}));
    if(!body.every((a,i)=>coveredSegment(asphalt,a,body[(i+1)%body.length])))fail('car sweep leaves pavement at '+t.toFixed(2)+' '+JSON.stringify(p));
  }
  const worldPose=p=>({...xform(p.x,p.z),dx:b.right.x*p.dx+b.front.x*p.dz,dz:b.right.z*p.dx+b.front.z*p.dz});
  const motion={poses:local.map(worldPose),cumulative,length};
  const worldRect=p=>oriented(centre,b.right,b.front,p);
  // Painted direction arrows use the same guide as the vehicles, not a
  // separate visual route. One stem and one convex triangular head each.
  const markings=[];
  for(const [u,z,dx,dz] of (fuel?[[x,8.7,0,-1],[0,back-r,-1,0],[-x,8.7,0,1]]:[[x,-.7,0,-1],[x,-8.4,0,-1],[0,back-r,-1,0],[-x,-2.6,0,1]])){
    const arrow=(a,c)=>xform(u+dx*a-dz*c,z+dz*a+dx*c);
    markings.push(polygon([arrow(-.95,-.13),arrow(.10,-.13),arrow(.10,.13),arrow(-.95,.13)]),
      polygon([arrow(.10,-.49),arrow(1.05,0),arrow(.10,.49)]));
  }
  const shape=worldRect(rect(-rearOuter,rear,rearOuter,setback));
  for(const r of paving)if(!fits(worldRect(r),lot.bounds))fail('pavement outside lot');
  for(const [i,p] of [[1,motion.poses[0]],[-1,motion.poses.at(-1)]]){
    const s=buildingStation-lot.side*i*(x+accessR),q=edge.at(s,lot.side*P.lane/2);
    if(s<edge.startReach+4||s>edge.length-edge.endReach-4||Math.hypot(p.x-q.x,p.z-q.z)>1e-5)fail('invalid road connection');
  }
  const objects=b.walls.filter(w=>w.outdoorSolid);
  for(const p of motion.poses){
    const hull=polygon(vehicleBody(p,VEHICLE_PROFILES.car,.08).map(([x,z])=>({x,z})));
    if(overlap(hull,b.bounds)||objects.some(o=>overlap(hull,o)))fail('sweep intersects building or kiosk');
  }
  const drives=mouths.map((m,i)=>{
    const u=i?-x:x,mid=buildingStation-lot.side*u,a=buildingStation-lot.side*m.minX,c=buildingStation-lot.side*m.maxX,s0=Math.min(a,c),s1=Math.max(a,c);
    if(s0<edge.startReach+P.approachTaper||s1>edge.length-edge.endReach-P.approachTaper)fail('junction clearance');
    const at=(s,t)=>{const {x,z}=edge.at(s,t*lot.side);return {x,z};};
    const parts=edge.strips(s0,P.lane*lot.side,s1,R*lot.side),walkParts=edge.strips(s0,(R-P.walk)*lot.side,s1,R*lot.side);
    const bounds=parts[0],q=edge.at(mid,P.lane*lot.side);
    return {id:b.id+':drive-'+(i?'exit':'entry'),road:lot.road,side:lot.side,s0,s1,bounds,parts,
      ports:[s0,s0+.22,s1-.22,s1].map(s=>({s,road:at(s,P.lane),curb:at(s,P.lane+P.curb),verge:at(s,P.lane+P.curb+P.verge),walk:at(s,R)})),
      pedestrianCrossing:walkParts[0],roadPort:{x:q.x,z:q.z},out:{x:-q.dz*lot.side,z:q.dx*lot.side},width:s1-s0};
  });
  return {id:b.id+':drive-through',building:b.id,service:fuel?'fuel':'burger',name:fuel?'Fuel Box':'Burger World',capacity:fuel?2:6,roadLane:edge.id+'-lane-'+lot.side,motion,entryClear,order,pickup,exitHold,
    bounds:shape,paving:paving.map(worldRect),markings,drives};
}
