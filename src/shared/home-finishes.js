// Cold, renderer-independent finish catalogue. Geometry and physical material
// IDs remain in the building recipe; finish IDs only describe appearance.
import {windowHash} from './windows.js';
const freeze=record=>Object.freeze(Object.fromEntries(Object.entries(record).map(([k,v])=>[k,Object.freeze(v)])));
export const HOME_FINISHES=freeze({
  'paint-white': {surface:'home-wood',color:0xf7f5ed},
  'paint-cream': {surface:'home-wood',color:0xe7d4ac},
  'paint-green': {surface:'home-wood',color:0x55725b},
  'stain-oak': {surface:'home-wood',color:0xc28e55},
  'stain-walnut': {surface:'home-wood',color:0x805337},
  'limestone': {surface:'home-stone',color:0xd9d2bf}
});
export const HOME_PALETTES=freeze({
  traditional:{windowFrame:'paint-white',windowSill:'limestone',door:'paint-white',fascia:'paint-white',shutter:'paint-green'},
  natural:{windowFrame:'stain-oak',windowSill:'stain-oak',door:'stain-oak',fascia:'paint-cream',shutter:'stain-oak'},
  classic:{windowFrame:'stain-walnut',windowSill:'limestone',door:'stain-walnut',fascia:'stain-walnut',shutter:'stain-walnut'},
  cottage:{windowFrame:'paint-green',windowSill:'paint-cream',door:'paint-green',fascia:'paint-cream',shutter:'paint-green'},
  suburban:{windowFrame:'paint-cream',windowSill:'paint-cream',door:'paint-cream',fascia:'paint-white',shutter:'paint-cream'}
});
const paletteIds=Object.freeze(Object.keys(HOME_PALETTES));
const roleIds=Object.freeze(Object.keys(HOME_PALETTES.traditional));
const windowRoles=['frame','sill','shutter'];
const fail=m=>{throw Error('Invalid building appearance: '+m);};
function record(o,keys,name){
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))fail(name);
}
function overrides(o,keys,name){
  record(o,keys,name);
  for(const [key,value] of Object.entries(o))if(typeof value!=='string'||!Object.hasOwn(HOME_FINISHES,value))fail(name+'.'+key);
}
// Called once per world compilation, on either the browser or server.
// Stable IDs + visual-only hash, no consumption of the movement/world RNG.
// Old authored maps omit appearance and get a deterministic palette.
export function compileHomeFinishes(b,seed,authored={}){
  record(authored,['palette','roles','windows'],'appearance');
  const palette=Object.hasOwn(authored,'palette')?authored.palette:paletteIds[windowHash(seed,b.id+':home-finish-v1')%paletteIds.length];
  if(typeof palette!=='string'||!Object.hasOwn(HOME_PALETTES,palette))fail('palette');
  const roleOverrides=Object.hasOwn(authored,'roles')?authored.roles:{};
  overrides(roleOverrides,roleIds,'roles');
  const roles={...HOME_PALETTES[palette],...roleOverrides};
  const windowOverrides=Object.hasOwn(authored,'windows')?authored.windows:{};
  record(windowOverrides,b.windows.map(w=>w.part),'windows');
  for(const [id,finishes] of Object.entries(windowOverrides))overrides(finishes,windowRoles,'windows.'+id);
  const windows=b.windows.map(w=>({...w,finish:Object.freeze({frame:roles.windowFrame,sill:roles.windowSill,shutter:roles.shutter,...(windowOverrides[w.part]??{})})}));
  return {appearance:Object.freeze({palette,roles:Object.freeze(roles)}),windows};
}
