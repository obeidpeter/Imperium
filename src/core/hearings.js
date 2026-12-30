// A receipt is evidence, not a new currency. Store only the countersignature
// and the filed choice. The underlying service, witness and report already
// belong to the chronicle. No choice is inferred for older campaigns.
import {clamp,note,result} from './shared.js';
import {ISSUE_CASES} from '../data/command-campaign.js';
import {NEGOTIATORS} from '../data/negotiators.js';

const seals=[
  {id:'witness',label:'Enter the missing watch',cost:0,public:4,political:-1,rival:-4,comrade:5,
    entry:'One night watch unpaid. Issue the arrears to the bearer.',effect:'The guard receives his pay. Crispus must account for a shortage.'},
  {id:'official',label:'Accept the tribune’s account',cost:0,public:-2,political:4,rival:5,comrade:-4,
    entry:'Chest received whole. Strike the extra watch from the account.',effect:'Crispus closes the books. The guard goes without his wage.'},
  {id:'double',label:'Buy a second seal',cost:2,public:2,political:2,rival:-1,comrade:3,
    entry:'The chest balances only after a separate payment for one watch.',effect:'The guard receives his pay from your stores. Crispus signs the shortfall beside your name.'}
];
const sign=n=>n>0?'+'+n:String(n);
const witnessId=s=>s.decisions.ch2==='leave'?'sabinus':'lucan';
const witnessName=s=>s.decisions.ch2==='leave'?'Sabinus':'Lucan';
const clerk=s=>s.decisions.ch3==='share'?'Crispus':s.name;
const asText=(s,o)=>'“'+o.entry+'” Report of '+clerk(s)+'. '+witnessName(s)+' marked the watch. '+o.effect;
const signed=s=>seals.find(x=>x.id===s.payRoll?.seal);
const filed=(s,id)=>s.commandCampaign?.records?.find(r=>r.id===id&&r.hearing===1)?.case;
const chronicle=(s,t)=>{s.log.push(t);if(s.log.length>100)s.log.shift();};

export function payHearing(s){
  if(!s||s.tacticsEdition!==35||s.archiveReplay||s.chapter!==3||s.phase!=='promotion'||s.payRoll||
     !s.history.some(h=>h.id==='ch3-rolls'&&h.result==='won')||!s.decisions.ch3)return null;
  const name=witnessName(s);
  return {witness:name,clerk:clerk(s),opening:'One wage is missing. '+name+' kept watch over the pay chest, but the ink stops one line before his name.',
    options:seals.map(o=>({...o,available:s.supplies>=o.cost,
      summary:o.effect+' '+[o.cost&&o.cost+' supplies', 'Public '+sign(o.public),'Political '+sign(o.political),name+' '+sign(o.comrade),'Crispus '+sign(o.rival)].filter(Boolean).join(' · ')}))};
}
export function sealPayRoll(s,id){
  const o=payHearing(s)?.options.find(x=>x.id===id);
  if(!o?.available)return result(false,o?'A second seal needs two supplies.':'The pay hearing is closed.');
  s.payRoll={seal:o.id,witness:witnessId(s),report:s.decisions.ch3};s.supplies-=o.cost;
  for(const k of ['public','political'])s.meters[k]=clamp(s.meters[k]+o[k]);
  for(const k of ['comrade','rival'])s.relationships[k]=clamp(s.relationships[k]+o[k],-100,100);
  const receipt=asText(s,o);chronicle(s,receipt);return result(true,receipt);
}

