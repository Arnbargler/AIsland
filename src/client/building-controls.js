// Counts are reset inputs. Keep them independent of the design picker,
// which inspects only the last authoritative world.
import {MAX_TEST_HOMES,MAX_TEST_SHOPS,SMALL_HOUSES} from '../shared/buildings.js';

export function makeBuildingControls($,onEdit){
  const picker=$('homeStyle'),ranges=[];
  const options=SMALL_HOUSES.map(design=>{
    const option=picker.ownerDocument.createElement('option');
    option.value=design.id;option.textContent=design.name;
    picker.append(option);
    return {design,option};
  });
  for(const [key,limit] of [['homes',MAX_TEST_HOMES],['shops',MAX_TEST_SHOPS]]){
    const range=$(key),number=$(key+'Value');
    range.max=number.max=String(limit);
    number.min=range.min;number.step=range.step;
    ranges.push({range,number});
    range.oninput=()=>{number.value=range.value;onEdit();};
    number.oninput=()=>{
      // Allow temporary empty/out-of-range text while typing. Form
      // validation prevents a reset until the number is valid again.
      if(number.validity.valid)range.value=number.value;
      onEdit();
    };
  }
  function update(streets){
    $('buildingControls').hidden=!streets;
    for(const {range,number} of ranges)number.disabled=range.disabled=!streets;
    const count=$('homes').valueAsNumber,beds=SMALL_HOUSES[0].beds;
    $('bedCapacity').textContent=$('homesValue').validity.valid?
      (count*beds).toLocaleString()+' bed spaces · '+beds+' per house':'';
  }
  function install(config,homes){
    for(const {range,number} of ranges)number.value=range.value=String(config[range.id]??0);
    const counts=new Map();
    for(const b of homes)counts.set(b.recipe,(counts.get(b.recipe)??0)+1);
    const rows=[];
    for(const {design,option} of options){
      const count=counts.get(design.id)??0;
      rows.push([design.name,count]);
      option.textContent=design.name+' ('+count+')';
      option.disabled=count===0;
    }
    if(!counts.has(picker.value))picker.value=options.find(({option})=>!option.disabled)?.design.id??'';
    return rows;
  }
  return {update,install};
}
