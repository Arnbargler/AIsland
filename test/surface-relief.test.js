import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateWorld,compileWorld} from '../src/shared/world.js';
import {compileSurfaceRelief,ROAD_CORNER_CHAMFER,SURFACE_HEIGHT as H,BUILDING_BASE_Y,FLOOR_THICKNESS,elevation} from '../src/shared/surface-relief.js';
import {makeStreetView} from '../src/client/street-view.js';
import {makeBuildingView} from '../src/client/building-view.js';
import {createWalkCamera,createWalkSpace,WALK_EYE_HEIGHT} from '../src/client/walk-camera.js';

const world=generateWorld({layout:'streets',size:500,seed:42,shops:6,homes:24});
const c=compileWorld(world).streetGeometry;
const relief=compileSurfaceRelief(c,world.bounds);
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const mid=r=>({x:(r.minX+r.maxX)/2,z:(r.minZ+r.maxZ)/2});
const at=(r,d,s=0)=>({x:r.center.x+r.out.x*d-r.out.z*s,z:r.center.z+r.out.z*d+r.out.x*s});
const y=p=>relief.heightAt(p.x,p.z);
const cornerAt=(ch,u,v)=>({x:ch.origin.x+ch.sx*u,z:ch.origin.z+ch.sz*v});

test('derived relief covers the world exactly with finite planar surfaces, no elevated lane or missing lawn',()=>{
  const area=p=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.z-a.z*b.x;},0)/2;
  let total=0;
  for(const p of relief.patches){
    const a=area(p.points);assert.ok(a>0);total+=a;
    for(const q of p.points){const h=elevation(p,q.x,q.z);assert.ok(Number.isFinite(h)&&h>=-1e-5&&h<=H.floor+1e-5);}
  }
  near(total,500*500,.001);
  for(const l of c.lanes)near(y({x:(l.from.x+l.to.x)/2,z:(l.from.z+l.to.z)/2}),H.road);
  for(const l of c.lamps){near(y(l),H.sidewalk);assert.equal(relief.sample(l.x,l.z).material,'sidewalk-brick');}
  near(y({x:world.bounds.minX+.1,z:world.bounds.minZ+.1}),H.grass);
  for(const p of c.parking){near(y(p.center),H.parking);assert.equal(relief.sample(p.center.x,p.center.z).material,'asphalt');}
  const walls=relief.walls();assert.ok(walls.length>0);
  for(const w of walls){
    assert.equal(w.points.length,4);assert.ok(w.points.every(p=>Number.isFinite(p.y)&&p.y>=-1e-5&&p.y<=H.floor+1e-5));
    assert.ok(Math.max(...w.points.map(p=>p.y))-Math.min(...w.points.map(p=>p.y))>1e-8);
  }
});

test('every driveway and both ends of every crosswalk use continuous lowered curb and sloped paving with raised side flares',()=>{
  assert.equal(relief.ramps.length,c.driveways.length+2*c.crossings.length);
  const dirs=new Set(),kinds=new Set();
  for(const r of relief.ramps){
    dirs.add(r.out.x+','+r.out.z);kinds.add(r.material);
    const sample=(d,s=0)=>y(at(r,d,s));
    // At a cut-back corner, the original ramp may now start farther inland.
    // Its center is still continuous and never higher than the old ramp.
    const trimmed=r.material==='sidewalk-concrete'&&relief.chamfers.some(ch=>{
      const dx=r.center.x-ch.origin.x,dz=r.center.z-ch.origin.z;
      return Math.abs(dx*r.out.x+dz*r.out.z)<1e-5&&
        Math.abs(-dx*r.out.z+dz*r.out.x)<ch.leg+r.width/2;
    });
    if(trimmed){
      let prev=0;
      const depth=c.profile.curb+c.profile.verge+c.profile.walk-c.profile.apron;
      for(let d=.001;d<depth;d+=.02){
        const old=d<c.profile.curb?H.loweredCurb*d/c.profile.curb:
          Math.min(H.sidewalk,H.loweredCurb+(H.sidewalk-H.loweredCurb)*(d-c.profile.curb)/c.profile.verge);
        const h=sample(d);
        assert.ok(h>=prev-1e-5&&h<=old+1e-5,'trimmed ramp must climb smoothly without raising the old surface');
        prev=h;
      }
      near(sample(depth+.001),H.sidewalk);
      continue;
    }
    // Just inside the road mouth, at curb back, halfway through verge,
    // then level with sidewalk. The entire verge keeps its texture.
    near(sample(.001),H.loweredCurb*.001/c.profile.curb);
    near(sample(c.profile.curb),H.loweredCurb);
    near(sample(c.profile.curb+c.profile.verge/2),(H.loweredCurb+H.sidewalk)/2);
    near(sample(r.depth-.001),H.sidewalk-(H.sidewalk-H.loweredCurb)*.001/c.profile.verge);
    const verge=at(r,c.profile.curb+c.profile.verge/2);
    assert.equal(relief.sample(verge.x,verge.z).material,r.material);
    near(sample(c.profile.curb/2,r.width/2),H.sidewalk);
    near(sample(c.profile.curb/2,-r.width/2),H.sidewalk);
    if(r.material==='sidewalk-brick'){
      const sidewalk=at(r,r.depth+c.profile.walk/2);
      near(y(sidewalk),H.sidewalk);assert.equal(relief.sample(sidewalk.x,sidewalk.z).material,'sidewalk-concrete');
    }
  }
  assert.equal(dirs.size,4);assert.deepEqual(kinds,new Set(['sidewalk-brick','sidewalk-concrete']));
});

