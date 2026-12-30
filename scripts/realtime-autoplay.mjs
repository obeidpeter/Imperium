// A simple heuristic player for real-time campaign encounters: it plays the
// soldier, and from Chapter IV commands his squads, through the same legal
// Commands a person gives (queueCommand), from New Game, and never touches the
// world otherwise. Companions follow their standing orders. Used by the tests,
// the Gate 2 deadline sweep (realtime-sweep.mjs) and
// `node scripts/realtime-autoplay.mjs` (development only).
import {campPolicy,searchWonField} from './kit-policy.mjs';
import {pathToFileURL} from 'node:url';
import * as G from '../src/core/game.js';
import {queueCommand,step,roundOf} from '../src/core/realtime/simulation.js';
import {actorById,distanceBetween,liftable} from '../src/core/realtime/abilities.js';
import {derivedValues} from '../src/core/realtime/combat.js';
import {span} from '../src/core/realtime/navigation.js';
import {clone} from '../src/core/shared.js';
import {playEncounter} from './autoplay.mjs';
import {protectCoalition,introducePetition} from './command-autoplay.mjs';
import {controlsFor} from '../src/core/controls-model.js';
import {deploy,deploying,soundTheAdvance} from '../src/core/realtime/deployment.js';
import {fielded,membersOf,squadCentre} from '../src/core/realtime/squads.js';
import {formationGroup} from '../src/core/realtime/command.js';
import {rallyRadius} from '../src/core/realtime/specialists.js';
import {HORSE_ORDERS,MORALE} from '../src/data/realtime-squads.js';
import {ESCORT_RULES} from '../src/data/realtime-rules.js';

const standing=o=>o.alive&&!o.down&&!o.carriedBy;
const nearest=(list,p)=>list.reduce((b,o)=>!b||distanceBetween(o,p)<distanceBetween(b,p)?o:b,null);
const issue=(world,kind,payload={})=>queueCommand(world,{actorId:world.controlled,kind,payload}).ok;
const nearestBand=(world,hero)=>(world.squads??[]).filter(q=>q.side==='enemy'&&fielded(world,q))
  .map(q=>({q,d:distanceBetween(squadCentre(world,q),hero)})).sort((a,b)=>a.d-b.d)[0]?.q??null;

