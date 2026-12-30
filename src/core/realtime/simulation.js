import {ABILITIES,ITEMS,MISSILES,MOVEMENT,REASONS,TIME,capabilityTasks} from '../../data/realtime-rules.js';
import {splitStreams} from './rng-streams.js';
import {cellCentre,clampToMap,findRoute,navGrid,nearestWalkable} from './navigation.js';
import {weaponOf} from './combat.js';
import {actorById,distanceBetween,hostile,liftable,peacefulReason,staggered,validate} from './abilities.js';
import {decideEnemy,decidesThisTick,perceive} from './ai.js';
import {decideFriend,slotProblem} from './party.js';
import {engaged,moveActors,objectById,reachOf,setDown,setRoute,walksOnly} from './motion.js';
import {act,cancelAction,used} from './actions.js';
import {exchangeWound,flyProjectiles,resolveBlows,settleLocks,regenerate} from './damage.js';
import {missionTick,missionProgress} from './mission.js';
import {makeActor} from './actors.js';
import {exchangeSquads,moveSquads,spawnSquad,squadById,squadsOf,squadsRound} from './squads.js';
import {ENEMY_PLANS} from '../../data/realtime-squads.js';
import {cancelOrderProblem,cancelOrders,createCommand,giveOrder,orderEffects,orderProblem,refillCommand,reserveOrder} from './command.js';
import {carryOut,decideSquad,planDoctrine} from './squad-ai.js';
import {specialistStanding} from './specialists.js';
import {specialistTarget} from './party.js';
import {fieldProblem,fieldRound} from './field-objects.js';
import {deploying} from './deployment.js';
import {bandRound,bandTick} from './bands.js';
import {squadSight} from './squad-sight.js';
import {STRUCTURES} from '../../data/structures.js';
import {containerProblem,isContainer,revealContainers,takeFrom,takeProblem} from './containers.js';
import {commandPauseIntel,computeFormationLine,executePathTechnique,executeSwapWeapon,pathTechniqueFor,pruneSmokeClouds,tickChampionTelegraphs,validatePathTechnique,validateSwapWeapon} from './path-combat.js';

// The real-time simulation (§3): a plain, JSON-serialisable world stepped at
// a fixed 20 Hz. Every input is a Command { tick, actorId, kind, payload }
// queued for the next tick boundary; while paused the queue keeps only the
// latest order per actor. No clock, frame delta, DOM or Math.random is read:
// the same seed and command log always give the same world, and the world's
// snapshot restores it exactly. All randomness comes from named streams split
// from the campaign's seeded generator (rng-streams.js). Each tick runs the
// systems in the brief's order (§3.1); they live in their own modules.

// 4: interactive fortifications and their saved elevation/work state. An older
// encounter restarts from its complete checkpoint; career progress is retained.
export const WORLD_VERSION=7;
const ticksOf=seconds=>Math.round(seconds*TIME.ticksPerSecond),LOG_LIMIT=80;
// Orders share one queue place per actor; each other command kind has its own.
const ORDER_KINDS=new Set(['move','attack','ability','stop','interact','talk','loot']);

// Early v7 saves left this to the field view. Use the same combat rules on a
// fresh field, a retry and a resumed fight, preserving explicit choices.
function fieldDefaults(world){
  if(world.kind==='field'&&world.mission&&!world.practice)world.telegraphsEnabled??=true;
  return world;
}

