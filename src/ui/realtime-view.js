import {agendaLabels} from './hearing-views.js';
import {admissionNeedsSponsor} from '../core/hearings.js';
import {receiptMarkup} from './mission-receipt.js';
import {practiceResult,practiceLabel} from './practice-view.js';
import {battleTraining} from '../core/leadership.js';
import {lastBoats} from './withdrawal-view.js';
import {fieldReportText} from '../core/campaign-consequences.js';
import {esc,roman} from './view-helpers.js';
import {CHAPTERS} from '../data/campaign.js';
import {ITEMS} from '../data/items.js';
import {TP} from '../data/soldier.js';
import {TIME} from '../data/realtime-rules.js';
import {actionLabel} from './action-map.js';
import {campFor} from '../data/camps.js';
import {defeatPage} from './tactical-intel.js';
import {missionDefeatCause as defeatCause,missionDefeatHelp as defeatHelp} from './realtime-mission-readout.js';
import {victoryReason} from './field-experience.js';
import {missionReceipt} from '../core/game.js';
import {archiveMutators} from './encounter-view.js';
import {debriefMarkup,realtimeDebrief} from './realtime-debrief.js';

export {defeatCause,defeatHelp};

// The page around a real-time encounter (build brief §3.14–§3.16). The field
// itself (the scene, its HUD and the battle log) is placed by the page's
// script into #rt-host and kept there between renders (data-live); this view
// renders only what the chronicle decides: the header, save problems and,
// once the fight is resolved, its result. Pure over the campaign state.

const chapterOf=state=>CHAPTERS.find(c=>c.id===state.chapter);

// Practice (the Archive's sandbox replay, game.js createArchiveReplay): a copy of the
// chronicle that is never saved, with the board's mutators. A chamber's record counts hours.
export function practiceBanner(state,{chamber=false}={}){
  const m=state.archiveReplay;if(!m)return '';
  return `<div class="archive-banner" role="status"><div><span class="eyebrow">ARCHIVE OF THE REIGN · SANDBOX REPLAY</span><strong>${esc(m.title)}</strong>`+
    `<span>${practiceLabel(m,chamber?'hours':'rounds')}</span></div>`+
    `${archiveMutators(state,{field:!chamber})}<button class="ghost small" data-cmd="exit-archive">Return to chronicle →</button></div>`;
}

// While the page walks a won field (release 14, core/realtime/aftermath.js), the strip below stands in for the result.
export function realtimeEncounterView({state,saving,lastSaved,saveProblem,saveConflict,keymap,walking=false}){
  const e=state.encounter,chapter=chapterOf(state),walk=walking&&e.status==='won';
  return `<main id="main" class="encounter-frame realtime-frame world-first" data-outcome="${walk?'walking':esc(e.status)}" data-key="rt-main:${esc(e.id)}">
    <h1 class="visually-hidden">${esc(e.title)} · Chapter ${roman(state.chapter)}${chapter?`, ${esc(chapter.title)}`:''}</h1>
    <div class="rt-chronicle-bar"><span class="eyebrow">Chapter ${roman(state.chapter)} · ${esc(chapter?.year??'')} · ${walk?'After the battle':'Real time'}</span>
      <span class="save-status" role="status">${state.archiveReplay?'Not saved':saving?'Saving…':lastSaved?'Saved':''}</span></div>
    ${saveProblem?`<div class="command-save-warning" role="alert"><p>${esc(saveProblem)}</p><div><button data-cmd="export">Export a save code</button>`+
      `${saveConflict?'<button data-cmd="takeover">Continue in this tab</button>':''}</div></div>`:''}
    ${practiceBanner(state)}
    ${walk?aftermathStrip(state):e.status==='active'?'':realtimeResult(state,{keymap})}
    <div id="rt-host" class="rt-host" data-key="rt-host:${esc(e.id)}"></div>
  </main>`;
}

// The live field's own DOM: built once per fight by the page, then owned by
// the field runtime (src/showcase/realtime-field.js) through its data-role names.
// The scene's spoken name and its keys, in the player's keys (relabelField repeats them after a remap).
// The bar's panel buttons (release 12, the plan's I C J Q L M R A, and Help): each opens its panel as its key does.
export const FIELD_PANELS=Object.freeze([['kit','Kit','panel_kit'],['character','Character','panel_character'],['journal','Journal','panel_journal'],
  ['orders','Orders','panel_orders'],['chronicle','Chronicle','panel_chronicle'],['map','Map','panel_map'],['company','Company','panel_company'],
  ['decorations','Decorations','panel_decorations'],['help','Help','help']]);
