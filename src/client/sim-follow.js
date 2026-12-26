// Client-only camera tracking. Follow the same interpolated pose the renderer
// uses; stable ID lookup tolerates a dense-slot swap. No commands to the owner.
export function createSimFollower(onChange=()=>{}){
  let id=0,slot=-1;
  function stop(){if(!id)return;id=0;slot=-1;onChange(0);}
  function start(next){
    if(!Number.isInteger(next)||next<=0)return false;
    id=next;slot=-1;onChange(id);return true;
  }
  function update(ids,count,previous,current,alpha,target,camera,previousHeight,currentHeight){
    if(!id)return false;
    if(slot<0||slot>=count||ids[slot]!==id)slot=ids.subarray(0,count).indexOf(id);
    if(slot<0){stop();return false;}
    const j=slot*3,x=previous[j]+(current[j]-previous[j])*alpha,z=previous[j+1]+(current[j+1]-previous[j+1])*alpha;
    // Translate camera and orbit target together, preserving zoom/orbit/height.
    camera.x+=x-target.x;camera.z+=z-target.z;target.x=x;target.z=z;
    if(previousHeight&&currentHeight){const y=previousHeight[slot]+(currentHeight[slot]-previousHeight[slot])*alpha;camera.y+=y-target.y;target.y=y;}
    return true;
  }
  return {start,stop,update,get id(){return id;}};
}
