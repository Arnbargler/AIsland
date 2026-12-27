import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {makeSunShadow,sunShadowWeight} from '../src/client/sun-shadow.js';
import {makeLightingView} from '../src/client/lighting-view.js';
import {atlasMaterial} from '../src/client/street-view.js';

const v=(x,y,z)=>new THREE.Vector3(x,y,z);
function setup(){
  const sun=new THREE.DirectionalLight(),view=makeSunShadow(sun),renderer={shadowMap:{}};
  const step=(...args)=>{
    renderer.shadowMap.needsUpdate=sun.shadow.needsUpdate=false;
    view.update(...args.slice(0,3),renderer,...args.slice(3));
    assert.equal(renderer.shadowMap.needsUpdate,sun.shadow.needsUpdate);
    if(sun.shadow.needsUpdate){
      sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
    }
    return sun.shadow.needsUpdate;
  };
  return {sun,view,step};
}
function compile(m){
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
  m.onBeforeCompile(shader);return shader;
}
const origin=v(0,0,0);
const solar=a=>v(Math.cos(a),Math.sin(a)*Math.cos(Math.PI/6),Math.sin(a)*.5);

test('altitude and camera distance fade independently without changing sun brightness',()=>{
  const {sun,step,view}=setup();
  assert.equal(sunShadowWeight(v(0,75,0),origin),1);
  assert.equal(sunShadowWeight(v(0,87.5,0),origin),.5);
  assert.equal(sunShadowWeight(v(0,100,0),origin),0);
  assert.equal(sunShadowWeight(v(90,0,0),origin),1);
  assert.equal(sunShadowWeight(v(105,0,0),origin),.5);
  assert.equal(sunShadowWeight(v(120,0,0),origin),0);
  assert.equal(step(0,v(0,160,0),origin,true),false);
  assert.ok(step(1,v(0,87.5,0),origin,true));
  assert.equal(sun.shadow.intensity,.5);
  assert.equal(step(2,v(0,12,0),origin,true),false);
  assert.equal(sun.shadow.intensity,1);
  assert.equal(step(3,origin,origin,false,true,true),false);
  assert.equal(sun.shadow.intensity,0);
  assert.equal(sun.intensity,1);
  assert.ok(step(4,origin,origin,true));
  assert.deepEqual(view.stats(),{sunWeight:1,sunUpdates:2});
});

test('sun maps sleep while clean and service pending actor changes after the cooldown',()=>{
  const {step}=setup();
  assert.ok(step(0,origin,origin,true));
  assert.equal(step(1000,origin,origin,true),false);
  assert.ok(step(1001,origin,origin,true,false,true));
  assert.equal(step(1002,origin,origin,true,false,true),false);
  assert.equal(step(1250,origin,origin,true),false);
  assert.ok(step(1251,origin,origin,true));
  assert.ok(step(1252,origin,origin,true,true));
  assert.equal(step(1502,origin,origin,true),false);
});

test('sun follows the sky above the shadow envelope and through dawn, sunset and fixed mode',()=>{
  const {sun,view,step}=setup(),p=v(-402,0,373);
  const check=(t,d,expected,enabled=true,eye=p)=>{
    assert.equal(step(t,eye,p,enabled,false,false,d),expected);
    const heading=sun.position.clone().sub(sun.target.position).normalize();
    assert.ok(heading.distanceTo(d??v(1,2,1).normalize())<1e-10);
  };
  check(0,solar(-.1),false);
  check(1,solar(0),false);
  check(2,solar(.08),true);
  assert.ok(sun.shadow.intensity>0&&sun.shadow.intensity<1);
  check(3,solar(.15),true);
  assert.equal(sun.shadow.intensity,1);
  check(4,solar(1),false,false);
  check(5,solar(Math.PI/2),false,true,v(-402,120,373));
  check(6,solar(2),true);
  check(7,solar(2.9),true);
  check(8,solar(Math.PI),false);
  assert.equal(sun.shadow.intensity,0);
  check(9,null,true);assert.equal(sun.shadow.camera.top,42);
  check(10,solar(1),true);assert.ok(sun.shadow.camera.top<42);
  check(11,null,true);assert.equal(sun.shadow.camera.far,170);
  assert.equal(view.stats().sunUpdates,7);
});

test('moving sun shares four depth updates a second with actors and sleeps during a frozen preview',()=>{
  const {sun,view,step}=setup(),p=v(108,0,-35);
  for(let i=0;i<100;i++){
    const d=solar(1+i*.0001);
    assert.equal(step(i*10,p,p,true,false,i===2,d),i%25===0);
    assert.ok(sun.position.clone().sub(sun.target.position).normalize().distanceTo(d)<1e-11);
  }
  assert.equal(view.stats().sunUpdates,4);
  const frozen=solar(1.0099);
  assert.ok(step(1000,p,p,true,false,false,frozen));
  assert.equal(step(3000,p,p,true,false,false,frozen),false);
  assert.ok(step(3001,p,p,true,false,false,solar(2)),'scrub immediately');
  assert.ok(step(3002,p,p,true,true,false,solar(2)),'invalidation');
  const far=v(50,0,-35);
  assert.ok(step(3003,far,far,true,false,false,solar(2)),'recenter');
});

