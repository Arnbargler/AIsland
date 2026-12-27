import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {CURTAIN_ATLAS,CURTAIN_STYLES,compileWindows,coveringLabel,curtainRegion,windowHash} from '../src/shared/windows.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {buildCurtainTextures} from '../tools/curtain-textures.js';
import {assertSamePixels,decodeGeneratedPng} from './helpers/generated-png.js';
const config={...DEFAULT_CONFIG,layout:'streets',shops:6,homes:6,count:1,cars:0,buses:0};

test('stable window IDs, initial state, shop fabrics, physical glass and regenerated atlas',()=>{
  const definition=generateWorld(config),buildings=compileWorld(definition).streetGeometry.buildings;
  assert.equal(buildings.length,12);
  const panes=buildings.flatMap(b=>b.windows);
  assert.equal(new Set(panes.map(w=>w.id)).size,panes.length);
  assert.ok(panes.some(w=>w.closed));
  for(const b of buildings){
    assert.ok(b.windows.length>0);
    assert.equal(b.parts.filter(p=>p.material==='glass').length,b.windows.length);
    for(const w of b.windows){
      assert.ok(w.style>=0&&w.style<CURTAIN_STYLES.length);
      assert.ok(b.walls.some(a=>a.id===w.part||a.id.endsWith(':'+w.part)),w.part+' physical glass');
      assert.equal(w.closed,b.kind==='home'&&windowHash(config.seed,w.id)%4===0);
      if(b.kind!=='home'){
        assert.equal(w.style,windowHash(config.seed,w.unit)%8);
        assert.equal(coveringLabel(w.style),'Curtains');
      }
    }
  }
  const reversed=structuredClone(definition);reversed.streets.buildings.reverse();
  assert.deepEqual(compileWorld(reversed).streetGeometry.buildings,buildings);
  const atlas=buildCurtainTextures();
  assert.equal(atlas.image.width,512);assert.equal(atlas.image.height,512);
  assert.equal(CURTAIN_STYLES.length,CURTAIN_ATLAS.columns*CURTAIN_ATLAS.rows);
  for(const [name,bytes] of atlas.files){
    const committed=readFileSync(new URL('../assets/textures/curtains/'+name,import.meta.url));
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(committed),atlas.image,name);
    else assert.equal(committed.toString(),bytes);
  }
});

test('all eight home plans share one covering style and colour across every room and floor',()=>{
  const spec={...config,size:500,seed:42,homes:4,mediumHomes:4,shops:0};
  const homes=compileWorld(generateWorld(spec)).streetGeometry.buildings;
  assert.equal(new Set(homes.map(b=>b.recipe)).size,8);
  assert.ok(homes.some(b=>b.windows.some(w=>w.closed)&&b.windows.some(w=>!w.closed)));
  for(const b of homes){
    assert.equal(new Set(b.windows.map(w=>w.unit)).size,1,b.recipe);
    assert.equal(new Set(b.windows.map(w=>w.style)).size,1,b.recipe);
  }
});

test('units in one building select independent, repeatable coverings regardless of pane order',()=>{
  const parts=['east','west','east','west'].map((unit,i)=>({
    id:'pane-'+i,material:'glass',unit,minX:i,maxX:i+.75,minZ:-.1,maxZ:0
  }));
  const building={id:'apartments',kind:'home',origin:{x:0,z:0},right:{x:1,z:0},front:{x:0,z:1},parts};
  const reverse={...building,parts:[...parts].reverse()};
  const styles=new Set();
  let different=false;
  for(let seed=0;seed<128;seed++){
    const panes=compileWindows(building,8,seed);
    assert.deepEqual(compileWindows(reverse,8,seed).reverse(),panes);
    const [a,b,c,d]=panes;
    assert.notEqual(a.unit,b.unit);
    assert.equal(a.style,c.style);
    assert.equal(b.style,d.style);
    if(a.style!==b.style)different=true;
    for(const w of panes){
      styles.add(CURTAIN_STYLES[w.style].id);
      assert.equal(w.closed,windowHash(seed,w.id)%4===0);
    }
  }
  assert.ok(different);
  assert.deepEqual(styles,new Set(['ivory-linen','sage-stripe','slate-blue','buttercream',
    'venetian-pearl','venetian-maple','venetian-walnut','venetian-oat',
    'vertical-porcelain','vertical-flax','vertical-eucalyptus','vertical-sand']));
});