const civilCases={
  'shared-tenure':{label:'Issue seed against shared tenure',detail:'Households keep their plots. The landholders lose exclusive use.',interest:'law',opposition:'office',member:5,public:5,political:-2},
  'grain-receipts':{label:'Release grain to town bakers',detail:'Bread reaches the town now. Displaced farmers must borrow seed.',interest:'grain',opposition:'security',member:7,political:4,public:-2},
  'earned-office':{label:'Ask Faustus to sponsor your service',detail:'Gaius Faustus puts his veterans behind you in return for releasing a cohort to retire.',interest:'service',opposition:'office',member:0,army:-6,public:3},
  'provincial-guarantee':{label:'Seek Longinus’s guarantee',detail:'Decimus Longinus will introduce you if his clients receive the first land survey.',interest:'law',opposition:'security',member:1,public:-4,political:4}
};
const docketIds=['ch7-council','ch10-tribunal','ch11-accounts','ch11-adlection'];
// The second docket explains when early votes are possible, and requires
// a sponsor for admission. A stored hearing keeps its original opening
// message, requirements and prices in retries and recorded practice.
const admission='ch11-adlection';
const earlyDocket=id=>id!=='ch7-council'&&docketIds.includes(id);
const validDocket=(id,v)=>(v===1&&docketIds.includes(id))||(v===2&&earlyDocket(id));
const hasDocket=e=>validDocket(e?.id,e?.commandCampaign?.hearing);
export const canCallEarly=e=>e?.id!=='ch7-council'&&hasDocket(e);
export function hearingVersion(s,e,record=null){
  if(s.campaignEdition!==34||e.politicsVersion!==2||s.tacticsEdition!==35||!docketIds.includes(e.id))return;
  return record?record.hearing:earlyDocket(e.id)?2:1;
}
const sponsors={'earned-office':'Faustus','provincial-guarantee':'Longinus'};
const isSponsor=id=>typeof id==='string'&&Object.hasOwn(sponsors,id);
export const admissionNeedsSponsor=e=>e?.id===admission&&e.commandCampaign?.hearing===2&&!isSponsor(e.commandCampaign.case);
export function openHearing(s,e,record=null){
  const version=hearingVersion(s,e,record);if(!version)return;
  e.commandCampaign.hearing=version;
  // Campaigns without the standing coalition still meet named delegates.
  for(const u of e.units.filter(u=>u.role==='voter'&&!u.negotiatorId)){
    const rep=NEGOTIATORS[Number(u.id.slice(6))];if(rep)u.name=rep.name;
  }
  const intro=hearingBrief(s,e);if(intro)note(e,intro);
}
export function hearingBrief(s,e=s.encounter){
  if(!hasDocket(e))return '';
  const seal=signed(s);
  if(e.id==='ch7-council')return seal?'At Milan the clerk reads the marked roll. '+asText(s,seal)+' Choose public evidence or a private concession.':'No sealed correction travelled with the chest. The service roll and witnesses can still be heard.';
  if(e.id==='ch10-tribunal')return 'There is grain for either seed or bread. Which remedy will carry out the judgment?';
  if(e.id===admission){
    if(e.commandCampaign.hearing===1)return 'One sponsor may introduce your petition. Weigh the cost before asking.';
    return admissionNeedsSponsor(e)?'A sponsor must introduce your petition. Present one case with your soldier’s speech, use Denounce and secure a majority.':
      sponsors[e.commandCampaign.case]+' has introduced your petition. Admission also requires Denounce and a majority.';
  }
  if(e.id==='ch11-accounts')return (seal?'The committee unrolls the strip from the pay chest. '+asText(s,seal):'There is no signed entry. Reconstruct the watch from provincial receipts, or settle in private.')+' '+milanLine(s);
  return '';
}
function milanLine(s){
  const c=filed(s,'ch7-council');
  return !signed(s)?'':c==='survivor-witness'?witnessName(s)+' gave public evidence at Milan. The minutes are admissible.':
    c==='company-roll'?witnessName(s)+' took a private allowance at Milan. The clerk must reopen a sealed file.':'No Milan deposition was filed.';
}
function hearingOption(s,e,id){
  if(!hasDocket(e))return null;
  if(civilCases[id])return civilCases[id];
  const seal=signed(s),name=witnessName(s),milan=filed(s,'ch7-council');
  if(e.id==='ch7-council'&&seal){
    if(id==='survivor-witness'){
      const hurt=s.company?.find(v=>v.id===witnessId(s))?.recovery>0;
      return {label:hurt?'Read '+name+'’s deposition':'Call '+name+' publicly',detail:(hurt?'An orderly reads the signed deposition. ':name+' repeats the entry under oath. ')+
        'The private allowance closes. The public minutes reduce the cost of a later inquiry.',member:0,interest:'service',opposition:'office',public:3,political:-1,extra:seal.id==='official'?0:1};
    }
    return {label:'Keep the watch off the minutes',detail:name+' receives a private allowance. No public testimony can be called. Reopening the file in Rome will cost more.',member:4,interest:'office',opposition:'law',political:4,public:-1};
  }
  if(e.id!=='ch11-accounts')return null;
  if(id==='public-accounts'){
    const cost=!seal?3:milan==='company-roll'?2:milan==='survivor-witness'||seal.id==='double'?0:1;
    return {label:!seal?'Rebuild the roll from night orders':seal.id==='double'?'Confront Crispus with both seals':milan==='survivor-witness'?'Read the Milan minutes against the roll':'Cross-examine the pay clerk',
      detail:(!seal?'Provincial copyists recover the missing watch. ':seal.id==='official'?'The sentry list contradicts the official account. ':'The night orders corroborate the missing wage. ')+
        'Aurelia Tertia insists on a public correction.',member:5,interest:'law',opposition:'office',cost,extra:seal?.id==='double'?2:milan==='survivor-witness'?1:0,public:5,political:-1};
  }
  return {label:'Seal the discrepancy in committee',detail:'Publius Rufinus accepts a private settlement. The petitioners lose the right to question the clerk.',
    member:4,interest:'office',opposition:'law',cost:!seal?2:0,extra:milan==='company-roll'||seal?.id==='official'?1:0,political:4,public:-4};
}
const priceText=o=>[o.cost&&(o.cost===1?'1 supply':o.cost+' supplies')+' on victory (any shortage costs 2 Political each)',
  ...['army','public','political'].filter(k=>o[k]).map(k=>k[0].toUpperCase()+k.slice(1)+' '+sign(o[k]))].filter(Boolean).join(' · ');
