import test from 'node:test';
import assert from 'node:assert/strict';
import {createResidentInspector,mealStatsRow} from '../src/client/resident-inspector.js';

test('B separates completed meals at home and in restaurants from dining starts',()=>{
  assert.deepEqual(mealStatsRow({meals:10,restaurantMeals:3,dines:12}),['Meals (home / restaurant / total)','7 / 3 / 10']);
  assert.equal(mealStatsRow({meals:4})[1],'4 / 0 / 4');
});

class Element{
  constructor(){this.children=[];this.style={};this.scrollTop=0;this.clientHeight=440;this.hidden=false;this.disabled=false;this.value='';this.textContent='';}
  replaceChildren(...nodes){this.children=nodes;this.textContent='';}
  append(...nodes){this.children.push(...nodes);}
  setAttribute(key,value){this[key]=value;}
}
test('N inspector polls only while visible, selects by list/ID, ignores old revisions and renders decisions',()=>{
  const original={document:globalThis.document,setInterval:globalThis.setInterval,performance:globalThis.performance};
  const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
  const sent=[];let now=0,poll,rev=1,focused=0,closedOther=0;
  globalThis.document={hidden:false,getElementById:el,createElement:()=>new Element()};
  globalThis.setInterval=fn=>{poll=fn;return 1;};
  globalThis.performance={now:()=>now};
  try{
    el('residentPanel').hidden=true;
    const ui=createResidentInspector({send:m=>(sent.push(m),true),revision:()=>rev,focus:id=>focused=id,changed:()=>{},closeOther:()=>closedOther++,metadata:()=>({})});
    ui.reset(true);poll();assert.equal(sent.length,0);
    ui.toggle();assert.equal(closedOther,1);assert.equal(sent[0].residentId,0);
    const data={tick:10,count:20,stats:{participants:1,chats:0},participants:[{id:7,activity:'browse',phase:'using',partner:0}],selected:null};
    ui.receive({request:sent[0].request,revision:1,ok:true,inspection:data});
    assert.equal(el('residentList').children.length,1);
    el('residentList').children[0].onclick();assert.equal(ui.selected,7);
    now=501;poll();assert.equal(sent.at(-1).residentId,7);
    const selected={...data,selected:{id:7,activity:'browse',phase:'using',building:'shop-a',position:{x:1,z:2},target:{x:1,z:2},remainingSeconds:3,visits:1,blockedSeconds:0,active:false,traits:{curiosity:80},navigationIntent:'Optional activity',movementRecovery:{mode:'normal',secondsWithoutProgress:0,decisionQueueSeconds:2.5,lastScoredDecisionSeconds:3.75,lastDecisionWaitSeconds:1.25,memory:{lastDecision:{action:'New destination',reason:'Insufficient passing clearance',from:{x:2,z:3},to:{x:1,z:2}},obstructions:[{link:'clerk-aisle',blocker:9,reason:'Insufficient passing clearance',attempts:2,remainingSeconds:30}],goals:[{slot:'old-slot',remainingSeconds:40}]}},recent:[{tick:9,action:'browse',detail:'apples'}]}};
    ui.receive({request:sent.at(-1).request,revision:2,ok:true,inspection:selected});assert.equal(el('residentDetail').hidden,true);
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:selected});assert.equal(el('residentDetail').hidden,false);
    assert.equal(el('residentHistory').children.length,1);assert.equal(el('residentFocus').disabled,false);
    const rendered=el('residentFields').children.map(c=>c.textContent).join(' ');for(const label of ['New destination','Insufficient passing clearance','clerk-aisle','old-slot','2 attempts','Optional activity','2.50 s waiting','3.75 s ago','1.25 s'])assert.ok(rendered.includes(label));
    el('residentFocus').onclick();assert.equal(focused,7);
    globalThis.document.hidden=true;now=1005;poll();assert.equal(sent.length,2);
    globalThis.document.hidden=false;ui.close();poll();assert.equal(sent.length,2);
    rev=2;ui.reset(false);assert.equal(el('residentButton').hidden,true);assert.equal(ui.selected,0);
  }finally{globalThis.document=original.document;globalThis.setInterval=original.setInterval;globalThis.performance=original.performance;}
});

