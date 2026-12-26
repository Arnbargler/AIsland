import test from 'node:test';
import assert from 'node:assert/strict';
import {DecisionScheduler} from '../src/server/decision-scheduler.js';
import {RECOVERY_POLICY} from '../src/server/pedestrian-recovery.js';

// Saturated scheduling-only workload with the real rotating movement order
// and existing per-actor deadline. Test opportunity, not movement outcomes.
for(const count of [1000,5000,10000])test('fair bounded steering opportunities for '+count+' continuously blocked Sims',()=>{
  const hz=60,budget=Math.ceil(RECOVERY_POLICY.decisionsPerSecond/hz),q=new DecisionScheduler(budget);
  const due=new Uint32Array(count),served=new Uint32Array(count);
  const deadline=Math.ceil(count/budget),ticks=3*(deadline+Math.ceil(RECOVERY_POLICY.decisionInterval*hz)+3);
  let queuedServed=0;
  for(let tick=1;tick<=ticks;tick++){
    q.beginTick(tick);let used=0;
    for(let j=0;j<count;j++){
      const i=(tick+j)%count,id=i+1;
      if(tick<due[i]||!q.ready(id))continue;
      const wait=q.request(id);
      if(wait===null)continue;
      assert.ok(wait<=deadline,'request starved: '+wait);
      due[i]=tick+Math.ceil(RECOVERY_POLICY.decisionInterval*hz)+id%3;
      served[i]++;used++;if(wait>0)queuedServed++;
    }
    assert.ok(used<=budget);
    assert.ok(q.pending.size<=count);
    if(tick===deadline)assert.ok(served.every(n=>n>0),'every actor must be served within the first rotation');
  }
  assert.ok(served.every(n=>n>=2));
  assert.equal(q.enqueued,q.pending.size+queuedServed);
  assert.ok(q.verify(id=>id>=1&&id<=count));
});
test('oldest reservations cannot be stolen by new arrivals; cancellation and inspection are read-only where expected',()=>{
  const q=new DecisionScheduler(2);
  q.beginTick(1);assert.equal(q.request(1),0);assert.equal(q.request(2),0);
  for(const id of [3,4,5])assert.equal(q.request(id),null);
  q.beginTick(2);assert.ok(q.ready(3));assert.ok(q.ready(4));assert.ok(!q.ready(5));
  q.cancel(3);assert.equal(q.request(6),null,'older unreserved requester must precede newcomer');
  assert.equal(q.request(4),1);assert.equal(q.wait(5),1);
  const digest=q.digest();assert.deepEqual(q.stats(60),{decisionBudget:2,decisionQueue:2,oldestDecisionWaitSeconds:1/60,maxServedDecisionWaitSeconds:1/60,deferred:4,cancelledDecisionRequests:1});
  assert.deepEqual(q.digest(),digest);
  q.beginTick(3);assert.equal(q.request(6),1);assert.equal(q.request(5),2);
  assert.equal(q.request(7),null);q.cancel(7);assert.equal(q.pending.size,0);assert.ok(q.verify(()=>true));
});
