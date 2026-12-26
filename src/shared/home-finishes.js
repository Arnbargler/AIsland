// Cold, renderer-independent finish catalogue. Geometry and physical material
// IDs remain in the building recipe; finish IDs only describe appearance.
import {compileRoomFinishes} from './home-interiors.js';
import {windowHash} from './windows.js';
const freeze=record=>Object.freeze(Object.fromEntries(Object.entries(record).map(([k,v])=>[k,Object.freeze(v)])));
export const HOME_FINISHES=freeze({
  'paint-white': {surface:'home-wood',color:0xf7f5ed},
  'paint-cream': {surface:'home-wood',color:0xe7d4ac},
  'paint-green': {surface:'home-wood',color:0x55725b},
  'stain-oak': {surface:'home-wood',color:0xc28e55},
  'stain-walnut': {surface:'home-wood',color:0x805337},
  'limestone': {surface:'home-stone',color:0xd9d2bf},
  // Shell finish colours are target albedos, not per-colour image files.
  // Insertion order within a surface is stable for seeded selection.
  'brick-red': {surface:'home-brick',color:0xa65b43},
  'brick-brown': {surface:'home-brick',color:0x79533d},
  'brick-burgundy': {surface:'home-brick',color:0x814155},
  'brick-copper': {surface:'home-brick',color:0xc17b48},
  'brick-buff': {surface:'home-brick',color:0xc7a67c},
  'siding-white': {surface:'home-siding-photo',color:0xf3f3e9},
  'siding-cream': {surface:'home-siding-photo',color:0xe4d8bc},
  'siding-sage': {surface:'home-siding-photo',color:0x9fae91},
  'siding-blue': {surface:'home-siding-photo',color:0x8da5b9},
  'siding-yellow': {surface:'home-siding-photo',color:0xe7d79c},
  'siding-grey': {surface:'home-siding-photo',color:0xa2a5a3},
  'roof-charcoal': {surface:'home-shingles',color:0x41454a},
  'roof-grey': {surface:'home-shingles',color:0x777b80},
  'roof-brown': {surface:'home-shingles',color:0x715342},
  'roof-slate-green': {surface:'home-shingles',color:0x566958}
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
const shellSurfaces={brick:'home-brick',siding:'home-siding-photo',roof:'home-shingles'};
export const HOME_SHELL_OPTIONS=freeze(Object.fromEntries(Object.entries(shellSurfaces).map(([role,surface])=>[role,Object.keys(HOME_FINISHES).filter(id=>HOME_FINISHES[id].surface===surface)])));
const trimIds=Object.keys(HOME_FINISHES).filter(id=>['home-wood','home-stone'].includes(HOME_FINISHES[id].surface));

const fail=m=>{throw Error('Invalid building appearance: '+m);};
function record(o,keys,name){
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))fail(name);
}
function overrides(o,keys,name){
  record(o,keys,name);
  for(const [key,value] of Object.entries(o))if(typeof value!=='string'||!trimIds.includes(value))fail(name+'.'+key);
}
// Called once per world compilation, on either the browser or server.
// Stable IDs + visual-only hash, no consumption of the movement/world RNG.
// Old authored maps omit appearance and get a deterministic palette.
export function compileHomeFinishes(b,seed,authored={}){
  record(authored,['palette','roles','windows','shell','rooms'],'appearance');
  const palette=Object.hasOwn(authored,'palette')?authored.palette:paletteIds[windowHash(seed,b.id+':home-finish-v1')%paletteIds.length];
  if(typeof palette!=='string'||!Object.hasOwn(HOME_PALETTES,palette))fail('palette');
  const roleOverrides=Object.hasOwn(authored,'roles')?authored.roles:{};
  overrides(roleOverrides,roleIds,'roles');
  const roles={...HOME_PALETTES[palette],...roleOverrides};
  const windowOverrides=Object.hasOwn(authored,'windows')?authored.windows:{};
  record(windowOverrides,b.windows.map(w=>w.part),'windows');
  for(const [id,finishes] of Object.entries(windowOverrides))overrides(finishes,windowRoles,'windows.'+id);
  const windows=b.windows.map(w=>({...w,finish:Object.freeze({frame:roles.windowFrame,sill:roles.windowSill,shutter:roles.shutter,...(windowOverrides[w.part]??{})})}));
  const shellOverrides=Object.hasOwn(authored,'shell')?authored.shell:{};
  record(shellOverrides,Object.keys(HOME_SHELL_OPTIONS),'shell');
  const shell={};
  for(const [role,choices] of Object.entries(HOME_SHELL_OPTIONS)){
    // Independent salts, no palette/curtain compatibility weighting or RNG
    // consumption. Both wall families are resolved; only the recipe's wall
    // is drawn. Explicit edits must name a finish of the correct surface.
    const finish=Object.hasOwn(shellOverrides,role)?shellOverrides[role]:choices[windowHash(seed,b.id+':home-shell-v1:'+role)%choices.length];
    if(!choices.includes(finish))fail('shell.'+role);
    shell[role]=finish;
  }
  return {appearance:Object.freeze({palette,roles:Object.freeze(roles),shell:Object.freeze(shell),rooms:compileRoomFinishes(b,seed,Object.hasOwn(authored,'rooms')?authored.rooms:{})}),windows};
}
