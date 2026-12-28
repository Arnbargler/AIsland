// Counts are reset inputs. Keep them independent of the design picker,
// which inspects only the last authoritative world.
import {MAX_TEST_HOMES,MAX_TEST_SMALL_APARTMENTS,MAX_TEST_MEDIUM_APARTMENTS,MAX_TEST_SHOPS,MAX_TEST_MEDIUM_SHOPS,SMALL_HOUSES,MEDIUM_HOUSES,SMALL_APARTMENTS,MEDIUM_APARTMENTS,SMALL_SHOPS,MEDIUM_SHOPS} from '../shared/buildings.js';

function makePicker(picker,designs){
  const options=designs.map(design=>{
    const option=picker.ownerDocument.createElement('option');
    option.value=design.id;option.textContent=design.name;
    picker.append(option);
    return {design,option};
  });
  return buildings=>{
    const counts=new Map();
    for(const b of buildings)counts.set(b.recipe,(counts.get(b.recipe)??0)+1);
    const rows=[];
    for(const {design,option} of options){
      const count=counts.get(design.id)??0;
      rows.push([design.name,count]);
      option.textContent=design.name+' ('+count+')';
      option.disabled=count===0;
    }
    if(!counts.has(picker.value))picker.value=options.find(({option})=>!option.disabled)?.design.id??'';
    return rows;
  };
}

export function makeBuildingControls($,onEdit){
  const picker=$('homeStyle'),ranges=[];
  let instances=[],index=0;
  // Look at real placements without changing the seed or repainting a
  // house locally. Start with the home nearest the centre as before.
  function selectDesign(homes){
    instances=homes.filter(h=>h.recipe===picker.value).sort((a,b)=>
      Math.hypot(a.origin.x,a.origin.z)-Math.hypot(b.origin.x,b.origin.z));
    index=0;
  }
  function current(){return {home:instances[index],index,count:instances.length};}
  function next(){
    if(instances.length)index=(index+1)%instances.length;
    return current();
  }
  const homeOptions=makePicker(picker,[...SMALL_HOUSES,...MEDIUM_HOUSES,...SMALL_APARTMENTS,...MEDIUM_APARTMENTS]);
  const installShops=makePicker($('shopStyle'),[...SMALL_SHOPS,...MEDIUM_SHOPS]);
  for(const [key,limit] of [['homes',MAX_TEST_HOMES],['mediumHomes',MAX_TEST_HOMES],['smallApartments',MAX_TEST_SMALL_APARTMENTS],['mediumApartments',MAX_TEST_MEDIUM_APARTMENTS],['shops',MAX_TEST_SHOPS],['mediumShops',MAX_TEST_MEDIUM_SHOPS]]){
    const range=$(key),number=$(key+'Value');
    range.max=number.max=String(limit);
    number.min=range.min;number.step=range.step;
    ranges.push({range,number});
    range.oninput=()=>{number.value=range.value;onEdit();};
    number.oninput=()=>{
      // Allow temporary empty/out-of-range text while typing. Form
      // validation prevents a reset until the number is valid again.
      number.setCustomValidity('');
      if(number.validity.valid)range.value=number.value;
      onEdit();
    };
  }
  function update(streets){
    $('buildingControls').hidden=!streets;
    for(const {range,number} of ranges)number.disabled=range.disabled=!streets;
    const small=$('homesValue'),medium=$('mediumHomesValue'),apartments=$('smallApartmentsValue'),towers=$('mediumApartmentsValue'),capacity=$('bedCapacity');
    medium.setCustomValidity('');
    if(!small.validity.valid||!medium.validity.valid||!apartments.validity.valid||!towers.validity.valid){capacity.textContent='';return;}
    const count=small.valueAsNumber+medium.valueAsNumber;
    if(count>MAX_TEST_HOMES){
      capacity.textContent='Reduce the combined house count by '+(count-MAX_TEST_HOMES)+'.';
      medium.setCustomValidity(capacity.textContent);
      return;
    }
    // The exact design mix depends on the seed and available lot widths.
    // Show physical capacity bounds until the server supplies actual counts in B.
    let min=0,max=0;
    for(const [input,designs] of [[small,SMALL_HOUSES],[medium,MEDIUM_HOUSES],[apartments,SMALL_APARTMENTS],[towers,MEDIUM_APARTMENTS]]){
      const beds=designs.map(d=>d.beds);
      min+=input.valueAsNumber*Math.min(...beds);
      max+=input.valueAsNumber*Math.max(...beds);
    }
    const blocks=apartments.valueAsNumber+towers.valueAsNumber;
    capacity.textContent=min.toLocaleString()+(max>min?'–'+max.toLocaleString():'')+' bed spaces · '+count+' / '+MAX_TEST_HOMES+' houses'+
      (blocks?' · '+blocks+' apartment building'+(blocks===1?'':'s'):'');
  }
  function install(config,homes){
    for(const {range,number} of ranges)number.value=range.value=String(config[range.id]??0);
    return homeOptions(homes);
  }
  return {update,install,installShops,selectDesign,current,next};
}
