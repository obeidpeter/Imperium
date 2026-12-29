import {observedVolley} from '../core/realtime/scout-report.js';
import {menuOwnsPad,wakeMenuPad} from '../ui/controller-navigation.js';
import {fieldLabelSpace} from './field-label-space.js';
import {fieldRoster} from '../ui/field-roster.js';
import {clockText,commandable,queueCommand,roundOf,routePreview,snapshotWorld,step} from '../core/realtime/simulation.js';
import {advanceClock,clockAlpha,createClock,hurryClock,interruptClock,setPaused,setSlow,setSpeed,stepRound,stepping} from '../core/realtime/clock.js';
import {abilityKey,autoPauseReason,commandOptions,nearestUse,nextTarget,pointerIntent} from '../core/realtime/intents.js';
import {actorById,liftable,validate} from '../core/realtime/abilities.js';
import {objectById} from '../core/realtime/motion.js';
import {ABILITIES,FIELD_BAR,FIELD_ORDER,REASONS,TIME,capabilityTasks} from '../data/realtime-rules.js';
import {createFieldAlerts} from '../ui/field-alerts.js';
import {movementSubmitted} from '../ui/live-performance.js';
import {CARD} from '../data/realtime-squads.js';
import {createLivePresenter,simPoint,stageEncounter,stageTile} from './live-figures.js';
import {createFlatPresenter} from './flat-stage.js';
import {bindRealtimeInput} from './realtime-input.js';
import {createSquadControl} from './squad-control.js';
import {createChamberControl} from './chamber-control.js';
import {commandSquads,squadOrderOptions} from '../core/realtime/order-intents.js';
import {deploy,deploying,deploymentProblem,soundTheAdvance} from '../core/realtime/deployment.js';
import {friendlyStandard} from '../core/realtime/order-intents.js';
import {intentions,threatArea} from '../core/realtime/intel.js';
import {DEFAULT_KEYMAP,actionFor,actionLabel,firstKeyLabel,learnKey} from '../ui/action-map.js';
import {targetReadout} from '../ui/realtime-target-readout.js';
import {fieldShortcutAllowed} from '../ui/realtime-shortcuts.js';
import {missionReadout} from '../ui/realtime-mission-readout.js';
import {abilityGroups,bindHudDisclosures,chamberReadoutKey,compactChamberReadout,compactMissionReadout,earlierMessages,messageTime,rememberMessage,revealAbility} from '../ui/realtime-hud.js';
import {fieldNotice,missionAbilities,missionAbilityHint,oathNote,opportunityReadout} from '../ui/field-experience.js';
import {oathForecast} from '../core/realtime/mission.js';
import {commandSoundCue} from '../ui/adaptive-score.js';
import {latinCommandCallout} from '../ui/regional-audio.js';
import {createOrderReview} from '../ui/squad-order-review.js';
import {FIELD_PITCH,FIELD_YAW} from './camera-bearing.js';
import {feedbackCanReplace,fieldTaskOptions,noticeRemaining,noticePriority} from '../ui/realtime-assistance.js';
import {tacticalWarnings} from './tactical-geometry.js';
import {commandPauseIntel,pathTechniqueFor,tacticalGround} from '../core/realtime/path-combat.js';
import {commandPauseMarkup} from './tactical-pause-overlay.js';
import {ITEMS} from '../data/items.js';
import {createGamepadController} from '../ui/gamepad.js';
import {radialWheelMarkup} from '../ui/gamepad-radial.js';

// The real-time field on the page (build brief §3.14–§3.16), shared by the
// campaign's battles, camps and chambers and by the standalone arena. It owns the
// clock, turns pointer and keys into Commands for the controlled man, keeps
// the HUD (party portraits, message line, battle clock, ability bar) and the
// battle log, and raises auto-pauses. The simulation decides everything; the
// stage draws it. Nothing here changes the chronicle: saving, results,
// panels and conversations go back to the page through the callbacks.
//
// dom: elements by role (missing ones are skipped; fieldDom reads them from
// data-role names). options: the player's settings, read as they change
// (gameSpeed, the auto-pause events, roundPause, drawToAttack, keepFighting,
// quickCast, holdToMove, swapButtons, edgeScroll, labelsAlways,
// objectiveMarkers, floatingNumbers).

const SPEEDS=[.5,.75,1];
// The orders that take the controlled man somewhere: the view springs back to him from a look away.
const SPRING_BACK=new Set(['move','travel','attack','talk','loot','interact']);
const ARROWS={move_up:[0,-1],move_down:[0,1],move_left:[-1,0],move_right:[1,0]};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

export const fieldDom=root=>({canvas:root.querySelector('canvas'),...Object.fromEntries([...root.querySelectorAll('[data-role]')].map(el=>[el.dataset.role,el]))});
// The view follows the controlled man (F, a change of control, a field's first view) from the field's one
// bearing (camera-bearing.js), at a field's or a chamber's distance, and any look away springs back to him.
export function followRealtimeCamera(stage,actor,kind='field'){
  if(!stage||!actor)return;
  stage.selected=actor.id;stage.focusMode=true;stage.cameraView='follow';
  const distance=kind==='chamber'?Math.min(Math.max(stage.orbit.distance,13),19):Math.min(Math.max(stage.orbit.distance,9),16);
  // Measured from his place now, not the encounter's first snapshot.
  if(stage.focusSelected)stage.focusSelected({position:stage.world(stageTile(actor.x,actor.z)),distance,preferredYaw:FIELD_YAW,preferredPitch:FIELD_PITCH});
  else{Object.assign(stage.orbit,{pitch:FIELD_PITCH,distance});stage.springBack?.({overview:true});} // The 2D view has a bearing of its own.
  stage.wake();
}
// Who the stage draws: hidden enemies stay off it until they are seen.
// What the stage shows: the men in sight and the field objects' states (a gate opening, a fire lit).
// A container counts as found, opened, unlocked and emptied (container-props.js).
const objectShown=o=>o.kind==='container'?`${o.hidden?'h':''}${o.opened?'o':''}${o.unlocked||o.locked===false?'u':''}${o.empty?'e':o.contents?.length??''}`:o.state??(o.done?1:0);
const shownKey=world=>world.actors.filter(a=>!a.hidden||a.side!=='enemy').map(a=>a.id).join(',')+'|'+(world.objects??[]).map(objectShown).join(',')+
  // The objective's markers: the positions secured, the phase and the next wave.
  '|'+(world.mission?`${world.mission.phase??0}:${(world.mission.points??[]).map(p=>p.secured?1:0).join('')}:${(world.mission.waves??[]).filter(w=>w.arrived).length}`:'')+
  `|${world.map.rev??0}:${world.fortifications?.revision??0}`;

