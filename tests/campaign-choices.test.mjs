import {fieldMarkup} from '../src/ui/realtime-view.js';
import {replaceFallenComrade} from '../src/core/career.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/core/game.js';
import {runCommandCampaign} from '../scripts/command-autoplay.mjs';
import {playEncounter} from '../scripts/autoplay.mjs';
import {practiceRecord,asServed} from '../src/core/practice.js';
import {missingAbilities} from '../src/core/mission-contracts.js';
import {encounterDebrief} from '../src/ui/tactical-intel.js';
import {commandIntelligence} from '../src/ui/command-edition-views.js';
import {payHearingPanel,decreePanel} from '../src/ui/hearing-views.js';
import {departureMap,chapterNote} from '../src/ui/departure-view.js';
import {commitments} from '../src/data/campaign.js';
import {battleTraining} from '../src/core/leadership.js';
import {observedVolley} from '../src/core/realtime/scout-report.js';
import {tacticalShapes} from '../src/showcase/tactical-geometry.js';
import {run,worldHash,queueCommand} from '../src/core/realtime/simulation.js';
import {TIME} from '../src/data/realtime-rules.js';
import {membersOf} from '../src/core/realtime/squads.js';

const camps=new Map();
const ok=r=>assert.ok(r.ok,r.message);
const intact=s=>G.deserialize(G.serialize(s));
function checkpoint(id){
  if(!camps.size){
    const r=runCommandCampaign({featureEdition:35,missions:true,frugal:true,caseVariant:1,
      onCheckpoint(s){camps.set(G.getChapter(s).encounters[s.encounterIndex].id,G.serialize(s));},
      onPromotion(s){camps.set('end-'+s.chapter,G.serialize(s));if(s.chapter===3)ok(G.sealPayRoll(s,'witness'));}});
    camps.set('end',G.serialize(r.state));
  }
  return G.deserialize(camps.get(id));
}
const refused=(s,call)=>{const before=G.serialize(s);assert.equal(call().ok,false);assert.equal(G.serialize(s),before);};

