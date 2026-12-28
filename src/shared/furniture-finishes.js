// A finish belongs to a stable furniture placement/material role, not to
// its mesh or physical footprint. The existing catalogue remains reusable.
import {windowHash} from './windows.js';
const finish=(role,surface,color)=>Object.freeze({role,surface,color});
export const FURNITURE_FINISHES=Object.freeze({
  'wood-oak':finish('furniture-wood','home-wood',0xc89558),
  'wood-walnut':finish('furniture-wood','home-wood',0x795033),
  'wood-mahogany':finish('furniture-wood','home-wood',0x8d493a),
  'wood-blonde':finish('furniture-wood','home-wood',0xe0bf89),
  'wood-painted-white':finish('furniture-wood','home-wood',0xeee9da),
  'sofa-weave-teal':finish('upholstery','interior-fabric',0x6a9d96),
  'sofa-weave-rust':finish('upholstery','interior-fabric',0xb66f53),
  'sofa-weave-olive':finish('upholstery','interior-fabric',0x788a56),
  'sofa-tweed-grey':finish('upholstery','interior-tweed',0x9b9b94),
  'sofa-tweed-gold':finish('upholstery','interior-tweed',0xc4a063),
  'sofa-plaid-blue':finish('upholstery','interior-plaid',0x819bab),
  'sofa-plaid-rose':finish('upholstery','interior-plaid',0xb98582),
  'linen-cream':finish('bed-linen','interior-fabric',0xe8ddc4),
  'linen-blue':finish('bed-linen','interior-fabric',0x9ebbc8),
  'linen-green':finish('bed-linen','interior-fabric',0xafc5a1),
  'linen-rose':finish('bed-linen','interior-fabric',0xd7ada8),
  'linen-plaid':finish('bed-linen','interior-plaid',0xbfcabe),
  'pillow-white':finish('bed-pillow','interior-fabric',0xf3eee3),
  'pillow-cream':finish('bed-pillow','interior-fabric',0xe8dfc6),
  'pillow-blue':finish('bed-pillow','interior-fabric',0xc2d1d8),
  'laminate-cream':finish('counter-cream','interior-laminate',0xdac9ac),
  'laminate-mint':finish('counter-cream','interior-laminate',0xb8c8b2),
  'laminate-rose':finish('counter-cream','interior-laminate',0xcfaaa1),
  'laminate-grey':finish('counter-cream','interior-laminate',0xb7b8ad),
  'enamel-white':finish('appliance','furniture-enamel',0xf0eddf),
  'enamel-mint':finish('appliance','furniture-enamel',0xb6c9b2),
  'enamel-blue':finish('appliance','furniture-enamel',0xb6cbd4),
  'enamel-butter':finish('appliance','furniture-enamel',0xe3d7aa),
  'porcelain-white':finish('porcelain','furniture-enamel',0xf3eee4),
  'porcelain-ivory':finish('porcelain','furniture-enamel',0xe6d8b9),
  'porcelain-mint':finish('porcelain','furniture-enamel',0xc5d0bc),
  'porcelain-pink':finish('porcelain','furniture-enamel',0xe4c2b9)
});
const roles=Object.freeze([...new Set(Object.values(FURNITURE_FINISHES).map(f=>f.role))]);
const choices=Object.fromEntries(roles.map(role=>[role,Object.keys(FURNITURE_FINISHES).filter(k=>FURNITURE_FINISHES[k].role===role)]));
// Coordinate dining sets/wood, bathroom ceramics and kitchen surfaces by
// household; independently choose each bed's linen/pillow and each sofa.
const warm=Object.fromEntries(roles.map(role=>[role,choices[role].filter(id=>!/(grey|plaid)/.test(id))]));
const household=new Set(['furniture-wood','porcelain','appliance','counter-cream']);
export function compileFurnitureFinishes(building,placement,parts,seed,unit=building.id){
  const hasEdit=Object.hasOwn(placement,'appearance');
  if(building.kind!=='home'&&!hasEdit)return undefined;
  const edit=hasEdit?placement.appearance:{};
  const valid=roles.filter(role=>parts.some(p=>p.material===role));
  const fail=role=>{throw Error('Invalid furniture appearance: '+placement.id+' '+role);};
  if(!edit||typeof edit!=='object'||Array.isArray(edit)||Object.keys(edit).some(role=>!valid.includes(role)))fail('roles');
  const resolved={};
  for(const role of valid){
    const explicit=Object.hasOwn(edit,role),options=building.style&&!explicit?warm[role]:choices[role];
    if(!explicit&&building.kind!=='home')continue;
    const scope=household.has(role)?unit:building.id+':'+placement.id;
    const id=explicit?edit[role]:options[windowHash(seed,scope+':furniture-finish-v1:'+role)%options.length];
    if(!options.includes(id))fail(role);
    resolved[role]=id;
  }
  return Object.freeze(resolved);
}