export function createRealtimeField({dom,world:initial,base:initialBase,options={},keymap=DEFAULT_KEYMAP,holdDelay=()=>450,callbacks={},kind='field',appearance=()=>null,recorder=null}){
  let world=initial,base=initialBase,stage=null,presenter=null,input=null,disposed=false;
  let recording=callbacks.tape?.(world);
  function queue(c,at){
    const response=queueCommand(world,c);
    if(response.ok){
      recording?.accepted(c);
      if(!['setOptions','setWalk','stop'].includes(c.kind))recorder?.order();
      if(c.kind==='move'&&c.actorId===world.controlled&&(!clock.paused||stepping(clock))){
        const h=me(),now=performance.now();
        // Keep the initial press of a held arrow, finger or stick. A fresh
        // click replaces a pending destination. A pause is never timed.
        if(h&&(!metrics.pending||at!=null)){
          if(metrics.pending)recorder?.discard();
          metrics.pending={id:h.id,time:at>0&&at<=now?at:now,frame:metrics.frames,x:h.x,z:h.z};
        }
      }else if(['control','stop'].includes(c.kind))cancelMeasurement();
    }
    return response;
  }
  const clock=createClock({speed:SPEEDS.includes(Number(options.gameSpeed))?Number(options.gameSpeed):1});
  let ability='strike',keyTarget=null,hoverPoint=null,hoverDirty=false,pressMove=false,force=false,armed=null,ranges=false,arrows=new Set();
  let logShown=0,eventMessage=null,lastNow=0,hudKey='',partyKey='',barKey='',pausedFor=null,interrupted=false,ended=world.status!=='active',shown=shownKey(world);
  let resumePending=false,listOpen=false,listActor=null,listKey='',marks={},marksKey='{}',edge=null,lessonKey=null,glancing=false,seeThroughOn=true;
  let readoutAt=-Infinity,targetState='',missionWarningKey='';
  let noticeUntil=0,noticeAt=0,noticeLevel=0,noticeReading=false,guidance=null,guidanceKey='null',listFilter='';
  const warnedAt=new Map();
  // The guided opening's memory of what the world does not record: a pause and a slowing (callbacks.lesson).
  const seen={paused:false,slowed:false};
  const metrics={ticks:[],clicks:[],clickFrames:[],frames:0,pending:null,moved:null};
  const canvas=dom.canvas;
  function beginVisit(){
    recorder?.begin(world.encounterId??base?.id??world.map?.id??kind,kind);
  }
  function cancelMeasurement(){
    if(metrics.pending||metrics.moved)recorder?.discard();
    metrics.pending=metrics.moved=null;
  }
  beginVisit();
  let hudTick=-1,hudPaused=null,hudStamp='',sampleIndex=0;
  const hudRoot=canvas.closest('.rt-field'),unbindDisclosures=bindHudDisclosures(canvas.closest('.realtime-frame')??hudRoot);let coalitionSummaryKey='';
  const roster=fieldRoster(hudRoot,dom),labelSpace=fieldLabelSpace(canvas,hudRoot);
  const hudListeners=new AbortController();
  function speeches(open,focus=false){
    if(!dom.speechToggle)return;
    const compact=(open||focus)&&dom.speechToggle.getClientRects().length>0;
    dom.speechToggle.setAttribute('aria-expanded',String(open&&compact));
    if(!focus)return;
    if(open){
      const buttons=[...dom.abilityBar.querySelectorAll('[data-speech]')];
      const active=buttons.find(b=>b.getAttribute('aria-pressed')==='true')??buttons[0];
      for(const button of buttons)button.tabIndex=button===active?0:-1;
      active?.focus();
    }else if(compact)dom.speechToggle.focus();
  }
  const me=()=>actorById(world,world.controlled);
  let lastGamepadMove=-Infinity;
  const gamepad=createGamepadController({
    onInputModeChange:mode=>{if(globalThis.document?.documentElement)document.documentElement.dataset.inputMode=mode;},
    onRadial:r=>{
      if(!dom.radialOverlay)return;
      if(!r){dom.radialOverlay.hidden=true;dom.radialOverlay.innerHTML='';return;}
      dom.radialOverlay.innerHTML=radialWheelMarkup(r.items,r.activeIndex,r.kind==='ability'?'Abilities':'Squad orders')+
        (r.kind==='order'?'<span class="rt-radial-hint">D-pad ← / → selects a squad</span>':'');
      dom.radialOverlay.hidden=false;
    },
    onCameraAxis:({x,y})=>{stage?.pan?.(-x*16,-y*16);},
    onMoveAxis:({x,y,walk,stopped})=>{
      const h=me();if(!h?.alive||chamber||ended)return;
      const pointing=squads&&(squads.active||deploying(world));
      if(stopped){
        lastGamepadMove=-Infinity;
        if(!pointing)queue({actorId:world.controlled,kind:'stop'});
        return;
      }
      const now=performance.now();if(now-lastGamepadMove<110)return;lastGamepadMove=now;
      const yaw=stage?.orbit.yaw??FIELD_YAW,fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
      const dx=rx*x-fx*y,dz=rz*x-fz*y,d=Math.hypot(dx,dz);if(d<1e-4)return;
      if(pointing){squads.moveMarker(dx/d*2,dz/d*2);return;}
      stage?.springBack?.();
      if(h.walkMode!==walk)queue({actorId:world.controlled,kind:'setWalk',payload:{walk}});
      const dist=walk?2.2:10;
      queue({actorId:world.controlled,kind:'move',payload:{x:h.x+dx/d*dist,z:h.z+dz/d*dist}});
    },
    onAction:(actionName,detail)=>{
      if(actionName==='menu'){callbacks.onMenu?.();return;}
      if(squads?.active&&squads.marking&&(actionName==='snap_left'||actionName==='snap_right')){squads.turn(actionName==='snap_left'?-1:1);return;}
      if(actionName==='snap_left'){stage?.snapBearing?.(-1);return;}
      if(actionName==='snap_right'){stage?.snapBearing?.(1);return;}
      if(actionName==='squad_prev'||actionName==='squad_next'){squads?.cycleSquad(actionName==='squad_prev'?-1:1);return;}
      if(actionName==='radial_commit'&&detail?.slot){
        const slot=detail.slot;
        if(slot.kind==='pathTechnique')issue({actorId:world.controlled,kind:'pathTechnique',payload:{}});
        else if(slot.kind==='swapWeapon')issue({actorId:world.controlled,kind:'swapWeapon'});
        else if(slot.kind==='ability')chooseAbility(slot.abilityId);
        else if(slot.kind==='order'){
          if(!squads){say('No squads in this fight.');return;}
          if(slot.order==='advance')keyTarget=null;
          squads.radialOrder(slot.order,keyTarget);
        }
        return;
      }
      act(actionName);
    }
  });
  // The camp's way out, marked once the column can march (the page's, setWayOut).
  let wayOut=null,wayOutKey='null';
  const sceneEncounter=()=>stageEncounter(base,world,{appearance:appearance(),wayOut});
  // The bar's event line keeps one line of room (realtime.css): a message too long for it ends in an ellipsis, the whole
  // of it is the line's tooltip, and More (or a tap on the line) opens it whole over the world until it is closed.
  // A message cut short is also held while a mouse or pen rests on its line or on More, or while More or the line has
  // the focus (Polish after Gate 4, at the owner's request): its time runs out only once it is let go, and then it stays
  // a moment more (1.5 s), as after closing it whole. A finger's tap opens it whole instead.
  // The bar keeps its last messages too (rememberMessage): opened, the view lists up to five earlier ones under the
  // message on the line, and a click or tap on the line opens them. While it has anything to open, the line is a button
  // the keyboard reaches as well; open, the view takes a new message at its top instead of closing.
  let eventOpen=false,recent=[];const eventPointer={line:false,more:false};
  const earlier=()=>earlierMessages(recent,dom.eventLine?.textContent??'');
  const eventOpenable=()=>!!dom.eventLine?.hasAttribute('data-cut')||earlier().length>0;
  const eventHeld=()=>!!dom.eventLine?.hasAttribute('data-cut')&&(eventPointer.line||eventPointer.more||(!!dom.eventMore&&document.activeElement===dom.eventMore)||document.activeElement===dom.eventLine);
  const expireEvent=now=>{
    if(!eventMessage||eventOpen)return;
    if(eventHeld()){eventMessage.until=Math.max(eventMessage.until,now+1500);return;}
    if(now>eventMessage.until){eventMessage=null;showEvent('');}
  };
  const renderEventFull=()=>{
    const current=dom.eventLine?.textContent??'',list=earlier();
    if(dom.eventFullText){dom.eventFullText.textContent=current;dom.eventFullText.hidden=!current;}
    if(dom.eventEarlier)dom.eventEarlier.hidden=!list.length;
    dom.eventEarlierList?.replaceChildren(...list.map(m=>{const li=document.createElement('li');li.textContent=m.count>1?`${m.text} (×${m.count})`:m.text;
      li.classList.toggle('warning',m.warning);return li;}));
  };
  const syncEventLine=()=>{
    const line=dom.eventLine;if(!line)return;const openable=eventOpenable();line.toggleAttribute('data-openable',openable);
    if(!openable){for(const name of ['tabindex','role','aria-controls','aria-expanded','aria-label'])line.removeAttribute(name);return;}
    line.tabIndex=0;line.setAttribute('role','button');line.setAttribute('aria-controls','rt-event-full');line.setAttribute('aria-expanded',String(eventOpen));
    if(line.textContent)line.removeAttribute('aria-label');else line.setAttribute('aria-label','Earlier messages');
  };
  const openEvent=open=>{
    eventOpen=!!open&&(!!dom.eventLine?.textContent||earlier().length>0);
    if(dom.eventFull){dom.eventFull.hidden=!eventOpen;if(eventOpen)renderEventFull();}
    dom.eventMore?.setAttribute('aria-expanded',String(eventOpen));syncEventLine();
    // Closed, a message held open gets a moment more before it clears.
    if(!eventOpen&&eventMessage)eventMessage.until=Math.max(eventMessage.until,performance.now()+1500);
  };
  const showEvent=text=>{
    const line=dom.eventLine;if(!line)return;line.textContent=text;if(text)line.title=text;else line.removeAttribute('title');
    const cut=!!text&&line.scrollWidth>line.clientWidth+1;line.toggleAttribute('data-cut',cut);if(dom.eventMore)dom.eventMore.hidden=!cut;
    if(eventOpen)renderEventFull();syncEventLine();
  };
  // A message stays its time, longer if it takes longer to read (messageTime); `keep:false` leaves it out of the
  // earlier messages (Paused and Resumed, which the Pause button shows anyway).
  const say=(text,{warning=false,announce=false,ms=2600,keep=true,source='input',priority=source==='input'?2:warning?1:0}={})=>{
    if(keep)recent=rememberMessage(recent,text,{warning});
    // Casualties must remain readable while routine blows continue. Those
    // blows remain in Earlier messages and the battle log.
    if(!feedbackCanReplace(eventMessage,{source,priority},performance.now())){if(eventOpen)renderEventFull();return;}
    eventMessage={text,until:performance.now()+messageTime(text,ms),warning,priority};
    if(dom.eventLine){showEvent(text);dom.eventLine.classList.toggle('warning',warning);}
    if(priority>=3&&dom.urgentAnnouncement)write(dom.urgentAnnouncement,text);
    else if(announce&&dom.announcer)dom.announcer.textContent=text;
  };
  const message=(text,warning=false)=>{const line=dom.messageLine;if(!line)return;if(line.textContent!==text)line.textContent=text;line.title=text;line.classList.toggle('warning',warning);};
  const write=(el,text)=>{if(el&&el.textContent!==text)el.textContent=text;};
  function refreshReadouts(now,{announceTarget=false}={}){
    if(chamber||now-readoutAt<200&&!announceTarget)return;readoutAt=now;
    if(keyTarget){
      const r=targetReadout(world,keyTarget,{abilityId:ability,keymap}),state=`${keyTarget}:${r.state}`,was=dom.targetLine?.hidden?null:dom.targetLine?.textContent;
      write(dom.targetLine,r.summary??r.text);if(dom.targetLine)dom.targetLine.hidden=false;
      // The target's line takes the message line's place on the full-screen bar (realtime.css): it may use as many lines
      // as the message line beneath it holds (two on a phone, often), and no more, so the bar keeps its height.
      if(dom.targetLine&&dom.messageLine&&dom.targetLine.textContent!==was){
        const lh=parseFloat(getComputedStyle(dom.messageLine).lineHeight)||20;
        dom.targetLine.dataset.lines=String(Math.max(1,Math.min(2,Math.round(dom.messageLine.offsetHeight/lh))));
      }
      // On the full-screen bar the summary, cue and Target details share one line: a cue cut short is whole in its
      // tooltip, and leads the details.
      write(dom.targetCue,r.cue??'');if(dom.targetCue){dom.targetCue.hidden=!r.cue;dom.targetCue.title=r.cue??'';}
      write(dom.targetForecast,r.cue?`${r.cue}. ${r.text}`:r.text);if(dom.targetDetails)dom.targetDetails.hidden=!r.summary;
      if(announceTarget||targetState&&state!==targetState){write(dom.announcer,r.text);}
      targetState=state;
      if(!r.valid){keyTarget=null;targetState='cleared';}
    }else if(!targetState){write(dom.targetLine,'');if(dom.targetLine)dom.targetLine.hidden=true;if(dom.targetDetails)dom.targetDetails.hidden=true;if(dom.targetCue)dom.targetCue.hidden=true;}
    updateWayfinders();
    roster?.update(world,squads?.selection??[],ability);
    const r=missionReadout(world,{keymap,objective:base?.objective});
    const compact=compactMissionReadout(world,r);
    write(dom.opportunity,opportunityReadout(world));if(dom.opportunity)dom.opportunity.hidden=!dom.opportunity.textContent;
    if(dom.selectionLabel)write(dom.selectionLabel,squads?.active?`Commanding ${squads.selection.length} ${squads.selection.length===1?'formation':'formations'} · Home returns to your soldier`:`Controlling ${me()?.name??'your soldier'}`);
    for(const [role,text]of Object.entries({missionHeadline:compact.headline,progressBadge:compact.progress,deadlineBadge:compact.deadline,orderBadge:compact.order}))write(dom[role],text);
    for(const [role,text]of Object.entries({objective:r.objective,progress:r.progress,missionNext:r.next,missionWarning:r.warning,deadlineLine:r.opportunity,orderStatus:r.orderStatus})){
      write(dom[role],text??'');if(dom[role]&&['missionNext','missionWarning','deadlineLine','orderStatus'].includes(role))dom[role].hidden=!text;
    }
    if(r.warningKey&&r.warningKey!==missionWarningKey&&now-(warnedAt.get(r.warningKey)??-Infinity)>=6000){say(r.warning,{warning:true,announce:true});warnedAt.set(r.warningKey,now);}missionWarningKey=r.warningKey??'';
    write(dom.inputContext,`${firstKeyLabel('pause',keymap)} pauses. Enter uses a focused button. Click the scene to use movement keys.`);
  }
  function objectivePoint(){return kind==='camp'&&guidance?(actorById(world,guidance.actorId)??objectById(world,guidance.objectId)??(Number.isFinite(guidance.x)&&Number.isFinite(guidance.z)?guidance:null)):world.mission?.points?.find(p=>!p.secured)??world.mission?.goal??null;}
  function updateWayfinders(){
    const target=actorById(world,keyTarget)??objectById(world,keyTarget);
    for(const [button,point,label] of [[dom.locateTarget,target&&!target.hidden?target:null,'Target'],[dom.locateObjective,objectivePoint(),'Objective']]){
      if(!button)continue;
      button.hidden=!point||ended||!stage?.camera||!stage?.world;if(button.hidden)continue;
      const projected=stage.world(stageTile(point.x,point.z));projected.y+=1;projected.project(stage.camera);
      button.hidden=!(kind==='camp'&&guidance)&&projected.z<1&&Math.abs(projected.x)<.86&&Math.abs(projected.y)<.78;
      if(!button.hidden){const reverse=projected.z>1?-1:1,x=projected.x*reverse,y=projected.y*reverse;
        write(button,`${Math.abs(x)>Math.abs(y)?x<0?'←':'→':y<0?'↓':'↑'} ${kind==='camp'&&guidance?guidance.label:label} · ${Math.round(Math.hypot(point.x-me().x,point.z-me().z))} m`);
      }
    }
  }
  function rescueBriefing(){
    if(kind==='field'&&hudRoot&&world.tick===0&&world.mission&&world.mission.mode!=='training'&&!world.mission.rescue&&world.mission.mode!=='extract'&&world.status==='active'&&!deploying(world)){
      setPaused(clock,true);say('Battle ready. Check the objective, place your first orders, then Resume when ready.',{announce:true});
    }
    if(kind==='field'&&world.tick===0&&world.mission?.mode==='training'&&world.status==='active'){
      setPaused(clock,true);if(dom.lesson)dom.lesson.open=true;
      say(`Drill ready. Read the first step, then press ${firstKeyLabel('pause',keymap)} or Resume to begin.`,{announce:true});
    }
    if(kind==='field'&&world.tick===0&&(world.mission?.rescue||world.mission?.mode==='extract')&&world.status==='active'){
      setPaused(clock,true);say(`Rescue plan: protect the wounded, bind wounds or carry them, then escort everyone to the marker. Press ${firstKeyLabel('pause',keymap)} or Resume when ready.`,{announce:true});
    }
  }

  // Squads (from Chapter IV): the squad bar, Command pips, command card and order marker (squad-control.js).
  // A fight without squads (Chapters I–III, a camp) shows none of their controls.
  const alerts=createFieldAlerts({say,cue:(id,options)=>{if(stage?.sound?.cue(id,options))stage.cuesPlayed++;}});
  const squadFeedback=(text,options)=>options?.warning?alerts.refused(text):say(text,options);
  const makeSquads=()=>{
    if(world.squads)return createSquadControl({world:()=>world,dom,issue:c=>issue(c),say:squadFeedback,presenter:()=>presenter,keymap,canvas,place:(pointer,id,at)=>place(pointer,id,at)});
    for(const el of [dom.squadBar,dom.clearButton,dom.commandPips,dom.commandCard])if(el)el.hidden=true;if(dom.abilityBar)dom.abilityBar.hidden=false;return null;
  };
  let squads=null;
  // A chamber (from Chapter VII): the Curia's hours, speeches and conversations (chamber-control.js) take
  // the pointer, the keys and the HUD; the battle's controls are not shown.
  async function applyChamber(op){
    // Board commands are applied before the asynchronous save. Begin the
    // walk when the destination is legal. Do not unlock a second command.
    const h=me(),initiator=world;
    const start=op.kind==='walk'&&h&&op.unitId===h.id&&!clock.paused
      ?{id:h.id,time:performance.now(),frame:metrics.frames,x:h.x,z:h.z}:null;
    return callbacks.chamber.apply(op,()=>{
      if(world!==initiator||disposed)return;
      chamber.sync();
      if(start&&!clock.paused){
        cancelMeasurement();metrics.pending=start;
      }
    });
  }
  const makeChamber=()=>kind==='chamber'?createChamberControl({world:()=>world,dom,say,message,presenter:()=>presenter,canvas,keymap,rules:{...callbacks.chamber,apply:applyChamber},
    takeControl:id=>takeControl(id),pick:p=>pickAt(p),paused:()=>clock.paused&&!stepping(clock),announce:text=>{if(dom.announcer)dom.announcer.textContent=text;}}):null;
  let chamber=null;
  const orderReview=createOrderReview({dom,world:()=>world,paused:()=>clock.paused&&!stepping(clock),issue:command=>issue(command),say,
    opening:()=>{if(listOpen)toggleList(false);},
    replace:id=>{squads?.select({squadId:id});toggleList(true,id);},
    changed:()=>{squads?.update(true);readoutAt=-Infinity;saveResume('orders');}});
  function issue(command,at){
    const outcome=queue(command,at);
    if(!outcome.ok){
      const reason=REASONS[outcome.reason]??'That cannot be done now.';
      if(command.kind==='order')alerts.refused(reason);else say(reason,{warning:true});
    }
    else{hurryClock(clock);showPlanned();if(command.actorId===world.controlled&&SPRING_BACK.has(command.kind))stage?.springBack?.();}
    return outcome;
  }
  // While paused, a faint line shows what the controlled man will do on resume.
  function showPlanned(){
    if(!presenter)return;
    const order=clock.paused&&!stepping(clock)?[...world.queue].reverse().find(c=>c.actorId===world.controlled&&['move','attack','ability','interact','talk','loot'].includes(c.kind)):null;
    if(!order){presenter.setPlanned(null);return;}
    if(order.kind==='move'){presenter.setPlanned(routePreview(world,world.controlled,order.payload));return;}
    const id=order.payload.targetId??order.payload.objectId,target=actorById(world,id)??objectById(world,id)??(Number.isFinite(order.payload.x)?order.payload:null);
    presenter.setPlanned(target?{points:[{x:target.x,z:target.z}]}:null);
  }

  // ——— The loop: the world steps just before each frame that draws it. ———
  function beforeFrame(now){
    const dt=lastNow?now-lastNow:0;lastNow=now;metrics.frames++;if(!world||disposed)return;
    if(menuOwnsPad())gamepad.suspend();
    else if(gamepad.poll(now).connected)wakeMenuPad();
    const playingRound=stepping(clock),ticks=ended?0:advanceClock(clock,dt);interrupted=false;
    for(let i=0;i<ticks;i++){
      const start=performance.now();step(world);const cost=performance.now()-start;
      if(recorder)recorder.step(cost,world.events);
      else if(metrics.ticks.length<2400)metrics.ticks.push(cost);
      else metrics.ticks[sampleIndex++%2400]=cost;
      recording?.advanced();
      if(resumePending){resumePending=false;callbacks.onResume?.();}
      presenter?.onEvents(world.events);handleEvents(world.events);
      // An auto-pause stops the world at once: this frame's other ticks are dropped.
      if(interrupted)break;
    }
    if(playingRound&&!stepping(clock)&&!interrupted&&!ended)saveResume('round');
    const nowShown=shownKey(world);if(nowShown!==shown){shown=nowShown;stage?.sync(sceneEncounter());}
    if(metrics.pending){
      const h=me(),p=metrics.pending;
      if(!h||h.id!==p.id||performance.now()-p.time>5000)cancelMeasurement();
      else if(movementSubmitted(p,h,clockAlpha(clock))){metrics.moved=p;metrics.pending=null;}
    }
    if(ticks)showPlanned();
    if(hoverPoint&&(hoverDirty||metrics.frames%6===0))readPointer();
    if(edge&&options.edgeScroll)edgeScroll(dt);
    const hudStart=recorder?performance.now():0;
    updateHud(now);if(recorder)recorder.hud(performance.now()-hudStart);
  }
  // Edge scrolling (a setting): the pointer at the scene's edge slides the view over the ground, about the
  // scene's height a second, as a drag would (stage pan); it springs back when the soldier moves or F is pressed.
  function edgeScroll(dt){
    if(!stage?.pan)return;const px=Math.min(80,dt)/1000*canvas.getBoundingClientRect().height*.9;
    stage.pan(-edge.x*px,-edge.y*px);
  }
  function onEdge(e){
    if(e.pointerType&&e.pointerType!=='mouse'){edge=null;return;}const r=canvas.getBoundingClientRect(),m=16;
    const x=e.clientX<r.left+m?-1:e.clientX>r.right-m?1:0,y=e.clientY<r.top+m?-1:e.clientY>r.bottom-m?1:0;edge=x||y?{x,y}:null;if(edge&&options.edgeScroll)stage?.wake?.();
  }
  function resourceSample(){
    const info=stage?.renderer?.info;
    return info?{...info.memory,calls:info.render.calls,triangles:info.render.triangles,shadows:stage.shadowUpdates}:null;
  }
  function frameDone(cost,{tier='balanced',visible=true}={}){
    const active=visible&&!ended&&(!clock.paused||stepping(clock))&&!deploying(world);
    if(recorder&&stage){
      recorder.frame({tier,cost,active,controllable:visible&&!ended&&stage.revealed!==false,
        width:canvas.width,height:canvas.height,view:stage.flat?'2d':'3d',
        camera:stage.cameraView??'follow',resources:resourceSample});
    }
    if(!active){cancelMeasurement();return;}
    if(!metrics.moved)return;
    const latency=performance.now()-metrics.moved.time;
    recorder?.movement(latency);metrics.clicks.push(latency);metrics.clickFrames.push(metrics.frames-metrics.moved.frame);
    if(metrics.clicks.length>50){metrics.clicks.shift();metrics.clickFrames.shift();}metrics.moved=null;
  }
  const nameOf=id=>actorById(world,id)?.name??'Someone';
  let signalWorld=null,signalTick=-Infinity;
  function handleEvents(events){
    const report=(text,options={})=>say(text,{source:'simulation',...options});
    if(signalWorld!==world){signalWorld=world;signalTick=-Infinity;}
    const urgent=alerts.watch(world,events);
    const signal=commandSoundCue(events,world);
    const latin=latinCommandCallout(events,world);
    const activeCue=latin?.cue&&['order-testudo','order-cuneus','order-charge'].includes(latin.cue)?latin.cue:signal;
    if(!urgent&&activeCue&&world.tick-signalTick>=TIME.ticksPerSecond*1.6&&stage?.sound?.cue(activeCue,{intensity:.8})){signalTick=world.tick;stage.cuesPlayed++;}
    if(latin)presenter?.note?.(latin.squadId??latin.actorId??world.heroId,latin.latin,'#f3d48d');
    const mine=world.controlled,party=new Set([world.heroId,...world.party]);
    let pause=null;
    for(const e of events){
      const notice=fieldNotice(world,e);
      const level=noticePriority(e,world);
      if(notice&&dom.notice&&(noticeUntil<=0||level>=noticeLevel)){write(dom.noticeTitle,notice.title);write(dom.noticeBody,notice.body);dom.notice.hidden=false;noticeUntil=14000;noticeLevel=level;noticeAt=performance.now();}
      // Auto-pause: the rule decides (intents.js); the field stops the clock after this tick's news and says why last.
      if(kind==='field'&&!interrupted&&!pause)pause=autoPauseReason(world,e,options);
      if(e.kind==='hit'&&party.has(e.defenderId)&&e.defenderId===mine)report(`${nameOf(e.attackerId)} hits you: ${e.damage}${e.critical?', a critical':''}.`,{warning:true,announce:true});
      if(e.kind==='hit'&&party.has(e.defenderId)&&e.defenderId!==mine)report(`${nameOf(e.attackerId)} hits ${nameOf(e.defenderId)}: ${e.damage}.`,{warning:true,announce:true});
      if(e.kind==='hit'&&e.attackerId===mine)report(`You hit ${nameOf(e.defenderId)}: ${e.damage}${e.critical?e.ambush?', from ambush':', a critical':''}.`);
      if(e.kind==='block'&&e.attackerId===mine)report(`${nameOf(e.defenderId)} blocks your ${e.missile?'missile':'blow'}.`);
      if(e.kind==='riposte-ready'&&e.actorId===mine)report('Timed guard! Counter-riposte ready (+6 Attack, +2 damage).',{announce:true,priority:2});
      if(e.kind==='path-technique'&&e.actorId===mine)report(`${pathTechniqueFor(me()).name}${e.latin?` — “${e.latin}!”`:''}`,{announce:true,priority:2});
      if(e.kind==='weapon-swap'&&e.actorId===mine)report(`Swapped to ${ITEMS[e.weapon]?.name??e.weapon}.`,{announce:true});
      if(e.kind==='telegraph-dodged')report(`${nameOf(e.actorId)}’s ${e.name} swings wide — strike while he staggers!`,{announce:true,priority:2});
      if(e.kind==='finale-escalation'){report(e.message,{warning:true,announce:true,priority:3,ms:6500});if(stage?.sound?.cue('champion-horn',{side:'enemy',intensity:1}))stage.cuesPlayed++;}
      if(e.kind==='stuck')report('The pilum sticks in his shield: it blocks half as often now.');
      if(e.kind==='fall')report(`${nameOf(e.defenderId)} falls.`,{announce:true});
      if(e.kind==='down')report(`${nameOf(e.defenderId)} is down: bind his wounds or carry him.`,{warning:true,announce:true,priority:3,ms:6500});
      if(e.kind==='heal'&&party.has(e.actorId))report(`${nameOf(e.actorId)} binds ${e.targetId===e.actorId?'his own wounds':`${nameOf(e.targetId)}’s wounds`}: +${e.amount}.`,{announce:true});
      if(e.kind==='revealed')report(`${nameOf(e.actorId)} is revealed.`,{warning:true,announce:true});
      if(e.kind==='reinforcements')report('Enemy reinforcements arrive.',{warning:true,announce:true,priority:2});
      if(e.kind==='phase')report(`New objective: ${e.label}.`,{announce:true,priority:2});
      if(e.kind==='squad-broken'){const q=world.squads?.find(x=>x.id===e.squadId);if(q)report(`${q.name} breaks and falls back.`,{warning:q.side!=='enemy',announce:true,priority:q.side!=='enemy'?3:0,ms:6500});}
      if(e.kind==='squad-rallied'){const q=world.squads?.find(x=>x.id===e.squadId);if(q&&q.side!=='enemy')report(`${q.name} stands again.`,{announce:true});}
      if(e.kind==='squad-destroyed'){const q=world.squads?.find(x=>x.id===e.squadId);if(q)report(`${q.name} is cut down.`,{warning:q.side!=='enemy',announce:true,priority:q.side!=='enemy'?3:0,ms:6500});}
      if(e.kind==='rally')report(`Rally: ${e.squads.length} squad${e.squads.length===1?'':'s'} steadied.`,{announce:true});
      // The finale's standoffs (mission.js): an oath heard or not, a band pledged, the meeting's rounds.
      if(e.kind==='oath-heard')report(`${e.name} hears your oath: its morale falls to ${e.morale}.`,{announce:true});
      if(e.kind==='oath-unheard')report(e.name?`No rival band heard your oath: the nearest, ${e.name}, is ${e.distance} m away. Swear it within ${e.reach} m.`
        :'No rival band is left on the field to hear your oath.',{warning:true,announce:true,source:'input'});
      if(e.kind==='pledge')report(`${e.name} pledges itself to you${e.joined?' and joins your side':' and leaves the field'}.`,{announce:true});
      if(e.kind==='meeting')report(`The meeting holds: ${e.rounds} of 2 rounds.`,{announce:true});
      // The field objects (field-objects.js): what changed, as the log says it.
      if(e.kind==='field'&&e.what!=='brazier-burns'){const line=world.log.findLast?.(l=>l.tick===e.tick&&/gate|bridge|barricade|brazier|pitch|opportunit|secures/i.test(l.text));
        if(line)report(line.text,{announce:true,warning:e.what==='opportunities-closed'});}
      if(e.kind==='capability-needed')report(`The objective is held: now ${capabilityTasks(e.missing)}.`,{warning:true,announce:true,priority:2});
      if(e.kind==='work-stopped'&&e.actorId===mine)report('Your work is interrupted.',{warning:true,priority:2});
      if(e.kind==='rejected'&&e.actorId===mine)alerts.refused(REASONS[e.reason]??'That cannot be done now.');
      if(e.kind==='blocked'&&e.actorId===mine)report(REASONS[e.reason],{warning:true,source:'input'});
      if(e.kind==='war-cry')report(`${nameOf(e.actorId)} raises the war cry.${world.party.length?' The companions answer: “Roma!”':''}`);
      if(e.kind==='talk'&&e.actorId===mine)openSoon(()=>callbacks.onTalk?.(e.targetId));
      if(e.kind==='loot'&&e.actorId===mine)openSoon(()=>callbacks.onLoot?.(e.targetId));
      if(e.kind==='used-object')callbacks.onObject?.(e.objectId,e.actorId);
      if(['victory','defeat'].includes(e.kind)&&!ended){
        ended=true;interruptClock(clock);interrupted=true;arrows.clear();
        report(e.kind==='victory'?'The objective is secured.':world.mission?.reason??'You have fallen.',{announce:true,priority:4});
        const ending=world;setTimeout(()=>{if(!disposed&&world===ending)callbacks.onEnd?.(ending);},350);
      }
    }
    if(pause&&!ended)autoPause(pause);
    if(world.log.length!==logShown||world.log.length&&world.log[world.log.length-1].tick!==Number(dom.log?.firstElementChild?.dataset.tick))renderLog();
  }
  // Conversations and loot windows open after this frame; they pause the world.
  function openSoon(open){setTimeout(()=>{if(!disposed)open();},0);}
  function autoPause(reason){interruptClock(clock);interrupted=true;say(`Paused: ${reason}`,{announce:true});saveResume('pause');}
  function renderLog(){
    if(!dom.log||chamber||kind==='chamber')return;
    dom.log.replaceChildren(...[...world.log].reverse().slice(0,30).map(entry=>{
      const li=document.createElement('li'),b=document.createElement('button'),t=document.createElement('time');li.dataset.tick=entry.tick;
      b.type='button';t.textContent=clockText(entry.tick);b.append(t,document.createTextNode(entry.text));
      if(Number.isFinite(entry.x))b.onclick=()=>{stage?.focusPoint(stageTile(entry.x,entry.z));say('The view moves there. F follows your soldier again.');};
      li.append(b);return li;}));
    logShown=world.log.length;
  }

  // ——— The HUD: written only when what it shows changes. ———
  const partyIds=()=>[world.heroId,...world.party];
  function abilitiesOf(actor){
    const known=actor?.abilities??FIELD_BAR;return FIELD_ORDER.filter(id=>known.includes(id)&&!ABILITIES[id].enemyOnly);
  }
  function buildParty(){
    if(!dom.party||kind==='chamber')return;
    dom.party.replaceChildren(...partyIds().map(id=>{
      const a=actorById(world,id),b=document.createElement('button');b.type='button';b.className='rt-portrait';b.dataset.actor=id;
      b.innerHTML=`<span class="rt-portrait-name">${esc(a?.name??id)}</span><span class="bar health"><i></i></span><span class="bar stamina"><i></i></span>`+
        `<span class="rt-portrait-mark" aria-hidden="true"></span><span class="visually-hidden rt-portrait-state"></span>`;
      // His portrait takes control of him (while deploying: chooses him to place) and clears the squads chosen.
      b.addEventListener('click',()=>{if(id===world.heroId||deploying(world))squads?.clear();takeControl(id);canvas.focus({preventScroll:true});});
      return b;
    }));
  }
  function buildAbilityBar(){
    if(!dom.abilityBar||kind==='chamber')return;const list=abilitiesOf(me());barKey=list.join(',');
    const wasOpen=!!dom.abilityBar.querySelector('[data-more-actions]')?.open;
    const buttons=new Map(list.map((id,i)=>{
      const b=document.createElement('button');b.type='button';b.className='ability';b.dataset.ability=id;b.tabIndex=i===0?0:-1;
      const key=actionLabel(`ability_${i+1}`,keymap);b.setAttribute('aria-keyshortcuts',key);
      b.innerHTML=`<kbd>${esc(key)}</kbd><span>${esc(ABILITIES[id].name)}</span><small></small>`;
      b.addEventListener('click',event=>{chooseAbility(id,{touch:event.pointerType==='touch'||armed!==null});canvas.focus({preventScroll:true});});
      return [id,b];
    }));
    // The standalone arena keeps its existing three-action toolbar and styling.
    if(!hudRoot){dom.abilityBar.replaceChildren(...buttons.values());if(!list.includes(ability))ability='strike';return;}
    const {primary,more}=abilityGroups(list,missionAbilities(world)),main=document.createElement('div');main.className='rt-primary-actions';main.dataset.abilityGroup='primary';main.setAttribute('role','toolbar');main.setAttribute('aria-label','Common actions');
    main.append(...primary.map(id=>buttons.get(id)));if(main.firstElementChild)main.firstElementChild.tabIndex=0;
    dom.abilityBar.replaceChildren(main);
    if(more.length||dom.pathTechButton){
      const details=document.createElement('details'),summary=document.createElement('summary'),extra=document.createElement('div'),close=document.createElement('button');
      details.className='rt-more-actions';details.dataset.moreActions='';details.open=wasOpen;summary.textContent='More +'+more.length;summary.setAttribute('aria-label','More actions');
      extra.className='rt-extra-actions';extra.dataset.abilityGroup='more';extra.setAttribute('role','toolbar');extra.setAttribute('aria-label','More actions');
      extra.append(...more.map(id=>buttons.get(id)));
      if(extra.firstElementChild)extra.firstElementChild.tabIndex=0;
      for(const b of [dom.pathTechButton,dom.swapWeaponButton])if(b)extra.append(b);
      close.type='button';close.dataset.closeDisclosure='';close.textContent='Close actions';details.append(summary,extra,close);dom.abilityBar.append(details);
    }
    if(!list.includes(ability))ability='strike';
    revealAbility(dom.abilityBar,ability);
  }
  function abilityNote(id,a){
    const c=ABILITIES[id].cost??{};
    if(c.ammo)return `${a?.ammo?.[c.ammo]??0} ${c.ammo==='pilum'?'pila':c.ammo+'s'}`;if(c.bandage)return `${a?.bandages??0} bandages`;
    if(c.stamina)return `${c.stamina} Stamina`;return id==='carry'&&a?.carrying?'set down':'free';
  }
  function showLesson(){
    if(!dom.lesson||metrics.frames%10)return;const l=callbacks.lesson?.(world,seen)??null,key=l?`${l.step}|${l.title}|${l.body}`:'';if(key===lessonKey)return;
    lessonKey=key;dom.lesson.hidden=!l;if(!l)return;
    if(dom.firstOrder){
      dom.firstOrder.hidden=!l.firstOrder;
      if(l.firstOrder){
        dom.firstOrder.textContent=l.firstOrder.name+' · Hold (1 Command)';
        dom.firstOrder.onclick=()=>{
          if(world.tick!==0||!squads)return;
          squads.select({squadId:l.firstOrder.id});
          if(squads.selection.includes(l.firstOrder.id))squads.card(CARD.indexOf('hold'));
          dom.lesson.open=false;canvas.focus({preventScroll:true});
        };
        dom.lesson.open=true;
      }
    }
    if(dom.lessonContinue)dom.lessonContinue.hidden=!(l.id&&l.complete);
    if(dom.lessonSkip)dom.lessonSkip.hidden=!l.id||!!l.complete;
    for(const [role,text]of [['lessonStep',l.step],['lessonTitle',l.title],['lessonBody',l.body]]){const el=dom.lesson.querySelector(`[data-role="${role}"]`);if(el)el.textContent=text;}
  }
  function updateHud(now){
    if(disposed)return;orderReview.update();showLesson();refreshReadouts(now);
    if(dom.notice&&!dom.notice.hidden){noticeUntil=noticeRemaining(noticeUntil,noticeAt?now-noticeAt:0,{paused:clock.paused&&!stepping(clock),reading:noticeReading||dom.notice.contains(document.activeElement)});if(noticeUntil<=0)dom.notice.hidden=true;}
    noticeAt=now;
    if(chamber){
      // The chamber's HUD is its own (the hour, the speakers, the speeches and the coalition); Pause still stops its walks.
      const paused=clock.paused&&!stepping(clock);expireEvent(now);
      chamber.update(now);
      const chamberState=callbacks.chamber.state(),coalitionKey=chamberReadoutKey(chamberState,chamber.coalitionRevision);
      if(coalitionKey!==coalitionSummaryKey){coalitionSummaryKey=coalitionKey;const c=compactChamberReadout(chamberState,chamber.coalition);
        write(dom.voteSummary,c.votes);write(dom.voteProjection,c.projection);write(dom.voteEstimate,c.estimate);write(dom.deadlineBadge,c.deadline);}
      if(dom.pauseButton){
        write(dom.pauseButton,paused?'Resume':'Pause');
        if(dom.pauseButton.getAttribute?.('aria-pressed')!==String(paused))dom.pauseButton.setAttribute('aria-pressed',String(paused));
      }
      if(dom.pausedBand&&dom.pausedBand.hidden===paused)dom.pausedBand.hidden=!paused;if(listOpen&&metrics.frames%30===0)renderList();return;
    }
    const h=me(),paused=clock.paused&&!stepping(clock),round=roundOf(world),progress=world.tick%TIME.roundTicks/TIME.roundTicks;
    // The clock advances at 20 Hz. Between ticks preserve immediate order,
    // target and pause feedback without rebuilding team and ability lists.
    const stamp=[world.controlled,keyTarget,armed,ability,ranges,force,clock.speed,clock.slow,world.queue.length,world.status,world.command?.left,listOpen].join('|');
    if(hudKey&&hudTick===world.tick&&hudPaused===paused&&stamp===hudStamp){
      expireEvent(now);squads?.update();showThreat();
      if(listOpen&&metrics.frames%10===0)renderList();
      return;
    }
    hudTick=world.tick;hudPaused=paused;hudStamp=stamp;
    hudRoot?.toggleAttribute('data-command-pause',paused&&kind==='field');
    const intel=kind==='field'?commandPauseIntel(world):null;
    if(dom.fieldIntelligence&&intel){
      const detail=intel.doctrine??'';
      write(dom.fieldIntelligence,detail);dom.fieldIntelligence.hidden=!detail;
    }
    if(dom.volleyReport){
      const v=intel?.volley;dom.volleyReport.hidden=!v;
      if(v){
        write(dom.volleyMessage,v.message);write(dom.volleyCover,v.coverText);write(dom.volleyFeint,v.feintText);
        dom.volleyFeint.disabled=!v.feint||!world.command.left;
      }
    }
    if(dom.commandPauseBanner){
      const html=world.peaceful||ended?'':commandPauseMarkup(intel,{paused});
      if(dom.commandPauseBanner.innerHTML!==html)dom.commandPauseBanner.innerHTML=html;
      dom.commandPauseBanner.hidden=!html;
    }
    if(dom.pathTechButton){
      const show=kind==='field'&&!world.peaceful&&h?.id===world.heroId&&!!intel?.pathTech;
      dom.pathTechButton.hidden=!show;
      if(show){
        const label=intel.pathTech.name;
        if(dom.pathTechButton.textContent!==label)dom.pathTechButton.textContent=label;
        dom.pathTechButton.classList.toggle('unavailable',!intel.pathTechReady);
        dom.pathTechButton.title=intel.pathTechReady?`${intel.pathTech.name} (${intel.pathTech.latin}): ${intel.pathTech.summary}`:(REASONS[intel.pathTechReason]??intel.pathTech.summary);
      }
    }
    if(dom.swapWeaponButton){
      const show=kind==='field'&&!world.peaceful&&!!h?.reserveWeapon;
      dom.swapWeaponButton.hidden=!show;
      if(show){
        const label=`Swap: ${ITEMS[h.reserveWeapon]?.name??h.reserveWeapon}`;
        if(dom.swapWeaponButton.textContent!==label)dom.swapWeaponButton.textContent=label;
        dom.swapWeaponButton.disabled=!intel?.canSwapWeapon;
      }
    }
    if(abilitiesOf(h).join(',')!==barKey)buildAbilityBar();
    if(dom.pathTechButton){
      const extra=dom.pathTechButton.closest('details');
      if(extra){
        const n=extra.querySelectorAll('.rt-extra-actions button:not([hidden])').length;
        if(extra.hidden!==!n)extra.hidden=!n;
        write(extra.querySelector('summary'),'More +'+n);
      }
    }
    const bar=abilitiesOf(h),abilityState=bar.map(id=>{const target=ABILITIES[id].target==='self'?{}:keyTarget?{actorId:keyTarget}:null;
      return `${id}:${target?validate(world,world.controlled,id,target)??'ok':ABILITIES[id].cost?.ammo&&!(h?.ammo?.[ABILITIES[id].cost.ammo]>0)?'NO_AMMO':'ok'}`;}).join(',');
    const team=partyIds().map(id=>{const a=actorById(world,id);return a?`${a.hp}/${a.stamina}/${a.drawn}/${a.down}/${a.alive}/${a.carrying}`:'';}).join(';');
    // The finale's oath (release 12): which band would hear a Rally sworn now, for the Rally button.
    const oath=world.controlled===world.heroId?oathForecast(world):null;
    const key=[team,world.controlled,h?.walkMode,h?.ammo?.pilum,h?.bandages,paused,clock.slow,clock.speed,round,Math.floor(progress*50),world.status,ability,
      armed,force,ranges,keyTarget,abilityState,world.mission?.phase,world.mission?.heldTicks>>4,oath?`${oath.heard}:${oath.squadId}:${oath.distance}`:''].join('|');
    expireEvent(now);
    if(listOpen&&metrics.frames%10===0)renderList();
    squads?.update();showThreat();
    if(key===hudKey)return;hudKey=key;callbacks.onHud?.(world);if(listOpen)renderList();
    if(partyIds().join(',')!==partyKey){partyKey=partyIds().join(',');buildParty();}
    for(const b of dom.party?.children??[]){
      const a=actorById(world,b.dataset.actor);if(!a)continue;
      b.querySelector('.health i').style.inlineSize=`${a.hp/a.maxHp*100}%`;b.querySelector('.stamina i').style.inlineSize=`${a.stamina/a.maxStamina*100}%`;
      b.classList.toggle('hurt',a.alive&&!a.down&&a.hp<a.maxHp*.25);b.classList.toggle('down',!a.alive||a.down);b.classList.toggle('drawn',!!a.drawn);
      b.classList.toggle('controlled',a.id===world.controlled);b.setAttribute('aria-pressed',String(a.id===world.controlled));
      b.title=`${a.name}: ${a.hp} of ${a.maxHp} Health, ${a.stamina} of ${a.maxStamina} Stamina${a.down?'; down':''}${a.drawn?'; weapon drawn':''}.`;
      b.querySelector('.rt-portrait-state').textContent=b.title;
    }
    if(h){
      dom.swordsButton?.setAttribute('aria-pressed',String(h.drawn));dom.walkButton?.setAttribute('aria-pressed',String(h.walkMode));
      if(hudRoot)write(dom.swordsButton,h.drawn?'Sheathe weapon':'Draw weapon');
      if(dom.healthText)dom.healthText.textContent=`${h.hp} / ${h.maxHp}`;
    }
    if(dom.pauseButton){
        write(dom.pauseButton,paused?'Resume':'Pause');
        if(dom.pauseButton.getAttribute?.('aria-pressed')!==String(paused))dom.pauseButton.setAttribute('aria-pressed',String(paused));
      }
    dom.slowButton?.setAttribute('aria-pressed',String(clock.slow));if(dom.stepButton)dom.stepButton.disabled=!paused||world.status!=='active';
    if(dom.speedState)dom.speedState.hidden=!clock.slow;
    if(dom.pausedBand&&dom.pausedBand.hidden===paused)dom.pausedBand.hidden=!paused;if(dom.roundLabel)dom.roundLabel.textContent=kind==='camp'?'Camp':`Round ${round}`;
    if(dom.clockTime)dom.clockTime.textContent=clockText(world.tick);dom.clockRing?.setAttribute('stroke-dasharray',`${Math.round(progress*100)} 100`);
    if(dom.currentAbility)dom.currentAbility.textContent=ABILITIES[ability]?.name??'Strike';dom.forceButton?.setAttribute('aria-pressed',String(force));
    dom.rangesButton?.setAttribute('aria-pressed',String(ranges));
    const states=Object.fromEntries(abilityState.split(',').filter(Boolean).map(s=>s.split(':')));
    for(const b of dom.abilityBar?.querySelectorAll('[data-ability]')??[]){
      const id=b.dataset.ability,state=states[id];b.setAttribute('aria-pressed',String(id===ability));b.classList.toggle('armed',id===armed);
      const off=state&&state!=='ok'&&state!=='NO_TARGET',sworn=id==='rally'?oath:null;b.classList.toggle('unavailable',off);b.classList.toggle('in-reach',!!sworn?.heard);
      b.title=off?REASONS[state]:missionAbilityHint(world,id,sworn);b.querySelector('small').textContent=sworn?oathNote(sworn):abilityNote(id,h);
    }
  }

  // ——— The Command list: every action as lists, with Use (guide "Command list"). ———
  function renderList(){
    if(!listOpen||!dom.listOptions||disposed)return;
    if(dom.listWarnings){
      const detail=kind==='field'?tacticalWarnings(tacticalGround(world)):'';
      if(dom.listWarnings.textContent!==detail)dom.listWarnings.textContent=detail;
      dom.listWarnings.hidden=!detail;
    }
    // Who acts: the party, and (from Chapter IV) each squad, whose orders the soldier gives.
    const party=chamber?chamber.speakers():partyIds().map(id=>actorById(world,id)).filter(a=>a?.alive&&!a.down),bands=chamber?[]:commandSquads(world);
    if(!party.some(a=>a.id===listActor)&&!bands.some(q=>q.id===listActor))listActor=world.controlled;
    const band=bands.find(q=>q.id===listActor);
    const available=chamber?chamber.options(listActor).sort((a,b)=>Number(b.group==='Talk')-Number(a.group==='Talk')):band?squadOrderOptions(world,{squadId:band.id}):fieldTaskOptions(world,commandOptions(world,{actorId:listActor})),
      options=listFilter?available.filter(o=>`${o.group} ${o.label} ${o.detail??''}`.toLowerCase().includes(listFilter)):available,
      key=`${listActor}|${bands.map(q=>q.id).join(',')}|${options.map(o=>`${o.group}:${o.label}:${o.reason??''}`).join('|')}`;
    if(key===listKey){
      // Same choices: only the distances and forecasts change, in place.
      dom.listOptions.querySelectorAll('[data-option]').forEach(row=>{const o=options[Number(row.dataset.option)],d=row.querySelector('small'),detail=o?.reason?o.message:o?.detail;if(o&&d&&d.textContent!==detail)d.textContent=detail;});
      return;
    }
    listKey=key;const focused=document.activeElement?.closest?.('[data-option]')?.querySelector('span')?.textContent??null;
    if(dom.listActors)dom.listActors.replaceChildren(...[...party,...bands].map(a=>{
      const label=document.createElement('label'),input=document.createElement('input');input.type='radio';input.name='rt-list-actor';input.value=a.id;
      input.checked=a.id===listActor;input.addEventListener('change',()=>{listActor=a.id;listKey='';renderList();});
      label.append(input,document.createTextNode(` ${a.name}${a.id===world.controlled?' (controlled)':a.members?' (squad)':''}`));return label;}));
    const groups=[...new Set(options.map(o=>o.group))];
    dom.listOptions.replaceChildren(...groups.map(group=>{
      const section=document.createElement('section'),h=document.createElement('h3'),ul=document.createElement('ul');h.textContent=group;ul.className='rt-list';
      for(const [i,o]of options.entries()){
        if(o.group!==group)continue;
        const li=document.createElement('li'),text=document.createElement('span'),detail=document.createElement('small'),use=document.createElement('button');
        li.dataset.option=i;text.textContent=o.label;detail.textContent=o.reason?o.message:o.detail;use.type='button';use.textContent='Use';use.setAttribute('aria-label',`Use: ${o.label}`);use.disabled=!o.command;
        if(o.command)use.addEventListener('click',()=>useOption(o));else use.title=o.message;
        li.append(text,detail,use);ul.append(li);
      }
      section.append(h,ul);return section;
    }));
    if(focused){const row=[...dom.listOptions.querySelectorAll('[data-option]')].find(r=>r.querySelector('span')?.textContent===focused);row?.querySelector('button:not(:disabled)')?.focus({preventScroll:true});}
  }
  function useOption(o){
    if(chamber){
      if(o.command.kind==='talk')toggleList(false);
      if(chamber.use(o.command))listKey='';
      return;
    }
    if(o.command.kind==='control'){takeControl(o.command.actorId);return;}
    const outcome=issue(o.command);if(outcome.ok){say(`${o.label}.`,{announce:true});listKey='';renderList();}
  }
  function toggleList(open=!listOpen,actorId=world.controlled){
    listOpen=open;if(dom.commandList)dom.commandList.hidden=!open;dom.listButton?.setAttribute('aria-pressed',String(open));listKey='';
    if(open){orderReview.close({focus:false});listActor=actorId;renderList();dom.listOptions?.querySelector('button:not(:disabled)')?.focus({preventScroll:true});}
    else dom.listButton?.focus({preventScroll:true});
  }

  // ——— Pointer: what is under it, and what a click there does. ———
  function pickAt(p){
    if(!p||!stage)return null;const r=stage.pickPoint(p),pick={};
    if(r.unitId)pick.actorId=r.unitId;if(r.ground)Object.assign(pick,simPoint(world,r.ground));
    // A squad is drawn as one figure and its crowd: the click finds the man of it nearest the point.
    if(pick.actorId&&world.squads?.some(q=>q.id===pick.actorId)&&Number.isFinite(pick.x)){
      const q=world.squads.find(x=>x.id===pick.actorId),men=q.members.map(id=>actorById(world,id)).filter(a=>a?.alive);
      const m=men.sort((a,b)=>Math.hypot(a.x-pick.x,a.z-pick.z)-Math.hypot(b.x-pick.x,b.z-pick.z))[0];if(m)pick.actorId=m.id;
    }
    if(!pick.actorId&&Number.isFinite(pick.x)){
      const man=world.squads?world.actors.filter(a=>a.squadId&&a.alive&&Math.hypot(a.x-pick.x,a.z-pick.z)<=.9).sort((a,b)=>Math.hypot(a.x-pick.x,a.z-pick.z)-Math.hypot(b.x-pick.x,b.z-pick.z))[0]:null;
      if(man){pick.actorId=man.id;return pick;}
      const object=(world.objects??[]).find(o=>!o.hidden&&Math.hypot(o.x-pick.x,o.z-pick.z)<=1.4);if(object)pick.objectId=object.id;
      const body=world.actors.filter(a=>!a.alive&&a.loot?.length&&Math.hypot(a.x-pick.x,a.z-pick.z)<=1.2)[0];if(body&&!object)pick.actorId=body.id;
    }
    return pick;
  }
  function intentAt(p,button,abilityId=ability){
    const pick=pickAt(p);if(!pick)return null;
    return pointerIntent(world,{pick,button,shift:!!p.shift||force,abilityId:button==='right'?abilityId:'strike',drawKey:firstKeyLabel('combat_toggle',keymap)});
  }
  function hover(p){hoverPoint=p;hoverDirty=true;if(!p){canvas.dataset.cursor='walk';presenter?.setRoute(null);hoverEnemy=null;chamber?.hover(null);}}
  // The enemy whose threat is hatched: the one pointed at, else the one targeted (T, or locked).
  let hoverEnemy=null,intentionsShown=false,threatKey='';
  function showThreat(){
    if(chamber)return;
    const h=me(),focus=hoverEnemy??keyTarget??h?.lock??null,foe=focus?actorById(world,focus):null;
    const area=(ranges||intentionsShown)&&foe&&foe.side==='enemy'&&foe.alive&&!foe.down&&!foe.hidden&&kind!=='camp'?threatArea(world,foe.id):null;
    const key=area?`${area.squadId??foe.id}:${Math.round(area.x)}:${Math.round(area.z)}:${Math.round(area.radius)}`:'';
    if(key!==threatKey){threatKey=key;presenter?.setThreat?.(area);}
    if(intentionsShown&&!clock.paused){intentionsShown=false;presenter?.setIntentions?.(null);}
  }
  function readPointer(){
    const pointerMoved=hoverDirty;hoverDirty=false;const p=hoverPoint;if(!p||!world||!stage)return;
    if(chamber){chamber.hover(pickAt(p),{refresh:!pointerMoved});return;}
    // Deploying: a click places what is chosen, if the ground is in the zone.
    if(deploying(world)){
      const pick=pickAt(p),who=squads?.selection[0]??world.controlled,name=world.squads?.find(q=>q.id===who)?.name??actorById(world,who)?.name??'him';
      const friend=pick&&squads?friendlyStandard(world,pick):null,reason=pick&&Number.isFinite(pick.x)?deploymentProblem(world,{id:who,x:pick.x,z:pick.z}):'NO_TARGET';
      canvas.dataset.cursor=friend?'use':reason?'blocked':'walk';message(friend?'Click: choose this squad to place.':reason?REASONS[reason]:`Click: place ${name} here.`,!friend&&!!reason);
      presenter?.setRoute(null);return;
    }
    if(squads?.active){const it=squads.intent(pickAt(p));if(it){canvas.dataset.cursor=it.cursor;message(`Right-click: ${it.message}`,!!it.reason);presenter?.setRoute(null);return;}}
    // Pointing at an enemy hatches the ground he could strike within the next round.
    const under=pickAt(p),foe=under?.actorId?actorById(world,under.actorId):null;hoverEnemy=foe&&foe.side==='enemy'&&foe.alive&&!foe.down&&!foe.hidden?foe.id:null;
    const it=intentAt(p,armed?'right':'left',armed??ability);if(!it)return;
    let text=it.message||' ';if(!armed&&ability!=='strike'){const right=intentAt(p,'right',ability);if(right?.message)text+=` · Right-click: ${right.message}`;}
    canvas.dataset.cursor=it.cursor;message(text,!!it.reason&&it.cursor!=='walk');presenter?.setRoute(it.command?.kind==='move'?it.route:null);
  }
  // ——— Deployment (from Chapter VII): the clock waits; one thing is placed at a time. ———
  // What is placed: the chosen standard, else the soldier or companion controlled.
  function place(pointer,id=null,at=null){
    const p=at??(pointer?pickAt(pointer):null);if(!p||!Number.isFinite(p.x))return false;
    const who=id??squads?.selection[0]??world.controlled,r=deploy(world,{id:who,x:p.x,z:p.z});
    const name=world.squads?.find(q=>q.id===who)?.name??actorById(world,who)?.name??'He';
    if(r.ok){recorder?.order();recording?.accepted({kind:'place',id:who,x:p.x,z:p.z});say(`${name} stands there.`,{announce:true});stage?.sync(sceneEncounter());hudKey='';}else say(REASONS[r.reason]??'Not there.',{warning:true});
    return r.ok;
  }
  // When the first press was made (null: not armed). A page loaded under five seconds ago is no confirmation.
  let advanceArmed=null;
  function showDeployment(){
    const on=deploying(world);if(dom.deployBar)dom.deployBar.hidden=!on;presenter?.setDeployment?.(on?world.deployment.zone:null);
    const root=canvas.closest('.rt-field');if(root)root.dataset.deploying=String(on);
    if(on&&!clock.paused)setPaused(clock,true);
  }
  function disarmAdvance(){advanceArmed=null;if(dom.advanceButton){delete dom.advanceButton.dataset.confirm;dom.advanceButton.textContent='Sound the advance';}}
  // Sound the advance once it is confirmed (a second press within five seconds).
  function advance(){
    if(!deploying(world))return;const now=performance.now();
    if(world.mission?.required?.includes('deploy')&&!world.used.includes('deploy')){
      disarmAdvance();say('Place your soldier, a companion or a squad inside the deployment zone first.',{warning:true,announce:true});return;
    }
    if(advanceArmed===null||now-advanceArmed>5000){advanceArmed=now;if(dom.advanceButton){dom.advanceButton.dataset.confirm='true';dom.advanceButton.textContent='Confirm: sound the advance';}
      say('Press again to sound the advance and start the battle.',{announce:true});return;}
    disarmAdvance();
    if(soundTheAdvance(world).ok){
      recorder?.order();recording?.accepted({kind:'advance'});
      // Deployment commits outside step(); its signal would otherwise be
      // cleared before handleEvents sees the next tick's events.
      if(stage?.sound?.cue('order-advance',{intensity:.8})){signalWorld=world;signalTick=world.tick;stage.cuesPlayed++;}
      showDeployment();setPaused(clock,false);resumePending=true;say('The advance sounds. The battle begins.',{announce:true});squads?.clear();hoverDirty=true;}
  }
  function press(p){
    stage?.sound?.unlock();if(document.activeElement!==canvas)canvas.focus({preventScroll:true});if(!world||world.status!=='active')return;
    if(squads?.planning){const pick=pickAt(p);if(pick)squads.setMarker(pick);return;}
    if(chamber){chamber.press(pickAt(p),{button:p.button,touch:!!p.touch});if(p.button==='left')stage?.springBack?.();hover(p);return;}
    if(deploying(world)){
      const pick=pickAt(p);if(!pick)return;
      if(squads?.pickStandard(pick,{touch:!!p.touch}))return;
      place(null,null,pick);return;
    }
    // Squads: a click on one of our men selects his squad (never attacks); with squads selected the right button (a tap) orders them.
    if(squads){
      const pick=pickAt(p);
      if(pick&&squads.pickStandard(pick,{shift:!!p.shift,touch:!!p.touch})){armed=null;force=false;hover(p);return;}
      if(pick&&squads.active&&(p.button==='right'||p.touch)){squads.order(pick);hover(p);readPointer();return;}
    }
    const button=p.touch&&armed?'right':p.button,it=intentAt(p,button,armed??ability);if(!it)return;
    if(it.command){
      const outcome=issue(it.command,p.time??performance.now());
      if(outcome.ok&&it.command.kind==='move')pressMove=true;
      if(outcome.ok&&button==='right'&&ABILITIES[armed??ability])say(`${ABILITIES[armed??ability].name}.`);
    }else if(it.message)say(it.message,{warning:!!it.reason});
    armed=null;force=false;hover(p);readPointer();
  }
  function hold(p){
    if(chamber||!pressMove||options.holdToMove===false||!world)return;const pick=pickAt(p);
    if(pick&&Number.isFinite(pick.x)&&!pick.actorId&&!pick.objectId)queue({actorId:world.controlled,kind:'move',payload:{x:pick.x,z:pick.z}});
  }
  // The ability buttons and number keys follow one rule (intents.js abilityKey).
  function chooseAbility(id,{touch=false}={}){
    revealAbility(dom.abilityBar,id);
    if(ABILITIES[id]?.target==='self'){pressAbility(id);return;}
    if(touch){
      // Touch: a tap arms the ability for the next tap on the scene; tapping it again uses it on yourself.
      if(armed===id){armed=null;pressAbility(id,{again:true,target:null});return;}armed=id;ability=id;say(`${ABILITIES[id].name}: tap the target.`);return;
    }
    pressAbility(id);
  }
  function pressAbility(id,{again=false,target=keyTarget,pointer=null}={}){
    revealAbility(dom.abilityBar,id);
    const r=abilityKey(world,{abilityId:id,current:again?id:ability,keyTarget:target,pointer,quickCast:!!pointer});ability=r.current;
    if(r.command){issue(r.command);if(ABILITIES[id]?.target==='self'){ability='strike';armed=null;}}else say(r.message,{warning:r.warning});
  }

  // ——— The party: a portrait, [ ] or Home takes direct control; the man left
  // behind resumes his standing orders. ———
  function takeControl(id){
    const a=actorById(world,id);if(!a||!commandable(world,a))return;
    if(a.down||!a.alive){say(`${a.name} is down.`,{warning:true});return;}
    if(chamber&&!chamber.canControl(id)){say(`${a.name} has withdrawn: at 0 Resolve he cannot speak, but his vote still counts.`,{warning:true});return;}
    squads?.clear();keyTarget=null;targetState='';armed=null;ability='strike';readoutAt=-Infinity;
    if(id===world.controlled){refreshReadouts(performance.now());follow();say(`${a.name}. The view follows him.`);return;}
    const outcome=queue({actorId:id,kind:'control'});
    if(outcome.ok){hurryClock(clock);step0(()=>{follow();buildAbilityBar();});say(`You control ${a.name}.`,{announce:true});}
  }
  // Run a callback once the queued command has been applied.
  function step0(fn){const at=world.tick;const check=()=>{if(disposed)return;if(world.tick>at||clock.paused){fn();return;}requestAnimationFrame(check);};check();}
  function cycleParty(dir){
    const list=partyIds().filter(id=>{const a=actorById(world,id);return a?.alive&&!a.down;});if(!list.length)return;
    const i=list.indexOf(world.controlled);takeControl(list[(i+dir+list.length)%list.length]);
  }

  // ——— Keys (bound by physical key; only while the scene has focus). ———
  function arrowMove(){
    const h=me();if(!h?.alive||!arrows.size)return;stage?.springBack?.();
    const yaw=stage?.orbit.yaw??0,fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);let dx=0,dz=0;
    for(const a of arrows){const [sx,sy]=ARROWS[a];dx+=rx*sx-fx*sy;dz+=rz*sx-fz*sy;}
    const d=Math.hypot(dx,dz);if(d<1e-6)return;
    queue({actorId:world.controlled,kind:'move',payload:{x:h.x+dx/d*1.6,z:h.z+dz/d*1.6}});
  }
  function announceStop(){
    const h=me();if(!h)return;
    const near=[...world.actors.filter(a=>a.alive&&a!==h&&!a.hidden),...(world.objects??[]).filter(o=>!o.hidden)].map(a=>({a,d:Math.hypot(a.x-h.x,a.z-h.z)})).sort((p,q)=>p.d-q.d)[0];
    if(dom.announcer)dom.announcer.textContent=`Stopped${near?`, ${Math.round(near.d)} metres from ${near.a.name}`:''}.`;
  }
  function actOnTarget(forced){
    if(!forced&&ability!=='strike'){pressAbility(ability,{again:true});return;}
    if(!keyTarget){say(`Choose a target first (${firstKeyLabel('target_next_enemy',keymap)}).`);return;}
    const object=objectById(world,keyTarget),t=actorById(world,keyTarget),h=me();
    if(object){issue({actorId:world.controlled,kind:'interact',payload:{objectId:object.id}});return;}
    if(!t){keyTarget=null;targetState='';readoutAt=-Infinity;refreshReadouts(performance.now());return;}
    if(!t.alive){issue({actorId:world.controlled,kind:'loot',payload:{targetId:t.id}});return;}
    if(!forced&&liftable(t)&&t.side!=='enemy'){issue({actorId:world.controlled,kind:'ability',payload:{abilityId:'carry',targetId:t.id}});return;}
    if(!forced&&t.side!=='enemy'&&t.talk&&!h?.drawn){issue({actorId:world.controlled,kind:'talk',payload:{targetId:t.id}});return;}
    issue({actorId:world.controlled,kind:'attack',payload:{targetId:t.id,...(forced?{forced:true}:{})}});
  }
  function act(action){
    const h=me();
    // Escape closes what is open on the bar first: a message opened whole (More), then Target details. Only then the
    // chamber's conversation, a choice, the target, the list or the Menu.
    if(squads?.planning&&action==='cancel_or_menu'){squads.closePlan(true);return true;}
    if(squads?.active&&squads.marking&&(action==='party_prev'||action==='party_next')){squads.turn(action==='party_prev'?-1:1);return true;}
    if(action==='cancel_or_menu'&&eventOpen){openEvent(false);return true;}
    if(action==='cancel_or_menu'&&dom.targetDetails?.open){dom.targetDetails.open=false;return true;}
    // A speaker stepping on the chamber's floor springs the view back to him, as the field's soldier does.
    if(chamber&&chamber.act(action)){if(ARROWS[action])stage?.springBack?.();return true;}
    if(action.startsWith('select_squad_')){if(squads)squads.select({index:Number(action.slice(13))-1});else say('No squads in this fight.');return true;}
    // While deploying the arrows move the marker and Enter places what is chosen there.
    if(squads&&deploying(world)&&ARROWS[action]){const [sx,sy]=ARROWS[action],yaw=stage?.orbit.yaw??0,fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
      squads.moveMarker((rx*sx-fx*sy)*2,(rz*sx-fz*sy)*2);return true;}
    if(squads&&deploying(world)&&action==='act_on_target'){if(!squads.sendMarker())say('Move the marker with the arrow keys first.');return true;}
    // While squads are selected the arrows move the order marker, 1–9 are the command card (8 and 9 the horse's) and 0 does nothing.
    if(squads?.active&&ARROWS[action]){const [sx,sy]=ARROWS[action],yaw=stage?.orbit.yaw??0,fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
      squads.moveMarker((rx*sx-fx*sy)*2,(rz*sx-fz*sy)*2);return true;}
    if(squads?.active&&/^ability_\d+$/.test(action)){const n=Number(action.slice(8));if(n<=CARD.length)squads.card(n-1);else say(`The command card has ${CARD.length} orders: 1 to ${CARD.length}. Clear the selection (Esc) for your abilities.`);return true;}
    if(squads?.active&&action==='act_on_target'){squads.sendMarker(keyTarget);return true;}
    if(ARROWS[action]){arrows.add(action);arrowMove();return true;}
    if(/^ability_\d+$/.test(action)){
      const id=abilitiesOf(h)[Number(action.slice(8))-1];if(!id){say('No ability in that place.');return true;}
      if(options.quickCast&&hoverPoint&&id!=='strike'){const pick=pickAt(hoverPoint);if(pick){pressAbility(id,{pointer:pick});return true;}}
      chooseAbility(id);return true;
    }
    switch(action){
      case 'pause':togglePause();return true;
      case 'slow_time':if(kind==='camp')return true;setSlow(clock,!clock.slow);if(clock.slow)seen.slowed=true;say(clock.slow?'Slow time: half speed.':'Normal time.');return true;
      case 'step_round':if(kind==='camp')return true;if(deploying(world)){say(REASONS.DEPLOYING,{warning:true});return true;}if(clock.paused&&!stepping(clock)){pausedFor=null;stepRound(clock);resumePending=true;say('Playing one round…');}else say(`Pause first (${firstKeyLabel('pause',keymap)}) to play one round.`);return true;
      case 'combat_toggle':if(h)issue({actorId:h.id,kind:'setDrawn',payload:{drawn:!pendingDrawn()}});return true;
      case 'walk_toggle':if(h){issue({actorId:h.id,kind:'setWalk',payload:{walk:!h.walkMode}});say(!h.walkMode?`Walking everywhere (${firstKeyLabel('walk_toggle',keymap)}).`:'Running again on far clicks.');}return true;
      case 'target_next_enemy':case 'target_next_friend':{
        keyTarget=nextTarget(world,{current:keyTarget,friends:action==='target_next_friend'});
        if(!keyTarget){targetState='';say('No one to choose.');return true;}
        refreshReadouts(performance.now(),{announceTarget:true});return true;
      }
      case 'act_on_target':case 'force_attack_target':actOnTarget(action==='force_attack_target');return true;
      case 'interact_nearest':{const it=nearestUse(world);if(it?.command)issue(it.command);else say(it?.message||'Nothing to use within 3 metres.');return true;}
      // Esc clears one layer at a time: what is armed, the target, the squads selected; then the Menu.
      case 'cancel_or_menu':
        if(orderReview.open){orderReview.close();}else if(armed||force){armed=null;force=false;say('Cancelled.');}else if(keyTarget){keyTarget=null;targetState='';say('Target cleared.');}else if(listOpen){toggleList(false);canvas.focus({preventScroll:true});}else if(squads?.clear()){}else callbacks.onMenu?.();return true;
      case 'camera_follow':follow();say('Following your soldier.');return true;
      // Z: the whole field, and back to the soldier.
      case 'camera_overview':if(stage?.cameraView==='overview'){follow();say('Following your soldier.');}else if(stage){stage.home();stage.wake?.();say(`The whole field. ${firstKeyLabel('camera_overview',keymap)} or ${firstKeyLabel('camera_follow',keymap)} follows your soldier again.`);}return true;
      // H is held: the view looks toward the horizon until it is let go (onKeyUp).
      case 'camera_horizon':glance(true);return true;
      case 'see_through':seeThrough();return true;
      case 'zoom_in':stage?.zoom(-2);return true;case 'zoom_out':stage?.zoom(2);return true;
      case 'show_ranges':ranges=!ranges;presenter?.setRanges(ranges);return true;
      // U: labels everything usable; while paused, each visible enemy's intention too (intel.js).
      case 'show_usable':document.body.classList.add('labels-full');
        // In a chamber: where each rival means to walk next, and whom he means to speak to.
        if(chamber){intentionsShown=true;presenter?.setIntentions?.(chamber.rivalArrows());}
        else if(clock.paused&&kind!=='camp'){intentionsShown=true;presenter?.setIntentions?.(intentions(world));}return true;
      case 'war_cry':if(h)issue({actorId:h.id,kind:'warCry'});return true;
      case 'quick_save':callbacks.onQuickSave?.(world);return true;
      case 'party_prev':cycleParty(-1);return true;case 'party_next':cycleParty(1);return true;
      case 'control_hero':takeControl(world.heroId);return true;
      case 'help':callbacks.onPanel?.('help');return true;
      case 'ability_bar':
        if(squads?.active&&!deploying(world))dom.commandCard?.querySelector('button')?.focus({preventScroll:true});
        else if(kind==='chamber')speeches(true,true);
        else revealAbility(dom.abilityBar,ability,{focus:true});return true;
      default:
        if(action.startsWith('panel_')||action==='map_overlay'){callbacks.onPanel?.(action.replace('panel_',''));return true;}
        return false;
    }
  }
  function pendingDrawn(){const queued=[...world.queue].reverse().find(c=>c.kind==='setDrawn');return queued?queued.payload.drawn:!!me()?.drawn;}
  function togglePause(){
    if(ended)return;
    // P does nothing until the advance is sounded.
    if(deploying(world)){say(REASONS.DEPLOYING,{warning:true});return;}
    // The player's choice stands: a key can arrive before a closed panel's close event is handled, and that
    // event must not then resume a pause the player chose (nor cut short a round played with N).
    if(squads?.planning)squads.closePlan();
    pausedFor=null;
    const pause=!clock.paused||stepping(clock);setPaused(clock,pause);say(pause?'Paused.':'Resumed.',{announce:true,keep:false});showPlanned();
    if(pause){seen.paused=true;saveResume('pause');}else resumePending=true;
  }
  function saveResume(reason){if(world.status==='active')callbacks.onSave?.(world,reason);}
  function follow(){
    glancing=false;followRealtimeCamera(stage,me(),kind);
  }
  // The held glance at the horizon (3D): on while H is down; off when it is let go, the scene loses the keys,
  // the page is hidden or a panel opens. The view it left comes back as it was.
  function glance(on){
    if(!stage||on===glancing)return;
    if(!on){glancing=false;stage.glance?.(false);return;}
    if(stage.flat){say('The horizon is a 3D view.');return;}
    if(stage.glance?.(true)){glancing=true;say(`Looking toward the horizon while ${firstKeyLabel('camera_horizon',keymap)} is held.`);}
  }
  // See-through (X, 3D): walls and roofs between the soldier and the camera fade, until X again.
  function seeThrough(){
    if(!stage)return;if(stage.flat){say('The 2D view shows the ground from above: there is nothing to see through.');return;}
    seeThroughOn=!seeThroughOn;stage.seeThrough=seeThroughOn;stage.wake?.();
    dom.cutawayButton?.setAttribute('aria-pressed',String(seeThroughOn));
    say(seeThroughOn?'See-through: walls and roofs between you and the camera fade.':'Walls and roofs stand again.',{announce:true});
  }
  // A chamber opens on the whole floor (F follows the speaker); a field follows the soldier.
  function firstView(){if(kind!=='chamber'){follow();return;}if(!stage)return;stage.selected=world.controlled;stage.home();stage.wake?.();}
  function onKey(e){
    gamepad.notifyKeyboardOrMouse();
    // While placing a line, arrows belong to the marker even when a
    // rotation button has focus. Enter and Space still press that button.
    if(squads?.planning&&dom.orderPlan?.contains(e.target)&&e.key.startsWith('Arrow')&&
        !e.defaultPrevented&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!document.querySelector('dialog[open],[aria-modal="true"]')){
      const move=actionFor(e,keymap);
      if(ARROWS[move]){e.preventDefault();act(move);return;}
    }
    if(!fieldShortcutAllowed(e,{canvas,root:canvas.closest('.rt-field'),modalOpen:!!document.querySelector('dialog[open],[aria-modal="true"]')}))return;
    // A held arrow walks a soldier on; in a chamber each press is one step to the next place.
    learnKey(e);if(e.repeat&&(!e.key.startsWith('Arrow')||chamber))return;const action=actionFor(e,keymap);if(!action||!world||!stage)return;
    if(act(action))e.preventDefault();
  }
  function onKeyUp(e){
    const action=actionFor(e,keymap);
    // Releasing an arrow stops it even if Ctrl/Alt/Shift was pressed while it
    // was held. Those modifiers must not strand a movement order.
    const move=Object.keys(ARROWS).find(a=>keymap[a]?.includes(e.code));
    if(move&&!chamber&&arrows.delete(move)){if(!arrows.size){queue({actorId:world.controlled,kind:'stop'});announceStop();}}
    if(action==='show_usable'||keymap.show_usable?.some(binding=>binding.split('+').at(-1)===e.code)){if(!options.labelsAlways)document.body.classList.remove('labels-full');if(intentionsShown){intentionsShown=false;presenter?.setIntentions?.(null);}chamber?.hideRivals?.();}
    // Letting H go ends the glance, whatever else was held with it.
    if(glancing&&(action==='camera_horizon'||keymap.camera_horizon?.some(binding=>binding.split('+').at(-1)===e.code)))glance(false);
  }
  function onBlur(){glance(false);if(arrows.size){arrows.clear();queue({actorId:world.controlled,kind:'stop'});}}
  // The window losing the focus (another window, another tab) takes the keyups of held keys with it: U lets go, so its
  // labels, a battle's intentions and the chamber's plans do not stay on until U is pressed again.
  function onWindowBlur(){onBlur();if(!options.labelsAlways)document.body.classList.remove('labels-full');if(intentionsShown){intentionsShown=false;presenter?.setIntentions?.(null);}chamber?.hideRivals?.();}
  function onLeave(){edge=null;}
  function onHidden(){if(document.hidden){cancelMeasurement();recorder?.interrupt();glance(false);if(!clock.paused||stepping(clock)){setPaused(clock,true);say('Paused while the page was hidden.');}saveResume('hide');}}

  function bind(){
    const click=(el,fn)=>{if(el)el.onclick=()=>{fn();canvas.focus({preventScroll:true});};};
    // More keeps the focus, so a second press closes what the first opened.
    if(dom.eventMore)dom.eventMore.onclick=()=>openEvent(!eventOpen);
    // A click or tap on the line hands the keys back to the world, as the bar's buttons do; Tab still reaches it.
    if(dom.eventLine){dom.eventLine.onclick=()=>{if(eventOpenable())openEvent(!eventOpen);canvas.focus({preventScroll:true});};
      dom.eventLine.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&eventOpenable()){e.preventDefault();openEvent(!eventOpen);}};}
    if(dom.eventFull)dom.eventFull.onclick=()=>openEvent(false);
    for(const [key,el] of [['line',dom.eventLine],['more',dom.eventMore]]){if(!el)continue;
      el.onpointerenter=e=>{if(e.pointerType!=='touch')eventPointer[key]=true;};el.onpointerleave=()=>{eventPointer[key]=false;};}
    click(dom.pauseButton,togglePause);click(dom.slowButton,()=>act('slow_time'));click(dom.stepButton,()=>act('step_round'));click(dom.advanceButton,advance);
    click(dom.followButton,()=>act('camera_follow'));click(dom.overviewButton,()=>act('camera_overview'));click(dom.cutawayButton,()=>act('see_through'));
    click(dom.snapLeftButton,()=>{if(stage?.snapBearing?.(-1))say('Camera turned 45° left.');else say('Camera snap is available in 3D view.');});
    click(dom.snapRightButton,()=>{if(stage?.snapBearing?.(1))say('Camera turned 45° right.');else say('Camera snap is available in 3D view.');});
    click(dom.pathTechButton,()=>{const tech=pathTechniqueFor(me());const p=tech.target==='ground'&&hoverPoint?pickAt(hoverPoint):{};
      issue({actorId:world.controlled,kind:'pathTechnique',payload:Number.isFinite(p?.x)?{x:p.x,z:p.z}:{}});});
    click(dom.swapWeaponButton,()=>{issue({actorId:world.controlled,kind:'swapWeapon'});});
    click(dom.swordsButton,()=>act('combat_toggle'));click(dom.walkButton,()=>act('walk_toggle'));
    click(dom.forceButton,()=>{force=!force;say(force?'Force: the next tap or click attacks whatever is there.':'Force cancelled.');});
    click(dom.rangesButton,()=>act('show_ranges'));
    if(dom.volleyReport){
      const answer=kind=>{
        const report=observedVolley(world),command=report?.[kind];
        if(!command){say('The archers have changed position. Check the scout report again.',{warning:true});return;}
        if(!clock.paused||stepping(clock))togglePause();
        if(issue(command).ok){
          say((kind==='cover'?report.coverText:report.feintText)+' queued. Resume when ready.',{announce:true});
          saveResume('orders');squads?.update(true);
        }
      };
      dom.volleyCover.onclick=()=>answer('cover');dom.volleyFeint.onclick=()=>answer('feint');
    }
    if(dom.planButton){
      dom.planButton.onclick=()=>{
        if(!squads?.active)return;
        if(!clock.paused||stepping(clock))togglePause();
        if(listOpen)toggleList(false);
        orderReview.close({focus:false});keyTarget=null;
        if(squads.openPlan()){
          dom.orderPlan.scrollTop=0;dom.planLeft.focus({preventScroll:true});
          dom.planLeft.scrollIntoView({block:'nearest',inline:'nearest'});
        }
      };
      dom.planLeft.onclick=()=>squads.turn(-1);dom.planRight.onclick=()=>squads.turn(1);
      dom.planAhead.onclick=()=>squads.advanceBy(2);dom.planBack.onclick=()=>squads.advanceBy(-2);
      dom.planCancel.onclick=()=>squads.closePlan(true);dom.planConfirm.onclick=()=>squads.confirmPlan();
    }
    if(dom.listButton)dom.listButton.onclick=()=>toggleList();
    if(dom.closeListButton)dom.closeListButton.onclick=()=>toggleList(false);
    if(dom.actionSearch)dom.actionSearch.oninput=()=>{listFilter=dom.actionSearch.value.trim().toLowerCase();listKey='';renderList();};
    for(const [button,complete]of [[dom.lessonContinue,true],[dom.lessonSkip,false]])if(button)button.onclick=()=>{
      const lesson=callbacks.lesson?.(world,seen);if(!lesson?.id||complete&&!lesson.complete)return;
      callbacks.onLessonProgress?.(lesson.id,complete);lessonKey=null;
      // The action may reveal a different exercise or remove this disclosure.
      // Keep keyboard focus on a stable, visible control rather than the old button.
      dom.lesson.open=false;dom.lesson.hidden=true;dom.fieldHelp?.querySelector('summary')?.focus({preventScroll:true});
    };
    for(const [button,point]of [[dom.locateTarget,()=>actorById(world,keyTarget)??objectById(world,keyTarget)],[dom.locateObjective,objectivePoint]])if(button)button.onclick=()=>{const p=point();if(p){stage?.focusPoint(stageTile(p.x,p.z));stage?.wake?.();canvas.focus({preventScroll:true});}};
    if(dom.dismissNotice)dom.dismissNotice.onclick=()=>{dom.notice.hidden=true;noticeUntil=0;canvas.focus({preventScroll:true});};
    if(dom.notice){dom.notice.onpointerenter=e=>{if(e.pointerType!=='touch')noticeReading=true;};dom.notice.onpointerleave=()=>{noticeReading=false;};}
    // The page opens the Menu from this button itself (data-cmd="menu", release 12), even before this module loads.
    if(dom.menuButton&&!dom.menuButton.dataset.cmd)dom.menuButton.onclick=()=>callbacks.onMenu?.();
    // The bar's panel buttons (release 12): each opens its panel as its key does. On a phone they fold into Panels.
    const foldPanels=()=>{dom.panels?.removeAttribute('data-open');dom.panelsToggle?.setAttribute('aria-expanded','false');};
    if(dom.speechToggle){
      const signal=hudListeners.signal;
      const expanded=()=>dom.speechToggle.getAttribute('aria-expanded')==='true';
      dom.speechToggle.addEventListener('click',()=>{foldPanels();speeches(!expanded(),true);},{signal});
      // Use capture so a speech can return focus to the canvas, even
      // when the selected speaker changes the list during the click.
      hudRoot.addEventListener('click',e=>{
        if(expanded()&&!dom.speechToggle.contains(e.target))speeches(false);
      },{capture:true,signal});
      hudRoot.addEventListener('focusin',e=>{
        if(expanded()&&!dom.speechToggle.contains(e.target)&&!dom.abilityBar.contains(e.target))speeches(false);
      },{signal});
      hudRoot.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&expanded()){
          e.preventDefault();e.stopPropagation();speeches(false,true);
        }
      },{signal});
    }
    for(const b of hudRoot?.querySelectorAll('[data-panel]')??[])b.onclick=()=>{foldPanels();callbacks.onPanel?.(b.dataset.panel);};
    if(dom.panelsToggle)dom.panelsToggle.onclick=()=>{const open=!dom.panels.hasAttribute('data-open');dom.panels.toggleAttribute('data-open',open);
      dom.panelsToggle.setAttribute('aria-expanded',String(open));if(open)dom.panelList?.querySelector('button')?.focus({preventScroll:true});};
    dom.panelList?.addEventListener('keydown',e=>{if(e.key==='Escape'&&dom.panels?.hasAttribute('data-open')){e.stopPropagation();foldPanels();dom.panelsToggle?.focus({preventScroll:true});}},{signal:hudListeners.signal});
    dom.abilityBar?.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      const group=e.target.closest('[data-ability-group]')??dom.abilityBar;
      const list=[...group.querySelectorAll('[data-ability],button.ability')],i=list.indexOf(document.activeElement);if(i<0)return;
      e.preventDefault();const next=list[(i+(e.key==='ArrowRight'?1:list.length-1))%list.length];list.forEach(b=>b.tabIndex=b===next?0:-1);next.focus();
    },{signal:hudListeners.signal});
    document.addEventListener('keydown',onKey);document.addEventListener('keyup',onKeyUp);canvas.addEventListener('blur',onBlur);window.addEventListener('blur',onWindowBlur);
    canvas.addEventListener('pointermove',onEdge);canvas.addEventListener('pointerleave',onLeave);
    // Labels always (a setting): every figure keeps its name, as while U is held.
    document.body.classList.toggle('labels-full',!!options.labelsAlways);
    document.addEventListener('visibilitychange',onHidden);addEventListener('pagehide',onHidden);
    // The middle button and two fingers drag the view over the ground; the wheel and a pinch zoom (realtime-input.js).
    input=bindRealtimeInput(canvas,{press,hold,release:()=>{pressMove=false;},hover,inspect:p=>{hover(p);readPointer();},
      canRightDrag:()=>Boolean(squads?.active&&!squads.planning&&!deploying(world)&&!chamber),
      rightDragMove:d=>{const a=pickAt(d.start),b=pickAt(d.end);if(a&&b&&Number.isFinite(a.x)&&Number.isFinite(b.x))squads.previewDrag(a,b);},
      rightDragCancel:()=>squads?.cancelDrag(),
      rightDragEnd:d=>{
        squads?.cancelDrag();const a=pickAt(d.start),b=pickAt(d.end);
        if(!a||!b||!Number.isFinite(a.x)||!Number.isFinite(b.x)||!squads?.active)return;
        squads.formationLine(a,b);
      },
      pan:(dx,dy)=>{stage?.pan?.(dx,dy);},zoom:d=>stage?.zoom(d)},{holdDelay,swapButtons:()=>!!options.swapButtons});
  }

  // The player's draw-to-attack and keep-fighting choices reach the world as a command.
  function applyOptions(){
    const wanted={drawToAttack:options.drawToAttack!==false,keepFighting:!!options.keepFighting};
    if(world.status==='active'&&Object.entries(wanted).some(([k,v])=>world.options[k]!==v))queue({actorId:world.heroId,kind:'setOptions',payload:wanted});
  }
  function resetPresenter(){
    presenter?.dispose();if(!stage)return;
    // The 3D stage poses figures; the 2D view (flat-stage.js) draws them on its canvas.
    presenter=(stage.flat?createFlatPresenter:createLivePresenter)(stage,{world:()=>world,alpha:()=>clockAlpha(clock),beforeFrame,paused:()=>clock.paused&&!stepping(clock),
      // Floating numbers and objective markers are the player's to turn off (presentation only).
      view:()=>({appearance:appearance(),textScale:options.textScale??1,highContrast:options.highContrast,numbers:options.floatingNumbers!==false,markers:options.objectiveMarkers!==false,targetId:chamber?.target??keyTarget,selectedAbility:ability})});
    presenter.labelSpace=labelSpace;
    stage.objectiveMarkers=options.objectiveMarkers!==false;
    stage.setLive(presenter);presenter.setRanges(ranges);presenter.setMarks(marks);presenter.setSelection?.(squads?.selection??[]);presenter.setMarker?.(squads?.marker??null);
    presenter.setDeployment?.(deploying(world)?world.deployment.zone:null);chamber?.invalidate();
  }
  // A save can land after the last simulation tick but before the result
  // handoff. Restoring it must finish that handoff, not strand an ended field.
  function resumeResult(){
    if(!ended||base?.status!=='active')return;
    interruptClock(clock);const ending=world;
    setTimeout(()=>{if(!disposed&&world===ending)callbacks.onEnd?.(ending);},0);
  }
  squads=makeSquads();chamber=makeChamber();
  buildParty();buildAbilityBar();renderLog();bind();applyOptions();squads?.reset();showDeployment();rescueBriefing();updateHud(0);
  resumeResult();
  return {
    get world(){return world;},get clock(){return clock;},get stage(){return stage;},metrics,frameDone,
    // The stage is built (or rebuilt) for this world: draw it live and follow the soldier.
    // Its camera is the field's one (camera-bearing.js): fixed in bearing, and see-through as the player left it.
    attach(next){const again=stage===next;stage=next;glancing=false;if(!stage.flat){stage.fixedCamera=true;stage.seeThrough=seeThroughOn;}
      if(dom.cutawayButton){dom.cutawayButton.disabled=!!stage.flat;dom.cutawayButton.setAttribute('aria-pressed',String(!stage.flat&&seeThroughOn));}
      stage.sync(sceneEncounter());if(again)stage.rebuildRemains?.();resetPresenter();firstView();},
    // The stage's encounter for this world (the page builds the stage from it).
    stageView:sceneEncounter,
    // A different fight in the same place (a retry or a load): the HUD, log and figures start again from it.
    load(next,nextBase=base){
      cancelMeasurement();world=next;base=nextBase;recording=callbacks.tape?.(world);beginVisit();
      ended=world.status!=='active';shown=shownKey(world);logShown=0;hudKey='';partyKey='';barKey='';keyTarget=null;armed=null;force=false;noticeUntil=0;noticeAt=0;noticeLevel=0;noticeReading=false;guidance=null;guidanceKey='null';listFilter='';if(dom.actionSearch)dom.actionSearch.value='';if(dom.notice)dom.notice.hidden=true;
      eventMessage=null;hoverPoint=null;hoverDirty=false;hoverEnemy=null;pressMove=false;edge=null;arrows.clear();ability='strike';targetState='';readoutAt=-Infinity;missionWarningKey='';warnedAt.clear();
      pausedFor=null;resumePending=false;lastNow=0;lessonKey=null;listKey='';listActor=null;threatKey='';intentionsShown=false;marks={};marksKey='{}';wayOut=null;wayOutKey='null';seen.paused=false;seen.slowed=false;
      Object.assign(clock,createClock({speed:clock.speed}));orderReview.close({focus:false});toggleList(false);
      for(const role of ['eventLine','messageLine','targetLine','announcer','missionWarning','deadlineLine','orderStatus']){write(dom[role],'');dom[role]?.classList.remove('warning');}
      recent=[];openEvent(false);showEvent('');
      canvas.dataset.cursor='walk';applyOptions();buildParty();buildAbilityBar();renderLog();squads=makeSquads();squads?.reset();chamber?.reset();disarmAdvance();showDeployment();rescueBriefing();
      if(stage){stage.sync(sceneEncounter());stage.rebuildRemains?.();resetPresenter();firstView();}updateHud(performance.now());resumeResult();
    },
    // A panel, conversation or dialog pauses the world (Pause in panels), and gives it back.
    pauseFor(reason){cancelMeasurement();recorder?.interrupt();glance(false);if(!clock.paused||stepping(clock)){
      pausedFor=stepping(clock)?null:reason;setPaused(clock,true);saveResume('pause');
    }},
    release(reason,{focus=true}={}){if(pausedFor&&(!reason||pausedFor===reason)){pausedFor=null;if(!ended&&!deploying(world)){setPaused(clock,false);resumePending=true;}}if(!ended&&focus)canvas.focus({preventScroll:true});},
    get paused(){return clock.paused&&!stepping(clock);},
    // A pause the player chose (P), not one a panel holds: the page carries it into a field built again (app.js).
    get pausedByPlayer(){return clock.paused&&!stepping(clock)&&!pausedFor&&!ended;},
    keepPaused(){if(ended)return;pausedFor=null;if(!clock.paused)setPaused(clock,true);},
    setSpeed(speed){setSpeed(clock,Number(speed));},
    setOption(key,value){options[key]=value;if(key==='gameSpeed')setSpeed(clock,Number(value));if(['drawToAttack','keepFighting'].includes(key))applyOptions();
      if(key==='labelsAlways')document.body.classList.toggle('labels-full',!!value);
      if(key==='objectiveMarkers'&&stage){stage.objectiveMarkers=value!==false;stage.sync(sceneEncounter());}},
    // The keys were remapped (the page changed the shared map in place): the bars show the new keys.
    relabel(){barKey='';buildAbilityBar();squads?.build();chamber?.invalidate();updateHud(performance.now());},
    issue,act,say,follow,takeControl,toggleList,
    // The page changed a chamber's Contest (a panel's speech): its world and HUD follow, and an hour's end plays out.
    chamberSync:outcome=>{if(!chamber)return;chamber.sync(outcome);stage?.sync(sceneEncounter());},get chamber(){return chamber;},
    // The page refreshes a camp's marks on every update: only a change reaches the stage (and wakes it).
    setMarks(next){const key=JSON.stringify(next??{});if(key===marksKey)return;marksKey=key;marks=next??{};presenter?.setMarks(marks);},
    setWayOut(next){const key=JSON.stringify(next??null);if(key===wayOutKey)return;wayOutKey=key;wayOut=next??null;stage?.sync(sceneEncounter());stage?.wake?.();},
    setGuidance(next){const key=JSON.stringify(next??null);if(key===guidanceKey)return;guidanceKey=key;guidance=next??null;updateWayfinders();stage?.wake?.();},
    snapshot:()=>snapshotWorld(world),
    dispose(){
      cancelMeasurement();recorder?.end();labelSpace?.dispose();roster?.dispose();unbindDisclosures();hudListeners.abort();orderReview.dispose();gamepad.dispose();
      disposed=true;chamber?.dispose();input?.dispose();presenter?.dispose();stage?.setLive(null);
      document.removeEventListener('keydown',onKey);document.removeEventListener('keyup',onKeyUp);canvas.removeEventListener('blur',onBlur);window.removeEventListener('blur',onWindowBlur);
      canvas.removeEventListener('pointermove',onEdge);canvas.removeEventListener('pointerleave',onLeave);document.body.classList.remove('labels-full');
      document.removeEventListener('visibilitychange',onHidden);removeEventListener('pagehide',onHidden);
    }
  };
}
