import {ITEMS,WORN_PLACES} from '../data/items.js';
import {campFor,campPersonPresent,campPersonSpot} from '../data/camps.js';
import {commitments} from '../data/campaign.js';
import {campVisited,departureCheck} from '../core/game.js';
import {esc} from './view-helpers.js';
import {claimText} from './career-readout.js';
import {errandGuidanceList} from './errand-guidance.js';

const desks={quartermaster:'Quartermaster',smith:'Armourer',trader:'Trader'};
export function knownServices(state){
  if(!state?.soldier||state.phase!=='camp'||state.archiveReplay)return [];
  const visited=campVisited(state);
  return (campFor(state.chapter)?.people??[]).filter(p=>Object.hasOwn(desks,p.id)&&campPersonPresent(state,p)&&
    visited.includes(campPersonSpot(state,p)?.place??p.place)).map(p=>({id:p.id,label:desks[p.id],name:p.name}));
}
export function marchReview(state){
  const s=state.soldier,kit=[],wounds=[],news=[];
  if(!s)return null;
  if(s.lastWorn)for(const place of WORN_PLACES){
    const before=s.lastWorn[place],now=s.worn[place];
    if(before!==now)kit.push(`${ITEMS[before]?.name??'Empty'} → ${ITEMS[now]?.name??'Empty'}`);
  }
  for(const v of state.company??[])if(v.recovery>0)wounds.push(`${v.name} · ${v.recovery} encounter${v.recovery===1?'':'s'} to recover`);
  for(const lead of errandGuidanceList(state))if(lead.stage!=='done'&&lead.status!=='past')news.push(lead.title+' · '+lead.text);
  const last=state.fieldRecords?.at(-1);
  if(last?.choice&&last.outcome!=='forgone')news.unshift(`Field report · ${last.choice.replaceAll('-',' ')} · ${last.outcome}`);
  const due=commitments(state).filter(c=>c.status==='open').sort((a,b)=>a.due-b.due);
  return {kit,wounds,news,first:!s.lastWorn,due,services:knownServices(state),problem:departureCheck(state)};
}
export function readyToMarch(state){
  if(state.archiveReplay||state.phase!=='camp')return '';
  const r=marchReview(state);if(!r)return '';
  const row=(key,items,empty)=>`<div><dt>${esc(key)}</dt><dd>${items.length?items.map(esc).join('<br>'):empty}</dd></div>`;
  return `<details class="camp-disclosure march-review" id="march-review"><summary>Ready to march · ${r.problem?'preparation needed':'orders clear'}</summary>
    ${r.problem?`<p>${esc(r.problem)}</p>`:''}<dl>
    ${row('Kit since last action',r.kit,r.first?'First muster':'No changes')}
    ${row('Infirmary',r.wounds,'All fit for duty')}
    ${row('Field reports & leads',r.news,'No outstanding leads')}
    ${row('Open commitments',r.due.map(c=>claimText(state,c)),'No open claims')}</dl>
    <div class="panel-actions"><button data-cmd="soldier-panel" data-id="kit">Review kit</button>
    <button data-cmd="saved-outfits">Saved outfits</button>
    ${r.services.map(s=>`<button data-cmd="known-service" data-id="${s.id}" title="${esc(s.name)}">${s.label}</button>`).join('')}</div>
    <p class="muted">Visit a merchant’s station once in this camp to open their shop here.</p></details>`;
}