export function hearingCases(s,e=s.encounter){
  return (ISSUE_CASES[e?.id]??[]).map(c=>{
    const o=hearingOption(s,e,c.id);if(!o)return c;
    const named=NEGOTIATORS[o.member].name;
    const shortened=e.id==='ch7-council'?'':' Keep '+named+' in favour for an early decision.';
    return {...c,label:o.label,description:o.detail+' '+priceText(o)+'. '+named+' gains '+(1+(o.extra??0))+' extra stance before resistance.'+shortened,
      interest:o.interest,opposition:o.opposition,advocate:'member'+o.member,bonus:1+(o.extra??0)};
  });
}
export function stageHearing(s,id){
  const e=s.encounter,o=hearingOption(s,e,id);if(!o)return;
  const cost=o.cost??0;
  for(const key of ['army','public','political'])e.staged.meters[key]+=o[key]??0;
  if(cost)e.staged.supplies-=cost;
}
export function hearingShortfall(s,e){
  if(!hasDocket(e)||!e.commandCampaign.case)return 0;
  const cost=hearingOption(s,e,e.commandCampaign.case)?.cost??0;
  return Math.min(cost,Math.max(0,-s.supplies-(e.staged.supplies??0)));
}
export function finishHearing(s,e){
  const id=e.commandCampaign?.case,o=id&&hearingOption(s,e,id);if(!o)return;
  const short=hearingShortfall(s,e);
  if(short)s.meters.political=clamp(s.meters.political-2*short);
  chronicle(s,o.label+'. '+o.detail+(short?' The treasury made up '+short+' missing '+(short===1?'supply':'supplies')+'. Political −'+2*short+'.':''));
}
// Shorter sittings are earned by winning the named delegate after the
// opposition speaks. At the deadline the named delegate need not vote for you.
export function hearingThreshold(e){
  if(!canCallEarly(e))return null;
  const id=e.commandCampaign.case;
  if(!id)return null;
  const i=e.id==='ch11-accounts'?(id==='public-accounts'?5:4):civilCases[id]?.member;
  const delegate=e.units.find(u=>u.id==='member'+i);
  if(!delegate)return null;
  return {delegate,turn:e.id==='ch10-tribunal'?4:e.id==='ch11-accounts'?5:3};
}

export function rollHistory(s){
  const seal=signed(s),lines=[];
  if(seal)lines.push(asText(s,seal));
  if(seal&&s.history.some(h=>h.id==='ch7-council'))lines.push(milanLine(s));
  for(const entry of s.commandCampaign?.records??[]){
    if(!validDocket(entry.id,entry.hearing)||!entry.case||entry.id==='ch7-council')continue;
    const o=hearingOption(s,{id:entry.id,commandCampaign:entry},entry.case);
    if(o)lines.push(o.label+'. '+o.detail+' '+NEGOTIATORS[o.member].name+' backed the case for an extra '+(1+(o.extra??0))+' stance before resistance.');
  }
  return lines;
}
export function validateHearings(s,fail){
  if(s.payRoll!==undefined){
    const r=s.payRoll;
    if(!r||!signed(s)||s.campaignEdition!==34||r.report!==s.decisions.ch3||!['share','claim'].includes(r.report)||
       r.witness!==witnessId(s)||Object.keys(r).length!==3||(!s.archiveReplay&&(!s.history.some(h=>h.id==='ch3-rolls'&&h.result==='won')||s.chapter<3||s.chapter===3&&s.phase!=='promotion')))fail('pay roll.');
  }
  for(const x of [...(s.commandCampaign?.records??[]),s.encounter?.commandCampaign]){
    if(x?.hearing===undefined)continue;
    const active=x===s.encounter?.commandCampaign;
    const id=active?s.encounter.id:x.id;
    if(!validDocket(id,x.hearing)||s.tacticsEdition!==35)fail('hearing.');
    if(id===admission&&x.hearing===2&&(!active||s.encounter.status==='won'||x.case!==null)&&!isSponsor(x.case))fail('petition sponsor.');
  }
}