// map: the encounter's {id, width, height, terrain}. seed: the campaign
// generator's state. actors: specs with metres positions.
// squads (from Chapter IV): specs for squads.js spawnSquad; command: the
// chapter's Command capacity when the soldier commands squads.
// rng: the streams to go on with, when the battle's variety has already drawn from them (variety.js).
export function createWorld({map,seed,actors,controlled='hero',options={},weather=null,timeOfDay='day',party=[],mission=null,objects=[],difficulty='standard',
  practice=false,kind='field',scale=null,squads=null,command=null,chapter=null,rng=null}){
  if(!map?.terrain||!Number.isInteger(map.width)||!Number.isInteger(map.height))throw new Error('A real-time world needs a tile map.');
  const world={version:WORLD_VERSION,kind,tick:0,seed:seed>>>0,rng:rng?{...rng}:splitStreams(seed>>>0),
    // Rain (slower slopes, navigation.js), structure heights and a camp's pitched tents belong to the map the world walks.
    map:{id:map.id??'map',width:map.width,height:map.height,terrain:map.terrain.map(row=>row.map(t=>typeof t==='string'?t:t?.type??'grass')),
      ...(map.rain?{rain:true}:{}),...(map.elevations?{elevations:map.elevations.map(e=>[...e])}:{}),...(map.blocked?.length?{blocked:map.blocked.map(c=>[...c])}:{})},scale,
    weather,timeOfDay,difficulty,practice,heroId:'hero',controlled,options:{keepFighting:false,drawToAttack:true,...options},status:'active',
    actors:actors.map(makeActor),party:[...party],projectiles:[],objects:objects.map(o=>({...o,done:!!o.done,...(Array.isArray(o.contents)?{contents:[...o.contents]}:{}),
      ...(o.lock?{lock:{...o.lock,...(o.lock.force?{force:{...o.lock.force}}:{})}}:{})})),mission,
    queue:[],seq:0,nextId:1,blows:[],events:[],log:[],used:[],reveals:[],spotting:{},spoils:[],provoked:[]};
  if(squads?.length){
    if(chapter!==null)world.chapter=chapter;
    world.squads=[];for(const spec of squads)spawnSquad(world,spec);world.doctrine=null;
    if(world.squads.some(s=>s.side!=='enemy'))world.command=createCommand(command??0);
    planDoctrine(world);world.events=[];
  }
  return fieldDefaults(world);
}

export const roundOf=world=>Math.floor(world.tick/TIME.roundTicks)+1;
export const battleSeconds=world=>world.tick/TIME.ticksPerSecond;
export const clockText=tick=>{const s=Math.floor(tick/TIME.ticksPerSecond);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};

// Exactly what a later load continues from, and its fingerprint.
export const snapshotWorld=world=>JSON.stringify(world);
export function restoreWorld(text){
  const world=typeof text==='string'?JSON.parse(text):JSON.parse(JSON.stringify(text));
  if(world?.version!==WORLD_VERSION)throw new Error('This fight was saved by an incompatible version.');
  return fieldDefaults(world);
}
// Two FNV-1a lanes over the snapshot: a 64-bit fingerprint as hex.
export function worldHash(world){
  const text=snapshotWorld(world);let a=0x811c9dc5,b=0xcbf29ce4;
  for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,0x01000193)>>>0;b=Math.imul(b^c^(i&255),0x01000193)>>>0;}
  return a.toString(16).padStart(8,'0')+b.toString(16).padStart(8,'0');
}

