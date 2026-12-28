// Shop coordinates are metres from the centre of the front wall.
// The fitted furnishings and the public aisles use the same local frame.
const item=(id,model,x,z,rotation=0)=>({id,model,x,z,rotation});
const windowBin=(name,x)=>({...item(name,'window-bin-v1',x,-1.1,2),stock:'produce-'+name});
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
      item('checkout','checkout-v1',-1.5,-4.6,3),
      windowBin('apples',.2),windowBin('oranges',2.02),windowBin('greens',3.84),
      {...item('carrots','produce-bin-v1',5.06,-4.68,3),stock:'produce-carrots'},
      item('pantry','pantry-rack-v1',1.16,-4.63,1),
      ...[-4.15,-1.4,1.4,4.15].map((x,i)=>item('cold-'+('abcd'[i]),'cold-case-v1',x,-8.72))
    ],
    navigation:plan(1.55,1.6,{
      inside:[-3.7,-1.55],'mid-a':[-3.7,-2.68],'mid-b':[-3.7,-4.6],room:[-3.7,-6.9],
      customer:[-2.74,-4.6],'worker-turn':[-.25,-6.9],worker:[-.25,-4.6],
      produce:[3.84,-2.68],'right-a':[3,-2.68],'right-b':[3,-6.9],dairy:[4.15,-6.9]
    },[
      ['inside','mid-a',2.1],['mid-a','mid-b',2.4],['mid-b','room',2.25],
      ['mid-b','customer',1.6],['room','worker-turn',2.2],['worker-turn','worker',1.6],
      ['mid-a','right-a',1.8],['right-a','produce',1.8],['right-a','right-b',2],
      ['worker-turn','right-b',2.2],['right-b','dairy',2.2]
    ])
  };
}
export function shopInterior(style){
  if(style==='bakery')return bakery();
  if(style==='willow')return willow();
  throw Error('Unknown shop interior '+style);
}
