// Deterministic, purpose-separated profile data; no movement RNG draws.
export const mix=n=>{n=Math.imul(n^(n>>>16),0x21f0aaad);n=Math.imul(n^(n>>>15),0x735a2d97);return (n^(n>>>15))>>>0;};
export const initial=(seed,id)=>mix(seed^Math.imul(id,0x9e3779b1));
export function personality(seed,id){
  const n=initial(seed,id);
  return Object.fromEntries(['curiosity','sociability','chattiness','restlessness'].map((name,i)=>[name,mix(n+i+1)%101]));
}
export const EXTRA_TRAITS=Object.freeze(['friendliness','privacy','patience','persistence','assertiveness','anxiety','laziness','punctuality','cleanliness','frugality','rebelliousness']);
export function profileHash(seed,id,key){
  let n=initial(seed,id);for(let i=0;i<key.length;i++)n=Math.imul(n^key.charCodeAt(i),16777619);
  return mix(n);
}
export function residentPersonality(seed,id){
  return Object.freeze({...personality(seed,id),...Object.fromEntries(EXTRA_TRAITS.map(key=>[key,profileHash(seed,id,'trait:'+key)%101]))});
}
