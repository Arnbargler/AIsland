// Cold, renderer-independent finish catalogue. Geometry and physical material
// IDs remain in the building recipe; finish IDs only describe appearance.
import {compileRoomFinishes} from './home-interiors.js';
import {windowHash} from './windows.js';
const freeze=record=>Object.freeze(Object.fromEntries(Object.entries(record).map(([k,v])=>[k,Object.freeze(v)])));
// New cladding, joinery and standing seams use existing neutral tiles.
// Keep the legacy random palettes independent of new contemporary colours.
const contemporary={
  'cedar-honey':{surface:'home-siding-photo',color:0xd08c4a},
  'eucalyptus':{surface:'home-siding-photo',color:0x829779},
  'barn-red':{surface:'home-siding-photo',color:0xb8553d},
  'vanilla':{surface:'home-siding-photo',color:0xfae7c0},
  'ivory-render':{surface:'home-stone',color:0xffefd4},
  'terracotta':{surface:'home-stone',color:0xcd7855},
  'bronze-seam':{surface:'home-siding-photo',color:0x5c463a},
  'smoked-bronze':{surface:'home-wood',color:0x422f24},
  'honey-oak':{surface:'home-wood',color:0xe3a258},
  'deep-teal':{surface:'home-wood',color:0x196a61},
  'saffron':{surface:'home-wood',color:0xe69923},
  'pine':{surface:'home-siding-photo',color:0x355840},
  'ocean-blue':{surface:'home-siding-photo',color:0x366284,horizontal:true},
  'marine-teal':{surface:'home-siding-photo',color:0x25565d,horizontal:true},
  'pale-ash':{surface:'home-siding-photo',color:0xe6ba86},
  'apricot':{surface:'home-wood',color:0xee8b43},
  'persimmon':{surface:'home-wood',color:0xde621c},
  'pale-mint':{surface:'home-wood',color:0x96c6af},
  'marigold':{surface:'home-wood',color:0xf5ac19},
  'fired-brick':{surface:'home-brick',color:0xb65336}
};
export const HOME_FINISHES=freeze({
  ...contemporary,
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
const trim=(cladding,accent,entry,door)=>({
  cladding,accent,entry,door,cover:'bronze-seam',windowFrame:'smoked-bronze',windowSill:'smoked-bronze',fascia:'smoked-bronze',deck:'honey-oak'
});
export const SMALL_HOME_PALETTES=freeze({
  cedar:trim('cedar-honey','cedar-honey','cedar-honey','deep-teal'),
  sage:trim('eucalyptus','eucalyptus','eucalyptus','honey-oak'),
  clay:trim('ivory-render','terracotta','ivory-render','saffron'),
  twin:trim('barn-red','vanilla','honey-oak','saffron')
});
export const MEDIUM_HOME_PALETTES=freeze({
  juniper:{...trim('limestone','pine','limestone','persimmon'),garage:'honey-oak'},
  canyon:{...trim('fired-brick','fired-brick','fired-brick','pale-mint'),garage:'honey-oak'},
  driftwood:{...trim('ivory-render','ocean-blue','ivory-render','marigold'),garage:'paint-white'},
  tern:{...trim('pale-ash','marine-teal','pale-ash','apricot'),garage:'honey-oak'}
});
const paletteIds=Object.freeze(Object.keys(HOME_PALETTES));
const roleIds=Object.freeze(Object.keys(HOME_PALETTES.traditional));
const windowRoles=['frame','sill','shutter'];
const shellSurfaces={brick:'home-brick',siding:'home-siding-photo',roof:'home-shingles'};
export const HOME_SHELL_OPTIONS=freeze(Object.fromEntries(Object.entries(shellSurfaces).map(([role,surface])=>[role,Object.keys(HOME_FINISHES).filter(id=>!Object.hasOwn(contemporary,id)&&HOME_FINISHES[id].surface===surface)])));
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
  const palettes=!b.style?HOME_PALETTES:Object.hasOwn(MEDIUM_HOME_PALETTES,b.style)?MEDIUM_HOME_PALETTES:SMALL_HOME_PALETTES;
  const palette=Object.hasOwn(authored,'palette')?authored.palette:b.style??paletteIds[windowHash(seed,b.id+':home-finish-v1')%paletteIds.length];
  if(typeof palette!=='string'||!Object.hasOwn(palettes,palette))fail('palette');
  const roleOverrides=Object.hasOwn(authored,'roles')?authored.roles:{};
  overrides(roleOverrides,roleIds,'roles');
  const roles={...palettes[palette],...roleOverrides};
  const windowOverrides=Object.hasOwn(authored,'windows')?authored.windows:{};
  record(windowOverrides,b.windows.map(w=>w.part),'windows');
  for(const [id,finishes] of Object.entries(windowOverrides))overrides(finishes,windowRoles,'windows.'+id);
  const windowDefaults={frame:roles.windowFrame,sill:roles.windowSill};
  if(roles.shutter)windowDefaults.shutter=roles.shutter;
  const windows=b.windows.map(w=>({...w,finish:Object.freeze({...windowDefaults,...(windowOverrides[w.part]??{})})}));
  const shellOverrides=Object.hasOwn(authored,'shell')?authored.shell:{};
  if(b.style){
    record(shellOverrides,['cladding','accent','entry'],'shell');
    for(const [role,id] of Object.entries(shellOverrides)){
      if(typeof id!=='string'||!Object.hasOwn(contemporary,id))fail('shell.'+role);
      roles[role]=id;
    }
    return {appearance:Object.freeze({palette,roles:Object.freeze(roles),rooms:compileRoomFinishes(b,seed,Object.hasOwn(authored,'rooms')?authored.rooms:{})}),windows};
  }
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
