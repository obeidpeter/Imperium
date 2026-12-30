// Exercises fork a validated camp checkpoint. Only a short reference to
// the start can enter history. No command tape or second copy of the career
// travels in a portable save.
import * as G from './game.js';
import {alive} from './shared.js';
import {worldHash,WORLD_VERSION} from './realtime/simulation.js';
import {TIME} from '../data/realtime-rules.js';
import {CHAPTERS} from '../data/campaign.js';

export const PRACTICE_RULES=1;
export const drills=Object.freeze({'ch8-ferry':'FORD','ch11-accounts':'VOTE'});
export const practiceSeeds=Object.freeze([137,275,831]);
export const atDeparture=s=>s?.phase==='camp'?G.getChapter(s)?.encounters[s.encounterIndex]:null;
// This is an identity check for the local record, not a trust boundary.
// A matching record must also pass all portable-save validation.
export const departureStamp=camp=>worldHash({rules:PRACTICE_RULES,world:WORLD_VERSION,camp});

export function practiceRecord(state){
  if(!state.snapshot||state.archiveReplay||state.encounter?.status!=='won')return null;
  const origin=G.serialize(state.snapshot);
  if(origin.length>G.SAVE_LIMIT)return null;
  return {version:PRACTICE_RULES,world:WORLD_VERSION,id:state.encounter.id,stamp:departureStamp(JSON.parse(origin)),origin};
}
function fork(camp,entry,extra={},options=camp.encounterOptions??{},record=null){
  const data=atDeparture(camp);
  if(!data)throw Error('The stored departure does not match this encounter.');
  const meta={encounterId:entry.id,title:data.title,chapter:camp.chapter,chapterTitle:G.getChapter(camp).title,
    recordedTurns:entry.turns??0,recordedLosses:entry.losses??0,controls:options.controls??'turns',
    difficulty:camp.difficulty??'standard',...extra};
  // Set the sandbox flag on BOTH sides of Retry. Start with the very same
  // rules used for the career, including sealed preparations and conditions.
  const started=G.startPracticeEncounter(camp,options,meta,record);
  if(!started.ok)throw Error(started.message);
  return started.state;
}
export function asServed(source,id,record){
  const entry=source?.history?.find(h=>h.id===id&&h.result==='won');
  if(!entry?.served||!record||entry.served!==record.stamp||record.id!==id||record.version!==PRACTICE_RULES||record.world!==WORLD_VERSION)
    throw Error('The original departure is unavailable on this device. Free practice is still available.');
  const camp=G.deserialize(record.origin);
  // Validation above may fill in defaults from an earlier version. Check
  // the exact record before those defaults were applied.
  if(departureStamp(JSON.parse(record.origin))!==entry.served||camp.seed!==source.seed||camp.name!==source.name||camp.chapter!==entry.chapter)
    throw Error('The saved departure is damaged or belongs to another chronicle. Free practice is still available.');
  const filed=source.commandCampaign?.records.find(r=>r.id===id);
  if(camp.campaignEdition===34&&!filed)throw Error('The original service record is missing. Free practice is still available.');
  return fork(camp,entry,{served:true},camp.encounterOptions??{},filed);
}
export function turningPoint(state){
  if(!state.snapshot||!state.encounter||!drills[state.encounter.id]||state.ironDiscipline&&!state.archiveReplay)
    throw Error('No turning point is available for this result.');
  const e=state.encounter;
  return fork(state.snapshot,{id:e.id,turns:e.turn,losses:e.units.filter(u=>u.side==='ally'&&!alive(u)).length},
    {turning:true},state.encounterOptions,e.commandCampaign);
}
export function challengeCode(id,seed,mode='turns'){
  if(!drills[id]||!practiceSeeds.includes(seed)||!['turns','realtime'].includes(mode))return null;
  return 'I'+PRACTICE_RULES+'-'+drills[id]+'-'+seed+'-'+(mode==='realtime'?'R':'T');
}
export function parseChallenge(text){
  const code=typeof text==='string'&&text.length<=32?text.trim().toUpperCase():'';
  const [edition,key,raw,letter]=code.split('-'),seed=Number(raw),mode=letter==='R'?'realtime':'turns';
  const id=Object.keys(drills).find(k=>drills[k]===key);
  if(!id||code!==challengeCode(id,seed,mode))throw Error('Use a challenge code from this edition, such as I1-FORD-275-T.');
  return {code,id,seed,mode,card:key+'-'+seed,chapter:CHAPTERS.find(c=>c.encounters.some(e=>e.id===id)).id};
}
export function beginChallenge(source,text,cards){
  const spec=parseChallenge(text);
  if(!source?.history?.some(h=>h.id===spec.id&&h.result==='won'))throw Error('Complete this encounter in your own chronicle to enter its challenge.');
  const camp=G.deserialize(JSON.stringify(cards[spec.card]));
  if(camp.seed!==spec.seed||camp.difficulty!=='standard'||camp.chapter!==spec.chapter)throw Error('This edition lacks that start.');
  return fork(camp,spec,{challenge:spec.code},{controls:spec.mode});
}
// Results are compared only within one versioned code and control model.
// All survivors count. The protected column counts too. A pledge spends
// supplies here even if its due date would have fallen later in a career.
export function challengeScore(state){
  const code=state?.archiveReplay?.challenge,e=state?.encounter;
  if(!code||!e||e.status==='active')return null;
  const spec=parseChallenge(code),w=e.realtime?.world,won=e.status==='won';
  if(spec.id!==e.id||spec.mode!==state.archiveReplay.controls||state.archiveReplay.turning)return null;
  const people=w?w.actors.filter(a=>a.side==='ally'||a.side==='player'||a.role==='escort'):
    e.units.filter(u=>u.side==='ally'||u.side==='player'||u.role==='escort');
  const standing=people.filter(a=>w?a.alive&&!a.down:alive(a)).length;
  const elapsed=w?w.tick:e.turn,limit=w?(w.mission?.deadline??e.turnLimit)*TIME.roundTicks:e.turnLimit;
  const pledged=[...(e.staged?.obligations??[]),...(e.staged?.agreements??[])].reduce((n,o)=>n+(o.cost??2),0);
  const supplies=Math.max(0,state.supplies+Math.min(0,e.staged?.supplies??0)-pledged);
  const survival=Math.round(600*standing/Math.max(1,people.length)),speed=Math.round(250*Math.max(0,1-elapsed/limit));
  const reserve=Math.round(150*Math.min(1,supplies/Math.max(1,state.snapshot.supplies)));
  return {code,won,standing,total:people.length,elapsed,time:w?(elapsed/TIME.ticksPerSecond).toFixed(1)+' s':elapsed+(e.kind==='contest'?' hours':' turns'),
    supplies,pledged,survival,speed,reserve,points:won?survival+speed+reserve:0};
}
