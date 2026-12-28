import * as THREE from 'three';
import {STOREY_HEIGHT as H} from '../shared/storeys.js';
import {SURFACE_HEIGHT,FLOOR_THICKNESS} from '../shared/surface-relief.js';

// The rendered plate and its hit regions share a single layout. Floors
// count upwards, with a second column added for every four stops.
export function controls(e){
  const columns=Math.ceil(e.storeys/4),step=Math.min(.19,(e.carWidth-.52)/columns);
  const buttons=Array.from({length:e.storeys},(_,i)=>({level:i,
    x:(i%columns-(columns-1)/2)*step,y:.94+Math.floor(i/columns)*.19}));
  return {buttons,step,callX:(e.width+e.carWidth)/4,callY:1.22,panelZ:-e.depth-e.wall+.055};
}

// One small, locally painted atlas for the whole town. The car has its
// own baked lighting, including the diffused ceiling and recessed panel.
// No additional point lights, shadow slots or per-elevator canvases.
function makeAtlas(floors){
  const tile=128,cols=8,rows=Math.ceil((16+3*floors)/cols);
  const uv=index=>{
    const x=index%cols,y=Math.floor(index/cols),inset=1/tile;
    return [(x+inset)/cols,1-(y+1-inset)/rows,(x+1-inset)/cols,1-(y+inset)/rows];
  };
  const canvas=globalThis.document?.createElement('canvas');
  // Headless geometry and picking tests use the same UVs.
  if(!canvas)return {uv,map:null};
  canvas.width=cols*tile;canvas.height=rows*tile;
  const c=canvas.getContext?.('2d');
  if(!c)return {uv,map:null};
  function paint(index,colors,vertical=false){
    c.setTransform(1,0,0,1,index%cols*tile,Math.floor(index/cols)*tile);
    const g=c.createLinearGradient(0,0,vertical?0:tile,vertical?tile:0);
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
    c.fillStyle=g;c.fillRect(0,0,tile,tile);
  }
  const label=(value,y,size,color)=>{
    c.fillStyle=color;c.font='bold '+size+'px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(value,64,y,116);
  };
  const charcoal=['#20222a','#0d1418'],brass=['#886340','#f6dea0','#ad7945'];
  paint(0,charcoal,true);paint(1,brass,true);
  paint(2,['#604e42','#968679','#b5ab9a','#9f9180','#736960','#534c48']);
  for(let i=0;i<tile;i+=2){c.fillStyle='rgba(255,255,255,.035)';c.fillRect(0,i,tile,1);}
  c.fillStyle='#3b3630';c.fillRect(0,0,1,tile);c.fillRect(tile-1,0,1,tile);
  c.fillStyle='#494440';c.fillRect(0,tile-6,tile,6);
  paint(3,['#473e36','#8e857b','#5a4a3f'],true);
  paint(4,['#66432e','#ae7850','#92613e','#67422c','#422d23'],true);
  for(let i=1;i<tile;i++){c.fillStyle='rgba(55,22,11,'+(.08+.06*Math.sin(i*38))+')';c.fillRect(i,0,1,tile);}
  paint(5,['#3b3834','#72665c','#47413b'],true);
  paint(6,['#fff1c4','#fffdf5','#fff1c4'],true);
  paint(7,['#5e544b','#aca296','#62574e']);
  paint(8,charcoal);label('SELECT FLOOR',64,65,'#ffe1a1');
  for(const lit of [false,true]){
    const accent=lit?'#ffc05c':'#ffe7bf';
    paint(9+Number(lit),charcoal,true);
    c.lineWidth=4;c.strokeStyle=accent;c.beginPath();c.arc(64,51,37,0,2*Math.PI);c.stroke();
    for(const d of [-1,1]){
      c.beginPath();c.moveTo(50,51+6*d);c.lineTo(64,51+20*d);c.lineTo(78,51+6*d);c.stroke();
    }
    label('CALL',106,21,accent);
  }
  for(let i=0;i<floors;i++){
    paint(16+i,charcoal);label(String(i+1),68,91,'#ffbf54');
    for(const lit of [0,1]){
      paint(16+floors*(1+lit)+i,charcoal);
      c.fillStyle=lit?'#ffd077':'#91877a';c.beginPath();c.arc(64,64,54,0,Math.PI*2);c.fill();
      c.fillStyle=lit?'#f6b854':'#2a2e30';c.beginPath();c.arc(64,64,48,0,Math.PI*2);c.fill();
      label(String(i+1),67,61,lit?'#251a13':'#fff7e0');
    }
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  return {uv,map};
}

// A single draw for all the landings and one enclosed cab per building.
// A transition changes only the affected panels, never every floor mesh.
export function makeElevatorMesh(cars){
  const group=new THREE.Group();group.name='elevators';
  if(!cars.length)return {group,flush(){},dispose(){group.removeFromParent();}};
  const floors=Math.max(...cars.map(s=>s.e.storeys)),{uv,map}=makeAtlas(floors);
  const positions=[],tex=[],indices=[],ends=[];
  let p,t;
  function paint(index,tile){
    const [a,b,c,d]=uv(tile),coords=[a,b,c,b,c,d,a,d];
    if(!t)tex.push(...coords);
    else{t.array.set(coords,index*2);t.addUpdateRange(index*2,8);}
  }
  function drawing(e,level){
    const {center,right:r,front:f}=e;
    function point(x,y,z){
      positions.push(center.x+r.x*x+f.x*z,SURFACE_HEIGHT.floor+H*level+y,center.z+r.z*x+f.z*z);
    }
    // Face towards the hall by default. A nonzero dz makes a side
    // panel, or a nonzero run makes a horizontal surface.
    return (tile,x,y,z,w,h,dz=0,run=0)=>{
      const i=positions.length/3;
      point(x-w/2,y,z-dz/2);point(x+w/2,y,z+dz/2);
      point(x+w/2,y+h,z+dz/2+run);point(x-w/2,y+h,z-dz/2+run);
      paint(i,tile);
      indices.push(i,i+1,i+2,i,i+2,i+3);return i;
    };
  }
  for(let level=0;level<floors;level++){
    for(const car of cars){
      const {e,panel}=car;if(level>=e.storeys)continue;
      const face=drawing(e,level),half=e.width/2,h=e.height-FLOOR_THICKNESS;
      for(const s of [-1,1]){
        face(3,s*(half+.05),0,.012,.1,h);
        face(1,s*(half+.011),0,.014,.022,h);
        face(3,s*(half-.001),0,-e.wall*.5,0,h,e.wall+.022);
      }
      face(3,0,h,.012,e.width+.2,.13);
      face(1,0,h,.014,e.width+.2,.018);
      face(7,0,.004,-e.wall-.08,e.width,0,0,e.wall+.16);
      face(0,0,h+.02,.016,.48,.25);
      const indicator=face(16,0,h+.03,.019,.23,.23);
      face(1,panel.callX,panel.callY-.172,.014,.232,.344);
      const call=face(9,panel.callX,panel.callY-.164,.018,.214,.328);
      const left=face(2,-half/2,0,-e.wall*.5,half,h);
      face(2,half/2,0,-e.wall*.5,half,h);
      (car.landings??=[]).push({indicator,call,left});
    }
    ends.push(indices.length);
  }
  for(const car of cars){
    const {e,panel}=car,half=e.carWidth/2,d=e.depth,back=-e.wall-d,z=back+d/2;
    const first=positions.length/3,start=indices.length,face=drawing(e,0);
    face(5,0,.008,back,e.carWidth,0,0,d);
    face(7,0,2.49,back,e.carWidth,0,0,d);
    face(6,0,2.48,back+.34,e.carWidth-.68,0,0,d-.68);
    for(const s of [-1,1]){
      face(4,s*(half-.008),0,z,0,2.5,d);
      face(3,s*(half-.011),0,z,0,.12,d);
      face(1,s*(half-.04),.88,z,0,.05,d-.25);
      face(4,s*half/2,0,back+.009,half,2.5);
      face(3,s*(e.width+e.carWidth)/4,0,-e.wall-.012,(e.carWidth-e.width)/2,2.5);
    }
    face(3,0,e.height-FLOOR_THICKNESS,-e.wall-.012,e.width,2.5-e.height+FLOOR_THICKNESS);
    const width=Math.ceil(e.storeys/4)*panel.step+.12;
    face(1,0,.69,back+.035,width+.023,1.39);
    face(0,0,.702,back+.045,width,1.366);
    car.indicatorFace=face(16,0,1.75,panel.panelZ,.231,.25);
    face(8,0,1.62,panel.panelZ,width-.07,.097);
    for(const b of panel.buttons)b.face=face(16+floors+b.level,b.x,b.y-.086,panel.panelZ,panel.step,.172);
    car.cabin={first,start,end:indices.length,last:positions.length/3};
  }
  const geo=new THREE.BufferGeometry();
  geo.setIndex(indices);geo.index.setUsage(THREE.DynamicDrawUsage);
  p=new THREE.Float32BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
  t=new THREE.Float32BufferAttribute(tex,2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position',p);geo.setAttribute('uv',t);
  const mat=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,forceSinglePass:true});
  const mesh=new THREE.Mesh(geo,mat);mesh.name='elevator-landings';group.add(mesh);
  geo.computeBoundingSphere();geo.boundingSphere.radius+=4;
  function display(car,level){
    for(const l of car.landings)paint(l.indicator,16+level);
    paint(car.indicatorFace,16+level);
  }
  function buttons(car,stops){
    car.landings.forEach((l,i)=>paint(l.call,stops.includes(i)?10:9));
    for(const b of car.panel.buttons)paint(b.face,16+floors*(stops.includes(b.level)?2:1)+b.level);
  }
  function slide(car,level,fraction){
    const {e:{width,right},landings}=car;
    const offset=width*.5*fraction,start=landings[level].left*3;
    for(let j=0;j<8;j++){
      const i=start+3*j,d=j<4?-offset:offset;
      p.array[i]=positions[i]+d*right.x;p.array[i+2]=positions[i+2]+d*right.z;
    }
    p.addUpdateRange(start,24);
  }
  let cut=Infinity,recut=false;
  function move(car,level){
    const {first,last}=car.cabin;
    for(let i=first*3+1;i<last*3;i+=3)p.array[i]=positions[i]+H*level;
    p.addUpdateRange(first*3,(last-first)*3);recut=true;
  }
  function flush(visible){
    if(cut!==visible||recut&&Number.isFinite(visible)){
      // Static landings are in floor order. Pack only visible cars onto
      // the end of that prefix when inspecting lower floors.
      const end=ends[visible]??ends.at(-1),dst=geo.index.array;
      dst.set(indices);let n=end;
      for(const car of cars)if(car.level<=visible){
        const {start,end}=car.cabin;
        dst.copyWithin(n,start,end);n+=end-start;
      }
      geo.index.needsUpdate=true;geo.setDrawRange(0,n);cut=visible;
    }
    recut=false;
    for(const a of [p,t])if(a.updateRanges.length){
      // A batch outside the frustum may skip uploads for a long time.
      if(a.updateRanges.length>128){a.clearUpdateRanges();a.addUpdateRange(0,a.array.length);}
      a.needsUpdate=true;
    }
  }
  function dispose(){group.removeFromParent();geo.dispose();map?.dispose();mat.dispose();}
  return {group,slide,display,buttons,move,flush,dispose};
}