test('blind tiles have the correct slat direction and crop small panes within atlas gutters',()=>{
  const {image,manifest}=buildCurtainTextures();
  for(const [index,style] of CURTAIN_STYLES.entries()){
    const {x,y,width,height}=manifest.materials[index].atlasRegionPx;
    const [u,v,du,dv]=curtainRegion(index),small=curtainRegion(index,.75,.66);
    assert.deepEqual([u*image.width,(1-v)*image.height,du*image.width,dv*image.height],
      [x+.5,y+height-.5,width-1,height-1]);
    const horizontal=style.pattern==='horizontal',vertical=style.pattern==='vertical';
    assert.equal(small[2]<du,vertical);assert.equal(small[3]<dv,horizontal);
    assert.equal(small[0],u);assert.equal(small[1]+small[3],v+dv);
    if(!horizontal&&!vertical)continue;
    let dx=0,dy=0;
    for(let j=12;j<height-14;j++)for(let i=1;i<width-1;i++){
      const k=3*((y+j)*image.width+x+i);
      dx+=Math.abs(image.data[k]-image.data[k+3]);
      dy+=Math.abs(image.data[k]-image.data[k+image.width*3]);
    }
    assert.ok(horizontal?dy>dx*3:dx>dy*3,style.id);
  }
});

test('one two-triangle pane, shared shader, four flag changes, accurate ray pick and occlusion',async()=>{
  const buildings=structuredClone(compileWorld(generateWorld(config)).streetGeometry.buildings);
  // Exercise each shader family even if this small sample repeats a finish.
  const homes=buildings.filter(b=>b.kind==='home');
  for(const [i,id] of ['venetian-maple','vertical-flax','ivory-linen'].entries()){
    const style=CURTAIN_STYLES.findIndex(s=>s.id===id);
    for(const w of homes[i].windows)w.style=style;
  }
  const curtainTexture=new THREE.Texture(),view=makeBuildingView(buildings,()=>{},async()=>({texture:new THREE.Texture(),tiles:new Map(),padding:16}),{curtainLoader:async()=>curtainTexture});
  try{
    await Promise.resolve();view.group.updateMatrixWorld(true);
    const v=view.windows,total=buildings.reduce((n,b)=>n+b.windows.length,0);
    assert.equal(v.windows.size,total);
    assert.equal(v.meshes.reduce((n,m)=>n+m.geometry.index.count,0),6*total);
    assert.ok(v.meshes.every(m=>m.material===v.material));
    assert.ok(v.material.transparent&&!v.material.depthWrite&&v.material.forceSinglePass);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.phong.vertexShader,fragmentShader:THREE.ShaderLib.phong.fragmentShader};
    v.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/diffuseColor.a = 0\.90/);
    assert.match(shader.fragmentShader,/diffuseColor.a = 0\.16/);
    assert.equal(shader.uniforms.curtainAtlas.value,curtainTexture);
    for(const [kind,type] of [['home','Horizontal blinds'],['home','Vertical blinds'],['home','Curtains'],['shop','Curtains']]){
      const match=w=>coveringLabel(w.style)===type;
      const b=buildings.find(b=>b.kind===kind&&b.windows.some(match));assert.ok(b,kind+' '+type);
      const w=b.windows.find(match),s=v.windows.get(w.id),old=s.closed,flags=s.attribute.array.slice();
      const neighbours=b.windows.filter(p=>p.id!==w.id).map(p=>v.windows.get(p.id));
      const previous=neighbours.map(p=>p.closed);
      assert.ok(v.set(w.id,!old));assert.equal(v.set(w.id,!old),false);
      assert.deepEqual(neighbours.map(p=>p.closed),previous);
      assert.equal(s.attribute.array.filter((x,i)=>x!==flags[i]).length,4);
      const p=b.parts.find(p=>p.id===w.part),center=new THREE.Vector3(w.center.x,(p.minY+p.maxY)/2,w.center.z),n=w.axis==='x'?b.right:b.front;
      const outward=new THREE.Vector3(n.x*w.outward,0,n.z*w.outward);
      // Aim at glass beside the home window's solid central mullion.
      const tangent=w.axis==='x'?b.front:b.right;
      center.addScaledVector(new THREE.Vector3(tangent.x,0,tangent.z),.35);
      const ray=new THREE.Ray(center.clone().addScaledVector(outward,2),outward.clone().negate());
      assert.deepEqual(view.pickWindow(ray),{id:w.id,closed:!old});
      const obstacle=new THREE.Mesh(new THREE.BoxGeometry(.4,.4,.4),new THREE.MeshBasicMaterial());
      obstacle.position.copy(center).addScaledVector(outward,1);obstacle.updateMatrixWorld(true);
      assert.equal(v.pick(ray,[obstacle]),null);obstacle.geometry.dispose();obstacle.material.dispose();
    }
    const id=buildings[0].windows[0].id;v.snapshot([id]);
    assert.deepEqual([...v.windows].filter(([,s])=>s.closed).map(([id])=>id),[id]);
  }finally{view.dispose();curtainTexture.dispose();}
});

