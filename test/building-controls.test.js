import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBuildingControls} from '../src/client/building-controls.js';
import {MAX_TEST_HOMES,MAX_TEST_SHOPS,SMALL_HOUSES} from '../src/shared/buildings.js';

function controls(){
  function input(id){
    return {id,value:'0',min:'0',step:'1',get valueAsNumber(){return Number(this.value);},
      get validity(){return {valid:this.value!==''&&Number.isInteger(this.valueAsNumber)&&this.valueAsNumber>=0&&this.valueAsNumber<=this.max};}};
  }
  const picker={ownerDocument:{createElement:()=>({})},options:[],append(option){this.options.push(option);}};
  const elements={homeStyle:picker,buildingControls:{},bedCapacity:{},
    homes:input('homes'),shops:input('shops'),homesValue:input('homesValue'),shopsValue:input('shopsValue')};
  const ui=makeBuildingControls(id=>elements[id],()=>ui.update(true));
  return {ui,...elements};
}
test('building sliders and exact counts stay in sync and show bed capacity before reset',()=>{
  const {ui,buildingControls,bedCapacity,homes,shops,homesValue,shopsValue}=controls();
  ui.install({},[]);ui.update(false);
  assert.ok(buildingControls.hidden&&[homes,shops,homesValue,shopsValue].every(x=>x.disabled));
  ui.update(true);
  assert.ok(!buildingControls.hidden&&[homes,shops,homesValue,shopsValue].every(x=>!x.disabled));
  assert.equal(Number(homes.max),MAX_TEST_HOMES);assert.equal(Number(shopsValue.max),MAX_TEST_SHOPS);
  homes.value='123';homes.oninput();
  assert.equal(homesValue.value,'123');assert.match(bedCapacity.textContent,/^369 bed spaces/);
  shopsValue.value='57';shopsValue.oninput();
  assert.equal(shops.value,'57');
  homesValue.value='';homesValue.oninput();
  assert.equal(homes.value,'123');assert.equal(bedCapacity.textContent,'');
  homesValue.value='17';homesValue.oninput();
  assert.equal(homes.value,'17');assert.match(bedCapacity.textContent,/^51 bed spaces/);
  ui.install({homes:3,shops:0},[]);ui.update(true);
  assert.equal(shopsValue.value,'0');assert.equal(homes.value,'3');assert.match(bedCapacity.textContent,/^9 bed spaces/);
});
test('the home picker follows generated counts, keeps available selections and skips missing designs',()=>{
  const {ui,homeStyle}=controls();
  assert.deepEqual(homeStyle.options.map(o=>o.textContent),['Cedar','Sage','Clay','Twin Gables']);
  const homes=[2,2,3].map(i=>({recipe:SMALL_HOUSES[i].id}));
  assert.deepEqual(ui.install({homes:3},homes),[['Cedar',0],['Sage',0],['Clay',2],['Twin Gables',1]]);
  assert.deepEqual(homeStyle.options.map(o=>o.disabled),[true,true,false,false]);
  assert.equal(homeStyle.value,SMALL_HOUSES[2].id);
  homeStyle.value=SMALL_HOUSES[3].id;ui.install({homes:3},homes);
  assert.equal(homeStyle.value,SMALL_HOUSES[3].id);
  ui.install({homes:0},[]);assert.equal(homeStyle.value,'');
  assert.ok(homeStyle.options.every(o=>o.disabled));
});
