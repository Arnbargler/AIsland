import {execFileSync} from 'node:child_process';

// Resolve once at startup. The checkout might move while an island is live.
export function gitCommit(){
  try{
    return execFileSync('git',['rev-parse','HEAD'],{
      cwd:new URL('../../',import.meta.url),encoding:'utf8',timeout:1000,stdio:['ignore','pipe','ignore']
    }).trim();
  }catch{return 'unknown';}
}