test('Sims operate physically reachable panes in homes and shops; arrival action and cooldown',()=>{
  const k=new Kernel(config),c=k.curtains;
  for(const kind of ['home','shop']){
    let reachable;
    for(const [index,l] of k.street.net.links.entries()){
      if(l.kind!=='interior')continue;
      const b=c.buildings.get(l.building);if(b?.kind!==kind)continue;
      for(let x=l.safe.minX+.01;x<=l.safe.maxX;x+=.25)for(let z=l.safe.minZ+.01;z<=l.safe.maxZ;z+=.25){
        k.x[0]=k.prevX[0]=x;k.z[0]=k.prevZ[0]=z;k.walkLink[0]=index;k.grid.move(0,x,z);
        const w=b.windows.find(w=>c.canReach(0,w));
        if(w&&k.street.clear(0,x,z,x,z)){reachable={w,x,z,index};break;}
      }
      if(reachable)break;
    }
    assert.ok(reachable,'reachable '+kind);
    const {w,x,z,index}=reachable;
    k.x[0]=k.prevX[0]=x;k.z[0]=k.prevZ[0]=z;k.walkLink[0]=index;k.grid.move(0,x,z);
    const foreign=[...c.windows.values()].find(s=>s.window.building!==w.building);
    assert.equal(c.setBySim(0,foreign.window.id,!foreign.closed),false);
    const state=c.windows.get(w.id),old=state.closed,n=c.simChanges;
    assert.ok(c.setBySim(0,w.id,!old));assert.equal(c.simChanges,n+1);
    assert.deepEqual([k.x[0],k.z[0]],[x,z]);
    assert.equal(c.drain().changes.find(d=>d.id===w.id).closed,!old);
    // Test the real final-arrival hook with an already reached valid waypoint.
    k.tick+=120*k.config.hz;
    while(windowHash(config.seed,k.id[0]+':'+k.tick+':curtain')%8)k.tick++;
    k.street.assign(0,[{link:index,x,z}]);
    k.street.waypoint(0);
    assert.equal(c.simChanges,n+2);
    // All nearby panes on cooldown must not change on a repeat opportunity.
    for(const p of c.windows.values())if(p.window.building===w.building)p.lastTick=k.tick;
    c.arrived(0);assert.equal(c.simChanges,n+2);
  }
  assert.ok(c.verify());
});
