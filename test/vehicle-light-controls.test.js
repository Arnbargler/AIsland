import test from 'node:test';
import assert from 'node:assert/strict';
import {makeVehicleLightControls} from '../src/client/vehicle-light-controls.js';

const defaults={mode:'full',range:30,brightness:1,obstruction:true,glow:true};
function setup(storage){
  function slider(id,min,max,step,valueAsNumber){
    return {id,min,max,step,valueAsNumber,get value(){return String(this.valueAsNumber);},
      setAttribute(name,value){this[name]=value;}};
  }
  const elements={
    vehicleLighting:{value:'full'},headlightRange:slider('headlightRange',10,50,1,30),
    headlightBrightness:slider('headlightBrightness',25,200,5,100),
    vehicleLightObstruction:{checked:true},headlightGlow:{checked:true},
    headlightRangeValue:{},headlightBrightnessValue:{}
  };
  const {settings}=makeVehicleLightControls(id=>elements[id],storage);
  return {settings,...elements};
}

test('vehicle lighting responds while dragging, persists on change and remembers disabled controls',()=>{
  const data=new Map(),store=()=>({getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)});
  const ui=setup(store),s=ui.settings;
  assert.deepEqual(s,defaults);
  ui.headlightRange.valueAsNumber=46;ui.headlightRange.oninput();
  assert.equal(s.range,46);assert.equal(ui.headlightRangeValue.value,'46 m');
  assert.equal(data.size,0);
  ui.headlightRange.onchange();
  ui.headlightBrightness.valueAsNumber=135;ui.headlightBrightness.oninput();
  assert.equal(s.brightness,1.35);assert.equal(ui.headlightBrightness['aria-valuetext'],'135%');
  ui.headlightBrightness.onchange();
  ui.vehicleLightObstruction.checked=false;ui.vehicleLightObstruction.onchange();
  ui.headlightGlow.checked=false;ui.headlightGlow.onchange();
  ui.vehicleLighting.value='fixtures';ui.vehicleLighting.onchange();
  assert.ok(ui.headlightRange.disabled&&ui.vehicleLightObstruction.disabled);
  assert.ok(!ui.headlightGlow.disabled&&!ui.headlightBrightness.disabled);
  const loaded=setup(store);
  assert.deepEqual(loaded.settings,{mode:'fixtures',range:46,brightness:1.35,obstruction:false,glow:false});
  loaded.vehicleLighting.value='off';loaded.vehicleLighting.onchange();
  assert.ok(loaded.headlightGlow.disabled&&loaded.headlightBrightness.disabled);
  loaded.vehicleLighting.value='full';loaded.vehicleLighting.onchange();
  assert.deepEqual(loaded.settings,{...s,mode:'full'});
  assert.equal(loaded.headlightRange.disabled,false);
});

test('blocked storage and invalid local data cannot disable vehicle lighting controls',()=>{
  for(const storage of [
    ()=>{throw Error('storage unavailable');},
    ()=>({getItem:()=>'{'}),
    ()=>({getItem:()=>JSON.stringify({mode:'other',range:51,brightness:'1.5',glow:0,obstruction:null})})
  ]){
    const ui=setup(storage);
    assert.deepEqual(ui.settings,defaults);
    ui.vehicleLighting.value='off';ui.vehicleLighting.onchange();
    assert.equal(ui.settings.mode,'off');
  }
});
