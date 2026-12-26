// Read-only, bounded and entirely opt-in (no updates while hidden/closed).
const $=id=>document.getElementById(id);
const label=r=>r.activity==='clerk-chat'?'Approach clerk':r.activity==='work'?'Clerk':r.activity==='chat'?'Conversation':r.activity==='browse'?'Browse':r.activity==='wander'?'Wander':r.activity==='leave'?'Leave shop':'Outdoor walk';
const point=p=>p?Math.round(p.x*10)/10+', '+Math.round(p.z*10)/10:'—';
export function createResidentInspector({send,revision,focus,changed,closeOther,metadata}){
  const panel=$('residentPanel'),button=$('residentButton');
  let enabled=false,selected=0,serial=0,pending=null,lastSent=-Infinity,last=null;
  function rows(id,entries){
    const dl=$(id);dl.replaceChildren();
    for(const [k,v] of entries){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=String(v);dl.append(dt,dd);}
  }
  function show(data){
    last=data;const s=data.stats;
    $('residentStatus').textContent='Tick '+data.tick.toLocaleString()+' · '+s.participants+(data.navigationOnly?' tracked walkers':' participating · '+s.chats+' chats');
    const list=$('residentList');list.replaceChildren();
    if(!data.participants.length)list.textContent=data.navigationOnly?'No tracked walkers. Select a Sim by ID or click one.':'No active shop participants.';
    for(const r of data.participants){
      const b=document.createElement('button'),strong=document.createElement('strong'),span=document.createElement('span');
      b.type='button';b.setAttribute('aria-pressed',String(selected===r.id));strong.textContent='Sim #'+r.id;
      span.textContent=label(r)+' · '+r.phase+(r.partner?' · #'+r.partner:'');b.append(strong,span);b.onclick=()=>select(r.id);list.append(b);
    }
    const r=data.selected,valid=r&&r.id===selected;
    $('residentDetail').hidden=!valid;$('residentFocus').disabled=!valid;$('residentExport').disabled=false;
    if(!valid)return;
    $('residentSelected').textContent='Sim #'+r.id+' · '+label(r);
    rows('residentFields',[['Activity',label(r)],['Phase',r.phase],['Building',r.building??'—'],['Object',r.object??'—'],['Use position',r.slot??'—'],
      ['Conversation partner',r.partner?'Sim #'+r.partner:'—'],['Position (m)',point(r.position)],['Destination (m)',point(r.target)],
      ['Activity remaining',r.remainingSeconds===null?'—':r.remainingSeconds.toFixed(1)+' s'],['Visit count',r.visits],['Walking controller',r.active?'Active':'Idle'],['Blocked time',r.blockedSeconds.toFixed(2)+' s'],
      ...('movementRecovery' in r?[['Recovery mode',r.movementRecovery?.mode??'Normal'],['No forward progress',r.movementRecovery?r.movementRecovery.secondsWithoutProgress.toFixed(2)+' s':'—'],
        ['Navigation intent',r.navigationIntent??'—'],
        ['Last navigation decision',r.movementRecovery?.memory?.lastDecision?.action??'—'],
        ['Decision reason',r.movementRecovery?.memory?.lastDecision?.reason??'—'],
        ['Previous → new target',r.movementRecovery?.memory?.lastDecision?point(r.movementRecovery.memory.lastDecision.from)+' → '+point(r.movementRecovery.memory.lastDecision.to):'—'],
        ['Remembered passages',(r.movementRecovery?.memory?.obstructions??[]).map(o=>o.link+' · '+o.reason+(o.blocker?' (#'+o.blocker+')':'')+' · '+o.attempts+' attempts · '+o.remainingSeconds.toFixed(1)+' s').join(' | ')||'—'],
        ['Remembered destinations',(r.movementRecovery?.memory?.goals??[]).map(g=>(g.slot??point(g))+' · '+g.remainingSeconds.toFixed(1)+' s').join(' | ')||'—']]:[])]);
    rows('residentTraits',Object.entries(r.traits).map(([k,v])=>[k[0].toUpperCase()+k.slice(1),v+' / 100']));
    const history=$('residentHistory');history.replaceChildren();
    if(!r.recent.length)history.textContent=data.navigationOnly?'No activity history.':'No shop decisions yet.';
    for(const h of r.recent.slice().reverse()){
      const el=document.createElement('div'),span=document.createElement('span');el.textContent=h.action;span.textContent='Tick '+h.tick.toLocaleString()+(h.detail?' · '+h.detail:'');el.append(span);history.append(el);
    }
  }
  function poll(){
    if(panel.hidden||document.hidden||!enabled||!revision())return;
    const now=performance.now();
    if(pending&&now-pending.at<6000)return;
    if(now-lastSent<500)return;
    const m={type:'inspect-resident',request:++serial,revision:revision(),residentId:selected};
    if(send(m)){pending={request:m.request,at:now};lastSent=now;}
  }
  function clear(){
    selected=0;pending=null;last=null;$('residentId').value='';$('residentDetail').hidden=true;$('residentList').replaceChildren();$('residentFocus').disabled=$('residentExport').disabled=true;changed();
  }
  function close(){panel.hidden=true;button.setAttribute('aria-expanded','false');pending=null;changed();}
  function open(){
    if(!enabled)return;
    closeOther();panel.hidden=false;button.setAttribute('aria-expanded','true');$('residentStatus').textContent='Requesting Sim data…';changed();poll();
  }
  function select(id){
    if(!enabled||!Number.isInteger(id)||id<=0)return;
    selected=id;$('residentId').value=id;$('residentDetail').hidden=true;$('residentFocus').disabled=$('residentExport').disabled=true;pending=null;last=null;
    $('residentStatus').textContent='Inspecting Sim #'+id+'…';open();changed();poll();
  }
  button.onclick=()=>panel.hidden?open():close();$('residentClose').onclick=close;
  $('residentFind').onsubmit=e=>{e.preventDefault();select(Number($('residentId').value));};
  $('residentFocus').onclick=()=>{if(last?.selected?.id===selected)focus(selected,last.selected);};
  $('residentExport').onclick=()=>{
    if(!last)return;const blob=new Blob([JSON.stringify({metadata:metadata(),inspection:last},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='aisland-sim-'+(selected||'overview')+'-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  setInterval(poll,250);
  return {select,close,toggle:()=>panel.hidden?open():close(),get selected(){return panel.hidden?0:selected;},get visible(){return !panel.hidden;},
    receive(m){if(!pending||m.request!==pending.request||m.revision!==revision()||panel.hidden)return;pending=null;if(m.ok)show(m.inspection);else $('residentStatus').textContent=m.error??'Inspector failed';},
    reset(on){enabled=on;button.hidden=!on;clear();if(!on)close();else if(!panel.hidden){$('residentStatus').textContent='World changed; select a Sim';poll();}},
    disconnect(){clear();$('residentStatus').textContent='Disconnected';}
  };
}
