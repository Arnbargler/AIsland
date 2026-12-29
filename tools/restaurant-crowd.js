// Headless, deterministic doorway and claim observations. No production hooks.
// node tools/restaurant-crowd.js [city|rush|day] [seed]
import {Kernel} from '../src/server/kernel.js';

const [mode='rush',seed='42']=process.argv.slice(2);
if(!['city','rush','day'].includes(mode))throw Error('Use city, rush or day');
const city=mode==='city',hz=60;
const k=new Kernel({
  hz,publishHz:30,seed:Number(seed),layout:'streets',curvedRoads:true,irregularRoads:true,
  trafficDistribution:'distributed',pedestrianRecovery:true,freeWalking:true,
  activities:true,residents:true,life:true,clockRate:24,
  ...city?{count:1000,size:1000,cars:500,buses:50,shops:14,mediumShops:10,homes:24,
    mediumHomes:25,smallApartments:38,mediumApartments:25}:
    {count:96,size:300,cars:0,buses:0,mediumShops:1}
});
const restaurants=k.world.streetGeometry.buildings.filter(b=>b.slots.some(s=>s.role==='dine'));
const ticks=hz*3600*(mode==='day'?24:4)/24;
const peak={};
let current;
function sample(){
  let doorCrowd=0,doorStalls=0,outsideDining=0,outsideKitchen=0;
  for(const b of restaurants){
    const {x,z}=b.door.center;
    let nearby=0;
    for(let i=0;i<k.count;i++){
      if((k.x[i]-x)**2+(k.z[i]-z)**2>16)continue;
      nearby++;
      const state=k.recovery.states.get(k.id[i]);
      if(k.active[i]&&state&&k.tick-state.lastForward>=30*hz)doorStalls++;
    }
    doorCrowd=Math.max(doorCrowd,nearby);
  }
  for(const id of k.activities.active){
    const s=k.activities.people.get(id).slot;
    if(!s||!['fridge','cook','eat','dine'].includes(s.role))continue;
    const i=k.slots.get(id),l=k.street.net.links[k.walkLink[i]],t=l.threshold??l.balcony;
    if(l.building===s.building&&(l.kind==='interior'&&!l.balcony||
        t&&(k.x[i]-t.x)*t.front.x+(k.z[i]-t.z)*t.front.z<0))continue;
    if(s.role==='dine')outsideDining++;
    else outsideKitchen++;
  }
  current={doorCrowd,doorStalls,outsideDining,outsideKitchen};
  for(const [key,n] of Object.entries(current))peak[key]=Math.max(peak[key]??0,n);
}
for(let tick=0;tick<=ticks;tick++){
  if(tick)k.step();
  if(tick%120===0||tick%900===0)sample();
  if(tick%900===0&&!k.verify())throw Error('Kernel validation failed at tick '+tick);
}
const life=k.life.counters;
console.log(JSON.stringify({mode,seed:k.config.seed,ticks,restaurants:restaurants.length,current,peak,
  homeMeals:life.finished.eat??0,restaurantMeals:life.restaurantMeals,diningStarts:k.activities.counters.dines,
  failedLifePlans:life.planFailures},null,2));
