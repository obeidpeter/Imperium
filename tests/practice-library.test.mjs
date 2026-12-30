import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/core/game.js';
import * as Chamber from '../src/core/chamber.js';
import {PRACTICE_CARDS as cards} from '../src/data/practice-cards.js';
import {beginChallenge,challengeScore,parseChallenge,challengeCode,practiceRecord,asServed,turningPoint} from '../src/core/practice.js';
import {turningPoints,beforeOrder,startFieldTape,replayTo,RECORD_LIMITS} from '../src/core/turning-points.js';
import {step,queueCommand,worldHash} from '../src/core/realtime/simulation.js';
import {deploy,soundTheAdvance} from '../src/core/realtime/deployment.js';
import {playEncounter} from '../scripts/autoplay.mjs';
import {practiceLibrary} from '../src/ui/practice-library.js';
import {practiceResult,practiceChoices,challengeForm} from '../src/ui/practice-view.js';

const legal=r=>assert.ok(r.ok,r.message);
const open=(key='VOTE-275',controls='turns')=>{
  const s=G.deserialize(JSON.stringify(cards[key]));legal(G.startEncounter(s,{controls}));return s;
};
function memory(){
  const data=new Map();
  const records={update:(k,fn)=>{const value=fn(data.get(k)??null);data.set(k,value);return value;},read:keys=>keys.map(k=>data.get(k)??null)};
  return {library:practiceLibrary({records}),data};
}
test('completing a hearing stores the actual departure outside the save. The exercise cannot be committed, carried into a slot or converted by Retry',async()=>{
  const {library,data}=memory(),s=open('VOTE-275','realtime'),started=structuredClone(s);
  assert.equal(playEncounter(s).status,'won');
  legal(library.commit(s));assert.equal(data.size,0);assert.equal(await library.flush(),true);
  assert.equal(data.size,1);const id=started.encounter.id,code=G.serialize(s);
  assert.ok(!code.includes('"origin":'));assert.match(practiceChoices(s,id),/As served/);
  const p=await library.served(G.deserialize(code),id);
  for(const k of ['rng','seed','soldier','commandCampaign','payRoll','decisions','supplies','company','encounter'])assert.deepEqual(p[k],started[k],k);
  assert.ok(G.manualSaveProblem(p));assert.throws(()=>G.deserialize(G.serialize(p)),/Archive/);
  assert.equal(playEncounter(p).status,'won');assert.equal(library.commit(p).ok,false);
  legal(G.retry(p));assert.deepEqual(p.encounter,started.encounter);assert.equal(p.archiveReplay.served,true);
  assert.equal(G.serialize(s),code);assert.equal(data.size,1);
});
test('an old accounts hearing keeps its evidence rules in As served, a turning point and every retry',async()=>{
  const {library}=memory(),camp=G.deserialize(JSON.stringify(cards['VOTE-275']));
  delete camp.payRoll;delete camp.contractEdition;
  const s=G.deserialize(G.serialize(camp));legal(G.startEncounter(s,{controls:'realtime'}));
  assert.equal(s.encounter.log.pop(),G.hearingBrief(s));
  delete s.encounter.commandCampaign.hearing;
  const e=s.encounter;
  e.log[e.log.length-1]=`${e.majority} of ${e.electorate} votes required at the end of turn ${e.turnLimit}. An early majority does not end the debate; a tie fails.`;
  const original=structuredClone(s.encounter),before=G.serialize(s.snapshot);
  const branch=turningPoint(s);
  assert.deepEqual(branch.encounter,original);
  assert.equal(G.serialize(s.snapshot),before);
  assert.equal(playEncounter(s).status,'won');legal(library.commit(s));
  assert.ok(await library.flush());
  const source=G.serialize(s),replay=await library.served(G.deserialize(source),original.id);
  for(const p of [branch,replay]){
    assert.deepEqual(p.encounter,original);assert.equal(G.hearingBrief(p),'');
    legal(G.retry(p));assert.deepEqual(p.encounter,original);
    assert.ok(G.manualSaveProblem(p));
  }
  const missing=G.deserialize(source);
  missing.commandCampaign.records=missing.commandCampaign.records.filter(r=>r.id!==original.id);
  await assert.rejects(library.served(missing,original.id),/missing/);
  assert.equal(G.serialize(s),source);
});
test('a damaged, absent, incompatible or wrong career record refuses reproducible practice and leaves free practice intact',async()=>{
  const {library,data}=memory(),s=open(),id=s.encounter.id;playEncounter(s);const rec=practiceRecord(s);legal(library.commit(s));
  await assert.rejects(library.served(s,id));assert.ok(await library.flush());
  for(const replacement of [{origin:'bad'},{id:'ch8-ferry'},{version:-1},{world:1},{stamp:'changed'},
    {origin:JSON.stringify({...JSON.parse(rec.origin),supplies:22})}])assert.throws(()=>asServed(s,id,{...rec,...replacement}));
  data.set('start:'+id,'bad');
  await assert.rejects(library.served(s,id));assert.ok(G.createArchiveReplay(s,id).ok);assert.equal(data.get('start:'+id),'bad');
  const another=open();playEncounter(another);legal(library.commit(another));assert.equal(await library.flush(),false);
  assert.equal(data.get('start:'+id),'bad');assert.equal(another.history.at(-1).id,id);
});
test('Senate challenge starts record the current tribunal and remain comparable to earlier I1 starts',()=>{
  for(const seed of [137,275,831]){
    const key='VOTE-'+seed,current=cards[key],earlier=structuredClone(current);
    const docket=(s,id)=>s.commandCampaign.records.find(r=>r.id===id);
    assert.equal(docket(current,'ch7-council').hearing,1,key);
    assert.equal(docket(current,'ch10-tribunal').hearing,2,key);
    // Earlier I1 cards were issued before the tribunal briefing changed.
    // The finished case is history, not a reason to change the scored inquiry.
    docket(earlier,'ch10-tribunal').hearing=1;
    const career=open(key);
    assert.equal(playEncounter(career).status,'won');legal(G.commitEncounter(career));
    for(const mode of ['turns','realtime']){
      const code=challengeCode('ch11-accounts',seed,mode);
      const a=beginChallenge(career,code,cards),b=beginChallenge(career,code,{[key]:earlier});
      assert.deepEqual(a.encounter,b.encounter,code);
      for(const state of [a,b])assert.equal(playEncounter(state).status,'won',code);
      assert.ok(challengeScore(a)?.points>0,code);
      assert.deepEqual(challengeScore(a),challengeScore(b),code);
    }
  }
});
test('seeded starts require the right completed encounter and a supported short code, independent of the players’ names and equipment',async()=>{
  const first=open();playEncounter(first);legal(G.commitEncounter(first));const second=structuredClone(first);second.name='Someone else';second.supplies=0;
  for(const key of Object.keys(cards))for(const mode of ['turns','realtime']){
    const [what,seed]=key.split('-'),id=what==='FORD'?'ch8-ferry':'ch11-accounts',code=challengeCode(id,Number(seed),mode);
    const src=G.serialize(first);
    const a=beginChallenge(first,code.toLowerCase(),cards),b=beginChallenge(second,code,cards);
    assert.deepEqual(a,b);assert.equal(a.archiveReplay.challenge,code);assert.equal(G.serialize(first),src);
    assert.equal(a.seed,Number(seed));assert.equal(a.encounter.id,id);assert.equal(G.isRealtime(a),mode==='realtime'&&what==='FORD');
    const original=G.serialize(a);legal(G.retry(a));assert.equal(G.serialize(a),original);
  }
  for(const c of ['I2-FORD-137-T','I1-FORD-999-T','I1-VOTE-275-RT','<img>/010001',null,{},'I1-VOTE-275-T-REPLAY',' '.repeat(80)+'I1-VOTE-275-T'])assert.throws(()=>parseChallenge(c));
  assert.throws(()=>beginChallenge(G.newGame(),'I1-FORD-137-T',cards));
  assert.match(challengeForm('ch8-ferry','turns'),/I1-FORD-275-T/);
  const {library}=memory(),s=await library.challenge(first,'I1-VOTE-275-T');
  assert.equal(challengeScore(s),null);playEncounter(s);const score=await library.score(s);
  assert.equal(score.won,true);assert.equal(score.best,score.points);assert.ok(score.points>0&&score.points<=1000);
  assert.match(practiceResult(s),/I1-VOTE-275-T/);assert.equal(G.commitEncounter(s).ok,false);
  const spent=structuredClone(s);spent.encounter.staged.obligations.push({cost:2});assert.ok(challengeScore(spent).points<score.points);
  spent.encounter.status='lost';const lower=await library.score(spent);assert.equal(lower.points,0);assert.equal(lower.best,score.points);
});
test('a losing or winning board debrief allows an alternate order. All retained intervals re-simulate to the exact original hash',async()=>{
  for(const key of ['VOTE-275','FORD-275']){
    const s=open(key),clone=structuredClone(s),trace=[];playEncounter(clone,{trace});
    for(const item of trace){
      const input=item.kind==='endTurn'?{action:'endTurn'}:item.payload;
      const accept=beforeOrder(s,input);legal(item.kind==='endTurn'?G.endTurn(s):G.act(s,input));accept();
    }
    assert.equal(G.serialize(s),G.serialize(clone));const before=G.serialize(s),moments=turningPoints(s);
    assert.match(practiceResult(s),/Try another order/);assert.ok(moments.length>4&&moments.length<=RECORD_LIMITS.windows*(RECORD_LIMITS.turns+1));
    assert.equal(turningPoints(G.deserialize(before)).length,0);
    for(const {index,order} of moments.filter(p=>p.order===-1||p===moments.at(-1))){
      const b=await replayTo(s,index,order);assert.equal(b.encounter.status,'active');assert.ok(b.archiveReplay.turning);
      assert.ok(!G.commitEncounter(b).ok);legal(G.endTurn(b));assert.equal(G.serialize(s),before);
    }
    await assert.rejects(replayTo(s,1,999));assert.equal(G.serialize(s),before);
  }
});
test('a recording split between a move and undo preserves origins and chapter credit only in practice',async()=>{
  const s=open(),unitId='hero',other='speaker-ally';
  const play=(input,run)=>{const accept=beforeOrder(s,input);legal(run());accept();};
  function move(id){
    const {x,y}=G.getTargets(s,id,'move')[0],command={action:'move',unitId:id,x,y};
    play(command,()=>G.act(s,command));
  }
  const back=id=>play({kind:'undo',unitId:id},()=>G.undoMove(s,id));
  for(let i=0;i<2;i++){move(unitId);back(unitId);}
  const chapterSkills=JSON.stringify(s.chapterCapabilities);
  move(unitId);move(other); // Two outstanding origins as the sixth order seals the window.
  const stateAtSplit=G.serialize(s);
  back(other);back(unitId);
  while(s.encounter.status==='active')play({action:'endTurn'},()=>G.endTurn(s));
  const before=G.serialize(s),moment=turningPoints(s).find(m=>m.label.includes('undo')&&m.index===1&&m.order===0);
  assert.ok(moment);
  const b=await replayTo(s,moment.index,moment.order);
  assert.ok(G.canUndoMove(b,unitId).available&&G.canUndoMove(b,other).available);
  assert.equal(stateAtSplit.includes('moveOrigin'),false);
  assert.equal(G.canUndoMove(G.deserialize(stateAtSplit),unitId).available,false);
  legal(G.undoMove(b,unitId));legal(G.undoMove(b,other));
  assert.equal(JSON.stringify(b.chapterCapabilities),chapterSkills);
  assert.equal(G.serialize(s),before);
});
test('walked chamber yields, invalid input, iron discipline and ordinary practice respect tape boundaries',async()=>{
  const s=open('VOTE-137','realtime');beforeOrder(s,{kind:'speak',command:{action:'unknown'}});
  while(s.encounter.status==='active'){const accept=beforeOrder(s,{kind:'yield'});legal(Chamber.yieldFloor(s));accept();}
  const opt=turningPoints(s).at(-1);assert.ok(opt);
  const b=await replayTo(s,opt.index,opt.order);assert.ok(b.archiveReplay.turning);assert.equal(beforeOrder(b,{kind:'yield'}),null);
  assert.equal(beforeOrder({...open(),ironDiscipline:true},{kind:'yield'}),null);
  assert.equal(beforeOrder(open(),null),null);
});
test('the live crossing replays accepted deployment, advance and movement, branches on a paused copy, and refuses a desynchronised recording',async()=>{
  const s=open('FORD-275','realtime'),w=G.realtimeWorld(s),t=startFieldTape(s,w);
  const hero=w.actors.find(a=>a.id===w.heroId);
  const place={kind:'place',id:hero.id,x:hero.x,z:hero.z};
  legal(deploy(w,place));t.accepted(place);
  legal(soundTheAdvance(w));t.accepted({kind:'advance'});
  const expected=new Map();
  const c={actorId:w.heroId,kind:'move',payload:{x:hero.x+1,z:hero.z}};
  legal(queueCommand(w,c));t.accepted(c);
  for(let i=0;i<5000&&w.status==='active';i++){
    if(i&&i%100===10){
      expected.set(w.tick,worldHash(w));
      const move={actorId:w.controlled,kind:'move',payload:{x:hero.x+.1,z:hero.z}};
      if(queueCommand(w,move).ok)t.accepted(move);
    }
    step(w);t.advanced();
  }
  assert.notEqual(w.status,'active');legal(G.resolveRealtime(s,w));const final=worldHash(w),list=turningPoints(s);
  assert.ok(list.length>0);
  let compared=0;
  for(const {index,order} of list){
    const b=await replayTo(s,index,order);assert.equal(b.encounter.status,'active');assert.ok(b.archiveReplay.turning);
    if(order!==-1){const restored=G.realtimeWorld(b);assert.equal(worldHash(restored),expected.get(restored.tick));compared++;}
    assert.equal(worldHash(w),final);
  }
  assert.ok(compared>0);
  const bad=open('FORD-275','realtime'),next=G.realtimeWorld(bad),wrong=startFieldTape(bad,next);
  legal(soundTheAdvance(next));wrong.accepted({kind:'advance'});
  for(let i=0;i<RECORD_LIMITS.ticks;i++){step(next);wrong.advanced();}
  // Deliberately omit an accepted command from the second window.
  legal(queueCommand(next,{actorId:next.heroId,kind:'stop'}));
  for(let i=0;i<RECORD_LIMITS.ticks;i++){step(next);wrong.advanced();}
  bad.encounter.status='lost';
  await assert.rejects(replayTo(bad,1),/changed/);
});
