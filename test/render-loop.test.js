import test from 'node:test';
import assert from 'node:assert/strict';
import {createRenderLoop} from '../src/client/render-loop.js';
test('render cap toggle swaps scheduling mode without duplicating render loops; hidden tab display sync',()=>{
  const queue=[],renders=[],channel={port1:{},port2:{postMessage(){queue.push(['task',()=>channel.port1.onmessage()]);}}};
  let hidden=false,tick=0;
  const loop=createRenderLoop(t=>renders.push(t),{requestFrame:cb=>queue.push(['frame',cb]),channel,hidden:()=>hidden,now:()=>++tick});
  const run=kind=>{assert.equal(queue.length,1);const [k,cb]=queue.shift();assert.equal(k,kind);cb();};
  loop.start();loop.start();run('frame');loop.setUncapped(true);loop.setUncapped(true);run('frame');run('task');
  hidden=true;run('task');run('frame');hidden=false;run('frame');loop.setUncapped(false);run('task');run('frame');
  loop.stop();run('frame');assert.equal(queue.length,0);assert.deepEqual(renders,[1,2,3,4,5,6,7,8]);
});
