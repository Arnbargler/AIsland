import test from 'node:test';
import assert from 'node:assert/strict';
import {createRenderLoop,resizeRenderBuffer,RENDER_LIMIT} from '../src/client/render-loop.js';
test('render cap toggle swaps scheduling mode without duplicating render loops; hidden tab display sync',()=>{
  const queue=[],renders=[],channel={port1:{},port2:{postMessage(){queue.push(['task',()=>channel.port1.onmessage()]);}}};
  let hidden=false,tick=0;
  const loop=createRenderLoop(t=>renders.push(t),{requestFrame:cb=>queue.push(['frame',cb]),channel,hidden:()=>hidden,now:()=>++tick});
  const run=kind=>{assert.equal(queue.length,1);const [k,cb]=queue.shift();assert.equal(k,kind);cb();};
  loop.start();loop.start();run('frame');loop.setUncapped(true);loop.setUncapped(true);run('frame');run('task');
  hidden=true;run('task');run('frame');hidden=false;run('frame');loop.setUncapped(false);run('task');run('frame');
  loop.stop();run('frame');assert.equal(queue.length,0);assert.deepEqual(renders,[1,2,3,4,5,6,7,8]);
});


test('1080p drawing buffer cap respects device pixels and viewport aspect',()=>{
  const renderer={setDrawingBufferSize(w,h,r){this.css=[w,h];this.ratio=r;this.buffer=[Math.floor(w*r),Math.floor(h*r)];}};
  const cases=[
    [1280,720,1,1280,720],[1920,1080,1,1920,1080],
    [1920,1080,2,1920,1080],[960,540,2,1920,1080],
    [2560,1440,1,1920,1080],[3840,2160,1,1920,1080],
    [1920,1200,1,1728,1080],[2560,1080,1,1920,810],
    [1280,720,.75,960,540],[1600,900,1,1600,900],
  ];
  for(const [w,h,dpr,bw,bh] of cases){
    resizeRenderBuffer(renderer,w,h,dpr);
    assert.deepEqual(renderer.css,[w,h]);assert.deepEqual(renderer.buffer,[bw,bh]);
    assert.ok(renderer.buffer[0]<=RENDER_LIMIT.width&&renderer.buffer[1]<=RENDER_LIMIT.height);
  }
});
