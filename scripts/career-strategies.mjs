// Reproducible campaign samples. Only ordinary player commands, and the
// existing tactical policy, are used. These are not human completion rates.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {runCommandCampaign} from './command-autoplay.mjs';
import * as G from '../src/core/game.js';
export const strategies=[
  {path:'legionary',name:'Army',route:'defection',seal:'witness',caseVariant:0,frugal:false,decisions:{}},
  {path:'explorator',name:'Relief',route:'surrender',seal:'double',caseVariant:1,frugal:true,relief:'escort',decisions:{ch3:'share',ch4:'hold',ch7:'refuse'}},
  {path:'librarius',name:'Senate',route:'settlement',seal:'official',caseVariant:0,frugal:true,decisions:{ch2:'leave',ch3:'share',ch4:'hold',ch6:'obey',ch7:'join',ch11:'patron'}}
];
const act=r=>assert.ok(r.ok,r.message);
export function rehearse(p,seed=275,difficulty='standard',{onSave=null,name}={}){
  let forecast;const chapters=[];
  const r=runCommandCampaign({name,path:p.path,seed,difficulty,featureEdition:35,missions:true,frugal:p.frugal,route:p.route,caseVariant:p.caseVariant,
    beforeCamp(s){
      const choice='ch'+s.chapter;
      if(!s.decisions[choice]&&p.decisions[choice])act(G.choose(s,p.decisions[choice]));
      if(p.relief&&s.chapter>=8&&!s.reliefOrder&&G.reliefOptions(s).some(o=>o.id===p.relief&&o.available))act(G.sendRelief(s,p.relief));
    },
    onCheckpoint(s){
      const id=G.getChapter(s).encounters[s.encounterIndex].id;
      onSave?.(s,id);
      if(id==='ch12-confrontation'){
        const advisor=G.finaleRouteAdvisor(s);
        forecast={...advisor.meters,supplies:s.supplies,open:advisor.routes.filter(o=>o.unlocked).map(o=>o.id),
          closed:advisor.routes.filter(o=>!o.unlocked).map(o=>[o.id,o.deficits]),debt:G.quartermasterForecast(s).totalCommittedCost};
        assert.ok(G.finaleForecast(s).routes.some(o=>o.id===p.route),p.name+' route locked '+JSON.stringify(forecast));
        act(G.chooseRoute(s,p.route));
      }
    },
    onPromotion(s){
      chapters.push({chapter:s.chapter,army:s.meters.army,political:s.meters.political,public:s.meters.public,supplies:s.supplies,tp:s.soldier.tpEarned});
      onSave?.(s,'promotion-'+s.chapter);
      if(s.chapter===3)act(G.sealPayRoll(s,p.seal));
      if(s.chapter===12){
        const options=G.decreeOptions(s);
        if(options.claims.length)act(G.firstDecree(s,options.claims[0].key,p.frugal?'revise':'pay'));
      }
    }
  });
  const s=r.state;
  assert.equal(s.history.at(-1).route,p.route);assert.equal(s.rank,'Augustus');
  assert.equal(G.quartermasterForecast(s).totalCommittedCost,0);
  return {name:p.name,path:p.path,difficulty,seed,route:p.route,rank:r.rank,encounters:s.history.length,turns:r.turns,
    hearings:s.history.filter(h=>h.kind==='contest').map(h=>h.turns),tp:s.soldier.tpEarned,leadership:s.history.reduce((n,h)=>n+(h.leadership??0),0),
    withdrawals:s.history.reduce((n,h)=>n+h.losses,0),relief:s.reliefOrder,forecast,chapters,
    postDecree:{...s.meters,supplies:s.supplies},seal:s.payRoll,record:G.rollHistory(s),decree:G.decreeAccount(s)};
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
  for(const seed of process.argv.slice(2).map(Number).concat(process.argv.length===2?[275]:[])){
    for(const p of strategies){
      try{console.log(JSON.stringify(rehearse(p,seed)));}
      catch(e){console.error(p.name,seed,e.message);process.exitCode=1;}
    }
  }
}
