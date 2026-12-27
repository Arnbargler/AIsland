import test from 'node:test';
import assert from 'node:assert/strict';
import {daylightAt} from '../src/shared/daylight.js';
import {WorldClock} from '../src/server/world-clock.js';
import {Kernel,DEFAULT_CONFIG,validateConfig} from '../src/server/kernel.js';
import {parseOptions} from '../src/server/index.js';
import {lightPreferences} from '../src/server/lighting.js';

test('24× runs 45 real minutes of light including both transitions and 15 minutes of full night',()=>{
  const clock=new WorldClock(),durations={sunrise:0,day:0,sunset:0,night:0};
  for(let second=0;second<3600;second++){
    const {phase,night,hour,daylight}=clock.snapshot();
    durations[phase]++;
    assert.equal(night,phase==='night');
    assert.equal(daylight,daylightAt(hour).daylight);
    for(let i=0;i<60;i++)clock.step(60);
  }
  assert.deepEqual(durations,{sunrise:150,day:2400,sunset:150,night:900});
  assert.equal(clock.snapshot().time,'07:00:00');
  assert.equal(clock.snapshot().date,'1955-01-02');
  for(const [hour,phase,level] of [[4,'sunrise',0],[4.5,'sunrise',.5],[5,'day',1],
    [13,'day',1],[21,'sunset',1],[21.5,'sunset',.5],[22,'night',0]]){
    const sky=daylightAt(hour);assert.equal(sky.phase,phase);assert.equal(sky.daylight,level);
    assert.equal(sky.progress,(hour-4)/18);
  }
  assert.deepEqual(daylightAt(24),daylightAt(0));
  assert.deepEqual(daylightAt(-.5),daylightAt(23.5));
});

test('daylight settings are validated together, remain centred and do not advance the clock',()=>{
  const clock=new WorldClock(),before=clock.snapshot();
  for(const [key,values] of [['daylightHours',[0,5.5,22.5,12.1,'12',null]],['twilightHours',[0,.2,2.25,'1',null]]]){
    for(const value of values){
      const invalid={[key]:value};
      assert.throws(()=>validateConfig({...DEFAULT_CONFIG,...invalid}));
      assert.throws(()=>clock.setRate(120,invalid));
      assert.deepEqual(clock.snapshot(),before);
    }
  }
  assert.throws(()=>clock.setRate(0,{daylightHours:12,twilightHours:2}));
  assert.deepEqual(clock.snapshot(),before);
  const {config}=parseOptions(['--layout=primitive','--daylight-hours=12.5'],{TWILIGHT_HOURS:'0.75'});
  assert.equal(config.daylightHours,12.5);assert.equal(config.twilightHours,.75);
  const k=new Kernel({...config,count:1});
  assert.equal(k.clock.snapshot().phase,'sunrise');
  assert.equal(k.clock.snapshot().daylight,daylightAt(7,config).daylight);
  for(const [daylightHours,twilightHours] of [[6,2],[22,.25],[12.5,.75]]){
    clock.setRate(24,{daylightHours,twilightHours});clock.setRate(60);
    assert.equal(clock.elapsed,0);assert.equal(clock.daylightHours,daylightHours);assert.equal(clock.twilightHours,twilightHours);
    const {sunrise,sunset,progress}=daylightAt(13,clock);
    assert.equal(progress,.5);assert.equal(sunset-sunrise,daylightHours);
    assert.equal(daylightAt(sunrise+.5*twilightHours,clock).daylight,.5);
    assert.equal(daylightAt(sunset-.5*twilightHours,clock).daylight,.5);
    assert.equal(daylightAt(sunset,clock).phase,'night');
  }
});

test('resident light and curtain decisions use personal brightness thresholds and recheck the live sky at arrival',()=>{
  const k=new Kernel({...DEFAULT_CONFIG,layout:'streets',size:300,count:2,homes:1,shops:0,cars:0,buses:0,residents:true,life:true});
  const l=k.lighting,b=k.world.streetGeometry.buildings[0],slots=k.life.homes.get(b.id),table=slots.find(s=>s.role==='eat');
  const curtain=slots.find(s=>s.device==='curtain');
  const one=l.person(1).preferences,two=l.person(2).preferences;
  assert.deepEqual(one,lightPreferences(k.config.seed,k.residents.people.get(1)));
  assert.notEqual(one.lightThreshold,two.lightThreshold);
  const meal=id=>l.option(id,b.id,'eat',table,true);
  k.clock.units=(20.5-7)*3600*120;
  Object.assign(one,{lightThreshold:.56,outdoorOn:false,curtainsNightClosed:true,curtainsClosed:false});
  two.lightThreshold=.25;
  assert.equal(k.clock.snapshot().phase,'day');
  const lamp=meal(1);assert.equal(lamp.slot.kind,'ceiling');assert.equal(meal(2),null);
  k.curtains.set(curtain.id,false);
  const close=l.option(1,b.id,'awake');assert.equal(close.slot.id,curtain.id);assert.ok(close.on);
  k.clock.setRate(24,{daylightHours:22});
  assert.equal(meal(1),null);
  l.setBySim=k.curtains.setBySim=()=>assert.fail('stale lighting decision reached a physical control');
  assert.equal(l.perform(k.slots.get(1),lamp),false);
  assert.equal(l.perform(k.slots.get(1),close),false);
  k.clock.setRate(24,{daylightHours:12});
  assert.equal(k.clock.snapshot().phase,'night');assert.equal(meal(2).slot.kind,'ceiling');
});
