import {objectiveReached} from '../mission-contracts.js';
import {ESCORT_RULES,TIME,capabilityTasks} from '../../data/realtime-rules.js';
import {actorById,distanceBetween,hostile} from './abilities.js';
import {helpless,setRoute} from './motion.js';
import {spawnActor} from './actors.js';
import {fielded,membersOf,spawnSquad} from './squads.js';
import {defaultStanding} from './squad-ai.js';
import {bandReinforced} from './bands.js';
import {TILE,findRoute,navGrid,span} from './navigation.js';
import {climbersBeaten,fallBack,farBankVolley,installWorks,lureMet,moveConvoy,worksRound,worksSecured} from './field-missions.js';

// A campaign encounter's objective in real time (§3.2 "Converting 0.38
// data"): turns become rounds of 200 ticks, tiles become metres, and the 0.38
// mission modes keep their meaning. Control of a place accumulates while a
// friend stands within its radius and no enemy does; reinforcements arrive at
// the round boundary their 0.38 turn named; the deadline closes at the end of
// its round. Pure; the world's `mission` record carries all of it.

const R=TIME.roundTicks;
const emit=(world,event)=>world.events.push({tick:world.tick,...event});
const standing=o=>o.alive&&!o.down&&!o.carriedBy;
export const roundEnd=world=>(world.tick+1)%R===0;
const friendly=o=>o.side==='player'||o.side==='ally';

// Who controls a place: friends near and no enemy near.
function control(world,point,radius){
  let friends=0,foes=0;
  for(const o of world.actors){
    if(!standing(o)||span(o.x-point.x,o.z-point.z)>radius)continue;
    if(o.side==='enemy')foes++;else if(friendly(o))friends++;
  }
  return {friends,foes};
}
const escortsOf=world=>world.mission.escorts.map(id=>actorById(world,id)).filter(Boolean);
const atGoal=(world,o)=>span(o.x-world.mission.goal.x,o.z-world.mission.goal.z)<=world.mission.radius;
const capable=world=>world.mission.required.every(a=>world.used.includes(a));

// Escorted columns walk toward the goal while the hero (or a companion) is
// near them; a wounded man waits for Bind wounds or to be carried. Threatened,
// a column is covered by any of ours beside it: the soldier, a companion, or a
// man of a squad screening it.
function moveEscorts(world){
  // A convoy (release 7's missions) walks its road on its own (field-missions.js).
  if(world.mission.convoy){moveConvoy(world);return;}
  const m=world.mission,leaders=world.actors.filter(o=>standing(o)&&(o.id===world.heroId||world.party.includes(o.id)));
  const guards=world.actors.filter(o=>standing(o)&&o.squadId&&friendly(o));
  for(const e of escortsOf(world)){
    if(!standing(e)||e.action)continue;
    if(!e.escort.escorted||m.pauseEscorts){if(e.order){e.order=null;e.path=[];}continue;}
    const near=leaders.some(l=>distanceBetween(l,e)<=m.followRange),there=span(e.x-m.goal.x,e.z-m.goal.z)<=m.radius*.6;
    if(there||!near){if(e.order){e.order=null;e.path=[];e.gait=null;}continue;}
    // Threatened and uncovered, the column halts and draws back to its nearest protector.
    const threat=world.actors.some(o=>o.side==='enemy'&&standing(o)&&!o.hidden&&distanceBetween(o,e)<=ESCORT_RULES.halt);
    if(threat&&!leaders.some(l=>distanceBetween(l,e)<=ESCORT_RULES.cover)&&!guards.some(g=>distanceBetween(g,e)<=ESCORT_RULES.cover)){
      const l=leaders.reduce((b,o)=>!b||distanceBetween(o,e)<distanceBetween(b,e)?o:b,null);
      if(l&&distanceBetween(l,e)>2){if(e.order?.kind!=='fallback'||!e.path.length){e.order={kind:'fallback'};setRoute(world,e,{x:l.x,z:l.z},{run:false});}}
      else if(e.order){e.order=null;e.path=[];e.gait=null;}
      continue;
    }
    if(e.order?.kind==='fallback'){e.order=null;e.path=[];}
    if(e.order?.kind!=='move'||!e.path.length){e.order={kind:'move'};setRoute(world,e,m.goal,{run:false});}
  }
}

