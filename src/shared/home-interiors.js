// Interior finishes are cold art metadata, not walking surfaces or obstacles.
// Stable rectangle IDs are shared by both existing home recipes. The open
// kitchen/dining area is one zone; hall and doorway thresholds remain open.
import {windowHash} from './windows.js';
const freeze=o=>Object.freeze(Object.fromEntries(Object.entries(o).map(([k,v])=>[k,Object.freeze(v)])));
export const HOME_ROOMS=Object.freeze([
  ['living','living',-4,-3.04,-1.04,0],
  ['bath','bath',-4,-6.20,-1.04,-3.04],
  ['bed-left','bedroom',-4,-10.5,-1.04,-6.20],
  ['hall','hall',-1.04,-10.5,1.04,0],
  ['kitchen-dining','kitchen',1.04,-6.20,4,0],
  ['bed-right','bedroom',1.04,-10.5,4,-6.20]
].map(([id,use,minX,minZ,maxX,maxZ])=>Object.freeze({id,use,minX,minZ,maxX,maxZ})));
export const INTERIOR_SURFACES=freeze({
  'interior-plaster':{color:0xffffff,tileMeters:[1,1]},
  'interior-floral':{color:0xc8c1a6,tileMeters:[.52,.52]},
  'interior-stripe':{color:0xc3b7a1,tileMeters:[.48,.48]},
  'interior-diamond':{color:0xc0cbaf,tileMeters:[.56,.56]},
  'interior-atomic':{color:0xb5c8bd,tileMeters:[.65,.65]},
  'interior-panel':{color:0xa0774b,tileMeters:[.72,1.8]},
  'interior-hardwood':{color:0xba8e5c,tileMeters:[1.44,.72]},
  'interior-lino-check':{color:0xb4afa2,tileMeters:[.60,.60]},
  'interior-lino-speckle':{color:0xb7c2b0,tileMeters:[.72,.72]},
  'interior-carpet':{color:0xffffff,tileMeters:[.50,.50]},
  'interior-tile':{color:0xd7d6c3,tileMeters:[.60,.60]},
  'interior-fabric':{color:0xffffff,tileMeters:[.24,.24]},
  'interior-tweed':{color:0xffffff,tileMeters:[.22,.22]},
  'interior-plaid':{color:0xffffff,tileMeters:[.30,.30]},
  'interior-laminate':{color:0xffffff,tileMeters:[.48,.48]}
});
export const INTERIOR_FINISHES=freeze({
  'plaster-cream':{surface:'interior-plaster',color:0xf1e3c9,role:'wall'},
  'plaster-white':{surface:'interior-plaster',color:0xf5f2e7,role:'wall'},
  'plaster-sage':{surface:'interior-plaster',color:0xc9d1b2,role:'wall'},
  'plaster-peach':{surface:'interior-plaster',color:0xeac4ad,role:'wall'},
  'plaster-blue':{surface:'interior-plaster',color:0xb8cbd4,role:'wall'},
  'wallpaper-floral':{surface:'interior-floral',role:'wall'},
  'wallpaper-stripe':{surface:'interior-stripe',role:'wall'},
  'wallpaper-diamond':{surface:'interior-diamond',role:'wall'},
  'wallpaper-atomic':{surface:'interior-atomic',role:'wall'},
  'wood-paneling':{surface:'interior-panel',role:'wall'},
  'hardwood':{surface:'interior-hardwood',role:'floor'},
  'lino-check':{surface:'interior-lino-check',role:'floor'},
  'lino-speckle':{surface:'interior-lino-speckle',role:'floor'},
  'carpet-beige':{surface:'interior-carpet',color:0xd1b99b,role:'floor'},
  'carpet-green':{surface:'interior-carpet',color:0x9ba883,role:'floor'},
  'carpet-rose':{surface:'interior-carpet',color:0xc29893,role:'floor'},
  'ceramic-tile':{surface:'interior-tile',role:'floor'}
});
const paint=['plaster-cream','plaster-white','plaster-sage','plaster-peach','plaster-blue'];
const paper=['wallpaper-floral','wallpaper-stripe','wallpaper-diamond','wallpaper-atomic'];
const dryFloor=['hardwood','carpet-beige','carpet-green','carpet-rose'];
const choices={
  living:{wall:[...paint,...paper,'wood-paneling'],floor:dryFloor},
  bedroom:{wall:[...paint,...paper],floor:dryFloor},
  hall:{wall:[...paint,'wallpaper-stripe','wood-paneling'],floor:['hardwood','hardwood','carpet-beige']},
  kitchen:{wall:[...paint,'wallpaper-diamond','wallpaper-atomic'],floor:['lino-check','lino-speckle','hardwood']},
  bath:{wall:paint,floor:['ceramic-tile','ceramic-tile','lino-check','lino-speckle']}
};
// A continuous oak floor connects the living spaces. Quieter tones in
// the bedrooms and a tiled bath keep room boundaries legible overhead.
const contemporary={
  wall:['plaster-white','plaster-cream','plaster-white','plaster-sage','plaster-peach'],
  bedroom:['hardwood','carpet-beige'],dry:['hardwood'],wet:['ceramic-tile'],garage:['lino-speckle']
};
const invalid=m=>{throw Error('Invalid building appearance: '+m);};
export function compileRoomFinishes(b,seed,authored={}){
  const rooms=b.rooms??HOME_ROOMS;
  if(!authored||typeof authored!=='object'||Array.isArray(authored)||Object.keys(authored).some(id=>!rooms.some(r=>r.id===id)))invalid('rooms');
  return Object.freeze(Object.fromEntries(rooms.map(room=>{
    const edit=Object.hasOwn(authored,room.id)?authored[room.id]:{};
    if(!edit||typeof edit!=='object'||Array.isArray(edit)||Object.keys(edit).some(k=>k!=='wall'&&k!=='floor'))invalid('rooms.'+room.id);
    const result={};
    for(const role of ['wall','floor']){
      const options=!b.style?choices[room.use][role]:role==='wall'?contemporary.wall:
        room.use==='bedroom'?contemporary.bedroom:room.use==='bath'?contemporary.wet:room.use==='garage'?contemporary.garage:contemporary.dry;
      const id=Object.hasOwn(edit,role)?edit[role]:options[windowHash(seed,b.id+':home-interior-v1:'+(room.sharedInterior??room.id)+':'+role)%options.length];
      if(typeof id!=='string'||!Object.hasOwn(INTERIOR_FINISHES,id)||INTERIOR_FINISHES[id].role!==role)invalid('rooms.'+room.id+'.'+role);
      result[role]=id;
    }
    return [room.id,Object.freeze(result)];
  })));
}
