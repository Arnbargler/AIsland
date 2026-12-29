function downloadReplay(file,replay){
  const blob=new Blob([JSON.stringify(replay,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  try{link.href=url;link.download=file;link.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}

// One pending capture per browser. The inspectors keep polling independently,
// so take the selection at click time and use separate status lines.
export function createReplayExport({get,send,residentId,vehicleId,download=downloadReplay}){
  let serial=0,revision=null,pending=null;
  const controls=['statsReplay','residentReplay','inspectorReplay'];
  function enable(on){for(const id of controls)get(id).disabled=!on;}
  function status(id,text,state=''){
    const el=get(id+'Status');
    el.className=state?'muted '+state:'muted';
    el.textContent=text;
  }
  function finish(text,state='error'){
    clearTimeout(pending.timer);
    status(pending.id,text,state);
    pending=null;enable(!!revision);
  }
  function request(id,kind,selected){
    if(pending||!revision)return;
    const request=++serial,focus=selected?{kind,id:selected}:null;
    enable(false);status(id,'Preparing replay…');
    pending={id,request,focus,timer:setTimeout(()=>finish('Replay timed out. Try again.'),20000)};
    if(!send({type:'export-replay',request,revision,focus}))finish('Disconnected. Try again when connected.');
  }
  get('statsReplay').onclick=()=>request('statsReplay');
  get('residentReplay').onclick=()=>request('residentReplay','resident',residentId());
  get('inspectorReplay').onclick=()=>request('inspectorReplay','vehicle',vehicleId());
  return {
    reset(next=null){
      revision=next;
      for(const id of controls)status(id,'');
      if(pending)finish(next?'Replay cancelled. The world changed.':'Replay cancelled. Disconnected.');
      else enable(!!revision);
    },
    receive(m){
      if(!pending||m.request!==pending.request||m.revision!==revision)return;
      if(!m.ok)return finish(m.error||'Replay unavailable.');
      const {focus}=pending,r=m.replay;
      if(r?.revision!==revision||!Number.isSafeInteger(r.tick)||r.tick<0||
        r.focus?.kind!==focus?.kind||r.focus?.id!==focus?.id)return finish('Unexpected replay data. Try again.');
      const name=focus?focus.kind+'-'+focus.id:'world';
      const subject=focus?(focus.kind==='resident'?'Sim #':'Vehicle ID ')+focus.id:'World';
      try{download('aisland-replay-'+name+'-tick-'+r.tick+'-'+Date.now()+'.json',r);}
      catch{return finish('Replay download failed. Try again.');}
      finish(subject+' · tick '+r.tick.toLocaleString()+' · Replay download started.','good');
    }
  };
}