function arrive(world,wave,index){
  wave.arrived=true;
  // From Chapter IV a reinforcement is a squad (squads.js); before, a single man.
  if(wave.squad){
    const squad=spawnSquad(world,{...wave.squad,id:`reinforce${index}`,unitId:`reinforce${index}`,at:[wave.x,wave.z],anchor:[wave.x,wave.z]});
    if(squad)squad.anchor={x:wave.x,z:wave.z};
    emit(world,{kind:'reinforcements',x:wave.x,z:wave.z,role:wave.squad.role,squadId:squad?.id??null});return;
  }
  const actor=spawnActor(world,wave.spec,{x:wave.x,z:wave.z},`reinforce${index}`);
  if(actor){actor.ai.state='engage';for(const o of world.actors)if(o.side!=='enemy'&&o.alive)actor.ai.notice[o.id]=100;bandReinforced(world,actor);}
  emit(world,{kind:'reinforcements',x:wave.x,z:wave.z,role:wave.spec.role,actorId:actor?.id??null});
}

// The centre of a 0.38 tile in this world's metres (its layout of 2.5 m tiles).
function tilePoint(world,tile){
  let x=0,z=0;for(let i=0;i<tile.x;i++)x+=world.layout.kx[i];for(let i=0;i<tile.y;i++)z+=world.layout.ky[i];
  return {x:(x+world.layout.kx[tile.x]/2)*2.5,z:(z+world.layout.ky[tile.y]/2)*2.5};
}
// An operation phase's gathering: the soldier and his companion near the place (0.38 operationGather).
function gathered(world){
  const m=world.mission,hero=actorById(world,world.heroId),friend=world.actors.find(o=>standing(o)&&o.id!==world.heroId&&(o.side==='ally'||world.party.includes(o.id)));
  const near=o=>span(o.x-m.goal.x,o.z-m.goal.z)<=m.gather;return !!hero&&near(hero)&&(!friend||near(friend));
}
// What the phase also asks before it counts (0.38 operationQualified).
function qualified(world){
  const m=world.mission,hero=actorById(world,world.heroId);
  if(m.commander&&(!hero||span(hero.x-m.goal.x,hero.z-m.goal.z)>m.radius))return false;
  if(m.rescue&&!escortsOf(world).every(e=>e.escort.escorted||e.carriedBy))return false;
  if(m.phaseWave&&m.mode==='hold'&&m.waves.some(w=>!w.arrived))return false;
  return true;
}
// The next operation phase: its objective, a party to protect, a wave to come.
function advancePhase(world){
  const m=world.mission;if(!m.phases||m.phase>=m.phases.length-1)return false;
  m.completed.push(m.phases[m.phase].id);m.phase++;const next=m.phaseMissions[m.phase],spec=m.phases[m.phase],round=Math.floor(world.tick/R)+1;
  // A fallback line: the squads holding the line just left fall back to the next (field-missions.js).
  if(m.lines)fallBack(world,m.goal,next.goal);
  Object.assign(m,{mode:next.mode,goal:next.goal,goalTile:next.goalTile,points:next.points.map(p=>({...p})),holdRequired:next.holdRequired,gather:next.gather,
    commander:next.commander,rescue:next.rescue,pauseEscorts:next.pauseEscorts,label:next.label,objective:next.objective,id:next.id,heldTicks:0,phaseWave:!!spec.wave,
    works:next.works.map(w=>({...w})),lure:next.lure,convoy:next.convoy?.map(p=>({...p}))??null,lines:next.lines,fire:next.fire});
  for(const id of m.escorts){const e=actorById(world,id);if(e)delete e.convoyLeg;}
  installWorks(world);
  if(spec.escort&&!world.actors.some(a=>a.id===spec.escort.id)){
    const at=tilePoint(world,{x:spec.escort.at[0],y:spec.escort.at[1]});
    const actor=spawnActor(world,{name:spec.escort.name,side:'neutral',role:'escort',attributes:{str:10,agi:9,con:12,per:9,combat:2,field:4},kit:['tunic','paenula'],
      escort:{escorted:true,wounded:false},pace:1.6,drawn:false},at,spec.escort.id);
    if(actor)m.escorts.push(actor.id);
  }
  if(spec.wave){const w=spec.wave,at=tilePoint(world,{x:w.x,y:w.y}),template=m.squadTemplates?.[w.role]??m.squadTemplates?.infantry;
    m.waves.push({round:Math.min(30,round+Math.max(1,w.delay+m.waveDelay)),x:at.x,z:at.z,arrived:false,
      ...(template?{squad:template}:{spec:{...m.waves[0]?.spec??{name:'Raider',side:'enemy',role:w.role,attributes:{str:12,agi:12,con:10,per:10,combat:6,field:6},
        kit:['tunic','jerkin','axe']},role:w.role}})});}
  emit(world,{kind:'phase',index:m.phase,label:m.label});return true;
}

