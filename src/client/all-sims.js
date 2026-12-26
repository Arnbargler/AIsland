// Full roster is small read-only tuples; render only visible rows, even with
// a 10k stress population. Filtering/sorting is local, never an owner query.
export const ROSTER_ROW_HEIGHT=44;
export function activityText(activity,phase){
  const travel=phase==='travel',using=phase==='using';
  switch(activity){
    case 'work':return travel?'Travelling to work':using?'Working':'Work';
    case 'browse':return travel?'Walking to display':'Browsing';
    case 'clerk-chat':return travel?'Approaching clerk':'Talking to clerk';
    case 'chat':return 'Conversation';
    case 'wander':return 'Wandering indoors';
    case 'leave':return 'Leaving shop';
    case 'home':return 'Travelling home';
    case 'indoors':return 'Walking indoors';
    case 'idle':return 'Idle';
    default:return 'Walking outdoors';
  }
}
export function prepareRoster(rows){
  return rows.map(([id,first,last,activity,phase])=>({
    id,first,last,name:first?first+' '+last:'Sim #'+id,activity:activityText(activity,phase)
  })).sort((a,b)=>a.last.localeCompare(b.last)||a.first.localeCompare(b.first)||a.id-b.id);
}
export function filterRoster(rows,query){
  const q=query.trim().toLowerCase();return q?rows.filter(r=>(r.name+' #'+r.id+' '+r.activity).toLowerCase().includes(q)):rows;
}
export function visibleRosterRange(total,scrollTop,height){
  const start=Math.max(0,Math.min(total,Math.floor(scrollTop/ROSTER_ROW_HEIGHT)-4));
  return {start,end:Math.min(total,Math.max(start,Math.ceil((scrollTop+height)/ROSTER_ROW_HEIGHT)+4))};
}
export function createAllSimsList({get,select,back}){
  const page=get('allSimsPage'),scroll=get('allSimsScroll'),spacer=get('allSimsSpacer'),list=get('allSimsList'),query=get('allSimsSearch'),status=get('allSimsStatus');
  let rows=[],filtered=[],tick=null;
  function render(){
    if(page.hidden)return;
    const {start,end}=visibleRosterRange(filtered.length,scroll.scrollTop||0,scroll.clientHeight||500);
    spacer.style.height=filtered.length*ROSTER_ROW_HEIGHT+'px';list.style.top=start*ROSTER_ROW_HEIGHT+'px';list.replaceChildren();
    for(let i=start;i<end;i++){
      const r=filtered[i],button=document.createElement('button'),name=document.createElement('strong'),activity=document.createElement('span');
      button.type='button';button.className='all-sims-row';name.textContent=r.name+(r.first?' · #'+r.id:'');activity.textContent=r.activity;
      button.append(name,activity);button.onclick=()=>select(r.id);list.append(button);
    }
  }
  function filter(reset=false){
    filtered=filterRoster(rows,query.value);if(reset)scroll.scrollTop=0;
    status.textContent=tick===null?'Loading living Sims…':filtered.length.toLocaleString()+' / '+rows.length.toLocaleString()+' living Sims · Tick '+tick.toLocaleString();
    render();
  }
  query.oninput=()=>filter(true);scroll.onscroll=render;get('allSimsBack').onclick=back;
  page.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();back();}};
  return {get visible(){return !page.hidden;},
    open(){page.hidden=false;rows=[];filtered=[];tick=null;query.value='';scroll.scrollTop=0;filter(true);get('allSimsBack').focus?.();},
    close(){page.hidden=true;rows=[];filtered=[];tick=null;list.replaceChildren();spacer.style.height='0px';},
    show(data){if(page.hidden)return;rows=prepareRoster(data.rows);tick=data.tick;filter();},
    error(message){if(!page.hidden)status.textContent=message;},
    resize:render};
}
