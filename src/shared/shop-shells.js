// Frontage is local X as seen from the pavement. At Z=0 the door leaves
// meet the outside of the jambs. The switch plates face into the shop.
import {FLOOR_THICKNESS} from './surface-relief.js';

const honey=0xeda828,teal=0x174e48,cream=0xffebc6,bronze=0x45352b;
export const SHOP_MATERIALS=Object.freeze({
  'shop-signs':0x855434,'spandrel-glass':0x466164,'burger-terracotta':0xad6448,'burger-concrete':0xe4d5bc,'burger-metal':0x4c5155,'burger-menu':0xffffff,'fuel-ribbed-orange':0xd16a31,'fuel-ribbed-white':0xe2e1d6,'fuel-pump-face':0xffffff,'fuel-logo':0xffffff
});

const roastGreen=0x354c3e,roastRed=0xcf632e,roastCedar=0xc18c55;
const quickBlue=0x29435e,mapleRed=0x863b2f;
const designs={
  fuel:{width:8,depth:4.5,height:4.75,ceilingHeight:3.07,
    door:{x:-2.65,clearWidth:1.8,clearHeight:2.36,leaves:2,frameColor:0x303436},
    display:[-1.4,-.1,1.25,2.5,3.6],trim:0x343636,corner:0,
    porchLights:[[-3.74,.17],[-1.58,.17]],ceilings:[[-2.4,-2],[2.3,-2]]},
  burger:{width:10,depth:11,height:5.85,ceilingHeight:3.07,
    door:{x:0,clearWidth:1.8,clearHeight:2.36,leaves:2,frameColor:0x393635},
    display:[-4.55,-3.4,-2.25,-1.2],secondDisplay:[1.2,2.4,3.6,4.65],trim:0x393635,corner:0,
    porchLights:[[-1.12,.17],[1.12,.17]],ceilings:[[-3.4,-2.8],[3.4,-2.8],[0,-5.7]]},
  quick:{width:9,depth:8.5,height:3.85,ceilingHeight:3.07,
    door:{x:0,clearWidth:1.8,clearHeight:2.36,leaves:2,frameColor:quickBlue},
    display:[-3.82,-2.55,-1.38],secondDisplay:[1.38,2.55,3.82],trim:0x38352e,corner:0,
    porchLights:[[-4.12,.17],[4.12,.17]],ceilings:[[-2.6,-2.6],[2.6,-2.6],[0,-6.5]]},
  maple:{width:12,depth:10,height:4.65,ceilingHeight:3.07,
    door:{x:0,clearWidth:1.8,clearHeight:2.36,leaves:2,frameColor:0x50372a},
    display:[-5.25,-3.77,-2.3,-1.55],secondDisplay:[1.55,2.3,3.77,5.25],trim:0x63432f,corner:0,
    porchLights:[[-1.27,.17],[1.27,.17]],ceilings:[[-3.4,-2.8],[3.4,-2.8],[0,-5.7]]},
  roast:{width:11,depth:9,height:4.8,ceilingHeight:3.07,
    door:{x:-3.4,clearWidth:1.80,clearHeight:2.36,leaves:2,frameColor:roastGreen},
    display:[-1.28,.80,2.90,5.12],trim:0x3b372e,corner:0,porchLights:[[-4.81,.17],[-1.94,.17]],
    ceilings:[[-3.4,-4],[3.40,-3.1],[0,-6.45]]},
  bakery:{width:7.2,depth:9,height:5.14,ceilingHeight:2.85,
    door:{x:1.95,clearWidth:1.70,clearHeight:2.36,leaves:1,frameColor:honey},
    display:[-2.82,-1.40,.77],trim:cream,corner:0,porchLights:[[-3.21,.17],[3.18,.17]],
    ceilings:[[0,-6.5],[-.5,-2.35]]},
  willow:{width:12,depth:9.5,height:5,ceilingHeight:3.07,
    door:{x:-3.70,clearWidth:1.80,clearHeight:2.36,leaves:2,frameColor:teal},
    display:[-1.32,1.11,2.93,5.45],trim:bronze,corner:.45,porchLights:[[-5.27,.17],[-2.13,.17]],
    ceilings:[[-3.45,-3],[2.55,-2.5],[.5,-7.2]]}
};

