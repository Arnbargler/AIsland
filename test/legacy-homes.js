// Authored regression fixtures for the two pre-redesign homes. Keep testing
// their working doors, lamp placements, parking and editor overrides without
// adding either to the live procedural mix.
import {generateWorld as generate} from '../src/shared/world.js';
import {BUILDING_CATALOG,BUNGALOW_RECIPE,COTTAGE_RECIPE} from '../src/shared/buildings.js';
export function generateWorld(options){
  const w=generate(options);let n=0;
  for(const b of w.streets?.buildings??[])if(BUILDING_CATALOG[b.recipe].kind==='home'){
    const l=w.streets.lots.find(p=>p.id===b.lot),i=n++;
    const width=Math.min(l.width,10+i%3);
    l.start+=(l.width-width)/2;l.width=width;l.depth=17+(i%3)*.5;
    b.recipe=i%2?COTTAGE_RECIPE:BUNGALOW_RECIPE;
    b.furniture=structuredClone(BUILDING_CATALOG[b.recipe].furniture);
  }
  return w;
}
export {generateWorld as legacyWorld};
