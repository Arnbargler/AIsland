// Frontage is local X. The shop faces +Z with its front wall on Z=0.
// Parking is measured from that wall, leaving an apron for pedestrians.
import {shopShell} from './shop-shells.js';
import {shopInterior} from './shop-interiors.js';
export const SMALL_SHOPS=Object.freeze([
  Object.freeze({id:'bakery-v1',name:'Bakery',style:'bakery',job:'bakery-clerk',frontSetback:2.4}),
  Object.freeze({id:'willow-foods-v1',name:'Willow Foods',style:'willow',job:'grocery-clerk',frontSetback:6.5}),
  Object.freeze({id:'roast-king-v1',name:'Roast King',style:'roast',job:'barista',frontSetback:2.4}),
  Object.freeze({id:'quick-mart-v1',name:'Quick Mart',style:'quick',job:'convenience-clerk',frontSetback:2.4})
]);
export const MEDIUM_SHOPS=Object.freeze([
  Object.freeze({id:'maple-table-v1',name:'Maple Table',style:'maple',job:'server',frontSetback:6.5,parkingX:[-6.90,-3.98,1.08,4.0],size:'medium'}),
  Object.freeze({id:'burger-world-v1',name:'Burger World',style:'burger',job:'server',frontSetback:2,size:'medium',driveThrough:Object.freeze({width:20,depth:19,orderZ:-4.6,pickupZ:-7.6,trackX:7.4,turnRadius:3.3,accessRadius:7,backTurnZ:-10.8,laneWidth:3.2,mouthInner:1.7,mouthOuter:4.2,rearPavementZ:-16.6})}),
  Object.freeze({id:'fuel-box-v1',name:'Fuel Box',style:'fuel',job:'convenience-clerk',frontSetback:10.8,offsetX:-3,size:'medium',driveThrough:Object.freeze({service:'fuel',width:22,depth:16,trackX:7.7,turnRadius:3.3,accessRadius:7,backTurnZ:6.5,laneWidth:3.2,mouthInner:1.7,mouthOuter:4.2,rearPavementZ:.8,fuelDownstreamX:-1.9})})
]);
export function smallShopRecipes(){
  return [...SMALL_SHOPS,...MEDIUM_SHOPS].map(({id,name,style,job,frontSetback,parkingX,size='small',driveThrough,offsetX})=>{
    const shell=shopShell(style),side=.4,back=.6;
    const fit={width:Math.max(shell.width+2*(side+.4),parkingX?2*(Math.max(...parkingX.map(x=>Math.max(Math.abs(x),Math.abs(x+2.9))))+.4):0),depth:frontSetback+shell.depth+back+.4,side,back,projection:1.2};
    const parking=(parkingX??(style==='willow'?[-1.4,1.7]:[])).map((x,i)=>({
      id:parkingX?'bay-'+i:i?'right':'left',minX:x,maxX:x+2.9,minZ:1.15,maxZ:6.35
    }));
    if(driveThrough)Object.assign(fit,{width:driveThrough.width,depth:driveThrough.depth,back:.35,projection:frontSetback});
    return {id,name,job,size,kind:'shop',fit,frontSetback,parking,...(offsetX?{offsetX}:{}),...(driveThrough?{driveThrough}:{}),...shell,...shopInterior(style)};
  });
}