test('a marked pay roll records the living witness, reporting officer and effect exactly once',()=>{
  for(const who of ['carry','leave'])for(const report of ['claim','share'])for(const choice of ['witness','official','double']){
    const s=checkpoint('end-3');s.decisions.ch2=who;s.decisions.ch3=report;
    if(who==='leave'){
      replaceFallenComrade(s);s.companyOrders.priority=s.companyOrders.priority.map(id=>id==='lucan'?'sabinus':id);
      delete s.progression.specializations.lucan;
    }
    const start=s.supplies,offer=G.payHearing(s).options.find(c=>c.id===choice);
    assert.match(payHearingPanel(s),/One unpaid watch/);ok(G.sealPayRoll(s,choice));
    assert.equal(s.payRoll.witness,who==='leave'?'sabinus':'lucan');assert.equal(s.payRoll.report,report);
    assert.equal(s.supplies,start-offer.cost);assert.match(payHearingPanel(s),/Sealed entry/);
    assert.equal(G.rollHistory(intact(s))[0],G.rollHistory(s)[0]);
    refused(s,()=>G.sealPayRoll(s,choice));
    refused(s,()=>G.advanceChapter(s,{lastChapter:3}));
    ok(G.advanceChapter(s));assert.equal(intact(s).chapter,4);
    s.payRoll.witness=who==='leave'?'lucan':'sabinus';assert.throws(()=>G.serialize(s),/pay roll/);
  }
  const s=checkpoint('end-3');s.supplies=0;refused(s,()=>G.sealPayRoll(s,'double'));
});
test('Milan closes the unused option. Rome charges differently for an open, private or absent record',()=>{
  const council=checkpoint('ch7-council');ok(G.startEncounter(council));
  assert.match(G.hearingBrief(council),/One night watch/);
  for(const c of G.caseOptions(council)){
    const s=intact(council),before=G.serialize(s),preview=G.previewCase(s,c.id);
    assert.equal(G.serialize(s),before);ok(preview);ok(G.presentCase(s,c.id));
    refused(s,()=>G.presentCase(s,c.id==='company-roll'?'survivor-witness':'company-roll'));
    ok(G.retry(s));assert.equal(G.serialize(s),before);
  }
  for(const [mode,cost]of [['public',0],['private',2],['absent',3]]){
    const s=checkpoint('ch11-accounts');
    if(mode==='absent')delete s.payRoll;
    if(mode==='private')s.commandCampaign.records.find(r=>r.id==='ch7-council').case='company-roll';
    ok(G.startEncounter(s));const a=G.caseOptions(s).find(c=>c.id==='public-accounts');
    assert.match(a.label,mode==='public'?/Milan/:mode==='private'?/Cross-examine/:/Rebuild/);
    const named=s.encounter.units.find(u=>u.name==='Aurelia Tertia'),before=named.stance;
    ok(G.presentCase(s,a.id));assert.ok(named.stance>before);
    assert.equal(s.encounter.staged.supplies+cost,0);intact(s);
  }
});
test('a pre-hearing save keeps the original four sittings on Retry, while future departures get the new docket',()=>{
  for(const id of ['ch7-council','ch10-tribunal','ch11-accounts','ch11-adlection']){
    const camp=checkpoint(id);
    // Recreate the older schema at the same legally earned departure.
    delete camp.payRoll;delete camp.contractEdition;
    const s=intact(camp);ok(G.startEncounter(s));
    const e=s.encounter,brief=G.hearingBrief(s);
    assert.ok(brief);assert.equal(e.commandCampaign.hearing,id==='ch7-council'?1:2);
    assert.equal(e.log.pop(),brief);delete e.commandCampaign.hearing;
    if(id!=='ch7-council')e.log[e.log.length-1]=`${e.majority} of ${e.electorate} votes required at the end of turn ${e.turnLimit}. An early majority does not end the debate; a tie fails.`;
    const old=G.serialize(s),options=G.caseOptions(s);
    const restored=G.deserialize(old);ok(G.endTurn(restored));
    ok(G.retry(restored));
    assert.equal(G.serialize(restored),old,id);
    assert.equal(G.hearingBrief(restored),'');
    assert.deepEqual(G.caseOptions(restored),options);
    assert.equal(G.coalitionWhipForecast(restored).early,null);
    const fresh=intact(camp);ok(G.startEncounter(fresh));
    assert.equal(G.hearingBrief(fresh),brief);
    const start=G.serialize(fresh);ok(G.retry(fresh));assert.equal(G.serialize(fresh),start);
  }
});
test('updating the early-vote instructions leaves older hearing logs byte-identical on retry',()=>{
  for(const id of ['ch10-tribunal','ch11-accounts','ch11-adlection']){
    const s=checkpoint(id);ok(G.startEncounter(s));const e=s.encounter;
    assert.match(e.log.at(-2),/call the vote early/);
    assert.equal(e.log.pop(),G.hearingBrief(s));
    e.commandCampaign.hearing=1;e.log[e.log.length-1]=`${e.majority} of ${e.electorate} votes required at the end of turn ${e.turnLimit}. An early majority does not end the debate; a tie fails.`;
    e.log.push(G.hearingBrief(s));
    const old=G.serialize(s),restored=intact(s);
    ok(G.endTurn(restored));ok(G.retry(restored));
    assert.equal(G.serialize(restored),old,id);
  }
});
function petition(version=2){
  const s=checkpoint('ch11-adlection');ok(G.startEncounter(s));
  const e=s.encounter;
  if(version<2){
    assert.equal(e.log.pop(),G.hearingBrief(s));
    e.log[e.log.length-1]=`${e.majority} of ${e.electorate} votes required at the end of turn ${e.turnLimit}. An early majority does not end the debate; a tie fails.`;
    if(version===1){e.commandCampaign.hearing=1;e.log.push(G.hearingBrief(s));}
    else delete e.commandCampaign.hearing;
  }
  return intact(s);
}
test('a majority and Denounce cannot carry an unintroduced admission petition at the deadline',()=>{
  const s=petition(),start=G.serialize(s);
  assert.match(commandIntelligence(s),/Choose a sponsor/);
  assert.match(fieldMarkup({state:s,kind:'chamber'}),/data-role="motionButton"[^>]*>[^<]*<span class="rt-long">Sponsor<\/span>/);
  const result=playEncounter(s);
  assert.equal(result.status,'lost');assert.ok(result.used.includes('denounce'));
  assert.ok(G.voteCount(s).for>=s.encounter.majority);
  assert.deepEqual(missingAbilities(s),['sponsor']);
  assert.match(s.encounter.log.at(-1),/sponsor must introduce/);
  assert.match(encounterDebrief(s.encounter).diagnostic,/lacked a sponsor/);
  refused(s,()=>G.commitEncounter(s));const restored=intact(s);
  ok(G.retry(restored));assert.equal(G.serialize(restored),start);
  s.encounter.status='won';assert.equal(G.commitEncounter(s).ok,false);
  assert.throws(()=>intact(s),/petition sponsor/);
});
for(const [choice,name,cost] of [
  ['earned-office','Faustus',{army:-6,public:3,political:0}],
  ['provincial-guarantee','Longinus',{army:0,public:-4,political:4}]
])test(name+' introduces exactly one petition, charges the stated price and leaves the correct practice rules',()=>{
  const s=petition(),start=G.serialize(s);
  const r=playEncounter(s,{beforeTurn(q){
    if(q.encounter.turn!==2)return;
    const meters={...q.meters};
    ok(G.presentCase(q,choice));assert.deepEqual(q.meters,meters);
    assert.deepEqual(q.encounter.staged.meters,cost);
    assert.match(G.hearingBrief(q),new RegExp(name+' has introduced'));
    assert.doesNotMatch(commandIntelligence(q),/Choose a sponsor/);
    assert.match(fieldMarkup({state:q,kind:'chamber'}),/data-role="motionButton"[^>]*>[^<]*<span class="rt-long">Vote agenda<\/span>/);
    const loaded=intact(q);ok(G.endTurn(loaded));
    const other=choice==='earned-office'?'provincial-guarantee':'earned-office';
    refused(loaded,()=>G.presentCase(loaded,other));
    ok(G.retry(loaded));assert.equal(G.serialize(loaded),start);
  }});
  assert.equal(r.status,'won');assert.deepEqual(missingAbilities(s),[]);
  const rec=practiceRecord(s);ok(G.commitEncounter(s));s.history.at(-1).served=rec.stamp;
  const filed=s.commandCampaign.records.at(-1);
  assert.equal(filed.hearing,2);assert.equal(filed.case,choice);
  assert.ok(G.rollHistory(s).some(line=>line.includes(name)));
  refused(s,()=>G.commitEncounter(s));
  const trial=asServed(intact(s),rec.id,rec);
  assert.ok(missingAbilities(trial).includes('sponsor'));
  filed.case=null;assert.throws(()=>intact(s),/petition sponsor/);
});
test('the original admission rules survive an unsponsored win and As served practice',()=>{
  const s=petition(1);assert.match(G.hearingBrief(s),/sponsor may/);
  assert.equal(playEncounter(s).status,'won');assert.equal(s.encounter.commandCampaign.case,null);
  const rec=practiceRecord(s);ok(G.commitEncounter(s));s.history.at(-1).served=rec.stamp;
  const trial=asServed(intact(s),rec.id,rec);assert.equal(trial.encounter.commandCampaign.hearing,1);
  assert.equal(playEncounter(trial).status,'won');
});
test('patron-backed reruns and retries keep each admission edition without granting a sponsor',()=>{
  for(const version of [0,1,2]){
    const s=petition(version);
    while(s.encounter.status==='active')ok(G.endTurn(s));
    assert.equal(s.encounter.status,'lost');ok(G.acceptFallback(s));
    assert.equal(s.encounter.commandCampaign.hearing,version||undefined);
    const q=intact(s);ok(G.retry(q));assert.equal(G.serialize(q),G.serialize(s));
    assert.equal(missingAbilities(q).includes('sponsor'),version===2);
    assert.equal(q.encounter.commandCampaign.case,null);
  }
});
test('pivotal delegates, early hearings, and a full legitimacy vote follow the visible reply',()=>{
  for(const id of ['ch10-tribunal','ch11-accounts','ch11-adlection','ch12-legitimacy']){
    const s=checkpoint(id);ok(G.startEncounter(s));const e=s.encounter;
    const before=G.serialize(s),f=G.coalitionWhipForecast(s);
    assert.equal(G.serialize(s),before);assert.equal(new Set(f.pivots.map(p=>p.id)).size,2);
    ok(G.endTurn(s));assert.equal(G.voteCount(s).for,f.projectedVotesAfterRivals);
    ok(G.presentCase(s,G.caseOptions(s).find(c=>c.preview.ok).id));
    const gate=G.coalitionWhipForecast(s).early;
    if(id==='ch12-legitimacy')assert.equal(gate,null);
    else assert.ok(gate&&gate.turn<e.turnLimit);
    intact(s);
  }
  const s=checkpoint('end');assert.equal(s.rank,'Augustus');assert.match(G.rollHistory(s).join(' '),/public evidence/);
  assert.equal(s.history.find(h=>h.id==='ch12-legitimacy').turns,14);
  assert.ok(s.history.find(h=>h.id==='ch11-accounts').turns<10);
});
test('the first decree settles one petition and reconciles every remaining contract exactly once',()=>{
  for(const terms of ['pay','revise','repudiate']){
    const s=checkpoint('end-12'),obligation=G.decreeOptions(s).claims[0];assert.ok(obligation);
    // Deliberately leave a second, negotiated petition outstanding.
    const a=s.progression.agreements.at(-1);a.status='open';
    const key='agreement/'+a.id,opening=G.serialize(s),plan=G.decreeOptions(s);
    assert.ok(plan.claims.some(o=>o.key===key));assert.match(decreePanel(s),/Renegotiate/);
    assert.equal(G.serialize(s),opening);
    ok(G.firstDecree(s,key,terms));refused(s,()=>G.firstDecree(s,obligation.key,'revise'));
    const before=commitments(s).find(o=>o.id===a.id&&o.kind==='agreement');
    assert.equal(before.status,{pay:'honoured',revise:'renegotiated',repudiate:'broken'}[terms]);
    const resumed=intact(s);ok(G.advanceChapter(resumed));
    assert.equal(commitments(resumed).some(o=>o.status==='open'),false);
    assert.deepEqual(commitments(resumed).find(o=>o.id===a.id),before);
    assert.match(G.decreeAccount(intact(resumed)),new RegExp(a.personName));
    refused(resumed,()=>G.advanceChapter(resumed));
  }
});
test('the ferry offers a bounded, unrewarded withdrawal only when people can be brought back',()=>{
  for(const answer of ['issue','guarantee']){
    const s=checkpoint('ch8-ferry');
    if(answer==='issue'&&s.supplies<5&&G.reliefOptions(s).some(o=>o.id==='escort'&&o.available))ok(G.sendRelief(s,'escort'));
    ok(G.startEncounter(s));
    for(let t=0;t<30&&s.encounter.status==='active';t++)ok(G.endTurn(s));
    assert.equal(s.encounter.status,'lost');assert.ok(G.withdrawalOffer(s));
    const again=intact(s);ok(G.retry(again));assert.equal(again.encounter.status,'active');
    const before=G.serialize(s),earned=s.soldier.tpEarned;
    const practice=G.practiceEscort(s);ok(practice);assert.equal(G.serialize(s),before);
    assert.ok(practice.state.archiveReplay);assert.equal(practice.state.encounter.status,'active');
    const lost=intact(s);for(const u of lost.encounter.units.filter(u=>u.role==='escort'))u.hp=0;
    refused(lost,()=>G.withdrawEscort(lost));
    const gold=s.supplies;ok(G.withdrawEscort(s));assert.equal(s.supplies,Math.max(0,gold-3));
    assert.equal(s.soldier.tpEarned,earned);assert.equal(s.history.at(-1).result,'withdrawn');
    assert.equal(s.milestones.includes('encounter:ch8-ferry'),false);
    assert.match(G.departureCheck(intact(s)),/Aelia/);refused(s,()=>G.startEncounter(s));refused(s,()=>G.advanceChapter(s));
    ok(G.answerFerryPetition(s,answer));refused(s,()=>G.answerFerryPetition(s,answer));intact(s);
    assert.equal(s.obligations.some(o=>o.id==='ferry-restitution'),answer==='guarantee');
    ok(G.startEncounter(s));assert.equal(s.encounter.id,'ch8-crossing');intact(s);
  }
});
test('a single forecast includes carried obligations, the extra causeway and the real cost in both modes',()=>{
  for(const controls of [undefined,'realtime']){
    const s=checkpoint('ch5-mine');s.supplies=20;ok(G.prepareCompany(s,'support'));
    ok(G.chooseOperationalPlan(s,'engineers'));ok(G.chooseFieldApproach(s,'breach'));
    const before=G.serialize(s),p=G.departureForecast(s);assert.equal(p.defence,25);assert.equal(p.flank,true);
    assert.equal(p.running,13);assert.equal(p.reserve,G.quartermasterForecast(s).totalCommittedCost);
    assert.match(departureMap(s),/9G/);assert.match(chapterNote(s),/Dura-Europos/);assert.equal(G.serialize(s),before);
    ok(G.startEncounter(s,controls?{controls}:{}));assert.equal(s.supplies,p.running);assert.equal(s.encounter.terrain[6][8],'road');
    const started=G.serialize(s);ok(G.retry(s));assert.equal(G.serialize(s),started);
  }
});
test('a convoy can close a military route and cost the support of a named officer',()=>{
  const s=checkpoint('ch7-council');s.meters.army=60;const offer=G.reliefOptions(s).at(-1);
  assert.match(offer.summary,/Valens.*closes/);ok(G.sendRelief(s,offer.id));assert.equal(s.meters.army,36);
  assert.equal(G.finaleForecast(s).routes.some(o=>o.id==='defection'),false);
  refused(s,()=>G.sendRelief(s,'wagons'));ok(G.startEncounter(s));
  const valens=s.encounter.units.find(u=>u.negotiatorId==='valens');
  assert.equal(G.agreementOptions(s,valens.id).enabled,false);intact(s);
});
test('leadership shares one ten-point pool in both modes and cannot be claimed for a defeat',()=>{
  for(const controls of [undefined,'realtime']){
    const e={kind:'battle',status:'won',tacticsEdition:35,id:'ch8-ferry',controls,units:[{role:'escort',hp:4,escorted:true}],staged:{killTP:10}};
    assert.deepEqual(battleTraining(e),{combat:6,leadership:4,reason:'Convoy brought through intact',total:10});
    e.units[0].hp=0;assert.equal(battleTraining(e).leadership,0);
    Object.assign(e,{id:'ch2-marsh',units:[{role:'escort',hp:1}],usedAbilities:['assist']});assert.equal(battleTraining(e).leadership,4);
    Object.assign(e,{id:'ch4-gate',units:[{id:'ally0',side:'ally',hp:1,morale:42,cohesion:50}]});assert.equal(battleTraining(e).leadership,3);
    Object.assign(e,{id:'ch12-confrontation',route:'surrender'});assert.equal(battleTraining(e).leadership,6);
    e.status='lost';assert.equal(battleTraining(e).leadership,0);
  }
});
test('an observed volley can be shielded or drawn, never scouted through smoke or hidden ranks',()=>{
  const s=checkpoint('ch5-mine');s.supplies=20;ok(G.chooseFieldApproach(s,'breach'));ok(G.startEncounter(s,{controls:'realtime'}));
  const w=G.realtimeWorld(s);
  for(let i=0;i<250&&!observedVolley(w)?.feint;i++)run(w,3);
  const f=observedVolley(w);assert.ok(f?.feint);assert.equal(f.cover.payload.abilityId,'brace');
  const hidden=structuredClone(w),unit=hidden.squads.find(q=>q.id===f.bow);
  for(const a of membersOf(hidden,unit))a.hidden=true;
  assert.equal(observedVolley(hidden),null);
  const fog=structuredClone(w);fog.smokeClouds=[{x:(f.from.x+f.to.x)/2,z:(f.from.z+f.to.z)/2,radius:4,until:w.tick+100}];
  assert.equal(observedVolley(fog),null);
  const before=worldHash(w);assert.ok(tacticalShapes(w).danger.length);assert.equal(worldHash(w),before);
  ok(queueCommand(structuredClone(w),f.cover));ok(queueCommand(w,f.feint));
  const id=f.feint.payload.squads[0];run(w,Math.floor(TIME.roundTicks*.6));
  assert.equal(w.squads.find(q=>q.id===f.bow).plan.targetId,id);ok(G.saveRealtime(s,w));
  const saved=G.realtimeWorld(intact(s));run(saved,TIME.roundTicks);run(w,TIME.roundTicks);
  assert.equal(worldHash(saved),worldHash(w));assert.notEqual(w.squads.find(q=>q.id===id).order?.kind,'decoy');
});
