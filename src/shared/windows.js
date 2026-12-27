// Keep the original fabric order for unit-wide shop curtains. Home rooms
// choose from a quieter subset and the two new families of blinds.
const fabrics=[
  Object.freeze({id:'ivory-linen',color:0xd9c9a5,pattern:'linen'}),
  Object.freeze({id:'sage-stripe',color:0x929e78,pattern:'stripe'}),
  Object.freeze({id:'dusty-rose',color:0xbd8583,pattern:'dot'}),
  Object.freeze({id:'teal-damask',color:0x668d8e,pattern:'diamond'}),
  Object.freeze({id:'ochre-check',color:0xc1a064,pattern:'check'}),
  Object.freeze({id:'slate-blue',color:0x8193ae,pattern:'stripe'}),
  Object.freeze({id:'terracotta',color:0xba8165,pattern:'diamond'}),
  Object.freeze({id:'buttercream',color:0xead6aa,pattern:'dot'})
];
export const CURTAIN_STYLES=Object.freeze([
  ...fabrics,
  Object.freeze({id:'venetian-pearl',color:0xebe8de,pattern:'horizontal'}),
  Object.freeze({id:'venetian-maple',color:0xd8ab75,pattern:'horizontal'}),
  Object.freeze({id:'venetian-walnut',color:0x986b4c,pattern:'horizontal'}),
  Object.freeze({id:'venetian-oat',color:0xd9cbb5,pattern:'horizontal'}),
  Object.freeze({id:'vertical-porcelain',color:0xeeeae1,pattern:'vertical'}),
  Object.freeze({id:'vertical-flax',color:0xd5bf9f,pattern:'vertical'}),
  Object.freeze({id:'vertical-eucalyptus',color:0xa2b4a9,pattern:'vertical'}),
  Object.freeze({id:'vertical-sand',color:0xe5d6bc,pattern:'vertical'})
]);
export const CURTAIN_ATLAS=Object.freeze({tileSize:128,padding:4,columns:4,rows:4,width:512,height:512});
export function coveringLabel(styleIndex){
  const {pattern}=CURTAIN_STYLES[styleIndex];
  return pattern==='horizontal'?'Horizontal blinds':pattern==='vertical'?'Vertical blinds':'Curtains';
}
const indices=match=>CURTAIN_STYLES.flatMap((s,i)=>match(s)?[i]:[]);
const linen=indices(s=>['ivory-linen','sage-stripe','slate-blue','buttercream'].includes(s.id));
const horizontal=indices(s=>s.pattern==='horizontal'),vertical=indices(s=>s.pattern==='vertical');
const byUse={
  living:[vertical,vertical,linen,horizontal],
  bedroom:[linen,linen,horizontal,vertical],
  kitchen:[horizontal,horizontal,vertical],
  bath:[horizontal],garage:[horizontal],hall:[horizontal,vertical,linen]
};
// Reuse the light compiler's exact room assignment, including upper floors
// and stairwell windows that share a single room. Keep pane state separate.
export function assignHomeCoverings(building,seed){
  const rooms=new Map(building.lighting.rooms.map(r=>[r.id,r]));
  const panes=new Map(building.lighting.windows.map(w=>[w.id,rooms.get(w.room)]));
  for(const w of building.windows){
    const room=panes.get(w.id),choices=byUse[room.use]??byUse.hall;
    const key=w.unit+':covering:'+room.room;
    const family=choices[windowHash(seed,key)%choices.length];
    w.style=family[windowHash(seed,key+':finish')%family.length];
  }
}
export const GLASS_OPACITY=.16,CURTAIN_OPACITY=.90;
// Separate visual seed; never consume the shared world/Sim movement RNG.
export function windowHash(seed,id){
  let n=(2166136261^seed)>>>0;
  for(let i=0;i<id.length;i++)n=Math.imul(n^id.charCodeAt(i),16777619);
  n^=n>>>16;n=Math.imul(n,0x7feb352d);n^=n>>>15;n=Math.imul(n,0x846ca68b);return (n^(n>>>16))>>>0;
}
export function curtainRegion(style,widthMetres=Infinity,heightMetres=Infinity){
  const {tileSize:s,padding:p,columns,width,height}=CURTAIN_ATLAS;
  const col=style%columns,row=Math.floor(style/columns),inner=s-2*p;
  // Inset half a texel; flip top-left PNG coordinates to Three's UV origin.
  const u=(col*s+p+.5)/width,vTop=1-(row*s+p+.5)/height;
  const {pattern}=CURTAIN_STYLES[style];
  // Crop a full-size blind to fit small openings instead of squeezing a
  // picture window's worth of vanes into the bathroom transom.
  const across=pattern==='vertical'?Math.min(1,widthMetres/2.88):1;
  const down=pattern==='horizontal'?Math.min(1,heightMetres/1.92):1;
  const du=(inner-1)*across/width,dv=(inner-1)*down/height;
  return [u,vTop-dv,du,dv];
}
export function compileWindows(building,depth,seed){
  const transform=(x,z)=>({x:building.origin.x+building.right.x*x+building.front.x*z,z:building.origin.z+building.right.z*x+building.front.z*z});
  return building.parts.filter(p=>p.material==='glass').map(p=>{
    const x=(p.minX+p.maxX)/2,z=(p.minZ+p.maxZ)/2,thinX=p.maxX-p.minX<p.maxZ-p.minZ;
    const outward=thinX?(x<0?-1:1):(z< -depth/2?-1:1);
    const axis=thinX?'x':'z',unit=building.id+':unit:'+(p.unit??'0'),style=windowHash(seed,unit)%fabrics.length,id=building.id+':window:'+p.id;
    // Interior face offset allows a reach probe to stop short of the
    // solid glass collision plane. No walk-link or physical shape changes.
    const innerX=thinX?(outward<0?p.maxX+.25:p.minX-.25):x,innerZ=thinX?z:(outward<0?p.maxZ+.25:p.minZ-.25);
    const reachPoints=[.12,.5,.88].map(t=>thinX?transform(innerX,p.minZ+(p.maxZ-p.minZ)*t):transform(p.minX+(p.maxX-p.minX)*t,innerZ));
    return {id,...(p.level?{level:p.level}:{}),building:building.id,unit,part:p.id,axis,outward,style,closed:building.kind==='home'&&windowHash(seed,id)%4===0,
      center:transform(x,z),interaction:transform(innerX,innerZ),reachPoints};
  });
}