// The actors the player may command: his soldier and the companions of his party.
export const commandable=(world,actor)=>!!actor&&(actor.id===world.heroId||world.party.includes(actor.id));
// Whether a command is legal now: null, or its reason code. Pure.
export function commandProblem(world,command){
  const actor=actorById(world,command?.actorId),p=command?.payload??{};
  if(world.status!=='active')return 'BATTLE_OVER';
  // While the company deploys nothing is ordered: placing is deployment.js's own call.
  if(deploying(world))return 'DEPLOYING';
  if(!commandable(world,actor))return 'NO_TARGET';
  if(!actor.alive||actor.down)return 'ACTOR_DOWN';
  if(actor.carriedBy)return 'ACTOR_DOWN';
  if(world.peaceful===true&&['attack','warCry','order'].includes(command.kind))return peacefulReason(world);
  switch(command.kind){
    case 'move':return Number.isFinite(p.x)&&Number.isFinite(p.z)?null:'NO_TARGET';
    case 'attack':return actor.carrying?'CARRYING':validate(world,actor.id,'strike',{actorId:p.targetId,forced:!!p.forced});
    case 'ability':return ABILITIES[p.abilityId]&&!ABILITIES[p.abilityId].enemyOnly
      ?validate(world,actor.id,p.abilityId,{actorId:p.targetId,x:p.x,z:p.z,forced:!!p.forced}):'NO_TARGET';
    case 'pathTechnique':return validatePathTechnique(world,actor.id,p);
    case 'swapWeapon':return validateSwapWeapon(world,actor.id);
    case 'interact':{const o=objectById(world,p.objectId);if(!o)return 'NO_TARGET';
      // A chest or cache (containers.js): found, and on a battlefield its lock answering to a key or to force; weapon sheathed.
      if(isContainer(o))return containerProblem(world,actor,o,{force:!!p.force})??(actor.carrying?'CARRYING':actor.drawn?'NEEDS_SHEATHED':null);
      // After a victory (aftermath.js) the fight's works stay as they were left: only the road to camp is used.
      if(world.aftermath===true&&o.kind!=='exit')return 'BATTLE_OVER';
      return o.done&&!o.toggle?'ALREADY_DONE':fieldProblem(world,o,{force:!!p.force})??(actor.carrying?'CARRYING':null);}
    // Taking from an open battlefield container the soldier stands by; the spoils are staged with the fight.
    case 'takeFrom':return takeProblem(world,actor,objectById(world,p.objectId),p.items);
    case 'talk':{const o=actorById(world,p.targetId);return o?.alive&&!hostile(actor,o)&&o.talk?actor.drawn?'NEEDS_SHEATHED':null:'NO_TARGET';}
    case 'loot':{const o=actorById(world,p.targetId);return o&&!o.alive&&o.loot?.length?actor.drawn?'NEEDS_SHEATHED':null:'NO_TARGET';}
    // Taking from a body the soldier stands by: the items chosen so far (one queued take carries them all).
    // After a victory what the fallen carried is taken through the chronicle (game.js takeSpoils), not the world.
    case 'take':{
      const o=actorById(world,p.targetId);if(world.aftermath===true||!o||o.alive||!Array.isArray(p.items)||!p.items.length||p.items.length>12)return 'NO_TARGET';
      const left=[...(o.loot??[])];for(const id of p.items){const i=left.indexOf(id);if(i<0)return 'NO_TARGET';left.splice(i,1);}
      return distanceBetween(actor,o)>MOVEMENT.talkRange+.5?'OUT_OF_RANGE':null;
    }
    case 'control':return actor.id===world.controlled?'ALREADY_CONTROLLED':null;
    case 'setStanding':return Array.isArray(p.slots)&&p.slots.length<=4&&p.slots.every(s=>!slotProblem(s))?null:'NO_TARGET';
    // Only the standalone arena changes kit in the world: a campaign's kit is the chronicle's (soldier.js).
    case 'setKit':return !world.mission&&!world.aftermath&&world.kind==='field'&&Array.isArray(p.kit)&&p.kit.length<=16&&p.kit.every(id=>ITEMS[id])?null:'NO_TARGET';
    // Camps only: the map's travel to a place already walked to (no fight, no clock).
    case 'travel':return world.kind==='camp'&&Number.isFinite(p.x)&&Number.isFinite(p.z)?null:'NO_TARGET';
    // Orders to squads (command.js): the soldier gives them while he stands.
    case 'order':return actor.id===world.heroId?orderProblem(world,p):'NO_TARGET';
    case 'cancelOrder':return actor.id===world.heroId?cancelOrderProblem(world,p):'NO_TARGET';
    case 'setDrawn':return world.peaceful===true&&p.drawn?peacefulReason(world):null;
    case 'stop':case 'setWalk':case 'warCry':return null;
    case 'setOptions':return null;
    default:return 'NO_TARGET';
  }
}
// Queue a command for the next tick boundary: { ok, reason }. An illegal one
// changes nothing. A newer order to the same actor replaces a queued one.
export function queueCommand(world,command){
  const reason=commandProblem(world,command);if(reason)return {ok:false,reason,message:REASONS[reason]};
  // Reservation edits are immediate, as with reserveOrder below. No new
  // command kind is persisted; current-version snapshots remain compatible.
  if(command.kind==='cancelOrder'){const refunded=cancelOrders(world,command.payload);world.seq++;return {ok:true,reason:null,refunded};}
  const queued={tick:world.tick,actorId:command.actorId,kind:command.kind,payload:JSON.parse(JSON.stringify(command.payload??{})),seq:world.seq++};
  // A squad order sets its Command aside now and replaces any order queued for the same squads.
  if(command.kind==='order'){reserveOrder(world,queued);world.queue.push(queued);return {ok:true,reason:null};}
  const order=ORDER_KINDS.has(command.kind);
  world.queue=world.queue.filter(q=>q.actorId!==command.actorId||(order?!ORDER_KINDS.has(q.kind):q.kind!==command.kind));
  world.queue.push(queued);
  return {ok:true,reason:null};
}

const emit=(world,event)=>{world.events.push({tick:world.tick,...event});};
const endBrace=actor=>{actor.braceUntil=0;};

