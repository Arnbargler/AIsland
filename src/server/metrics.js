export function summarize(values){
  if(!values.length)return {n:0,mean:0,p50:0,p95:0,p99:0,max:0};
  const a=Array.from(values).sort((x,y)=>x-y);
  const q=p=>a[Math.max(0,Math.ceil(p*a.length)-1)];
  return {n:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:a.at(-1)};
}
