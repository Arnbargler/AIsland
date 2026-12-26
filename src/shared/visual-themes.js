// Client-side visual reinterpretations of the same stable finish IDs.
// The server uses only the allowlisted IDs/file names to serve assets.
import {CURTAIN_STYLES} from './windows.js';
const colors=values=>Object.freeze(values);
const style=(id,label,finishTints,materialColors,curtainColors,curtainPatterns)=>Object.freeze({
  id,label,finishTints:colors(finishTints),materialColors:colors(materialColors),
  curtainStyles:Object.freeze(CURTAIN_STYLES.map((s,i)=>Object.freeze({...s,color:curtainColors?.[i]??s.color,pattern:curtainPatterns?.[i]??s.pattern})))
});
export const VISUAL_THEMES=Object.freeze({
  '1950s':style('1950s','1950s · Traditional',{},{}),
  '1980s':style('1980s','1980s · Suburban',{
    'paint-white':0xf1eadb,'paint-cream':0xdac4a4,'paint-green':0x6c7770,'stain-oak':0xbd9367,'stain-walnut':0x704e36,'limestone':0xd4c2a7,
    'brick-red':0x99634d,'brick-brown':0x84674f,'brick-burgundy':0x875e5f,'brick-copper':0xb18b67,'brick-buff':0xcab696,
    'siding-white':0xeee9df,'siding-cream':0xe4d7be,'siding-sage':0xb2b7a0,'siding-blue':0x9dabb8,'siding-yellow':0xd9cb9c,'siding-grey':0xb0ada5,
    'roof-charcoal':0x4b4946,'roof-grey':0x827c75,'roof-brown':0x785b46,'roof-slate-green':0x61665d,
    'plaster-cream':0xf0dfc6,'plaster-white':0xf1eee5,'plaster-sage':0xc3c9b0,'plaster-peach':0xe3b6a5,'plaster-blue':0xaebfc9,
    'carpet-beige':0xbb9f84,'carpet-green':0x8e9c86,'carpet-rose':0xb48e90,
    'wood-oak':0xc79961,'wood-walnut':0x805e45,'wood-mahogany':0x8b503c,'wood-blonde':0xdac09d,'wood-painted-white':0xece6d8,
    'sofa-weave-teal':0x698f89,'sofa-weave-rust':0xb68d76,'sofa-weave-olive':0x999b78,'sofa-tweed-grey':0x989492,'sofa-tweed-gold':0xb8a98b,'sofa-plaid-blue':0x8497ab,'sofa-plaid-rose':0xb28b91,
    'linen-cream':0xede1cc,'linen-blue':0xb1c2d1,'linen-green':0xb8c4ad,'linen-rose':0xd5adb4,'linen-plaid':0xd2c2aa,'pillow-white':0xf0eee4,'pillow-cream':0xe5d6c0,'pillow-blue':0xc3cbd1,
    'laminate-cream':0xdccaaf,'laminate-mint':0xbcc8bf,'laminate-rose':0xd0b4b3,'laminate-grey':0xbeb8af,
    'enamel-white':0xf2ebe0,'enamel-mint':0xb7bc99,'enamel-blue':0xb5bec4,'enamel-butter':0xe3d3a9,
    'porcelain-white':0xf3eee8,'porcelain-ivory':0xe6d7be,'porcelain-mint':0xc4ccbb,'porcelain-pink':0xd9b3b5
  },{'shop-green':0x70554d,'furniture-wood':0x96724e,'counter-cream':0xc2b295,'cooler-metal':0xddd7c9,'register-metal':0x555757,'home-gutter':0x8f8275,'roof':0x5b524c,'lamp-metal':0x4e4841},
  [0xe5d7bc,0xb8b6a3,0xc5a0a5,0x91a9a6,0xc0aa93,0xa5b3c7,0xc0a08d,0xe4d4b7],['linen','stripe','check','diamond','check','stripe','dot','linen']),
  modern:style('modern','Modern · Contemporary',{
    'paint-white':0xf3f2ec,'paint-cream':0xd8d5cd,'paint-green':0x343d3d,'stain-oak':0xb6a68d,'stain-walnut':0x4a4642,'limestone':0xd0ceca,
    'brick-red':0x9a8580,'brick-brown':0x777370,'brick-burgundy':0x58585b,'brick-copper':0xb09a83,'brick-buff':0xd5cfc0,
    'siding-white':0xe6e6e2,'siding-cream':0xcec9bf,'siding-sage':0x777e7b,'siding-blue':0x596a75,'siding-yellow':0xb8ae99,'siding-grey':0x4f5457,
    'roof-charcoal':0x383b40,'roof-grey':0x696d71,'roof-brown':0x504c49,'roof-slate-green':0x424b4b,
    'plaster-cream':0xe8e4dc,'plaster-white':0xf3f3ef,'plaster-sage':0xc1c8c1,'plaster-peach':0xd3c6bd,'plaster-blue':0xb9c3cd,
    'carpet-beige':0xb9b2a6,'carpet-green':0x929792,'carpet-rose':0xa6a0a1,
    'wood-oak':0xbca78d,'wood-walnut':0x62574c,'wood-mahogany':0x514b47,'wood-blonde':0xd3c6b3,'wood-painted-white':0xf2f0ea,
    'sofa-weave-teal':0x657e82,'sofa-weave-rust':0xa2846e,'sofa-weave-olive':0x858d80,'sofa-tweed-grey':0x747b80,'sofa-tweed-gold':0xb6aea0,'sofa-plaid-blue':0x8b98a1,'sofa-plaid-rose':0xaaa1a0,
    'linen-cream':0xefede7,'linen-blue':0xb1bfca,'linen-green':0xb6c2ba,'linen-rose':0xc9bbb7,'linen-plaid':0xd2cfca,'pillow-white':0xf4f3ef,'pillow-cream':0xe6e2d9,'pillow-blue':0xc4cdd1,
    'laminate-cream':0xe8e6e1,'laminate-mint':0xb9c3bf,'laminate-rose':0xc6beb8,'laminate-grey':0xa2a8ab,
    'enamel-white':0xefefed,'enamel-mint':0xb9c0c2,'enamel-blue':0x9ba2a6,'enamel-butter':0x555b60,
    'porcelain-white':0xf4f4f2,'porcelain-ivory':0xe4e2de,'porcelain-mint':0xdce4e1,'porcelain-pink':0xe1dedb
  },{'shop-green':0x303d44,'furniture-wood':0x867f73,'counter-cream':0xc6c6c2,'cooler-metal':0xc3c8cb,'register-metal':0x3c4246,'home-gutter':0x44494d,'roof':0x44494c,'lamp-metal':0x333a40},
  [0xe8e5de,0xc9cac5,0xbab4b3,0x839197,0xa4a19a,0x737f8a,0xb4a698,0xf1eee6],['linen','stripe','linen','linen','check','stripe','linen','linen'])
});
export const DEFAULT_VISUAL_THEME='1950s';
export const THEME_PACK_FILES=Object.freeze(['manifest.json','large.png','small.png','curtains.png']);
export function visualTheme(id){return VISUAL_THEMES[Object.hasOwn(VISUAL_THEMES,id)?id:DEFAULT_VISUAL_THEME];}
export const themeTint=(theme,id,fallback)=>theme.finishTints[id]??fallback;