// Shift+click on a neutral (guide "Fighting"): he turns hostile at once, and the
// chronicle records it when the result is recorded (Public Confidence pays).
function provoke(world,actor,targetId){
  const other=actorById(world,targetId);if(!other||other.side!=='neutral')return;
  other.side='enemy';other.provokedBy=actor.id;if(other.ai){other.ai.state='engage';other.ai.focus=actor.id;other.ai.notice[actor.id]=100;}
  world.provoked.push({id:other.id,name:other.name,by:actor.id,tick:world.tick});emit(world,{kind:'provoked',actorId:actor.id,targetId:other.id});
}
// System 1: commands become intents.
function applyCommand(world,command){
  const actor=actorById(world,command.actorId),p=command.payload;
  // An order's Command was set aside when it was given; it reaches its squads now.
  if(command.kind==='order'){
    if(world.status!=='active'||!actor?.alive||actor.down){if(p.reserved?.round===Math.floor(world.tick/TIME.roundTicks)+1)world.command.left+=Object.values(p.costs).reduce((a,b)=>a+b,0);
      emit(world,{kind:'rejected',actorId:command.actorId,reason:'ACTOR_DOWN'});return;}
    giveOrder(world,command);return;
  }
  const reason=commandProblem(world,command);
  if(reason){emit(world,{kind:'rejected',actorId:command.actorId,reason});return;}
  if(p.forced&&p.targetId&&['attack','ability'].includes(command.kind))provoke(world,actor,p.targetId);
  switch(command.kind){
    case 'move':{
      cancelAction(world,actor);endBrace(actor);actor.lock=null;actor.order={kind:'move',...(actor.carrying?{setDown:true}:{})};
      const route=setRoute(world,actor,clampToMap(navGrid(world.map),p),{run:actor.carrying?false:null});
      if(route.reasonCode)emit(world,{kind:'blocked',actorId:actor.id,reason:route.reasonCode});
      if(!route.points.length){if(actor.carrying)setDown(world,actor);actor.order=null;}break;
    }
    case 'attack':{
      endBrace(actor);
      if(!actor.drawn&&world.options.drawToAttack){actor.drawn=true;emit(world,{kind:'draw',actorId:actor.id});}
      // Draw to attack off: a sheathed soldier only walks to him (the SoA rule).
      if(!actor.drawn){actor.lock=null;actor.order={kind:'approach',targetId:p.targetId};}
      else{if(actor.lock!==p.targetId||actor.action?.kind!=='swing')cancelAction(world,actor);actor.lock=p.targetId;
        actor.order={kind:'attack',targetId:p.targetId,forced:!!p.forced};}
      actor.repathAt=world.tick;break;
    }
    case 'ability':{
      const ability=ABILITIES[p.abilityId];
      if(p.abilityId==='strike'){applyCommand(world,{...command,kind:'attack',payload:{targetId:p.targetId,forced:p.forced}});return;}
      if(p.abilityId==='brace'){
        cancelAction(world,actor);actor.stamina-=ability.cost.stamina;actor.braceStartedAt=world.tick;actor.braceUntil=world.tick+ticksOf(ability.duration_s);
        actor.order=null;actor.lock=null;actor.path=[];actor.gait=null;emit(world,{kind:'brace',actorId:actor.id});used(world,actor,'brace');break;
      }
      if(p.abilityId==='carry'&&actor.carrying){cancelAction(world,actor);actor.order=null;actor.path=[];setDown(world,actor);break;}
      actor.order={kind:'ability',abilityId:p.abilityId,targetId:p.targetId??null,x:p.x??null,z:p.z??null};actor.path=[];actor.gait=null;endBrace(actor);
      actor.repathAt=world.tick;if(actor.action?.kind==='swing'||actor.action?.kind==='work')cancelAction(world,actor);break;
    }
    case 'pathTechnique':executePathTechnique(world,actor.id,p);break;
    case 'swapWeapon':executeSwapWeapon(world,actor.id);break;
    case 'interact':cancelAction(world,actor);endBrace(actor);actor.lock=null;actor.order={kind:'interact',targetId:p.objectId,...(p.force?{force:true}:{})};actor.path=[];actor.repathAt=world.tick;break;
    case 'talk':case 'loot':
      cancelAction(world,actor);endBrace(actor);actor.lock=null;actor.order={kind:command.kind,targetId:p.targetId,allowFallen:command.kind==='loot'};
      actor.path=[];actor.repathAt=world.tick;break;
    case 'stop':cancelAction(world,actor);actor.order=null;actor.lock=null;actor.path=[];actor.gait=null;break;
    case 'setDrawn':{
      // Combat mode is the party's: the soldier and every companion draw or sheathe together.
      const drawn=!!p.drawn;
      for(const a of world.actors)if(a.alive&&!a.down&&commandable(world,a)&&a.drawn!==drawn&&!(drawn&&a.carrying)){
        a.drawn=drawn;if(!drawn){a.lock=null;if(a.order?.kind==='attack')a.order=null;if(a.action?.kind==='swing'||a.action?.kind==='shot')cancelAction(world,a);}
      }
      emit(world,{kind:drawn?'draw':'sheathe',actorId:actor.id});break;
    }
    case 'setWalk':actor.walkMode=!!p.walk;if(actor.gait==='run'&&actor.walkMode)actor.gait='walk';break;
    case 'setOptions':
      for(const key of ['keepFighting','drawToAttack'])if(typeof p[key]==='boolean')world.options[key]=p[key];break;
    case 'control':{
      const before=actorById(world,world.controlled);world.controlled=actor.id;
      // The one left behind resumes his standing orders at his next decision.
      if(before&&before!==actor){before.order=null;before.lock=null;before.path=[];}
      emit(world,{kind:'control',actorId:actor.id});break;
    }
    case 'setStanding':actor.standing=p.slots.map(s=>[...s]);actor.standingSlot=-1;break;
    case 'setKit':actor.kit=[...p.kit];if(p.effects)actor.effects={...p.effects};break;
    case 'warCry':emit(world,{kind:'war-cry',actorId:actor.id});break;
    case 'travel':{
      const grid=navGrid(world.map),c=clampToMap(grid,p),i=nearestWalkable(grid,c.x,c.z),at=i>=0?cellCentre(grid,i):c;
      cancelAction(world,actor);actor.order=null;actor.lock=null;actor.path=[];actor.gait=null;actor.moving=false;
      actor.x=actor.px=at.x;actor.z=actor.pz=at.z;emit(world,{kind:'travel',actorId:actor.id});break;
    }
    case 'takeFrom':takeFrom(world,actor,objectById(world,p.objectId),p.items);break;
    // Spoils are staged with the fight; the soldier's pack receives them only when the result is recorded.
    case 'take':{
      const body=actorById(world,p.targetId);
      for(const itemId of p.items){body.loot.splice(body.loot.indexOf(itemId),1);world.spoils.push({itemId,from:body.id});}
      emit(world,{kind:'taken',actorId:actor.id,targetId:body.id,items:[...p.items]});break;
    }
  }
}