test('named resident roster pages and N identity fields render with opt-in requests',()=>{
  const original={document:globalThis.document,setInterval:globalThis.setInterval,performance:globalThis.performance};
  const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
  const sent=[];let now=0,poll;
  globalThis.document={hidden:false,getElementById:el,createElement:()=>new Element()};
  globalThis.setInterval=fn=>{poll=fn;return 1;};
  globalThis.performance={now:()=>now};
  try{
    el('residentPanel').hidden=true;
    const ui=createResidentInspector({send:m=>(sent.push(m),true),revision:()=>1,focus:()=>{},changed:()=>{},closeOther:()=>{},metadata:()=>({})});
    ui.reset(true);ui.toggle();
    const data={tick:10,count:40,stats:{participants:1,chats:0},roster:{total:40,offset:0,limit:32,stats:{housed:20,employed:5}},
      participants:[{id:1,firstName:'Mary',lastName:'Smith',activity:'outdoor',phase:'moving'}],selected:null};
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:data});
    assert.equal(el('residentPages').hidden,false);
    assert.match(el('residentList').children[0].children[0].textContent,/Mary Smith/);
    now=501;el('residentNext').onclick();assert.equal(sent.at(-1).offset,32);
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:{...data,roster:{...data.roster,offset:32},participants:[{id:33,firstName:'John',lastName:'Jones',activity:'work',phase:'travel'}]}});
    assert.ok(el('residentNext').disabled);assert.equal(el('residentPrev').disabled,false);
    now=1002;el('residentList').children[0].onclick();assert.equal(sent.at(-1).residentId,33);assert.equal(sent.at(-1).offset,32);
    const identity={id:33,firstName:'John',lastName:'Jones',sex:'male',age:30,birthDate:'1925-01-01',lifeStatus:'alive',parentIds:[],childIds:[],
      partner:{id:9,firstName:'Mary',lastName:'Smith',relationship:'couple'},home:{building:'home-a',unitId:'unit-a',recipe:'bungalow',bedId:'bed-a',bedCapacity:2,slotId:'bed-left',position:{x:1,z:2},members:[{id:9,firstName:'Mary',lastName:'Smith',sex:'female',relationship:'couple'}]},
      job:{id:'job-a',role:'grocery-clerk',building:'shop-a',slot:'worker-slot',position:{x:3,z:4},status:'traveling'}};
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:{...data,selected:{id:33,identity,life:{needs:{hunger:32,energy:88},reason:'Need eat',retry:null,mealStage:'meal prepared',remainingGameSeconds:90,nextDecisionGameSeconds:null},traits:{rebelliousness:87},activity:'work',phase:'travel',position:{x:1,z:2},target:{x:3,z:4},remainingSeconds:null,visits:0,blockedSeconds:0,active:true,recent:[]}}});
    const rendered=el('residentIdentity').children.map(c=>c.textContent).join(' ');
    for(const expected of ['John','Jones','male','30','1925-01-01','Mary Smith','couple','home-a','Double','bed-left','Grocery clerk','shop-a','worker-slot','traveling'])assert.ok(rendered.includes(expected),expected);
    assert.match(el('residentTraits').children.map(c=>c.textContent).join(' '),/Rebelliousness 87 \/ 100/);
    assert.equal(el('residentIdentityPanel').hidden,false);
    assert.equal(el('residentNeedsPanel').hidden,false);
    assert.match(el('residentNeeds').children.map(c=>c.textContent).join(' '),/Hunger 32 \/ 100/);
    assert.match(el('residentLife').children.map(c=>c.textContent).join(' '),/Need eat.*meal prepared.*2 game min/);
    now=1503;poll();
    const trip={id:33,activity:'restaurant',phase:'travel',building:'shop-b'};
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:{...data,
      selected:{...trip,identity,traits:{},position:{x:1,z:2},target:{x:3,z:4},remainingSeconds:null,visits:0,blockedSeconds:3,active:true,recent:[]},
      stalls:[{...trip,building:'shop-a',secondsWithoutProgress:3,blocker:{id:4}}]}});
    assert.match(el('residentSelected').textContent,/Going to restaurant/);
    assert.match(el('residentFields').children.map(c=>c.textContent).join(' '),/Destination building shop-b Object — Use position —/);
    assert.match(el('residentStalls').children[0].children[1].textContent,/Going to restaurant · shop-a · Body ahead #4/);
    ui.close();now=2004;poll();assert.equal(sent.length,4);
  }finally{globalThis.document=original.document;globalThis.setInterval=original.setInterval;globalThis.performance=original.performance;}
});

