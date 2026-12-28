import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBuildingControls} from '../src/client/building-controls.js';
import {MAX_TEST_HOMES,MAX_TEST_SMALL_APARTMENTS,MAX_TEST_MEDIUM_APARTMENTS,MAX_TEST_SHOPS,MAX_TEST_MEDIUM_SHOPS,SMALL_HOUSES,MEDIUM_HOUSES} from '../src/shared/buildings.js';

function controls(){
  function input(id){
    return {id,value:'0',min:'0',step:'1',get valueAsNumber(){return Number(this.value);},
      setCustomValidity(v){this.error=v;},get validity(){return {valid:!this.error&&this.value!==''&&Number.isInteger(this.valueAsNumber)&&this.valueAsNumber>=0&&this.valueAsNumber<=this.max};}};
  }
  const picker={ownerDocument:{createElement:()=>({})},options:[],append(option){this.options.push(option);}};
  const elements={homeStyle:picker,shopStyle:{...picker,options:[]},buildingControls:{},bedCapacity:{},
    mediumHomes:input('mediumHomes'),mediumHomesValue:input('mediumHomesValue'),
    mediumApartments:input('mediumApartments'),mediumApartmentsValue:input('mediumApartmentsValue'),
    smallApartments:input('smallApartments'),smallApartmentsValue:input('smallApartmentsValue'),
    mediumShops:input('mediumShops'),mediumShopsValue:input('mediumShopsValue'),
    homes:input('homes'),shops:input('shops'),homesValue:input('homesValue'),shopsValue:input('shopsValue')};
  const ui=makeBuildingControls(id=>elements[id],()=>ui.update(true));
  return {ui,...elements};
}
test('building sliders and exact counts stay in sync and show bed capacity before reset',()=>{
  const {ui,buildingControls,bedCapacity,homes,mediumHomes,shops,homesValue,mediumHomesValue,shopsValue,mediumShops,mediumShopsValue}=controls();
  ui.install({},[]);ui.update(false);
  assert.ok(buildingControls.hidden&&[homes,mediumHomes,shops,homesValue,mediumHomesValue,shopsValue,mediumShops,mediumShopsValue].every(x=>x.disabled));
  ui.update(true);
  assert.ok(!buildingControls.hidden&&[homes,mediumHomes,shops,homesValue,mediumHomesValue,shopsValue,mediumShops,mediumShopsValue].every(x=>!x.disabled));
  assert.equal(Number(homes.max),MAX_TEST_HOMES);assert.equal(Number(shopsValue.max),MAX_TEST_SHOPS);
  homes.value='123';homes.oninput();
  assert.equal(homesValue.value,'123');assert.match(bedCapacity.textContent,/^369 bed spaces/);
  shopsValue.value='57';shopsValue.oninput();
  assert.equal(shops.value,'57');
  assert.equal(Number(mediumShops.max),MAX_TEST_MEDIUM_SHOPS);
  mediumShopsValue.value='13';mediumShopsValue.oninput();assert.equal(mediumShops.value,'13');
  mediumShops.value='9';mediumShops.oninput();assert.equal(mediumShopsValue.value,'9');
  homesValue.value='';homesValue.oninput();
  assert.equal(homes.value,'123');assert.equal(bedCapacity.textContent,'');
  homesValue.value='17';homesValue.oninput();
  assert.equal(homes.value,'17');assert.match(bedCapacity.textContent,/^51 bed spaces/);
  ui.install({homes:3,shops:0},[]);ui.update(true);
  assert.equal(shopsValue.value,'0');assert.equal(homes.value,'3');assert.match(bedCapacity.textContent,/^9 bed spaces/);
});
test('the home picker follows generated counts, keeps available selections and skips missing designs',()=>{
  const {ui,homeStyle}=controls();
  assert.deepEqual(homeStyle.options.map(o=>o.textContent),['Cedar','Sage','Clay','Twin Gables','Juniper','Canyon','Driftwood','Tern','The Kiln','The Cove','Solana','The Beacon']);
  const homes=[2,2,3].map(i=>({recipe:SMALL_HOUSES[i].id}));
  assert.deepEqual(ui.install({homes:3},homes),[['Cedar',0],['Sage',0],['Clay',2],['Twin Gables',1],['Juniper',0],['Canyon',0],['Driftwood',0],['Tern',0],['The Kiln',0],['The Cove',0],['Solana',0],['The Beacon',0]]);
  assert.deepEqual(homeStyle.options.map(o=>o.disabled),[true,true,false,false,true,true,true,true,true,true,true,true]);
  assert.equal(homeStyle.value,SMALL_HOUSES[2].id);
  homeStyle.value=SMALL_HOUSES[3].id;ui.install({homes:3},homes);
  assert.equal(homeStyle.value,SMALL_HOUSES[3].id);
  ui.install({mediumHomes:1},[{recipe:MEDIUM_HOUSES[1].id}]);
  assert.equal(homeStyle.value,MEDIUM_HOUSES[1].id);
  const counts=ui.install({mediumHomes:2},[{recipe:'tern-v1'},{recipe:'tern-v1'}]);
  assert.equal(homeStyle.value,'tern-v1');
  assert.equal(homeStyle.options.find(o=>o.value==='tern-v1').textContent,'Tern (2)');
  assert.equal(new Map(counts).get('Tern'),2);
  ui.install({homes:0},[]);assert.equal(homeStyle.value,'');
  assert.ok(homeStyle.options.every(o=>o.disabled));
});
test('medium house controls use a combined limit and clear stale errors after correction or reset',()=>{
  const {ui,homes,mediumHomes,mediumHomesValue,bedCapacity}=controls();
  ui.install({homes:4,mediumHomes:4},[]);ui.update(true);
  assert.equal(mediumHomesValue.value,'4');assert.match(bedCapacity.textContent,/^28–36 bed spaces/);
  mediumHomes.value='497';mediumHomes.oninput();
  assert.equal(mediumHomesValue.value,'497');assert.ok(!mediumHomesValue.validity.valid);
  assert.match(bedCapacity.textContent,/Reduce.*by 1/);
  mediumHomesValue.value='496';mediumHomesValue.oninput();
  assert.equal(mediumHomes.value,'496');assert.ok(mediumHomesValue.validity.valid);
  homes.value='5';homes.oninput();assert.ok(!mediumHomesValue.validity.valid);
  ui.install({homes:20},[]);ui.update(true);
  assert.equal(mediumHomesValue.value,'0');assert.ok(mediumHomesValue.validity.valid);
});

