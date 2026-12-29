// Shop coordinates are metres from the centre of the front wall.
// The fitted furnishings and the public aisles use the same local frame.
const item=(id,model,x,z,rotation=0)=>({id,model,x,z,rotation});
const windowBin=(name,x)=>({...item(name,'produce-bin-v1',x,-3.35),stock:'produce-'+name});
function plan(outside,portalWidth,points,links){
  const nodes=Object.entries(points).map(([id,[x,z]])=>({id,x,z}));
  return {outside,portalWidth,inside:points.inside[1],back:points.room[1],nodes,links};
}
function bakery(){
  return {
    furniture:[
      item('checkout','checkout-v1',-1.33,-4.25,1),
      item('rolls','bread-stand-v1',-2.2,-.94,2),
      item('cakes','pastry-stand-v1',-.6,-.94,2),
      item('rye','bread-rack-v1',-1.85,-8.27),
      item('country','bread-rack-v1',0,-8.27),
      item('white','bread-rack-v1',1.85,-8.27)
    ],
    navigation:plan(2.17,1.6,{
      inside:[1.95,-1.47],window:[.86,-1.47],'mid-a':[1.95,-2.32],'mid-b':[1.95,-4.25],room:[1.95,-6.72],
      display:[-2.2,-2.32],customer:[-.1,-4.25],rack:[-1.85,-6.72],
      'worker-turn':[-2.58,-6.72],worker:[-2.58,-4.25]
    },[
      ['inside','window',1.16],['inside','mid-a',1.84],['mid-a','mid-b',2.4],['mid-b','room',2.2],
      ['mid-a','display',1.7],['mid-b','customer',1.6],['room','rack',2.15],
      ['rack','worker-turn',1.5],['worker-turn','worker',1.5]
    ])
  };
}
function willow(){
  return {
    furniture:[
      item('checkout','checkout-v1',-1.5,-4.90,3),
      windowBin('apples',.2),windowBin('oranges',2.02),windowBin('greens',3.84),
      {...item('carrots','produce-bin-v1',5.06,-4.90,3),stock:'produce-carrots'},
      item('pantry','pantry-rack-v1',1.16,-4.88,1),
      ...[-4.15,-1.4,1.4,4.15].map((x,i)=>item('cold-'+('abcd'[i]),'cold-case-v1',x,-8.72))
    ],
    navigation:plan(1.55,1.6,{
      inside:[-3.7,-1.55],'mid-a':[-3.7,-2.68],'mid-b':[-3.7,-4.90],room:[-3.7,-6.9],
      customer:[-2.74,-4.90],'worker-turn':[-.25,-6.9],worker:[-.25,-4.90],
      produce:[3.84,-1.55],'right-a':[3,-5.0],'right-b':[3,-6.9],dairy:[4.15,-6.9]
    },[
      ['inside','mid-a',2.1],['mid-a','mid-b',2.4],['mid-b','room',2.25],
      ['mid-b','customer',1.6],['room','worker-turn',1.9],['worker-turn','worker',1.6],
      ['inside','produce',2.1],['right-a','right-b',2],
      ['worker-turn','right-b',1.9],['right-b','dairy',2.2]
    ])
  };
}
function roast(){
  return {
    furniture:[
      item('coffee-counter','coffee-counter-v1',0,-5.8),
      item('pastries','pastry-stand-v1',-.8,-2.87),
      item('front-table','cafe-table-v1',3.6,-2.80),
      item('rear-table','cafe-table-v1',3.6,-5.50)
    ],
    navigation:plan(1.55,1.6,{
      inside:[-3.4,-1.55],'mid-a':[-3.4,-4.25],room:[-3.4,-7.45],
      'front-cross':[1.65,-1.55],'front-seats':[4.42,-1.55],
      'mid-cross':[1.65,-4.25],'rear-seats':[4.42,-4.25],
      worker:[0,-7.45]
    },[
      ['inside','mid-a',2.1],['mid-a','room',2.1],['room','worker',2],
      ['inside','front-cross',1.7],['front-cross','front-seats',1.7],
      ['mid-a','mid-cross',1.7],['mid-cross','rear-seats',1.7],
      ['front-cross','mid-cross',1.7]
    ])
  };
}
function quick(){
  return {
    furniture:[
      item('checkout','checkout-v1',-2.6,-2.2,1),
      item('snacks','pantry-rack-v1',3.86,-2.7,3),
      item('household','pantry-rack-v1',3.86,-4.85,3),
      item('groceries','pantry-rack-v1',-3.86,-5.5,1),
      item('dry-goods','pantry-rack-v1',-2.75,-7.85),
      item('cold-drinks','cold-case-v1',0,-7.84),
      item('cold-food','cold-case-v1',2.78,-7.84)
    ],
    navigation:plan(1.55,1.6,{
      inside:[0,-1.55],mid:[0,-2.7],turn:[0,-4.85],room:[0,-6.45],
      'checkout-guest':[-1.65,-2.2],'left-turn':[-3.82,-4.05],worker:[-3.82,-2.2],'left-branch':[-2.60,-4.05],
      'left-aisle':[-2.55,-4.85],'left-rear':[-2.55,-6.45],
      'right-front':[2.6,-2.7],'right-middle':[2.6,-4.85],'right-rear':[2.78,-6.45]
    },[
      ['inside','mid',1.8],['mid','turn',2.0],['turn','room',1.85],
      ['mid','checkout-guest',1.05],['turn','left-aisle',1.5],
      ['left-aisle','left-branch',1.1],['left-branch','left-turn',.82],['left-turn','worker',.84],
      ['left-aisle','left-rear',1.45],['room','left-rear',1.5],
      ['mid','right-front',1.7],['right-front','right-middle',1.65],
      ['turn','right-middle',1.7],['right-middle','right-rear',1.6],['room','right-rear',1.35]
    ])
  };
}
function maple(){
  const furniture=[
    item('host','host-counter-v1',-4.5,-2.3,1),
    ...[[-1.65,-2.15],[3.45,-2.15],[-3.8,-5.45],[0,-5.45],[3.8,-5.45]].map(([x,z],i)=>item('table-'+(i+1),'restaurant-table-v1',x,z)),
    item('fridge','fridge-v1',.1,-9.35),
    item('kitchen','commercial-kitchen-v1',-2.6,-9.35),
    item('service','service-shelf-v1',4.5,-9.35)
  ];
  // Continuous cross-aisles separate the two rows of table groups. Narrow
  // perimeter access is only for the individual outer seats.
  const points={
    inside:[0,-.90],frontL:[-3.30,-.90],frontR:[4.93,-.90],
    midL:[-3.30,-2.15],midC:[.85,-2.15],midR:[4.93,-2.15],
    'table1-east':[-.40,-2.15],'table2-west':[2.20,-2.15],
    host:[-3.30,-2.30],hostWork:[-5.35,-2.3],hostBack:[-5.35,-3.82],
    'cross-left':[-5.15,-3.82],'cross-left-in':[-4.65,-3.82],'cross-right-in':[4.65,-3.82],'cross-host':[-3.30,-3.82],'cross-c':[.85,-3.82],'cross-right':[5.15,-3.82],
    'cross-inner-left':[-1.9,-3.82],'cross-inner-right':[1.9,-3.82],
    'rear-left-mid':[-5.15,-5.45],'rear-inner-left':[-1.9,-5.45],'rear-inner-right':[1.9,-5.45],'rear-right-mid':[5.15,-5.45],
    'left-wide-in':[-1.9,-4.95],'right-wide-in':[1.9,-4.95],'left-wide-out':[-1.9,-6.02],'right-wide-out':[1.9,-6.02],
    'rear-left':[-5.15,-6.70],'rear-inner-left-back':[-1.9,-6.70],'rear-inner-right-back':[1.9,-6.70],'rear-right':[5.15,-6.70],
    room:[0,-3.82],'kitchen-door':[1.9,-7.34],'kitchen-main':[1.9,-8.25],
    'kitchen-fridge':[.1,-8.15],'kitchen-left':[-2.6,-8.35],'kitchen-right':[4.5,-8.35],
    'front-left-seat':[-2.90,-2.15],'front-right-seat':[4.70,-2.15]
  };
  const links=[
    // Continue the two-way doorway through the bend between the tables.
    ['inside','frontL',.92],['inside','frontR',.92],['inside','midC',1.6],['frontL','midL',.90],['frontR','midR',.90],
    ['midL','front-left-seat',.9],['midL','host',1.18],['midL','cross-host',1.4],['midC','table1-east',.9],['midC','table2-west',.9],['midC','cross-c',1.6],['midR','front-right-seat',.90],['midR','cross-right',1.05],
    ['hostBack','hostWork',.78],['cross-left','hostBack',.78],
    ['cross-left','cross-left-in',1.15],['cross-left-in','cross-host',1.56],['cross-host','cross-inner-left',1.56],['cross-inner-left','room',1.56],['room','cross-c',1.56],['cross-c','cross-inner-right',1.56],['cross-inner-right','cross-right-in',1.56],['cross-right-in','cross-right',1.15],
    ['cross-left','rear-left-mid',1.1],['rear-left-mid','rear-left',1.0],
    ['cross-inner-left','left-wide-in',1.45],['left-wide-in','rear-inner-left',2.05],['rear-inner-left','left-wide-out',2.05],['left-wide-out','rear-inner-left-back',1.0],
    ['cross-inner-right','right-wide-in',1.45],['right-wide-in','rear-inner-right',2.05],['rear-inner-right','right-wide-out',2.05],['right-wide-out','rear-inner-right-back',1.0],
    ['cross-right','rear-right-mid',1.1],['rear-right-mid','rear-right',1.0],
    ['rear-left','rear-inner-left-back',.9],['rear-inner-left-back','rear-inner-right-back',.9],['rear-inner-right-back','rear-right',.9],
    ['rear-inner-right-back','kitchen-door',1.25],['kitchen-door','kitchen-main',1.25],
    ['kitchen-main','kitchen-fridge',.95],['kitchen-fridge','kitchen-left',.95],['kitchen-main','kitchen-right',.95]
  ];
  return {furniture,navigation:plan(1.55,1.6,points,links)};
}
export function shopInterior(style){
  if(style==='bakery')return bakery();
  if(style==='willow')return willow();
  if(style==='roast')return roast();
  if(style==='quick')return quick();
  if(style==='maple')return maple();
  if(style==='fuel'){
    const furniture=[item('checkout','checkout-v1',1.95,-2.05),item('snacks','pantry-rack-v1',-2.65,-3.80),item('supplies','pantry-rack-v1',-.95,-3.80)];
    return {furniture,navigation:plan(1.55,1.6,{
      inside:[-2.65,-.9],front:[-.65,-.9],guest:[1.95,-1.10],room:[-.95,-2.55],stock:[-2.65,-2.55],
      'staff-turn':[.45,-2.4],'staff-back':[.45,-3.3],worker:[1.95,-3.3]
    },[['inside','front',.9],['front','guest',.9],['front','room',.9],['room','stock',1.2],['room','staff-turn',.9],['staff-turn','staff-back',.85],['staff-back','worker',1.0]])};
  }
  if(style==='burger'){
    const furniture=[
      ...[[-2.65,-2.15],[2.65,-2.15],[0,-4.85]].map(([x,z],i)=>item('table-'+(i+1),'restaurant-table-v1',x,z)),
      item('fridge','fridge-v1',.15,-10.35),item('kitchen','commercial-kitchen-v1',3.05,-10.35),
      item('pickup','pickup-landing-v1',-4.4,-9,1),
      item('register-left','order-counter-v1',-3.5,-7.65),item('register-right','order-counter-v1',-1.1,-7.65),
      item('counter-landing','order-landing-v1',3.5,-7.65)
    ];
    const points={inside:[0,-.9],centre:[0,-2.15],room:[0,-3.60],
      fl:[-2.65,-.90],fr:[2.65,-.90],lf:[-4,-.90],rf:[4,-.90],
      lm:[-4,-2.15],rm:[4,-2.15],lc:[-4,-3.48],rc:[4,-3.48],li:[-1.7,-3.48],ri:[1.7,-3.48],
      'left-seat':[-1.4,-2.15],'right-seat':[1.4,-2.15],
      'rear-left':[-1.7,-4.85],'rear-right':[1.7,-4.85],'rear-seat-left':[-1.25,-4.85],'rear-seat-right':[1.25,-4.85],
      'back-left':[-1.7,-6.4],'back-right':[1.7,-6.4],'back-centre':[0,-6.10],
      'order-left':[-3.5,-6.7],'order-right':[-1.1,-6.7],
      'staff-door':[1.2,-7.65],'staff-aisle':[1.2,-8.50],'staff-right':[3.4,-8.50],
      'staff-switch':[3.8,-8.65],'staff-fridge':[.15,-9.15],
      'staff-spine':[1.2,-9.45],'spine-right':[-1.1,-9.45],'spine-left':[-3.5,-9.45],
      'staff-order-right':[-1.1,-8.65],'staff-order-left':[-3.5,-8.65],cook:[3.05,-9.35]};
    const links=[
      ['inside','centre',1.6],['centre','room',.9],['inside','fl',.9],['inside','fr',.9],['fl','lf',.9],['fr','rf',.9],
      ['lf','lm',.9],['rf','rm',.9],['lm','lc',1.05],['rm','rc',1.05],['centre','left-seat',.9],['centre','right-seat',.9],
      ['lc','li',.9],['li','room',.9],['room','ri',.9],['ri','rc',.9],
      ['li','rear-left',1.1],['ri','rear-right',1.1],['rear-left','back-left',1.1],['rear-right','back-right',1.1],
      ['back-left','back-centre',.9],['back-centre','back-right',.9],['rear-left','rear-seat-left',.9],['rear-right','rear-seat-right',.9],['back-left','order-left',.9],['back-left','order-right',.9],
      ['back-right','staff-door',1],['staff-door','staff-aisle',1.05],['staff-aisle','staff-right',.85],
      ['staff-right','staff-switch',.9],['staff-right','cook',.85],
      ['staff-aisle','staff-spine',.9],['staff-spine','spine-right',.85],['spine-right','spine-left',.85],
      ['staff-spine','staff-fridge',.85],['spine-right','staff-order-right',.85],['spine-left','staff-order-left',.85]
    ];
    return {furniture,navigation:plan(1.55,1.6,points,links)};
  }
  throw Error('Unknown shop interior '+style);
}
