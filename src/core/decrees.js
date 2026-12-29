import {commitments} from '../data/campaign.js';
import {clamp,clone,result} from './shared.js';
import {settleAgreement} from './progression-politics.js';

const write=(s,line)=>{s.log.push(line);if(s.log.length>100)s.log.shift();};
export function settleObligation(state,id,honour){if(state.phase!=='camp')return result(false,'Resolve obligations in camp.');const obligation=state.obligations.find(o=>o.id===id);if(obligation&&state.chapter<(obligation.due??12))return result(false,'This obligation has not yet been called in.');if(!obligation||obligation.status!=='open')return result(false,'That obligation has already been resolved or does not exist.');obligation.status=honour?'honoured':'broken';if(!honour){if(['transport-favour','nephew-office'].includes(id))state.relationships.patron=clamp(state.relationships.patron-25,-100,100);if(id==='settler-farms')state.relationships.settler=clamp(state.relationships.settler-20,-100,100);if(id==='ferry-wages')state.meters.army=clamp(state.meters.army-10);if(id==='milan-immunity')state.meters.political=clamp(state.meters.political-4);}if(honour){const cost=Number(obligation.cost)||2;const unpaid=Math.max(0,cost-state.supplies);state.supplies=Math.max(0,state.supplies-cost);state.meters.public=clamp(state.meters.public-unpaid);write(state,`Honoured: ${obligation.promise}${unpaid?' Scarce resources make the treasury carry the shortfall.':''}`);}else{state.meters.public=clamp(state.meters.public-8);state.meters.political=clamp(state.meters.political-4);write(state,`Broken: ${obligation.promise} Public Confidence −8; Political Backing −4.`);}return result(true,`${obligation.to}: obligation ${obligation.status}.`);}

const choices=['pay','revise','repudiate'];
const claimKey=o=>o.kind+'/'+o.id;
const mayRule=s=>s.chapter===12&&s.phase==='promotion'&&!s.archiveReplay&&
  s.milestones.includes('senator')&&s.milestones.includes('confrontation');
const status={pay:'honoured',revise:'renegotiated',repudiate:'broken'};
const verdict={pay:'Pay in full',revise:'Renegotiate',repudiate:'Repudiate'};
const open=s=>commitments(s).filter(o=>o.status==='open');

// Accession is the final collection date, including debts just incurred in
// the legitimacy vote. The normal camp transactions keep their own guards.
// Only the imperial treasury can cover a cash shortfall for an agreement.
function resolve(s,o,terms){
  const agreement=o.kind==='agreement',creditor=agreement?s.progression.agreements:s.obligations;
  const entry=creditor.find(c=>c.id===o.id);
  if(entry?.status!=='open')return result(false,'This claim is no longer open.');
  if(terms==='revise'){
    const amount=Math.min(s.supplies,Math.floor(o.cost/2));
    s.supplies-=amount;s.meters.political=clamp(s.meters.political-3);
    // The replacement is service in kind, completed by the imperial staff.
    // The original promise is discharged without a full-payment trust bonus.
    entry.status='honoured';entry.renegotiated=true;
    const line=o.name+' accepts '+amount+' supplies and service from the imperial staff. Political −3.';
    write(s,line);return result(true,line);
  }
  const honour=terms==='pay',short=honour?Math.max(0,o.cost-s.supplies):0;
  const camp={...s,phase:'camp'};
  if(agreement&&short)camp.supplies+=short;
  const r=agreement?settleAgreement(camp,o.id,honour):settleObligation(camp,o.id,honour);
  if(!r.ok)return r;
  s.supplies=camp.supplies;
  if(short&&agreement){s.meters.public=clamp(s.meters.public-short);write(s,'Treasury advance for '+o.name+'. Public −'+short+'.');}
  return r;
}

function decide(s,key,terms){
  const o=open(s).find(c=>claimKey(c)===key);
  if(!o||!choices.includes(terms)||s.firstDecree||!mayRule(s))return result(false,'One named claim can be decided at accession.');
  const before=s.supplies,response=resolve(s,o,terms);if(!response.ok)return response;
  s.firstDecree={claim:key,terms,paid:before-s.supplies};
  return result(true,decreeAccount(s));
}

export function firstDecree(s,key,terms){return decide(s,key,terms);}
export function reconcileAccession(s){
  if(!mayRule(s))return;
  for(const o of open(s)){
    const response=resolve(s,o,s.decisions.ch12==='honour'?'pay':'repudiate');
    if(!response.ok)throw new Error('Invalid accession claim '+o.name);
  }
}
const diff=(from,to)=>Object.entries({Supplies:to.supplies-from.supplies,Army:to.meters.army-from.meters.army,
  Public:to.meters.public-from.meters.public,Political:to.meters.political-from.meters.political})
  .filter(([,d])=>d).map(([n,d])=>n+' '+(d>0?'+':'')+d).join(' · ')||'No change to supplies or standing';
export function decreeOptions(s){
  if(!mayRule(s))return null;
  const plan=clone(s);reconcileAccession(plan);
  return {defaultTerms:s.decisions.ch12==='honour'?'Pay every remaining claim. The treasury covers shortages at one Public per supply.':'Repudiate every remaining claim.',
    balance:diff(s,plan),open:open(s).length,claims:s.firstDecree?[]:open(s).map(o=>{
      const key=claimKey(o);
      return {...o,key,options:choices.map(terms=>{
        const copy=clone(s),r=decide(copy,key,terms);
        return {terms,label:verdict[terms],effect:diff(s,copy),available:r.ok};
      })};
    })};
}
export function decreeAccount(s){
  const d=s.firstDecree,ledger=commitments(s);
  if(d){
    const c=ledger.find(o=>claimKey(o)===d.claim);
    return c?'First decree · '+c.name+'. '+c.pledge+' The claim was '+status[d.terms]+' ('+d.paid+' supplies paid).'+
      (d.terms==='revise'?' Imperial staff supplied the rest in kind.':''):'';
  }
  if(ledger.some(o=>o.status==='open'))return '';
  if(ledger.some(o=>o.status==='broken'))return 'No petitions remain open. Creditors whose promises were broken demand guarantees on the next levy.';
  return 'The accounts are clear. The guilds trust the new seal and send the first grain convoy without an armed escort.';
}
export function validateDecree(s,fail){
  const d=s.firstDecree,accounts=[...s.obligations,...(s.progression?.agreements??[])];
  const amended=accounts.filter(o=>o.renegotiated!==undefined);
  if(amended.length!==(d?.terms==='revise'?1:0)||amended.some(o=>o.renegotiated!==true))fail('amended claim.');
  if(d===undefined)return;
  const c=commitments(s).find(o=>claimKey(o)===d?.claim);
  if(!c||!s.archiveReplay&&(!['promotion','epilogue'].includes(s.phase)||s.chapter!==12||!s.milestones.includes('confrontation'))||
    !choices.includes(d.terms)||c.status!==status[d.terms]||!Number.isInteger(d.paid)||d.paid<0||
    d.paid>(d.terms==='repudiate'?0:d.terms==='revise'?Math.floor(c.cost/2):c.cost))fail('first decree.');
}