// Talk and loot: walk to the person or the body, then the page opens the conversation or the loot window.
function arrivals(world){
  for(const actor of world.actors){
    const o=actor.order;if(!o||(o.kind!=='talk'&&o.kind!=='loot')||!actor.alive)continue;
    const other=actorById(world,o.targetId);if(!other){actor.order=null;continue;}
    if(distanceBetween(actor,other)<=MOVEMENT.talkRange){actor.order=null;actor.path=[];actor.gait=null;emit(world,{kind:o.kind,actorId:actor.id,targetId:other.id});}
  }
}

// The arena (no mission): the soldier falls, or the last enemy does.
function checkObjectives(world){
  const hero=actorById(world,world.heroId);
  if(!hero?.alive){world.status='lost';emit(world,{kind:'defeat'});return;}
  if(!world.actors.some(a=>a.side==='enemy'&&a.alive)){world.status='won';emit(world,{kind:'victory'});}
}

// The battle log: the events worth reading, with their battle time and place.
const nameOf=(world,id)=>actorById(world,id)?.name??objectById(world,id)?.name??'Someone';
const squadName=(world,id)=>squadById(world,id)?.name??'A squad';
// Release 7's siege works by name: "The North ladder and the South ladder".
const theWorks=names=>{const l=names.map(n=>`the ${n}`),s=l.length>1?`${l.slice(0,-1).join(', ')} and ${l.at(-1)}`:l[0]??'the siege works';return s[0].toUpperCase()+s.slice(1);};
const ORDER_WORDS={advance:'advance',attack:'attack',hold:'hold fast',restore:'steady the men',withdraw:'withdraw and brace',line:'form line',
  'shield-wall':'form shield wall',wedge:'form wedge',lie_in_wait:'lie in wait',charge:'charge',feigned_retreat:'ride away as if routed'};