// One decision for the soldier the bot plays. On a retry (memo.attempt 2 or more) it plays more carefully, as a
// player who lost would: it binds wounds sooner, braces when pressed, keeps beside a threatened column or the
// held ground and lets enemies come to it; on a third try it carries a wounded man off at once.
export function heroDecision(world,memo={}){
  const hero=actorById(world,world.controlled),m=world.mission;if(!hero||!standing(hero)||hero.action)return;
  const careful=(memo.attempt??1)>=2;
  const enemies=world.actors.filter(o=>o.side==='enemy'&&standing(o)&&!o.hidden);
  const attacker=enemies.filter(o=>o.order?.targetId===hero.id||o.lock===hero.id||distanceBetween(o,hero)<=3);
  const fight=t=>{if(!t)return false;if(hero.lock===t.id&&hero.order?.kind==='attack')return true;
    if((hero.ammo?.pilum??0)>0&&!hero.lock&&distanceBetween(hero,t)>8&&distanceBetween(hero,t)<22&&issue(world,'ability',{abilityId:'throw_pilum',targetId:t.id}))return true;
    return issue(world,'attack',{targetId:t.id});};
  const go=p=>{const g=hero.goal;if(hero.order?.kind==='move'&&g&&span(g.x-p.x,g.z-p.z)<1.5)return;issue(world,'move',{x:p.x,z:p.z});};
  // The drill: walk, draw, strike the partner, brace, then throw a pilum.
  if(m?.mode==='training'){
    const partner=world.actors.find(o=>o.practice);
    if(!world.used.includes('move')){go({x:hero.x+3,z:hero.z});return;}
    if(!hero.drawn){issue(world,'setDrawn',{drawn:true});return;}
    if(!world.used.includes('strike')){issue(world,'attack',{targetId:partner.id});return;}
    if(!world.used.includes('brace')){issue(world,'ability',{abilityId:'brace'});return;}
    if(!world.used.includes('throw')){issue(world,'ability',{abilityId:'throw_pilum',targetId:partner.id});return;}
    return;
  }
  if(hero.hp<hero.maxHp*(careful?.6:.45)&&(hero.bandages??0)>0&&!attacker.length&&!hero.carrying){issue(world,'ability',{abilityId:'bind_wounds'});return;}
  // The warning above a champion is visible to a player. Face the blow
  // behind the shield and let the guard stand until the attack lands.
  if(!hero.carrying&&enemies.some(o=>o.telegraph?.targetId===hero.id)){
    if(hero.braceUntil>world.tick||issue(world,'ability',{abilityId:'brace'}))return;
  }
  // Careful: pressed by two or more, brace behind the shield first.
  if(careful&&attacker.length>=2&&!hero.carrying&&hero.braceUntil<=world.tick&&issue(world,'ability',{abilityId:'brace'}))return;
  // The finale's defection: within three tiles of a rival band, the oath (Rally) comes before any fight.
  if(m?.mode==='defection'){const band=nearestBand(world,hero);if(band&&membersOf(world,band).some(a=>distanceBetween(a,hero)<=3*m.radius*.85)&&issue(world,'ability',{abilityId:'rally'}))return;}
  if(attacker.length&&!hero.carrying){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(nearest(attacker,hero));return;}
  if(!m){fight(nearest(enemies,hero));return;}
  // A protected man who cannot yet walk: bind his wounds, or carry him.
  const columns=m.escorts.map(id=>actorById(world,id)).filter(Boolean),assist=()=>{
    const wounded=columns.find(c=>liftable(c)&&!c.escort?.escorted);if(!wounded||hero.carrying)return false;
    if((hero.bandages??0)>0&&issue(world,'ability',{abilityId:'bind_wounds',targetId:wounded.id}))return true;
    if(hero.drawn)issue(world,'setDrawn',{drawn:false});return issue(world,'ability',{abilityId:'carry',targetId:wounded.id});
  };
  switch(m.mode){
    case 'extract':{
      // A third try carries a wounded man off before anything else.
      if((memo.attempt??1)>=3&&!hero.carrying){const wounded=columns.find(c=>liftable(c)&&!c.escort?.escorted);
        if(wounded){if(hero.drawn)issue(world,'setDrawn',{drawn:false});if(issue(world,'ability',{abilityId:'carry',targetId:wounded.id}))return;}}
      if(assist())return;
      if(hero.carrying){go(m.goal);return;}
      // A column threatened with none of ours beside it halts: stand by it first.
      const exposed=columns.find(c=>standing(c)&&enemies.some(o=>distanceBetween(o,c)<=ESCORT_RULES.halt)&&
        !world.actors.some(f=>f!==c&&standing(f)&&(f.side==='player'||f.side==='ally')&&distanceBetween(f,c)<=ESCORT_RULES.cover));
      if(exposed){go({x:exposed.x,z:exposed.z});return;}
      // Careful: only enemies at the column or on the soldier himself, and he keeps beside the column.
      const close=nearest(enemies.filter(o=>columns.some(c=>distanceBetween(c,o)<(careful?4:8))||distanceBetween(o,hero)<(careful?3:8)),hero);
      if(close&&!memo.passive){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(close);return;}
      if(careful){const near=columns.filter(c=>standing(c)&&!c.escort?.escorted).sort((a,b)=>distanceBetween(a,hero)-distanceBetween(b,hero))[0];
        if(near&&distanceBetween(near,hero)>2){go({x:near.x,z:near.z});return;}}
      const lag=columns.filter(c=>standing(c)&&span(c.x-m.goal.x,c.z-m.goal.z)>m.radius*.6).reduce((b,c)=>!b||span(c.x-m.goal.x,c.z-m.goal.z)>span(b.x-m.goal.x,b.z-m.goal.z)?c:b,null);
      // Lead the columns: stay within half the follow range of the farthest one.
      if(lag&&distanceBetween(hero,lag)>m.followRange*.5){go({x:lag.x,z:lag.z});return;}
      go(m.goal);return;
    }
    case 'recover':{
      const chest=world.objects.find(o=>o.id===m.objectId);
      const close=nearest(enemies.filter(o=>distanceBetween(o,hero)<10),hero);if(close){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(close);return;}
      if(!world.used.includes('scout')){if(distanceBetween(hero,chest)<=24){issue(world,'ability',{abilityId:'scout'});return;}go(chest);return;}
      if(!chest.done){if(distanceBetween(hero,chest)>1.6){go(chest);return;}issue(world,'interact',{objectId:chest.id});return;}
      fight(nearest(enemies,hero));return;
    }
    case 'defection':{
      // Walk to the nearest rival band; the oath is sworn above once in reach.
      const band=nearestBand(world,hero);if(!band){go(m.goal);return;}const c=squadCentre(world,band);
      if(!membersOf(world,band).some(a=>distanceBetween(a,hero)<=3*m.radius*.85)){go(c);return;}
      const close=nearest(enemies.filter(o=>distanceBetween(o,hero)<3),hero);if(close){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(close);}
      return;
    }
    case 'settlement':{
      // Reassure the parley (a Rally, anywhere), then lead the envoy to the claimant and stand within two tiles of him.
      if(!world.used.includes('rally')&&issue(world,'ability',{abilityId:'rally'}))return;
      const envoy=columns.find(c=>c.parley);
      if(envoy&&distanceBetween(hero,envoy)>m.followRange*.5){go({x:envoy.x,z:envoy.z});return;}
      if(span(hero.x-m.goal.x,hero.z-m.goal.z)>m.radius*1.5)go(m.goal);
      return;
    }
    case 'hold':case 'capture':case 'supply':case 'surrender':{
      // Careful: he holds the ground and lets them come to him.
      const target=m.points.find(p=>!p.secured)??m.goal,reach=careful?m.radius:m.radius*1.6;
      const threat=nearest(enemies.filter(o=>span(o.x-target.x,o.z-target.z)<=reach||distanceBetween(o,hero)<(careful?3:6)),hero);
      if(threat&&!hero.carrying){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(threat);return;}
      // A rescue counts once the stranded party can move (0.38 operationQualified).
      if(m.rescue&&assist())return;
      if(span(hero.x-target.x,hero.z-target.z)>m.radius*.5)go(target);
      return;
    }
    default:{
      const t=nearest(enemies,hero);if(t){if(!hero.drawn)issue(world,'setDrawn',{drawn:true});fight(t);return;}
      go(m.goal);
    }
  }
}

