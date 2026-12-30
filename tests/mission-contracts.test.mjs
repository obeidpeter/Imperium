import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAPTERS} from '../src/data/campaign.js';
import {PRACTICE_CARDS as cards} from '../src/data/practice-cards.js';
import {TP,DONATIVES} from '../src/data/soldier.js';
import {battleTraining,earnedCommendations} from '../src/core/leadership.js';
import {objectiveReached,missionBriefing,missionContract,hearingWon,missingAbilities,fieldRequirements} from '../src/core/mission-contracts.js';
import * as G from '../src/core/game.js';
import {playEncounter} from '../scripts/autoplay.mjs';
import {receiptMarkup} from '../src/ui/mission-receipt.js';

function open(code='FORD-275',controls='turns'){
  const s=G.deserialize(JSON.stringify(cards[code]));
  const r=G.startEncounter(s,{controls});assert.ok(r.ok,r.message);return s;
}
test('every published encounter has an immutable contract, guidance, recorded reward and consequence',()=>{
  const missions=CHAPTERS.flatMap(c=>c.encounters);
  assert.equal(new Set(missions.map(m=>m.id)).size,25);
  assert.equal(missionContract('other'),undefined);
  for(const chapter of CHAPTERS)for(const data of chapter.encounters){
    const c=missionContract(data.id);
    assert.ok(Object.isFrozen(c)&&Object.isFrozen(c.reward));
    assert.equal(c.chapter,chapter.id);assert.equal(c.title,data.title);assert.equal(c.kind,data.kind);
    assert.equal(c.objective,data.objective);assert.ok(c.objective);
    assert.ok(missionBriefing(data).description.includes(c.objective));
    assert.equal(c.reward.objective,TP.objective[data.id]??2);
    assert.equal(c.reward.denarii,DONATIVES[data.id]??0);
    assert.equal(c.reward.army+c.reward.political,3);
    assert.equal(c.consequence,chapter.encounters.at(-1)===data?'Promotion review':'Return to camp');
  }
});
test('objective facts keep the last wave, crossing, unbroken hold, rival and division conditions intact',()=>{
  assert.equal(objectiveReached('clear',{noEnemies:true,allWaves:false}),false);
  assert.equal(objectiveReached('extract',{escortsSafe:true,commanderHere:false,held:true}),false);
  assert.equal(objectiveReached('hold',{held:true,uncontested:false}),false);
  assert.equal(objectiveReached('capture',{pointsSecured:true,defence:0}),false);
  assert.equal(objectiveReached('settlement',{meeting:2}),true);
  assert.equal(objectiveReached('surrender',{pointsSecured:true,commanderHere:true}),true);
  assert.equal(objectiveReached('defection',{defections:2,rivals:2}),true);
  assert.equal(hearingWon({for:4},4,['record']),false);
  assert.equal(hearingWon({for:3},4,[]),false);
  assert.equal(hearingWon({for:4},4,[]),true);
});
test('named field requirements respect the shield drill and use the active edition',()=>{
  const s=G.newGame('Marcellus',275,{featureEdition:35,progression:true,missions:true});
  assert.equal(s.contractEdition,1);
  const e={kind:'battle',id:'ch1-road',usedAbilities:[],requiredAbility:'brace'};
  assert.deepEqual(fieldRequirements(s,e),['brace']);
  s.chapterCapabilities[1]=['brace'];
  assert.deepEqual(missingAbilities(s,e),[]);
  delete s.contractEdition;assert.deepEqual(missingAbilities(s,e),['brace']);
  assert.deepEqual(fieldRequirements(s,e),[]);
  const legacy=G.newGame('Veteran',275,{featureEdition:35,progression:true});
  assert.equal(legacy.contractEdition,undefined);
});
test('a legal battle records who forced a withdrawal, never pays a loss, rejects invalid credit and clears it on retry',()=>{
  const s=open();assert.equal(s.encounter.contractEdition,1);playEncounter(s);
  const e=s.encounter,credited=e.units.find(u=>u.defeatedBy);
  assert.ok(credited&&credited.hp===0&&credited.side==='enemy');
  assert.equal(e.status,'lost');assert.equal(battleTraining(e).total,0);
  assert.equal(G.missionReceipt(s),null);assert.deepEqual(earnedCommendations(e),[]);
  assert.ok(!G.commitEncounter(s).ok);
  const copy=G.deserialize(G.serialize(s));
  assert.deepEqual(copy.encounter.units.map(u=>u.defeatedBy),e.units.map(u=>u.defeatedBy));
  credited.defeatedBy='unknown';
  assert.throws(()=>G.deserialize(G.serialize(s)),/credit/);
  assert.ok(G.retry(copy).ok);assert.ok(!copy.encounter.units.some(u=>u.defeatedBy));
  copy.snapshot.contractEdition=2;assert.throws(()=>G.deserialize(G.serialize(copy)),/contract/);
});
test('only personal and named veteran withdrawals count, within the combined leadership cap',()=>{
  const hero={id:'hero',side:'player',hp:6,maxHp:12},companion={id:'ally1',veteranId:'lucan',side:'ally',hp:5};
  const foe=(defeatedBy,extra={})=>({id:'e',side:'enemy',hp:0,defeatedBy,...extra});
  const s={kind:'battle',id:'ch8-ferry',status:'won',tacticsEdition:35,contractEdition:1,units:[
    hero,companion,{id:'column',role:'escort',side:'neutral',hp:1},foe('ally1'),foe('hero'),foe('hero',{hp:1}),foe('hero',{role:'trainer'}),foe('enemy'),foe()
  ],staged:{killTP:10}};
  assert.equal(battleTraining(s).combat,2);
  assert.deepEqual(earnedCommendations(s).map(c=>c.id),['all-home','steady']);
  s.units.push(...Array.from({length:13},()=>foe('hero')));
  const result=battleTraining(s);
  assert.equal(result.leadership,4);assert.equal(result.combat,TP.killCap-4);assert.equal(result.total,TP.killCap);
  companion.hp=0;hero.hp=5;assert.deepEqual(earnedCommendations(s),[]);
  delete s.contractEdition;s.staged.killTP=2;assert.equal(battleTraining(s).combat,2);
});
test('a saved Senate victory previews the same receipt once and actual costs match the commit',()=>{
  const s=open('VOTE-275');playEncounter(s);assert.equal(s.encounter.status,'won');
  const before=G.serialize(s),r=G.missionReceipt(s);
  assert.deepEqual(r,G.missionReceipt(G.deserialize(before)));
  assert.equal(G.serialize(s),before);assert.ok(receiptMarkup(s).includes(r.consequence));
  const {tpEarned,denarii}=s.soldier,stock=s.supplies;
  assert.ok(G.commitEncounter(s).ok);assert.equal(s.soldier.tpEarned,tpEarned+r.training);
  assert.equal(s.soldier.denarii,denarii+r.denarii);assert.equal(s.supplies,stock+r.supplies);
  assert.equal(G.missionReceipt(s),null);
  const after=G.serialize(s);assert.ok(!G.commitEncounter(s).ok);assert.equal(G.serialize(s),after);
});
