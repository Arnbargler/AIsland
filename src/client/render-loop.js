// User-approved desktop target. Preserve the CSS viewport/aspect and
// native device pixels below the cap; never render a larger drawing buffer.
export const RENDER_LIMIT=Object.freeze({width:1920,height:1080});
export function resizeRenderBuffer(renderer,width,height,deviceRatio=1){
  const w=Math.max(1,width),h=Math.max(1,height);
  const native=Number.isFinite(deviceRatio)&&deviceRatio>0?deviceRatio:1;
  const ratio=Math.min(native,RENDER_LIMIT.width/w,RENDER_LIMIT.height/h);
  // Three rounds physical dimensions down; CSS width/height are controlled
  // by the viewport stylesheet, not by the GPU buffer dimensions.
  renderer.setDrawingBufferSize(w,h,ratio);
}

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
