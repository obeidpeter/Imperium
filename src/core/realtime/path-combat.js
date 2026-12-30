import {observedVolley} from './scout-report.js';
import {COMBAT,ITEMS,TIME,WEAPONS} from '../../data/realtime-rules.js';
import {actorById,distanceBetween,hostile,staggered} from './abilities.js';
import {clampToMap,findRoute,navGrid,span,walkable} from './navigation.js';
import {cancelAction} from './actions.js';
import {observeBattleSituation} from './adaptive-doctrine.js';

// Tactical combat depth for 0.40 real-time play:
// 1. Timed Guard & Counter-Riposte (bracing within 1.2 s of a melee block opens a 2.0 s riposte window).
// 2. Signature active techniques per training path (Legionary, Explorator, Librarius).
// 3. Quick weapon swap between worn weapon and reserve weapon carried into battle.
// 4. Authored champion heavy-attack telegraphs (visible 1.2 s warning cones that reward bracing or sidestepping).
// Pure over the world; uses no wall-clock time or Math.random, and preserves WORLD_VERSION 7 compatibility.

const ticksOf=s=>Math.round(s*TIME.ticksPerSecond);
const emit=(world,event)=>world.events.push({tick:world.tick,...event});

export const TIMED_GUARD_TICKS=ticksOf(1.2);
export const RIPOSTE_TICKS=ticksOf(2.0);
export const RIPOSTE_ATTACK=6;
export const RIPOSTE_DAMAGE=2;
export const TACTICAL_READ_ATTACK=4;
export const TACTICAL_READ_TICKS=ticksOf(12);
export const SMOKE_FLARE_RADIUS=4.5;
export const SMOKE_FLARE_TICKS=ticksOf(8);

export const PATH_TECHNIQUES=Object.freeze({
  legionary:Object.freeze({
    id:'shield_press',path:'legionary',name:'Press the line',latin:'Insignia inferte',
    stamina:15,cooldown_s:12,range_m:2.4,needsShield:true,target:'self',
    summary:'Drive enemies back 1.4 m in front of your shield, stagger them, and brace adjacent allies for 2.5 s.'
  }),
  explorator:Object.freeze({
    id:'smoke_flare',path:'explorator',name:'Signal smoke',latin:'Fumus exploratoris',
    stamina:15,cooldown_s:20,range_m:16,needsShield:false,target:'ground',
    summary:'Cast a 4.5 m smoke screen for 8 s that breaks enemy sightlines and blunts incoming missiles.'
  }),
  librarius:Object.freeze({
    id:'tactical_read',path:'librarius',name:'Tactical read',latin:'Ratio aciei',
    stamina:15,cooldown_s:22,range_m:28,needsShield:false,target:'self',
    summary:'Expose enemy doctrine, mark visible foes within 28 m (+4 Attack for 12 s), and restore 1 Command pip.'
  })
});

