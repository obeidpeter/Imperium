import {countdown} from '../showcase/tactical-geometry.js';
import {esc,northeastArrow} from './view-helpers.js';
import {ITEMS} from '../data/items.js';
import {capabilityTasks,FIELD_BAR,TIME} from '../data/realtime-rules.js';
import {coalitionView,hourView} from '../core/chamber.js';
import {lureMet} from '../core/realtime/field-missions.js';

// Presentation only: reduce the first view without changing action order, keys,
// mission conditions or the detailed forecasts available to the player.
export function abilityGroups(ids,essential=[]){
  const preferred=[...new Set([...essential,...FIELD_BAR])].filter(id=>ids.includes(id));
  const visible=new Set(preferred.slice(0,3));
  return {primary:ids.filter(id=>visible.has(id)),more:ids.filter(id=>!visible.has(id))};
}

export function compactMissionReadout(world,full={}){
  const m=world.mission;if(!m)return {headline:full.objective??'',progress:'',deadline:'',order:''};
  let headline=full.objective??'',progress='';
  const points=m.points??[],secured=points.filter(p=>p.secured).length;
  switch(m.mode){
    case 'training':headline='Complete the drill.';progress=`${['move','strike','brace','throw'].filter(id=>world.used.includes(id)).length}/4 skills`;break;
    case 'clear':{headline='Defeat the enemy force.';const n=world.actors.filter(a=>a.side==='enemy'&&a.alive&&!a.hidden).length;progress=`${n} ${n===1?'enemy':'enemies'} in sight`;break;}
    case 'recover':headline=world.used.includes('scout')?'Recover the records chest.':'Scout the ground, then recover the chest.';break;
    case 'extract':{
      // A convoy (release 7's missions) walks its road on its own.
      headline=m.convoy?'Keep the convoy’s road clear and meet it at the rally marker.':'Bring everyone, including your soldier, to the rally marker.';
      const party=(m.escorts??[]).map(id=>world.actors.find(a=>a.id===id)).filter(Boolean);
      progress=`${party.filter(a=>a.alive&&Math.hypot(a.x-m.goal.x,a.z-m.goal.z)<=m.radius).length}/${party.length} ${m.convoy?'columns':'survivors'} at marker`;
      if(m.holdRequired>0){
        headline+=` Keep the marker clear for ${m.holdRequired} rounds.`;
        progress+=` · ${Math.min(m.holdRequired,Math.floor((m.heldTicks??0)/TIME.roundTicks))}/${m.holdRequired} rounds held · ${Math.max(0,Math.ceil((m.holdRequired*TIME.roundTicks-(m.heldTicks??0))/TIME.ticksPerSecond))}s control needed`;
      }
      break;
    }
    case 'hold':headline=m.convoy?'Hold the line while the column withdraws.':'Hold the marked ground and keep enemies out.';progress=`${Math.min(m.holdRequired,Math.floor(m.heldTicks/TIME.roundTicks))}/${m.holdRequired} rounds held · ${Math.max(0,Math.ceil((m.holdRequired*TIME.roundTicks-(m.heldTicks??0))/TIME.ticksPerSecond))}s control needed`;break;
    case 'capture':case 'supply':
      // Release 7's missions: the enemy's siege works, and the horse to draw onto the marker.
      if(m.works?.length){const ram=m.works.some(w=>w.kind==='ram');
        headline=ram?'Burn the ram: hold its ground with no enemy beside it.':'Throw down the ladders: beat their climbers, or hold each ladder’s head.';
        progress=`${ram?(secured?'Ram burnt':'Ram standing'):`${secured}/${m.works.length} ladders down`} · line ${m.defence}`;break;}
      if(m.lure){headline='Draw the enemy’s horse onto the marker with a Feigned retreat.';progress=lureMet(world)?'The horse is at the marker':'';break;}
      headline=m.gather?'Gather your soldier and companion at the marker.':m.commander&&secured===points.length?'Bring your soldier to the main marker.':m.mode==='supply'?'Secure the marked positions and protect the stores.':'Secure the marked positions.';
      progress=`${secured}/${points.length} positions`;break;
    case 'defection':headline='Win three pledges or defeat the opposition.';progress=`${m.defections??0}/${Math.min(3,m.rivals??3)} pledges`;break;
    case 'settlement':headline='Escort the envoy to the claimant, bring your soldier, and Rally.';progress=`${m.meeting??0}/2 meeting rounds`;break;
    case 'surrender':headline=secured===points.length?'Bring your soldier to the claimant’s standard.':'Secure both gate approaches.';progress=`${secured}/${points.length} approaches`;break;
  }
  // Required capability work and outcomes must never disappear behind details.
  if(m.toldMissing||world.status!=='active')headline=full.next||headline;
  else if(m.rescue&&m.mode!=='extract')headline='Protect and rescue the stranded party.';
  const required=(m.required??[]).filter(id=>!world.used.includes(id));
  if(required.length&&!m.toldMissing&&world.status==='active')headline+=` Required: ${capabilityTasks(required)}.`;
  const left=Number.isFinite(m.deadline)?Math.max(0,Math.ceil((m.deadline*TIME.roundTicks-world.tick)/TIME.ticksPerSecond)):null;
  const order=(world.queue??[]).some(c=>c.kind==='order')||(world.squads??[]).some(q=>q.side!=='enemy'&&q.pending)?full.orderStatus??'':'';
  return {headline,progress,deadline:left===null?'':`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')} left`,order};
}

// Identical vote forecasts can span multiple hours. Time/status changes must
// still refresh the compact countdown even when the delegate markup is equal.
export function chamberReadoutKey(state,coalitionRevision=''){
  const e=state?.encounter;return `${e?.turn}:${e?.status}|${coalitionRevision}`;
}

