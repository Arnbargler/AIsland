import {span} from './planar.js';
import {generateStreets,compileStreets} from './streets.js';
import {WALK_RADIUS} from './mobility.js';
// Renderer-independent authored format. All lengths are metres; X/Z horizontal.
export const WORLD_VERSION = 1;
export const RADIUS = WALK_RADIUS;
export const CLEARANCE = 0.65;
export const MAX_POPULATION = 10_000;

export function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function generateWorld({seed = 42, size = 1000, revision = 1, layout = 'primitive', shops = 0, mediumShops = 0, homes = 0, mediumHomes = 0, smallApartments = 0, mediumApartments = 0, curvedRoads=false, irregularRoads=false} = {}) {
  const random = rng(seed ^ 0x45abcd13);
  const h = size / 2;
  if(layout==='streets')return {schemaVersion:2,id:'street-island',revision,seed,bounds:{minX:-h,maxX:h,minZ:-h,maxZ:h},terrain:{type:'flat',y:0},obstacles:[],streets:generateStreets(size,random,shops,homes,curvedRoads,irregularRoads,mediumHomes,rng(seed ^ 0x73a19c),mediumShops,smallApartments,mediumApartments)};
  const obstacles = [
    [-.17, -.13, .10, .045], [.12, .16, .045, .13],
    [.19, -.20, .10, .05], [-.20, .20, .08, .05],
    [0, 0, .05, .075]
  ].map(([x,z,w,d], i) => {
    const cx = (x + (random()-.5)*.015)*size, cz = (z + (random()-.5)*.015)*size;
    return {id: 'block-'+(i+1), minX: cx-w*size/2, maxX: cx+w*size/2,
      minZ: cz-d*size/2, maxZ: cz+d*size/2, height: 2+i*.5};
  });
  return {schemaVersion: WORLD_VERSION, id: 'test-island', revision, seed,
    bounds: {minX:-h,maxX:h,minZ:-h,maxZ:h}, terrain:{type:'flat', y:0}, obstacles};
}
const fail = message => { throw new Error('Invalid world: '+message); };
const finite = v => typeof v === 'number' && Number.isFinite(v);
const uint = v => Number.isInteger(v) && v >= 0 && v <= 0xffffffff;
const identifier = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
function shape(o, keys, name) {
  if (!o || typeof o !== 'object' || Array.isArray(o) ||
      Object.keys(o).length !== keys.length || keys.some(k => !Object.hasOwn(o,k))) fail(name+' fields');
}
function validateBase(w) {
  const street=w?.schemaVersion===2;
  shape(w,['schemaVersion','id','revision','seed','bounds','terrain','obstacles',...(street?['streets']:[])],'root');
  if ((!street && w.schemaVersion !== WORLD_VERSION) || !identifier(w.id) || !uint(w.revision) || !w.revision || !uint(w.seed)) fail('version/id/revision/seed');
  const b = w.bounds;
  shape(b,['minX','maxX','minZ','maxZ'],'bounds');
  if (!Object.values(b).every(finite) || Object.values(b).some(v=>Math.abs(v)>10000) ||
      b.maxX-b.minX < 40 || b.maxZ-b.minZ < 40 || b.maxX-b.minX > 2000 || b.maxZ-b.minZ > 2000) fail('bounds range');
  shape(w.terrain,['type','y'],'terrain');
  if (w.terrain.type !== 'flat' || w.terrain.y !== 0) fail('only flat y=0 supported');
  if (!Array.isArray(w.obstacles) || w.obstacles.length>64) fail('obstacle count');
  const ids = new Set();
  for (const a of w.obstacles) {
    shape(a,['id','minX','maxX','minZ','maxZ','height'],'obstacle');
    if (!identifier(a.id) || ids.has(a.id)) fail('duplicate/invalid obstacle id');
    ids.add(a.id);
    if (![a.minX,a.maxX,a.minZ,a.maxZ,a.height].every(finite) ||
        a.minX>=a.maxX || a.minZ>=a.maxZ || a.height<=0 || a.height>100 ||
        a.minX<b.minX+2*CLEARANCE || a.maxX>b.maxX-2*CLEARANCE ||
        a.minZ<b.minZ+2*CLEARANCE || a.maxZ>b.maxZ-2*CLEARANCE) fail('obstacle dimensions/clearance: '+a.id);
  }
  for (let i=0;i<w.obstacles.length;i++) for (let j=0;j<i;j++) {
    const a=w.obstacles[i], c=w.obstacles[j], gap=2*CLEARANCE;
    if (a.minX<c.maxX+gap && a.maxX>c.minX-gap && a.minZ<c.maxZ+gap && a.maxZ>c.minZ-gap) fail('overlapping obstacle clearance');
  }
  if(street&&w.obstacles.length)fail('street slice does not support obstacle placements yet');
  return w;
}
export function validateWorld(w){validateBase(w);if(w.schemaVersion===2)compileStreets(w.streets,w.bounds,w.seed);return w;}
// Segment vs closed expanded rectangle (conservative square corners).
export function hitsRect(x,z,nx,nz,a,r) {
  if(a.points)return !!span(a,x,z,nx,nz,r);
  let lo=0, hi=1;
  const dx=nx-x, dz=nz-z;
  if (dx===0) { if (x<a.minX-r || x>a.maxX+r) return false; }
  else {
    const t1=(a.minX-r-x)/dx,t2=(a.maxX+r-x)/dx;
    lo=Math.max(lo,Math.min(t1,t2)); hi=Math.min(hi,Math.max(t1,t2));
    if (lo>hi) return false;
  }
  if (dz===0) { if (z<a.minZ-r || z>a.maxZ+r) return false; }
  else {
    const t1=(a.minZ-r-z)/dz,t2=(a.maxZ+r-z)/dz;
    lo=Math.max(lo,Math.min(t1,t2)); hi=Math.min(hi,Math.max(t1,t2));
  }
  return lo<=hi;
}
export function staticClear(world,x,z,nx,nz,r=RADIUS) {
  const b=world.bounds;
  if (Math.min(x,nx)<b.minX+r || Math.max(x,nx)>b.maxX-r ||
      Math.min(z,nz)<b.minZ+r || Math.max(z,nz)>b.maxZ-r) return false;
  for (const a of world.obstacles) {
    if (Math.max(x,nx)<a.minX-r || Math.min(x,nx)>a.maxX+r ||
        Math.max(z,nz)<a.minZ-r || Math.min(z,nz)>a.maxZ+r) continue;
    if (hitsRect(x,z,nx,nz,a,r)) return false;
  }
  return true;
}
export function compileWorld(definition) {
  validateBase(definition);
  const w = structuredClone(definition);
  w.obstacles.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  Object.freeze(w.bounds); Object.freeze(w.terrain);
  for (const a of w.obstacles) Object.freeze(a);
  Object.freeze(w.obstacles);
  const streetGeometry=w.schemaVersion===2?compileStreets(w.streets,w.bounds,w.seed):null;
  if(streetGeometry){
    for(const k of ['nodes','edges','lots',...(w.streets.buildings?['buildings']:[])])w.streets[k].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    // Curve controls and port arrays are authored state, not mutable caches.
    const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}};
    freeze(w.streets);
  }
  Object.freeze(w);
  // Small static visibility graph for this rectangular fixture only, not the future road navigator.
  const corners=[];
  for(const a of w.obstacles) for(const x of [a.minX-CLEARANCE,a.maxX+CLEARANCE])
    for(const z of [a.minZ-CLEARANCE,a.maxZ+CLEARANCE]) corners.push(Object.freeze({x,z}));
  const n=corners.length, dist=new Float64Array(n*n).fill(Infinity), next=new Int16Array(n*n).fill(-1);
  for(let i=0;i<n;i++) for(let j=0;j<n;j++) {
    const a=corners[i], b=corners[j];
    if(i===j || staticClear(w,a.x,a.z,b.x,b.z,RADIUS+.04)) {
      dist[i*n+j]=Math.hypot(a.x-b.x,a.z-b.z); next[i*n+j]=j;
    }
  }
  for(let k=0;k<n;k++) for(let i=0;i<n;i++) for(let j=0;j<n;j++) {
    const d=dist[i*n+k]+dist[k*n+j];
    if(d<dist[i*n+j]) {dist[i*n+j]=d;next[i*n+j]=next[i*n+k];}
  }
  return Object.freeze({definition:w, bounds:w.bounds, obstacles:w.obstacles,corners:Object.freeze(corners),dist,next,...(streetGeometry?{streetGeometry}:{})});
}