test('Follow Sim toggles, All Sims opens one full-page roster, filters and returns to selected inspector',()=>{
  const original={document:globalThis.document,setInterval:globalThis.setInterval,performance:globalThis.performance};
  const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
  const sent=[];let now=0,poll,following=0;
  globalThis.document={hidden:false,getElementById:el,createElement:()=>new Element()};
  globalThis.setInterval=fn=>{poll=fn;return 1;};
  globalThis.performance={now:()=>now};
  try{
    el('residentPanel').hidden=true;
    const ui=createResidentInspector({send:m=>(sent.push(m),true),revision:()=>1,focus:()=>{},changed:()=>{},closeOther:()=>{},metadata:()=>({}),
      followId:()=>following,follow:id=>{following=following===id?0:id;},selectedChanged:id=>{if(following!==id)following=0;}});
    ui.reset(true);ui.toggle();
    const detail={tick:10,count:3,stats:{participants:1,chats:0},participants:[{id:1,activity:'outdoor',phase:'moving'}],selected:null};
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:detail});
    now=501;ui.select(1);ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:{...detail,selected:{id:1,activity:'outdoor',phase:'moving',position:{x:1,z:2},target:{x:2,z:3},remainingSeconds:null,visits:0,blockedSeconds:0,active:true,traits:{curiosity:80},recent:[]}}});
    el('residentFollow').onclick();assert.equal(following,1);assert.equal(el('residentFollow').textContent,'Stop following');
    el('residentFollow').onclick();assert.equal(following,0);assert.equal(el('residentFollow').textContent,'Follow Sim');
    el('residentFollow').onclick();assert.equal(following,1);
    el('allSimsScroll').clientWidth=1200;now=1002;el('residentAll').onclick();assert.ok(ui.allVisible);assert.ok(el('residentPanel').hidden);
    assert.equal(sent.at(-1).type,'inspect-resident-roster');const req=sent.at(-1).request;
    const roster={tick:20,rows:[[1,'Mary','Smith','work','using','female'],[2,'John','Brown','home','travel','male'],[3,'Ada','Allen','browse','using','female']]};
    ui.receive({request:req,revision:2,ok:true,inspection:roster});assert.equal(el('allSimsList').children.length,0);
    ui.receive({request:req,revision:1,ok:true,inspection:roster});assert.equal(el('allSimsList').children.length,3);
    assert.equal(el('allSimsList').style.gridTemplateColumns,'repeat(5,minmax(0,1fr))');
    assert.equal(el('allSimsSpacer').style.height,'28px');
    assert.deepEqual(el('allSimsList').children.map(c=>c['data-sex']),['female','male','female']);
    assert.equal(el('allSimsList').children[1].children[0].textContent,'John Brown');
    assert.match(el('allSimsList').children[1].title,/#2/);
    el('allSimsScroll').clientWidth=400;ui.resize();
    assert.equal(el('allSimsList').style.gridTemplateColumns,'repeat(1,minmax(0,1fr))');
    assert.equal(el('allSimsSpacer').style.height,'84px');
    el('allSimsSearch').value='John';el('allSimsSearch').oninput();assert.equal(el('allSimsList').children.length,1);
    assert.equal(el('allSimsList').children[0].children[1].textContent,'Travelling home');
    now=1503;poll();assert.equal(sent.length,3,'full roster is not polled at sidebar frequency');
    now=1600;el('allSimsList').children[0].onclick();assert.equal(ui.allVisible,false);assert.equal(ui.selected,2);assert.equal(following,0);
    assert.equal(sent.at(-1).type,'inspect-resident');assert.equal(sent.at(-1).residentId,2);
    ui.reset(false);assert.ok(el('allSimsPage').hidden);now=4000;poll();assert.equal(sent.length,4);
  }finally{globalThis.document=original.document;globalThis.setInterval=original.setInterval;globalThis.performance=original.performance;}
});
