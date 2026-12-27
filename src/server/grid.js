// Intrusive spatial buckets: one membership per dense slot; no per-tick allocations.
export class SpatialGrid {
  constructor(bounds,capacity,cellSize=2) {
    this.b=bounds; this.cellSize=cellSize;
    this.width=Math.ceil((bounds.maxX-bounds.minX)/cellSize);
    this.height=Math.ceil((bounds.maxZ-bounds.minZ)/cellSize);
    this.head=new Int32Array(this.width*this.height).fill(-1);
    this.next=new Int32Array(capacity).fill(-1);
    this.prev=new Int32Array(capacity).fill(-1);
    this.cell=new Int32Array(capacity).fill(-1);
    this.candidates=0;
  }
  col(x){return Math.max(0,Math.min(this.width-1,Math.floor((x-this.b.minX)/this.cellSize)));}
  row(z){return Math.max(0,Math.min(this.height-1,Math.floor((z-this.b.minZ)/this.cellSize)));}
  insert(i,x,z){
    const cell=this.col(x)+this.row(z)*this.width, old=this.head[cell];
    this.head[cell]=i; this.cell[i]=cell; this.prev[i]=-1; this.next[i]=old;
    if(old!==-1) this.prev[old]=i;
  }
  remove(i){
    const c=this.cell[i]; if(c<0)return;
    const p=this.prev[i], n=this.next[i];
    if(p<0)this.head[c]=n;else this.next[p]=n;
    if(n>=0)this.prev[n]=p;
    this.cell[i]=this.prev[i]=this.next[i]=-1;
  }
  move(i,x,z){
    if(this.cell[i]===this.col(x)+this.row(z)*this.width)return;
    this.remove(i);this.insert(i,x,z);
  }
  verticallySeparate(i,j,targetHeight){
    return !!this.elevation&&Math.abs((targetHeight??this.elevation(i))-this.elevation(j))>=1.8;
  }
  // Other movers are stationary for this sequential substep. Swept circle test.
  clear(i,x,z,nx,nz,xs,zs,diameter,targetHeight){
    const c0=this.col(Math.min(x,nx)-diameter), c1=this.col(Math.max(x,nx)+diameter);
    const r0=this.row(Math.min(z,nz)-diameter), r1=this.row(Math.max(z,nz)+diameter);
    const vx=nx-x,vz=nz-z,len2=vx*vx+vz*vz, min2=diameter*diameter;
    for(let row=r0;row<=r1;row++) for(let col=c0;col<=c1;col++) {
      for(let j=this.head[row*this.width+col];j!==-1;j=this.next[j]){
        if(j===i)continue;
        this.candidates++;
        const dx=xs[j]-x,dz=zs[j]-z;
        const t=len2===0?0:Math.max(0,Math.min(1,(dx*vx+dz*vz)/len2));
        const qx=dx-t*vx,qz=dz-t*vz;
        if(qx*qx+qz*qz<min2-1e-12&&!this.verticallySeparate(i,j,targetHeight))return false;
      }
    }
    return true;
  }
}
