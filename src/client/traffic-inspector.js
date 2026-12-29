// Opt-in read-only diagnostics. One outstanding request, two samples/s at
// most, bounded history and no inspector traffic while closed/hidden.
const $=id=>document.getElementById(id);
const reasons={pedestrian:'Pedestrian priority',conflict:'Conflicting turn',exit:'Exit blocked',leader:'Vehicle ahead','vehicle-clearance':'Vehicle clearance','pedestrian-clearance':'Pedestrian clearance'};
const details={'crossing-request':'Pedestrian requested entry','crossing-occupied':'Pedestrian on crossing','conflicting-turn':'Conflicting turn reserved','exit-occupied':'Exit lane occupied','exit-reserved':'Exit lane reserved','exit-too-short':'Exit too short','following-gap':'Following gap','swept-body':'Swept footprint blocked','pedestrian-egress':'Waiting for pedestrian to clear reserved crossing','unmarked-road-ahead':'Pedestrian on road ahead','pedestrian-ahead':'Pedestrian ahead','drive-through-crossing':'Pedestrian crossing drive-through','drive-through-merge':'Waiting to merge','drive-through-reserved':'Drive-through merge reserved'};
const reason=r=>reasons[r]??'—',seconds=n=>Number.isFinite(n)?n.toFixed(2)+' s':'—',label=v=>(v.type==='bus'?'Bus':'Car')+' #'+(v.id-0x80000000);
const CHAIN_PAGE=8,MAX_SAMPLES=120,MAX_HISTORY_CHARS=4*1024*1024;
const blockerText=b=>[details[b.detail]??b.detail,b.id?(b.kind==='vehicle'?'Vehicle #'+(b.id-0x80000000):'Sim #'+b.id):'',b.at,
  b.heldByVehicle?'Held by #'+(b.heldByVehicle-0x80000000):''].filter(Boolean).join(' · ');
