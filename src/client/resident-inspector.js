import {createAllSimsList,activityText} from './all-sims.js';
// Read-only, bounded and entirely opt-in (no updates while hidden/closed).
const $=id=>document.getElementById(id);
const label=r=>activityText(r.activity,r.phase);
export function mealStatsRow({meals,restaurantMeals=0}){
  return ['Meals (home / restaurant / total)',[meals-restaurantMeals,restaurantMeals,meals].join(' / ')];
}
const name=r=>r?.firstName?r.firstName+' '+r.lastName:'Sim #'+r?.id;
const point=p=>p?Math.round(p.x*10)/10+', '+Math.round(p.z*10)/10:'—';
const crossingWait=w=>w?(w.result??(w.expired?'Reconsidering':'Waiting'))+' · '+w.reason+' · '+w.seconds.toFixed(1)+' / '+w.limit.toFixed(1)+' s · '+w.anchor:'—';
const roadEntry=e=>e?e.reason.replaceAll('-',' ')+' · from '+e.from+(e.blocker?' · '+e.blocker:'')+' · tick '+e.tick+' · '+point(e.position):'—';
export function createResidentInspector({send,revision,focus,changed,closeOther,metadata,follow=()=>{},followId=()=>0,selectedChanged=()=>{}}){
  const panel=$('residentPanel'),button=$('residentButton');
  let enabled=false,selected=0,serial=0,pending=null,lastSent=-Infinity,lastRosterSent=-Infinity,last=null,offset=0;
  const all=createAllSimsList({get:$,select:id=>select(id),back:()=>open()});all.close();
  function syncFollow(){const following=followId();$('residentFollow').textContent=following&&following===selected?'Stop following':'Follow Sim';$('residentFollow').disabled=!(last?.selected?.id===selected&&selected>0);}
  function rows(id,entries){
    const dl=$(id);dl.replaceChildren();
    for(const [k,v] of entries){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=String(v);dl.append(dt,dd);}
  }
  function show(data){
    last=data;const s=data.stats;
    const roster=data.roster;
    $('residentStatus').textContent='Tick '+data.tick.toLocaleString()+' · '+(roster?roster.total+' residents · '+roster.stats.housed+' housed · '+roster.stats.employed+' employed':s.participants+(data.navigationOnly?' tracked walkers':' participating · '+s.chats+' chats'));
    $('residentPages').hidden=!roster;
    $('residentListTitle').textContent=roster?'Resident roster':data.navigationOnly?'Tracked walkers':'Active shop participants';
    $('residentListHelp').textContent=roster?'32 residents per page. Select any Sim by name here, by ID, or by clicking in the world.':'Up to 32 active Sims shown; any Sim can be inspected by ID or clicked while this panel is open.';
    if(roster){offset=roster.offset;$('residentPageLabel').textContent=(roster.total?offset+1:0)+'–'+Math.min(offset+roster.limit,roster.total)+' / '+roster.total;
      $('residentPrev').disabled=offset===0;$('residentNext').disabled=offset+roster.limit>=roster.total;}
    const list=$('residentList');list.replaceChildren();
    if(!data.participants.length)list.textContent=roster?'No residents.':data.navigationOnly?'No tracked walkers. Select a Sim by ID or click one.':'No active shop participants.';
    for(const r of data.participants){
      const b=document.createElement('button'),strong=document.createElement('strong'),span=document.createElement('span');
      b.type='button';b.setAttribute('aria-pressed',String(selected===r.id));strong.textContent=roster?name(r)+' · #'+r.id:'Sim #'+r.id;
      span.textContent=label(r)+' · '+r.phase+(r.partner?' · #'+r.partner:'');b.append(strong,span);b.onclick=()=>select(r.id);list.append(b);
    }
    $('residentStallsPanel').hidden=!data.stalls;
    const stalls=$('residentStalls');stalls.replaceChildren();
    if(data.stalls&&!data.stalls.length)stalls.textContent='No tracked walkers stalled for 2 s or longer.';
    for(const wait of data.stalls??[]){
      const b=document.createElement('button'),strong=document.createElement('strong'),span=document.createElement('span');
      b.type='button';strong.textContent=(wait.name??('Sim #'+wait.id))+' · #'+wait.id+' · '+wait.secondsWithoutProgress.toFixed(1)+' s';
      span.textContent=label(wait)+' · '+(wait.building??wait.link??'Unknown location')+' · '+(wait.blocker?'Body ahead #'+wait.blocker.id:wait.rememberedBlocker?.blocker?'Remembered #'+wait.rememberedBlocker.blocker:wait.lastVeto??wait.mode);
      b.append(strong,span);b.onclick=()=>select(wait.id);stalls.append(b);
    }
    const r=data.selected,valid=r&&r.id===selected;
    $('residentDetail').hidden=!valid;$('residentFocus').disabled=!valid;$('residentExport').disabled=false;syncFollow();
    if(!valid)return;
    const identity=r.identity;
    $('residentSelected').textContent=(identity?name(identity)+' · #'+r.id:'Sim #'+r.id)+' · '+label(r);
    $('residentIdentityPanel').hidden=!identity;
    if(identity){
      const h=identity.home,j=identity.job,p=identity.partner;
      rows('residentIdentity',[
        ['First name',identity.firstName],['Last name',identity.lastName],['Sex',identity.sex],['Age',identity.age],['Date of birth',identity.birthDate],
        ['Life status',identity.lifeStatus],['Date of death',identity.deathDate??'—'],['Parent IDs',identity.parentIds.join(', ')||'—'],['Child IDs',identity.childIds.join(', ')||'—'],
        ['Relationship',p?p.relationship:'Single'],['Partner',p?name(p)+' (#'+p.id+')':'—'],
        ['Home',h?h.building:'Unassigned'],['Housing unit / household',h?h.unitId:'—'],['Home design',h?h.recipe:'—'],
        ['Assigned bed',h?h.bedId:'—'],['Bed type',h?h.bedCapacity===2?'Double':'Single':'—'],['Bed position ID',h?h.slotId:'—'],['Home target (m)',h?point(h.position):'—'],
        ['Household members',h?h.members.map(m=>name(m)+' (#'+m.id+', '+m.sex+', '+m.relationship+')').join(' | ')||'Lives alone':'—'],
        ['Job role',j?j.role==='grocery-clerk'?'Grocery clerk':j.role==='bakery-clerk'?'Bakery clerk':j.role==='barista'?'Barista':j.role==='convenience-clerk'?'Convenience clerk':j.role==='server'?'Server':j.role==='cook'?'Cook':j.role:'Unassigned'],['Employment status',j?j.status:'Unassigned'],
        ['Workplace',j?j.building:'—'],['Job position ID',j?j.id:'—'],['Work use position',j?j.slot:'—'],['Work target (m)',j?point(j.position):'—']]);
    }
    const destination=r.phase==='travel'&&r.activity!=='leave';
    rows('residentFields',[['Activity',label(r)],['Phase',r.phase],[destination?'Destination building':'Building',r.building??'—'],['Object',r.object??'—'],['Use position',r.slot??'—'],
      ['Conversation partner',r.partner?'Sim #'+r.partner:'—'],['Position (m)',point(r.position)],['Destination (m)',point(r.target)],
      ['Activity remaining',r.remainingSeconds===null?'—':r.remainingSeconds.toFixed(1)+' s'],['Visit count',r.visits],['Walking controller',r.active?'Active':'Idle'],['Blocked time',r.blockedSeconds.toFixed(2)+' s'],
      ...(r.freeWalking?[['Walking surface',r.freeWalking.surface],['Surface speed',Math.round(r.freeWalking.speedFactor*100)+'%'],
        ['Outside preferred strip',r.freeWalking.offCorridor?'Yes':'No'],['Route anchor',r.freeWalking.anchor],
        ['Unmarked-road patience',r.freeWalking.preferences.roadWaitSeconds.toFixed(1)+' s'],['Road cost',r.freeWalking.preferences.roadCost.toFixed(2)],
        ['Marked crossing wait preference',r.freeWalking.preferences.crossingWaitSeconds?.toFixed(1)+' s'],
        ['Marked departure patience',r.freeWalking.preferences.markedExitSeconds?.toFixed(1)+' s'],
        ['Extra unmarked cost at crossing',r.freeWalking.preferences.markedRoadExtra?.toFixed(2)],
        ['Current crossing wait',crossingWait(r.freeWalking.crossingWait)],
        ['Last crossing wait',crossingWait(r.freeWalking.lastCrossingWait)],
        ['Last unmarked entry',roadEntry(r.freeWalking.lastUnmarkedEntry)],
        ['Grass cost',r.freeWalking.preferences.grassCost.toFixed(2)],['Ordinary search reach',r.freeWalking.preferences.reach.toFixed(2)+' m'],['Detour target (m)',point(r.freeWalking.detourTarget)],
        ...(r.freeWalking.expanded?[
          ['Last expanded search reach',r.freeWalking.expanded.last?r.freeWalking.expanded.last.reach+' m':'Not yet used'],
          ['Identified obstacle',r.freeWalking.expanded.last?.obstacle?((r.freeWalking.expanded.last.obstacle.type??r.freeWalking.expanded.last.obstacle.kind)+' #'+r.freeWalking.expanded.last.obstacle.id):'—'],
          ['Expanded plan / result',r.freeWalking.expanded.last?r.freeWalking.expanded.last.kind+' · '+r.freeWalking.expanded.last.result:'—'],
          ['Attempted approach',r.freeWalking.expanded.last?.side??'—'],
          ['Planned waypoints',(r.freeWalking.expanded.last?.path??[]).map(point).join(' → ')||'—'],
          ['Yielding to vehicle',r.freeWalking.expandedPlan?.kind==='yield'?'#'+r.freeWalking.expandedPlan.obstacle.id:'—'],
          ['Clearing reserved crossing',r.freeWalking.escaping?'Yes':'No'],
          ['Local obstacle memory',(r.freeWalking.expanded.memories??[]).map(m=>(m.type??m.kind)+' #'+m.id+' · '+Object.entries(m.sides).map(([side,v])=>side+': '+v.attempts+'/'+v.failures).join(', ')+' · '+m.failedSearches+' failed searches').join(' | ')||'—']]:[]),
        ['Last outdoor decision',r.freeWalking.lastDetour?.reason??'—'],
        ['Last detour surface',r.freeWalking.lastDetour?.surface??'—'],
        ['Last movement veto',r.freeWalking.lastVeto?r.freeWalking.lastVeto.reason+' · '+r.freeWalking.lastVeto.secondsAgo.toFixed(1)+' s ago':'—']]:[]),
      ...('movementRecovery' in r?[['Recovery mode',r.movementRecovery?.mode??'Normal'],['No forward progress',r.movementRecovery?r.movementRecovery.secondsWithoutProgress.toFixed(2)+' s':'—'],
        ['Navigation intent',r.navigationIntent??'—'],
        ['Current corridor',r.movementRecovery?.stall?.link??'—'],['Body ahead',r.movementRecovery?.stall?.blocker?('#'+r.movementRecovery.stall.blocker.id+' · '+(r.movementRecovery.stall.blocker.name??'')+' · '+(r.movementRecovery.stall.blocker.stationary?'stationary':'moving')):'None identified'],
        ['Decision queue',r.movementRecovery?.decisionQueueSeconds!=null?r.movementRecovery.decisionQueueSeconds.toFixed(2)+' s waiting':'Not queued'],
        ['Last scored decision',r.movementRecovery?.lastScoredDecisionSeconds!=null?r.movementRecovery.lastScoredDecisionSeconds.toFixed(2)+' s ago':'—'],
        ['Wait for last decision',r.movementRecovery?.lastDecisionWaitSeconds!=null?r.movementRecovery.lastDecisionWaitSeconds.toFixed(2)+' s':'—'],
        ['Last navigation decision',r.movementRecovery?.memory?.lastDecision?.action??'—'],
        ['Decision reason',r.movementRecovery?.memory?.lastDecision?.reason??'—'],
        ['Previous → new target',r.movementRecovery?.memory?.lastDecision?point(r.movementRecovery.memory.lastDecision.from)+' → '+point(r.movementRecovery.memory.lastDecision.to):'—'],
        ['Remembered passages',(r.movementRecovery?.memory?.obstructions??[]).map(o=>o.link+' · '+o.reason+(o.blocker?' (#'+o.blocker+')':'')+' · '+o.attempts+' attempts · '+o.remainingSeconds.toFixed(1)+' s').join(' | ')||'—'],
        ['Remembered destinations',(r.movementRecovery?.memory?.goals??[]).map(g=>(g.slot??point(g))+' · '+g.remainingSeconds.toFixed(1)+' s').join(' | ')||'—']]:[])]);
    $('residentLightingPanel').hidden=!r.lighting;
    if(r.lighting){const l=r.lighting,p=l.preferences,a=l.lastAction;
      const action=a&&[a.label,a.reason,a.changed?(a.kind==='curtain'?(a.on?'Closed':'Opened'):(a.on?'On':'Off')):'Skipped',
        'tick '+a.tick].filter(Boolean).join(' · ');
      rows('residentLighting',[
        ['Home',l.home??'—'],...(l.circuits??[]).map(c=>[c.label??c.id,c.on?'On':'Off']),
        ['Low light threshold',Math.round(p.lightThreshold*100)+'% of peak daylight'],
        ['Exterior after dark',p.outdoorOn?'On':'Off'],['Awake after dark',p.bright?'Lights on':'Prefers dim'],
        ['Window coverings by day',p.curtainsClosed?'Closed':'Open'],['Window coverings at night',p.curtainsNightClosed?'Closed':'Open'],
        ['Last control',action??'—']]);
    }
    $('residentNeedsPanel').hidden=!r.life;
    if(r.life){const l=r.life,gameTime=v=>v===null?'—':Math.ceil(v/60)+' game min';
      rows('residentNeeds',Object.entries(l.needs).map(([key,v])=>[key[0].toUpperCase()+key.slice(1),Math.round(v)+' / 100']));
      rows('residentLife',[['Preferred sleep',l.preferredBedtime+'–'+l.preferredWake],['Last intention',l.reason],['Waiting / retry',l.retry??'—'],['Life route failures',l.planFailures??0],['Last failed route',l.lastPlanFailure?l.lastPlanFailure.reason+' · '+l.lastPlanFailure.kind+' · '+(l.lastPlanFailure.slot??l.lastPlanFailure.building??'')+' · tick '+l.lastPlanFailure.tick:'—'],['Last commute interruption',l.lastCommuteInterruption?l.lastCommuteInterruption.reason+' · tick '+l.lastCommuteInterruption.tick:'—'],['Meal preparation',l.mealStage],['Use time remaining',gameTime(l.remainingGameSeconds)],['Next decision',gameTime(l.nextDecisionGameSeconds)]]);
    }
    rows('residentTraits',Object.entries(r.traits).map(([k,v])=>[k[0].toUpperCase()+k.slice(1),v+' / 100']));
    const history=$('residentHistory');history.replaceChildren();
    if(!r.recent.length)history.textContent='movementRecovery' in r?'No activity history yet. Navigation details are shown above.':'No activity history yet.';
    for(const h of r.recent.slice().reverse()){
      const el=document.createElement('div'),span=document.createElement('span');el.textContent=h.action;span.textContent='Tick '+h.tick.toLocaleString()+(h.detail?' · '+h.detail:'');el.append(span);history.append(el);
    }
  }
  function poll(){
    const roster=all.visible;
    if((panel.hidden&&!roster)||document.hidden||!enabled||!revision())return;
    const now=performance.now();
    if(pending&&now-pending.at<6000)return;
    if(now-lastSent<500||roster&&now-lastRosterSent<2000)return;
    const m=roster?{type:'inspect-resident-roster',request:++serial,revision:revision()}:
      {type:'inspect-resident',request:++serial,revision:revision(),residentId:selected,offset};
    if(send(m)){pending={request:m.request,at:now,roster};lastSent=now;if(roster)lastRosterSent=now;}
  }
  function clear(){
    all.close();offset=0;$('residentPages').hidden=true;selected=0;pending=null;last=null;$('residentId').value='';$('residentDetail').hidden=true;$('residentList').replaceChildren();$('residentFocus').disabled=$('residentExport').disabled=true;syncFollow();changed();
  }
  function close(){all.close();panel.hidden=true;button.setAttribute('aria-expanded','false');pending=null;changed();}
  function open(){
    if(!enabled)return;
    if(all.visible){all.close();pending=null;}closeOther();panel.hidden=false;button.setAttribute('aria-expanded','true');$('residentStatus').textContent='Requesting Sim data…';changed();poll();
  }
  function select(id){
    if(!enabled||!Number.isInteger(id)||id<=0)return;
    selectedChanged(id);selected=id;$('residentId').value=id;$('residentDetail').hidden=true;$('residentFocus').disabled=$('residentExport').disabled=true;pending=null;last=null;syncFollow();
    $('residentStatus').textContent='Inspecting Sim #'+id+'…';open();changed();poll();
  }
  function changePage(delta){if(!last?.roster)return;offset=Math.max(0,Math.min(last.roster.offset+delta*last.roster.limit,last.roster.total-1));pending=null;poll();}
  $('residentPrev').onclick=()=>changePage(-1);$('residentNext').onclick=()=>changePage(1);
  function openAll(){if(!enabled)return;pending=null;panel.hidden=true;all.open();changed();poll();}
  $('residentAll').onclick=openAll;
  $('residentFollow').onclick=()=>{if(last?.selected?.id===selected){follow(selected,last.selected);syncFollow();}};
  button.onclick=()=>panel.hidden?open():close();$('residentClose').onclick=close;
  $('residentFind').onsubmit=e=>{e.preventDefault();select(Number($('residentId').value));};
  $('residentFocus').onclick=()=>{if(last?.selected?.id===selected)focus(selected,last.selected);};
  $('residentExport').onclick=()=>{
    if(!last)return;const blob=new Blob([JSON.stringify({metadata:metadata(),inspection:last},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='aisland-sim-'+(selected||'overview')+'-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  setInterval(poll,250);
  return {select,close,syncFollow,resize:all.resize,toggle:()=>panel.hidden?open():close(),get selected(){return panel.hidden?0:selected;},get visible(){return !panel.hidden;},get allVisible(){return all.visible;},
    receive(m){
      if(!pending||m.request!==pending.request||m.revision!==revision())return;
      const roster=pending.roster;pending=null;
      if(roster){if(all.visible){if(m.ok)all.show(m.inspection);else all.error(m.error??'Roster failed');}return;}
      if(panel.hidden)return;if(m.ok)show(m.inspection);else $('residentStatus').textContent=m.error??'Inspector failed';
    },
    reset(on){enabled=on;button.hidden=!on;clear();if(!on)close();else if(!panel.hidden){$('residentStatus').textContent='World changed; select a Sim';poll();}},
    disconnect(){clear();$('residentStatus').textContent='Disconnected';}
  };
}