test('road-facing corners remove a full diagonal asphalt wedge parallel to the existing grass chamfer',()=>{
  const before=JSON.stringify(c);
  const orientations=new Set();
  assert.equal(relief.chamfers.length,c.cornerPockets.length);
  for(const ch of relief.chamfers){
    orientations.add(ch.sx+','+ch.sz);
    near(ch.leg,ROAD_CORNER_CHAMFER);
    const pocket=c.cornerPockets.find(p=>p.id===ch.id.replace(':road-corner:',':corner:'));
    assert.ok(pocket);
    // The diagonal chord has equal X/Z leg lengths, as does the grass edge.
    const [a,b]=ch.points.filter(p=>p!==ch.origin&&(p.x!==ch.origin.x||p.z!==ch.origin.z));
    near(Math.abs(a.x-b.x),Math.abs(a.z-b.z));
    assert.ok(pocket.depth>=ch.leg);
    for(const [u,v] of [[.1,.1],[.2,1.6],[1.6,.2],[.9,.9]]){
      const p=cornerAt(ch,u,v);
      assert.equal(relief.sample(p.x,p.z).material,'asphalt');
      near(y(p),H.road);
    }
    for(const f of [.1,.3,.5,.7,.9]){
      const u=ch.leg*f,v=ch.leg-u;
      // No lip across the new diagonal: a flush edge and continuous ramp.
      near(y(cornerAt(ch,u-.001,v-.001)),H.road);
      near(y(cornerAt(ch,u+.001,v+.001)),H.road,.001);
      const band=cornerAt(ch,u+.06,v+.06);
      assert.equal(relief.sample(band.x,band.z).material,'curb-concrete');
      assert.ok(y(band)>0&&y(band)<H.sidewalk);
    }
    const grassTip=pocket.points[0];
    const onPaving={x:grassTip.x+ch.sx*.8,z:grassTip.z+ch.sz*.8};
    near(y(onPaving),H.sidewalk);
    const outside={x:grassTip.x+ch.sx*(pocket.depth/2+.2),z:grassTip.z+ch.sz*(pocket.depth/2+.2)};
    near(y(outside),H.grass);
  }
  assert.equal(orientations.size,4);
  compileSurfaceRelief(c,world.bounds);
  assert.equal(JSON.stringify(c),before,'presentation compiler must not modify any path, crossing, marking or collision data');
});

test('approaches slope to the raised door threshold, interior height and foundation remain aligned',()=>{
  const orientations=new Set(),occupied=new Map(c.buildings.map(b=>[b.lot,b]));
  for(let i=0;i<c.approaches.length;i++){
    const l=c.lots[i],b=occupied.get(l.id),p=mid(c.approaches[i]);
    near(y(p),(H.sidewalk+(b?H.floor:H.grass))/2);
    if(!b)continue;
    orientations.add(b.front.x+','+b.front.z);
    near(y(mid(b.bounds)),H.floor);
    near(y(b.origin),H.floor);
    assert.equal(b.parts.find(p=>p.id==='floor').maxY,FLOOR_THICKNESS);
    const floor=relief.sample(mid(b.bounds).x,mid(b.bounds).z);
    near(elevation(floor,mid(b.bounds).x,mid(b.bounds).z),BUILDING_BASE_Y);
  }
  assert.equal(orientations.size,4);
});

