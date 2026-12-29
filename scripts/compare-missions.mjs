// Full careers through public commands only. Compare meaning, including
// the cost to the player. A turn and a live round have different clocks.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {CHAPTERS} from '../src/data/campaign.js';
import {missionContract,missingAbilities} from '../src/core/mission-contracts.js';
import {receiptMarkup} from '../src/ui/mission-receipt.js';
import {runRealtimeCampaign} from './realtime-autoplay.mjs';
import {runCommandCampaign} from './command-autoplay.mjs';
import {worldHash} from '../src/core/realtime/simulation.js';
import * as G from '../src/core/game.js';

const {values}=parseArgs({options:{report:{type:'string'},seed:{type:'string',default:'275'},difficulty:{type:'string'}}});
const seed=Number(values.seed),expected=CHAPTERS.flatMap(c=>c.encounters.map(e=>e.id));
assert.ok(Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295);
const legal=r=>assert.ok(r.ok,r.message);
function restored(state){
  const encoded=G.serialize(state),copy=G.deserialize(encoded);
  assert.equal(worldHash(copy),worldHash(JSON.parse(encoded)),'Save changed at chapter '+state.chapter+' '+(state.encounter?.id??state.phase));
  return copy;
}
function career(mode,difficulty){
  const missions=[],promotions=[];
  let start,projected;
  const callbacks={
    onStart(s){
      const e=s.encounter,contract=missionContract(e.id),id=e.id;
      assert.equal(contract.kind,e.kind);assert.equal(contract.title,e.title);assert.equal(contract.chapter,s.chapter);
      const copy=restored(s),initial=G.serialize(copy);legal(G.retry(copy));
      assert.equal(worldHash(copy),worldHash(JSON.parse(initial)),id+' retry mismatch');
      assert.equal(G.isRealtime(s),mode==='live'&&e.kind==='battle',id);
      start={chapter:s.chapter,kind:e.kind,objective:contract.objective,required:missingAbilities(s),
        start:worldHash(s),limit:e.realtime?.world?.mission?.deadline??e.turnLimit,route:e.route??null};
    },
    onResolved(s){
      const original=G.serialize(s),e=s.encounter,id=e.id,copy=restored(s);
      assert.equal(e.status,'won',id);
      assert.deepEqual(missingAbilities(s),[],id+' requirements');
      const receipt=G.missionReceipt(s);assert.ok(receipt&&receipt.id===id,id);
      assert.deepEqual(G.missionReceipt(copy),receipt);
      assert.ok(receiptMarkup(s).includes(receipt.consequence));
      assert.equal(worldHash(s),worldHash(JSON.parse(original)),'debrief mutated '+id);
      legal(G.commitEncounter(copy));projected=G.serialize(copy);
      assert.equal(G.commitEncounter(copy).ok,false);assert.equal(G.serialize(copy),projected);
      assert.equal(receipt.training,copy.soldier.tpEarned-s.soldier.tpEarned);
      assert.equal(receipt.denarii,copy.soldier.denarii-s.soldier.denarii);
      assert.equal(receipt.supplies,copy.supplies-s.supplies);
      for(const k in receipt.meters)assert.equal(receipt.meters[k],copy.meters[k]-s.meters[k]);
      const retried=restored(s);legal(G.retry(retried));
      if(!e.fallback)assert.equal(worldHash(retried),start.start,id+' retry after result');
      missions.push({...start,id,turns:e.turn,ticks:e.realtime?.world?.tick??null,fallback:!!e.fallback,result:receipt});
    },
    onCommitted(s){
      const record=missions.at(-1);
      assert.equal(worldHash(s),worldHash(JSON.parse(projected)),record.id+' commit');
      const after=restored(s);assert.deepEqual(after.history.at(-1).id,record.id);
      assert.equal(after.phase,record.result.next);assert.equal(G.commitEncounter(after).ok,false);
      record.history=after.history.length;record.rank=after.rank;record.supplyAfter=after.supplies;
    },
    onPromotion(s){
      const copy=restored(s);
      assert.ok(G.chapterRequirements(copy).every(x=>x.done));
      assert.equal(copy.history.filter(h=>h.chapter===s.chapter).length,CHAPTERS[s.chapter-1].encounters.length);
      legal(G.advanceChapter(copy));promotions.push({chapter:s.chapter,rank:copy.rank,phase:copy.phase,after:worldHash(copy)});
    },
    onAdvanced(s){assert.equal(worldHash(restored(s)),promotions.at(-1).after);}
  };
  const opts={featureEdition:35,missions:true,seed,difficulty,...callbacks};
  const {state:s}=mode==='live'?runRealtimeCampaign({...opts,throughChapter:12,kit:'bare'}):
    runCommandCampaign({...opts,onEncounter:callbacks.onStart});
  assert.deepEqual(missions.map(m=>m.id),expected);assert.equal(s.rank,'Augustus');assert.equal(s.phase,'epilogue');
  assert.equal(promotions.length,12);
  console.log(difficulty,mode,missions.length+' results',promotions.length+' promotions',s.rank,s.soldier.tpEarned+' TP',s.history.at(-1).route);
  return {missions,promotions,rank:s.rank,route:s.history.at(-1).route,tp:s.soldier.tpEarned,supplies:s.supplies,debt:G.quartermasterForecast(s).totalCommittedCost};
}
const report={seed,careers:{}};
for(const difficulty of values.difficulty?[values.difficulty]:['standard','story']){
  assert.ok(['story','standard'].includes(difficulty));
  const turns=career('turns',difficulty),live=career('live',difficulty);
  assert.deepEqual(turns.promotions.map(({rank,phase})=>[rank,phase]),live.promotions.map(({rank,phase})=>[rank,phase]));
  assert.equal(turns.route,live.route);
  const differences=turns.missions.map((a,i)=>{
    const b=live.missions[i];
    for(const k of ['id','chapter','kind','objective','rank','history'])assert.equal(a[k],b[k],a.id+' '+k);
    for(const k of ['consequence','next','route'])assert.equal(a.result[k],b.result[k],a.id+' '+k);
    const delta=k=>b.result[k]-a.result[k];
    return {id:a.id,liveMinusTurns:{training:delta('training'),supplyChange:delta('supplies'),debt:delta('debt'),losses:delta('losses'),
      leadership:delta('leadership'),duration:b.turns-a.turns},requiredAtStart:{turns:a.required,live:b.required}};
  });
  report.careers[difficulty]={turns,live,differences};
}
if(values.report)await writeFile(values.report,JSON.stringify(report,null,2)+'\n');
