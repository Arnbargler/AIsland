import {firstNames,lastNames} from './resident-names.js';
import {profileHash,residentPersonality} from './personality.js';
import {FURNITURE_CATALOG} from '../shared/furniture.js';

// Initial birth-date anchor matches the civil clock epoch. Age remains
// anchored here until explicit aging/lifecycle policy is implemented.
export const RESIDENT_EPOCH='1955-01-01',INITIAL_BIRTH_DATE='1925-01-01',ROSTER_PAGE=32;
export function ageAt(birthDate,date=RESIDENT_EPOCH){
  return Number(date.slice(0,4))-Number(birthDate.slice(0,4))-Number(date.slice(5)<birthDate.slice(5));
}

// This store owns assignments and partner links. The immutable resource
// catalogue and secondary indexes are keyed by IDs, never dense mover slots.
export class Residents{
  constructor(k){
    this.k=k;this.people=new Map();this.homes=new Map();this.beds=new Map();
    this.bedSlots=new Map();this.bedOwners=new Map();this.members=new Map();
    this.jobs=new Map();this.jobOwners=new Map();
    for(const b of k.world.streetGeometry.buildings){
      const slots=b.slots.filter(s=>s.role==='work');
      // Existing compiled work capability; no recipe-name-specific job controller.
      for(const s of slots){
        const id='job:'+s.id;
        this.jobs.set(id,{id,role:s.job??b.job??'worker',building:b.id,slot:s.id,position:s.position});
      }
      if(b.kind!=='home')continue;
      // A walk-up has one street entrance but several independent households.
      const prefix=b.id+':unit:';
      for(const {id} of b.units??[{id:'0'}]){
        const unit=prefix+id;
        this.homes.set(unit,{id:unit,building:b.id,recipe:b.recipe,beds:[]});
      }
      for(const f of b.furniture){
        const sleep=f.slots.filter(s=>s.role==='sleep');
        if(!sleep.length)continue;
        const capacity=FURNITURE_CATALOG[f.model]?.sleepCapacity;
        if(![1,2].includes(capacity)||sleep.length!==capacity)throw Error('Invalid sleep resource '+f.id);
        const unit=f.unit??prefix+'0',home=this.homes.get(unit);
        if(!home)throw Error('Unknown dwelling for '+f.id);
        const bed={id:f.id,unit,capacity,slots:sleep.map(s=>({id:s.id,position:s.position,link:s.link,level:s.level??0}))};
        home.beds.push(bed.id);this.beds.set(bed.id,bed);
        for(const s of bed.slots)this.bedSlots.set(s.id,{...s,bed:bed.id,unit});
      }
    }
    for(let i=0;i<k.count;i++)this.add(k.id[i]);
    this.generateAssignments();
    if(!this.verifyInitialPairs())throw Error('Invalid generated double-bed pairing');
  }
  add(id){
    if(this.people.has(id))throw Error('Duplicate resident ID');
    const seed=this.k.config.seed,sex=profileHash(seed,id,'sex')%2?'female':'male',given=firstNames[sex];
    const r={id,firstName:given[profileHash(seed,id,'firstName')%given.length],lastName:lastNames[profileHash(seed,id,'lastName')%lastNames.length],
      sex,birthDate:INITIAL_BIRTH_DATE,lifeStatus:'alive',deathDate:null,parentIds:[],partnerId:null,relationship:null,
      traits:residentPersonality(seed,id),home:null,jobId:null};
    this.people.set(id,r);return r;
  }
  traits(id){return this.people.get(id)?.traits;}
  bindBed(r,bed,s){
    if(r.home||this.bedOwners.has(s.id)||s.bed!==bed.id||s.unit!==bed.unit)throw Error('Bed assignment conflict');
    r.home={unitId:bed.unit,bedId:bed.id,slotId:s.id};this.bedOwners.set(s.id,r.id);
    if(!this.members.has(bed.unit))this.members.set(bed.unit,new Set());
    this.members.get(bed.unit).add(r.id);
  }
  bindPair(a,b,kind){
    if(a===b||a.partnerId!==null||b.partnerId!==null||!['married','couple'].includes(kind))throw Error('Relationship conflict');
    a.partnerId=b.id;b.partnerId=a.id;a.relationship=b.relationship=kind;
  }
  generateAssignments(){
    // Pool ordering is deterministic and stable. First reserve complete
    // mixed-sex double beds, then spread single-bed residents across units,
    // then use spare singles. Empty/insufficient housing is explicit.
    const seed=this.k.config.seed,people=[...this.people.values()].sort((a,b)=>profileHash(seed,a.id,'housing')-profileHash(seed,b.id,'housing')||a.id-b.id);
    const pools={male:people.filter(r=>r.sex==='male'),female:people.filter(r=>r.sex==='female')};
    let pos=0,mi=0,fi=0;
    const free=()=>{while(pos<people.length&&people[pos].home)pos++;return people[pos++]??null;};
    for(const bed of this.beds.values())if(bed.capacity===2){
      const a=pools.male[mi],b=pools.female[fi];if(!a||!b)continue;
      mi++;fi++;this.bindBed(a,bed,this.bedSlots.get(bed.slots[0].id));this.bindBed(b,bed,this.bedSlots.get(bed.slots[1].id));
      this.bindPair(a,b,profileHash(seed,a.id,'couple-kind')%2?'married':'couple');
    }
    for(const unit of this.homes.values()){
      if(this.members.has(unit.id))continue;
      const bed=unit.beds.map(id=>this.beds.get(id)).find(b=>b.capacity===1);
      if(!bed)continue;const a=free();if(!a)break;
      this.bindBed(a,bed,this.bedSlots.get(bed.slots[0].id));
    }
    for(const bed of this.beds.values())if(bed.capacity===1&&!this.bedOwners.has(bed.slots[0].id)){
      const a=free();if(!a)break;this.bindBed(a,bed,this.bedSlots.get(bed.slots[0].id));
    }
    // Some cohabiting adults are partners; the rest are roommates. Generated
    // relationships are independent from permanent housing/bed membership.
    for(const ids of this.members.values()){
      const candidates=[...ids].map(id=>this.people.get(id)).filter(r=>r.partnerId===null);
      const a=candidates.find(r=>r.sex==='male'),b=candidates.find(r=>r.sex==='female');
      if(a&&b&&profileHash(seed,a.id,'single-bed-couple')%3!==0)this.bindPair(a,b,profileHash(seed,b.id,'couple-kind')%2?'married':'couple');
    }
    // Assign actual job positions one at a time, favoring nearby homes or
    // initial poses. No assignment creates a reservation, arrival or shift.
    for(const job of this.jobs.values()){
      let best=null,d=Infinity;
      for(const r of this.people.values())if(!r.jobId){
        const i=this.k.slots.get(r.id),p=r.home?this.bedSlots.get(r.home.slotId).position:{x:this.k.x[i],z:this.k.z[i]};
        const distance=(p.x-job.position.x)**2+(p.z-job.position.z)**2;
        if(distance<d){best=r;d=distance;}
      }
      if(!best)break;this.bindJob(best,job);
    }
  }
  bindJob(r,job){
    if(r.jobId||this.jobOwners.has(job.id))throw Error('Job assignment conflict');
    r.jobId=job.id;this.jobOwners.set(job.id,r.id);
  }
  remove(id){
    const r=this.people.get(id);if(!r)return;
    if(r.home){const {unitId,slotId}=r.home;this.bedOwners.delete(slotId);const set=this.members.get(unitId);set.delete(id);if(!set.size)this.members.delete(unitId);}
    if(r.jobId)this.jobOwners.delete(r.jobId);
    const partner=this.people.get(r.partnerId);
    if(partner){partner.partnerId=null;partner.relationship=null;}
    this.people.delete(id);
    // Ordinary removal is not death. Later life-cycle events may archive
    // records separately; do not generate a new mate or auto-fill a freed bed.
  }
  stats(){
    let male=0,paired=0;for(const r of this.people.values()){if(r.sex==='male')male++;if(r.partnerId!==null)paired++;}
    return {total:this.people.size,male,female:this.people.size-male,housed:this.bedOwners.size,unassignedHome:this.people.size-this.bedOwners.size,
      homeUnits:this.homes.size,occupiedUnits:this.members.size,bedPositions:this.bedSlots.size,vacantBeds:this.bedSlots.size-this.bedOwners.size,
      employed:this.jobOwners.size,unassignedJob:this.people.size-this.jobOwners.size,jobPositions:this.jobs.size,vacantJobs:this.jobs.size-this.jobOwners.size,paired};
  }
  summary(r){return {id:r.id,firstName:r.firstName,lastName:r.lastName,sex:r.sex,age:ageAt(r.birthDate)};}
  inspect(id){
    const r=this.people.get(id);if(!r)return null;
    const partner=this.people.get(r.partnerId),home=r.home&&this.homes.get(r.home.unitId),bed=r.home&&this.beds.get(r.home.bedId),s=r.home&&this.bedSlots.get(r.home.slotId),job=r.jobId&&this.jobs.get(r.jobId);
    const work=this.k.activities?.people.get(id);
    return {...this.summary(r),birthDate:r.birthDate,referenceDate:RESIDENT_EPOCH,lifeStatus:r.lifeStatus,deathDate:r.deathDate,parentIds:[...r.parentIds],childIds:[...this.people.values()].filter(other=>other.parentIds.includes(id)).map(other=>other.id),
      partner:partner?{...this.summary(partner),relationship:r.relationship}:null,
      home:home?{unitId:home.id,building:home.building,recipe:home.recipe,bedId:bed.id,bedCapacity:bed.capacity,slotId:s.id,position:s.position,
        members:[...this.members.get(home.id)].filter(n=>n!==id).map(n=>{const other=this.people.get(n);return {...this.summary(other),relationship:r.partnerId===n?r.relationship:'roommate'};})}:null,
      job:job?{...job,status:work?.kind==='work'?(work.phase==='using'?'working':'traveling'):'assigned'}:null};
  }
  page(offset=0){
    const total=this.people.size,start=Math.max(0,Math.min(Math.floor(offset/ROSTER_PAGE)*ROSTER_PAGE,Math.floor(Math.max(0,total-1)/ROSTER_PAGE)*ROSTER_PAGE));
    const participants=[];let n=0;
    for(const r of this.people.values()){
      if(n++<start)continue;const work=this.k.activities?.people.get(r.id);
      participants.push({...this.summary(r),activity:work?.kind??'outdoor',phase:work?.phase??'moving',partner:work?.partner??0,building:work?.venue??null});
      if(participants.length===ROSTER_PAGE)break;
    }
    return {offset:start,limit:ROSTER_PAGE,total,participants};
  }
  verify(){
    if(this.people.size!==this.k.count)return false;
    for(const [id,r] of this.people){
      if(id!==r.id||!this.k.slots.has(id)||!['male','female'].includes(r.sex)||r.lifeStatus!=='alive'||Object.keys(r.traits).length!==15||Object.values(r.traits).some(v=>!Number.isInteger(v)||v<0||v>100))return false;
      if(r.home){const {unitId,bedId,slotId}=r.home,s=this.bedSlots.get(slotId);if(!s||s.unit!==unitId||s.bed!==bedId||this.bedOwners.get(slotId)!==id||!this.members.get(unitId)?.has(id))return false;}
      if(r.jobId&&(!this.jobs.has(r.jobId)||this.jobOwners.get(r.jobId)!==id))return false;
      if(r.partnerId!==null){const p=this.people.get(r.partnerId);if(!p||p===r||p.partnerId!==id||r.relationship!==p.relationship||!['couple','married'].includes(r.relationship))return false;}
      else if(r.relationship!==null)return false;
    }
    for(const [slot,id] of this.bedOwners)if(this.people.get(id)?.home?.slotId!==slot)return false;
    for(const [job,id] of this.jobOwners)if(this.people.get(id)?.jobId!==job)return false;
    for(const [unit,ids] of this.members){if(!this.homes.has(unit)||!ids.size)return false;for(const id of ids)if(this.people.get(id)?.home?.unitId!==unit)return false;}
    return true;
  }
  verifyInitialPairs(){
    // Generation-only policy, NOT a constraint on subsequent adult choices.
    for(const bed of this.beds.values())if(bed.capacity===2){
      const occupants=bed.slots.map(s=>this.people.get(this.bedOwners.get(s.id))).filter(Boolean);
      if(occupants.length!==0&&(occupants.length!==2||occupants[0].sex===occupants[1].sex||occupants[0].partnerId!==occupants[1].id))return false;
    }
    return true;
  }
  digest(){return [[...this.people.values()],[...this.bedOwners],[...this.jobOwners],[...this.members].map(([id,set])=>[id,[...set]])];}
}
