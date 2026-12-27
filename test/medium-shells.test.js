import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BUILDING_CATALOG,compileBuildings,transformPoint} from '../src/shared/buildings.js';
import {STOREY_HEIGHT} from '../src/shared/storeys.js';
import {exteriorDoorFrames,doorLeafPose,DOOR_HALF_DEPTH,doorHinges,crossesDoor} from '../src/shared/doors.js';
import {oriented,overlap} from '../src/shared/planar.js';
import {roomAt} from '../src/shared/lighting.js';
import {WALK_RADIUS} from '../src/shared/mobility.js';
import {FLOOR_THICKNESS} from '../src/shared/surface-relief.js';
import {HOME_FINISHES} from '../src/shared/home-finishes.js';
import {homeAppearance} from '../src/client/home-appearance.js';
import {makeBuildingView} from '../src/client/building-view.js';

const designs=[
  ['juniper-v1',8,8.8,2,'gable','pine','persimmon'],
  ['canyon-v1',14,10.2,1,'gable','fired-brick','pale-mint'],
  ['driftwood-v1',10.4,8.8,2,'hip','ocean-blue','marigold'],
  ['tern-v1',7.4,8.8,2,'gable','marine-teal','apricot']
];
for(const [id,width,depth,storeys,roof,accent,door] of designs)test(id+' shell, apertures and floor cutaways',()=>{
  const r=BUILDING_CATALOG[id],lot={id:'lot',entrance:{x:0,z:1},sidewalkPort:{x:0,z:3},
    bounds:{minX:-r.fit.width/2,maxX:r.fit.width/2,minZ:3-r.fit.depth,maxZ:3}};
  const [b]=compileBuildings([{id:'home',lot:'lot',recipe:id,appearance:{palette:r.style}}],[lot],new Set());
  const parts=homeAppearance(b);
  assert.equal(new Set(parts.map(p=>p.id)).size,parts.length);
  assert.deepEqual([r.width,r.depth,b.storeys],[width,depth,storeys]);
  assert.equal(parts.find(p=>p.id==='roof-main').kind,roof);
  assert.equal(b.appearance.roles.accent,accent);
  assert.equal(b.appearance.roles.door,door);
  assert.equal(b.door.leaves,1);
  assert.equal(b.door.width,1.10);
  const rear=b.rearDoor,entry=r.navigation.nodes.find(p=>p.id==='rear-inside');
  assert.equal(rear.width,b.door.width);assert.equal(rear.height,b.door.height);
  assert.equal(rear.leaves,1);
  assert.equal(entry.x,r.rearDoor.x);assert.equal(r.rearDoor.z,-depth);
  assert.ok(['kitchen','hall'].includes(roomAt(b,entry.x,entry.z).use));
  assert.ok(r.navigation.links.some(([a,b])=>a===entry.id||b===entry.id));
  const jambs=parts.filter(p=>p.doorSide==='back'&&p.solid);
  assert.equal(jambs.length,2);
  assert.ok(jambs.every(p=>p.minZ < -depth && p.maxZ <= -depth+rear.jambDepth+1e-6));
  assert.ok(Math.abs(jambs[1].minX-jambs[0].maxX-rear.width)<1e-6);
  // Sample the actual inward swing from the pivot to the pull. The rear
  // panel must clear the kitchen, any room divider and the control stances.
  const frame=exteriorDoorFrames(b).find(f=>f.door===rear),[hinge]=doorHinges(rear);
  for(let i=0;i<=18;i++){
    const p=doorLeafPose(frame,hinge,i/18),c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const leaf=oriented(p,{x:c,z:-s},{x:s,z:c},{minX:0,maxX:rear.width,minZ:-DOOR_HALF_DEPTH,maxZ:DOOR_HALF_DEPTH});
    for(const wall of b.walls)if(!wall.level&&!wall.id.includes(':rear-door-'))assert.ok(!overlap(leaf,wall),wall.id);
    for(const target of [...b.lighting.switches,...b.slots])if(!target.level){
      const {x,z}=target.approach??target.position;
      assert.ok(!crossesDoor(frame,i/18,x,z,x,z,WALK_RADIUS),target.id);
    }
  }
  assert.equal(parts.some(p=>p.id==='garage-panel'&&p.solid),!!r.parking[0].garage);
  for(const p of parts)if(p.finishRole)assert.ok(HOME_FINISHES[p.finish],p.id);
  const view=makeBuildingView([b],undefined,undefined,{themeManaged:true});
  try{
    const meshes=view.group.children.filter(m=>m.isMesh&&!m.isInstancedMesh);
    for(const m of meshes)for(const a of Object.values(m.geometry.attributes))
      assert.ok(a.array.every(Number.isFinite),m.material.name);
    const ray=(x,y,z,up=1)=>{
      const q=transformPoint(b,x,z);
      return new THREE.Raycaster(new THREE.Vector3(q.x,y,q.z),new THREE.Vector3(0,up,0))
        .intersectObjects(meshes.filter(m=>m.visible),false)[0]?.point.y;
    };
    const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,x+' versus '+y);
    if(id==='tern-v1'){
      // One continuous slope, including above the downstairs dining window.
      const front=b.windows.filter(w=>w.axis==='z'&&w.outward===1);
      assert.deepEqual(front.map(w=>w.level??0),[0,1,1]);
      assert.equal(parts.find(p=>p.wallSide==='front'&&!p.level).finish,'pale-ash');
      assert.equal(parts.filter(p=>p.id==='garage-cap').length,0);
      assert.equal(b.lighting.fixtures.filter(f=>f.sconce).length,1);
      near(r.door.x+width/2,5.54);
      const heights=[-3,0,3].map(x=>ray(x,r.height+1,-depth/2,-1));
      assert.ok(heights[0]<heights[1]&&heights[1]<heights[2]);
      near(heights[1],(heights[0]+heights[2])/2);
    }
    // Uncovered stairs should have an unobstructed vertical path all
    // the way to the highest ceiling. Other rooms have individual slabs.
    for(const w of b.windows){
      const pane=b.parts.find(p=>p.id===w.part);
      assert.equal(w.level??0,pane.level??0);
      const v=w.axis==='x'?b.right:b.front,t=w.axis==='x'?b.front:b.right;
      const out=new THREE.Vector3(v.x*w.outward,0,v.z*w.outward);
      const eye=new THREE.Vector3(w.center.x+t.x*.18,(pane.minY+pane.maxY)/2,w.center.z+t.z*.18).addScaledVector(out,1);
      assert.equal(view.pickWindow(new THREE.Ray(eye,out.negate()))?.id,w.id);
    }
    const x=r.door.x,z=-1.8;
    near(ray(x,1,z),STOREY_HEIGHT-.04);
    if(b.stairs){
      const s=b.stairs;
      near(ray(s.minX+.6,1.75,s.minZ+.75),2*STOREY_HEIGHT-.04);
      near(ray(x,STOREY_HEIGHT+1,z,-1),STOREY_HEIGHT+FLOOR_THICKNESS);
    }
    view.hideRoofs(true);
    assert.equal(ray(x,STOREY_HEIGHT+1,z),undefined);
    if(b.stairs)near(ray(x,1,z),STOREY_HEIGHT-.04);
    view.hideUpperFloor(true);
    assert.equal(ray(x,1,z),undefined);
    near(ray(x,STOREY_HEIGHT+1,z,-1),FLOOR_THICKNESS);
    for(const f of b.furniture)for(const {mesh,index} of view.furnitureInstances.get(f.id)){
      assert.equal(index<mesh.count,!f.level);
      const m=new THREE.Matrix4();mesh.getMatrixAt(index,m);
      near(m.elements[13],(f.level??0)*STOREY_HEIGHT);
    }
    view.hideUpperFloor(false);view.hideRoofs(false);
    near(ray(x,1,z),STOREY_HEIGHT-.04);
  }finally{view.dispose();}
});