export function fieldHints({state,keymap,kind='field'}){
  const chamber=kind==='chamber',camp=kind==='camp',key=action=>esc(actionLabel(action,keymap));
  const title=camp?campFor(state.chapter)?.title??'The camp':state.encounter.title;
  const label=chamber?`${esc(title)}. Click the floor inside the pale circles to walk, a person to talk to him; right-click gives the chosen speech. ${key('yield_floor')} yields the floor.`
    :camp?`${esc(title)}. Click ground to move, a person to talk, or a service to use it. ${key('pause')} pauses.`
    :`${esc(title)}. Click ground to move, a person or thing to act; right-click uses the current ability. ${key('pause')} pauses.`;
  const keys=chamber?`Arrow keys move. ${key('target_next_enemy')} selects a member; Enter talks. ${key('interact_nearest')} uses what is nearest. ${key('yield_floor')} ends the hour.
      All actions provides a text list. Escape closes the current panel or opens Menu; How to play has help.`
    :`Arrow keys move. ${key('target_next_enemy')} selects a target; Enter acts. ${key('interact_nearest')} uses what is nearest. ${key('pause')} pauses.
      All actions provides a text list. Escape cancels or opens Menu; How to play has help.`;
  return {label,keys};
}
// After the keys are remapped: the hints, the buttons' shortcuts and their titles follow (the bars rebuild in the field).
export function relabelField(root,{state,keymap,kind='field'}){
  if(!root)return;const {label,keys}=fieldHints({state,keymap,kind}),text=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content.textContent;};
  root.querySelector('#rt-board')?.setAttribute('aria-label',text(label));const p=root.querySelector('#rt-keys');if(p)p.textContent=text(keys);
  for(const el of root.querySelectorAll('[data-shortcut]')){const k=actionLabel(el.dataset.shortcut,keymap);el.setAttribute('aria-keyshortcuts',k);if(el.dataset.title)el.title=`${el.dataset.title} (${k})`;
    const kbd=el.matches('[data-panel]')?el.querySelector('kbd'):null;if(kbd)kbd.textContent=k;}
}

// Loading can fail before there is a field, keyboard handler or game menu.
// Practice and Frontier never replace the player's saved chronicle.
export function fieldRecovery({kind,skirmish,practice}){
  const place=kind==='camp'?'camp':kind==='chamber'?'chamber':'battlefield';
  const exit=skirmish?'<button type="button" data-cmd="exit-skirmish">Leave Frontier</button>'
    :practice?'<button type="button" data-cmd="exit-archive">Leave practice</button>':'';
  return `<div class="rt-recovery">
    <h2 tabindex="-1">The ${place} could not open</h2>
    <p role="alert">Check your connection and try again.${exit?' Your chronicle is unchanged.':' If you reload, choose Continue on the title screen.'}</p>
    <div><button type="button" data-cmd="retry-field">Try again</button>
      ${exit||'<button type="button" data-cmd="reload-field">Save and reload</button><button type="button" data-cmd="export-field">Export save code</button>'}
      <button type="button" data-cmd="menu">Menu</button></div>
    <p role="status"></p>
  </div>`;
}

