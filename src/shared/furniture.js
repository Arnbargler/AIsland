import {oriented,overlap,fits} from './planar.js';
// Independent reusable furniture catalogue. Local X across face, +Z toward user.
// Instance IDs and poses belong to world data, not mesh identities. Geometry,
// footprints and interaction anchors are compiled from the same rigid transform.
import {compileFurnitureFinishes} from './furniture-finishes.js';
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
const fail=m=>{throw Error('Invalid furniture: '+m);};
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(v);
const box=(id,material,minX,minY,minZ,maxX,maxY,maxZ)=>({id,kind:'box',material,minX,minY,minZ,maxX,maxY,maxZ});
const top=(id,material,minX,minZ,maxX,maxZ,y)=>({id,kind:'top',material,minX,minY:y,minZ,maxX,maxY:y,maxZ});
const face=(id,material,minX,minY,maxX,maxY,z)=>({id,kind:'sign',material,minX,minY,minZ:z,maxX,maxY,maxZ:z});
const slot=(id,role,x,z,dx,dz)=>({id,role,x,z,dx,dz});
// Height above the finished floor for seats with a centred sitting pose.
export const SEAT_HEIGHT=.46;
export const STOCK_MATERIALS=freeze(['produce-apples','produce-oranges','produce-greens','produce-carrots']);
export const FURNITURE_MATERIALS=freeze({
  'bread-crust':0xd78b3b,'bread-rye':0xa55b23,'bakery-cream':0xffdb98,'fruit-glaze':0xb63728,
  'furniture-wood':0x82502e,'counter-cream':0xb9a78a,'register-metal':0x454b48,'register-display':0xb7c49c,'pos-screen':0xffffff,'pos-keypad':0xffffff,
  'cooler-metal':0xe0d9be,'cooler-interior':0x657372,'produce-apples':0xb3322d,'produce-oranges':0xd58a26,
  'produce-greens':0x548543,'produce-carrots':0xd17930,'cold-stock':0xc9ceb4,'bed-linen':0xb8c6c2,'bed-pillow':0xe3dfcf,'upholstery':0x63734f,'porcelain':0xe4e3d9,'appliance':0xdcd8c3
});
// One full-scale POS model in every business, independent of the
// counter width. The two faces and keypad use original printed atlas tiles.
export function cashRegister(x=0,y=0,z=0){
  const parts=[
    box('pos-drawer','register-metal',-.235,.008,-.205,.235,.092,.205),
    box('pos-drawer-front','cooler-metal',-.224,.025,-.211,.224,.075,-.204),
    box('pos-drawer-slot','register-metal',-.09,.047,-.217,.09,.058,-.212),
    box('pos-drawer-lock','register-metal',.174,.043,-.218,.194,.063,-.211),
    box('pos-key-base','register-metal',-.219,.092,-.196,.219,.151,.036),
    box('pos-bezel','register-metal',-.19,.145,.026,.19,.392,.116),
    box('pos-panel-back','cooler-metal',-.183,.153,.117,.183,.383,.137),
    {...box('pos-screen','pos-screen',-.165,.172,.024,.165,.365,.024),kind:'decal',face:'back'},
    {...box('pos-keypad','pos-keypad',-.195,.153,-.174,.195,.153,.012),kind:'decal',face:'top'},
    box('pos-receipt','cooler-metal',-.115,.40,.025,.115,.447,.128),
    box('pos-paper','porcelain',-.078,.447,.045,.078,.451,.095),
    box('pos-customer','register-metal',-.124,.291,.138,.124,.362,.182),
    {...box('pos-customer-screen','pos-screen',-.111,.301,.184,.111,.350,.184),kind:'decal',face:'front'}
  ];
  return parts.map(p=>({...p,minX:p.minX+x,maxX:p.maxX+x,minY:p.minY+y,maxY:p.maxY+y,minZ:p.minZ+z,maxZ:p.maxZ+z}));
}
const base={
  'bed-v1':{id:'bed-v1',movable:true,width:1.35,depth:1.9,sleepCapacity:1,
    parts:[box('base','furniture-wood',-.675,.02,-.95,.675,.34,.95),
      box('mattress','bed-linen',-.66,.34,-.94,.66,.56,.94),
      box('pillow','bed-pillow',-.50,.56,-.83,.50,.67,-.43),
      box('headboard','furniture-wood',-.675,.34,-.95,.675,.96,-.87)],
    slots:[slot('sleep','sleep',0,1.85,0,-1)]},
  // Available to authored layouts; the current generated house recipes
  // retain both original single beds. Two distinct reachable use slots.
  'double-bed-v1':{id:'double-bed-v1',movable:true,width:1.6,depth:1.9,sleepCapacity:2,
    parts:[box('base','furniture-wood',-.8,.02,-.95,.8,.34,.95),
      box('mattress','bed-linen',-.785,.34,-.94,.785,.56,.94),
      box('pillow-left','bed-pillow',-.70,.56,-.83,-.10,.67,-.43),
      box('pillow-right','bed-pillow',.10,.56,-.83,.70,.67,-.43),
      box('headboard','furniture-wood',-.8,.34,-.95,.8,.96,-.87)],
    slots:[slot('sleep-left','sleep',-.4,1.85,0,-1),slot('sleep-right','sleep',.4,1.85,0,-1)]},
  // The lamp and its pull switch share the support pose. The existing
  // furniture envelope supplies collision even for a freestanding lamp.
  'nightstand-v1':{id:'nightstand-v1',movable:true,width:.46,depth:.4,
    parts:[box('plinth','furniture-wood',-.18,.018,-.16,.18,.09,.16),
      box('case','furniture-wood',-.21,.09,-.18,.21,.56,.17),
      box('pull','register-metal',-.045,.43,.17,.045,.46,.195),
      box('top','furniture-wood',-.23,.56,-.2,.23,.60,.2)],
    lamp:{model:'bedside',x:-.03,z:.01,control:[-.12,.17],approach:[0,1.03]},slots:[]},
  'reading-desk-v1':{id:'reading-desk-v1',movable:true,width:1.02,depth:.46,
    parts:[box('top','furniture-wood',-.51,.67,-.23,.51,.72,.23),
      box('apron','furniture-wood',-.46,.53,-.19,.46,.67,-.15),
      ...[-.45,.45].flatMap(x=>[-.17,.17].map(z=>box('leg-'+x+'-'+z,'furniture-wood',x-.03,.018,z-.03,x+.03,.67,z+.03)))],
    lamp:{model:'desk',x:-.33,z:.03,control:[-.49,.12],approach:[-1.35,0]},slots:[]},
  'floor-lamp-v1':{id:'floor-lamp-v1',movable:true,width:.32,depth:.32,
    parts:[box('top','furniture-wood',-.16,.018,-.16,.16,.05,.16)],
    lamp:{model:'floor',x:0,z:0,approach:[.47,-1.04]},slots:[]},
  'sofa-v1':{id:'sofa-v1',movable:true,width:1.8,depth:.8,
    parts:[box('base','upholstery',-.9,.08,-.4,.9,.44,.4),box('back','upholstery',-.9,.44,-.4,.9,.92,-.22),
      box('arm-l','upholstery',-.9,.44,-.22,-.73,.67,.4),box('arm-r','upholstery',.73,.44,-.22,.9,.67,.4)],
    slots:[slot('seat-left','sit',-.45,1.2,0,-1),slot('seat-right','sit',.45,1.2,0,-1)]},
  'kitchen-counter-v1':{id:'kitchen-counter-v1',movable:true,width:2.2,depth:.6,
    parts:[box('base','furniture-wood',-1.1,.02,-.3,1.1,.84,.3),box('counter','counter-cream',-1.1,.84,-.3,1.1,.90,.3),
      box('cooktop','register-metal',-.91,.90,-.23,-.12,.925,.23),box('sink','cooler-interior',.25,.90,-.2,.85,.925,.2)],
    slots:[slot('prepare','cook',0,1.2,0,-1)]},
  'fridge-v1':{id:'fridge-v1',movable:true,width:.7,depth:.7,
    parts:[box('body','appliance',-.35,.02,-.35,.35,1.65,.35),box('handle','register-metal',.24,.78,.35,.29,1.20,.40)],
    slots:[slot('use','fridge',0,1.2,0,-1)]},
  'dining-chair-v1':{id:'dining-chair-v1',movable:true,width:.44,depth:.44,
    parts:[box('seat','furniture-wood',-.22,.43,-.22,.22,.48,.22),
      box('back','furniture-wood',-.22,.48,-.22,.22,.88,-.17),
      ...[-.17,.17].flatMap(x=>[-.17,.17].map(z=>box('leg-'+x+'-'+z,'furniture-wood',x-.035,.02,z-.035,x+.035,.43,z+.035)))],
    slots:[]},
  'dining-table-v1':{id:'dining-table-v1',movable:true,width:1.4,depth:.75,
    parts:[box('top','furniture-wood',-.7,.72,-.375,.7,.79,.375),
      ...[-.57,.57].flatMap(x=>[-.25,.25].map(z=>box('leg-'+x+'-'+z,'furniture-wood',x-.055,.02,z-.055,x+.055,.72,z+.055)))],
    lamp:{model:'table',x:.31,z:.04,approach:[0,1.35]},slots:[slot('use','eat',0,1.35,0,-1)]},
  'bath-v1':{id:'bath-v1',movable:true,width:1.6,depth:.7,
    parts:[box('base','porcelain',-.8,.02,-.35,.8,.48,.35),box('basin','cooler-interior',-.68,.48,-.23,.68,.485,.23)],
    slots:[slot('use','bathe',0,1.25,0,-1)]},
  'sink-v1':{id:'sink-v1',movable:true,width:.6,depth:.5,
    parts:[box('base','porcelain',-.17,.02,-.18,.17,.75,.18),box('bowl','porcelain',-.3,.75,-.25,.3,.88,.25),box('tap','register-metal',-.035,.88,-.18,.035,1.02,-.11)],
    slots:[slot('use','wash',0,1,0,-1)]},
  'toilet-v1':{id:'toilet-v1',movable:true,width:.54,depth:.64,
    parts:[box('base','porcelain',-.18,.02,-.2,.18,.32,.24),box('bowl','porcelain',-.27,.32,-.17,.27,.46,.32),box('cistern','porcelain',-.26,.46,-.32,.26,.92,-.13)],
    slots:[slot('use','toilet',0,1.3,0,-1)]},

  'produce-bin-v1':{id:'produce-bin-v1',movable:true,width:1.6,depth:1.1,stock:STOCK_MATERIALS,
    parts:[
      box('plinth','furniture-wood',-.94,.02,-.48,.94,.67,.48),
      box('tray','furniture-wood',-1,.67,-.55,1,.8,.55),
      box('back-lip','furniture-wood',-1,.80,-.55,1,.95,-.49),
      box('front-lip','furniture-wood',-1,.80,.49,1,.89,.55),
      box('left-lip','furniture-wood',-1,.80,-.49,-.94,.91,.49),
      box('right-lip','furniture-wood',.94,.80,-.49,1,.91,.49),
      box('divider','furniture-wood',-.035,.80,-.49,.035,.91,.49),
      top('stock-left','stock',-.94,-.49,-.035,.49,.864),
      top('stock-right','stock',.035,-.49,.94,.49,.864)
    ].map(p=>({...p,minX:p.minX*.8,maxX:p.maxX*.8})),slots:[slot('browse','browse',0,1.45,0,-1)]},
  'checkout-v1':{id:'checkout-v1',movable:true,width:2,depth:.7,
    parts:[
      box('cabinet','furniture-wood',-.98,.02,-.33,.98,.91,.33),
      box('counter','counter-cream',-1,.91,-.35,1,1.02,.35),
      ...cashRegister(.53,1.02,0)
    ],slots:[slot('customer','checkout',0,.95,0,-1),slot('worker','work',0,-1.25,0,1)]},
  'cold-case-v1':{id:'cold-case-v1',movable:true,width:2.6,depth:.85,
    parts:[
      box('base','cooler-metal',-1.3,.02,-.425,1.3,.48,.425),
      box('back','cooler-interior',-1.3,.48,-.425,1.3,1.87,-.31),
      box('left','cooler-metal',-1.3,.48,-.31,-1.22,1.87,.425),
      box('right','cooler-metal',1.22,.48,-.31,1.3,1.87,.425),
      box('top','cooler-metal',-1.3,1.87,-.425,1.3,1.99,.425),
      ...[.51,.96,1.41].flatMap((y,i)=>[
        box('shelf-'+i,'cooler-metal',-1.22,y,-.31,1.22,y+.05,.40),
        box('stock-'+i,'cooler-interior',-1.18,y+.05,-.29,1.18,y+.34,.31),
        face('labels-'+i,'cold-stock',-1.18,y+.05,1.18,y+.34,.312),
        top('tops-'+i,'cold-stock',-1.18,-.29,1.18,.31,y+.341)
      ])
    ],slots:[slot('browse','browse',0,1.35,0,-1)]}
};
// Contemporary bedroom modules. Side approaches are independent of each
// other and leave a through route at the foot of the mattress.
const double=base['double-bed-v1'],single=base['bed-v1'];
function wardrobe(width){
  const id='wardrobe-'+Math.round(width*100)+'-v1',w=width/2;
  return {id,movable:true,width,depth:.52,slots:[],parts:[
    box('case','furniture-wood',-w,.022,-.26,w,2.06,.20),
    ...[-1,1].flatMap(d=>[
      box('panel'+d,'counter-cream',d<0?-w+.02:.008,.07,.2,d<0?-.008:w-.02,2.04,.232),
      box('handle'+d,'register-metal',d*.06-.012,.86,.232,d*.06+.012,1.14,.26)])]};
}