// --- The finale's standoffs (0.38 configureFinale) -------------------------------
// Defection: the soldier's Rally within three tiles of a rival band costs it 40
// morale (the lowest-morale band in reach); at 25 or below it pledges itself,
// joining the soldier's side while that side has fewer than eight units (the
// soldier and his squads, as 0.38 counts its units), else leaving the field.
// Three pledges win, as does a field without rivals.
// Settlement: the Senate's envoy walks with the soldier to the claimant and no
// one strikes him; each round's end with the envoy beside the claimant, the
// soldier within two tiles of him and the parley reassured by a Rally counts
// one round of the meeting. Two rounds win. The claimant's infantry guard the
// meeting's perimeter (squad-ai.js). Surrender: both gate approaches secured,
// then the soldier at the claimant's standard.
const PLEDGE=Object.freeze({hear:3,loss:40,at:25,joinUnder:8,morale:65});
// Who would hear an oath sworn here and now: the lowest-morale band in reach, else none and the nearest band.
// Read-only; the oath itself (hearOath) and its forecast on the Rally button (oathForecast) both use it.
function oathHearing(world,rallier){
  const m=world.mission,reach=PLEDGE.hear*m.radius,bands=(world.squads??[]).filter(q=>q.side==='enemy'&&fielded(world,q));
  const away=q=>Math.min(...membersOf(world,q).map(a=>distanceBetween(a,rallier)));
  const band=bands.filter(q=>away(q)<=reach).sort((a,b)=>a.morale-b.morale||(a.id<b.id?-1:1))[0]??null;
  const nearest=band?null:bands.map(q=>({q,d:away(q)})).filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d||(a.q.id<b.q.id?-1:1))[0]??null;
  return {reach,band,distance:band?away(band):null,nearest};
}
function hearOath(world,rallier){
  const {reach,band,nearest}=oathHearing(world,rallier);
  if(!band){
    // No band in reach (release 12): the oath is sworn all the same, and the soldier learns which band is nearest and how far.
    emit(world,{kind:'oath-unheard',reach:Math.round(reach),...(nearest?{squadId:nearest.q.id,name:nearest.q.name,distance:Math.round(nearest.d)}:{})});
    return;
  }
  band.morale=Math.max(0,band.morale-PLEDGE.loss);emit(world,{kind:'oath-heard',squadId:band.id,name:band.name,morale:band.morale});
  if(band.morale<=PLEDGE.at)pledge(world,band);
}
// The oath's forecast (release 12), for the soldier where he stands: the band that would hear it, or the nearest
// and how far. Only the soldier swears the oath, and only in the finale's defection route; otherwise null.
export function oathForecast(world){
  const m=world.mission,hero=actorById(world,world.heroId);if(m?.mode!=='defection'||world.status!=='active'||!hero)return null;
  const {reach,band,distance,nearest}=oathHearing(world,hero);
  if(band)return {heard:true,reach:Math.round(reach),squadId:band.id,name:band.name,distance:Math.round(distance),morale:band.morale};
  return {heard:false,reach:Math.round(reach),...(nearest?{squadId:nearest.q.id,name:nearest.q.name,distance:Math.round(nearest.d)}:{})};
}
function pledge(world,band){
  const m=world.mission,name=band.name,ours=1+(world.squads??[]).filter(q=>q.side!=='enemy'&&fielded(world,q)).length;
  m.defections=(m.defections??0)+1;
  if(ours<PLEDGE.joinUnder){
    Object.assign(band,{side:'ally',name:'Pledged cohort',morale:PLEDGE.morale,broken:false,order:null,pending:null,anchor:null,contact:null,standing:defaultStanding('clear',band.role)});
    for(const id of band.members){const a=actorById(world,id);if(a){a.side='ally';a.lock=null;a.order=null;}}
    emit(world,{kind:'pledge',squadId:band.id,name,joined:true});return;
  }
  // Leaving the field: the band and its men are gone from the world (no one fell).
  (m.departed??=[]).push(band.unitId);const gone=new Set(band.members);world.actors=world.actors.filter(a=>!gone.has(a.id));world.squads=world.squads.filter(q=>q!==band);
  for(const a of world.actors){if(gone.has(a.lock))a.lock=null;if(gone.has(a.order?.targetId))a.order=null;}
  emit(world,{kind:'pledge',squadId:band.id,name,joined:false});
}
const nearGoal=(world,o,tiles=1)=>!!o&&span(o.x-world.mission.goal.x,o.z-world.mission.goal.z)<=world.mission.radius*tiles;

