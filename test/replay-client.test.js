import test from 'node:test';
import assert from 'node:assert/strict';
import {createReplayExport} from '../src/client/replay-export.js';

function setup(){
  const elements={},downloads=[],requests=[];
  const get=id=>elements[id]??={};
  const ids={resident:274,vehicle:0x80000003};
  const ui=createReplayExport({get,send:m=>requests.push(m),
    residentId:()=>ids.resident,vehicleId:()=>ids.vehicle,
    download:(file,data)=>downloads.push({file,data})});
  ui.reset(7);
  return {ui,ids,get,requests,downloads};
}

test('B, N and V capture the full replay with the focus selected at click time',()=>{
  const {ui,ids,get,requests,downloads}=setup();
  for(const [id,kind] of [['statsReplay',null],['residentReplay','resident'],['inspectorReplay','vehicle'],['residentReplay',null]]){
    const request=requests.length+1,focus=kind?{kind,id:ids[kind]}:null;
    get(id).onclick();
    assert.equal(get('statsReplay').disabled,true);
    get('statsReplay').onclick();
    assert.equal(requests.length,request);
    assert.deepEqual(requests.at(-1),{type:'export-replay',revision:7,request,focus});
    ids.resident=kind==='resident'?0:ids.resident;
    const replay={revision:7,tick:53,focus,events:[]};
    ui.receive({request,revision:7,ok:true,replay});
    assert.equal(downloads.at(-1).data,replay);
    assert.ok(downloads.at(-1).file.startsWith('aisland-replay-'+(focus?kind+'-'+focus.id:'world')+'-tick-53-'));
    assert.equal(get(id).disabled,false);
    assert.match(get(id+'Status').textContent,/download started/);
  }
});

test('reset, disconnect, rejected requests and stale replies cannot download a different incident',()=>{
  const {ui,get,requests,downloads}=setup();
  const button=get('statsReplay'),status=get('statsReplayStatus');
  button.onclick();
  const old={...requests.at(-1),ok:true,replay:{revision:7,tick:12,focus:null}};
  ui.reset();assert.ok(button.disabled);ui.reset(7);
  button.onclick();ui.receive(old);assert.ok(button.disabled);
  ui.reset(8);assert.match(status.textContent,/world changed/);
  button.onclick();
  ui.receive({...requests.at(-1),revision:7,ok:true,replay:old.replay});
  assert.ok(button.disabled);
  ui.receive({...requests.at(-1),ok:false,error:'Simulation busy'});
  assert.equal(status.textContent,'Simulation busy');
  assert.equal(button.disabled,false);
  assert.equal(downloads.length,0);
});
