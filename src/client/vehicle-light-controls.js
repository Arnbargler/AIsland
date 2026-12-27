// Browser-local preferences. Updating a slider changes the next frame, while
// saving only on change avoids synchronous storage writes during a drag.
export function makeVehicleLightControls($=id=>document.getElementById(id),storage=()=>localStorage){
  const key='aisland.vehicleLighting',mode=$('vehicleLighting');
  const range=$('headlightRange'),brightness=$('headlightBrightness');
  const obstruction=$('vehicleLightObstruction'),glow=$('headlightGlow');
  const settings={};
  function read(){
    settings.mode=mode.value;
    settings.range=range.valueAsNumber;
    settings.brightness=brightness.valueAsNumber/100;
    settings.obstruction=obstruction.checked;
    settings.glow=glow.checked;
    range.disabled=obstruction.disabled=mode.value!=='full';
    brightness.disabled=glow.disabled=mode.value==='off';
    for(const [control,label] of [[range,settings.range+' m'],[brightness,brightness.value+'%']]){
      $(control.id+'Value').value=label;
      control.setAttribute('aria-valuetext',label);
    }
  }
  function restoreSlider(control,value){
    if(Number.isFinite(value)&&value>=Number(control.min)&&value<=Number(control.max))
      control.valueAsNumber=Math.round(value/control.step)*control.step;
  }
  try{
    const saved=JSON.parse(storage().getItem(key));
    if(saved){
      if(['off','fixtures','full'].includes(saved.mode))mode.value=saved.mode;
      restoreSlider(range,saved.range);
      if(Number.isFinite(saved.brightness))restoreSlider(brightness,saved.brightness*100);
      if(typeof saved.obstruction==='boolean')obstruction.checked=saved.obstruction;
      if(typeof saved.glow==='boolean')glow.checked=saved.glow;
    }
  }catch{}
  read();
  range.oninput=brightness.oninput=read;
  for(const control of [mode,range,brightness,obstruction,glow])control.onchange=()=>{
    read();
    try{storage().setItem(key,JSON.stringify(settings));}catch{}
  };
  return {settings};
}
