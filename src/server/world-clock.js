// Integer civil time in 1/120-second units: exact at 30, 60 and 120 Hz.
// No wall clock or render cadence enters the simulation.
import {daylightAt,validateDaylight} from '../shared/daylight.js';
export const CLOCK_RATES=Object.freeze([1,6,12,24,60,120]);
export const DEFAULT_CLOCK_RATE=24;
export const CLOCK_EPOCH='1955-01-01';
const START=7*3600,UNITS=120,epoch=Date.parse(CLOCK_EPOCH+'T00:00:00Z');
export function validateClockRate(rate){
  if(!CLOCK_RATES.includes(rate))throw Error('Clock rate must be 1, 6, 12, 24, 60 or 120');
  return rate;
}
export class WorldClock{
  constructor(rate=DEFAULT_CLOCK_RATE,settings={}){this.setRate(rate,settings);this.units=0;}
  step(hz){this.units+=this.rate*UNITS/hz;}
  setRate(rate,{daylightHours=this.daylightHours,twilightHours=this.twilightHours}={}){
    // A rate-only command preserves both durations. Validate the complete
    // change before mutating anything, including the current clock speed.
    const schedule=validateDaylight({daylightHours,twilightHours});
    this.rate=validateClockRate(rate);
    Object.assign(this,schedule);
  }
  get elapsed(){return this.units/UNITS;}
  get second(){return Math.floor(this.elapsed);}
  get hour(){return ((START+this.elapsed)%86400)/3600;}
  snapshot(){
    const seconds=START+this.second,day=Math.floor(seconds/86400),s=seconds%86400;
    const date=new Date(epoch+day*86400000).toISOString().slice(0,10);
    const {hour,daylight,phase,daylightHours,twilightHours}=daylightAt(s/3600,this);
    return {date,day,weekday:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][(day+6)%7],
      time:[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(v=>String(v).padStart(2,'0')).join(':'),
      hour,night:phase==='night',phase,daylight,daylightHours,twilightHours,rate:this.rate,elapsedSeconds:this.elapsed};
  }
  digest(){return [this.units,this.rate,this.daylightHours,this.twilightHours];}
}