// The commander (from Chapter IV, where the soldier has squads), by legal orders
// only: he forms his leading squads in line from Chapter V, steadies a shaken
// squad with Restore morale, sends a free squad at an enemy band that comes
// close (except in an evacuation, where they screen the column), and rallies
// (from Chapter VI) when squads near him waver or the chapter still asks for
// it. Companions keep their standing orders.
export function commandDecision(world,memo={}){
  const hero=actorById(world,world.controlled);if(!world.command||!hero||!standing(hero)||hero.carrying)return;
  const ours=(world.squads??[]).filter(q=>q.side!=='enemy'&&fielded(world,q));if(!ours.length)return;
  const order=(squads,o)=>queueCommand(world,{actorId:world.controlled,kind:'order',payload:{squads,order:o}}).ok;
  const owed=id=>world.mission?.required?.includes(id)&&!world.used.includes(id);
  // Rally costs no Command, only Stamina.
  const near=ours.filter(q=>{const c=squadCentre(world,q);return span(c.x-hero.x,c.z-hero.z)<=rallyRadius(hero);});
  if(near.length&&!hero.action&&(near.some(q=>q.broken||q.morale<MORALE.shaken+20||q.suppression>=2)||owed('rally'))&&issue(world,'ability',{abilityId:'rally'}))return;
  for(const q of ours)if(q.morale<=MORALE.shaken&&!q.pending&&order([q.id],{kind:'restore'}))return;
  // A lure (release 7's missions): the horse feign a retreat to the marker, to draw the enemy's horse onto the line there.
  if(world.mission?.lure){const horse=ours.find(q=>HORSE_ORDERS.roles.includes(q.role)&&!q.broken&&!q.pending&&!['feigned_retreat','charge'].includes(q.order?.kind));
    if(horse&&order([horse.id],{kind:'feigned_retreat'}))return;}
  // Read from the world, not remembered, so a battle reloaded from its save plays on exactly as before.
  if(world.chapter>=5&&!world.used.includes('formation')&&!ours.some(q=>q.pending)&&(owed('formation')||!ours.some(q=>q.formation))){const group=formationGroup(world,ours.map(q=>q.id)).joins;if(group.length&&order(group,{kind:'line'}))return;}
  // In an evacuation the squads keep screening the column (their standing orders); elsewhere a free one meets a band that closes.
  const bands=world.mission?.mode==='extract'?[]:(world.squads??[]).filter(q=>q.side==='enemy'&&fielded(world,q)&&!q.broken&&q.role!=='archer'&&membersOf(world,q).some(m=>!m.hidden));
  for(const q of ours){
    if(q.order||q.pending||q.broken)continue;const c=squadCentre(world,q);
    const band=bands.map(b=>({b,d:span(squadCentre(world,b).x-c.x,squadCentre(world,b).z-c.z)})).filter(x=>x.d<=20).sort((a,b)=>a.d-b.d)[0]?.b;
    if(band&&order([q.id],{kind:'attack',targetId:band.id}))return;
  }
  // The chapter's Order still owed: the leading squad is steadied (an order that changes no plan). Once given it is
  // left to arrive: given again before its delay has passed, it would be replaced and never take effect.
  if(owed('order')&&!ours.some(q=>q.pending))order([ours[0].id],{kind:'restore'});
}