export function shopShell(style){
  const {width,depth,height,ceilingHeight,door,display,secondDisplay,trim,corner,porchLights,ceilings}=designs[style];
  const half=width/2,head=ceilingHeight,left=door.x-door.clearWidth/2,right=door.x+door.clearWidth/2;
  const parts=[];
  function part(id,material,minX,minY,minZ,maxX,maxY,maxZ,options={}){
    parts.push({id,kind:'box',material,minX,minY,minZ,maxX,maxY,maxZ,solid:false,roof:false,...options});
  }
  function wood(id,tint,x,y,z,u,v,w,roof=false){
    part(id,'home-wood',x,y,z,u,v,w,{tint,roof});
  }
  function pier(id,a,b,y=0,h=head){
    part(id,style==='burger'?'burger-terracotta':style==='fuel'?'fuel-ribbed-orange':'wall-brick',a,y,-.4,b,h,-.02,{solid:y<1.75});
  }
  part('floor','shop-floor',-half,0,-depth,half,FLOOR_THICKNESS,corner?-.4:0);
  if(corner)part('threshold','shop-floor',left,0,-.4,right,FLOOR_THICKNESS,0);
  const facade=style==='burger'?'burger-concrete':style==='fuel'?'fuel-ribbed-orange':'wall-brick';
  if(style==='burger'){
    // Side pickup opening remains a solid pedestrian barrier; counter and
    // glazed service window are built from the same wall aperture.
    part('left-back',facade,-half,0,-depth,-half+.22,head,-8.4,{solid:true});
    part('left-front',facade,-half,0,-6.8,-half+.22,head,-.4,{solid:true});
    part('pickup-sill',facade,-half,0,-8.4,-half+.22,1.02,-6.8,{solid:true});
    part('pickup-header',facade,-half,2.28,-8.4,-half+.22,head,-6.8);
    part('pickup-pane','glass',-half+.11,1.02,-8.4,-half+.17,2.28,-6.8,{solid:true});
  }else part('left-wall',facade,-half,0,-depth,-half+.22,head,-.4,{solid:true});
  part('right-wall',facade,half-.22,0,-depth,half,head,-.4,{solid:true});
  part('back-wall',facade,-half+.22,0,-depth,half-.22,head,-depth+.22,{solid:true});
  part('roof-slab',style==='burger'||style==='fuel'?'burger-metal':'roof',-half,head,-depth,half,head+.1,0,{roof:true});

  const a=display[0],b=display.at(-1);
  if(secondDisplay){
    pier('left-pier',-half,a);
    pier('middle-pier-left',b,left);
    pier('middle-pier-right',right,secondDisplay[0]);
    pier('right-pier',secondDisplay.at(-1),half);
  }else if(left>b){
    pier('left-pier',-half,a);
    pier('middle-pier',b,left);
    pier('right-pier',right,half);
  }else{
    pier('left-pier',-half,left);
    pier('middle-pier',right,a);
    pier('right-pier',b,half-corner);
  }
  pier('door-header',left,right,door.clearHeight);
  wood('door-left-frame',door.frameColor,left-.105,0,-.397,left,2.53,.045);
  wood('door-right-frame',door.frameColor,right,0,-.397,right+.105,2.53,.045);
  wood('door-top-frame',door.frameColor,left,door.clearHeight,-.397,right,2.46,.045);

  // Use real panes for every bay. Mullions cover the joints on both sides,
  // with no collision boxes intruding into the indoor aisle.
  function displayBank(display,prefix=''){
    const a=display[0],b=display.at(-1);
    pier(prefix+'display-base',a,b,0,.60);
    pier(prefix+'display-header',a,b,2.55);
    for(const [i,x] of display.entries()){
      if(i+1<display.length)part(prefix+'display-'+i+'-pane','glass',x,.6,-.18,display[i+1],2.55,-.12,{solid:true});
      wood(prefix+'mullion-'+i,trim,x-.043,.6,-.24,x+.043,2.55,.026);
    }
    wood(prefix+'display-sill',trim,a-.056,.58,-.26,b+.056,.67,.06);
    wood(prefix+'display-head',trim,a-.056,2.48,-.26,b+.056,2.57,.045);
  }
  displayBank(display);
  if(secondDisplay)displayBank(secondDisplay,'right-');
  // The live diffuser is a separate instanced light, centred at y=2.12.
  for(const [i,[x,z]] of porchLights.entries()){
    const finish=style==='bakery'?0xbb7a2c:bronze;
    wood('bracket-'+i,finish,x-.11,1.91,-.03,x+.11,2.33,z-.072);
    if(style==='bakery'){
      wood('hood-'+i,finish,x-.17,2.28,z-.136,x+.17,2.335,z+.136);
      wood('cover-'+i,finish,x-.114,2.335,z-.098,x+.114,2.42,z+.098);
      wood('finial-'+i,finish,x-.042,2.42,z-.042,x+.042,2.48,z+.042);
    }else wood('hood-'+i,finish,x-.128,2.28,z-.112,x+.128,2.36,z+.112);
    wood('base-'+i,finish,x-.107,1.90,z-.093,x+.107,1.96,z+.093);
  }

  // The name is cut out of the shared atlas. A small ear of wheat sits
  // proud of the wall on the same line as the centre of the lettering.
  function sign(x,y,z,w,h){
    part('sign-face','shop-signs',x-w/2,y,z,x+w/2,y+h,z,{kind:'sign',sign:style,lightingRoom:'shop',roof:true});
    if(style==='roast'||secondDisplay)return;
    const low=y+h+.07;
    wood('stalk',cream,x-.018,low,z-.012,x+.018,low+.64,z+.045,true);
    wood('grain',cream,x-.043,low+.60,z-.009,x+.043,low+.80,z+.063,true);
    for(const side of [-1,1])for(let i=0;i<3;i++){
      const u=x+side*(.195-i*.024),v=low+.13+i*.157;
      const from=[x+side*.026,v,z+.025],to=[u,v+.142,z+.025];
      part('grain-'+side+'-'+i,'home-wood',Math.min(u,x)-.03,v-.04,z-.008,Math.max(u,x)+.03,v+.182,z+.058,
        {kind:'beam',from,to,width:.065,depth:.074,tint:cream,roof:true});
    }
  }
  if(style==='bakery'){
    // Close the loft behind the canopied cornice. Continue the main
    // pitch out to the eaves for a continuous cap and a cedar soffit.
    const eave=head+.1,peak=height-.14,over=.23,edge=eave-(peak-eave)*over/half;
    for(const end of [-1,1])part('loft-'+end,'home-siding-photo',-half,eave,-depth,half,peak,0,
      {kind:'gable-end',axis:'z',end,verticalBoards:true,tint:0xd28a4c,roof:true});
    const pitch={kind:'gable',axis:'z',thickness:.14,roof:true};
    part('roof-main','home-shingles',-half-over,edge,-depth-over,half+over,peak,.40,{...pitch,tint:0x513c32});
    part('roof-soffit','home-wood',-half-over,edge,-depth-over,half+over,peak,.40,{...pitch,soffit:true,tint:0xba733e});
    part('stone-sill','cream-stone',a-.12,.49,-.19,b+.12,.59,.145);
    wood('entry-transom',bronze,left,2.46,-.016,right,2.60,.011);
    wood('cornice',cream,-half-.035,2.60,-.12,half+.035,2.875,.47,true);
    wood('flashing',bronze,-half-.07,2.875,-.15,half+.07,2.956,.50,true);
    wood('awning-lining',0xd58c46,-half,2.555,-.01,half,2.60,.435,true);
    sign(0,3.06,.032,3.5,.60);
  }else if(style==='roast'){
    const join=-1.42,woodTone=roastCedar,clad=(id,x,y,u,v,tint,roof=false)=>part(id,'home-siding-photo',x,y,-.023,u,v,.065,{tint,roof,verticalBoards:tint===roastGreen});
    // The raised dark-green front tower and cedar wall bands are thin
    // rainscreen panels over a conventional solid shop envelope.
    clad('entry-left-clad',-half,0,left,head,roastGreen);
    clad('entry-right-clad',right,0,join,head,roastGreen);
    clad('entry-head-clad',left,door.clearHeight,right,head,roastGreen);
    clad('left-cedar',join,0,a,head,woodTone);
    clad('display-base-clad',a,.36,b,.57,woodTone);
    clad('display-head-clad',a,2.57,b,head,woodTone);
    clad('right-cedar',b,0,half,head,woodTone);
    // Taller entrance tower, flat main parapet and broad orange fascia.
    part('entry-tower','home-siding-photo',-half,head,-depth,join,height-.10,.06,{roof:true,verticalBoards:true,tint:roastGreen});
    wood('tower-coping',0x26382f,-half-.07,height-.10,-depth-.07,join+.07,height,.14,true);
    part('main-parapet','home-siding-photo',join,head,-depth,half,3.96,.04,{roof:true,tint:woodTone});
    wood('main-coping',0x403a31,join,3.96,-depth-.06,half+.06,4.04,.11,true);
    wood('orange-fascia',roastRed,join,3.19,0,half+.02,3.89,.17,true);
    wood('orange-trim',0xc14f24,join,3.14,.02,half+.055,3.19,.20,true);
    wood('entry-canopy',roastGreen,-half-.045,2.78,-.10,join+.09,3.04,.71,true);
    wood('entry-soffit',0xd7a76a,-half,2.73,-.1,join+.04,2.78,.66,true);
    wood('display-canopy',roastGreen,join,2.85,-.06,half+.04,3.04,.42,true);
    wood('door-transom',0x3b5550,left,2.46,-.04,right,2.73,.06);
    part('stone-skirt-left','cream-stone',-half,0,-.05,left-.105,.36,.10);
    part('stone-skirt-right','cream-stone',right+.105,0,-.05,a,.36,.10);
    part('stone-skirt-display','cream-stone',a,0,-.05,half,.36,.10);
    sign(2.02,3.22,.175,6.25,.64);
    part('coffee-emblem','shop-signs',door.x-.66,3.22,.071,door.x+.66,4.55,.071,{kind:'sign',sign:'roastEmblem',lightingRoom:'shop',roof:true});
  }else if(style==='quick'||style==='maple'){
    const quick=style==='quick',top=quick?3.85:4.03,cap=quick?quickBlue:mapleRed;
    // Symmetrical glazed frontages, layered onto the same solid piers.
    part('parapet','wall-brick',-half,head,-depth,half,top,0,{roof:true});
    wood('coping',0x3c3834,-half-.07,top,-depth-.07,half+.07,top+.08,.10,true);
    for(const side of [-1,1]){
      const x=side<0?-half:half-.55;
      if(quick)part('stone-pier-'+side,'cream-stone',x,0,-.025,x+.55,top,.09);
      part('stone-sill-'+side,'cream-stone',side<0?a:secondDisplay[0],0,-.04,side<0?b:secondDisplay.at(-1),.40,.09);
    }
    wood('awning',0x3c3832,-half-.06,2.78,-.08,half+.06,2.97,.68,true);
    wood('awning-lining',0xc59c6a,-half,2.73,-.06,half,2.78,.63,true);
    if(quick){
      wood('blue-fascia',cap,-half+.55,3.07,0,half-.55,3.74,.12,true);
      wood('amber-trim',0xdeab31,-half+.55,3.09,.12,half-.55,3.21,.16,true);
      sign(0,3.22,.125,6.4,.49);
    }else{
      // Distinctive raised cream-coloured entry over a red brick frontage.
      part('entry-tower','cream-stone',-2.05,head,-.24,2.05,height-.10,.09,{roof:true});
      wood('entry-coping',0xb18d60,-2.14,height-.10,-.28,2.14,height,.15,true);
      wood('maple-wordmark-panel',cap,-2.03,3.25,.08,2.03,3.84,.125,true);
      sign(0,3.26,.13,4.03,.57);
      part('maple-emblem','shop-signs',-.34,3.88,.10,.34,4.49,.10,{kind:'sign',sign:'mapleEmblem',lightingRoom:'shop',roof:true});
      // Staff kitchen at the rear, with an open interior doorway.
      for(const [id,x,u] of [['left',-half+.22,.8],['right',3.0,half-.22]])
        part('kitchen-partition-'+id,'interior-wall',x,0,-7.43,u,head,-7.25,{solid:true,lightingInterior:true});
      part('kitchen-header','interior-wall',.8,2.32,-7.43,3.0,head,-7.25,{lightingInterior:true});
    }
  }else if(style==='burger'){
    const clay='burger-terracotta',stone='burger-concrete',metal='burger-metal';
    // Warm concrete wing and a taller terracotta pavilion with a real
    // asymmetric mono-pitch weather cap; all parts share the normal cutaway.
    part('left-wing',stone,-half,head,-depth,-1.15,3.74,.02,{roof:true});
    part('left-coping',metal,-half-.07,3.74,-depth-.07,-1.08,3.85,.09,{roof:true});
    part('tower-main',clay,-1.15,head,-1.65,half,4.52,.12,{roof:true});
    part('tower-high-side',clay,half-.22,4.52,-1.65,half,5.72,.12,{roof:true});
    const infill={kind:'gable-end',axis:'z',mono:true,riseRight:true,apex:half,lowLeft:4.52,lowRight:4.52,roof:true};
    part('tower-front-gable',clay,-1.15,4.52,-.22,half,5.72,.12,{...infill,end:1});
    part('tower-back-gable',clay,-1.15,4.52,-1.65,half,5.72,-1.61,{...infill,end:-1});
    const pitch={kind:'gable',axis:'z',mono:true,riseRight:true,apex:half+.43,lowRight:5.80,thickness:.16,roof:true};
    part('tower-roof',metal,-1.65,4.44,-1.85,half+.43,5.80,.45,pitch);
    // Actual down-facing underside; keep the roof material front-sided.
    part('tower-soffit',metal,-1.65,4.44,-1.85,half+.43,5.80,.45,{...pitch,soffit:true});
    part('sign-panel',metal,-.90,3.17,.13,4.76,4.36,.18,{roof:true});
    sign(1.93,3.28,.19,5.32,.92);
    // Original three-dimensional burger badge above the fascia.
    for(const [i,y,w,tint] of [[0,4.39,.94,0xe6a94a],[1,4.48,1.00,0x744433],[2,4.56,1.08,0x75943d],[3,4.64,1.00,0xe5a543],[4,4.72,.76,0xeab65a],[5,4.80,.48,0xeab65a]])
      wood('burger-icon-'+i,tint,3.75-w/2,y,.125,3.75+w/2,y+.085,.20,true);
    wood('gold-belt',0xe7ad32,-half,2.72,.05,half,2.86,.115);
    part('stone-plinth',stone,-half,0,-.035,-1.05,.55,.09);
    part('stone-plinth-right',stone,1.05,0,-.035,half,.55,.09);
    // Actual side service window frame and high projecting pickup canopy.
    for(const z of [-8.4,-6.8])wood('pickup-jamb-'+z,0x403b35,-5.12,1.01,z-.045,-4.76,2.32,z+.045);
    wood('pickup-counter',0x888b83,-5.36,.96,-8.52,-4.8,1.04,-6.68);
    part('pickup-canopy',metal,-6.22,2.50,-8.78,-4.95,2.71,-6.42,{roof:true});
    wood('pickup-gold-edge',0xe7ad32,-6.25,2.50,-8.82,-6.15,2.73,-6.38,{roof:true});
    for(const [i,x] of [-3.6,2.5].entries()){
      const base=x< -1.15?3.85:3.17;
      part('roof-vent-'+i,stone,x-.53,base,-8.4,x+.53,base+.54,-7.36,{roof:true});
      part('roof-vent-cap-'+i,metal,x-.57,base+.54,-8.44,x+.57,base+.62,-7.32,{roof:true});
      for(let j=0;j<5;j++)part('vent-louvre-'+i+'-'+j,metal,x-.46,base+.06+j*.085,-7.35,x+.46,base+.095+j*.085,-7.31,{roof:true});
    }
    // Menu cabinet fronts the incoming driver; square artwork is deliberately
    // printed once rather than repeated like wall texture.
    part('menu-post',metal,5.93,0,-4.88,6.15,1.24,-4.66,{solid:true,outdoorSolid:true});
    part('menu-case',metal,5.58,1.05,-5.16,6.19,2.37,-4.37,{solid:true,outdoorSolid:true});
    part('menu-art','burger-menu',5.66,1.14,-5.17,6.21,2.28,-4.36,{kind:'side-sign',side:1,lightingRoom:'shop'});
    part('speaker',metal,5.97,0,-3.60,6.24,1.27,-3.34,{solid:true,outdoorSolid:true});
  }else if(style==='fuel'){
    const orange='fuel-ribbed-orange',white='fuel-ribbed-white',metal='burger-metal';
    part('container-fascia',orange,-half,head,-depth,half,3.60,.08,{roof:true});
    part('container-cap',metal,-half-.05,3.60,-depth-.05,half+.05,3.68,.13,{roof:true});
    part('store-sign-background',metal,-1.37,2.73,.055,3.68,3.55,.115,{roof:true});
    part('store-sign','fuel-logo',-1.30,2.77,.14,3.61,3.51,.14,{kind:'decal',face:'front',lightingRoom:'shop',roof:true});
    // Shipping-container inspired canopy on a narrow island. Its four
    // vertical sides and underside are closed, not a one-sided roof plane.
    part('canopy-container',white,-.15,3.65,1.95,9.2,4.67,6.75,{roof:true});
    part('canopy-cap',metal,-.20,4.67,1.90,9.25,4.75,6.80,{roof:true});
    part('canopy-soffit','cream-stone',-.15,3.58,1.95,9.2,3.65,6.75,{roof:true});
    part('canopy-sign','fuel-logo',2.45,3.79,6.778,7.2,4.55,6.778,{kind:'decal',face:'front',lightingRoom:'shop',roof:true});
    part('pump-island','cream-stone',.65,0,4.53,7.86,.14,5.43,{solid:true,outdoorSolid:true});
    for(const x of [.86,4.6,7.65])part('canopy-pillar-'+x,metal,x-.17,.14,4.90,x+.17,3.58,5.24,{solid:true,outdoorSolid:true});
    for(const [i,x] of [1.65,7.0].entries()){
      const pre='pump-'+i+'-';
      part(pre+'base',metal,x-.36,.14,4.64,x+.36,.25,5.22,{solid:true,outdoorSolid:true});
      part(pre+'case',orange,x-.31,.25,4.68,x+.31,1.66,5.18,{solid:true,outdoorSolid:true});
      part(pre+'face','fuel-pump-face',x-.267,.69,4.66,x+.267,1.56,4.66,{kind:'decal',face:'back'});
      part(pre+'street-face','fuel-pump-face',x-.267,.69,5.20,x+.267,1.56,5.20,{kind:'decal',face:'front'});
      part(pre+'hose-top',metal,x+.30,1.26,4.78,x+.43,1.33,4.92);
      part(pre+'hose-drop',metal,x+.39,.38,4.78,x+.45,1.30,4.86);
      part(pre+'hose-return',metal,x+.32,.36,4.78,x+.45,.43,4.86);
      part(pre+'nozzle',metal,x+.29,.50,4.75,x+.40,.80,4.93);
    }
  }else{
    // The raised entrance volume and the flat shop roof share one
    // cutaway. The stepped parapet continues along the left elevation.
    const join=-1.42;
    part('entry-parapet','wall-brick',-half,head+.1,-depth,join,height-.09,0,{roof:true});
    wood('entry-coping',bronze,-half-.055,height-.09,-depth-.055,join+.055,height,.075,true);
    wood('entry-transom',0x354244,left,2.46,-.019,right,2.835,.017);
    wood('entry-lintel',bronze,left-.13,2.835,-.10,right+.13,2.955,.14);
    wood('entrance-left',teal,left-.115,2.46,-.016,left,2.835,.047);
    wood('entrance-right',teal,right,2.46,-.016,right+.115,2.835,.047);
    sign(door.x,3.18,.04,4.10,.57);

    // The curved end has an opaque spandrel beyond the last live pane.
    // The sill and transom wrap around it. The solid envelope is
    // conservative by at most 13 cm at the outermost corner.
    const cx=half-corner;
    part('corner-base','wall-brick',cx,0,-.4,half,.6,.05,{kind:'arc',solid:true});
    part('corner-spandrel','spandrel-glass',cx,.6,-.4,half,2.55,.05,{kind:'arc'});
    part('corner-head','wall-brick',cx,2.55,-.4,half,head,.05,{kind:'arc'});
    for(const [id,y,h] of [['sill',.57,.1],['cross',2.03,.056],['head',2.48,.10]]){
      part('corner-'+id+'-trim','home-wood',cx,y,-.4,half+.035,y+h,.085,{kind:'arc',tint:bronze});
    }
    wood('display-transom',bronze,a,2.03,-.21,cx,2.086,.024);
    wood('display-edge',bronze,b+.012,.6,-.045,cx,2.55,.045);
    // A rounded return wraps both the canopy and its projecting lip.
    function canopy(id,y,h,r,tint){
      const start=half-.95,z=-.39;
      wood(id,tint,join,y,z,start,y+h,z+r,true);
      part(id+'-round','home-wood',start,y,z,start+r,y+h,z+r,{kind:'arc',tint,roof:true});
      // Only the parapet above the roof needs a full-depth cap. Stop
      // the underside of the return at the side wall inside the shop.
      wood(id+'-return',tint,y+h<=head?half-.11:start,y,-depth,start+r,y+h,z,true);
    }
    canopy('soffit',2.84,.09,1.16,0xd18e50);
    canopy('canopy-lip',2.93,.10,1.23,0x76a08b);
    canopy('canopy',3.03,.48,1.18,0x30675f);
    canopy('coping',3.51,.048,1.21,teal);
  }
  const plate=x=>({x,z:-.425,approach:[door.x,-1.15]});
  const rooms=style==='maple'||style==='burger'?[{id:'shop',minX:-half,maxX:half,minZ:-7.34,maxZ:0},{id:'kitchen',minX:-half,maxX:half,minZ:-depth,maxZ:-7.34}]:undefined;
  return {width,depth,height,ceilingHeight,door,parts,porchLights,...(rooms?{rooms}:{}),
    lightControls:[{room:'shop',label:rooms?'Dining':'Shop',...plate(left-.16),ceilings},
      ...(rooms?[{room:'kitchen',label:'Kitchen',...(style==='burger'?{x:half-.225,z:-8.65,normal:[-1,0],approach:[3.8,-8.65]}:{x:3.20,z:-7.455,normal:[0,-1],approach:[3.20,-8.28]}),ceilings:[[-3.25,-8.65],[2.85,-8.65]]}]:[])],
    porchControl:plate(right+.16),...(style==='fuel'?{canopyLights:[[2.0,3.8],[6.8,3.8]]}:{})};
}
