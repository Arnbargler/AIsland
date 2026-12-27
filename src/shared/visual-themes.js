// One warm contemporary palette. Authored finish IDs stay stable.
// The server uses only the allowlisted IDs/file names to serve assets.
import {CURTAIN_STYLES} from './windows.js';
const colors=values=>Object.freeze(values);
const style=(id,label,finishTints,materialColors,curtainColors,curtainPatterns)=>Object.freeze({
  id,label,finishTints:colors(finishTints),materialColors:colors(materialColors),
  curtainStyles:Object.freeze(CURTAIN_STYLES.map((s,i)=>Object.freeze({...s,color:curtainColors?.[i]??s.color,pattern:curtainPatterns?.[i]??s.pattern})))
});
export const VISUAL_THEMES=Object.freeze({
  modern:style('modern','Modern · Contemporary',{
    'paint-white':0xfff6dd,'paint-cream':0xf2dfbc,'paint-green':0x285856,'stain-oak':0xc38749,'stain-walnut':0x6d462b,'limestone':0xe3d7be,
    'brick-red':0xbb6544,'brick-brown':0x8e573b,'brick-burgundy':0x883d35,'brick-copper':0xc88246,'brick-buff':0xe4bc8f,
    'siding-white':0xf8ecd2,'siding-cream':0xf5dab0,'siding-sage':0x839e7a,'siding-blue':0x41868d,'siding-yellow':0xeaba67,'siding-grey':0x887967,
    'roof-charcoal':0x473529,'roof-grey':0x816659,'roof-brown':0x683d24,'roof-slate-green':0x304b3e,
    'plaster-cream':0xf8e7ca,'plaster-white':0xfff9eb,'plaster-sage':0xbcceb1,'plaster-peach':0xf1c6a5,'plaster-blue':0xb3d2d0,
    'carpet-beige':0xd7b98d,'carpet-green':0x90ab80,'carpet-rose':0xcf917b,
    'wood-oak':0xd6a66e,'wood-walnut':0x885332,'wood-mahogany':0x80402b,'wood-blonde':0xe7c792,'wood-painted-white':0xfff9e9,
    'sofa-weave-teal':0x387872,'sofa-weave-rust':0xc76644,'sofa-weave-olive':0x80985c,'sofa-tweed-grey':0x857962,'sofa-tweed-gold':0xcf9944,'sofa-plaid-blue':0x689496,'sofa-plaid-rose':0xcf8268,
    'linen-cream':0xfff7e1,'linen-blue':0x9acbcf,'linen-green':0xa6c494,'linen-rose':0xe4ab97,'linen-plaid':0xe0c49d,'pillow-white':0xf4f3ef,'pillow-cream':0xe6e2d9,'pillow-blue':0xc4cdd1,
    'laminate-cream':0xfbe3c5,'laminate-mint':0xbad1bc,'laminate-rose':0xd7aaa0,'laminate-grey':0xae9e89,
    'enamel-white':0xfffaec,'enamel-mint':0xa3caae,'enamel-blue':0x91b9bc,'enamel-butter':0xeac577,
    'porcelain-white':0xfff9ec,'porcelain-ivory':0xf6ecd9,'porcelain-mint':0xcce3d3,'porcelain-pink':0xecc7bc
  },{'shop-green':0x22504b,'furniture-wood':0xa77444,'counter-cream':0xf5dab4,'cooler-metal':0xc3c8cb,'register-metal':0x3c4246,'home-gutter':0x62452d,'roof':0x573b2e,'lamp-metal':0x523c2e},
  [0xf3e9ce,0xaac3a3,0xd59884,0x579792,0xd9b472,0x799fad,0xc98259,0xffedc4],['linen','stripe','linen','linen','check','stripe','linen','linen'])
});
export const DEFAULT_VISUAL_THEME='modern';
export const THEME_PACK_FILES=Object.freeze(['manifest.json','large.png','small.png','curtains.png']);
export function visualTheme(id){return VISUAL_THEMES[Object.hasOwn(VISUAL_THEMES,id)?id:DEFAULT_VISUAL_THEME];}
export const themeTint=(theme,id,fallback)=>theme.finishTints[id]??fallback;
