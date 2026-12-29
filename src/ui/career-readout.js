import {CHAPTERS,commitments} from '../data/campaign.js';
import {departureCheck} from '../core/game.js';
import {esc,roman} from './view-helpers.js';

export function nextClaim(state){
  return commitments(state).filter(c=>c.status==='open').sort((a,b)=>a.due-b.due||b.cost-a.cost)[0]??null;
}
export function claimText(state,claim=nextClaim(state)){
  if(!claim)return '';
  return `${claim.name} · ${claim.pledge} · ${claim.cost} supplies ${claim.due<=state.chapter?'due now':'by Chapter '+roman(claim.due)}`;
}
export function returnBrief(state){
  const ch=CHAPTERS.find(c=>c.id===state.chapter),next=ch?.encounters[state.encounterIndex??0],field=state.encounter;
  const past=state.log?.at(-1)??'',debt=claimText(state);
  let task=next?.title??ch?.title??'';
  if(state.phase==='camp'&&ch&&state.decisions&&state.soldier){
    const reason=departureCheck(state);
    task=reason||(next?`Depart for ${next.title}. ${next.objective}`:task);
  }else if(state.phase==='encounter'&&field){
    task=field.status==='won'?'Record the result of '+field.title+'.':field.status==='lost'?'Review the loss at '+field.title+'.':
      `Return to ${field.title}. ${field.objective??''}`;
  }else if(state.phase==='promotion')task='Receive your new appointment.';
  else if(state.phase==='epilogue')task='Read the closing oath and your record of service.';
  else if(state.phase==='intro')task='Read your orders for '+ch.title+'.';
  return {past,task,debt};
}
export function returnBriefMarkup(state){
  const {past,task,debt}=returnBrief(state);
  return '<dl class="return-brief">'+[['Last entry',past],['Next',task],['Due first',debt]]
    .filter(([,text])=>text).map(([key,value])=>`<div><dt>${key}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>';
}

// The first convoy in each district covers the minimum. The remaining
// dispatches show who is still waiting for a second load of grain.
export function districtReport({farms,river,town}){
  const missing=[];
  if(farms<2)missing.push('Mara’s family receives flour but no seed for the spring');
  if(river<2)missing.push('the river watch marches without a reserve');
  if(town<2)missing.push('the town granary has no second ration for its tenants');
  return missing.length?'Still waiting · '+missing.join('. Also, ')+'.':
    'Mara keeps seed for spring. The river patrol and the town granary both have a second load.';
}
export function governorLesson(settings){
  if(settings?.guide===false||['completed','dismissed'].some(k=>settings?.lessonProgress?.[k]?.includes('relief')))return '';
  return `<aside class="relief-story"><h4>A family at the granary</h4><p>Mara puts two bowls on your desk. “We can eat the first sack. The second is next year’s wheat.”</p>
    <p>Send a third cart to the town and only one to the farms. See which convoy will miss her, then adjust your dispatches before you commit.</p>
    <button type="button" class="text-link" data-cmd="skip-relief">Skip this lesson</button></aside>`;
}
