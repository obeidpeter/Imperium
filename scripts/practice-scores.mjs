// A score is useful only when another player can reproduce it. The fixtures
// come from check:practice. Earn the entry in the Archive before using a code.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import * as G from '../src/core/game.js';
import * as Chamber from '../src/core/chamber.js';
import {challengeCode} from '../src/core/practice.js';
import {PRACTICE_CARDS} from '../src/data/practice-cards.js';
import {practiceLibrary} from '../src/ui/practice-library.js';
import {playEncounter} from './autoplay.mjs';
import {playRealtime} from './realtime-autoplay.mjs';

const {values:{report}}=parseArgs({options:{report:{type:'string'}}});
const legal=result=>assert.ok(result.ok,result.message);

function playChamber(state){
  // Plan on a copy. Make every move and speech through the chamber controls.
  // The last speaker ends the hour automatically. Yield only if needed.
  const trace=[],model=structuredClone(state);
  assert.equal(playEncounter(model,{trace}).status,'won');
  let speeches=0;
  for(const entry of trace){
    if(entry.kind==='endTurn'){
      if(state.encounter.turn===entry.turn&&state.encounter.status==='active')legal(Chamber.yieldFloor(state));
      continue;
    }
    assert.equal(entry.kind,'act');
    assert.equal(state.encounter.turn,entry.turn);
    const action=entry.payload;
    if(action.action==='move')legal(Chamber.walk(state,action.unitId,action));
    else{legal(Chamber.speak(state,action));speeches++;}
  }
  assert.ok(speeches>0);
  assert.deepEqual(state.encounter,model.encounter);
}

function playBoard(state){
  // Keep the campaign's Rally policy for the ferry escort.
  playEncounter(state,{beforeTurn(s){
    const e=s.encounter,hero=e.units.find(u=>u.id==='hero');
    if(e.kind==='contest'||hero.hp>hero.maxHp-4||!G.getActions(s,'hero').includes('rally'))return;
    const aim=G.getTargets(s,'hero','rally')[0];
    legal(G.act(s,{unitId:'hero',action:'rally',x:aim.x,y:aim.y,targetId:aim.unitId}));
  }});
}

async function attempt(records,career,id,mode,code){
  const library=practiceLibrary({records}),original=G.serialize(career);
  const state=await library.challenge(career,code),start=G.serialize(state);
  assert.equal(state.encounter.id,id);
  assert.equal(state.archiveReplay.controls,mode);
  assert.equal(await library.score(state),null);
  if(mode==='turns')playBoard(state);
  else if(state.encounter.kind==='contest')playChamber(state);
  else{assert.ok(G.isRealtime(state));playRealtime(state);}
  assert.equal(state.encounter.status,'won',code);
  const score=await library.score(state);
  assert.ok(score?.won);
  assert.equal(score.code,code);
  assert.equal(score.points,score.best);
  assert.equal(score.points,score.survival+score.speed+score.reserve);
  assert.ok(score.points>0&&score.points<=1000);
  assert.ok(G.manualSaveProblem(state));
  assert.equal(library.commit(state).ok,false);
  legal(G.retry(state));
  assert.equal(G.serialize(state),start,'Retry changed the exercise');
  assert.equal(G.serialize(career),original,'Exercise changed the career');
  return score;
}

const rows=[];
for(const base of Object.values(PRACTICE_CARDS)){
  const store=new Map(),records={
    read:keys=>keys.map(key=>store.get(key)??null),
    update(key,change){
      const value=change(store.get(key)??null);
      store.set(key,value);
      return value;
    }
  };
  const library=practiceLibrary({records}),career=G.deserialize(JSON.stringify(base));
  legal(G.startEncounter(career));
  const {id}=career.encounter,opened=structuredClone(career.encounter);
  playBoard(career);
  assert.equal(career.encounter.status,'won',id);
  legal(library.commit(career));
  assert.equal(await library.flush(),true);
  const original=G.serialize(career);
  const served=await library.served(G.deserialize(original),id);
  assert.deepEqual(served.encounter,opened);
  assert.ok(G.manualSaveProblem(served));
  for(const mode of ['turns','realtime']){
    const code=challengeCode(id,career.seed,mode);
    const score=await attempt(records,career,id,mode,code);
    assert.equal(store.get('best:'+code),String(score.points));
    const again=await attempt(records,G.deserialize(original),id,mode,code);
    assert.deepEqual(score,again,code+' changed after a reload');
    assert.equal(store.get('best:'+code),String(score.points));
    rows.push({id,mode,repetitions:2,...score});
    console.log('PASS',code,'repeatable',score.points,score.standing+'/'+score.total,score.time);
  }
  assert.equal(store.size,3);
  assert.equal(G.serialize(career),original);
}
assert.equal(new Set(rows.map(r=>r.code)).size,12);
if(report)await writeFile(report,JSON.stringify(rows,null,2)+'\n');
