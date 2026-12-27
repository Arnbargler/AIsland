import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {DEFAULT_CONFIG,Kernel} from '../src/server/kernel.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {BUILDING_BASE_Y} from '../src/shared/surface-relief.js';
import {FIXTURES_PER_ROOM} from '../src/shared/lighting.js';
import {legacyWorld} from './legacy-homes.js';
const config={...DEFAULT_CONFIG,layout:'streets',size:300,count:1,homes:6,shops:0,cars:0,buses:0};
const homes=new Kernel(config,legacyWorld(config)).world.streetGeometry.buildings;
const options={themeManaged:true,baseY:BUILDING_BASE_Y};
const v=(p,y)=>new THREE.Vector3(p.x,y+BUILDING_BASE_Y,p.z);

test('clicking an actual lampshade and a wall plate selects its own circuit, with solid occlusion',()=>{
  const view=makeBuildingView(homes,undefined,undefined,options);
  try{
    view.night(true);
    const below=new THREE.Vector3(0,-1,0),models=new Set();
    for(const b of homes)for(const sw of b.lighting.switches){
      const lamp=b.lighting.fixtures.find(f=>f.id===sw.fixture);
      const target=lamp??sw;
      const point=v(target.position,target.local.y),eye=v(sw.approach,1.65);
      const ray=new THREE.Ray(eye,point.clone().sub(eye).normalize());
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on:false},sw.id);
      if(!lamp)continue;
      models.add(lamp.model);
      const overhead=new THREE.Ray(point.clone().addScaledVector(below,-6),below);
      assert.equal(view.pickSwitch(overhead),null,'closed roof blocks picking');
      view.hideRoofs(true);
      assert.deepEqual(view.pickSwitch(overhead),{id:sw.id,on:false});
      assert.equal(view.setLight(sw.circuit,true,eye,12),true);
      assert.deepEqual(view.pickSwitch(ray),{id:sw.id,on:true});
      assert.ok(view.lighting.takeSwitchChanges().has(lamp.id));
      const mesh=view.lighting.group.children.find(m=>m.userData.controlIds?.includes(sw.id));
      const index=mesh.userData.controlIds.indexOf(sw.id);
      assert.equal(mesh.isInstancedMesh,true);assert.equal(mesh.visible,true);
      if(lamp.model==='desk'){
        // The reusable banker's shade must turn with a side-facing desk.
        const desk=b.furniture.find(f=>f.id===lamp.support),pose=new THREE.Matrix4();
        mesh.getMatrixAt(index,pose);
        assert.equal(pose.elements[0],desk.right.x);
        assert.equal(pose.elements[2],desk.right.z);
      }
      assert.equal(mesh.geometry.getAttribute('fixtureOn').getX(index),1);
      const mask=mesh.geometry.getAttribute('shadeGlow').array;
      assert.ok(mask.some(x=>x>0)&&mask.some(x=>x===0));
      assert.equal(view.setLight(sw.circuit,false),true);
      assert.equal(mesh.geometry.getAttribute('fixtureOn').getX(index),0);
      view.hideRoofs(false);
    }
    assert.deepEqual([...models].sort(),['bedside','desk','floor','table']);
  }finally{view.dispose();}
});

test('room fallback keeps the lamp and ceiling independent through handover and window transmission',()=>{
  const b=homes[0],view=makeBuildingView([b],undefined,undefined,options);
  const {lighting}=view,{width,data}=lighting.sourceTexture.image;
  try{
    view.night(true);
    for(const lamp of b.lighting.fixtures.filter(f=>f.support)){
      const ceiling=b.lighting.fixtures.find(f=>f.room===lamp.room&&f.model==='ceiling');
      const zone=lighting.zoneAt(b,lamp.local.x,lamp.local.z);
      const i=(Math.floor(zone/width)*FIXTURES_PER_ROOM*2*width+zone%width)*4,j=i+width*8;
      const window=b.lighting.windows.find(w=>w.room===lamp.room);
      const id=window.id+':out';
      view.setCurtain(window.id,false);
      view.setLight(lamp.circuit,true);
      const source=lighting.activeSources.get(lamp.id);
      assert.equal(source.kind,'lamp');
      assert.equal(source.intensity,lamp.candela);
      assert.ok(source.range<ceiling.range&&source.intensity<27);
      assert.deepEqual(source.position,v(lamp.position,lamp.local.y));
      assert.deepEqual(Array.from(data.slice(j,j+3)),source.position.toArray().map(Math.fround));
      const tint=new THREE.Color(source.color);
      assert.ok(tint.r>tint.g&&tint.g>tint.b);
      assert.deepEqual(Array.from(data.slice(j+4*width,j+4*width+4)),[...tint.toArray(),-source.range].map(Math.fround));
      assert.equal(data[i+3],0);assert.equal(data[j+3],Math.fround(lamp.candela));
      assert.equal(lighting.lodStats().approximateLamps,1);
      const lampOnly=lighting.activeSources.get(id).intensity;
      assert.ok(lampOnly>0);
      view.setLight(ceiling.circuit,true);
      assert.ok(lighting.activeSources.get(id).intensity>lampOnly);
      lighting.setCoverage(new Map([[lamp.id,.5]]));
      assert.equal(data[j+3],Math.fround(lamp.candela*.5));assert.equal(data[i+3],27);
      lighting.setCoverage(new Map([[lamp.id,1]]));
      assert.equal(data[j+3],0);assert.equal(lighting.lodStats().approximateLamps,0);
      lighting.setCoverage(new Map());
      view.setLight(ceiling.circuit,false);
      assert.equal(data[i+3],0);assert.equal(data[j+3],Math.fround(lamp.candela));
      assert.equal(lighting.activeSources.get(id).intensity,lampOnly);
      view.setCurtain(window.id,true);
      assert.ok(lighting.activeSources.get(id).intensity<lampOnly);
      view.setLight(lamp.circuit,false);
      assert.equal(data[j+3],0);assert.equal(lighting.activeSources.has(id),false);
      assert.equal(lighting.lodStats().poweredLamps,0);
    }
  }finally{view.dispose();}
});