export function fieldMarkup({state,keymap,kind='field'}){
  const camp=kind==='camp',chamber=kind==='chamber',chapter=chapterOf(state),key=action=>esc(actionLabel(action,keymap));
  const e=camp?{id:`camp-${state.chapter}`,title:campFor(state.chapter)?.title??'The camp',objective:campFor(state.chapter)?.purpose??'Prepare, speak to people, and depart through the gate.'}:state.encounter;
  const {label,keys}=fieldHints({state,keymap,kind});
  const panels=e.type==='skirmish'?[['options','Settings','panel_options'],['help','Help','help']]:FIELD_PANELS;
  const agenda=chamber?agendaLabels(e):null;
  const objective=admissionNeedsSponsor(e)?'Secure a sponsor, use Denounce and win the vote.':chamber?e.issue??e.objective??'':e.objective??'';
  const missionStrip=`<section class="rt-status-strip" aria-label="${camp?'Camp briefing':'Current mission'}">
      ${camp?'':`<div class="rt-mission-summary"><p class="rt-objective" data-role="missionHeadline">${esc(objective)}</p>
        <span class="rt-progress" data-role="progressBadge"></span><span class="rt-deadline" data-role="deadlineBadge"></span><span class="rt-order-feedback" data-role="orderBadge"></span></div>`}
      <p class="rt-mission-warning" data-role="missionWarning" hidden></p><p class="rt-opportunity" data-role="opportunity" hidden></p>
      <details class="rt-mission-details" data-role="missionDetails"><summary>${camp?'Camp briefing':'<span class="rt-long">Mission details</span><span class="rt-short" aria-hidden="true">Details</span>'}</summary><div class="rt-detail-body">
        ${camp?`<h3>${esc(e.title)}</h3>`:''}<p class="rt-objective" data-role="objective">${esc(objective)}</p>
        <p class="rt-progress" data-role="progress"></p><p class="rt-next" data-role="missionNext" hidden></p>
        <div class="rt-status-facts"><p class="rt-deadline" data-role="deadlineLine" hidden></p><p data-role="orderStatus" hidden></p></div><p data-role="fieldIntelligence" hidden></p>
        ${!camp&&!chamber?`<section data-role="volleyReport" hidden><h4>Scout report</h4><p data-role="volleyMessage"></p>
          <p>Brace or close shields to reduce the blow. A feint exposes a squad for one round, then returns it. The archers may switch if they see it.</p>
          <button data-role="volleyCover"></button> <button data-role="volleyFeint"></button></section>`:''}
        <button type="button" data-close-disclosure>Close details</button>
      </div></details></section>`;
  return `<section class="rt-field" data-live data-kind="${kind}" data-encounter="${esc(e.id)}" aria-label="${esc(e.title)}, ${chamber?'the chamber':'in real time'}">
    <header class="rt-top">
      ${camp?'':`<div class="rt-mission"><p class="eyebrow">Chapter ${roman(state.chapter)} · ${esc(chapter?.year??'')}</p><h2>${esc(e.title)}</h2></div>`}
      <div class="rt-time" role="group" aria-label="Time">
        <span class="rt-paused" data-role="pausedBand" hidden>Paused</span>
        <button data-role="pauseButton" class="rt-pause" type="button" data-shortcut="pause" aria-keyshortcuts="${key('pause')}" aria-pressed="false">Pause</button>
        ${!camp&&!chamber?'<button data-role="orderReviewButton" type="button" aria-expanded="false" aria-controls="rt-order-review" hidden>Review orders</button>':''}
        ${chamber?`<button data-role="yieldButton" class="rt-yield" type="button" data-shortcut="yield_floor" aria-keyshortcuts="${key('yield_floor')}" data-title="End the hour now; a speech not yet given is lost" title="End the hour now; a speech not yet given is lost (${key('yield_floor')})">End hour</button>`:''}
        <span class="rt-speed-state" data-role="speedState" hidden>Half speed</span>
      </div>
      <button data-role="menuButton" class="rt-menu" type="button" data-cmd="menu" aria-haspopup="dialog" aria-keyshortcuts="Escape">Menu</button>
    </header>
    ${camp?'':missionStrip}
    ${chamber?'<div class="rt-chamber-strip"><div class="rt-vote-summary"><p data-role="voteSummary"></p><p><span class="rt-long" data-role="voteProjection"></span><span class="rt-short" data-role="voteEstimate" aria-hidden="true"></span></p></div><details class="rt-coalition-details" data-role="coalitionDetails"><summary><span class="rt-long">Votes &amp; delegates</span><span class="rt-short" aria-hidden="true">Votes</span></summary><div class="rt-detail-body"><div class="rt-coalition" data-role="coalition" role="group" aria-label="Votes and forecasts"></div><button type="button" data-close-disclosure>Close delegates</button></div></details>'+
      '<button type="button" id="members-menu" class="rt-records" data-cmd="page-overlay" data-id="records" aria-controls="chamber-records" aria-expanded="false" title="The motion, the members and the record">Members</button></div>':''}
    <div class="rt-deploy" data-role="deployBar" role="group" aria-label="Deployment" hidden>
      <p><strong>Place your units.</strong> Select a unit, then click the marked ground. Time is paused.</p>
      <button data-role="advanceButton" class="primary rt-advance" type="button">Sound the advance</button>
    </div>
    ${chamber?'<div class="rt-rivals" data-role="rivalsBand" role="status" aria-live="polite" hidden></div>':''}
    ${!camp&&!chamber?'<div class="rt-command-pause" data-role="commandPauseBanner" aria-live="off" tabindex="0" hidden></div>':''}
    <div class="rt-workspace">
      ${kind==='field'?'<p class="rt-formation-feedback" data-role="formationFeedback" hidden role="status" aria-atomic="true"></p>':''}
      <aside class="rt-notice" data-role="notice" role="status" hidden><div><strong data-role="noticeTitle"></strong><p data-role="noticeBody"></p></div><button type="button" data-role="dismissNotice" aria-label="Dismiss battlefield update">×</button></aside>
      <div class="rt-scene" data-action-region="clear">
        <canvas id="rt-board" class="rt-canvas" tabindex="0" data-cursor="walk" role="application" aria-describedby="rt-keys" aria-label="${label}"></canvas>
        <div class="rt-wayfinders"><button type="button" data-role="locateTarget" hidden>Find target</button><button type="button" data-role="locateObjective" hidden>Find objective</button></div>
        <div class="rt-camera-controls" role="group" aria-label="Camera"><button type="button" data-role="followButton" title="Follow the controlled soldier or speaker">Follow</button><button type="button" data-role="overviewButton" title="See the whole field; press again to follow">Overview</button><button type="button" data-role="cutawayButton" aria-pressed="true" title="Fade walls and roofs blocking your view">Cutaway</button><button type="button" data-role="snapLeftButton" title="Snap camera 45° left">⟲</button><button type="button" data-role="snapRightButton" title="Snap camera 45° right">⟳</button></div>
        <div class="rt-radial-host" data-role="radialOverlay" hidden></div>
        <p id="rt-keys" class="visually-hidden">${keys}</p>
        <div class="rt-veil" role="status" aria-live="polite"><p>${camp?'Preparing the camp…':chamber?'Preparing the chamber…':'Preparing the battlefield…'}</p></div>
      </div>
      ${chamber?'<aside class="rt-talk" data-role="conversation" aria-labelledby="rt-talk-title" hidden></aside>':''}
      <!-- Release 12: what used to follow the world opens over it, in the world's own area. -->
      <div class="rt-support">${camp?missionStrip:''}<details class="rt-help" data-role="fieldHelp"><summary><span class="rt-long">How to play</span><span class="rt-short" aria-hidden="true">Help</span></summary><div class="rt-detail-body">
      <p>${camp?'Click a person to talk or an object to use it.':chamber?'Click a person to talk. Click the floor to move.':'Click the ground to move. Click an enemy to attack.'}</p>
      <p>${camp?'Use <strong>All actions</strong> for a list of people and places.':chamber?
        `Choose a speech from <strong>Speeches</strong> (${key('ability_bar')}), then tap or right-click a person. <strong>All actions</strong> lists targets in range.`:
        'Select an action, then right-click a target. Use <strong>All actions</strong> for a text list.'}</p>
      <p>Controller · Hold LB and press up to navigate buttons. Use the D-pad to move, A to choose, B to go back and X to open All actions. In lists, the D-pad also changes selections.</p>
      <p class="rt-input-context" data-role="inputContext">${key('pause')} pauses from the scene or command controls.</p>
      <p>Arrow keys move. ${key('target_next_enemy')} selects a target; Enter acts.${!camp&&!chamber?' During deployment, arrows and Enter place the selected unit.':''}</p>
      <button type="button" data-close-disclosure>Close help</button></div></details>
    <details class="rt-lesson" data-role="lesson" hidden><summary><span class="rt-tip-label">Tip</span> <span class="rt-long" data-role="lessonTitle"></span><span data-role="lessonStep" class="visually-hidden"></span></summary>
      <div class="rt-detail-body"><p data-role="lessonBody"></p><div class="rt-toggles"><button type="button" data-role="firstOrder" hidden>Hold</button><button type="button" data-close-disclosure>Close tip</button><button type="button" data-role="lessonContinue" hidden>Continue learning</button><button type="button" data-role="lessonSkip" hidden>Skip this exercise</button><button class="text-link" type="button" data-cmd="dismiss-guide">Hide tips</button></div></div></details>
      <details class="rt-log-panel" data-role="logDetails"><summary id="rt-log-title"><span class="rt-long">${chamber?'Debate':'Battle'} log</span><span class="rt-short" aria-hidden="true">Log</span></summary>
        <div class="rt-detail-body"><p class="rt-log-note">${chamber?'Latest speech first.':'Select an event to view its location.'}</p>
        <ol data-role="log" class="rt-log"></ol><button type="button" data-close-disclosure>Close log</button></div>
      </details></div>
      ${!camp&&!chamber?`<section id="rt-order-review" class="rt-order-review" data-role="orderReview" aria-labelledby="rt-order-review-title" hidden>
      <div class="rt-list-head"><h2 id="rt-order-review-title" data-role="orderReviewTitle" tabindex="-1">Orders while paused</h2><button type="button" data-role="closeOrderReview" aria-label="Close order review">Close</button></div>
      <p>Change or cancel orders before resuming.</p><details class="rt-order-help"><summary>Command costs and cancellation</summary><p>Replace opens the squad’s actions. Cancel keeps its current action and returns only this round’s reservation. A shared formation keeps its cost until its last waiting squad is cancelled.</p></details>
      <div class="rt-order-rows" data-role="orderReviewRows"></div></section>`:''}
      <section id="rt-command-list" class="rt-command-list" data-role="commandList" aria-labelledby="rt-list-title" hidden>
    <div class="rt-list-head"><h2 id="rt-list-title">All actions</h2><button type="button" data-role="closeListButton">Close</button></div>
    <p class="rt-log-note">${chamber?'Choose a speaker and an action.':'Choose a unit and an action. Queued actions run when you resume.'}</p>
    <p data-role="listWarnings" class="rt-list-warnings" hidden></p>
    <div class="rt-list-actors" data-role="listActors" role="radiogroup" aria-label="Who acts"></div>
    <label class="rt-action-search">Find an action <input type="search" data-role="actionSearch" placeholder="Name, task or place" autocomplete="off"></label>
    <div data-role="listOptions"></div>
  </section>
    </div>
    ${kind==='field'?`<div class="rt-order-plan" data-role="orderPlan" id="rt-order-plan" role="region" aria-label="Place formation" hidden>
      <p class="rt-plan-hint">Tap the ground or move with arrows.</p>
      <p data-role="planReadout" role="status" aria-live="polite" aria-atomic="true"></p>
      <div class="rt-plan-controls">
        <button type="button" data-role="planLeft">Left 45°</button><button type="button" data-role="planRight">Right 45°</button>
        <button type="button" data-role="planBack">Back 2 m</button><button type="button" data-role="planAhead">Ahead 2 m</button>
        <button type="button" data-role="planCancel">Cancel</button><button type="button" data-role="planConfirm">Give order</button>
      </div></div>`:''}
    <footer class="rt-hud" tabindex="-1">
      ${kind==='field'?`<button type="button" data-role="rosterButton" class="rt-roster-button" aria-expanded="false" aria-controls="rt-roster">
        <span class="rt-roster-unit"><strong data-role="rosterName"></strong><small data-role="rosterOrder"></small></span>
        <span class="rt-roster-count" data-role="rosterTotal">Roster</span><span data-role="rosterNumber"></span>
      </button>`:''}
      <div class="rt-unit-dock" id="rt-roster" data-role="roster" role="group" aria-label="Choose your unit">
        <p class="rt-selection-label" data-role="selectionLabel"></p>
        <div class="rt-party" data-role="party" role="group" aria-label="${chamber?'Your speakers: choose who speaks':'Your party: choose who you control'}"></div>
        <div class="rt-squad-area">
          <div class="rt-squads" data-role="squadBar" role="group" aria-label="Your squads: a standard selects; Shift adds" hidden></div>
          <button data-role="clearButton" class="rt-clear" type="button" aria-keyshortcuts="Escape" hidden>Soldier controls</button>
        </div>
        ${kind==='field'?'<button type="button" class="rt-close-roster" data-close-roster>Close roster</button>':''}
      </div>
      <div class="rt-message-area">
        <div class="rt-clock" role="timer" aria-label="${chamber?'The clepsydra: hours to the vote':'Battle clock'}">
          <svg viewBox="0 0 36 36" aria-hidden="true"><circle class="rt-clock-track" cx="18" cy="18" r="15"/><circle data-role="clockRing" class="rt-clock-ring" cx="18" cy="18" r="15" pathLength="100" stroke-dasharray="0 100"/></svg>
          <p><strong data-role="roundLabel">Round 1</strong><span data-role="clockTime">0:00</span></p>
        </div>
        <div class="rt-command" data-role="commandPips" role="img" hidden></div>
        ${kind==='field'?'<button class="rt-plan-button" type="button" data-role="planButton" aria-expanded="false" aria-controls="rt-order-plan" aria-label="Plan formation" hidden>Plan</button>':''}
        <div class="rt-message-lines"><p data-role="targetLine" class="rt-target-line" hidden></p><p data-role="targetCue" class="rt-target-cue" hidden></p><details class="rt-target-details" data-role="targetDetails" hidden><summary>Target details</summary><p data-role="targetForecast"></p></details><p data-role="messageLine" class="rt-message" tabindex="0">${chamber?'Click a member to talk to him; click the floor to walk.':'Click open ground to move. A far click runs.'}</p><p data-role="eventLine" class="rt-event"></p><button type="button" data-role="eventMore" class="rt-event-more" aria-expanded="false" aria-controls="rt-event-full" hidden>More</button><div id="rt-event-full" data-role="eventFull" class="rt-event-full" hidden><p data-role="eventFullText"></p><div data-role="eventEarlier" class="rt-event-earlier" hidden><p class="rt-event-earlier-title">Earlier</p><ol data-role="eventEarlierList"></ol></div></div></div>
      </div>
      <div class="rt-ability-area">
        <p class="rt-current"><span>${chamber?'Selected speech':'Selected action'}</span><strong data-role="currentAbility">${chamber?'Persuade':'Strike'}</strong></p>
        ${chamber?'<button type="button" class="rt-speech-toggle" data-role="speechToggle" aria-controls="rt-speeches" aria-expanded="false">Speeches <span data-role="speechCount"></span></button>':''}
        <div class="rt-ability-bar" data-role="abilityBar" ${chamber?'id="rt-speeches" ':''}role="${chamber?'toolbar':'group'}" aria-label="${chamber?'Speeches':'Actions'}"></div>
        ${chamber?'':`<div class="rt-ability-bar rt-card" data-role="commandCard" role="toolbar" aria-label="Squad orders" hidden></div>`}
        <div class="rt-tools">
          ${!camp&&!chamber?'<button data-role="pathTechButton" class="rt-path-tech" type="button" hidden></button><button data-role="swapWeaponButton" class="rt-swap-weapon" type="button" hidden>Swap weapon</button>':''}
          <button data-role="listButton" type="button" aria-pressed="false" aria-controls="rt-command-list" title="Every ${chamber?'speech, walk and conversation':'action'} as a list">${!camp?'<span class="rt-long">All actions</span><span class="rt-short" aria-hidden="true">List</span>':'All actions'}</button>
        ${chamber?`<div class="rt-toggles" role="group" aria-label="The motion">
          <button data-role="motionButton" type="button" aria-pressed="false" title="${esc(agenda.title)}"><span class="rt-long">${esc(agenda.long)}</span><span class="rt-short" aria-hidden="true">${esc(agenda.short)}</span></button>
        </div>`:`<details class="rt-toolbox" data-role="controlOptions"><summary>Options</summary><div class="rt-detail-body"><div class="rt-toggles" role="group" aria-label="Weapon and movement">
          <button data-role="swordsButton" class="rt-swords" type="button" data-shortcut="combat_toggle" aria-keyshortcuts="${key('combat_toggle')}" aria-pressed="false" data-title="Draw or sheathe" title="Draw or sheathe (${key('combat_toggle')})">Draw weapon</button>
          <button data-role="walkButton" type="button" data-shortcut="walk_toggle" aria-keyshortcuts="${key('walk_toggle')}" aria-pressed="false">Always walk</button>
          <button data-role="forceButton" type="button" aria-pressed="false" title="The next tap or click forces an attack">Force attack</button>
          <button data-role="rangesButton" type="button" data-shortcut="show_ranges" aria-keyshortcuts="${key('show_ranges')}" aria-pressed="false">Show ranges</button>
        </div><details class="rt-time-options" data-role="timeControls"><summary>Time controls</summary><div class="rt-toggles">
          <button data-role="slowButton" type="button" data-shortcut="slow_time" aria-keyshortcuts="${key('slow_time')}" aria-pressed="false">Half speed</button>
          <button data-role="stepButton" type="button" data-shortcut="step_round" aria-keyshortcuts="${key('step_round')}" disabled>Play one round</button>
          <button type="button" data-close-disclosure>Close time controls</button>
        </div></details><button type="button" data-close-disclosure>Close options</button></div></details>`}
        </div>
      </div>
      <nav class="rt-panels" data-role="panels" aria-label="Panels">
        <button type="button" class="rt-panels-toggle" data-role="panelsToggle" aria-expanded="false" aria-controls="rt-panel-list">Panels</button>
        <div class="rt-panel-list" id="rt-panel-list" data-role="panelList">${panels.map(([name,label,action])=>
          `<button type="button" data-panel="${name}" data-shortcut="${action}" data-title="${label}" aria-keyshortcuts="${key(action)}" title="${label} (${key(action)})"><span>${label}</span><kbd>${key(action)}</kbd></button>`).join('')}</div>
      </nav>
    </footer>
  <div class="visually-hidden" role="alert" aria-atomic="true" data-role="urgentAnnouncement"></div>
  <div class="visually-hidden" role="status" aria-live="polite" data-role="announcer"></div>
</section>`;
}

