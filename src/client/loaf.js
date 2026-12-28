// A rounded, flat-bottomed roll from an octagonal skirt and a tapered
// four-corner crown. Shared by all copies of the display in the batch.
// The bottom rests on its tray, so it needs no underside.
export function addLoaf(batch,b,p,polygon){
  const {minX:x,minY:y,minZ:z,maxX:u,maxY:v,maxZ:w}=p;
  const point=(a,h,c)=>[x+(u-x)*a,y+(v-y)*h,z+(w-z)*c];
  const shape=[[.16,0],[.84,0],[1,.21],[1,.79],[.84,1],[.16,1],[0,.79],[0,.21]];
  const base=shape.map(([a,c])=>point(a,0,c)),rim=shape.map(([a,c])=>point(a,.52,c));
  const top=[point(.2,1,.23),point(.8,1,.23),point(.8,1,.77),point(.2,1,.77)];
  const uv=([x,y,z])=>[x+z,y];
  for(let i=0;i<8;i++){
    const j=(i+1)%8,k=i>>1;
    const out=[shape[i][0]+shape[j][0]-1,0,shape[i][1]+shape[j][1]-1];
    polygon(batch,b,[base[i],base[j],rim[j],rim[i]],out,uv);
    const crown=i%2?[rim[i],rim[j],top[(k+1)%4]]:[rim[i],rim[j],top[(k+1)%4],top[k]];
    polygon(batch,b,crown,[0,1,0],uv);
  }
  polygon(batch,b,top,[0,1,0],([x,,z])=>[x,z]);
}
