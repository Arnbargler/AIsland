import test from 'node:test';
import assert from 'node:assert/strict';
import {createWalkSpace,WALK_RADIUS} from '../src/client/walk-camera.js';
import {WalkingSpace,SURFACE} from '../src/server/walking-space.js';
import {Kernel,DEFAULT_CONFIG} from '../src/server/kernel.js';
import {STREET_PROFILE} from '../src/shared/streets.js';
import {rect,oriented} from '../src/shared/planar.js';

function spaces(solids){
  const bounds=rect(-24,-24,24,24),buildings=[{id:'home',bounds:rect(-5,6,5,14),yard:{solids}}];
  const streetGeometry={buildings,profile:STREET_PROFILE,vehicle:{junctions:[]},
    surfaces:[],cornerTriangles:[],driveways:[],parking:[],approaches:[],crossings:[],lamps:[]};
  return {outdoor:new WalkingSpace({bounds,streetGeometry}),camera:createWalkSpace(bounds,[],undefined,null,buildings)};
}

test('yard fences and trunks block sweeps and camera drops, leaving the opening and grass walkable',()=>{
  const {outdoor,camera}=spaces([
    {id:'fence-left',...rect(-5,-.04,-.65,.04)},{id:'fence-right',...rect(.65,-.04,5,.04)},
    {id:'trunk',...rect(2.8,2.8,3.2,3.2)}
  ]);
  for(const space of [outdoor,camera]){
    assert.equal(space.clear(-2,-9,-2,5),false);
    assert.equal(space.clear(0,-9,0,5),true);
    assert.equal(space.clear(2,3,4,3),false);
  }
  assert.equal(outdoor.surface(0,3),SURFACE.grass);
  assert.equal(outdoor.blockingSolid(-2,-9,-2,5).id,'fence-left');
  assert.equal(outdoor.blockingSolid(2,3,4,3).id,'trunk');
  assert.ok(camera.step(-2,-9,0,14).z<-.04-WALK_RADIUS);
  const p=camera.drop(3,3);
  assert.ok(camera.clear(p.x,p.z));
});

test('angled yard solids use their exact footprint and retain clearance across spatial cells',()=>{
  const a=Math.SQRT1_2;
  // Rightmost corner is just west of the x=0 bucket edge. Both axes
  // expand along the diagonal, reaching farther east than a single radius.
  const r=oriented({x:-.01-.2*Math.SQRT2,z:0},{x:a,z:a},{x:-a,z:a},rect(-.2,-.2,.2,.2));
  const {outdoor,camera}=spaces([{id:'angled',...r}]);
  assert.equal(outdoor.clear(.38,0,.38,0),false);
  assert.equal(outdoor.blockingSolid(.38,0,.38,0).id,'angled');
  assert.equal(camera.clear(.38,0),true);
  for(const space of [outdoor,camera]){
    assert.equal(space.clear(.29,0,.29,0),false);
    assert.equal(space.clear(.28,.52,.28,.7),true);
  }
});

test('all four generated yards block outdoor Sims and the camera while retaining access along the house',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:500,count:1,homes:0,mediumHomes:4,shops:0,
    cars:0,buses:0,curvedRoads:true,irregularRoads:true,freeWalking:true});
  const buildings=k.world.streetGeometry.buildings;
  const camera=createWalkSpace(k.world.bounds,buildings.flatMap(b=>b.walls),undefined,null,buildings);
  assert.equal(new Set(buildings.map(b=>b.recipe)).size,4);
  assert.ok(k.free.outdoor(0));
  for(const {yard,front,right} of buildings){
    assert.ok(yard.solids.length);
    for(const {kind,id,x,z} of yard.items){
      if(['screen','tree','shrub','trough','chair','bench'].includes(kind)){
        assert.equal(k.free.clear(0,x,z,x,z),false,id);
        assert.equal(camera.clear(x,z),false,id);
      }else if(['pavers','deck','step'].includes(kind)){
        assert.ok(k.free.clear(0,x,z,x,z)&&camera.clear(x,z),id);
      }
    }
    for(const {position:{x,z},id} of yard.seats){
      assert.ok(k.free.clear(0,x,z,x,z)&&camera.clear(x,z),id);
    }
    // The last 1.4 m are open across the full width of each design.
    const side=d=>({x:yard.center.x+front.x*(yard.depth/2-.7)+right.x*d,
      z:yard.center.z+front.z*(yard.depth/2-.7)+right.z*d});
    const a=side(-yard.width/2),b=side(yard.width/2);
    assert.ok(k.free.canStep(0,a.x,a.z,b.x,b.z),yard.id);
    assert.ok(camera.clear(a.x,a.z,b.x,b.z),yard.id);
  }
  assert.ok(k.verify());
});
