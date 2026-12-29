// Full roster is small read-only tuples; render only visible rows, even with
// a 10k stress population. Filtering/sorting is local, never an owner query.
// 25px compact entry + 3px gap, based on the density of our old roster.
export const ROSTER_ROW_HEIGHT=28,ROSTER_COLUMN_WIDTH=235,ROSTER_GAP=3;
export function rosterColumns(width){return Math.max(1,Math.floor((Math.max(0,width)+ROSTER_GAP)/(ROSTER_COLUMN_WIDTH+ROSTER_GAP)));}
export function activityText(activity,phase){
  const travel=phase==='travel',using=phase==='using';
  switch(activity){
    case 'elevator':return phase==='waiting'?'Waiting for elevator':phase==='boarding'?'Boarding elevator':phase==='exiting'?'Leaving elevator':'Riding elevator';
    case 'control':return using?'Settling down by lamp':'Going to light or curtain';
    case 'sleep':return travel?'Going to bed':'Sleeping';
    case 'retrieve':return travel?'Going to fridge':'Getting ingredients';
    case 'prepare':return travel?'Going to kitchen':'Preparing meal';
    case 'eat':return travel?'Going to table':'Eating';
    case 'bathe':return travel?'Going to bath':'Bathing';
    case 'wash':return travel?'Going to sink':'Washing';
    case 'yard':return 'Walking in backyard';
    case 'explore':return travel?'Exploring backyard':'Looking around backyard';
    case 'gardening':return travel?'Going to garden':'Gardening';
    case 'outdoor-rest':return travel?'Going to outdoor seat':'Relaxing in backyard';
    case 'balcony-rest':return travel?'Going to balcony':'Relaxing on balcony';
    case 'rest':return travel?'Going to rest':'Resting';
    case 'work':return travel?'Travelling to work':using?'Working':'Work';
    case 'visit':return 'Going to shop';
    case 'restaurant':return 'Going to restaurant';
    case 'browse':return travel?'Walking to display':'Browsing';
    case 'sit':return travel?'Walking to cafe seat':'Relaxing at cafe';
    case 'dine':return travel?'Walking to restaurant table':'Dining';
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
  return rows.map(([id,first,last,activity,phase,sex])=>({
    id,first,last,sex,name:first?first+' '+last:'Sim #'+id,activity:activityText(activity,phase)
  })).sort((a,b)=>a.last.localeCompare(b.last)||a.first.localeCompare(b.first)||a.id-b.id);
}
export function filterRoster(rows,query){
  const q=query.trim().toLowerCase();return q?rows.filter(r=>(r.name+' #'+r.id+' '+r.activity).toLowerCase().includes(q)):rows;
}
export function visibleRosterRange(total,scrollTop,height,columns=1){
  const totalRows=Math.ceil(total/columns);
  const startRow=Math.max(0,Math.min(totalRows,Math.floor(scrollTop/ROSTER_ROW_HEIGHT)-4));
  const endRow=Math.min(totalRows,Math.max(startRow,Math.ceil((scrollTop+height)/ROSTER_ROW_HEIGHT)+4));
  return {start:Math.min(total,startRow*columns),end:Math.min(total,endRow*columns)};
}
export function createAllSimsList({get,select,back}){
  const page=get('allSimsPage'),scroll=get('allSimsScroll'),spacer=get('allSimsSpacer'),list=get('allSimsList'),query=get('allSimsSearch'),status=get('allSimsStatus');
  let rows=[],filtered=[],tick=null,columns=1;
  function render(){
    if(page.hidden)return;
    const width=scroll.clientWidth||ROSTER_COLUMN_WIDTH,height=scroll.clientHeight||500;
    const nextColumns=rosterColumns(width),totalHeight=Math.ceil(filtered.length/nextColumns)*ROSTER_ROW_HEIGHT;
    // Preserve the first visible person when resizing to a new column count.
    const anchor=Math.floor((scroll.scrollTop||0)/ROSTER_ROW_HEIGHT)*columns;
    const top=nextColumns!==columns?Math.floor(anchor/nextColumns)*ROSTER_ROW_HEIGHT:scroll.scrollTop||0;
    columns=nextColumns;
    spacer.style.height=totalHeight+'px';
    const clamped=Math.max(0,Math.min(top,totalHeight-height));
    if(scroll.scrollTop!==clamped)scroll.scrollTop=clamped;
    const {start,end}=visibleRosterRange(filtered.length,clamped,height,columns);
    list.style.top=Math.floor(start/columns)*ROSTER_ROW_HEIGHT+'px';
    list.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';list.replaceChildren();
    for(let i=start;i<end;i++){
      const r=filtered[i],button=document.createElement('button'),name=document.createElement('strong'),activity=document.createElement('span');
      button.type='button';button.className='all-sims-row';button.setAttribute('data-sex',r.sex??'');
      name.textContent=r.name;activity.textContent=r.activity;button.title=r.name+' · #'+r.id+' · '+r.activity;
      button.setAttribute('aria-label',button.title);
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