export const CHAMPION_SIGNATURES=Object.freeze({
  'champion-gate':Object.freeze({name:'Cleaving arc',radius:2.6,arc:.35,damage:{cut:[6,10],crush:[2,4],stun:[4,7]},warn_s:1.2,cooldown_s:16}),
  'champion-wall':Object.freeze({name:'Wall-breaker thrust',radius:3.0,arc:.6,damage:{pierce:[6,10],stun:[3,6]},warn_s:1.2,cooldown_s:16}),
  'champion-mine':Object.freeze({name:'Sapper’s lunging cut',radius:2.5,arc:.45,damage:{cut:[5,9],pierce:[2,4],stun:[3,5]},warn_s:1.2,cooldown_s:16}),
  'champion-wells':Object.freeze({name:'Pursuit slash',radius:2.5,arc:.4,damage:{cut:[6,9],stun:[3,5]},warn_s:1.2,cooldown_s:16}),
  'champion-eagle':Object.freeze({name:'Standard-breaker blow',radius:2.6,arc:.4,damage:{cut:[6,10],crush:[2,4],stun:[4,7]},warn_s:1.2,cooldown_s:16}),
  'champion-legion':Object.freeze({name:'Mercenary broad-cut',radius:2.6,arc:.4,damage:{cut:[6,10],stun:[3,6]},warn_s:1.2,cooldown_s:16}),
  'champion-crossing':Object.freeze({name:'Great-axe sweep',radius:2.8,arc:.3,damage:{cut:[7,11],crush:[2,4],stun:[5,8]},warn_s:1.2,cooldown_s:16}),
  'champion-wing':Object.freeze({name:'Cataphract lance charge',radius:3.2,arc:.55,damage:{pierce:[7,11],crush:[2,4],stun:[5,8]},warn_s:1.2,cooldown_s:16}),
  'champion-city':Object.freeze({name:'Palmyrene steel flurry',radius:2.5,arc:.45,damage:{cut:[6,10],pierce:[2,3],stun:[3,5]},warn_s:1.2,cooldown_s:16}),
  'champion-road':Object.freeze({name:'Raider chieftain chop',radius:2.7,arc:.35,damage:{cut:[6,10],crush:[2,4],stun:[4,7]},warn_s:1.2,cooldown_s:16}),
  'champion-guard':Object.freeze({name:'Praetorian heavy strike',radius:2.6,arc:.45,damage:{cut:[6,10],pierce:[2,4],stun:[4,6]},warn_s:1.2,cooldown_s:16})
});

export function pathTechniqueFor(actorOrPath){
  const p=typeof actorOrPath==='string'?actorOrPath:actorOrPath?.trainingPath??(typeof actorOrPath?.path==='string'?actorOrPath.path:'legionary');
  return PATH_TECHNIQUES[p]??PATH_TECHNIQUES.legionary;
}

export function isTimedGuard(world,actor){
  return !!actor&&actor.braceUntil>world.tick&&Number.isInteger(actor.braceStartedAt)&&(world.tick-actor.braceStartedAt)<=TIMED_GUARD_TICKS;
}

export function triggerRiposte(world,defender){
  if(!defender?.alive||defender.down)return false;
  defender.riposteUntil=world.tick+RIPOSTE_TICKS;
  emit(world,{kind:'riposte-ready',actorId:defender.id,until:defender.riposteUntil});
  return true;
}

export function validatePathTechnique(world,actorId,payload={}){
  const actor=actorById(world,actorId);
  if(world.status!=='active')return 'BATTLE_OVER';
  if(!actor?.alive||actor.down)return 'ACTOR_DOWN';
  if(world.peaceful===true)return world.kind==='camp'?'PEACEFUL_CAMP':'PEACEFUL_FIELD';
  if(staggered(world,actor))return 'STAGGERED';
  if(actor.carrying)return 'CARRYING';
  const tech=pathTechniqueFor(actor);
  if(tech.needsShield&&!actor.kit?.some(id=>ITEMS[id]?.shield))return 'NO_SHIELD';
  if((actor.cooldowns?.[tech.id]??0)>world.tick)return 'RECOVERING';
  if(actor.stamina<tech.stamina)return 'NOT_ENOUGH_STAMINA';
  if(tech.target==='ground'&&Number.isFinite(payload.x)&&Number.isFinite(payload.z)){
    if(span(payload.x-actor.x,payload.z-actor.z)>tech.range_m)return 'OUT_OF_RANGE';
  }
  return null;
}

