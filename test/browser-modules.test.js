import test from 'node:test';
import assert from 'node:assert/strict';
import {createService} from '../src/server/index.js';
import {DEFAULT_CONFIG} from '../src/server/kernel.js';

// Verify the actual HTTP responses, not local filesystem resolution. A
// missing transitive ES module stops app.js before its WebSocket is opened.
test('all browser entrypoint imports are served as JavaScript, including transitive shared modules',async()=>{
  const s=await createService({config:{...DEFAULT_CONFIG,count:1},port:0,mode:'inline',log:()=>{}});
  try{
    const base='http://127.0.0.1:'+s.address.port;
    const response=await fetch(base+'/');assert.equal(response.status,200);
    const html=await response.text(),map=JSON.parse(html.match(/<script type="importmap">([\s\S]+?)<\/script>/)[1]).imports;
    const entry=html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)?.[1]??html.match(/<script[^>]*src="([^"]+)"[^>]*type="module"/)?.[1];
    assert.ok(entry,'module entrypoint');
    const seen=new Set(),queue=[new URL(entry,base).href];
    for(const url of queue){
      if(seen.has(url))continue;seen.add(url);
      const r=await fetch(url);
      assert.equal(r.status,200,'Missing browser module '+url);
      assert.match(r.headers.get('content-type'),/javascript/);
      const source=await r.text();
      // Static import and re-export declarations in first-party and vendor
      // JS. No dynamic imports in this client graph.
      for(const m of source.matchAll(/^\s*(?:import|export)\s+(?:[^;'"]*?\s+from\s*)?['"]([^'"]+)['"]/gm)){
        const spec=m[1],location=map[spec]??spec;
        assert.ok(location.startsWith('.')||location.startsWith('/'),'Unmapped import '+spec+' from '+url);
        queue.push(new URL(location,url).href);
      }
    }
    for(const required of ['/app.js','/shared/streets.js','/shared/junctions.js','/vendor/three.core.js'])
      assert.ok(seen.has(base+required),required+' was traversed');
    assert.ok(seen.size>20);
    assert.equal((await fetch(base+'/shared/../server/index.js')).status,404);
  }finally{await s.close();}
});
