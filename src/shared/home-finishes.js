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
  'porcelain-blue':{surface:'home-stone',color:0x254460},
  'clay-screen':{surface:'home-stone',color:0xe1845f},
  'polished-copper':{surface:'home-stone',color:0xbc7343},
  'ivory-render':{surface:'home-stone',color:0xffefd4},
  'terracotta':{surface:'home-stone',color:0xcd7855},
  'bronze-seam':{surface:'home-siding-photo',color:0x5c463a},
  'spruce-seam':{surface:'home-siding-photo',color:0x364e48},
  'ink-seam':{surface:'home-siding-photo',color:0x333e45},
  'sand-render':{surface:'home-stone',color:0xe3bb8d},
  'sea-glass':{surface:'home-stone',color:0xb8cabb},
  'oxblood':{surface:'home-wood',color:0x8b392c},
  'ink-blue':{surface:'home-wood',color:0x293f51},
  'smoked-bronze':{surface:'home-wood',color:0x422f24},
  'honey-oak':{surface:'home-wood',color:0xe3a258},
  'deep-teal':{surface:'home-wood',color:0x196a61},
  'saffron':{surface:'home-wood',color:0xe69923},
  'pine':{surface:'home-siding-photo',color:0x355840},
  'ocean-blue':{surface:'home-siding-photo',color:0x366284,horizontal:true},
  'marine-teal':{surface:'home-siding-photo',color:0x25565d,horizontal:true},
  'slate-blue':{surface:'home-siding-photo',color:0x698496},
  'pale-ash':{surface:'home-siding-photo',color:0xe6ba86},
  'apricot':{surface:'home-wood',color:0xee8b43},
  'persimmon':{surface:'home-wood',color:0xde621c},
  'pale-mint':{surface:'home-wood',color:0x96c6af},
  'marigold':{surface:'home-wood',color:0xf5ac19},
  'fired-brick':{surface:'home-brick',color:0xb65336},
  'limestone-ashlar':{surface:'home-ashlar',color:0xe8cca6},
  'blackened-bronze':{surface:'home-wood',color:0x2c2723},
  'walnut-golden':{surface:'home-walnut',color:0xa1693e},
  'walnut-natural':{surface:'home-walnut',color:0x915636},
  'walnut-smoked':{surface:'home-walnut',color:0x79482e},
  'walnut-red':{surface:'home-walnut',color:0x944e2c}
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
  'siding-white': {surface:'home-siding-photo',horizontal:true,color:0xf3f3e9},
  'siding-cream': {surface:'home-siding-photo',horizontal:true,color:0xe4d8bc},
  'siding-sage': {surface:'home-siding-photo',horizontal:true,color:0x9fae91},
  'siding-blue': {surface:'home-siding-photo',horizontal:true,color:0x8da5b9},
  'siding-yellow': {surface:'home-siding-photo',horizontal:true,color:0xe7d79c},
  'siding-grey': {surface:'home-siding-photo',horizontal:true,color:0xa2a5a3},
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
// The first eight names also reproduce the original catalogue examples
// when pinned on a placement. Every scheme fits either house size.
const trim=(cladding,accent,entry,door,frame='smoked-bronze',garage='honey-oak')=>({
  cladding,accent,entry,door,cover:'bronze-seam',windowFrame:frame,windowSill:frame,fascia:frame,deck:'honey-oak',garage
});
export const HOME_EXTERIORS=freeze({
  cedar:trim('cedar-honey','cedar-honey','cedar-honey','deep-teal'),
  sage:trim('eucalyptus','eucalyptus','eucalyptus','honey-oak'),
  clay:trim('ivory-render','terracotta','ivory-render','saffron'),
  twin:trim('barn-red','vanilla','honey-oak','saffron'),
  juniper:trim('limestone','pine','limestone','persimmon'),
  canyon:trim('fired-brick','fired-brick','fired-brick','pale-mint'),
  driftwood:trim('ivory-render','ocean-blue','ivory-render','marigold','smoked-bronze','paint-white'),
  tern:trim('pale-ash','marine-teal','pale-ash','apricot'),
  sandstone:trim('brick-buff','pine','pale-ash','oxblood'),
  orchard:trim('brick-red','siding-cream','siding-cream','paint-green','paint-cream','paint-cream'),
  copper:trim('brick-copper','marine-teal','cedar-honey','deep-teal'),
  espresso:trim('brick-brown','pale-ash','pale-ash','pale-mint','paint-cream','stain-walnut'),
  merlot:trim('brick-burgundy','siding-white','siding-white','ink-blue','paint-white','paint-white'),
  dune:trim('sand-render','cedar-honey','ivory-render','deep-teal'),
  lagoon:trim('sea-glass','vanilla','honey-oak','ink-blue','stain-walnut','stain-walnut'),
  harvest:trim('siding-yellow','siding-white','siding-white','oxblood','paint-white','paint-white'),
  estuary:trim('siding-blue','pale-ash','ivory-render','apricot','paint-cream','paint-cream'),
  fern:trim('siding-sage','siding-cream','siding-cream','oxblood','paint-cream','paint-cream'),
  coastal:trim('siding-white','marine-teal','cedar-honey','deep-teal','ink-blue','paint-white'),
  woodland:trim('pine','pale-ash','cedar-honey','marigold','paint-cream','honey-oak')
});
// A fixed exterior keeps its masonry even on authored placements. Leave
// the random house schemes and their original seeded ordering untouched.
// Each trim group keeps the stair panels, soffits, doors and railings
// coordinated. They are selected once per placement, never per floor.
const coastalTrim=[
  ['sea-glass','honey-oak','blackened-bronze'],
  ['terracotta','walnut-natural','smoked-bronze'],
  ['slate-blue','pale-ash','ink-blue']
];
const fixedExteriors=freeze({
  'arched-stucco':{...trim('ivory-render','clay-screen','walnut-golden','honey-oak','smoked-bronze'),canopy:'terracotta'},
  'maritime-tile':{...trim('ivory-render','porcelain-blue','walnut-natural','honey-oak','blackened-bronze'),canopy:'polished-copper',inset:'marine-teal',grout:'slate-blue'},
  'coastal-stucco':trim('ivory-render','sea-glass','honey-oak','honey-oak','blackened-bronze'),
  'limestone-walnut':{
    ...trim('limestone-ashlar','walnut-natural','walnut-natural','honey-oak','blackened-bronze'),
    cover:'ink-seam',deck:'stain-walnut'
  }
});
const exteriorIds=Object.keys(HOME_EXTERIORS);
const walnut=Object.keys(HOME_FINISHES).filter(id=>HOME_FINISHES[id].surface==='home-walnut');
const seams=['bronze-seam','spruce-seam','ink-seam'];
const roofs=[...seams,'roof-charcoal','roof-brown','roof-slate-green','roof-grey'];
// Authored maps can also specify standing-seam metal on a wall.
const wallIds=Object.keys(HOME_FINISHES).filter(id=>HOME_FINISHES[id].surface!=='home-shingles');
const exteriorTrim=['windowFrame','windowSill','door','fascia','garage','deck','shutter'];
// Keep these choices independent of placement order and the simulation RNG.
// A roof gets courses only on pitched volumes. A shallow shed keeps seams.
function varyTrim(b,seed,roles){
  const pick=(part,choices)=>choices[windowHash(seed,b.id+':exterior-v1:'+part)%choices.length];
  const pitched=b.parts.some(p=>p.finishRole==='cover'&&(p.kind==='hip'||p.kind==='gable'&&!p.mono));
  roles.cover=pick('cover',pitched?roofs:seams);
  const light=roles.windowFrame==='paint-white'||roles.windowFrame==='paint-cream';
  const frame=pick('frame',[roles.windowFrame,roles.windowFrame,light?'paint-white':'stain-walnut',light?'paint-cream':'ink-blue']);
  roles.windowFrame=roles.windowSill=roles.fascia=frame;
  roles.deck=pick('timber',['honey-oak','stain-oak','stain-walnut']);
  roles.garage=pick('garage',[roles.garage,roles.deck,frame]);
  roles.door=pick('door',[roles.door,roles.door,light?'deep-teal':'honey-oak',light?'ink-blue':'oxblood']);
}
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
  const fixed=b.exterior;
  const palettes=fixed?fixedExteriors:b.style?HOME_EXTERIORS:HOME_PALETTES;
  const pinned=Object.hasOwn(authored,'palette');
  let palette=pinned?authored.palette:fixed;
  if(!pinned&&!fixed){
    palette=b.style?exteriorIds[windowHash(seed,b.id+':exterior-v1:walls')%exteriorIds.length]:
      paletteIds[windowHash(seed,b.id+':home-finish-v1')%paletteIds.length];
  }
  if(typeof palette!=='string'||!Object.hasOwn(palettes,palette)||(fixed&&palette!==fixed))fail('palette');
  const roleOverrides=Object.hasOwn(authored,'roles')?authored.roles:{};
  overrides(roleOverrides,b.style?exteriorTrim:roleIds,'roles');
  const roles={...palettes[palette]};
  if(fixed==='limestone-walnut'){
    roles.accent=roles.entry=walnut[windowHash(seed,b.id+':walnut-stain')%walnut.length];
  }else if(fixed==='coastal-stucco'){
    const [panel,wood,metal]=coastalTrim[windowHash(seed,b.id+':coastal-trim')%coastalTrim.length];
    roles.accent=panel;
    roles.deck=roles.door=roles.entry=wood;
    roles.windowFrame=roles.windowSill=roles.fascia=metal;
  }else if(b.style&&!fixed&&!pinned)varyTrim(b,seed,roles);
  Object.assign(roles,roleOverrides);
  const windowOverrides=Object.hasOwn(authored,'windows')?authored.windows:{};
  record(windowOverrides,b.windows.map(w=>w.part),'windows');
  for(const [id,finishes] of Object.entries(windowOverrides))overrides(finishes,windowRoles,'windows.'+id);
  const windowDefaults={frame:roles.windowFrame,sill:roles.windowSill};
  if(roles.shutter)windowDefaults.shutter=roles.shutter;
  const windows=b.windows.map(w=>({...w,finish:Object.freeze({...windowDefaults,...(windowOverrides[w.part]??{})})}));
  const shellOverrides=Object.hasOwn(authored,'shell')?authored.shell:{};
  if(b.style){
    record(shellOverrides,['cladding','accent','entry','cover'],'shell');
    for(const [role,id] of Object.entries(shellOverrides)){
      if(!(role==='cover'?roofs:wallIds).includes(id))fail('shell.'+role);
      if(fixed==='coastal-stucco'&&role==='cladding'&&id!==roles.cladding)fail('shell.'+role);
      if(fixed&&HOME_FINISHES[id].surface!==HOME_FINISHES[roles[role]].surface)fail('shell.'+role);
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