// Play the encounter's live world to its end; the chronicle learns the outcome.
export function playRealtime(state,{every=10,maxRounds=40,memo={},onTick=null,attempt=1}={}){
  memo.attempt??=attempt;
  const world=G.realtimeWorld(state),watch=companionWatch();
  // From Chapter VII the company deploys first: the soldier takes his place (a legal placement, which
  // demonstrates Deploy), then the advance is sounded.
  if(deploying(world)){const hero=world.actors.find(a=>a.id===world.heroId);deploy(world,{id:hero.id,x:hero.x,z:hero.z});soundTheAdvance(world);}
  const limit=maxRounds*200;
  for(let t=0;t<limit&&world.status==='active';t++){
    if(world.tick%every===0){commandDecision(world,memo);heroDecision(world,memo);}
    step(world);watch(world);onTick?.(world);
  }
  const resolved=G.resolveRealtime(state,world);if(!resolved.ok&&world.status!=='active')throw new Error(resolved.message);
  return {id:state.encounter.id,chapter:state.chapter,status:world.status,rounds:roundOf(world),world,reason:world.mission?.reason??null,incidents:watch.incidents};
}
// Gate 1's companion measure, automated (a proxy for the playtest's count, not a substitute):
// incidents a player would have to rescue a companion from. Stuck: ordered to move but no
// nearer in ten seconds. Lost: more than 40 m from the soldier for ten seconds. Suicidal:
// down while more than 25 m from the soldier. Each counts once per companion and kind.
export function companionWatch(){
  const seen=new Map(),incidents=[];
  const watch=world=>{
    if(world.tick%20)return;const hero=world.actors.find(a=>a.id===world.heroId);if(!hero)return;
    for(const id of world.party){
      const a=world.actors.find(x=>x.id===id);if(!a)continue;const m=seen.get(id)??{far:0,still:0,last:null,flags:new Set()};seen.set(id,m);
      const d=Math.hypot(a.x-hero.x,a.z-hero.z),flag=kind=>{if(!m.flags.has(kind)){m.flags.add(kind);incidents.push({id,kind,tick:world.tick});}};
      if(a.alive&&!a.down){
        m.far=d>40?m.far+1:0;if(m.far>=10)flag('lost');
        const ordered=a.order?.kind==='move'&&a.goal,progress=m.last&&a.goal?Math.hypot(m.last.x-a.goal.x,m.last.z-a.goal.z)-Math.hypot(a.x-a.goal.x,a.z-a.goal.z):1;
        m.still=ordered&&progress<.2?m.still+1:0;if(m.still>=10)flag('stuck');m.last={x:a.x,z:a.z};
      }else if(a.down&&d>25)flag('suicidal');
    }
  };
  watch.incidents=incidents;return watch;
}

