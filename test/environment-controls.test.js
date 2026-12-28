import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEnvironmentControls,ENVIRONMENT_DEFAULTS} from '../src/client/environment-controls.js';
import {makeGpuTimer} from '../src/client/gpu-timer.js';

function panel(storage){
  const elements={},$=id=>elements[id]??={setAttribute(k,v){this[k]=v;}};
  const applied=[],controls=makeEnvironmentControls(values=>applied.push(values),$,storage);
  controls.update();
  return {elements,applied,controls};
}

test('G applies independent live settings, remembers an A/B comparison and restores all defaults',()=>{
  const data=new Map(),storage=()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)});
  const {elements:e,applied}=panel(storage);
  assert.deepEqual(applied[0],{weathering:.75,contact:.8,haze:.35,clouds:.4});
  for(const [id,n] of [['groundWeathering',0],['contactShading',96],['distanceHaze',18],['cloudCover',100]]){
    e[id].valueAsNumber=n;e[id].oninput();e[id].onchange();
    assert.equal(e[id]['aria-valuetext'],n?n+'%':'Off');
    assert.equal(e[id+'Value'].value,e[id]['aria-valuetext']);
  }
  assert.equal(applied.length,5);
  const saved={weathering:0,contact:.96,haze:.18,clouds:1};
  assert.deepEqual(applied.at(-1),saved);
  e.environmentEnabled.checked=false;e.environmentEnabled.onchange();
  const off={weathering:0,contact:0,haze:0,clouds:0};
  assert.deepEqual(applied.at(-1),off);
  const restored=panel(storage),f=restored.elements;
  assert.equal(f.contactShading.disabled,true);
  assert.equal(f.contactShading.valueAsNumber,96);
  assert.deepEqual(restored.applied[0],off);
  f.environmentEnabled.checked=true;f.environmentEnabled.onchange();
  assert.equal(f.contactShading.disabled,false);
  assert.deepEqual(restored.applied.at(-1),saved);
  f.environmentDefaults.onclick();
  assert.deepEqual(panel(storage).controls.settings,ENVIRONMENT_DEFAULTS);
});

test('bad or blocked browser storage cannot break appearance controls',()=>{
  for(const storage of [()=>{throw Error('disabled');},()=>({getItem:()=>'{broken'})]){
    const {controls,elements:e}=panel(storage);
    assert.deepEqual(controls.settings,ENVIRONMENT_DEFAULTS);
    e.groundWeathering.valueAsNumber=50;e.groundWeathering.onchange();
    assert.equal(controls.settings.weathering,.5);
  }
  const {controls}=panel(()=>({getItem:()=>JSON.stringify({enabled:'yes',weathering:5,haze:-1,clouds:null,contact:.263})}));
  assert.deepEqual(controls.settings,{...ENVIRONMENT_DEFAULTS,contact:.26});
});

function driver(){
  let id=0,active=false;
  return {
    QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,ready:false,disjoint:false,created:[],deleted:[],
    getExtension:()=>({TIME_ELAPSED_EXT:3,GPU_DISJOINT_EXT:4}),
    isContextLost:()=>false,
    createQuery(){this.created.push(++id);return id;},
    beginQuery(target){assert.equal(target,3);assert.equal(active,false);active=true;},
    endQuery(target){assert.equal(target,3);assert.equal(active,true);active=false;},
    getParameter(key){assert.equal(key,4);return this.disjoint;},
    getQueryParameter(q,key){
      if(key===1)return this.ready;
      assert.equal(key,2);assert.ok(this.ready&&!this.disjoint,'never block or read invalid GPU times');
      return q*1e6;
    },
    deleteQuery(q){this.deleted.push(q);}
  };
}

test('B times complete frames asynchronously and caps outstanding GPU work',()=>{
  const gl=driver(),timer=makeGpuTimer(gl);
  function frame(t){timer.begin(t);timer.end();}
  for(const t of [0,1,99,100,200,300,400,500])frame(t);
  assert.deepEqual(gl.created,[1,2,3,4]);
  assert.deepEqual(timer.sample(),{supported:true,n:0,meanMs:null});
  gl.ready=true;frame(600);
  assert.deepEqual(timer.sample(),{supported:true,n:4,meanMs:2.5});
  assert.equal(timer.sample().n,0);
  gl.disjoint=true;frame(700);
  assert.deepEqual(gl.deleted,[1,2,3,4,5]);
  assert.equal(timer.sample().n,0);
  gl.disjoint=false;frame(800);frame(900);timer.clear();
  assert.equal(timer.sample().n,0,'a changed setting discards samples from the old view');
  assert.deepEqual(gl.deleted,gl.created);
});

test('B works without GPU timing support',()=>{
  const timer=makeGpuTimer({getExtension:()=>null});
  timer.begin(0);timer.end();timer.clear();
  assert.deepEqual(timer.sample(),{supported:false,n:0,meanMs:null});
});
