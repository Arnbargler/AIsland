// Opt-in read-only diagnostics. One outstanding request, two samples/s at
// most, bounded history and no inspector traffic while closed/hidden.
const $=id=>document.getElementById(id);
const reasons={pedestrian:'Pedestrian priority',conflict:'Conflicting turn',exit:'Exit blocked',leader:'Vehicle ahead','vehicle-clearance':'Vehicle clearance','pedestrian-clearance':'Pedestrian clearance'};
const details={'crossing-request':'Pedestrian requested entry','crossing-occupied':'Pedestrian on crossing','conflicting-turn':'Conflicting turn reserved','exit-occupied':'Exit lane occupied','exit-reserved':'Exit lane reserved','exit-too-short':'Exit too short','following-gap':'Following gap','swept-body':'Swept footprint blocked','pedestrian-egress':'Waiting for pedestrian to clear reserved crossing','unmarked-road-ahead':'Pedestrian on road ahead','pedestrian-ahead':'Pedestrian ahead'};
const reason=r=>reasons[r]??'—',seconds=n=>Number.isFinite(n)?n.toFixed(2)+' s':'—',label=v=>(v.type==='bus'?'Bus':'Car')+' #'+(v.id-0x80000000);
export function createTrafficInspector({send,view,focus,revision,metadata,changed,closeSettings}){
  const panel=$('inspectorPanel'),button=$('inspectorButton');
  let available=false,selected=0,serial=0,pending=null,lastSent=-Infinity,last=null,history=[];
  function rows(id,entries){
    const dl=$(id);dl.replaceChildren();
    for(const [k,v] of entries){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=String(v);dl.append(dt,dd);}
  }
  function showList(id,entries,peak=false){
    const el=$(id);el.className='inspector-list';el.replaceChildren();
    if(!entries.length){const p=document.createElement('p');p.className='muted';p.textContent='None';el.append(p);return;}
    for(const v of entries){
      const b=document.createElement('button'),strong=document.createElement('strong'),span=document.createElement('span');
      b.type='button';b.setAttribute('aria-pressed',String(selected===v.id));strong.textContent=label(v);
      const why=peak?v.peakReason:v.reason;span.textContent=(peak?seconds(v.peakSeconds):seconds(v.waitSeconds))+(why?' · '+reason(why):'');
      b.append(strong,span);b.onclick=()=>select(v.id);el.append(b);
    }
  }
  function show(data){
    $('inspectorStatus').textContent='Server tick '+data.tick.toLocaleString()+' · '+data.total+' vehicles';
    $('inspectorWaitingTitle').textContent='Longest current waits ('+data.waitingCount+')';
    showList('inspectorWaiting',data.waiting);showList('inspectorLongest',data.longest,true);
    const v=data.selected;$('inspectorDetail').hidden=!v||v.id!==selected;
    $('inspectorFocus').disabled=!selected||!view()?.pose(selected);
    if(!v||v.id!==selected)return;
    $('inspectorSelected').textContent=label(v)+' · '+(v.speed<.05?'Stopped':'Moving');
    const b=v.blocker,block=b?[[ 'Blocking reason',details[b.detail]??reason(v.reason)],['Blocking '+b.kind,b.id||'—'],['Block location',b.at||'—'],...(b.heldByVehicle?[['Crossing held by vehicle',b.heldByVehicle]]:[])]:[];
    rows('inspectorFields',[
      ['ID',v.id],['Speed',(v.speed*3.6).toFixed(1)+' km/h'],['Phase',v.phase],
      ['Current wait',seconds(v.waitSeconds)],['Request age',seconds(v.requestSeconds)],['Reason',reason(v.reason)],
      ...block,['Driving lane',v.lane],...(v.segment?[['Current segment',v.segment+' · '+v.segmentKind],['Lane station / length',v.laneStation.toFixed(1)+' / '+v.laneLength.toFixed(1)+' m']]:[]),['Junction ahead',v.junction??'None (loop)'],['Turn',v.turn??'—'],['Exit lane',v.exitLane??'—'],['To hold point',v.remainingToStop===null?'—':v.remainingToStop.toFixed(2)+' m'],
      ['Reserved crossings',v.reservedCrossings.join(', ')||'None']]);
    rows('inspectorReasons',[...Object.entries(v.waitReasons).filter(([,n])=>n>0).map(([r,n])=>[reason(r),seconds(n)]),['Of pedestrian priority: entry requests',seconds(v.pedestrianRequestSeconds)],['Blocker changes',v.blockerChanges]]);
    const p=v.longestCompleted;rows('inspectorPeak',p?[['Duration',seconds(p.seconds)],['Ended at tick',p.endTick],['Junction ahead',p.junction],['Blocker changes',p.blockerChanges],['Of pedestrian priority: entry requests',seconds(p.pedestrianRequestSeconds)],...Object.entries(p.reasons).filter(([,n])=>n>0).map(([r,n])=>[reason(r),seconds(n)])]:[['Duration','None completed']]);
    showList('inspectorChain',data.chain);
    if(data.cycle||data.chainTruncated){const p=document.createElement('p');p.className='muted';p.textContent=data.cycle?'Cycle in sampled blocker links — not proof of a persistent deadlock.':'Chain truncated at 12 links.';$('inspectorChain').append(p);}
  }
  function clearData(){
    pending=null;last=null;history=[];selected=0;view()?.select(0);changed();
    $('inspectorId').value='';$('inspectorDetail').hidden=true;$('inspectorFocus').disabled=true;$('inspectorExport').disabled=true;
    $('inspectorWaitingTitle').textContent='Longest current waits';showList('inspectorWaiting',[]);showList('inspectorLongest',[]);
  }
  function open(){
    if(!available)return;closeSettings();panel.hidden=false;button.setAttribute('aria-expanded','true');$('inspectorStatus').textContent='Requesting vehicle data…';poll();
  }
  function close(){panel.hidden=true;button.setAttribute('aria-expanded','false');view()?.select(0);changed();pending=null;}
  function toggle(){if(panel.hidden)open();else close();if(!panel.hidden&&selected){view()?.select(selected);changed();}}
  function select(id){
    if(!available)return;if(panel.hidden)open();
    selected=id;view()?.select(id);changed();$('inspectorId').value=id;
    $('inspectorDetail').hidden=true;$('inspectorFocus').disabled=!view()?.pose(id);$('inspectorStatus').textContent='Inspecting vehicle '+id+'…';poll();
  }
  function poll(){
    if(!available||panel.hidden||document.hidden)return;
    const now=performance.now();
    if(pending&&now-pending.at<17000)return;
    if(now-lastSent<500)return;
    const request=++serial,rev=revision();
    if(send({type:'inspect-traffic',revision:rev,vehicleId:selected,request})){
      pending={request,revision:rev,selected,at:now};lastSent=now;
    }
  }
  function receive(m){
    if(!pending||m.request!==pending.request||m.revision!==pending.revision||m.revision!==revision())return;
    const p=pending;pending=null;if(panel.hidden)return;
    if(!m.ok){$('inspectorStatus').textContent=m.error||'Inspector unavailable';return;}
    if(m.inspection?.revision!==revision())return;
    last=m.inspection;history.push(last);if(history.length>120)history.shift();$('inspectorExport').disabled=false;
    // User may have selected a different vehicle while this request was in flight.
    if(p.selected===selected)show(last);
  }
  button.onclick=toggle;$('inspectorClose').onclick=close;
  $('inspectorFind').onsubmit=e=>{e.preventDefault();select(Number($('inspectorId').value));};
  $('inspectorFocus').onclick=()=>focus(selected);
  $('inspectorExport').onclick=()=>{
    if(!last)return;const blob=new Blob([JSON.stringify({schema:1,timestamp:new Date().toISOString(),...metadata(),inspection:last,samples:history},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='aisland-traffic-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  setInterval(poll,250);
  return {toggle,close,select,receive,reset(enabled){available=enabled;button.hidden=!enabled;clearData();if(!enabled)close();else if(!panel.hidden){$('inspectorStatus').textContent='World changed; select a vehicle.';poll();}},disconnect(){clearData();$('inspectorStatus').textContent='Disconnected';},get visible(){return !panel.hidden;}};
}