test('rotating sun projects long east/west shadows onto a stable ground grid and keeps distant casters in depth',()=>{
  const {sun,view,step}=setup(),m=new THREE.MeshLambertMaterial(),mesh=new THREE.Mesh(undefined,m);
  view.decorate(mesh);
  const center=compile(m).uniforms.islandSunFocus.value;
  let t=0;
  for(const angle of [.053,.2,Math.PI/2,Math.PI-.2,Math.PI-.053]){
    const d=solar(angle),ground=v(367,0,-421),shade=ground.clone().addScaledVector(d,-3/d.y);
    shade.y=0;
    const pole=ground.clone().setY(3);
    assert.ok(step(t+=500,shade,shade,true,false,false,d));
    const uv=p=>p.clone().applyMatrix4(sun.shadow.matrix);
    const top=uv(pole),foot=uv(shade);
    assert.ok(top.z>0&&top.z<foot.z&&foot.z<1,'caster and receiver inside depth range');
    assert.ok(Math.abs(top.x-foot.x)<1e-9&&Math.abs(top.y-foot.y)<1e-9);
    if(angle<1)assert.ok(shade.x<ground.x);else if(angle>2)assert.ok(shade.x>ground.x);
    const east=uv(shade.clone().add(v(1,0,0)));
    assert.ok(Math.abs(Math.hypot(east.x-foot.x,east.y-foot.y)*84-1)<1e-10);
    for(let i=0;i<50;i++){
      const eye=shade.clone().add(v(.25*i,0,.33*i));
      step(++t,eye,eye,true,false,false,d);
      const focus=uv(eye),fixed=uv(shade);
      for(const axis of ['x','y']){
        assert.ok(Math.abs(center[axis]-focus[axis])<1e-9);
        const delta=(foot[axis]-fixed[axis])*1024;
        assert.ok(Math.abs(delta-Math.round(delta))<1e-8);
      }
    }
  }
  mesh.geometry.dispose();m.dispose();
});

test('sun edge follows continuous focus inside snapped map and static world texels stay aligned',()=>{
  const {sun,view,step}=setup(),m=new THREE.MeshLambertMaterial(),mesh=new THREE.Mesh(undefined,m);
  view.decorate(mesh);
  const center=compile(m).uniforms.islandSunFocus.value;
  let old;
  for(let i=-350;i<=350;i++){
    const focus=v(i*.13,1.65,i*.22);
    step(i+350,focus,focus,true);
    const uv=v(focus.x,0,focus.z).applyMatrix4(sun.shadow.matrix);
    assert.ok(Math.abs(center.x-uv.x)<1e-10&&Math.abs(center.y-uv.y)<1e-10);
    assert.ok(Math.max(Math.abs(uv.x-.5),Math.abs(uv.y-.5))*84+37+2*84/1024<42);
    const fixed=v(20,1,15).applyMatrix4(sun.shadow.matrix);
    if(old)for(const axis of ['x','y']){
      const delta=(old[axis]-fixed[axis])*1024;
      assert.ok(Math.abs(delta-Math.round(delta))<1e-9,'snap by whole texels');
    }
    old=fixed;
  }
  assert.ok(view.stats().sunUpdates>10&&view.stats().sunUpdates<50);
  mesh.geometry.dispose();m.dispose();
});

test('sun edge composes with the room shader, replaced street atlas hooks and shared materials',()=>{
  const {view}=setup(),room=makeLightingView([]),g=new THREE.Group();
  const mat=new THREE.MeshLambertMaterial(),a=new THREE.Mesh(undefined,mat);
  g.add(a,a.clone());room.decorate(mat);
  view.decorate(g);const hook=mat.onBeforeCompile;view.decorate(g);
  assert.equal(mat.onBeforeCompile,hook);
  let shader=compile(mat);
  assert.match(shader.fragmentShader,/irradiance=irradiance\*0.045/);
  assert.match(shader.fragmentShader,/islandSunEdge\(vDirectionalShadowCoord/);
  assert.match(shader.fragmentShader,/directionalLightShadow.shadowIntensity > 0.0/);
  assert.match(shader.fragmentShader,/receiveShadow \) \? getShadow\( spotShadowMap/);
  assert.match(mat.customProgramCacheKey(),/room-light-v4\|sun-edge-v1$/);
  room.unwrap(mat);
  atlasMaterial(mat,{tiles:new Map([['grass',{}]]),padding:16},'grass');
  view.decorate(g);shader=compile(mat);
  assert.match(shader.fragmentShader,/tileRegion/);
  assert.equal(shader.fragmentShader.split('float islandSunEdge(').length,2);
  assert.equal(mat.customProgramCacheKey(),'street-atlas-v1|sun-edge-v1');
  a.geometry.dispose();mat.dispose();room.dispose();
});
