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
export function shopInterior(style){
  if(style==='bakery')return bakery();
  if(style==='willow')return willow();
  if(style==='roast')return roast();
  throw Error('Unknown shop interior '+style);
}
