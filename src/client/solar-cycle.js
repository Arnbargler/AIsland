import {daylightAt} from '../shared/daylight.js';

const clamp=x=>Math.max(0,Math.min(1,x));
function smooth(lo,hi,x){
  const t=clamp((x-lo)/(hi-lo));
  return t*t*(3-2*t);
}

// The owner sends civil time about once a second. Continue that motion
// between samples, ease small timing corrections, and stop when disconnected.
// This is only a rendering estimate. All actions use the actual server clock.
export function makeSkyClock(){
  let hour=7,rate=0,start=0,correction=0;
  function read(now){
    const dt=Math.max(0,Math.min(1.5,(now-start)/1000));
    return (hour+dt*rate/3600+correction*(1-smooth(0,.8,dt))+24)%24;
  }
  function sync(clock,now,reset=false){
    const delta=(read(now)-clock.hour+36)%24-12;
    correction=!reset&&rate===clock.rate&&Math.abs(delta)<Math.max(1,rate*.5)/3600?delta:0;
    hour=clock.hour;rate=clock.rate;start=now;
  }
  return {read,sync};
}

export function timeLabel(hour){
  const minutes=Math.floor(hour*60+1e-7);
  return String(Math.floor(minutes/60)%24).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}

// East is +X. The sun rises a quarter of the way through dawn and
// disappears before the last western glow has faded. At transit it is
// 60 degrees above the southern horizon, so the shadow basis stays defined.
export function solarAt(hour,settings,moving=true){
  const d=daylightAt(hour,settings);
  const margin=d.twilightHours*.25;
  const angle=Math.PI*(d.progress*d.daylightHours-margin)/(d.daylightHours-2*margin);
  const elevation=Math.sin(angle)*Math.cos(Math.PI/6);
  const x=moving?Math.cos(angle):1/Math.sqrt(6);
  const y=moving?elevation:2/Math.sqrt(6);
  const z=moving?Math.sin(angle)*.5:1/Math.sqrt(6);
  const warm=(1-smooth(.03,.46,elevation))*smooth(0,.45,d.daylight);
  const direct=d.daylight*smooth(0,.085,elevation)*(.68+.32*smooth(.1,.62,elevation));
  const stars=1-smooth(.02,.56,d.daylight);
  return {...d,moving,x,y,z,warm,direct,stars,darkness:1-d.daylight};
}

// Only the clock controls below the server divider submit changes. The
// local slider, four shortcuts and moving-sun toggle never send a command.
export function makeSolarControls(){
  const $=id=>document.getElementById(id);
  const timer=makeSkyClock(),preview=$('timePreview'),follow=$('followClock'),moving=$('movingSun');
  const rate=$('clockRate'),duration=$('daylightHours'),twilight=$('twilightHours');
  const storageKey='aisland.movingSun';
  try{moving.checked=localStorage.getItem(storageKey)!=='false';}catch{}
  moving.onchange=()=>{try{localStorage.setItem(storageKey,String(moving.checked));}catch{}};
  let live={},state=solarAt(7),lastMinute=-1,lastPhase='',lastFollow=null;
  const settings=()=>({daylightHours:duration.valueAsNumber,twilightHours:twilight.valueAsNumber});
  function describe(){
    const {sunrise,sunset,daylightHours,twilightHours}=daylightAt(13,settings());
    const minutes=h=>Number((h*60/Number(rate.value)).toFixed(2));
    const day=daylightHours+' h',fade=twilightHours+' h each';
    $('daylightValue').value=day;$('twilightValue').value=fade;
    duration.setAttribute('aria-valuetext',day);twilight.setAttribute('aria-valuetext',fade);
    $('clockSummary').textContent='Daylight '+timeLabel(sunrise)+'–'+timeLabel(sunset)+' includes both transitions.\n'+
      minutes(daylightHours)+' min day · '+minutes(24-daylightHours)+' min night in real time.';
  }
  duration.oninput=twilight.oninput=rate.onchange=()=>{
    describe();
    $('clockStatus').textContent='Apply to update the running world.';
  };
  describe();
  function sync(clock,now,reset){
    timer.sync(clock,now,reset);
    if(reset||clock.rate!==live.rate||clock.daylightHours!==live.daylightHours||clock.twilightHours!==live.twilightHours){
      rate.value=String(clock.rate);
      const d=daylightAt(clock.hour,clock);
      duration.value=d.daylightHours;twilight.value=d.twilightHours;describe();
    }
    live=clock;
  }
  function sample(now){
    const hour=follow.checked?timer.read(now):preview.valueAsNumber/60;
    state=solarAt(hour,live,moving.checked);
    const minute=Math.floor(state.hour*60+1e-7);
    if(lastMinute!==minute||lastPhase!==state.phase||lastFollow!==follow.checked){
      if(follow.checked)preview.value=minute;
      const value=timeLabel(minute/60)+' · '+state.phase;
      $('previewValue').value=value;preview.setAttribute('aria-valuetext',value);
      $('skyPreviewBadge').hidden=follow.checked;
      if(!follow.checked)$('skyPreviewBadge').textContent='Sky preview · '+timeLabel(minute/60);
      lastMinute=minute;lastPhase=state.phase;lastFollow=follow.checked;
    }
    return state;
  }
  preview.oninput=()=>{follow.checked=false;sample(performance.now());};
  follow.onchange=()=>sample(performance.now());
  for(const button of document.querySelectorAll('[data-phase]'))button.onclick=()=>{
    const {sunrise,sunset,twilightHours}=daylightAt(13,live);
    const hour={sunrise:sunrise+twilightHours*.58,day:12,sunset:sunset-twilightHours*.58,night:0}[button.dataset.phase];
    preview.value=Math.round(hour*60);preview.oninput();
  };
  function stats(){
    const {hour,phase,daylight,stars,x,y,z,daylightHours,twilightHours,moving}=state;
    return {hour,phase,daylight,stars,daylightHours,twilightHours,movingSun:moving,followClock:follow.checked,sunDirection:[x,y,z]};
  }
  return {settings,sample,sync,stats};
}