function logLine(world,e){
  const by=nameOf(world,e.attackerId??e.actorId),to=nameOf(world,e.defenderId??e.targetId),what=e.missile?MISSILES[e.missile].name.toLowerCase():'blow';
  const a=/^[aeiou]/.test(what)?'an':'a';
  switch(e.kind){
    case 'hit':
      return `${by} hits ${to}${e.missile?` with ${a} ${what}`:''}: ${e.damage}${e.critical?e.ambush?' (ambush)':' (critical)':''}`+
        `${e.arc!=='front'?` from the ${e.arc==='rear'?'rear':'flank'}`:''}.`;
    case 'block':return `${to} blocks ${by}'s ${what}.`;
    case 'stuck':return `The pilum sticks in ${to}'s shield.`;
    case 'miss':return `${by} misses ${to}.`;
    case 'fall':return e.cause==='fire'?`${to}${e.squadId?` of ${squadName(world,e.squadId)}`:''} dies in the pitch fire.`
      :e.cause==='arrows'?`${to}${e.squadId?` of ${squadName(world,e.squadId)}`:''} falls to the arrows from the far bank.`
      :e.squadId?`${to} of ${squadName(world,e.squadId)} falls${e.exchange||!e.attackerId?'':` to ${by}`}.`:`${to} falls.`;
    case 'burn':return e.cause==='arrows'?`Arrows from the far bank strike ${to}: ${e.damage}.`:`${to} is burnt by the pitch fire: ${e.damage}.`;
    case 'scorch':return e.cause==='arrows'?`Arrows from the far bank strike ${squadName(world,e.squadId)}.`:`The pitch fire scorches ${squadName(world,e.squadId)}.`;
    case 'far-bank':return null;
    case 'fall-back':return `${squadName(world,e.squadId)} falls back to the next line.`;
    case 'drawn':return `${squadName(world,e.squadId)} gives chase to ${squadName(world,e.by)}.`;
    case 'strung-out':return `${squadName(world,e.squadId)} gave chase and is strung out: cohesion ${e.cohesion}.`;
    case 'field':return fieldLine(world,e);
    case 'down':return `${to} is down. Bind his wounds or carry him.`;
    case 'stagger':return `${to} staggers.`;
    case 'notice':return actorById(world,e.actorId)?.practice?null:`${by} has seen ${to}.`;
    case 'brace':return `${by} braces behind his shield.`;
    case 'riposte-ready':return `${by} turns the blow aside: counter-riposte ready.`;
    case 'path-technique':return `${by} uses ${pathTechniqueFor(actorById(world,e.actorId)).name}${e.latin?` (“${e.latin}!”)`:''}.`;
    case 'weapon-swap':return `${by} draws ${ITEMS[e.weapon]?.name?.toLowerCase()??e.weapon}.`;
    case 'champion-telegraph':return `${by} winds up ${e.name}: brace or step clear!`;
    case 'telegraph-dodged':return `${by}’s ${e.name} misses wide; he overextends.`;
    case 'throw':return `${by} ${MISSILES[e.missile]?.shot?'shoots':'throws'} ${a} ${what}.`;
    case 'heal':return `${by} binds ${e.targetId===e.actorId?'his own wounds':`${to}’s wounds`}: +${e.amount}${e.raised?'; he is on his feet':''}.`;
    case 'lift':return `${by} lifts ${to}.`;
    case 'set-down':return `${by} sets ${to} down.`;
    case 'scout':return `${by} scouts the ground around him.`;
    case 'revealed':return `${by} is revealed${e.how==='scout'?' by scouting':''}.`;
    case 'reinforcements':return 'Enemy reinforcements arrive.';
    case 'secured':return 'A position is secured.';
    case 'pressure':return e.works?`${theWorks(e.works)} still ${e.works.length>1?'stand':'stands'}: the line weakens to ${e.defence}.`:`Enemies hold the objective: the line weakens to ${e.defence}.`;
    case 'oath-heard':return `${e.name} hears the soldier’s oath: its morale falls to ${e.morale}.`;
    case 'oath-unheard':return e.name?`No rival band is within ${e.reach} m to hear the soldier’s oath: the nearest, ${e.name}, is ${e.distance} m away.`
      :'No rival band is left on the field to hear the soldier’s oath.';
    case 'pledge':return `${e.name} pledges itself to the soldier${e.joined?' and joins his side':' and leaves the field'}.`;
    case 'meeting':return `The meeting holds: ${e.rounds} of 2 rounds.`;
    case 'used-object':return `${by} finishes: ${nameOf(world,e.objectId)}.`;
    case 'work-stopped':return `${by}'s work is interrupted.`;
    case 'capability-needed':return `The objective is held, but you must still ${capabilityTasks(e.missing)}.`;
    case 'war-cry':return `${by} raises the war cry. The companions answer.`;
    case 'provoked':return `${by} strikes ${to}, who was no enemy: he turns on the party.`;
    case 'taken':return `${by} takes ${e.items.map(id=>ITEMS[id]?.name.toLowerCase()??id).join(', ')} from ${to}.`;
    case 'squad-broken':return `${squadName(world,e.squadId)} breaks and falls back to regroup.`;
    case 'squad-rallied':return `${squadName(world,e.squadId)} stands again.`;
    case 'squad-destroyed':return `${squadName(world,e.squadId)} is cut down.`;
    case 'squad-braced':return `${squadName(world,e.squadId)} is braced.`;
    case 'order':return `${squadName(world,e.squadId)}: ${ORDER_WORDS[e.order]??e.order}.`;
    case 'counter':return `${squadName(world,e.squadId)}'s braced front answers the charge of ${squadName(world,e.targetSquadId)}.`;
    case 'squad-ambush':return `${squadName(world,e.squadId)} falls on ${squadName(world,e.targetSquadId)} from ambush.`;
    case 'squad-lying':return `${squadName(world,e.squadId)} lies in wait.`;
    case 'squad-volley':return `${squadName(world,e.squadId)} loose an aimed volley at ${squadName(world,e.targetSquadId)}.`;
    case 'squad-revealed':return `${squadName(world,e.squadId)} is revealed.`;
    case 'squad-seen':return squadById(world,e.squadId)?.side==='enemy'?`${squadName(world,e.squadId)} are found lying in wait.`:`${squadName(world,e.squadId)} is seen: it lies hidden no longer.`;
    case 'band-leader-fell':return 'Their war leader is down: the raiders lose heart.';
    case 'band-shaken':return 'The raiders waver.';
    case 'band-broken':return 'The raiders break and run for the edge of the field.';
    case 'band-rallied':return 'Fresh men reach the raiders: they stand again.';
    case 'fled':return `${e.name} escapes the field.`;
    case 'enemy-plan':return `The enemy changes its plan: ${ENEMY_PLANS.kinds[e.plan]?.label.toLowerCase()??'a new plan'}.`;
    case 'victory':return world.mission?'The objective is secured.':'The road is clear.';
    case 'defeat':return world.mission?.reason??`${nameOf(world,world.heroId)} has fallen.`;
    default:return null;
  }
}
// What happened to a field object (field-objects.js), in the log's words.
function fieldLine(world,e){
  const o=objectById(world,e.objectId),by=e.actorId?nameOf(world,e.actorId):null,f=world.field;
  switch(e.what){
    case 'gate-closed':return `${o.name} is closed. Both armies must find another route.`;
    case 'wall-breached':return `${by} opens a breach in ${o.name}. The rubble passage is open to both armies.`;
    // Bridge demolition uses the shared work limit, not a saved `required` field.
    case 'works-progress':return `${by} works on ${o.name}: ${o.progress} of ${o.kind==='bridge'?STRUCTURES.bridge.demolish:o.required} stages complete.`;
    case 'works-disabled':return `${by} completes ${o.name}. Its pressure on the line has stopped.`;
    case 'siege-pressure':return `${o.name} advances: the defended line loses ${e.amount} integrity.`;
    case 'gate-open':return `${o.name} is open${by?`: ${by} opened it`:''}. The side route is clear.`;
    case 'bridge-repaired':return `${o.name} is repaired${by?` by ${by}`:''}: its crossing is a ford now.`;
    case 'bridge-demolished':return `${by} demolishes ${o.name}. The crossing is deep water again for both armies.`;
    case 'barricade-dismantled':return `${by} dismantles ${o.name}.`;
    case 'brazier-lit':return `${by} lights ${o.name}: smoke blocks sight, and the fire hurts both sides within 3 m.`;
    case 'brazier-out':return `${o.name} is out.`;
    case 'brazier-burns':return null;
    case 'opportunity':{const opp=f?.opportunities?.[o.kind];return `${by} secures ${o.name}. ${opp?.description??''} The other opportunity is gone.`.trim();}
    case 'opportunities-closed':return 'The spare detachment is recalled: the field opportunities have closed.';
    // Release 7's siege works (field-missions.js): the enemy's ram batters a gate, and works are destroyed.
    case 'gate-battered':return by?null:`The ram batters ${o.name}: ${e.integrity} integrity left.`;
    case 'gate-breached':return by?null:`${o.name} gives way to the ram: the breach is open to both armies.`;
    case 'ram-burnt':return `${o.name} burns.`;
    case 'ladder-thrown':return `${o.name} is thrown down from the wall.`;
    default:return null;
  }
}
function writeLog(world){
  for(const e of world.events){
    const text=logLine(world,e);if(!text)continue;
    const where=actorById(world,e.defenderId??e.actorId)??squadById(world,e.squadId);
    world.log.push({tick:e.tick,kind:e.kind,text,x:where?.x??e.x??null,z:where?.z??e.z??null});
  }
  if(world.log.length>LOG_LIMIT)world.log.splice(0,world.log.length-LOG_LIMIT);
}