export function executePathTechnique(world,actorId,payload={}){
  const reason=validatePathTechnique(world,actorId,payload);
  if(reason){emit(world,{kind:'rejected',actorId,reason});return false;}
  const actor=actorById(world,actorId),tech=pathTechniqueFor(actor);
  actor.stamina=Math.max(0,actor.stamina-tech.stamina);
  actor.cooldowns={...(actor.cooldowns??{}),[tech.id]:world.tick+ticksOf(tech.cooldown_s)};

  if(tech.id==='shield_press'){
    const grid=navGrid(world.map),pushed=[];
    for(const foe of world.actors){
      if(!foe.alive||foe.down||!hostile(actor,foe)||foe.hidden)continue;
      const d=distanceBetween(actor,foe);if(d>tech.range_m)continue;
      const dx=foe.x-actor.x,dz=foe.z-actor.z,len=Math.max(.001,span(dx,dz));
      if((dx*actor.fx+dz*actor.fz)/len<-.15)continue;
      cancelAction(world,foe);
      foe.staggerStart=world.tick;foe.staggerUntil=Math.max(foe.staggerUntil,world.tick+ticksOf(1.0));
      foe.path=[];foe.gait=null;
      const nx=foe.x+(dx/len)*1.4,nz=foe.z+(dz/len)*1.4;
      if(walkable(grid,nx,nz)){foe.x=nx;foe.z=nz;}
      pushed.push(foe.id);
    }
    const braced=[];
    for(const ally of world.actors){
      if(!ally.alive||ally.down||ally.side==='enemy'||ally.id===actor.id)continue;
      if(distanceBetween(actor,ally)<=3.0){ally.braceUntil=Math.max(ally.braceUntil,world.tick+ticksOf(2.5));braced.push(ally.id);}
    }
    emit(world,{kind:'path-technique',actorId:actor.id,technique:tech.id,latin:tech.latin,pushed,braced});
    return true;
  }

  if(tech.id==='smoke_flare'){
    const grid=navGrid(world.map);
    const raw=Number.isFinite(payload.x)&&Number.isFinite(payload.z)?{x:payload.x,z:payload.z}:{x:actor.x+actor.fx*4,z:actor.z+actor.fz*4};
    const at=clampToMap(grid,raw);
    world.smokeClouds=world.smokeClouds??[];
    world.smokeClouds.push({id:`smoke:${world.tick}:${actor.id}`,x:at.x,z:at.z,radius:SMOKE_FLARE_RADIUS,until:world.tick+SMOKE_FLARE_TICKS});
    emit(world,{kind:'path-technique',actorId:actor.id,technique:tech.id,latin:tech.latin,x:at.x,z:at.z,radius:SMOKE_FLARE_RADIUS});
    return true;
  }

  if(tech.id==='tactical_read'){
    const marked=[];
    for(const foe of world.actors){
      if(!foe.alive||foe.down||!hostile(actor,foe)||foe.hidden)continue;
      if(distanceBetween(actor,foe)<=tech.range_m){foe.readUntil=world.tick+TACTICAL_READ_TICKS;marked.push(foe.id);}
    }
    let commandRestored=false;
    if(world.command&&world.command.left<world.command.capacity){
      world.command.left=Math.min(world.command.capacity,world.command.left+1);commandRestored=true;
    }
    emit(world,{kind:'path-technique',actorId:actor.id,technique:tech.id,latin:tech.latin,marked,commandRestored,doctrine:world.doctrine?.plan?.reason??null});
    return true;
  }
  return false;
}

export function validateSwapWeapon(world,actorId){
  const actor=actorById(world,actorId);
  if(world.status!=='active')return 'BATTLE_OVER';
  if(!actor?.alive||actor.down)return 'ACTOR_DOWN';
  if(staggered(world,actor))return 'STAGGERED';
  if(actor.carrying)return 'CARRYING';
  if(!actor.reserveWeapon||!ITEMS[actor.reserveWeapon]?.weapon)return 'NO_TARGET';
  return null;
}

export function executeSwapWeapon(world,actorId){
  const reason=validateSwapWeapon(world,actorId);
  if(reason){emit(world,{kind:'rejected',actorId,reason});return false;}
  const actor=actorById(world,actorId),nextId=actor.reserveWeapon;
  const idx=actor.kit.findIndex(id=>ITEMS[id]?.weapon);
  const previous=idx>=0?actor.kit[idx]:null;
  const nextKit=[...actor.kit];
  if(idx>=0)nextKit[idx]=nextId;else nextKit.push(nextId);
  actor.kit=nextKit;
  actor.reserveWeapon=previous;
  cancelAction(world,actor);
  actor.readyAt=Math.max(actor.readyAt,world.tick+ticksOf(.6));
  emit(world,{kind:'weapon-swap',actorId:actor.id,weapon:nextId,previous});
  return true;
}