// From New Game (with release 7's missions, as the game's New Game begins; `missions:false` plays an earlier
// campaign's operations): real-time battles where the chapter has them, the 0.38 turns elsewhere. A lost encounter is
// retried from its checkpoint (Retry, a legal command) up to `retries` times before the run stops.
// A Contest is played by the 0.38 autoplay. Protecting the coalition against the rival's reply
// (command-autoplay.mjs) wins councils the record policy loses, and the reverse: Standard's
// Chapter VII council on seed 275 needs the protection, Veteran's is lost with it on every seed.
// The bot reads the debate ahead on a copy of the chronicle, as a player weighs the forecasts,
// and plays the first policy that wins; the copy never touches the chronicle or its generator.
// When none wins (Veteran's Chapter VII council on a few seeds, by a vote), it takes the game's
// own recovery after the lost vote: the patron-backed re-run, at its cost in supplies and debt.
const protect=s=>{if(s.encounter.kind==='contest')protectCoalition(s,(target,name,...args)=>{const r=G[name](target,...args);if(!r.ok)throw Error(r.message);return r;});};
const CONTEST_POLICIES=[{beforeTurn:s=>{introducePetition(s);protect(s);}},{beforeTurn:introducePetition}];
const contestPolicy=state=>CONTEST_POLICIES.find(policy=>playEncounter(clone(state),policy).status==='won')??CONTEST_POLICIES[0];
function playTurnEncounter(state){
  if(state.encounter.kind!=='contest')return playEncounter(state);
  const summary=playEncounter(state,contestPolicy(state));
  if(summary.status!=='lost'||state.encounter.fallback||!G.acceptFallback(state).ok)return summary;
  return {...playEncounter(state,contestPolicy(state)),fallback:true};
}
// `kit` names a reference player's camp policy (kit-policy.mjs): 'bare' (the recruit's kit, as before),
// 'issued' or 'engaged'.
// `lastChapter` plays the web demo (the Steam plan, S2): its promotion is refused, as in the demo's page, and the
// campaign stops there.
export function runRealtimeCampaign({seed=275,difficulty='standard',throughChapter=3,choices={},settings={controlsModel:'realtime'},
  ready=undefined,onStart=null,onEncounter=null,onResolved=null,onCommitted=null,onPromotion=null,onAdvanced=null,play=playRealtime,retries=0,missions=true,operations={},kit='bare',lastChapter=null}={}){
  const state=G.newGame('Aurelius Marcellus',seed,{featureEdition:35,progression:true,difficulty,missions}),encounters=[];let guard=0;
  while(state.phase!=='epilogue'&&state.chapter<=throughChapter&&guard++<200){
    const chapter=G.getChapter(state);
    if(state.phase==='camp'){
      if(!state.decisions[chapter.decision.id]){const r=G.choose(state,choices[chapter.decision.id]??chapter.decision.options[0].id);if(!r.ok)throw new Error(r.message);}
      if(state.chapter===1&&state.encounterIndex>0&&!state.oath)G.swearOath(state);
      // The camp's choices the 0.38 autoplay makes too: Chapter VII's drill, VIII's safe passage, IX's flank march,
      // and X's even allocation of the convoys and the land judgment its decision names.
      if(state.chapter===7&&!state.preparation)G.prepare(state,'drill');
      if(state.chapter===8&&!state.negotiation)G.negotiate(state,'safe-passage');
      if(state.chapter===9&&!state.stratagem)G.selectStratagem(state,'flank');
      if(state.chapter===10){if(!state.allocation)G.allocate(state,{river:2,farms:2,town:2});if(!state.judgment)G.judge(state,state.decisions.ch10);}
      // An operation chosen in camp other than the first, by its battle (`operations`: { 'ch10-road':'south' }).
      const plan=G.operationChoices(state);if(plan.enabled&&operations[plan.encounterId]){const r=G.chooseOperation(state,operations[plan.encounterId]);if(!r.ok)throw new Error(r.message);}
      campPolicy(state,kit);
      const data=chapter.encounters[state.encounterIndex],controls=data.kind==='battle'?controlsFor(settings,state.chapter,ready):'turns';
      const r=G.startEncounter(state,controls==='realtime'?{controls}:{});if(!r.ok)throw new Error(`Chapter ${state.chapter}: ${r.message}`);
    }else if(state.phase==='encounter'){
      onStart?.(state);
      let summary=null;
      for(let tries=1;;tries++){
        summary={...(G.isRealtime(state)?play(state,{attempt:tries}):playTurnEncounter(state)),tries};encounters.push({...summary,world:undefined});onEncounter?.(state,summary);
        if(state.encounter.status==='won'||tries>retries)break;
        const r=G.retry(state);if(!r.ok)throw new Error(r.message);
      }
      if(state.encounter.status!=='won')throw new Error(`Real-time autoplay lost ${state.encounter.id}: ${summary.reason??''}\n${state.encounter.log.slice(-8).join('\n')}`);
      searchWonField(state,kit);onResolved?.(state);
      const r=G.commitEncounter(state);if(!r.ok)throw new Error(r.message);onCommitted?.(state);
    }else if(state.phase==='promotion'){
      onPromotion?.(state);const r=G.advanceChapter(state,{lastChapter});
      if(!r.ok&&lastChapter!=null&&state.chapter>=lastChapter)break;
      if(!r.ok)throw new Error(`Chapter ${state.chapter}: ${r.message}`);onAdvanced?.(state);
    }
  }
  return {state,encounters};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const through=Number(process.argv.find(a=>a.startsWith('--through='))?.split('=')[1]??3);
  const {state,encounters}=runRealtimeCampaign({throughChapter:through,ready:Array.from({length:through},(_,i)=>i+1)});
  console.log(JSON.stringify({chapter:state.chapter,phase:state.phase,rank:state.rank,tp:state.soldier.tp,denarii:state.soldier.denarii,encounters},null,2));
}