const meters=n=>Number.isFinite(n)?n.toFixed(2):'—';
export function createTrafficInspector({send,view,focus,revision,metadata,changed,closeSettings}){
  const panel=$('inspectorPanel'),button=$('inspectorButton');
  let available=false,selected=0,serial=0,pending=null,lastSent=-Infinity,last=null,history=[],historyChars=0;
  let chainOffset=0,cycleSamples=new Map(),lastSampleAt=-Infinity;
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
      const why=peak?v.peakReason:v.reason;span.textContent=(v.viaExit?'Via blocked exit · ':'')+(peak?seconds(v.peakSeconds):seconds(v.waitSeconds))+(why?' · '+reason(why):'');
      b.append(strong,span);b.onclick=()=>select(v.id);el.append(b);
    }
  }
  function sampleCycles(cycles){
    const now=performance.now();
    // Same directed members in successive V samples, never a claim about
    // what happened between polls. The server fixes the start of each cycle.
    if(now-lastSampleAt>2000)cycleSamples.clear();
    cycleSamples=new Map(cycles.map(ids=>{
      const key=ids.join(',');
      return [key,(cycleSamples.get(key)??0)+1];
    }));
    lastSampleAt=now;
    return [...cycleSamples.values()];
  }
  function showFleet(data){
    const cycles=data.cycles??[],largest=cycles[0];
    $('inspectorStatus').textContent='Tick '+data.tick.toLocaleString()+' · '+data.waitingCount+'/'+data.total+' waiting · '+(data.alternateTurns??0)+' alternate turns'+(!largest?' · No wait cycles sampled':'');
    $('inspectorCycles').hidden=!largest;
    if(largest){
      const samples=data.consecutiveSamples[0],repeated=data.consecutiveSamples.filter(n=>n>1).length;
      $('inspectorCycleStatus').textContent=cycles.length+' wait cycle'+(cycles.length===1?'':'s')+' · '+repeated+' repeated · Largest '+largest.length+' vehicles · '+samples+' consecutive sample'+(samples===1?'':'s');
      $('inspectorInspectCycle').onclick=()=>select(largest[0]);
    }
  }
  function showTurns(checks){
    const list=$('inspectorTurns');list.replaceChildren();$('inspectorTurnPanel').hidden=!checks.length;
    for(const [i,turn] of checks.entries()){
      const row=document.createElement('div'),heading=document.createElement('div'),name=document.createElement('span'),space=document.createElement('span'),lane=document.createElement('div');
      row.className='turn-option';heading.className='turn-heading';
      name.textContent=(i?'Alternate':'Intended')+' · '+turn.turn;
      space.textContent=meters(turn.availableMeters)+' / '+meters(turn.requiredMeters)+' m';
      space.className=turn.availableMeters<turn.requiredMeters?'error':'';
      lane.className=turn.eligible?'good':'muted';lane.textContent=(turn.eligible?'Clear':'Blocked')+' · '+turn.exitLane;
      heading.append(name,space);row.append(heading,lane);
      for(const b of turn.blockers){
        const issue=document.createElement('div');issue.textContent=blockerText(b);issue.className='error';row.append(issue);
      }
      list.append(row);
    }
  }
  function showChain(){
    if(!last?.selected||last.selected.id!==selected)return;
    const {chain,cycle,cycleLength,terminal}=last,n=chain.length;
    const end=cycle?cycleLength+'-vehicle cycle · Repeats at '+label(chain[n-1]):
      terminal&&n?'Ends at '+label(terminal)+' · '+(terminal.blocker?blockerText(terminal.blocker):'No further blocker'):'No vehicle ahead in chain';
    $('inspectorChainStatus').textContent=(n?n+' link'+(n===1?'':'s')+' · ':'')+end;
    chainOffset=Math.max(0,Math.min(chainOffset,Math.floor((n-1)/CHAIN_PAGE)*CHAIN_PAGE));
    const stop=Math.min(chainOffset+CHAIN_PAGE,n);
    $('inspectorPages').hidden=n<=CHAIN_PAGE;
    $('chainPrev').disabled=chainOffset===0;$('chainNext').disabled=stop===n;
    $('chainRange').textContent=(chainOffset+1)+'–'+stop+' of '+n;
    $('chainEnd').textContent=stop===n?'Start':'End';
    $('inspectorChain').hidden=!n;
    showList('inspectorChain',chain.slice(chainOffset,stop));
  }
  $('chainPrev').onclick=()=>{chainOffset-=CHAIN_PAGE;showChain();};
  $('chainNext').onclick=()=>{chainOffset+=CHAIN_PAGE;showChain();};
  $('chainEnd').onclick=()=>{chainOffset=chainOffset+CHAIN_PAGE>=last.chain.length?0:last.chain.length;showChain();};
  function show(data){
    showFleet(data);
    $('inspectorWaitingTitle').textContent='Longest current waits ('+data.waitingCount+')';
    showList('inspectorWaiting',data.waiting);showList('inspectorLongest',data.longest,true);
    const v=data.selected;$('inspectorDetail').hidden=!v||v.id!==selected;
    $('inspectorFocus').disabled=!selected||!view()?.pose(selected);
    if(!v||v.id!==selected)return;
    $('inspectorSelected').textContent=label(v)+' · '+(v.speed<.05?'Stopped':'Moving');
    const b=v.blocker,block=b?[[ 'Blocking reason',details[b.detail]??reason(v.reason)],['Blocking '+b.kind,b.id||'—'],['Block location',b.at||'—'],...(b.heldByVehicle?[['Crossing held by vehicle',b.heldByVehicle]]:[])]:[];
    rows('inspectorFields',[
      ['ID',v.id],['Speed',(v.speed*3.6).toFixed(1)+' km/h'],['Phase',v.phase],...(v.driveThrough?[['Destination',v.driveThrough.name??'Burger World'],['Drive-through',v.driveThrough.stage],['Service time left',seconds(v.driveThrough.secondsRemaining)]]:[]),
      ['Current wait',seconds(v.waitSeconds)],['Request age',seconds(v.requestSeconds)],['Primary reason (last tick)',reason(v.reason)],...block]);
    showTurns(v.turnChecks??[]);showChain();
    const a=v.lastAlternate;
    rows('inspectorRoute',[
      ['Driving lane',v.lane],...(v.segment?[['Current segment',v.segment+' · '+v.segmentKind],['Lane station / length',v.laneStation.toFixed(1)+' / '+v.laneLength.toFixed(1)+' m']]:[]),['Junction ahead',v.junction??'None (loop)'],['Turn',v.turn??'—'],['Exit lane',v.exitLane??'—'],['To hold point',v.remainingToStop===null?'—':v.remainingToStop.toFixed(2)+' m'],
      ['Reserved crossings',v.reservedCrossings.join(', ')||'None'],['Alternate turns granted',v.alternateTurns??0],
      ...(a?[['Last change at tick',a.tick],['Original turn',a.from],['Granted instead',a.to]]:[])]);
    rows('inspectorReasons',[...Object.entries(v.waitReasons).filter(([,n])=>n>0).map(([r,n])=>[reason(r),seconds(n)]),['Of pedestrian priority: entry requests',seconds(v.pedestrianRequestSeconds)],['Blocker changes',v.blockerChanges]]);
    const p=v.longestCompleted;rows('inspectorPeak',p?[['Duration',seconds(p.seconds)],['Ended at tick',p.endTick],['Junction ahead',p.junction],['Blocker changes',p.blockerChanges],['Of pedestrian priority: entry requests',seconds(p.pedestrianRequestSeconds)],...Object.entries(p.reasons).filter(([,n])=>n>0).map(([r,n])=>[reason(r),seconds(n)])]:[['Duration','None completed']]);
  }
  function clearSamples(){
    pending=null;last=null;history=[];historyChars=0;chainOffset=0;cycleSamples.clear();
    $('inspectorCycles').hidden=true;$('inspectorStatus').textContent='Requesting vehicle data…';
    $('inspectorDetail').hidden=true;$('inspectorFocus').disabled=true;$('inspectorExport').disabled=true;
  }
  function clearData(){
    clearSamples();selected=0;view()?.select(0);changed();$('inspectorId').value='';
    $('inspectorWaitingTitle').textContent='Longest current waits';showList('inspectorWaiting',[]);showList('inspectorLongest',[]);
  }
  function open(){
    if(!available)return;closeSettings();panel.hidden=false;button.setAttribute('aria-expanded','true');$('inspectorStatus').textContent='Requesting vehicle data…';poll();
  }
  function close(){panel.hidden=true;button.setAttribute('aria-expanded','false');view()?.select(0);changed();clearSamples();}
  function toggle(){if(panel.hidden)open();else close();if(!panel.hidden&&selected){view()?.select(selected);changed();}}
  function select(id){
    if(!available)return;
    selected=id;chainOffset=0;view()?.select(id);changed();$('inspectorId').value=id;
    $('inspectorDetail').hidden=true;$('inspectorFocus').disabled=!view()?.pose(id);$('inspectorExport').disabled=true;
    panel.scrollTop=0;
    if(panel.hidden)open();
    else{$('inspectorStatus').textContent='Inspecting vehicle '+id+'…';poll();}
  }
  function poll(){
    if(!available||panel.hidden||document.hidden){cycleSamples.clear();return;}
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
    const p=pending;pending=null;if(panel.hidden||p.selected!==selected)return;
    if(!m.ok){$('inspectorStatus').textContent=m.error||'Inspector unavailable';return;}
    if(m.inspection?.revision!==revision())return;
    last={...m.inspection,consecutiveSamples:sampleCycles(m.inspection.cycles??[])};
    // Keep every link and concurrent blocker. Shed whole old samples if
    // exceptionally long chains would inflate the export or browser heap.
    const size=JSON.stringify(last).length;
    history.push({data:last,size});historyChars+=size;
    while(history.length>1&&(history.length>MAX_SAMPLES||historyChars>MAX_HISTORY_CHARS))historyChars-=history.shift().size;
    $('inspectorExport').disabled=false;show(last);
  }
  button.onclick=toggle;$('inspectorClose').onclick=close;
  $('inspectorFind').onsubmit=e=>{e.preventDefault();select(Number($('inspectorId').value));};
  $('inspectorFocus').onclick=()=>focus(selected);
  $('inspectorExport').onclick=()=>{
    if(!last)return;const blob=new Blob([JSON.stringify({schema:1,timestamp:new Date().toISOString(),...metadata(),inspection:last,samples:history.map(h=>h.data)})],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='aisland-traffic-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  setInterval(poll,250);
  return {toggle,close,select,receive,get selected(){return panel.hidden?0:selected;},
    reset(enabled){available=enabled;button.hidden=!enabled;clearData();if(!enabled)close();else if(!panel.hidden){$('inspectorStatus').textContent='World changed; select a vehicle.';poll();}},disconnect(){clearData();$('inspectorStatus').textContent='Disconnected';},get visible(){return !panel.hidden;}};
}
