// Optional, non-blocking GPU measurements for B. One sample covers ALL scene
// submissions including headlights and shadow passes. Never wait for a query.
export function makeGpuTimer(gl){
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending=[],samples=[];
  let next=0,active=null;
  function clear(){
    if(active){gl.endQuery(ext.TIME_ELAPSED_EXT);gl.deleteQuery(active);active=null;}
    for(const query of pending)gl.deleteQuery(query);
    pending.length=samples.length=next=0;
  }
  function begin(now){
    if(!ext||now<next||gl.isContextLost())return;
    // A driver disjoint invalidates outstanding measurements. Test after
    // observing availability and before consuming the results.
    let ready=0;
    while(ready<pending.length&&gl.getQueryParameter(pending[ready],gl.QUERY_RESULT_AVAILABLE))ready++;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT)){clear();next=now+100;return;}
    for(let i=0;i<ready;i++){
      const query=pending.shift(),ns=gl.getQueryParameter(query,gl.QUERY_RESULT);
      if(Number.isFinite(ns)&&ns>0)samples.push(ns/1e6);
      gl.deleteQuery(query);
    }
    next=now+100;
    if(pending.length>=4)return;
    active=gl.createQuery();
    if(active)gl.beginQuery(ext.TIME_ELAPSED_EXT,active);
  }
  function end(){
    if(!active)return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(active);active=null;
  }
  function sample(){
    const n=samples.length,meanMs=n?samples.reduce((a,b)=>a+b,0)/n:null;
    samples.length=0;
    return {supported:!!ext,n,meanMs};
  }
  return {clear,begin,end,sample};
}