export function compactChamberReadout(state,coalition=null){
  const c=coalition??coalitionView(state),h=hourView(state);if(!c||!h)return {votes:'',projection:'',estimate:'',deadline:''};
  const projected=c.whip?.projectedVotesAfterRivals,active=state.encounter?.status==='active';
  const left=Math.max(0,h.of-h.hour+1);
  return {votes:`${c.votes.for}/${c.votes.total} support · ${c.votes.majority} needed`,
    projection:active&&Number.isFinite(projected)?`After rivals: ${projected}/${c.votes.total} projected if you change nothing.`:'',
    estimate:active&&Number.isFinite(projected)?`After rivals ≈ ${projected}/${c.votes.total}`:'',
    deadline:active?`${left} ${left===1?'hour':'hours'} to vote`:'Vote complete'};
}

// Each visible toolbar keeps one Tab stop. Hidden actions retain their original
// number shortcuts; choosing one opens its disclosure before focus can reach it.
export function revealAbility(bar,id,{focus=false}={}){
  const button=[...bar?.querySelectorAll('[data-ability]')??[]].find(b=>b.dataset.ability===id);
  if(!button)return null;
  const details=button.closest('details');if(details)details.open=true;
  const group=button.closest('[data-ability-group]')??bar;
  for(const b of group.querySelectorAll('[data-ability]'))b.tabIndex=b===button?0:-1;
  if(focus)button.focus({preventScroll:true});return button;
}

export function bindHudDisclosures(root){
  if(!root)return ()=>{};
  const close=details=>{if(!details?.open)return false;details.open=false;details.querySelector('summary')?.focus({preventScroll:true});return true;};
  const click=e=>{if(e.target.closest?.('[data-close-disclosure]'))close(e.target.closest('details'));};
  const key=e=>{if(e.key==='Escape'&&close(e.target.closest?.('details[open]'))){e.preventDefault();e.stopPropagation();}};
  root.addEventListener('click',click);root.addEventListener('keydown',key);
  return ()=>{root.removeEventListener('click',click);root.removeEventListener('keydown',key);};
}

// The bar's event line (Polish after Gate 4). A message stays at least its given time, 2.6 s for most and 6.5 s for
// the page's own; a longer one stays about as long as it takes to read, 1 s and 45 ms a character, at most 8 s.
export const EVENT_READING={base:1000,perCharacter:45,most:8000};
export function messageTime(text,ms=2600){
  const reading=EVENT_READING.base+EVENT_READING.perCharacter*String(text??'').length;
  return Math.max(ms,Math.min(EVENT_READING.most,reading));
}
// The bar keeps its last messages, oldest first, so one that went by can be read again. The same message said again
// straight after is kept once, with how many times; at most `keep` are kept. Returns a new list.
export function rememberMessage(recent,text,{warning=false,keep=6}={}){
  if(!text)return recent;
  const last=recent.at(-1);
  const next=last?.text===text?[...recent.slice(0,-1),{...last,count:last.count+1,warning:last.warning||warning}]:[...recent,{text,warning,count:1}];
  return next.slice(-keep);
}
// What the bar lists under "Earlier": the kept messages other than the one on the line now, newest first, at most five.
// The one on the line is the newest kept with its words, though not always the newest kept: news held back behind a
// casualty (realtime-assistance.js feedbackCanReplace) is kept after it.
export function earlierMessages(recent,current='',{shown=5}={}){
  let at=-1;if(current)for(let i=recent.length-1;i>=0;i--)if(recent[i].text===current){at=i;break;}
  const before=at<0?recent:[...recent.slice(0,at),...recent.slice(at+1)];
  return before.slice(-shown).reverse();
}

export function commandPauseMarkup(intel,{paused=false}={}){
  if(!intel)return '';
  const danger=intel.telegraphs?.[0]??null,smoke=intel.smokeClouds?.[0];
  const bits=[];
  if(paused)bits.push('<strong class="rt-cmd-badge">COMMAND PAUSE</strong>');
  if(danger)bits.push(`<span class="rt-cmd-warn">⚠ ${esc(danger.name)} · ${esc(danger.target)} · ${countdown(danger)} — brace or step clear</span>`);
  if(intel.volley)bits.push(`<span class="rt-cmd-warn">${northeastArrow} ${esc(intel.volley.message)} See Mission details for cover or a feint.</span>`);
  if(smoke)bits.push(`<span class="rt-cmd-smoke">Signal smoke · ${countdown(smoke)}</span>`);
  if(intel.riposteReady)bits.push('<span class="rt-cmd-riposte">⚔ Counter-riposte ready (+6 Attack, +2 dmg)</span>');
  if(paused&&intel.doctrine)bits.push(`<span class="rt-cmd-doc">Doctrine: ${esc(intel.doctrine)}</span>`);
  if(paused&&intel.routes?.length)bits.push(`<span class="rt-cmd-routes">${intel.routes.length} queued ${intel.routes.length===1?'route':'routes'}</span>`);
  // Keep combat readiness visible while running. A pause or a warning can
  // then use this same strip without pushing targets away from the pointer.
  if(intel.pathTech)bits.push(`<span class="rt-cmd-tech">${esc(intel.pathTech.name)}: ${intel.pathTechReady?'Ready':intel.pathTechReason==='RECOVERING'?'Recovering':'Unavailable'}</span>`);
  if(intel.reserveWeapon){const name=ITEMS[intel.reserveWeapon]?.name??intel.reserveWeapon;bits.push(`<span class="rt-cmd-swap">Reserve: ${esc(name)}</span>`);}
  return bits.length?`<div class="rt-cmd-strip">${bits.join('<span class="rt-cmd-sep" aria-hidden="true">·</span>')}</div>`:'';
}
