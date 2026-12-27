// Civil hours of light, including both transitions, centred on 13:00.
// This one envelope serves the authoritative clock, residents and previews.
export const DEFAULT_DAYLIGHT_HOURS=18;
export const DEFAULT_TWILIGHT_HOURS=1;
export function validateDaylight({daylightHours=DEFAULT_DAYLIGHT_HOURS,twilightHours=DEFAULT_TWILIGHT_HOURS}){
  if(!Number.isFinite(daylightHours)||daylightHours<6||daylightHours>22||!Number.isInteger(daylightHours*2))
    throw Error('Daylight must be 6–22 hours in half-hour steps');
  if(!Number.isFinite(twilightHours)||twilightHours<.25||twilightHours>2||!Number.isInteger(twilightHours*4))
    throw Error('Sunrise and sunset must each be 0.25–2 hours in 15-minute steps');
  return {daylightHours,twilightHours};
}

// Callers validate settings on input, outside the render and decision loops.
export function daylightAt(hour,{daylightHours=DEFAULT_DAYLIGHT_HOURS,twilightHours=DEFAULT_TWILIGHT_HOURS}={}){
  if(hour<0||hour>=24)hour=((hour%24)+24)%24;
  const sunrise=13-daylightHours/2,sunset=13+daylightHours/2;
  const phase=hour<sunrise||hour>=sunset?'night':hour<sunrise+twilightHours?'sunrise':
    hour>=sunset-twilightHours?'sunset':'day';
  const progress=Math.min(1,Math.max(0,(hour-sunrise)/daylightHours));
  const t=Math.max(0,Math.min(1,Math.min(hour-sunrise,sunset-hour)/twilightHours));
  const daylight=t*t*(3-2*t);
  // A low sun leaves less usable indoor light even before sunset. Residents
  // compare this estimate with their own threshold at activity decisions.
  const ambient=daylight*(.36+.64*Math.sin(Math.PI*progress));
  return {hour,phase,daylight,ambient,progress,sunrise,sunset,daylightHours,twilightHours};
}