// One tick, systems in the brief's order (§3.1).
export function step(world){
  world.events=[];
  // The clock stands still until the advance is sounded (deployment.js).
  if(deploying(world))return world.events;
  for(const a of world.actors){a.px=a.x;a.pz=a.z;a.pfx=a.fx;a.pfz=a.fz;}
  const due=world.queue.filter(c=>c.tick<=world.tick).sort((a,b)=>a.seq-b.seq);world.queue=world.queue.filter(c=>c.tick>world.tick);
  for(const command of due)applyCommand(world,command);
  if(world.squads)orderEffects(world,{carryOut});
  // The field after a victory (release 14, aftermath.js) is calm: no enemy, squad, band or field system runs, and it never ends.
  const calm=world.aftermath===true;
  if(world.status==='active'){
    // System 2: decisions at 4 Hz, staggered by actor: the party's standing orders, then enemy AI; squads decide for their men.
    world.actors.forEach((a,i)=>{
      if(!decidesThisTick(world,i))return;
      if(a.ai&&!calm)decideEnemy(world,a);else if(a.standing&&a.id!==world.controlled)decideFriend(world,a);
    });
    if(!calm){squadsOf(world).forEach((s,i)=>{if(decidesThisTick(world,i+1))decideSquad(world,s);});if(world.squads)moveSquads(world);}
    moveActors(world);const hero=actorById(world,world.heroId);if(hero?.moving)used(world,hero,'move');
    if(!calm){pruneSmokeClouds(world);tickChampionTelegraphs(world);}
    act(world);arrivals(world);flyProjectiles(world);resolveBlows(world);if(world.squads&&!calm)exchangeSquads(world,{wound:exchangeWound});
    settleLocks(world);regenerate(world);perceive(world);if(world.squads&&!calm)squadSight(world);if(world.band&&!calm)bandTick(world);
    // Caches never found in the fight stay hidden after it (game.js openFieldContainer).
    if(!calm)revealContainers(world);
    world.reveals=world.reveals.filter(r=>r.until>world.tick);
    // A camp has no objective and never ends, nor does the field after a victory.
    if(world.mission)missionTick(world);else if(world.kind!=='camp'&&world.kind!=='chamber'&&!calm)checkObjectives(world);
  }else world.projectiles=[];
  // System 8, the round boundary: Command refills, squads recover and regroup, the enemy replans.
  if((world.tick+1)%TIME.roundTicks===0){
    // The pitch fire burns and burns down, and the opportunities close at the end of round 7 (field-objects.js).
    if(world.field&&world.status==='active'&&!calm)fieldRound(world);
    if(world.band&&world.status==='active'&&!calm)bandRound(world);
    if(world.squads&&world.status==='active'&&!calm){specialistStanding(world,{plan:specialistTarget});refillCommand(world);squadsRound(world);planDoctrine(world);}
    emit(world,{kind:'round',round:(world.tick+1)/TIME.roundTicks+1});
  }
  writeLog(world);world.tick++;
  return world.events;
}
export function run(world,ticks){for(let i=0;i<ticks;i++)step(world);return world;}

// The route a move to `point` would take: { points, stopPoint, length,
// reasonCode?, gait } with walk or run as the click would choose. Pure.
export function routePreview(world,actorId,point){
  const actor=actorById(world,actorId);if(!actor)return null;const grid=navGrid(world.map),route=findRoute(grid,actor,clampToMap(grid,point));
  const wantsRun=route.length>MOVEMENT.runThreshold&&!walksOnly(world,actor)&&!actor.carrying,blockedRun=wantsRun&&engaged(world,actor);
  const marching=route.length>MOVEMENT.runThreshold&&!actor.walkMode&&!actor.carrying&&walksOnly(world,actor);
  return {...route,gait:wantsRun&&!blockedRun?'run':'walk',...(route.reasonCode?{}:blockedRun?{reasonCode:'ENGAGED_CANNOT_RUN'}:marching?{reasonCode:'MARCH_PENALTY'}:{})};
}
export {weaponOf,engaged,reachOf,missionProgress,liftable,staggered,commandPauseIntel,computeFormationLine,pathTechniqueFor};