// Stock on a display is part of the model, so one material batch carries
// every copy of a shelf without creating individual bread/packet objects.
function display(id,width,depth,reach,parts){
  return {id,movable:true,width,depth,parts,slots:[slot('browse','browse',0,reach,0,-1)]};
}
function windowBin(){
  // A sloping produce bed faces the glass, with a level section within
  // reach of shoppers in the aisle. Both surfaces share the stock UVs.
  const parts=[
    box('plinth','furniture-wood',-.75,.02,-.48,.75,.67,.48),
    box('tray','furniture-wood',-.8,.67,-.55,.8,.79,.55),
    box('lip','furniture-wood',-.8,.79,-.55,.8,.875,-.49),
    box('shelf','furniture-wood',-.8,.79,.17,.8,1.22,.55),
    box('edge','furniture-wood',-.8,1.22,.49,.8,1.29,.55),
    {...top('slope','stock',-.75,-.49,.75,.17,.82),maxY:1.24,slope:true},
    top('tops','stock',-.75,.17,.75,.49,1.24)
  ];
  for(let i=0;i<6;i++){
    const z=-.49+i*.11;
    parts.push(box('riser'+i,'furniture-wood',-.79,.79,z,.79,.8+i*.07,z+.11));
  }
  for(const x of [-.77,0,.77]){
    parts.push({...box('rail'+x,'furniture-wood',x-.03,.70,-.55,x+.03,1.29,.24),
      kind:'beam',from:[x,.784,-.49],to:[x,1.204,.17],width:.06,depth:.14},
      box('rim'+x,'furniture-wood',x-.03,1.22,.17,x+.03,1.29,.49));
  }
  return {...display('window-bin-v1',1.6,1.1,1.45,parts),stock:STOCK_MATERIALS};
}
function loaf(id,material,x,y,z,width,height,depth){
  return {...box(id,material,x-width/2,y,z-depth/2,x+width/2,y+height,z+depth/2),kind:'loaf'};
}
function stand(pastries){
  // Two trays back to back. Products are visible from both the street
  // and the shop, but shoppers always browse from the interior aisle.
  const parts=[
    box('plinth','furniture-wood',-.70,.02,-.36,.70,.63,.36),
    box('tray','counter-cream',-.75,.63,-.41,.75,.73,.41),
    box('riser','furniture-wood',-.73,.73,-.035,.73,.91,.035),
    box('upper','furniture-wood',-.74,.91,-.16,.74,.95,.16)
  ];
  for(const side of [-1,1]){
    const z=side*.24;
    parts.push(box('lip'+side,'furniture-wood',-.75,.73,side<0?-.41:.37,.75,.78,side<0?-.37:.41));
    for(let i=0;i<5;i++){
      const x=(i-2)*.285,id=side+'-'+i;
      if(pastries){
        parts.push(loaf('tart'+id,'bread-crust',x,.73,z,.23,.09,.23),
          loaf('berry'+id,'fruit-glaze',x,.82,z,.14,.04,.14));
      }else{
        parts.push(loaf('roll'+id,'bread-crust',x,.73,z,.245,.15,.24));
      }
    }
  }
  for(let i=0;i<3;i++){
    const x=(i-1)*.46;
    if(pastries){
      parts.push(box('cake'+i,'bread-crust',x-.17,.95,-.12,x+.17,1.08,.12),
        box('icing'+i,'bakery-cream',x-.18,1.08,-.13,x+.18,1.13,.13),
        ...[-.09,0,.09].map((d,j)=>loaf('fruit'+i+'-'+j,'fruit-glaze',x+d,1.13,0,.068,.046,.068)));
    }else{
      parts.push(loaf('loaf'+i,'bread-crust',x,.95,0,.42,.21,.27),
        ...[-.07,0,.07].map((d,j)=>top('cut'+i+'-'+j,'bakery-cream',x+d-.013,-.057,x+d+.013,.057,1.162)));
    }
  }
  return display(pastries?'pastry-stand-v1':'bread-stand-v1',1.5,.82,1.26,parts);
}
function stockRack(pantry){
  const parts=[
    box('plinth','furniture-wood',-.80,.02,-.36,.80,.33,.36),
    box('back','furniture-wood',-.80,.33,-.36,.80,1.94,-.30),
    box('cornice','furniture-wood',-.8,1.94,-.36,.8,2.00,.36),
    ...[-1,1].map(s=>box('side'+s,'furniture-wood',s*.77-.03,.33,-.30,s*.77+.03,1.94,.36))
  ];
  for(let i=0;i<4;i++){
    const y=.39+i*.40;
    parts.push(box('shelf'+i,'furniture-wood',-.74,y-.06,-.30,.74,y,.357));
    if(pantry){
      // Packed dry goods. Alternate the colours and heights between rows.
      const tones=['fruit-glaze','bakery-cream','bread-crust','register-display'];
      for(let j=0;j<8;j++){
        const x=(j-3.5)*.18,h=.24+.02*((i+j)%4),tone=tones[(i+(j>>1))%4];
        parts.push(box('packet'+i+'-'+j,tone,x-.084,y,-.15,x+.084,y+h,.26));
      }
      parts.push(face('shelf-label'+i,'bakery-cream',-.10,y-.052,.10,y-.012,.36));
    }else{
      const count=i%2?3:4;
      for(let j=0;j<count;j++){
        const x=(j-(count-1)/2)*(1.44/count),id=i+'-'+j;
        parts.push(loaf('loaf'+id,(i+j)%3===1?'bread-rye':'bread-crust',x,y,.075,1.34/count,.22,.42),
          top('cut'+id,'bakery-cream',x-.017,.006,x+.017,.145,y+.222));
      }
    }
  }
  return display(pantry?'pantry-rack-v1':'bread-rack-v1',1.6,.72,1.25,parts);
}
// A compact service counter with register, espresso machine and stock.
function coffeeCounter(){
  const parts=[
    box('cabinet','furniture-wood',-1.85,.02,-.4,1.85,.91,.4),
    box('counter','counter-cream',-1.86,.91,-.41,1.86,1,.41),
    box('machine','register-metal',.57,1,-.33,1.62,1.48,.28),
    box('face','cooler-metal',.59,1.12,.28,1.60,1.43,.30),
    box('drip','register-metal',.60,1,.28,1.60,1.05,.38),
    ...cashRegister(0,1,0),
    box('pastry-base','furniture-wood',-1.76,1,-.36,-.50,1.10,.33),
    box('pastry-shelf','counter-cream',-1.76,1.28,-.36,-.50,1.31,.30),
    ...[-1.63,-1.42,-1.21,-1,-.79,-.58].flatMap((x,i)=>[
      loaf('pastry-'+i,'bread-crust',x,1.10,.12,.19,.11,.19),
      loaf('icing-'+i,'bakery-cream',x,1.21,.12,.15,.025,.15),
      loaf('roll-'+i,'bread-rye',x,1.31,.08,.19,.12,.20)
    ]),
    ...[-.27,-.12,.03,.18].map((z,i)=>box('cup-'+i,'porcelain',.65+i*.18,1.48,z,.76+i*.18,1.58,z+.11))
  ];
  return {id:'coffee-counter-v1',movable:true,width:3.72,depth:.82,parts,slots:[
    slot('customer','checkout',0,1.55,0,-1),slot('worker','work',0,-1.65,0,1)]};
}
// A paired cafe table. Like the home furniture, use positions are
// beside the physical chairs and maintain ordinary walker body clearance.
function cafeTable(){
  const parts=[box('tabletop','counter-cream',-.36,.72,-.36,.36,.79,.36),
    box('pedestal','register-metal',-.06,.08,-.06,.06,.72,.06),
    box('foot','register-metal',-.24,.02,-.24,.24,.08,.24)];
  for(const side of [-1,1]){
    const x=side*.72;
    parts.push(box('seat'+side,'upholstery',x-.24,.43,-.25,x+.24,.49,.25),
      box('back'+side,'furniture-wood',x+side*.22-.035,.49,-.25,x+side*.22+.035,.92,.25),
      ...[-.17,.17].flatMap(dx=>[-.17,.17].map(z=>box('leg'+side+dx+z,'register-metal',x+dx-.025,.02,z-.025,x+dx+.025,.43,z+.025))));
  }
  return {id:'cafe-table-v1',movable:true,width:2,depth:.72,parts,slots:[
    slot('seat-left','sit',-.72,1.25,0,-1),slot('seat-right','sit',.72,1.25,0,-1)]};
}
// One movable table group, four independent seats and four collision-safe
// use positions just beyond the backs of the chairs.
export const quarterAxes=rotation=>[[{x:1,z:0},{x:0,z:1}],[{x:0,z:-1},{x:1,z:0}],[{x:-1,z:0},{x:0,z:-1}],[{x:0,z:1},{x:-1,z:0}]][rotation];
function restaurantTable(){
  const parts=[box('top','furniture-wood',-.37,.73,-.37,.37,.80,.37),
    ...[-.29,.29].flatMap(x=>[-.29,.29].map(z=>box('leg'+x+z,'furniture-wood',x-.035,.02,z-.035,x+.035,.73,z+.035)))];
  const slots=[];
  for(let i=0;i<4;i++){
    const [r,f]=quarterAxes(i);
    const rotate=(x,z)=>[x*r.x+z*f.x,x*r.z+z*f.z];
    const anchor=rotate(0,.55);
    for(const part of base['dining-chair-v1'].parts){
      // Chair back faces away from the table; rotate the physical chair
      // through 180 degrees relative to the group-facing direction.
      const corners=[rotate(-part.minX,-part.minZ),rotate(-part.maxX,-part.maxZ)];
      parts.push({...part,id:'chair-'+i+'-'+part.id,
        minX:Math.min(...corners.map(c=>c[0]))+anchor[0],maxX:Math.max(...corners.map(c=>c[0]))+anchor[0],
        minZ:Math.min(...corners.map(c=>c[1]))+anchor[1],maxZ:Math.max(...corners.map(c=>c[1]))+anchor[1]});
    }
    const [x,z]=rotate(0,1.25);slots.push(slot('seat-'+i,'dine',x,z,-f.x,-f.z));
  }
  return {id:'restaurant-table-v1',movable:true,width:1.54,depth:1.54,parts,slots};
}
function hostCounter(){
  const parts=[...base['checkout-v1'].parts.filter(p=>!p.id.startsWith('pos-')).map(p=>({...p,minX:p.minX*.72,maxX:p.maxX*.72,minZ:p.minZ*.78,maxZ:p.maxZ*.78})),...cashRegister(.32,1.02,0)];
  return {id:'host-counter-v1',movable:true,width:1.44,depth:.55,parts,slots:[
    slot('guest','checkout',0,.90,0,-1),{...slot('server','work',0,-.85,0,1),job:'server'}]};
}
function commercialKitchen(){
  const parts=[box('base','register-metal',-1.35,.02,-.33,1.35,.86,.33),
    box('worktop','cooler-metal',-1.36,.86,-.34,1.36,.91,.34),
    box('stove','register-metal',-.99,.91,-.28,-.25,.95,.28),
    ...[-.83,-.42].flatMap(x=>[-.13,.13].map(z=>box('burner'+x+z,'cooler-metal',x-.09,.95,z-.09,x+.09,.975,z+.09))),
    box('oven','register-metal',-1.06,.22,.331,-.18,.70,.35),
    box('oven-window','cooler-interior',-.94,.32,.351,-.30,.61,.355),
    box('oven-handle','cooler-metal',-.96,.67,.35,-.26,.71,.40),
    box('sink','cooler-interior',.34,.91,-.22,1.11,.93,.22),
    box('tap','register-metal',.69,.93,-.24,.74,1.17,-.17),
    box('hood','cooler-metal',-1.11,1.95,-.32,-.13,2.18,.31),
    box('hood-duct','cooler-metal',-.76,2.18,-.15,-.46,2.88,.14)];
  return {id:'commercial-kitchen-v1',movable:true,width:2.72,depth:.8,parts,slots:[{...slot('cook','work',0,1,0,-1),job:'cook'}]};
}
function serviceShelf(){
  const parts=[box('base','furniture-wood',-1.15,.02,-.32,1.15,.88,.32),box('top','counter-cream',-1.16,.88,-.33,1.16,.94,.33),
    ...[-.7,-.2,.3,.8].map((x,i)=>box('plates'+i,'porcelain',x-.14,.94,-.14,x+.14,1.02,.14))];
  return {id:'service-shelf-v1',movable:true,width:2.32,depth:.66,parts,slots:[{...slot('server','work',0,1,0,-1),job:'server'}]};
}
// Modular fast-food counter: join adjacent tops; reuse the checkout
// register, but keep the deeper staff and customer positions clear.
function orderCounter(register){
  const src=base['checkout-v1'],parts=src.parts.filter(p=>['cabinet','counter'].includes(p.id)).map(p=>({...p,minX:p.minX*1.2,maxX:p.maxX*1.2}));
  if(register)parts.push(...cashRegister(.53,1.02,0));
  return {id:register?'order-counter-v1':'order-landing-v1',movable:true,width:2.4,depth:.7,parts,slots:register?[
    slot('guest','checkout',0,.95,0,-1),{...slot('server','work',0,-1.0,0,1),job:'server'}]:[]};
}
function pickupLanding(){
  const model=serviceShelf();
  return {...model,id:'pickup-landing-v1',width:model.width*.65,parts:model.parts.map(p=>({...p,minX:p.minX*.65,maxX:p.maxX*.65})),slots:[]};
}
// A two-place dining set has a smaller footprint than the family table.
// Stand in the aisle beside the chair to eat, clear of the table foot.
const bistro=cafeTable();
const additions=[
  {...bistro,id:'breakfast-table-v1',slots:[slot('eat','eat',0,.90,0,-1)]},
  {id:'shower-v1',movable:false,width:.94,depth:.90,slots:[slot('bathe','bathe',0,.97,0,-1)],parts:[
    box('tray','porcelain',-.47,.02,-.45,.47,.10,.45),
    box('drain','register-metal',-.06,.10,-.06,.06,.107,.06),
    box('back','porcelain',-.47,.10,-.45,.47,2.14,-.405),
    box('screen','porcelain',-.47,.10,-.405,-.435,2.05,.45),
    box('riser','cooler-metal',-.022,.96,-.38,.022,2.04,-.337),
    box('mixer','register-metal',-.14,.92,-.41,.14,1.01,-.30),
    box('arm','cooler-metal',-.022,2,-.38,.022,2.04,.02),
    box('head','cooler-metal',-.115,1.96,-.10,.115,2,.12)]},
  coffeeCounter(),cafeTable(),restaurantTable(),hostCounter(),commercialKitchen(),serviceShelf(),orderCounter(true),orderCounter(false),pickupLanding(),windowBin(),stand(false),stand(true),stockRack(false),stockRack(true),
  {...double,id:'double-bed-v2',slots:[slot('sleep-left','sleep',-1.31,.31,1,0),slot('sleep-right','sleep',1.31,.31,-1,0)]},
  ...[-1,1].map(d=>({...single,id:'single-'+(d<0?'left':'right')+'-v1',width:1.04,
    parts:single.parts.map(p=>({...p,minX:p.minX*1.04/1.35,maxX:p.maxX*1.04/1.35})),
    slots:[slot('sleep','sleep',1.04*d,.31,-d,0)]})),
  {...base['reading-desk-v1'],id:'writing-desk-v1',lamp:null},
  {...base['reading-desk-v1'],id:'reading-desk-v2',lamp:{...base['reading-desk-v1'].lamp,approach:[0,1.01]}},
  {...base['floor-lamp-v1'],id:'floor-lamp-v2',lamp:{model:'floor',x:0,z:0,approach:[0,.93]}},
  {...base['dining-table-v1'],id:'family-table-v1',width:1.62,depth:.86,lamp:null,
    parts:base['dining-table-v1'].parts.map(p=>({...p,minX:p.minX*1.62/1.4,maxX:p.maxX*1.62/1.4,minZ:p.minZ*.86/.75,maxZ:p.maxZ*.86/.75})),
    slots:[slot('end-left','eat',-1.31,0,1,0),slot('end-right','eat',1.31,0,-1,0)]},
  {...base['sofa-v1'],id:'sofa-v2',width:2.18,
    parts:base['sofa-v1'].parts.map(p=>({...p,minX:p.minX*2.18/1.8,maxX:p.maxX*2.18/1.8})),
    slots:[slot('seat-left','sit',-.53,.89,0,-1),slot('seat-right','sit',.53,.89,0,-1)]},
  {id:'coffee-table-v1',movable:true,width:1.02,depth:.44,slots:[],parts:[
    box('top','furniture-wood',-.51,.38,-.22,.51,.43,.22),box('base','furniture-wood',-.32,.02,-.14,.32,.38,.14)]},
  {id:'tv-console-v1',movable:true,width:1.65,depth:.35,slots:[],parts:[
    box('case','furniture-wood',-.825,.02,-.175,.825,.44,.175),box('stand','register-metal',-.19,.44,-.08,.19,.56,.08),
    box('bezel','register-metal',-.66,.56,-.04,.66,1.36,.04),box('screen','cooler-interior',-.632,.59,.04,.632,1.33,.048)]},
  {id:'base-cabinet-v1',movable:false,width:1.5,depth:.6,slots:[],parts:[
    box('base','furniture-wood',-.75,.022,-.3,.75,.85,.28),box('top','counter-cream',-.75,.85,-.3,.75,.90,.3),
    ...[-1,0,1].map(i=>box('pull'+i,'register-metal',i*.52-.09,.7,.28,i*.52+.09,.73,.3))]},
  {id:'washing-machine-v1',movable:false,width:.68,depth:.68,slots:[],parts:[
    box('case','appliance',-.34,.02,-.34,.34,.87,.31),box('lid','porcelain',-.32,.87,-.24,.32,.90,.30),
    box('controls','register-metal',-.32,.87,-.33,.32,1.03,-.24),
    ...[-.16,.13].map((x,i)=>box('dial'+i,'counter-cream',x-.04,.91,-.24,x+.04,.99,-.21)),
    box('handle','register-metal',-.15,.80,.31,.15,.84,.34)]},
  wardrobe(.90),wardrobe(1.12),wardrobe(1.52),wardrobe(1.96),
  {...base['kitchen-counter-v1'],id:'kitchen-counter-v2',slots:[slot('prepare','cook',0,.94,0,-1)]},
  {...base['bath-v1'],id:'bath-v2',slots:[slot('use','bathe',0,.91,0,-1)]},
  {...base['sink-v1'],id:'sink-v2',slots:[slot('use','wash',0,.84,0,-1)]},
  {...base['toilet-v1'],id:'toilet-v2',slots:[slot('use','toilet',0,.87,0,-1)]}
];
export const FURNITURE_CATALOG=freeze({...base,...Object.fromEntries(additions.map(m=>[m.id,m]))});
export const FURNITURE_TEXTURES=freeze([...STOCK_MATERIALS,'cold-stock','pos-screen','pos-keypad']);
export const transform=(pose,x,z)=>({x:pose.origin.x+pose.right.x*x+pose.front.x*z,z:pose.origin.z+pose.right.z*x+pose.front.z*z});
export function rectFor(pose,r){return oriented(pose.origin,pose.right,pose.front,r);}
export const rectanglesOverlap=overlap;
export const rectangleFits=fits;
const vector=(pose,x,z)=>({x:pose.right.x*x+pose.front.x*z,z:pose.right.z*x+pose.front.z*z});
export function compileFurniture(placements,building,seed=42){
  if(!Array.isArray(placements)||placements.length>Math.max(64,16*(building.units?.length??0)))fail('placement count');
  const ids=new Set(),out=[];
  for(const p of placements){
    const model=Object.hasOwn(FURNITURE_CATALOG,p?.model)?FURNITURE_CATALOG[p.model]:null;
    if(!p||!model||!id(p.id)||ids.has(p.id)||!Number.isFinite(p.x)||!Number.isFinite(p.z)||!Number.isInteger(p.rotation)||p.rotation<0||p.rotation>3)fail('placement '+p?.id);
    const level=p.level??0;
    if(Object.hasOwn(p,'level')&&(p.level!==level||!Number.isInteger(level)||level<0||level>=(building.storeys??1)))fail('storey '+p.id);
    const layer=level?{level}:{};
    // Derive a tenant's resources from the containing studio, including
    // furniture explicitly repositioned in an authored map.
    if(building.units){
      const unit=building.units.find(u=>u.level===level&&p.x>=u.minX&&p.x<=u.maxX&&p.z>=u.minZ&&p.z<=u.maxZ);
      if(!unit)fail('outside residential unit '+p.id);
      layer.unit=building.id+':unit:'+unit.id;
    }
    const keys=[...(Object.hasOwn(p,'level')?['level']:[]),'id','model','x','z','rotation',...(model.stock?['stock']:[]),...(Object.hasOwn(p,'appearance')?['appearance']:[])];
    if(Object.keys(p).length!==keys.length||!keys.every(k=>Object.hasOwn(p,k))||(model.stock&&!model.stock.includes(p.stock)))fail('fields/stock '+p.id);
    ids.add(p.id);
    const [r,f]=quarterAxes(p.rotation),origin=transform(building,p.x,p.z);
    const pose={origin,right:vector(building,r.x,r.z),front:vector(building,f.x,f.z)};
    // The occupied envelope comes from the model parts themselves, including
    // protruding shelves/trim, rather than an unrelated collision shape.
    const localBounds={minX:Math.min(...model.parts.map(p=>p.minX)),maxX:Math.max(...model.parts.map(p=>p.maxX)),
      minZ:Math.min(...model.parts.map(p=>p.minZ)),maxZ:Math.max(...model.parts.map(p=>p.maxZ))};
    const bounds=rectFor(pose,localBounds);
    if(!rectangleFits(bounds,building.bounds)||building.walls.some(w=>(w.level??0)===level&&rectanglesOverlap(w,bounds))||out.some(x=>(x.level??0)===level&&rectanglesOverlap(x.bounds,bounds)))fail('overlap/outside '+building.id+' '+p.id);
    const uid=building.id+':'+p.id;
    const slots=model.slots.map(s=>({...layer,id:uid+':'+s.id,furniture:uid,role:s.role,...(s.job?{job:s.job}:{}),position:transform(pose,s.x,s.z),facing:vector(pose,s.dx,s.dz)}));
    // Instance pose and model remain independent from the building shell. Later
    // live movement will update the authoritative pose and revalidate access.
    const appearance=compileFurnitureFinishes(building,p,model.parts,seed,layer.unit);
    const mount=model.lamp;
    const lamp=mount&&{model:mount.model,baseY:model.parts.find(part=>part.id==='top').maxY,
      position:transform(pose,mount.x,mount.z),control:transform(pose,...(mount.control??[mount.x,mount.z])),
      approach:transform(pose,...mount.approach)};
    out.push({...layer,id:uid,placement:p.id,model:model.id,stock:p.stock??null,movable:model.movable,...pose,bounds,slots,...(lamp?{lamp}:{}),
      parts:model.parts.map(part=>part.material==='stock'?{...part,material:p.stock}:part),...(appearance?{appearance}:{})});
  }
  return out.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