test('raised terrain mesh matches the height sampler, lamp bases, elevated building group and glass picking',()=>{
  const street=makeStreetView(world,()=>{},undefined,{themeManaged:true});
  const buildings=makeBuildingView(c.buildings,()=>{},undefined,{themeManaged:true,baseY:BUILDING_BASE_Y});
  try{
    street.group.updateMatrixWorld(true);buildings.group.updateMatrixWorld(true);
    const tops=street.group.children.filter(m=>['asphalt','grass','sidewalk-brick','sidewalk-concrete','curb-concrete'].includes(m.material.name));
    const ray=new THREE.Raycaster();
    const points=[...relief.ramps.slice(0,6).flatMap(r=>[at(r,.08),at(r,.45),at(r,.95)]),...relief.chamfers.slice(0,4).flatMap(ch=>[cornerAt(ch,.9,.9),cornerAt(ch,1.08,1.08),cornerAt(ch,1.5,1.5)]),...c.parking.slice(0,4).map(p=>p.center),...c.approaches.slice(0,3).map(mid),{x:world.bounds.minX+.1,z:world.bounds.minZ+.1}];
    for(const p of points){
      ray.set(new THREE.Vector3(p.x,3,p.z),new THREE.Vector3(0,-1,0));
      const hit=ray.intersectObjects(tops)[0];assert.ok(hit,'missing surface');
      near(hit.point.y,y(p),.00015);
      assert.ok(hit.face.normal.y>0);
    }
    // A curb has an actual near-vertical outward face, not just a floating top.
    const regular=c.surfaces.find(r=>r.material==='curb-concrete'&&Math.max(r.maxX-r.minX,r.maxZ-r.minZ)>4);
    const p=mid(regular),alongX=regular.maxX-regular.minX>regular.maxZ-regular.minZ;
    const sides=alongX?[{x:p.x,z:regular.minZ-.3},{x:p.x,z:regular.maxZ+.3}]:[{x:regular.minX-.3,z:p.z},{x:regular.maxX+.3,z:p.z}];
    const start=sides.find(q=>Math.abs(y(q)-H.road)<1e-5);assert.ok(start);
    const direction=new THREE.Vector3(p.x-start.x,0,p.z-start.z).normalize();
    ray.set(new THREE.Vector3(start.x,H.sidewalk/2,start.z),direction);
    const hit=ray.intersectObjects(tops)[0];assert.ok(hit&&hit.distance<1);near(hit.face.normal.y,0);
    const pole=street.group.children.find(m=>m.isInstancedMesh),m=new THREE.Matrix4();pole.getMatrixAt(0,m);near(m.elements[13],H.sidewalk);
    near(buildings.group.position.y,BUILDING_BASE_Y);
    for(const kind of ['shop','home']){
      const b=c.buildings.find(b=>b.kind===kind),w=b.windows[0],p=b.parts.find(p=>p.id===w.part);
      const center=new THREE.Vector3(w.center.x,BUILDING_BASE_Y+(p.minY+p.maxY)/2,w.center.z);
      const n=w.axis==='x'?b.right:b.front,t=w.axis==='x'?b.front:b.right;
      const outward=new THREE.Vector3(n.x*w.outward,0,n.z*w.outward);
      center.addScaledVector(new THREE.Vector3(t.x,0,t.z),.35);
      assert.equal(buildings.pickWindow(new THREE.Ray(center.clone().addScaledVector(outward,2),outward.clone().negate()))?.id,w.id);
      // Furniture and shell both inherit the same elevation, preserving their transforms.
      const f=b.furniture[0],instance=buildings.furnitureInstances.get(f.id)[0];
      near(instance.mesh.matrixWorld.elements[13],BUILDING_BASE_Y);
    }
  }finally{street.dispose();buildings.dispose();}
});

test('first-person camera follows a real driveway slope and raised sidewalk without altering horizontal motion',()=>{
  const r=relief.ramps.find(r=>r.material==='sidewalk-brick'),start=at(r,-.25),space=createWalkSpace(world.bounds,[]);
  const camera=createWalkCamera(space,start,r.out,relief.heightAt);
  near(camera.pose().y,WALK_EYE_HEIGHT);
  const keys=new Set(['w']);for(let n=0;n<20;n++)camera.move(keys,.05);
  const p=camera.pose();near(Math.hypot(p.x-start.x,p.z-start.z),1.8);
  assert.ok(p.y>WALK_EYE_HEIGHT+.1&&p.y<=WALK_EYE_HEIGHT+H.sidewalk+.001);
  for(let n=0;n<20;n++)camera.move(new Set(),.05);
  near(camera.pose().y,WALK_EYE_HEIGHT+H.sidewalk,.00015);
});
