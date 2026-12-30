import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayRecorder,assessPlay,SAMPLE_LIMITS,movementSubmitted} from '../src/ui/live-performance.js';
import {advanceClock,clockAlpha,createClock,hurryClock} from '../src/core/realtime/clock.js';
import {playReportView} from '../src/ui/play-report.js';
import {checkMeasuredVisits,compare} from '../scripts/compare-performance.mjs';
import {loadSettings} from '../src/ui/settings.js';
test('Response waits until the borrowed tick changes the interpolated position in a submitted frame',()=>{
  const clock=createClock(),start={x:5,z:6},hero={px:4,pz:6,...start};
  // Residual movement from the previous order cannot finish this sample.
  assert.equal(movementSubmitted(start,hero,.5),false);
  assert.ok(hurryClock(clock));
  assert.equal(advanceClock(clock,16),1);
  Object.assign(hero,{px:5,z:6.2});
  assert.equal(movementSubmitted(start,hero,clockAlpha(clock)),false);
  assert.equal(advanceClock(clock,32),0);
  assert.equal(movementSubmitted(start,hero,clockAlpha(clock)),false);
  assert.equal(advanceClock(clock,16),0);
  assert.equal(movementSubmitted(start,hero,clockAlpha(clock)),true);
  // A long frame may have completed two steps and landed on alpha zero.
  assert.equal(movementSubmitted(start,{x:5.2,z:6,px:5.1,pz:6},0),true);
});
function sample({revision='one',tier='performance',view='3d',camera='follow',delay=30,movement=70,contacts=true,heap=1e6,tasks=true}={}){
  let now=2000,callback;
  class Observer{
    static supportedEntryTypes=['longtask'];
    constructor(cb){callback=cb;}
    observe(){}
  }
  const r=createPlayRecorder({clock:()=>now,build:{revision,version:'0.40.0'},Observer:tasks?Observer:null,usedHeap:()=>heap});
  r.begin('ch8-ferry','field');
  const draw=(active=true)=>r.frame({tier,view,camera,width:900,height:500,active,cost:4,resources:()=>({calls:15,triangles:1000})});
  now+=120;draw();if(contacts)r.order();
  const run=(ms=delay)=>{now+=ms;r.step(.5,contacts?[{kind:'hit'}]:[]);r.hud(.35);draw();};
  for(let i=0;i<50;i++)run();
  if(movement!==null)r.movement(movement);
  return {r,run,draw,task:(at,duration)=>callback({getEntries:()=>[{startTime:at,duration}]}),pause:n=>{r.interrupt();now+=n;draw();}};
}
test('active budgets cover p50, p95, p99, movement, sample support and maximum active stalls only',()=>{
  const {r,task,pause,run}=sample();
  const read=()=>r.report().visits.at(-1);
  assert.equal(read().target.meetsTarget,true);assert.equal(read().frame.p99,30);
  assert.equal(read().peakJSHeapBytes,1e6);assert.equal(read().peakResources.calls,15);
  assert.equal(r.report().fromNavigation.fieldReady,2120);assert.equal(read().entryMs,120);
  pause(8000);run();task(7000,2000);assert.equal(read().longTasks.maxMs,0);
  assert.equal(read().frame.max,30);
  task(2200,100);assert.equal(read().target.meetsTarget,true);
  task(2500,101);assert.equal(read().target.stalls,false);
  assert.equal(sample({tier:'balanced'}).r.report().visits[0].target.frame,false);
  assert.equal(sample({movement:101}).r.report().visits[0].target.input,false);
  assert.equal(sample({tasks:false}).r.report().visits[0].target.meetsTarget,null);
  assert.equal(sample({contacts:false,movement:null}).r.report().visits[0].target.active,false);
  assert.equal(assessPlay({...read(),step:{count:20,p95:4.001}}).step,false);
  assert.match(playReportView(r.report()),/ch8-ferry/);
});
test('scene, pause, ring and reset boundaries keep reports bounded and free of input data',()=>{
  const {r,run,draw}=sample();
  for(let i=0;i<1800;i++){run();r.movement(i);r.hud(2);}
  const row=r.report().visits[0];
  assert.equal(row.frame.sampled,SAMPLE_LIMITS.frames);assert.equal(row.movement.sampled,SAMPLE_LIMITS.moves);
  assert.ok(row.movement.p95>1750);
  r.order({name:'private',x:3});assert.ok(!JSON.stringify(r.report()).includes('private'));
  for(let i=0;i<90;i++){r.begin('scene'+i,'camp');draw();r.quality('high','balanced','measured-cost');}
  assert.equal(r.report().visits.length,SAMPLE_LIMITS.visits);assert.equal(r.report().changes.length,SAMPLE_LIMITS.changes);
  r.clear();assert.equal(r.report().visits.length,0);draw();assert.equal(r.report().visits[0].sequence,1);
  r.end();draw();assert.equal(r.report().visits.length,1);
});
test('sustained play includes active steps after a HUD resize but never borrows from a different visit',()=>{
  const first=sample().r.report().visits[0],{scene,tier,view}=first;
  const resized={...first,height:481,orders:0,movement:{count:0}};
  const check=(rows,ids=[scene])=>checkMeasuredVisits(rows,{ids,tier,view,sustain:6});
  check([first,resized]);
  assert.throws(()=>check([first,{...resized,contacts:0}]),/sustained/);
  for(const change of [{tier:'balanced'},{view:'2d'},{scene:'ch1-road'},{camera:'overview'}]){
    assert.throws(()=>check([first,{...resized,...change}]),/settings/);
  }
  const again={...first,sequence:2};
  assert.throws(()=>check([first,again],[scene,scene]),/sustained/);
  assert.throws(()=>check([first,resized],[scene,scene]),/requested encounters/);
  assert.throws(()=>check([first,resized,{...again,orders:0}],[scene,scene]),/moving/);
  assert.throws(()=>check([first,resized,{...again,movement:{count:0}}],[scene,scene]),/moving/);
  check([first,resized,again,{...resized,sequence:2}],[scene,scene]);
});
test('comparison keeps incompatible cameras, views and tiers separate and preserves missing measurements',()=>{
  const a=sample().r.report(),b=sample({revision:'two',delay:20,movement:null}).r.report(),pair=compare(a,b);
  assert.equal(pair.matches[0].changeMs.frameP95,-10);assert.equal(pair.matches[0].changeMs.movementP95,null);
  for(const spec of [{view:'2d'},{camera:'overview'},{tier:'balanced'}]){
    assert.equal(compare(a,sample(spec).r.report()).matches.length,0);
  }
  assert.throws(()=>compare(a,{}));assert.match(pair.candidate,/two/);
});
test('a fixed quality reloads the chosen tier after a previous automatic reduction independently of resolution',()=>{
  const s=loadSettings(JSON.stringify({quality:'performance',qualityChoice:'high',adaptiveQuality:false,adaptiveResolution:true}));
  assert.equal(s.quality,'high');assert.ok(s.adaptiveResolution);assert.equal(s.adaptiveQuality,false);
  assert.ok(loadSettings(JSON.stringify({adaptiveQuality:'off'})).adaptiveQuality);
});