test('next home visits only the selected design, wraps and resets on a new selection',()=>{
  const {ui,homeStyle}=controls();
  const homes=[8,2,4,1].map((x,i)=>({origin:{x,z:0},recipe:SMALL_HOUSES[i===3?1:0].id}));
  ui.install({homes:4},homes);
  ui.selectDesign(homes);
  assert.deepEqual(ui.current(),{home:homes[1],index:0,count:3});
  assert.equal(ui.next().home,homes[2]);
  assert.equal(ui.next().home,homes[0]);
  assert.equal(ui.next().home,homes[1]);
  homeStyle.value=SMALL_HOUSES[1].id;
  ui.selectDesign(homes);
  assert.deepEqual(ui.next(),{home:homes[3],index:0,count:1});
  ui.selectDesign([]);
  assert.deepEqual(ui.next(),{home:undefined,index:0,count:0});
});

test('shop design picker follows all shop counts and drops an unavailable selection',()=>{
  const {ui,shopStyle}=controls(),bakery={recipe:'bakery-v1'},willow={recipe:'willow-foods-v1'};
  assert.deepEqual(ui.installShops([willow,bakery,willow]),[['Bakery',1],['Willow Foods',2],['Roast King',0],['Quick Mart',0],['Maple Table',0],['Burger World',0],['Fuel Box',0]]);
  assert.equal(shopStyle.value,bakery.recipe);
  shopStyle.value=willow.recipe;
  ui.installShops([bakery]);
  assert.equal(shopStyle.value,bakery.recipe);
  assert.equal(shopStyle.options[1].disabled,true);
  ui.installShops([]);assert.equal(shopStyle.value,'');
});

test('small apartments count buildings separately, with six to eight bed spaces each and a home design view',()=>{
  const {ui,smallApartments:range,smallApartmentsValue:input,bedCapacity,homeStyle}=controls();
  ui.install({},[]);ui.update(false);
  assert.ok(range.disabled&&input.disabled);
  ui.update(true);
  assert.ok(!range.disabled&&!input.disabled);
  assert.equal(+range.max,MAX_TEST_SMALL_APARTMENTS);
  assert.equal(+input.max,MAX_TEST_SMALL_APARTMENTS);
  range.value='1';range.oninput();assert.equal(input.value,'1');
  assert.match(bedCapacity.textContent,/^6–8 bed spaces .*1 apartment building$/);
  input.value='3';input.oninput();assert.equal(range.value,'3');
  assert.match(bedCapacity.textContent,/^18–24 bed spaces/);
  input.value='101';input.oninput();assert.equal(bedCapacity.textContent,'');
  const b={recipe:'kiln-v1',origin:{x:0,z:0}};
  const rows=ui.install({smallApartments:1},[b]);ui.update(true);ui.selectDesign([b]);
  assert.equal(homeStyle.value,b.recipe);assert.equal(ui.current().home,b);
  assert.equal(new Map(rows).get('The Kiln'),1);
  assert.equal(input.value,'1');assert.equal(range.value,'1');
  ui.install({smallApartments:1,homes:500},[b]);ui.update(true);
  assert.equal(bedCapacity.textContent.split(' bed')[0],(1506).toLocaleString()+'–'+(1508).toLocaleString());
  ui.install({},[]);ui.update(true);
  assert.equal(range.value,'0');assert.equal(input.value,'0');
  assert.match(bedCapacity.textContent,/^0 bed spaces/);
});

test('medium apartment controls count buildings separately and include both towers in bed estimates',()=>{
  const {ui,mediumApartments:range,mediumApartmentsValue:input,bedCapacity,homeStyle}=controls();
  const b={recipe:'beacon-v1',origin:{x:0,z:0}};
  const rows=ui.install({mediumApartments:1},[b]);
  ui.update(false);
  assert.ok(range.disabled&&input.disabled);
  ui.update(true);
  assert.equal(+range.max,MAX_TEST_MEDIUM_APARTMENTS);
  assert.equal(+input.max,MAX_TEST_MEDIUM_APARTMENTS);
  assert.equal(range.value,'1');assert.equal(input.value,'1');
  assert.equal(new Map(rows).get('The Beacon'),1);
  assert.equal(homeStyle.value,b.recipe);
  assert.match(bedCapacity.textContent,/^14–16 bed spaces .*1 apartment building$/);
  range.value='2';range.oninput();
  assert.equal(input.value,'2');
  input.value='3';input.oninput();assert.equal(range.value,'3');
  assert.match(bedCapacity.textContent,/^42–48 bed spaces/);
  input.value='51';input.oninput();assert.equal(bedCapacity.textContent,'');
  ui.install({smallApartments:1,mediumApartments:1},[]);ui.update(true);
  assert.match(bedCapacity.textContent,/^20–24 bed spaces .*2 apartment buildings$/);
  ui.install({},[]);ui.update(true);
  assert.equal(range.value,'0');assert.equal(input.value,'0');
});
