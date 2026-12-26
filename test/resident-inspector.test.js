import test from 'node:test';
import assert from 'node:assert/strict';
import {createResidentInspector} from '../src/client/resident-inspector.js';
class Element{
  constructor(){this.children=[];this.hidden=false;this.disabled=false;this.value='';this.textContent='';}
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
    const selected={...data,selected:{id:7,activity:'browse',phase:'using',building:'shop-a',position:{x:1,z:2},target:{x:1,z:2},remainingSeconds:3,visits:1,blockedSeconds:0,active:false,traits:{curiosity:80},navigationIntent:'Optional activity',movementRecovery:{mode:'normal',secondsWithoutProgress:0,memory:{lastDecision:{action:'New destination',reason:'Insufficient passing clearance',from:{x:2,z:3},to:{x:1,z:2}},obstructions:[{link:'clerk-aisle',blocker:9,reason:'Insufficient passing clearance',attempts:2,remainingSeconds:30}],goals:[{slot:'old-slot',remainingSeconds:40}]}},recent:[{tick:9,action:'browse',detail:'apples'}]}};
    ui.receive({request:sent.at(-1).request,revision:2,ok:true,inspection:selected});assert.equal(el('residentDetail').hidden,true);
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:selected});assert.equal(el('residentDetail').hidden,false);
    assert.equal(el('residentHistory').children.length,1);assert.equal(el('residentFocus').disabled,false);
    const rendered=el('residentFields').children.map(c=>c.textContent).join(' ');for(const label of ['New destination','Insufficient passing clearance','clerk-aisle','old-slot','2 attempts','Optional activity'])assert.ok(rendered.includes(label));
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
    ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection:{...data,selected:{id:33,identity,traits:{rebelliousness:87},activity:'work',phase:'travel',position:{x:1,z:2},target:{x:3,z:4},remainingSeconds:null,visits:0,blockedSeconds:0,active:true,recent:[]}}});
    const rendered=el('residentIdentity').children.map(c=>c.textContent).join(' ');
    for(const expected of ['John','Jones','male','30','1925-01-01','Mary Smith','couple','home-a','Double','bed-left','Grocery clerk','shop-a','worker-slot','traveling'])assert.ok(rendered.includes(expected),expected);
    assert.match(el('residentTraits').children.map(c=>c.textContent).join(' '),/Rebelliousness 87 \/ 100/);
    assert.equal(el('residentIdentityPanel').hidden,false);
    ui.close();now=1503;poll();assert.equal(sent.length,3);
  }finally{globalThis.document=original.document;globalThis.setInterval=original.setInterval;globalThis.performance=original.performance;}
});
