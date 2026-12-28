import * as THREE from 'three';

// Unit height and a half-unit radius at any yaw. These are templates for
// static batches. Their construction never consumes the world's random stream.
const TAU=2*Math.PI;
const foliage=[0x82a345,0x417859,0x995249,0x72915c];
const petals=[0xffe8c3,0xf39779,0xeab3db,0xffc354];

function ring([x,y,z],radius,n,phase){
  return Array.from({length:n},(_,i)=>{
    const a=phase+i*TAU/n;
    return [x+Math.cos(a)*radius,y,z+Math.sin(a)*radius];
  });
}

function join(face,lower,upper,color,tint=1){
  for(let i=0;i<lower.length;i++){
    const j=(i+1)%lower.length;
    face(lower[i],upper[i],lower[j],color,tint);
    face(lower[j],upper[i],upper[j],color,tint);
  }
}

// Offset the two belts by half a facet so the leaves break up the
// silhouette. The same shape at ground level makes a rounded shrub.
function crown(face,[x,z],bottom,top,radius,n,angle,color,tint){
  const h=top-bottom;
  const lower=ring([x,bottom+h*(bottom===0 ? .105 : .32),z],radius,n,angle);
  const upper=ring([x,bottom+h*.73,z],radius*.9,n,angle+Math.PI/n);
  for(let i=0;i<n;i++){
    lower[i][1]+=h*.09*Math.sin(i*4+angle);
    upper[i][1]+=h*.09*Math.cos(i*3+angle);
  }
  join(face,lower,upper,color,tint);
  for(let i=0;i<n;i++){
    const j=(i+1)%n,dapple=tint+.09*Math.cos(angle+i*4);
    face([x,bottom,z],lower[i],lower[j],color,dapple*.73);
    face([x,top,z],upper[j],upper[i],color,dapple*1.16);
  }
}

function tree(face,variant){
  const bark=new THREE.Color(0x805c43),leaves=new THREE.Color(foliage[variant]);
  // Leave the lower 55% clear except for the trunk (radius <= .065).
  const bend=.022*Math.cos(2*variant);
  const foot=ring([0,0,0],.064,6,0);
  const base=ring([0,.08,0],.043,6,0);
  const trunk=ring([bend,.33,0],.036,6,0);
  const joint=[-bend,.55,-.008],fork=ring(joint,.03,6,0);
  join(face,foot,base,bark);
  join(face,base,trunk,bark);
  join(face,trunk,fork,bark);
  join(face,fork,ring([-.02,.79,.02],.014,6,0),bark);

  if(variant===1){
    // Layered evergreen. The low tier clears the same walking envelope.
    for(let i=0;i<3;i++){
      const y=.56+i*.115,r=.46-i*.095,top=i===2?1:y+.225;
      const skirt=ring([0,y,0],r,10,.35*i),middle=ring([0,y+.068,0],r*.74,10,.35*i);
      for(let j=0;j<10;j++){
        const k=(j+1)%10;
        skirt[j][1]+=.012*(j%2);
        face([0,y+.025,0],skirt[j],skirt[k],leaves,.6);
        face([0,top,0],middle[k],middle[j],leaves,.94+i*.13);
      }
      join(face,skirt,middle,leaves,.78+i*.13);
    }
    return;
  }
  const count=[5,6,5,4][variant];
  for(let i=0;i<count;i++){
    const a=i*TAU/count+variant+.08*Math.sin(i*3);
    const distance=.24+.02*Math.sin(i*7+variant);
    const x=Math.cos(a)*distance,z=Math.sin(a)*distance;
    const bottom=.62+.04*Math.sin(a*3)+(i%2)*.055;
    const top=.85+.05*Math.cos(i*4+variant)+(i%2)*.03;
    join(face,ring(joint,.023,4,a),ring([x,bottom+.1,z],.012,4,a),bark);
    crown(face,[x,z],bottom,top,.49-distance,7,a,leaves,.84+.13*Math.cos(a));
  }
  for(let i=0;i<3;i++){
    const a=i*TAU/3-variant;
    crown(face,[.116*Math.cos(a),.116*Math.sin(a)],.67,1-i*.038,.25,7,a,leaves,1.16-i*.1);
  }
}

function shrub(face,variant){
  const color=new THREE.Color([0x5b833e,0x819c59,0x467963,0x8c923c][variant]);
  crown(face,[0,0],0,1,.34,6,variant,color,1.13);
  for(let i=0;i<3;i++){
    const a=i*TAU/3+variant;
    crown(face,[.235*Math.cos(a),.235*Math.sin(a)],0,.65+.17*Math.cos(2*a),.26,6,a,color,.83+.09*i);
  }
}

function flowers(face,variant){
  const green=new THREE.Color(0x688743),petal=new THREE.Color(petals[variant]);
  const heart=new THREE.Color(variant===3?0x904722:0xd98a32);
  for(let i=0;i<4;i++){
    const a=i*2.4+variant,d=.09+i*.075;
    const x=d*Math.cos(a),z=d*Math.sin(a),y=.94-i*.097;
    const center=[x,y,z];
    join(face,ring([x*.5,0,z*.5],.014,3,a),ring(center,.01,3,a),green);
    const tips=ring([x,y+.06,z],.145,5,a);
    const gaps=ring([x,y+.012,z],.075,5,a+Math.PI/5);
    const disk=ring([x,y+.008,z],.051,4,a);
    for(let j=0;j<5;j++){
      face(center,gaps[j],tips[j],petal,.88);
      face(center,tips[(j+1)%5],gaps[j],petal);
    }
    for(let j=0;j<4;j++)face([x,y+.042,z],disk[(j+1)%4],disk[j],heart);
  }

  // Folded lance-shaped leaves. Give each side a visible face even
  // when the shared opaque material culls back faces.
  for(let i=0;i<10;i++){
    const a=TAU*i/10+variant,x=Math.cos(a),z=Math.sin(a);
    const h=.38+.12*Math.sin(i*4),r=i%2?.34:.46;
    const stem=[0,0,0],tip=[x*r,h,z*r];
    const left=[.2*x-.09*z,h*.76,.2*z+.09*x],right=[.2*x+.09*z,h*.76,.2*z-.09*x];
    face(stem,left,tip,green,1.08);
    face(stem,tip,right,green,.83);
    face(stem,tip,left,green,.74);
    face(stem,right,tip,green,.74);
  }
}

// Shared templates for instanced gardens and upper-floor planter batches.
export function emitPlant(kind,variant,face){
  if(kind==='tree')tree(face,variant);
  else if(kind==='shrub')shrub(face,variant);
  else if(kind==='flowers')flowers(face,variant);
  else throw new RangeError('Unknown garden plant '+kind);
}

export function plantGeometry(kind,variant=0){
  const positions=[],colors=[];
  function face(a,b,c,color,tint=1){
    positions.push(...a,...b,...c);
    for(let i=0;i<3;i++)colors.push(color.r*tint,color.g*tint,color.b*tint);
  }
  emitPlant(kind,variant,face);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}
