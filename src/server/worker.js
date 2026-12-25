import {parentPort,workerData} from 'node:worker_threads';
import {Runner} from './runner.js';
const runner=new Runner(workerData.config,msg=>{
  if(msg.type==='snapshot')parentPort.postMessage(msg,[msg.buffer]);
  else parentPort.postMessage(msg);
},{profile:workerData.profile});
parentPort.on('message',msg=>runner.command(msg));
runner.start();
