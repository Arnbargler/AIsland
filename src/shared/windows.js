// Shared, renderer-independent window/curtain metadata. A unit selects
// one fabric; individual panes retain independent open/closed state.
export const CURTAIN_STYLES=Object.freeze([
  Object.freeze({id:'ivory-linen',color:0xd9c9a5,pattern:'linen'}),
  Object.freeze({id:'sage-stripe',color:0x929e78,pattern:'stripe'}),
  Object.freeze({id:'dusty-rose',color:0xbd8583,pattern:'dot'}),
  Object.freeze({id:'teal-damask',color:0x668d8e,pattern:'diamond'}),
  Object.freeze({id:'ochre-check',color:0xc1a064,pattern:'check'}),
  Object.freeze({id:'slate-blue',color:0x8193ae,pattern:'stripe'}),
  Object.freeze({id:'terracotta',color:0xba8165,pattern:'diamond'}),
  Object.freeze({id:'buttercream',color:0xead6aa,pattern:'dot'})
]);
export const CURTAIN_ATLAS=Object.freeze({tileSize:128,padding:4,columns:4,rows:2,width:512,height:256});
export const GLASS_OPACITY=.16,CURTAIN_OPACITY=.90;
// Separate visual seed; never consume the shared world/Sim movement RNG.
export function windowHash(seed,id){
  let n=(2166136261^seed)>>>0;
  for(let i=0;i<id.length;i++)n=Math.imul(n^id.charCodeAt(i),16777619);
  n^=n>>>16;n=Math.imul(n,0x7feb352d);n^=n>>>15;n=Math.imul(n,0x846ca68b);return (n^(n>>>16))>>>0;
}
export function curtainRegion(style){
  const {tileSize:s,padding:p,columns,width,height}=CURTAIN_ATLAS;
  const col=style%columns,row=Math.floor(style/columns),inner=s-2*p;
  // Inset half a texel; flip top-left PNG coordinates to Three's UV origin.
  return [(col*s+p+.5)/width,1-((row*s+p+inner-.5)/height),(inner-1)/width,(inner-1)/height];
}
export function compileWindows(building,depth,seed){
  const transform=(x,z)=>({x:building.origin.x+building.right.x*x+building.front.x*z,z:building.origin.z+building.right.z*x+building.front.z*z});
  return building.parts.filter(p=>p.material==='glass').map(p=>{
    const x=(p.minX+p.maxX)/2,z=(p.minZ+p.maxZ)/2,thinX=p.maxX-p.minX<p.maxZ-p.minZ;
    const outward=thinX?(x<0?-1:1):(z< -depth/2?-1:1);
    const axis=thinX?'x':'z',unit=building.id+':unit:'+(p.unit??'0'),style=windowHash(seed,unit)%CURTAIN_STYLES.length,id=building.id+':window:'+p.id;
    // Interior face offset allows a reach probe to stop short of the
    // solid glass collision plane. No walk-link or physical shape changes.
    const innerX=thinX?(outward<0?p.maxX+.25:p.minX-.25):x,innerZ=thinX?z:(outward<0?p.maxZ+.25:p.minZ-.25);
    const reachPoints=[.12,.5,.88].map(t=>thinX?transform(innerX,p.minZ+(p.maxZ-p.minZ)*t):transform(p.minX+(p.maxX-p.minX)*t,innerZ));
    return {id,...(p.level?{level:p.level}:{}),building:building.id,unit,part:p.id,axis,outward,style,closed:building.kind==='home'&&windowHash(seed,id)%4===0,
      center:transform(x,z),interaction:transform(innerX,innerZ),reachPoints};
  });
}
