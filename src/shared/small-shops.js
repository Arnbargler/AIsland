// Frontage is local X. The shop faces +Z with its front wall on Z=0.
// Parking is measured from that wall, leaving an apron for pedestrians.
import {shopShell} from './shop-shells.js';
import {shopInterior} from './shop-interiors.js';
export const SMALL_SHOPS=Object.freeze([
  Object.freeze({id:'bakery-v1',name:'Bakery',style:'bakery',job:'bakery-clerk',frontSetback:2.4}),
  Object.freeze({id:'willow-foods-v1',name:'Willow Foods',style:'willow',job:'grocery-clerk',frontSetback:6.5}),
  Object.freeze({id:'roast-king-v1',name:'Roast King',style:'roast',job:'barista',frontSetback:2.4})
]);
export function smallShopRecipes(){
  return SMALL_SHOPS.map(({id,name,style,job,frontSetback})=>{
    const shell=shopShell(style),side=.4,back=.6;
    const fit={width:shell.width+2*(side+.4),depth:frontSetback+shell.depth+back+.4,side,back,projection:1.2};
    const parking=style==='willow'?[-1.4,1.7].map((x,i)=>({
      id:i?'right':'left',minX:x,maxX:x+2.9,minZ:1.15,maxZ:6.35
    })):[];
    return {id,name,job,kind:'shop',fit,frontSetback,parking,...shell,...shopInterior(style)};
  });
}
