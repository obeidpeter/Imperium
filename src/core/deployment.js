import {CHAPTERS,commitments} from '../data/campaign.js';
import {FIELD_THEMES} from '../data/expanded-campaign.js';
import {BATTLE_SCENARIOS} from '../data/encounters.js';
import {clamp,result} from './shared.js';
import {companyPlan} from './campaign-options.js';
import {operationalPlan} from './command-campaign.js';
import {fieldApproachView} from './field-approaches.js';
import {operationChoices} from './progression-operations.js';
import {finaleRouteAdvisor} from './finale-routes.js';

const next=s=>CHAPTERS[s.chapter-1]?.encounters[s.encounterIndex];
const levies=[
  {id:'wagons',label:'Lend the army wagons',army:10,public:4,supplies:3},
  {id:'escort',label:'Release the armed convoy',army:24,public:13,supplies:7}
];
export function reliefOptions(s){
  if(s.tacticsEdition!==35||s.phase!=='camp'||s.chapter<5||s.reliefOrder||s.archiveReplay||!next(s))return [];
  const before=finaleRouteAdvisor(s).routes;
  return levies.map(o=>{
    const after={...s.meters,army:clamp(s.meters.army-o.army),public:clamp(s.meters.public+o.public)};
    const changed=finaleRouteAdvisor({meters:after}).routes.filter((r,i)=>r.unlocked!==before[i].unlocked);
    const officer=o.id==='escort'&&after.army<70;
    const allowed=s.meters.army>=55&&s.meters.army>=o.army;
    return {...o,available:allowed,after,officer,
      summary:'Army −'+o.army+' · Public +'+(after.public-s.meters.public)+' · Supplies +'+Math.min(o.supplies,99-s.supplies)+
        (officer?'. Below 70 Army, Titus Valens withdraws his support (−2 stance, no new bargains)':'')+
        changed.map(r=>'. '+r.label+(r.unlocked?' opens':' closes')).join('')+
        (!allowed?'. Needs 55 Army.':'')};
  });
}
export function sendRelief(s,id){
  const option=reliefOptions(s).find(o=>o.id===id);
  if(!option?.available)return result(false,'A relief convoy needs 55 Army and an unused warrant in camp.');
  s.reliefOrder={chapter:s.chapter,id,armyBefore:s.meters.army,officer:option.officer};
  Object.assign(s.meters,option.after);s.supplies=clamp(s.supplies+option.supplies,0,99);
  if(s.route&&!finaleRouteAdvisor(s).routes.some(r=>r.id===s.route&&r.unlocked)&&!['backer','battle'].includes(s.route))s.route=null;
  const message=option.label+'. '+option.summary;
  s.log.push(message);if(s.log.length>100)s.log.shift();return result(true,message);
}
export function validateRelief(s,fail){
  const o=s.reliefOrder;if(o===undefined)return;
  if(!o||s.tacticsEdition!==35||!Number.isInteger(o.chapter)||o.chapter<5||o.chapter>12||!s.archiveReplay&&o.chapter>s.chapter||
    !Number.isInteger(o.armyBefore)||o.armyBefore<55||o.armyBefore>100||!levies.some(l=>l.id===o.id)||
    o.officer!==(o.id==='escort'&&o.armyBefore-24<70))fail('relief warrant.');
}

const responses={
  balanced:'Expect the usual enemy deployment.',
  breach:'Enemy archers look for the commander carrying the tools.',
  diversion:'A visible enemy screens the false approach. Reinforcements arrive two rounds later.',
  advance:'Cavalry attempts the open flank. The column starts braced.'
};
const active=(enabled,options,id)=>enabled?options.find(x=>x.id===id):null;
export function departureForecast(s){
  if(s.phase!=='camp'||s.archiveReplay||!next(s))return null;
  const company=companyPlan(s),preparation=operationalPlan(s),approach=fieldApproachView(s),operation=operationChoices(s),data=next(s);
  const pack=active(company.enabled,company.packages,company.selectedPackage);
  const train=active(preparation.enabled,preparation.options,preparation.selected);
  const field=active(approach.enabled,approach.options,approach.selected);
  const branch=active(operation.enabled,operation.choices,operation.selected);
  const entries=[['Company',pack],['Preparation',train],['Approach',field],['Operation',branch]].filter(([,o])=>o).map(([label,o])=>({label,id:o.id,name:o.label,cost:o.cost??0}));
  const running=entries.reduce((n,row)=>{row.balance=n-row.cost;return row.balance;},s.supplies);
  const claims=commitments(s).filter(o=>o.status==='open').sort((a,b)=>a.due-b.due||a.cost-b.cost);
  const reserve=claims.reduce((n,c)=>n+c.cost,0),due=claims.filter(c=>c.due<=s.chapter);
  const payable=due.find(c=>c.cost<=running);
  const engineering=Number(train?.id==='engineers')+Number(field?.id==='breach');
  const wide=!!FIELD_THEMES[s.chapter-1].wide&&s.featureEdition===31&&!!pack;
  const flank=wide&&engineering===2;
  const response=field?responses[field.id]:'';
  const march=train?.id==='engineers'?'Commander walks throughout in real time. In turns, march −1 throughout'+
    (['advance','breach'].includes(field?.id)?' and up to −1 more for two rounds.':'.'):
    ['advance','breach'].includes(field?.id)?'For two rounds, walk in real time or march −1 in turns.':'';
  const defence=(train?.id==='engineers'?15:0)+(field?.id==='breach'?10:0);
  const roads=!wide?'':engineering?'Side gate 9C open · Footbridge 9F repaired'+(flank?' · Flank causeway 9G open':''):'Side gate 9C closed · Footbridge 9F damaged';
  const overlap=engineering===1||engineering===2?
    'A second engineering team costs 2 supplies. '+(train?.id==='engineers'?'The approach adds 10 defence and up to −1 march for rounds one and two.':'The train adds 15 defence and −1 march throughout.')+
    (wide?' Together they open a flank causeway at 9G.':' There is no extra side crossing here.'):'';
  const final=data.id==='ch12-confrontation';
  const advice=running<0?'Remove a supply package or use the free direct deployment.':
    payable?'After this deployment you can still honour '+payable.name+' for '+payable.cost+' supplies.':
    running<reserve?'Keep stores for '+claims[0].name+' or review the claim before marching.':
    reserve?'All recorded claims are covered.':'No stores are pledged.';
  return {id:data.id,entries,available:s.supplies,running,reserve,due:due.reduce((n,c)=>n+c.cost,0),after:running-reserve,
    map:pack?BATTLE_SCENARIOS[data.id]?.map:null,wide,flank,roads,response,march,overlap,defence,advice,
    routes:finaleRouteAdvisor(s).routes,window:final?'Last camp before the confrontation. Standing changes here can still close a route.':
      s.chapter===12?'Last vote before Rome. Agreements, speeches and the final camp can still change your standing.':
      'Route choices close when the final confrontation begins in Chapter XII.'};
}
