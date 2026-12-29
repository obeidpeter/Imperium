import {alive,clamp,clone,result} from './shared.js';

const passed=s=>s.history.some(h=>h.id==='ch8-parley'&&h.result==='won')&&s.negotiation&&s.chapterCapabilities[8]?.includes('negotiate');
const log=(s,t)=>{s.log.push(t);if(s.log.length>100)s.log.shift();return result(true,t);};
const claimId='ferry-restitution';

// Only the supply boats may be abandoned. The households must still have
// an escort off the field, a negotiated passage and the far bank to hold.
export function withdrawalOffer(s){
  const e=s?.encounter;
  if(s?.archiveReplay||s?.phase!=='encounter'||!s.snapshot||s.chapter!==8||s.encounterIndex!==1||!passed(s)||
     s.history.some(h=>h.id==='ch8-ferry')||e?.id!=='ch8-ferry'||e.status!=='lost'||e.kind!=='battle'||
     !e.units.some(u=>u.id==='hero'&&alive(u)))return null;
  const survivors=e.units.filter(u=>u.role==='escort'&&alive(u)).map(u=>u.name);
  if(!survivors.length)return null;
  const paid=Math.min(3,s.supplies),confidence=5+(3-paid)*2;
  return {paid,confidence,survivors,army:4,
    description:'Bring out '+survivors.join(' and ')+'. Leave the cargo and all rewards. Lose '+paid+' supplies, 4 Army and '+confidence+
      ' Public. Aelia will claim restitution in camp. You must still defend the far bank.'};
}
export function withdrawEscort(s){
  const cost=withdrawalOffer(s);if(!cost)return result(false,'Only a surviving escort can take the last boats back.');
  const e=s.encounter;
  // Deployment expenses stand. Discard all staged benefits, loot and
  // proficiency credit from this attempt. Never grant a victory milestone.
  s.capabilityUse=clone(s.snapshot.capabilityUse);
  s.chapterCapabilities=clone(s.snapshot.chapterCapabilities);
  s.supplies-=cost.paid;s.meters.army=clamp(s.meters.army-cost.army);s.meters.public=clamp(s.meters.public-cost.confidence);
  // Earlier operation bonuses were consumed at deployment. They cannot
  // travel to a second battle after the cargo is abandoned.
  for(const a of s.progression?.operationResults??[])if(e.appliedOperations?.includes(a.encounterId))a.consumedBy=e.id;
  for(const r of s.progression?.fieldReports??[])if(r.consumedBy==null)r.consumedBy=e.id;
  s.history.push({id:e.id,chapter:8,kind:'battle',turns:e.turn,result:'withdrawn',route:null,
    losses:e.units.filter(u=>u.side==='ally'&&!alive(u)).length,veterans:[]});
  s.ferryLoss={paid:cost.paid,survivors:cost.survivors.length,answer:null};
  if(s.companyOrders)s.companyOrders.package='none';
  if(s.commandCampaign)s.commandCampaign.plan='balanced';
  if(s.tacticsEdition===35)s.fieldApproach='balanced';
  s.encounterIndex=2;s.encounter=null;s.snapshot=null;s.phase='camp';
  return log(s,'The cargo is lost. The surviving households take the last boats. Aelia waits by the landing place.');
}
export function ferryPetition(s){
  if(s.archiveReplay||s.chapter!==8||s.phase!=='camp'||s.encounterIndex!==2||!s.ferryLoss||s.ferryLoss.answer)return null;
  return {claimant:'Aelia',message:'“You brought us here. Our tools and seed went to the bottom with your cargo. What shall we eat next winter?”',
    choices:[{id:'issue',label:'Issue seed now',cost:'2 supplies · Public +3',available:s.supplies>=2},
      {id:'guarantee',label:'Guarantee the next harvest',cost:'A claim for 4 supplies in Chapter X',available:true}]};
}
export function answerFerryPetition(s,id){
  const choice=ferryPetition(s)?.choices.find(c=>c.id===id);
  if(!choice?.available)return result(false,'Choose an affordable remedy at the landing place.');
  if(id==='issue'){s.supplies-=2;s.meters.public=clamp(s.meters.public+3);}
  else s.obligations.push({id:claimId,to:'Aelia and the ferry households',promise:'Replace the lost seed and tools before the harvest.',due:10,cost:4,
    consequence:'The ferry households will hold the governor to the landing-place promise.',status:'open'});
  s.ferryLoss.answer=id;
  return log(s,'Aelia records your answer. '+choice.label+' · '+choice.cost+'.');
}
export function validateWithdrawal(s,fail){
  const r=s.ferryLoss,entries=s.history.filter(h=>h.result==='withdrawn');
  if(r===undefined&&!entries.length)return;
  if(!r||entries.length!==1||entries[0].id!=='ch8-ferry'||entries[0].chapter!==8||!passed(s)||
    !Number.isInteger(r.paid)||r.paid<0||r.paid>3||![1,2].includes(r.survivors)||
    ![null,'issue','guarantee'].includes(r.answer)||s.obligations.some(o=>o.id===claimId)!==(r.answer==='guarantee')||
    !s.archiveReplay&&(s.chapter<8||s.chapter===8&&s.encounterIndex<2||!r.answer&&(s.phase!=='camp'||s.chapter!==8||s.encounterIndex!==2)||
      s.milestones.includes('encounter:ch8-ferry')||s.chapter>8&&!s.history.some(h=>h.id==='ch8-crossing'&&h.result==='won')))fail('ferry withdrawal.');
}