export function pruneSmokeClouds(world){
  if(!world.smokeClouds?.length)return;
  world.smokeClouds=world.smokeClouds.filter(c=>c.until>world.tick);
  if(!world.smokeClouds.length)delete world.smokeClouds;
}

// Wind-up commits an origin, direction and target. Project the very same
// sector into either view and test contact including the advertised edges.
export function championSector(t){
  const length=span(t.fx,t.fz),fx=length?t.fx/length:1,fz=length?t.fz/length:0;
  const cosine=Math.max(-1,Math.min(1,t.arc)),half=Math.acos(cosine),base=Math.atan2(fz,fx);
  return {
    contains(point){
      const x=point.x-t.x,z=point.z-t.z,d=span(x,z);
      return d<=t.radius+1e-9&&x*fx+z*fz>=cosine*d-1e-9;
    },
    outline(scale=1,segments=24){
      const vertices=[{x:t.x,z:t.z}];
      for(let i=0;i<=segments;i++){
        const angle=base-half+2*half*i/segments;
        vertices.push({x:t.x+Math.cos(angle)*t.radius*scale,z:t.z+Math.sin(angle)*t.radius*scale});
      }
      vertices.push(vertices[0]);
      return vertices;
    }
  };
}

// Champion signature telegraphs: runs once per tick for live champions fighting a player-controlled soldier.
export function tickChampionTelegraphs(world){
  if(world.peaceful===true||world.status!=='active')return;
  const hero=actorById(world,world.controlled);
  for(const champ of world.actors){
    if(!champ.alive||champ.down||champ.side!=='enemy'||champ.role!=='champion')continue;
    const sig=CHAMPION_SIGNATURES[champ.id];if(!sig)continue;
    if(champ.telegraph){
      if(staggered(world,champ)){champ.telegraph=null;continue;}
      if(world.tick<champ.telegraph.contact)continue;
      const t=champ.telegraph;champ.telegraph=null;
      // Changing party control during the wind-up cannot redirect a committed blow.
      const target=actorById(world,t.targetId);
      if(!target?.alive||target.down)continue;
      if(championSector(t).contains(target)){
        world.blows.push({attackerId:champ.id,defenderId:target.id,profile:sig.damage,from:{x:t.x,z:t.z},telegraphed:true});
      }else{
        // Player dodged the telegraphed heavy strike: champion overextends and staggers briefly.
        champ.staggerStart=world.tick;champ.staggerUntil=world.tick+ticksOf(1.0);
        emit(world,{kind:'telegraph-dodged',actorId:champ.id,byId:target.id,name:sig.name});
      }
      continue;
    }
    if(!hero?.alive||hero.down||world.telegraphsEnabled!==true)continue;
    if(staggered(world,champ)||champ.action||world.tick<(champ.cooldowns?.signature??0))continue;
    if(distanceBetween(champ,hero)<=sig.radius*.95&&champ.ai?.state==='engage'){
      const dx=hero.x-champ.x,dz=hero.z-champ.z,d=span(dx,dz);
      if(d<.001)continue;
      champ.fx=dx/d;champ.fz=dz/d;champ.moving=false;
      champ.telegraph={name:sig.name,start:world.tick,contact:world.tick+ticksOf(sig.warn_s),x:champ.x,z:champ.z,fx:dx/d,fz:dz/d,radius:sig.radius,arc:sig.arc,targetId:hero.id};
      champ.readyAt=Math.max(champ.readyAt??0,champ.telegraph.contact+ticksOf(.35));
      champ.cooldowns={...(champ.cooldowns??{}),signature:world.tick+ticksOf(sig.cooldown_s)};
      emit(world,{kind:'champion-telegraph',actorId:champ.id,targetId:hero.id,name:sig.name,radius:sig.radius,warn_s:sig.warn_s});
    }
  }
}

