// The campaign, quartermaster, route advisor and Archive share the same
// eligibility rules. Only the Archive can raise standing for practice.
const meterNames={army:'Army Loyalty',political:'Political Backing',public:'Public Confidence'};
const paths=[
  {
    id:'backer',label:'Accept costly backing',needs:{},
    description:'A guaranteed relief force joins you. Defeat every rival field formation by turn 16; owe two years of revenue to the army’s creditors.',
    requirement:'Always available (adds 6-supply debt)'
  },
  {
    id:'battle',label:'Win the field',needs:{},
    description:'Defeat every rival field formation by turn 16 through manoeuvre and command. No new accession debt.',
    requirement:'Always available (tactical victory)'
  },
  {
    id:'defection',label:'Win the legions',needs:{army:55},
    description:'Rally within three tiles of rival infantry to lower morale by 40. At 25 morale or less they pledge allegiance. Secure three pledges by turn 16; defeating the remaining rivals also wins.',
    ready:'Ready: swear Rally oaths within reach of rival cohorts before Rome.',
    tip:'Build Army Loyalty via battlefield victories, frontier decisions, and river convoys in Chapter X.'
  },
  {
    id:'settlement',label:'Negotiate a settlement',needs:{political:50},
    description:'Escort the Senate’s envoy within one tile of 7D. Bring the commander within two tiles, Rally, and sustain the meeting through two end turns by turn 16.',
    ready:'Ready: escort the Senate envoy to the claimant and steady the parley with Rally.',
    tip:'Build Political Backing via Curia votes, honoured agreements, and town granary relief in Chapter X.'
  },
  {
    id:'surrender',label:'Receive the surrender',needs:{public:60,political:40},
    description:'Secure both approaches at 5B and 5G: a friendly unit within one tile, with no enemy within one. Then bring the commander within one tile of the standard at 7D by turn 16.',
    ready:'Ready: secure both approaches before Aurelian’s walls, then advance to the claimant’s standard.',
    tip:'Build Public Confidence by protecting columns, honouring promises, and avoiding civilian harm or threats.'
  }
];

function routeProgress(meters={}){
  return paths.map(path=>{
    const needs=Object.entries(path.needs);
    const deficits=needs.filter(([key,min])=>(meters[key]??0)<min)
      .map(([key,min])=>`+${min-(meters[key]??0)} ${meterNames[key]}`);
    return {path,needs,deficits,unlocked:!deficits.length};
  });
}

export function availableFinaleRoutes(meters){
  return routeProgress(meters).filter(r=>r.unlocked)
    .map(({path:{id,label,description}})=>({id,label,description}));
}

export function quartermasterRoutes(meters){
  const short=key=>meterNames[key].split(' ')[0];
  return routeProgress(meters).map(({path,needs,unlocked})=>({
    id:path.id,label:path.label,unlocked,
    requirement:path.requirement??needs.map(([key,min])=>`${min}+ ${needs.length>1?short(key):meterNames[key]}`).join(' & '),
    progress:needs.map(([key,min])=>`${short(key)} ${meters?.[key]??0}/${min}`).join(' · ')||'Ready'
  }));
}

export function finaleRouteAdvisor(state){
  const {army=0,political=0,public:confidence=0}=state?.meters??{};
  const meters={army,political,public:confidence};
  const routes=routeProgress(meters).filter(r=>r.needs.length).map(({path,unlocked,deficits})=>({
    id:path.id,label:path.id==='defection'?path.label+' (Defection)':path.label,
    unlocked,deficits,tip:unlocked?path.ready:path.tip
  }));
  return {chapter:state?.chapter??1,meters,routes,unlockedCount:routes.filter(r=>r.unlocked).length};
}

export function preparePracticeRoute(meters,route){
  const path=paths.find(p=>p.id===route);
  if(path)for(const [key,min] of Object.entries(path.needs))meters[key]=Math.max(meters[key],min);
}
