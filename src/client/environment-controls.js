// Local preferences only. A single switch preserves the four slider positions
// when comparing the original and enhanced views from the same camera.
export const ENVIRONMENT_DEFAULTS=Object.freeze({enabled:true,weathering:.75,contact:.8,haze:.35,clouds:.4});
const ids={weathering:'groundWeathering',contact:'contactShading',haze:'distanceHaze',clouds:'cloudCover'};
const key='aisland.environment';
export function makeEnvironmentControls(apply,$=id=>document.getElementById(id),storage=()=>localStorage){
  const enabled=$('environmentEnabled'),settings={...ENVIRONMENT_DEFAULTS};
  function refresh(){
    enabled.checked=settings.enabled;
    for(const [name,id] of Object.entries(ids)){
      const input=$(id),value=Math.round(settings[name]*100);
      input.valueAsNumber=value;input.disabled=!settings.enabled;
      const label=value===0?'Off':value+'%';
      input.setAttribute('aria-valuetext',label);$(id+'Value').value=label;
    }
  }
  function save(){
    try{storage().setItem(key,JSON.stringify(settings));}catch{}
  }
  function update(){
    const {weathering,contact,haze,clouds}=settings;
    apply(settings.enabled?{weathering,contact,haze,clouds}:{weathering:0,contact:0,haze:0,clouds:0});
  }
  try{
    const saved=JSON.parse(storage().getItem(key));
    if(typeof saved?.enabled==='boolean')settings.enabled=saved.enabled;
    for(const name of Object.keys(ids)){
      const value=saved?.[name];
      if(Number.isFinite(value)&&value>=0&&value<=1)settings[name]=Math.round(value*100)/100;
    }
  }catch{}
  refresh();
  for(const [name,id] of Object.entries(ids)){
    const input=$(id);
    input.oninput=()=>{
      const value=input.valueAsNumber/100;
      if(!Number.isFinite(value)||value===settings[name])return;
      settings[name]=value;refresh();update();
    };
    input.onchange=()=>{input.oninput();save();};
  }
  enabled.onchange=()=>{settings.enabled=enabled.checked;refresh();update();save();};
  $('environmentDefaults').onclick=()=>{Object.assign(settings,ENVIRONMENT_DEFAULTS);refresh();update();save();};
  return {settings,update};
}
