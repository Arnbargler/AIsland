import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimFollower} from '../src/client/sim-follow.js';
import {prepareRoster,filterRoster,visibleRosterRange,rosterColumns,ROSTER_ROW_HEIGHT,activityText} from '../src/client/all-sims.js';

test('follow translates camera and target with interpolated stable-ID poses, survives slot swaps and stops on removal',()=>{
  const events=[],follow=createSimFollower(id=>events.push(id));
  const ids=new Uint32Array([5,9,12]),prev=new Float32Array([0,0,0,10,20,0,30,40,0]),curr=new Float32Array([1,1,0,12,24,0,32,42,0]);
  const target={x:10,y:2,z:20},camera={x:17,y:15,z:27};
  assert.equal(follow.start(9),true);
  assert.ok(follow.update(ids,3,prev,curr,.5,target,camera));
  assert.deepEqual(target,{x:11,y:2,z:22});assert.deepEqual(camera,{x:18,y:15,z:29});
  // Orbit/zoom changes the relative offset but follow preserves the adjustment.
  camera.x=target.x-4;camera.z=target.z+12;camera.y=22;
  ids[1]=12;ids[2]=9;prev.set([12,24,0],6);curr.set([14,26,0],6);
  assert.ok(follow.update(ids,3,prev,curr,1,target,camera));
  assert.deepEqual(target,{x:14,y:2,z:26});assert.deepEqual(camera,{x:10,y:22,z:38});
  assert.equal(follow.update(ids,2,prev,curr,1,target,camera),false);
  assert.deepEqual(events,[9,0]);assert.equal(follow.id,0);
  assert.equal(follow.update(ids,2,prev,curr,1,target,camera),false);
  assert.deepEqual(camera,{x:10,y:22,z:38});
});
test('roster sorts names, searches all rows, describes actual actions and bounds visible DOM rows for 10k',()=>{
  const rows=prepareRoster([[8,'Mary','Smith','work','travel'],[3,'John','Brown','work','using'],[9,'Ada','Smith','home','travel'],[5,'','','idle','idle']]);
  assert.deepEqual(rows.map(r=>r.id),[5,3,9,8]);
  assert.deepEqual(filterRoster(rows,'Smith').map(r=>r.id),[9,8]);assert.deepEqual(filterRoster(rows,'#8').map(r=>r.id),[8]);
  assert.deepEqual(filterRoster(rows,'working').map(r=>r.id),[3]);assert.equal(activityText('work','travel'),'Travelling to work');
  assert.equal(activityText('home','travel'),'Travelling home');
  assert.equal(activityText('sit','travel'),'Walking to cafe seat');assert.equal(activityText('sit','using'),'Relaxing at cafe');
  const mid=visibleRosterRange(10000,5000*ROSTER_ROW_HEIGHT,20*ROSTER_ROW_HEIGHT);
  assert.ok(mid.start<=5000&&mid.end>5000&&mid.end-mid.start<=30);
  const end=visibleRosterRange(10000,9990*ROSTER_ROW_HEIGHT,440);assert.equal(end.end,10000);
});

test('roster distinguishes a trip to eat from a local food interaction',()=>{
  const rows=prepareRoster(['home','restaurant','visit','retrieve','dine'].map((kind,i)=>[i+1,'Sim',String(i),kind,'travel']));
  assert.deepEqual(rows.map(r=>r.activity),['Travelling home','Going to restaurant','Going to shop','Going to fridge','Walking to restaurant table']);
  assert.deepEqual(filterRoster(rows,'restaurant table').map(r=>r.id),[5]);
  assert.equal(activityText('dine','using'),'Dining');
});

test('compact roster virtualizes multi-column rows responsively, including last partial row',()=>{
  assert.equal(rosterColumns(1920),8);assert.equal(rosterColumns(1300),5);assert.equal(rosterColumns(200),1);
  const c=5,top=100*ROSTER_ROW_HEIGHT,height=20*ROSTER_ROW_HEIGHT;
  const {start,end}=visibleRosterRange(10000,top,height,c);
  assert.equal(start,96*c);assert.equal(end,124*c);assert.ok(end-start<=140);
  const bottom=visibleRosterRange(10003,1998*ROSTER_ROW_HEIGHT,height,c);
  assert.equal(bottom.end,10003);assert.equal(bottom.start%c,0);
  const names=prepareRoster([[1,'Mary','Smith','work','using','female'],[2,'John','Brown','home','travel','male']]);
  assert.equal(names[0].sex,'male');assert.equal(names[1].sex,'female');
});

test('follow uses the same interpolated surface height as a rendered Sim',()=>{
  const f=createSimFollower(),ids=new Uint32Array([2]),prev=new Float32Array([0,0,0]),curr=new Float32Array([1,0,0]);
  const target={x:0,y:0,z:0},camera={x:4,y:9,z:7};f.start(2);
  f.update(ids,1,prev,curr,.5,target,camera,new Float32Array([0]),new Float32Array([.2]));
  assert.ok(Math.abs(target.y-.1)<1e-6);assert.ok(Math.abs(camera.y-target.y-9)<1e-6);
  assert.equal(target.x,.5);assert.equal(camera.x,4.5);
});