// Renderers don't need to run the doctrine and action forecasts every frame.
export function tacticalGround(world,routesShown=false){
  const routes=[];
  if(routesShown)for(const a of world.actors){
    if(!a.alive||a.down||a.side==='enemy'||!a.path?.length)continue;
    routes.push({id:a.id,name:a.name,kind:a.id===world.controlled?'hero':'ally',from:{x:a.x,z:a.z},points:a.path.slice(0,16),facing:{x:a.fx,z:a.fz}});
  }
  if(routesShown)for(const s of world.squads??[]){
    if(s.side==='enemy'||s.strength<=0)continue;
    const queued=world.queue?.findLast(c=>c.kind==='order'&&c.payload.squads.includes(s.id))?.payload.order;
    const order=queued??s.pending?.order,from={x:s.x,z:s.z};
    const facing=order?.fx!==undefined?{x:order.fx,z:order.fz}:{x:s.fx,z:s.fz};
    if(Number.isFinite(order?.x)&&Number.isFinite(order.z)){
      const grid=navGrid(world.map),path=findRoute(grid,from,clampToMap(grid,order,1));
      routes.push({id:s.id,name:s.name,kind:'squad-order',order:order.kind,from,points:path.points,facing});
    }else if(!order&&s.path?.length){
      routes.push({id:s.id,name:s.name,kind:'squad-order',order:s.order?.kind,from,points:s.path.slice(0,16),facing});
    }
  }
  const telegraphs=world.actors.filter(a=>a.alive&&!a.down&&!a.hidden&&a.telegraph&&!staggered(world,a)).map(a=>({actorId:a.id,attacker:a.name,...a.telegraph,target:actorById(world,a.telegraph.targetId)?.name,remainingTicks:Math.max(0,a.telegraph.contact-world.tick)}));
  const smokeClouds=(world.smokeClouds??[]).filter(c=>c.until>world.tick).map(c=>({...c,remainingTicks:c.until-world.tick}));
  return {routes,telegraphs,smokeClouds,volley:observedVolley(world)};
}

// Live read-only summary for the Tactical Pause "Command Mode" HUD and 3D/2D ground overlays.
export function commandPauseIntel(world){
  if(!world||world.kind!=='field')return null;
  const hero=actorById(world,world.controlled);
  const enemies=(world.squads??[]).filter(s=>s.side==='enemy'&&s.strength>0);
  const friends=(world.squads??[]).filter(s=>s.side!=='enemy'&&s.strength>0);
  const escorts=world.actors.filter(a=>a.escort&&a.alive);
  const situation=enemies.length?observeBattleSituation(world,enemies,friends,escorts,hero):null;
  const riposteReady=Boolean(hero&&(hero.riposteUntil??0)>world.tick);
  const pathTech=hero?pathTechniqueFor(hero):null;
  const pathTechReason=hero?validatePathTechnique(world,hero.id):'NO_TARGET';
  return {
    doctrine:world.doctrine?.plan?.reason??null,
    doctrineId:world.doctrine?.plan?.id??null,
    doctrineIdentity:world.doctrine?.identity?.label??null,
    situation,
    ...tacticalGround(world,true),
    riposteReady,
    pathTech,
    pathTechReady:!pathTechReason,
    pathTechReason,
    reserveWeapon:hero?.reserveWeapon??null,
    canSwapWeapon:hero?!validateSwapWeapon(world,hero.id):false
  };
}

// Compute ordered formation line endpoints when a commander right-drags with squads selected.
export function computeFormationLine(start,end,count=1){
  if(!start||!end||count<1)return [];
  const dx=end.x-start.x,dz=end.z-start.z,len=span(dx,dz);
  if(count===1||len<.5)return [{x:start.x,z:start.z,fx:len>.1?-dz/len:1,fz:len>.1?dx/len:0}];
  const ux=dx/len,uz=dz/len,fx=-uz,fz=ux;
  return Array.from({length:count},(_,i)=>{
    const t=count===1?.5:i/(count-1);
    return {x:start.x+dx*t,z:start.z+dz*t,fx,fz};
  });
}
