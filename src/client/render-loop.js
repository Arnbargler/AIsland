// Display-synchronised by default. Benchmark mode posts exactly one task
// at a time, without an app-side refresh cap; it does not disable the browser
// compositor's vsync or guarantee GPU completion.
export function createRenderLoop(render,{requestFrame=cb=>requestAnimationFrame(cb),channel=new MessageChannel(),
  hidden=()=>document.hidden,now=()=>performance.now()}={}){
  let running=false,pending=false,uncapped=false;
  function schedule(){
    if(!running||pending)return;
    pending=true;
    if(uncapped&&!hidden())channel.port2.postMessage(0);
    else requestFrame(frame);
  }
  function frame(){pending=false;if(!running)return;render(now());schedule();}
  channel.port1.onmessage=frame;
  return {start(){running=true;schedule();},stop(){running=false;},setUncapped(value){uncapped=!!value;schedule();}};
}
