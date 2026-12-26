// Stable-ID FIFO for expensive, discretionary local navigation evaluations.
// A grant reserves computation, never physical space or a movement outcome.
// Each owner tick reserves at most budget oldest requests; new requests may
// use spare capacity only when no older unreserved request is waiting.
export class DecisionScheduler {
  constructor(budget){
    if(!Number.isInteger(budget)||budget<1)throw Error('Invalid decision budget');
    this.budget=budget;this.pending=new Map();this.granted=new Set();
    this.tick=0;this.available=budget;this.enqueued=0;this.cancelled=0;this.maxServedWait=0;
  }
  beginTick(tick){
    this.tick=tick;this.granted.clear();
    for(const id of this.pending.keys()){
      if(this.granted.size===this.budget)break;
      this.granted.add(id);
    }
    this.available=this.budget-this.granted.size;
  }
  // Waiting requests do not repeatedly enter the scheduling/decision path.
  ready(id){return !this.pending.has(id)||this.granted.has(id);}
  // Returns elapsed queue ticks when served (including zero), null otherwise.
  // Only call once the actor has failed its ordinary physical step.
  request(id){
    if(this.pending.has(id)){
      if(!this.granted.delete(id))return null;
      const wait=this.tick-this.pending.get(id);
      this.pending.delete(id);this.maxServedWait=Math.max(this.maxServedWait,wait);
      return wait;
    }
    if(this.available>0&&this.pending.size===this.granted.size){
      this.available--;return 0;
    }
    this.pending.set(id,this.tick);this.enqueued++;return null;
  }
  cancel(id){
    if(!this.pending.delete(id))return;
    if(this.granted.delete(id))this.available++;
    this.cancelled++;
  }
  wait(id){const queued=this.pending.get(id);return queued===undefined?null:this.tick-queued;}
  stats(hz){
    const oldest=this.pending.values().next().value;
    return {decisionBudget:this.budget,decisionQueue:this.pending.size,
      oldestDecisionWaitSeconds:oldest===undefined?0:(this.tick-oldest)/hz,
      maxServedDecisionWaitSeconds:this.maxServedWait/hz,
      deferred:this.enqueued,cancelledDecisionRequests:this.cancelled};
  }
  verify(valid){
    return this.granted.size+this.available<=this.budget&&this.available>=0&&
      [...this.granted].every(id=>this.pending.has(id))&&
      [...this.pending].every(([id,tick])=>valid(id)&&tick<=this.tick);
  }
  digest(){return [...this.pending];}
}
