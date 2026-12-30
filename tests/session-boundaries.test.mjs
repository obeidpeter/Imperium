import test from 'node:test';
import assert from 'node:assert/strict';
import {createSaveCoordinator} from '../src/ui/save-coordinator.js';
import {createSessionOwner} from '../src/ui/session-owner.js';
import {createScreenNavigation} from '../src/ui/screen-navigation.js';

function pending(){
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
function controller(options={}){
  const writes=[],changes=[],published=[],reported=[],busy=[];
  const api=createSaveCoordinator({now:()=>42,saveLocal:async s=>{writes.push(s);return 'saved';},
    update:x=>changes.push(x),onBusyChange:active=>busy.push(active),publish:s=>published.push(s),report:s=>reported.push(s),...options});
  return {api,writes,changes,published,reported,busy};
}
test('a write acknowledges only its own revision and an external edit wins a delayed acknowledgement',async()=>{
  const wait=pending(),s={chapter:4,turn:1},c=controller({saveLocal:()=>wait.promise});
  c.api.reset(s,{initial:true});assert.equal(c.api.read().lastSaved,'');
  const saving=c.api.gate.run(()=>c.api.persist(s));
  assert.ok(c.api.read().saving);assert.equal(c.api.dirty(s),false);
  s.turn++;wait.resolve('first');assert.ok((await saving).ok);
  assert.ok(c.api.dirty(s));assert.equal(c.api.read().lastSaved,'first');
  const blocked=c.api.gate.run(()=>c.api.persist(s));assert.ok(c.api.external());
  assert.deepEqual(await blocked,{ok:false,superseded:true});
  const result=await c.api.persist(s);assert.equal(result.error.code,'SAVE_CONFLICT');
  assert.equal(c.api.read().lastSaved,'');assert.equal(c.api.read().saving,false);
  assert.ok(c.api.read().saveConflict);assert.deepEqual(c.busy,[true,false,true,false]);assert.equal(c.reported.length,1);
});
test('a delayed field write keeps the busy indicator up through the latest pause, resume and edit',async()=>{
  const locks=[pending(),pending()],ticks=[],notices=[];
  const c=controller({saveLocal:s=>{ticks.push(s.resume);return locks[ticks.length-1].promise;},
    show:(busy,when)=>notices.push([busy,when])});
  const s={chapter:5,resume:16};
  const operation=c.api.gate.run(()=>c.api.persist(s));
  assert.equal(c.api.refreshCheckpoint({...s}),false,'a different session cannot join');
  delete s.resume;assert.ok(c.api.refreshCheckpoint(s));
  s.resume=37;assert.ok(c.api.refreshCheckpoint(s));
  locks[0].resolve('earlier');await Promise.resolve();
  assert.deepEqual(ticks,[16,37]);assert.equal(c.api.read().saving,true);
  assert.deepEqual(notices,[[true,undefined]]);
  assert.ok(c.api.refreshCheckpoint(s),'pagehide during the second write');
  locks[1].resolve('latest');assert.ok((await operation).ok);
  assert.deepEqual(ticks,[16,37]);assert.equal(c.api.refreshCheckpoint(s),false);
  assert.deepEqual(notices,[[true,undefined],[false,'latest']]);
  assert.deepEqual(c.busy,[true,false]);assert.equal(c.api.dirty(s),false);
});
test('checkpoint refresh respects a save conflict, a failed follow-up and a replacement',async()=>{
  const s={chapter:3,resume:1},other={chapter:4};
  for(const reason of ['external','failure']){
    const lock=pending(),calls=[];
    const c=controller({saveLocal:async state=>{
      calls.push(state.resume);
      if(calls.length===1)return lock.promise;
      throw Error('Full device');
    }});
    const first=c.api.gate.run(()=>c.api.persist(s));
    s.resume=2;assert.ok(c.api.refreshCheckpoint(s));
    if(reason==='external')c.api.external();
    lock.resolve('saved');assert.equal((await first).ok,false);
    assert.equal(c.api.read().saving,false);assert.equal(c.api.read().lastSaved,'');
    assert.ok(c.api.dirty(s));assert.equal(c.api.refreshCheckpoint(s),false);
    assert.deepEqual(calls,reason==='external'?[1]:[1,2]);
    assert.equal(c.api.read().saveConflict,reason==='external');
    assert.match(c.api.read().saveProblem,reason==='external'?/another tab/:/Full device/);
    const wait=pending(),replace=c.api.replace({load:()=>wait.promise});
    assert.equal(c.api.refreshCheckpoint(s),false);wait.resolve(other);
    assert.ok((await replace).ok);assert.equal(c.api.dirty(other),false);
    s.resume=1;
  }
});
test('a resume point consumed during the first write cannot be restored a second time',async()=>{
  const writes=[],c=controller({saveLocal:async s=>{writes.push(JSON.stringify(s));return String(writes.length);}});
  const state={resume:16},saving=c.api.gate.run(()=>c.api.persist(state));
  delete state.resume;assert.ok(c.api.refreshCheckpoint(state));
  assert.ok((await saving).ok);assert.deepEqual(writes.map(x=>JSON.parse(x)),[{resume:16},{}]);
  assert.equal(c.api.read().lastSaved,'2');assert.equal(c.api.dirty(state),false);
});
test('memory mode and practice cannot write through autosave or a pending replacement',async()=>{
  const c=controller(),s={chapter:1},practice={...s,archiveReplay:{turning:true}};
  c.api.reset(s,{memoryOnly:true});assert.equal(c.api.external(),false);
  assert.ok((await c.api.persist(s)).skipped);assert.equal(c.writes.length,0);
  assert.ok((await c.api.persist(practice,{retryMemory:true})).skipped);assert.equal(c.api.dirty(practice),false);
  assert.ok((await c.api.persist(s,{retryMemory:true})).ok);assert.deepEqual(c.writes,[s]);assert.equal(c.api.read().memoryOnly,false);
  const result=await c.api.replace({load:async()=>practice,save:async()=>assert.fail('wrote sandbox')});
  assert.equal(result.ok,false);assert.deepEqual(c.published,[]);
});
test('one replacement owns the gate until durable publication and a pending file warning keeps local progress dirty',async()=>{
  const wait=pending(),s={chapter:9},c=controller();
  const restoring=c.api.replace({load:async()=>s,save:()=>wait.promise});
  const overlap=await c.api.replace({load:()=>assert.fail('overlap')});
  assert.ok(overlap.busy);assert.deepEqual(c.published,[]);assert.ok(c.api.gate.busy);
  wait.reject(Object.assign(Error('Write failed'),{code:'SAVE_FILE_UNAVAILABLE',committedState:s}));
  assert.deepEqual(await restoring,{ok:true,warning:'Write failed'});
  assert.deepEqual(c.published,[s]);assert.deepEqual(c.reported,[s]);assert.ok(c.api.dirty(s));
  assert.equal(c.api.read().saveProblem,'Write failed');assert.deepEqual(c.busy,[true,false]);
  assert.ok((await c.api.persist(s)).ok);assert.equal(c.api.dirty(s),false);
});
test('a refused or interrupted import leaves its source and primary session available',async()=>{
  const c=controller({validate:s=>{if(s.chapter>3)throw Object.assign(Error('Outside demo'),{code:'PAST_DEMO'});}});
  const old={chapter:2};c.api.reset(old);
  assert.equal((await c.api.replace({load:async()=>({chapter:4})})).error.code,'PAST_DEMO');
  assert.equal(c.api.dirty(old),false);assert.equal(c.api.read().saveProblem,'');
  await c.api.replace({load:async()=>({chapter:3}),save:async()=>{throw Error('Full device');}});
  assert.equal(c.api.read().saveProblem,'Full device');assert.deepEqual(c.published,[]);
  assert.ok((await c.api.replace({load:()=>old})).ok);assert.deepEqual(c.published,[old]);assert.equal(c.api.read().saveProblem,'');
});
test('the primary chronicle survives a turning point, Frontier retries and Home from practice',()=>{
  const sent=[],sessions=createSessionOwner(s=>sent.push(s));
  const s={chapter:5},practice={archiveReplay:{turning:true}},world={tick:340};
  assert.equal(sessions.enterPractice(practice),false);
  sessions.replace(s);assert.equal(sessions.enterPractice(s),false);
  assert.ok(sessions.enterPractice(practice));assert.equal(sessions.active(),practice);
  sessions.deploy({},{key:'abc',kind:'camp',runtime:{world,pausedByPlayer:true}},99);
  assert.equal(sessions.chronicle(),s);assert.equal(sessions.enterPractice(practice),false);
  sessions.deploy({},null,10);assert.equal(sessions.active().attempt,2);
  assert.equal(sessions.leaveFrontier().world,world);assert.equal(sessions.active(),practice);
  sessions.home();assert.equal(sent.at(-1).screen,'title');assert.equal(sent.at(-1).state,s);
  assert.throws(()=>sessions.replace(practice),/separate/);
  sessions.resume();assert.equal(sessions.active(),s);assert.equal(sessions.exitPractice(),false);
  sessions.enterPractice(practice);assert.ok(sessions.exitPractice());assert.equal(sessions.active(),s);
});
test('navigation keeps panel disclosure and focus on refresh, scrolls once on a new route and clears overlays on exit',()=>{
  const frame={dataset:{}},root={dataset:{}},panel={id:'record',open:false},body={};let replaced=0,scroll=0,focus=0;
  const app={querySelector:()=>frame,querySelectorAll:()=>[panel],replaceChildren:()=>replaced++};
  const document={documentElement:root,body,activeElement:body,querySelector:()=>null,getElementById:id=>id==='record'?panel:{focus:()=>focus++}};
  const nav=createScreenNavigation({app,document,window:{scrollTo:()=>scroll++}});
  const state={phase:'encounter',chapter:11,encounter:{id:'ch11-accounts',status:'active',kind:'contest'}};
  const ctx={screen:'game',state,session:state,world:true};
  assert.equal(nav.prepare(ctx).name,'battle');nav.scroll();nav.scroll();
  nav.overlay='records';const refresh=nav.prepare(ctx);nav.restore(refresh);nav.focus('restore');nav.scroll();
  assert.ok(!refresh.changed&&panel.open);assert.equal(replaced,1);assert.equal(scroll,1);assert.equal(focus,1);
  assert.equal(frame.dataset.overlay,'records');assert.equal(root.dataset.kind,'contest');
  state.encounter.status='won';nav.restore(nav.prepare(ctx));assert.equal(nav.overlay,'');
  assert.equal(frame.dataset.overlay,undefined);nav.overlay='unknown';assert.equal(nav.overlay,'');
  const end={phase:'epilogue',chapter:12};
  assert.equal(nav.prepare({...ctx,world:false,state:end,session:end}).name,'ending');
  nav.scroll();assert.equal(scroll,2);assert.equal(root.dataset.stage,'imperial');assert.equal(root.dataset.world,'');
});