export function objectiveMet(world){
  const m=world.mission,mode=m.mode;
  if(m.lure||m.gather)return objectiveReached(mode,{special:m.lure?lureMet(world):gathered(world)});
  // Do not scan every actor or objective on every tick. Ask only for the
  // facts the active phase uses. Continuous time is measured in ticks.
  const facts={used:world.used};
  switch(mode){
    case 'recover':facts.recovered=!!world.objects.find(o=>o.id===m.objectId)?.done;break;
    case 'extract':{
      const hero=actorById(world,world.heroId);
      facts.escortsSafe=escortsOf(world).every(e=>e.alive&&(e.escort.escorted||e.carriedBy)&&atGoal(world,e));
      facts.commanderHere=!!hero&&atGoal(world,hero);facts.held=m.heldTicks>=m.holdRequired*R;break;
    }
    case 'hold':
      facts.held=m.heldTicks>=m.holdRequired*R;
      facts.uncontested=facts.held&&control(world,m.goal,m.radius).foes===0;break;
    case 'capture':case 'supply':case 'surrender':
      facts.pointsSecured=m.points.every(p=>p.secured);facts.defence=m.defence;
      if(mode==='surrender'&&facts.pointsSecured)facts.commanderHere=nearGoal(world,actorById(world,world.heroId));
      break;
    case 'settlement':facts.meeting=m.meeting;break;
    case 'training':break;
    default:
      facts.noEnemies=!world.actors.some(o=>o.side==='enemy'&&o.alive);
      if(mode==='clear')facts.allWaves=m.waves.every(w=>w.arrived);
      if(mode==='defection'){facts.defections=m.defections;facts.rivals=m.rivals;}
  }
  return objectiveReached(mode,facts);
}

export function missionTick(world){
  const m=world.mission;if(!m||world.status!=='active')return;
  if(world.tick%TIME.aiInterval===0)moveEscorts(world);
  if(m.mode==='defection')for(const e of world.events)if(e.kind==='rally'&&e.actorId===world.heroId)hearOath(world,actorById(world,world.heroId));
  const goal=control(world,m.goal,m.radius);
  if(m.holdRequired>0&&goal.friends>0&&goal.foes===0)m.heldTicks++;
  if(goal.foes>0&&goal.friends===0)m.occupiedTicks++;
  for(const [i,p]of m.points.entries())if(!p.secured){const c=control(world,p,m.radius);if(c.friends>0&&c.foes===0||climbersBeaten(world,i)){p.secured=true;emit(world,{kind:'secured',x:p.x,z:p.z});worksSecured(world,i);}}
  if(roundEnd(world)){
    const round=(world.tick+1)/R;
    if(m.mode==='settlement'){const envoy=escortsOf(world).find(e=>e.parley);
      if(envoy&&standing(envoy)&&nearGoal(world,envoy)&&nearGoal(world,actorById(world,world.heroId),2)&&world.used.includes('rally')){m.meeting=(m.meeting??0)+1;emit(world,{kind:'meeting',rounds:m.meeting});}}
    m.waves.forEach((w,i)=>{if(!w.arrived&&round>=w.round)arrive(world,w,i);});
    // Interactive Chapter XII finale escalation: when rival cohorts fall below 55% total strength on Standard/Veteran,
    // the claimant commits a Praetorian counterattack vanguard from the eastern gate.
    if(world.encounterId==='ch12-confrontation'&&m.mode==='clear'&&!m.escalated&&world.difficulty!=='story'&&world.squads?.length&&m.squadTemplates?.guard){
      const foes=world.squads.filter(q=>q.side==='enemy');
      const cur=foes.reduce((n,q)=>n+Math.max(0,q.strength),0),max=foes.reduce((n,q)=>n+q.maxStrength,0);
      if(max>0&&cur>0&&cur/max<=.55){
        m.escalated=true;
        for(const q of foes)if(fielded(world,q)&&!q.broken)q.morale=Math.min(100,q.morale+15);
        // A shut gate and a broken bridge can isolate the eastern edge. Form up
        // on the accessible approach instead, leaving a tile for the rear rank.
        const grid=navGrid(world.map),hero=actorById(world,world.heroId);
        const gate={x:Math.max(4,grid.width-6),z:grid.depth/2},route=findRoute(grid,hero,gate);
        const entry=route.reasonCode?findRoute(grid,hero,{x:route.stopPoint.x-TILE,z:route.stopPoint.z}).stopPoint:gate;
        spawnSquad(world,{...m.squadTemplates.guard,id:'reinforce-praetorian',unitId:'reinforce-praetorian',
          name:'Claimant’s Praetorian Reserve',at:[entry.x,entry.z]},{reachableRanks:true});
        emit(world,{kind:'finale-escalation',message:'The claimant commits his Praetorian reserve from the Aurelian Gate!'});
      }
    }
    if(['hold','supply'].includes(m.mode)&&m.pressure&&m.occupiedTicks>=R/2){m.defence-=m.pressure;emit(world,{kind:'pressure',amount:m.pressure,defence:m.defence});}
    m.occupiedTicks=0;
    // Release 7's missions: the siege works and the far bank's archers (field-missions.js).
    worksRound(world);if(m.fire)farBankVolley(world);
  }
  const hero=actorById(world,world.heroId);
  if(!hero?.alive||hero.down){world.status='lost';m.reason='The soldier falls.';emit(world,{kind:'defeat'});return;}
  if(escortsOf(world).some(e=>!e.alive)){world.status='lost';m.reason='A protected column was lost.';emit(world,{kind:'defeat'});return;}
  if(m.defence<=0){world.status='lost';m.reason='The defended line breaks.';emit(world,{kind:'defeat'});return;}
  if(objectiveMet(world)&&qualified(world)){
    if(advancePhase(world))return;
    if(capable(world)){world.status='won';emit(world,{kind:'victory'});return;}
    if(!m.toldMissing){m.toldMissing=true;emit(world,{kind:'capability-needed',missing:m.required.filter(a=>!world.used.includes(a))});}
  }
  if(roundEnd(world)&&(world.tick+1)/R>=m.deadline){
    world.status='lost';m.reason=!capable(world)?`The deadline passed before you could ${capabilityTasks(m.required.filter(a=>!world.used.includes(a)))}.`:'The deadline has passed.';
    emit(world,{kind:'defeat'});
  }
}