// The field after a victory (release 14): what to do there, and the result or Continue without walking on. The road
// to camp records the result as Continue does; in Practice the road back returns to the chronicle.
export function aftermathStrip(state){
  const practice=!!state.archiveReplay;
  return `<section class="rt-aftermath" aria-labelledby="rt-aftermath-title"><h2 id="rt-aftermath-title" class="visually-hidden">After the battle</h2>`+
    `<p role="status">${practice?'Practice: look over the field, then take the road back to your chronicle. Nothing here is taken or recorded.'
      :'The field is yours. Search the fallen and the chests, then take the road to camp: taking it records the result.'}</p>`+
    `<div class="panel-actions"><button data-cmd="walk-field-end">Result</button>${practice?'<button data-cmd="exit-archive">Return to chronicle →</button>'
      :'<button data-cmd="commit">Continue →</button>'}</div></section>`;
}

// The After-Action Chronicle of a resolved fight: what the soldier and his
// party did, what the result will grant when recorded, and, after a defeat,
// what went wrong and what might help (§3.11).
export function realtimeResult(state,{keymap}={}){
  const e=state.encounter,world=e.realtime?.world,won=e.status==='won',practice=state.archiveReplay;
  if(!world)return '';
  const ours=new Set([world.heroId,...world.party]),hero=world.actors.find(a=>a.id===world.heroId);
  const kills=world.actors.filter(a=>a.side==='enemy'&&!a.alive&&ours.has(a.killedBy)),party=world.actors.filter(a=>world.party.includes(a.id));
  const seconds=Math.round(world.tick/TIME.ticksPerSecond),time=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  const staged=e.staged??{},spoils=(staged.spoils??[]).map(id=>ITEMS[id]?.name??id);
  const {combat:killTP,leadership,reason}=battleTraining(e),commendations=staged.commendations??[];
  const rewards=missionReceipt(state);
  const rows=[['Battle time',time],['Enemies your party struck down',`${kills.length}`],
    ['Companions',party.length?party.map(a=>`${a.name}: ${!a.alive?'fallen':a.down?'down':`${a.hp} of ${a.maxHp} Health`}`).join(' · '):'none in the field'],
    ['Your soldier',hero?`${hero.alive?`${hero.hp} of ${hero.maxHp} Health`:'fallen'}`:'—']];
  // From Chapter IV the squads' day: each of ours, and the enemy's bands cut down.
  if(world.squads?.length){
    const men=q=>q.members.filter(id=>world.actors.find(a=>a.id===id)?.alive).length,state=q=>!men(q)||q.strength<=0?'cut down':q.broken?'broken':q.morale<=40?'shaken':'steady';
    const mine=world.squads.filter(q=>q.side!=='enemy'),theirs=world.squads.filter(q=>q.side==='enemy');
    rows.push(['Your squads',mine.map(q=>`${q.name}: ${men(q)} of ${q.members.length} men, ${state(q)}`).join(' · ')||'none']);
    rows.push(['Enemy bands cut down',`${theirs.filter(q=>!men(q)||q.strength<=0).length} of ${theirs.length}`]);
  }
  // The field's opportunity (guide "Field objects").
  if(world.field){const f=world.field,taken=f.choice?world.objects.find(o=>o.field&&o.kind===f.choice):null;
    rows.push(['Field opportunity',taken?`${taken.name}: secured`:f.outcome==='missed'?'Both closed at the end of round '+f.deadline:'None taken']);}
  if(won&&!practice)rows.push(['Training points when recorded',`${killTP} for the fallen${leadership?', '+leadership+' for leadership ('+reason+')':''}${commendations.length?`, ${commendations.reduce((n,c)=>n+c.tp,0)} for distinguished service`:''}, and the objective’s own`]);
  if(staged.fieldReport&&!practice)rows.push(['Campaign consequences',fieldReportText(staged.fieldReport)]);
  if(spoils.length&&!practice)rows.push(['Taken from the field',spoils.join(', ')]);
  if(practice&&!practice.challenge)rows.push(['Rounds',`${e.turn} in this practice, ${practice.recordedTurns} in your chronicle`]);
  const lines=world.log.slice(-6).map(l=>`<li>${esc(l.text)}</li>`).join('');
  const debrief=realtimeDebrief(world,{keymap});
  // What the fallen still carry: searched here, the pack receives it when the result is recorded.
  const bodies=won&&!practice?world.actors.filter(a=>!a.alive&&a.side==='enemy'&&a.loot?.length):[];
  // The field's chests and caches that were found (release 11): opened with a key taken here, forced, or taken from.
  const boxes=won&&!practice?world.objects.filter(o=>o.kind==='container'&&!o.hidden&&(o.contents?.length||o.lock&&!o.unlocked)):[];
  const boxRow=o=>{const locked=o.lock&&!o.unlocked,hasKey=locked&&world.spoils.some(sp=>sp.itemId===o.lock.key);
    return `<li><span><strong>${esc(o.name)}</strong>: ${locked?'locked':esc(o.contents.map(id=>ITEMS[id]?.name??id).join(', '))}</span>`+
      (locked?`<button data-cmd="rt-open-box" data-id="${esc(o.id)}" data-method="key"${hasKey?'':' disabled title="Its key is not among what you have taken here."'}>Use the key</button>`+
        `<button data-cmd="rt-open-box" data-id="${esc(o.id)}" data-method="force">Force the lock</button>`
        :`<button data-cmd="rt-box-take" data-id="${esc(o.id)}">Take all</button>`)+'</li>';};
  const search=bodies.length||boxes.length?`<section class="rt-search" aria-labelledby="rt-search-title"><h3 id="rt-search-title">Search the field</h3><ul class="rt-loot">${bodies.map(b=>
    `<li><span><strong>${esc(b.name)}</strong>: ${esc(b.loot.map(id=>ITEMS[id]?.name??id).join(', '))}</span>`+
    `<button data-cmd="rt-spoils" data-id="${esc(b.id)}" data-item="*">Take all</button></li>`).join('')}${boxes.map(boxRow).join('')}</ul></section>`:'';
  // A won battle's field can be walked (release 14), the drill yard's aside: first, when something on it is still worth taking.
  const walkable=won&&e.kind==='battle'&&world.kind==='field'&&world.mission?.mode!=='training',walk=walkable?`<button${search&&!practice?' class="primary"':''} data-cmd="walk-field">Walk the field</button>`:'';
  return `<section class="result command-result rt-result ${won?'result-won':'result-lost'}" role="status" aria-labelledby="rt-result-title">
    <span class="eyebrow">${practice?'PRACTICE · ':''}BATTLE RESULT</span>
    <h2 id="rt-result-title" tabindex="-1">${won?'Objective complete':'Try this battle again'}</h2>
    ${won?`<p class="rt-victory-reason">${esc(victoryReason(world))}</p>`:''}
    ${rewards?`<p class="rt-reward-summary">Earned: <strong>${rewards.training} training points</strong>${rewards.denarii?` · ${rewards.denarii} denarii`:''}${rewards.decorations?` · ${rewards.decorations} decorations`:''}. Collected equipment is kept when you continue.</p>`:''}
    <div class="panel-actions rt-result-actions">${practice?`<button class="primary" data-cmd="retry">${won?'Practise again':'Retry battle'}</button>${walk}<button data-cmd="exit-archive">Return to chronicle →</button>`
      :won?`${walk}<button${search?'':' class="primary"'} data-cmd="commit">Continue →</button>`:'<button class="primary" data-cmd="retry">Retry battle</button>'}</div>
    ${practiceResult(state)}${receiptMarkup(state,rewards)}
    ${lastBoats(state)}${won?'':`<p class="rt-defeat-cause">${esc(defeatCause(world))}</p><details class="rt-retry-help" open><summary>Advice for retrying</summary><p class="rt-defeat-help">${esc(debrief.advice)}</p><button type="button" data-close-disclosure>Close advice</button></details>`}
    ${debriefMarkup(debrief)}
    ${search?`<details class="rt-result-loot"><summary>Collect spoils · ${bodies.length} ${bodies.length===1?'body':'bodies'}</summary>${search}</details>`:''}
    <details class="rt-result-details"><summary>Battle details &amp; rewards</summary>
      <dl class="result-record">${rows.map(([dt,dd])=>`<div><dt>${esc(dt)}</dt><dd>${esc(dd)}</dd></div>`).join('')}</dl>
      ${commendations.length?`<ul class="rt-commendations">${commendations.map(c=>`<li>${esc(c.label)} (+${c.tp} TP)</li>`).join('')}</ul>`:''}
      <button type="button" data-close-disclosure>Close details</button>
    </details>
    ${won?'':defeatPage(e)}
    <details class="rt-result-log"><summary>The last moments</summary><ol>${lines}</ol><button type="button" data-close-disclosure>Close log</button></details>
    <p class="result-save-note">${practice?'Practice is not recorded: your chronicle is as you left it.':won?`Continue saves this result and its rewards${walkable?', as taking the road to camp does':''}.`:'Retry restarts this battle. Your earlier progress is kept.'}</p>
  </section>`;
}
