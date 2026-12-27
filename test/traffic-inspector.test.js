import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTrafficInspector} from '../src/client/traffic-inspector.js';
class Element{
  children=[];hidden=false;disabled=false;textContent='';
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.textContent='';}
  setAttribute(key,value){this[key]=value;}
  click(){this.onclick?.();}
  get text(){return [this.textContent,...this.children.map(c=>c.text)].join(' ').trim();}
}
const base=0x80000000;
const car=n=>({id:base+n,type:'car',speed:0,reason:'leader',waitSeconds:2});
const chain=Array.from({length:64},(_,i)=>car(i+1)),cycles=[chain.map(c=>c.id)];
const ped={kind:'pedestrian',id:221,detail:'crossing-occupied',at:'tee-cross-2'};
const full={kind:'vehicle',id:base+2,detail:'exit-occupied',at:'east'};
const turn={turn:'tee:turn:0:2',exitLane:'east',eligible:false,availableMeters:3.5,requiredMeters:5.9,blockers:[ped,full]};
const selected={...car(1),phase:'lane',reason:'pedestrian',blocker:ped,requestSeconds:1,turn:turn.turn,exitLane:'east',remainingToStop:0,
  alternateTurns:1,lastAlternate:{tick:20,from:'old-turn',to:'safe-turn'},reservedCrossings:[],waitReasons:{pedestrian:2},pedestrianRequestSeconds:0,blockerChanges:2,
  turnChecks:[turn,{...turn,turn:'tee:turn:0:1',exitLane:'south',eligible:true,availableMeters:8,blockers:[]}]};
const overview={tick:120,revision:1,total:64,waitingCount:64,waiting:[car(2)],longest:[],selected:null,alternateTurns:28,cycles,chain:[]};
const detail={...overview,selected,chain:[...chain.slice(1),car(1)],cycle:true,cycleLength:64,terminal:null};
function setup(t){
  const html=readFileSync(new URL('../src/client/index.html',import.meta.url),'utf8');
  const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const el=id=>{assert.ok(elements.has(id),'Missing #'+id);return elements.get(id);};
  const original={document:globalThis.document,performance:globalThis.performance,setInterval:globalThis.setInterval,setTimeout:globalThis.setTimeout};
  t.after(()=>Object.assign(globalThis,original));
  let now=0,poll,blob;const sent=[];
  globalThis.document={hidden:false,getElementById:el,createElement:()=>new Element()};
  globalThis.performance={now:()=>now};globalThis.setInterval=fn=>{poll=fn;};globalThis.setTimeout=()=>{};
  t.mock.method(URL,'createObjectURL',b=>{blob=b;return 'blob:test';});
  el('inspectorPanel').hidden=true;
  const ui=createTrafficInspector({revision:()=>1,send:m=>(sent.push(m),true),view:()=>null,metadata:()=>({commit:'abc'}),closeSettings:()=>{},changed:()=>{}});
  ui.reset(true);
  return {ui,el,sent,advance:(ms=501)=>{now+=ms;poll();},
    receive:inspection=>ui.receive({request:sent.at(-1).request,revision:1,ok:true,inspection}),
    download:async()=>{el('inspectorExport').click();return JSON.parse(await blob.text());}};
}

test('V shows fleet cycles, all current turn blockers and every page of a long vehicle chain',async t=>{
  const {ui,el,sent,advance,receive,download}=setup(t);
  advance();assert.equal(sent.length,0);ui.toggle();receive(overview);
  assert.match(el('inspectorStatus').text,/28 alternate turns/);
  assert.match(el('inspectorCycleStatus').text,/1 wait cycle.*64 vehicles.*1 consecutive sample/);
  el('inspectorInspectCycle').click();advance();assert.equal(sent.at(-1).vehicleId,base+1);receive(detail);
  assert.match(el('inspectorCycleStatus').text,/2 consecutive samples/);
  assert.match(el('inspectorCycleStatus').text,/1 repeated/);
  assert.match(el('inspectorFields').text,/Primary reason.*Pedestrian priority/);
  assert.match(el('inspectorTurns').text,/Intended.*3.50 \/ 5.90 m.*Sim #221.*Vehicle #2.*Alternate.*Clear.*south/);
  assert.match(el('inspectorRoute').text,/old-turn.*safe-turn/);
  assert.match(el('inspectorChainStatus').text,/64 links.*64-vehicle cycle.*Car #1/);
  assert.equal(el('inspectorChain').children.length,8);
  el('chainNext').click();assert.match(el('chainRange').text,/9–16 of 64/);
  advance();receive(detail);assert.match(el('chainRange').text,/9–16 of 64/);
  el('chainEnd').click();assert.match(el('chainRange').text,/57–64 of 64/);
  assert.equal(el('inspectorChain').children.at(-1).children[0].text,'Car #1');
  const out=await download();assert.equal(out.inspection.chain.length,64);assert.equal(out.samples.length,3);
  assert.deepEqual(out.samples[1].selected.turnChecks,selected.turnChecks);
  assert.deepEqual(out.samples.map(s=>s.consecutiveSamples),[[1],[2],[3]]);
  advance();receive({...detail,cycles:[],cycle:false,cycleLength:0,chain:[car(2)],terminal:{...car(2),blocker:ped}});
  assert.equal(el('inspectorPages').hidden,true);assert.equal(el('inspectorCycles').hidden,true);
  assert.match(el('inspectorChainStatus').text,/Ends at Car #2.*Sim #221/);
  advance();receive(detail);assert.match(el('inspectorCycleStatus').text,/1 consecutive sample/);
  ui.close();advance();assert.equal(el('inspectorExport').disabled,true);
  ui.toggle();receive(detail);assert.equal((await download()).samples.length,1);
});

test('V drops stale selections and evicts whole history samples without shortening large chains',async t=>{
  const {ui,el,advance,receive,download}=setup(t);
  ui.toggle();ui.select(base+1);receive(overview);
  assert.equal(el('inspectorExport').disabled,true);
  for(let i=0;i<125;i++){advance();receive({...detail,tick:120+i});}
  const out=await download();assert.equal(out.samples.length,120);assert.equal(out.samples[0].tick,125);
  const long=Array.from({length:2000},(_,i)=>car(i+1));
  for(let i=0;i<40;i++){advance();receive({...detail,tick:245+i,total:2000,chain:long});}
  const big=await download();assert.ok(big.samples.length>0&&big.samples.length<40);
  assert.ok(big.samples.every(sample=>sample.chain.length===2000));assert.equal(big.inspection.tick,284);
  ui.disconnect();assert.equal(el('inspectorExport').disabled,true);
});