// The objective's progress in words, for the mission header.
export function missionProgress(world){
  const m=world.mission;if(!m)return '';const round=Math.floor(world.tick/R)+1,left=Math.max(0,m.deadline-round+1);
  const held=Math.min(m.holdRequired,Math.floor(m.heldTicks/R)),deadline=`Round ${round} of ${m.deadline}`;
  switch(m.mode){
    case 'training':return `Drill demonstrated: ${['move','strike','brace','throw'].filter(a=>world.used.includes(a)).length} of 4.`;
    case 'clear':{const n=world.actors.filter(o=>o.side==='enemy'&&o.alive&&!o.hidden).length,w=m.waves.filter(x=>!x.arrived).length;
      return `${n} ${n===1?'enemy':'enemies'} on the field${w?`; reinforcements due in round ${m.waves.find(x=>!x.arrived).round}`:''}. ${deadline}.`;}
    case 'recover':return `${world.used.includes('scout')?'Ground scouted':'Scout the ground'}; ${world.objects.find(o=>o.id===m.objectId)?.done?'chest recovered':'recover the chest'}. ${deadline}.`;
    case 'extract':{const e=escortsOf(world),there=e.filter(x=>atGoal(world,x)).length;
      return `Columns at the rally point ${there} of ${e.length}${m.holdRequired?`; held ${held} of ${m.holdRequired} rounds`:''}. ${deadline}.`;}
    case 'hold':return `Ground held ${held} of ${m.holdRequired} rounds; line ${m.defence}. ${deadline}.`;
    case 'capture':case 'supply':if(m.lure)return `Draw the enemy horse onto the marker${lureMet(world)?': it is there':''}. ${deadline}.`;
      if(m.works?.length)return `Siege works destroyed ${m.points.filter(p=>p.secured).length} of ${m.works.length}; line ${m.defence}. ${deadline}.`;
      return `${m.gather?'Gather at the marker':`Positions secured ${m.points.filter(p=>p.secured).length} of ${m.points.length}`}`+
      `${m.commander?'; the soldier must stand at the marker':''}${m.mode==='supply'?`; stores ${m.defence}`:''}. ${deadline}.`;
    case 'defection':return `Pledges ${m.defections??0} of ${Math.min(3,m.rivals??3)}: Rally within ${Math.round(PLEDGE.hear*m.radius)} m of a rival band. ${deadline}.`;
    case 'settlement':return `The meeting: ${m.meeting??0} of 2 rounds, the envoy beside the claimant, the soldier near and the parley reassured by a Rally. ${deadline}.`;
    case 'surrender':return `Gate approaches secured ${m.points.filter(p=>p.secured).length} of ${m.points.length}${m.points.every(p=>p.secured)?'; now the soldier to the claimant’s standard':''}. ${deadline}.`;
    default:return `${deadline}; ${left} left.`;
  }
}
export {friendly,control};
