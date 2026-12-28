import {legacyWorld} from './legacy-homes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {compileWorld} from '../src/shared/world.js';
import {firstNames,lastNames} from '../src/server/resident-names.js';
import {personality,EXTRA_TRAITS} from '../src/server/personality.js';
import {ageAt,RESIDENT_EPOCH} from '../src/server/residents.js';
import {parseOptions} from '../src/server/index.js';

const config={...DEFAULT_CONFIG,layout:'streets',count:40,shops:8,homes:12,cars:0,buses:0,residents:true};

test('resident generator adopts original names, stable traits, actual capacity, mixed households and independent job assignments',()=>{
  assert.deepEqual([firstNames.male.length,firstNames.female.length,lastNames.length],[33,37,51]);
  assert.equal(ageAt('1925-01-01',RESIDENT_EPOCH),30);
  assert.equal(ageAt('1925-01-02',RESIDENT_EPOCH),29);
  const a=new Kernel(config,legacyWorld(config)),b=new Kernel(config,legacyWorld(config)),r=a.residents;
  assert.equal(a.digest(),b.digest());assert.ok(a.verify());
  const s=r.stats();assert.equal(s.total,40);assert.equal(s.housed,24);assert.equal(s.unassignedHome,16);
  assert.equal(s.occupiedUnits,12);assert.equal(s.employed,8);assert.equal(s.vacantJobs,0);
  assert.ok(s.male>0&&s.female>0);
  const jobs=[...r.jobs.values()];
  assert.equal(jobs.filter(j=>j.role==='bakery-clerk').length,2);
  assert.equal(jobs.filter(j=>j.role==='grocery-clerk').length,2);
  assert.equal(jobs.filter(j=>j.role==='barista').length,2);
  assert.equal(jobs.filter(j=>j.role==='convenience-clerk').length,2);
  for(const b of a.world.streetGeometry.buildings.filter(b=>b.kind==='shop')){
    assert.equal(jobs.find(j=>j.building===b.id).role,({'bakery-v1':'bakery-clerk','willow-foods-v1':'grocery-clerk','roast-king-v1':'barista','quick-mart-v1':'convenience-clerk'})[b.recipe]);
  }
  assert.equal(r.bedOwners.size,24);
  assert.ok([...r.members.values()].some(m=>new Set([...m].map(id=>r.people.get(id).sex)).size===1&&m.size===2),'same-sex roommates allowed');
  assert.ok([...r.people.values()].some(p=>p.partnerId!==null),'generated couple');
  for(const p of r.people.values()){
    assert.ok(firstNames[p.sex].includes(p.firstName));assert.ok(lastNames.includes(p.lastName));
    assert.equal(ageAt(p.birthDate),30);assert.equal(p.lifeStatus,'alive');assert.equal(p.deathDate,null);
    const expected=personality(config.seed,p.id);for(const [key,v] of Object.entries(expected))assert.equal(p.traits[key],v,'legacy trait changed');
    assert.equal(Object.keys(p.traits).length,4+EXTRA_TRAITS.length);
    assert.ok('rebelliousness' in p.traits&&Object.isFrozen(p.traits));
    const data=a.inspectResident(p.id).selected;
    assert.equal(data.identity.firstName,p.firstName);assert.equal(data.identity.lastName,p.lastName);assert.deepEqual(data.traits,p.traits);
    if(p.home){assert.equal(data.identity.home.slotId,p.home.slotId);assert.ok(data.identity.home.members.every(m=>m.id!==p.id));}
    if(p.jobId){assert.equal(data.identity.job.id,p.jobId);assert.equal(data.identity.job.status,'assigned');}
  }
  const roster=a.inspectResidentRoster();
  for(const [id,,,activity,phase] of roster.rows){const d=a.inspectResident(id).selected;assert.equal(d.activity,activity);assert.equal(d.phase,phase);}
  assert.equal(a.inspectResident(0,0).participants.length,32);
  const next=a.inspectResident(40,32);assert.equal(next.roster.offset,32);assert.equal(next.participants.length,8);assert.equal(next.selected.identity.id,40);
  assert.throws(()=>a.inspectResident(9999),/not found/);
  assert.throws(()=>a.inspectResident(0,-1),/offset/);
  assert.ok(!new Kernel({...config,residents:false}).residents);
});

test('double-bed capability compiles and is assigned an opposite-sex pair, singles remain independent; one person cannot fill a double',()=>{
  const c={...config,shops:0,homes:2,count:8},w=legacyWorld(c);
  const placement=w.streets.buildings[0];placement.furniture.find(f=>f.id==='bed-left').model='double-bed-v1';
  const compiled=compileWorld(w).streetGeometry,bed=compiled.buildings.find(b=>b.id===placement.id).furniture.find(f=>f.placement==='bed-left');
  assert.equal(bed.slots.filter(s=>s.role==='sleep').length,2);
  const k=new Kernel(c,w),r=k.residents,assigned=r.beds.get(bed.id);
  assert.equal(r.stats().bedPositions,5);assert.equal(r.stats().housed,5);assert.equal(assigned.capacity,2);
  const people=assigned.slots.map(s=>r.people.get(r.bedOwners.get(s.id)));
  assert.deepEqual(people.map(p=>p.sex).sort(),['female','male']);
  assert.equal(people[0].partnerId,people[1].id);assert.ok(r.verifyInitialPairs());
  assert.ok(k.verify());
  for(const p of people)assert.ok(k.street.routes[k.slots.get(p.id)].at(-1).x===r.bedSlots.get(p.home.slotId).position.x);
  // When one sex is missing no partial initial double assignment is fabricated.
  const single=new Kernel({...c,count:1},w),d=single.residents.beds.get(bed.id);
  assert.ok(d.slots.every(s=>!single.residents.bedOwners.has(s.id)));assert.equal(single.residents.stats().housed,1);
  assert.ok(single.verify());
  k.remove(people[0].id);
  assert.equal(r.people.get(people[1].id).partnerId,null);
  assert.ok(k.verify(),'removal leaves the surviving occupant legitimately assigned');
});

test('stable resident cleanup releases all assignments and does not rename or reassign the swapped mover',()=>{
  const k=new Kernel({...config,count:25,activities:true}),r=k.residents;
  const victim=[...r.people.values()].find(p=>p.home&&p.jobId);
  assert.ok(victim);
  const {id,home,jobId,partnerId}=victim,last=k.id[k.count-1],before=structuredClone(r.people.get(last));
  assert.ok(k.remove(id));assert.ok(!r.people.has(id));assert.ok(!r.bedOwners.has(home.slotId));assert.ok(!r.jobOwners.has(jobId));
  assert.ok(!r.members.get(home.unitId)?.has(id));
  if(partnerId!==null)assert.equal(r.people.get(partnerId).partnerId,null);
  if(last!==id&&last!==partnerId)assert.deepEqual(r.people.get(last),before);
  const newId=k.spawn();assert.ok(newId>25);assert.equal(r.people.get(newId).home,null);assert.equal(r.people.get(newId).jobId,null);
  assert.equal(r.stats().total,25);assert.ok(k.verify());assert.throws(()=>k.inspectResident(id),/not found/);
});

test('resident mode has actual assigned employees and shared traits; clerk physically arrives, jobs remain assigned without activities',()=>{
  const c={...config,size:300,count:8,homes:2,shops:1,pedestrianRecovery:true,activities:true};
  const k=new Kernel(c),r=k.residents,[job]=r.jobs.values(),id=r.jobOwners.get(job.id),i=k.slots.get(id),record=k.activities.people.get(id);
  assert.equal(record.kind,'work');assert.equal(record.phase,'travel');
  assert.strictEqual(record.traits,r.people.get(id).traits);
  assert.equal(k.inspectResident(id).selected.identity.job.status,'traveling');
  for(let t=0;t<24000&&record.phase!=='using';t++){
    k.step();
    if(t%120===0)assert.ok(k.verify());
  }
  assert.equal(record.phase,'using');assert.equal(k.inspectResident(id).selected.identity.job.status,'working');
  assert.ok(Math.hypot(k.x[i]-job.position.x,k.z[i]-job.position.z)<.15);assert.ok(k.verify());
  assert.ok([...k.activities.people.values()].filter(a=>a.kind==='work').every(a=>r.people.get(a.id).jobId===job.id));
  // No job availability / assignment does not require the activity experiment.
  const empty=new Kernel({...config,count:2,shops:0,homes:0,activities:false});
  assert.equal(empty.residents.stats().unassignedHome,2);assert.equal(empty.residents.stats().unassignedJob,2);
  assert.ok(empty.inspectResident(1).selected.identity);assert.ok(empty.verify());
});

test('CLI and config validate resident opt in without changing old default',()=>{
  assert.equal(parseOptions(['--layout=streets','--residents=1'],{}).config.residents,true);
  assert.equal(parseOptions([],{RESIDENTS:'1',LAYOUT:'streets'}).config.residents,true);
  assert.equal(parseOptions([],{ }).config.residents,true);
  assert.equal(parseOptions(['--layout=primitive'],{}).config.residents,undefined);
  assert.throws(()=>parseOptions(['--layout=primitive','--residents=1'],{}),/Resident identities require streets/);
  assert.throws(()=>parseOptions(['--layout=streets','--residents=2'],{}),/residents=0 or 1/);
  assert.throws(()=>validateConfig({...config,residents:'yes'}),/Resident identities require streets/);
});
