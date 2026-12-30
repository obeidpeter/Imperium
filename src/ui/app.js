import {createPlayRecorder} from './live-performance.js';
import {playReportView} from './play-report.js';
import {createScreenNavigation} from './screen-navigation.js';
import {beforeOrder,startFieldTape} from '../core/turning-points.js';
import {challengeForm,showBest} from './practice-view.js';
import {practiceLibrary} from './practice-library.js';
import {lightPack,packView,chooseView,ensureView} from './light-pack.js';
import {bindControllerNavigation} from './controller-navigation.js';
import {knownServices} from './march-review.js';
import {bindKitInspection} from './kit-inspection.js';
import {chapterHas3D,createBattleStageController} from './battle-stage-controller.js';
import {createCeremonyController} from './ceremony-controller.js';
import {esc,roman,offlineNotice} from './view-helpers.js';
import {createCampaignViews,allocationDraftPreview} from './campaign-views.js';
import {currentStory,storyPassage,storyScene} from './story-scene.js';
import {createPanels} from './panels.js';
import {createRenderScheduler,createRenderHold,prepareShareCard} from './render-controller.js';
import {updatePage,rememberPage} from './page-update.js';
import {encounterView,selectedActor,selectedCommand} from './encounter-view.js';
import {directIntent,nextReadyUnit,keyboardAction,samePoint,clickRoute,walkableReach} from './direct-controls.js';
import {bindBoardInput} from './board-input.js';
import {hoverText,cursorAnnouncement,pointAnnouncement,walkMessage} from './board-readout.js';
import {casePreview} from './command-edition-views.js';
import {CONTROL_DEFAULTS,controlAction,remapControl,holdDelay,controlKeys} from './control-preferences.js';
import {createTurnReplay,turnReplaySteps} from './turn-replay.js';
import {createSaveCoordinator} from './save-coordinator.js';
import {setPaused} from '../core/realtime/clock.js';
import {createSessionControls} from './session-controls.js';
import {watchEditionUpdates} from './offline-updates.js';
import {FIGURE_STYLES,createGraphicsQuality,phoneLike} from './graphics-quality.js';
import {SETTINGS_KEY,SETTING_TOGGLES,choosePace,followDifficulty,loadSettings,newGamePlayMode,choosePlayMode,canChangePlayMode} from './settings.js';
import {normalizeControls,controlsFor,chamberFor} from '../core/controls-model.js';
import {realtimeEncounterView,fieldMarkup,fieldRecovery,relabelField} from './realtime-view.js';
import {realtimeLesson,rememberLesson,lessonProgress} from './realtime-lessons.js';
import {tpAuditTotal} from '../core/tp-audit.js';
import {chamberEncounterView,documentPreview} from './chamber-view.js';
import * as Chamber from '../core/chamber.js';
import {KEY_GROUPS,eventBinding,keyLabel,keymapChanges,keymapFrom,remapAction} from './action-map.js';
import {createSoldier} from '../core/soldier.js';
import {campFor,CAMP_PLACES,campPlaceName,campPlaceHint} from '../data/camps.js';
import {campRuntimeKey,campWayOut,campNextTask,campTaskCommand} from './camp-runtime.js';
import {campMapView} from './camp-navigation.js';
import {createErrandTracker,errandDestinationAction} from './errand-guidance.js';
import {practicePanel} from './command-edition-views.js';
import {manualSaves} from './manual-saves.js';
import {warCouncilAdvisories} from './campaign-upgrade-views.js';
import {actionFor} from './action-map.js';
import {kitPanel,characterPanel as soldierCharacterPanel,decorationsPanel,companyPanel as soldierCompanyPanel,ordersEditor,squadOrdersEditor,trainerPanel,trainerName,
  adoptPanel,missionOrdersPanel,trackedErrandPanel,chroniclePanel} from './soldier-views.js';
import {INVENTORY_PANELS,SHOPS,otherFor,dropCommand} from './inventory-views.js';
import {bindInventory} from './inventory-input.js';
import * as Game from '../core/game.js';
import {storyDue} from '../data/story-stages.js';
import {CONFIG} from '../config.js';
import {drawBattle,pickBattlePoint,drawReignCard,reignLaurels} from './renderer.js';
import {clearBattleCache} from './battle-art.js';
import {loadTacticalArt} from './unit-sprites.js';
import {loadLocal,saveLocal,saveCode,reviewCode,listRecoverySaves,readRecoverySave,restoreRecovery,takeOverSaveSession,subscribeSaveChanges,listUnreadableSaves,
  readUnreadableSave,discardUnreadableSave} from './storage.js';
import {allChaptersLabel,demoEdition,demoLastChapter,desktopBridge,inDesktopApp,pastDemo,pastDemoMessage,platformKind,reportAchievements,usesOfflineCache} from './platform.js';
import {sound,stopAudio,audioLevel} from './audio.js';
import {heroPortrait,chapterScene,loadArt,prefetchChapter,viewDecodes} from './art.js';
import {snapshotEncounter,playEncounterMotion} from './motion.js';
import {playAmbientScene} from './ambient.js';
import {setupSiteMedia} from './site-media.js';
import {createScenePainting,paintingHost} from './scene-parallax.js';
import {campaignSoundscape} from './soundscape.js';
import {previewBadge,previewBadges} from '../showcase/stage-readout.js';
import {runPerformanceCheck,createCheckBand} from './performance-check.js';
import {helpSearchResults} from './guide-help-view.js';
import {GUIDE_HELP} from '../data/guide-help.js';
import {retainField} from './skirmish-session.js';
import {createSessionOwner} from './session-owner.js';
import {DEFAULT_SKIRMISH_CONFIG,skirmishBanner,skirmishSetupView} from './skirmish-view.js';
import {campfireCheckIn} from '../data/campfire-scenes.js';
import {speakLine} from './regional-audio.js';

const app=document.querySelector('#app'),modal=document.querySelector('#modal');
// The inventory's drag and drop and keyboard carry (release 13, inventory-input.js). A drop is the same soldier
// command as its button; one the rules would refuse is explained and nothing is sent.
// In a fight, a fallen man's belongings and a field's cache are taken with the world's own take (release 11's loot).
const lootDrop=(piece,to)=>to.to==='pack'||to.to==='ground'?{take:true}:{refusal:'Drag it into your pack to take it.'};
bindControllerNavigation(document,globalThis.window);
const inspectKit=bindKitInspection(modal,()=>({state,panel:soldierPanel}));
const inventoryInput=bindInventory(modal,{
  holdDelay:()=>settings.holdDelay,
  preview:(piece,to)=>!state?null:piece.from==='loot'?(lootDrop(piece,to).take?{command:{kind:'take'}}:lootDrop(piece,to)):dropCommand(state,piece,to),
  drop:(piece,to)=>{
    if(!state)return;
    if(piece.from==='loot'){const r=lootDrop(piece,to);if(r.refusal){toast(r.refusal,{problem:true});return;}
      if(piece.take==='rt-take')takeLoot(piece.source,piece.id);else takeFromField(piece.source,piece.id);return;}
    const r=dropCommand(state,piece,to);if(!r)return;
    if(r.refusal){toast(r.refusal,{problem:true});return;}
    if(['wear','drop','sell','takeOff','pickUp','takeFrom'].includes(r.command.kind))kitSelected=null;
    void soldierAct(r.command);
  },
  select:id=>{
    kitSelected=id;showSoldierPanel(soldierPanel?.name??'kit',soldierPanel?.arg??null);
    modal.querySelector('[data-key="inv-details"]')?.scrollIntoView({block:'nearest'});
  },
  announce});
// Tracking is a local display preference, separate from the campaign save.
const trackedErrandKey=SETTINGS_KEY+'.tracked-errand';
const errandTracker=createErrandTracker({load:()=>JSON.parse(localStorage.getItem(trackedErrandKey)||'null'),
  save:value=>value?localStorage.setItem(trackedErrandKey,JSON.stringify(value)):localStorage.removeItem(trackedErrandKey)});
let state=null,screen='title',skirmish=null,skirmishConfig={...DEFAULT_SKIRMISH_CONFIG},selected='hero',action=null,target=null,focusTile=null,formation='shield-wall',orderAction='advance',orderDestination=null,
  offline=false,saving=false,lastSaved='',toastTimer,floatingNote=null,saveProblem='',saveConflict=false,pendingImport=null,shareFile=null,feedback='',offlineProgress='',
  pendingMotion=null,pendingReplay=null,pendingRecovery=null,pendingNew=null,pendingNewMode=null;
const library=practiceLibrary();
const sessionControls=createSessionControls(document);
const saves=createSaveCoordinator({saveLocal,onBusyChange:syncSessionControls,report:reportAchievements,publish:useRestoredState,
  update:next=>{({saving,lastSaved,saveProblem,saveConflict,memoryOnly}=next);},
  validate:candidate=>{if(pastDemo(candidate,demo))throw Object.assign(new Error(pastDemoMessage(candidate,demo)),{code:'PAST_DEMO'});},
  show:(busy,when)=>{
    const label=document.querySelector('.save-status');if(!label)return;
    if(busy)label.textContent='Saving…';
    else if(label.textContent==='Saving…')label.textContent=when?(label.classList.contains('game-status')?'Chronicle saved':'Saved'):'';
    updateCampStatus();
  }});
const sessionGate=saves.gate;
// Camp decisions and preparations share the save transaction with departure.
// Wait through setup too: its first visit save can begin during pointer dispatch.
function syncSessionControls(busy=sessionGate.busy){
  const waiting=busy||(campMode()&&(field?.kind!=='camp'||!field.runtime||!field.element.isConnected));
  sessionControls.sync(waiting);
}
let memoryOnly=false;
const sessions=createSessionOwner(next=>{({state,screen,skirmish}=next);});
let cancelMotion=null,currentAnimation=null,currentChapterOffline=false,artProgress='',offlineWorker=null,fullDownloadRequested=false,loadedArtChapter=0,
  artRequest=0,cachedChapterRequest=0;
let cancelAmbient=null,ambientTime=null;
const navigation=createScreenNavigation({app,document,window});
let cleanupSiteMedia=()=>{};
let hoverTile=null,showGrid=false,failed3D=false,preservedUnreadable=0;
// The unreadable record the player downloaded in this session: offered for discard in Settings → Saves.
let downloadedUnreadable=null;
// A battle that stayed slow at its lowest resolution builds the next one a tier
// lower, if it was measured at the current tier and adaptive resolution is on.
const battleStage=createBattleStageController({onError:message=>{failed3D=true;render();toast('3D view unavailable. The tactical view is ready; '+
  'your progress is preserved. '+message);},
  onStrain:quality=>graphics.strained(quality,{adaptive:settings.adaptiveResolution})});
// The oath and accession may be staged in 3D over their paintings; a failure keeps the painting.
const ceremony=createCeremonyController({onError:()=>{}});
// Story paintings drift in 2.5D over their still image; any failure keeps the still image.
const scenePainting=createScenePainting({load:src=>loadArt(src)});
const activeSession=sessions.active;
function uses3D(){return screen!=='title'&&chapterHas3D(activeSession())&&settings.battleView!=='2d'&&!failed3D;}
// The chapter's 2D art is drawn by the 2D view (chosen, or after a 3D failure) and by painted 3D figures.
const flatView=()=>settings.battleView==='2d'||failed3D;
const offlineView=()=>packView(settings,failed3D);
// An older worker may still control the page until the next reload.
const chapterRequest=chapter=>({chapter,view:offlineView(),flat:offlineView()!=='3d'});
function boardHover(point){
  hoverTile=point;const label=document.querySelector('#board-hover');if(label)label.textContent=hoverText(state?.encounter,point,routeAt(point));
  if(uses3D())battleStage.stage?.setRoute?.(routeAt(point),reach());
}
// What a click on open ground would walk, and the ground the selected unit can reach (direct-controls.js).
function routeAt(point){return screen==='title'?null:clickRoute(state,{selected,action},point);}
function reach(){return walkableReach(state,{selected,action});}
let settings=loadSettings(storedSettings(),
  {reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,saveData:navigator.connection?.saveData,deviceMemory:navigator.deviceMemory,
    phone:phoneLike()});
if(inDesktopApp())settings.lightPack=false;
// The player's real-time keys: one map, changed in place, shared by the field, its hints and the page's own keys.
const keymap=keymapFrom(settings.realtimeKeys);
const soundscape=campaignSoundscape();soundscape.configure(settings);
function storedSettings(){try{return localStorage.getItem(SETTINGS_KEY);}catch{return null;}}
function saveSettings(){try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{}}
// The development menu: always in the source tree (npm run dev), and in a build with ?dev in the address.
const devMenu=CONFIG.development!==false||/[?&]dev(?:[=&]|$)/.test(globalThis.location?.search??'');
const playMetrics=createPlayRecorder({build:{version:CONFIG.version,revision:CONFIG.revision??'source',platform:CONFIG.platform,edition:CONFIG.edition??'full'}});
const graphics=createGraphicsQuality({mode:settings.quality,chosen:settings.qualityChoice,
  // A Settings choice rebuilds the world at once, while the Menu pauses play.
  // Automatic changes adjust only what follows at once (frame rate, resolution,
  // shadows); the next encounter is built at the new tier.
  onChange:({mode,reason})=>{
    playMetrics.quality(settings.quality,mode,reason);
    field?.flat?.applyQuality(mode);
    battleStage.quality(mode,{world:reason==='player'});mountPainting();settings.quality=mode;settings.qualityChoice=graphics.chosen;saveSettings();document.documentElement.dataset.quality=mode;
    const control=document.querySelector('#graphics-quality');if(control)control.value=mode;
    if(reason==='measured-cost')announce(`Graphics `+
  `changed to ${mode} after repeated slow rendering; scenery detail follows from the next encounter. You can choose a different quality in Settings.`);
    else if(reason==='measured-headroom')announce(`Graphics returned to ${mode}: rendering has kept up.`);
  }});
let qualityLock=settings.adaptiveQuality?null:graphics.suspendAdaptation();
// The web demo's edition (platform.js; the Steam plan, S2), or null in the full game: its last chapter and the store page.
const demo=demoEdition(),allChapters=allChaptersLabel(demo);
// In the demo, a chronicle past its last chapter found on this device is held, never played: it stays as it is, and the
// title offers its save code for the full game. A save code past the demo is refused before it replaces anything.
let heldChronicle=null;
const {header,footer,titleView,meters,requirements,camp,realtimeCamp,promotion,ending}=createCampaignViews(()=>({state,screen,settings,saving,lastSaved,saveProblem,
  saveConflict,offline,offlineProgress,currentChapterOffline,artProgress,demo,heldChronicle,identityStatus}));
// The desktop app (platform.js; desktop/preload.cjs), or null on the web. Its window's fullscreen shows in Settings.
const desktop=inDesktopApp()?desktopBridge():null,desktopApp=desktop?{fullscreen:false}:null;
const {showNew,showMap,showLedger,showSettings,showPerformanceCheck,showHelp,showHistory,showJournal,showCharacter,showRestore,showNavigation,showCredits,
  showPrivacy,showExportCode,showRecoveryRecords,showRecoveryVerified,showImportVerified,showStorageUnavailable,showRetry,showTakeover,showSharePreview}=createPanels(()=>({state,
    screen,settings,offline,currentChapterOffline,offlineProgress,showModal,meters,requirements,preservedUnreadable,downloadedUnreadable,devMenu,keymap,
    worldCamp:campMode(),desktopApp,demo,activeDifficulty:activeSession()?.difficulty}));
function announce(text){document.querySelector('#announcement').textContent=text;}
function toast(text,{problem=false}={}){
  // The inventory says what happened in its own status line (a live region) under the pack's heading (release 13).
  const line=modal.open&&modal.dataset.inventory==='true'?modal.querySelector('[data-inventory-status]'):null;
  if(line){line.textContent=text;line.classList.toggle('is-problem',problem);return;}
  announce(text);
  if(modal.open){
    let note=modal.querySelector('.modal-feedback');
    if(!note){
      note=document.createElement('p');note.className='notice modal-feedback';note.setAttribute('role','alert');
      modal.querySelector('.modal-body').prepend(note);
    }
    note.textContent=text;note.scrollIntoView({block:'nearest'});return;
  }
  feedback=text;const inline=document.querySelector('#action-feedback');if(inline){inline.textContent=text;inline.hidden=false;return;}
  if(field?.failed&&field.element.isConnected){
    field.element.querySelector('[role="status"]').textContent=text;
    return;
  }
  // The full-screen camp, field and chamber have no site header (release 12): the world's own message line says it, for
  // as long as the note below would stay. It was announced above; the line is not announced again.
  if(field?.runtime&&field.element?.isConnected){field.runtime.say(text,{warning:problem,ms:6500});return;}
  let note=document.querySelector('.system-feedback');
  if(!note){
    note=document.createElement('p');note.className='system-feedback';note.setAttribute('role','status');
    // Without a site header to sit under, it floats over the page (realtime.css), so nothing below it moves.
    const topbar=document.querySelector('.topbar');if(topbar)topbar.after(note);else document.body.append(note);
  }
  note.textContent=text;note.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>note.hidden=true,6500);
  // Floating over a full-screen page whose world is still opening: when it opens, the bar says it (handOverNote).
  floatingNote=!note.previousElementSibling?.matches?.('.topbar')?{until:performance.now()+6500,problem}:null;
}
// A page message given while a full-screen page's world was still opening (such as "Chronicle restored" after a
// restore) floats over the page. Once the world opens it moves onto the bar's event line for the rest of its time,
// out of the world's way.
function handOverNote(runtime){
  const note=document.querySelector('body>.system-feedback'),left=floatingNote?floatingNote.until-performance.now():0;
  if(!note||note.hidden||left<=250||!floatingNote){floatingNote=null;return;}
  runtime.say(note.textContent,{warning:floatingNote.problem,ms:left});note.hidden=true;clearTimeout(toastTimer);floatingNote=null;
}
function selectedUnit(){return selectedActor(state,selected);}
function targets(){return action?Game.getTargets(state,selected,action):[];}
function command(){return selectedCommand({selected,action,target,formation,orderAction,orderDestination});}

function battle(){
  if(Game.isRealtime(state))return realtimeEncounterView({state,saving,lastSaved,saveProblem,saveConflict,keymap,walking:walkingNow()});
  if(chamberMode())return chamberEncounterView({state,saving,lastSaved,saveProblem,saveConflict,known:chamberKnown()});
  selected=selectedUnit().id;if(action&&!Game.getActions(state,selected).includes(action)){action=null;target=null;orderDestination=null;}
  const view=encounterView({light:lightPack(settings),view3D:uses3D(),can3D:chapterHas3D(state),fastMotion:Boolean(settings.fastMotion),confirmMoves:Boolean(settings.confirmMoves),
    keyBindings:settings.keyBindings,coach:settings.coach,guide:settings.guide,state,selected,action,target,focusTile,showGrid,formation,orderAction,
    orderDestination,feedback,header,footer,requirements,saving,lastSaved,saveProblem,saveConflict,artProgress,offlineProgress});
  // A battle begun on the 0.38 board, in a chapter that now plays in real time (a chronicle from before 0.40): it can restart from its checkpoint.
  const legacy=state.encounter.kind==='battle'&&state.encounter.status==='active'&&!state.archiveReplay&&controlsFor(settings,state.chapter)==='realtime';
  return legacy?view.replace(/(<main\b[^>]*>)/,`$1<aside class="command-save-warning legacy-battle" role="note"><p>This battle began on the turn-based board. Its chapter `+
    `now plays in real time: restart it from its checkpoint, the battle's start with everything as it was, or finish it here.</p><div>`+
    `<button data-cmd="restart-realtime">Restart in real time</button></div></aside>`):view;
}
const replay=createTurnReplay({
  show(text,index,total){const panel=document.querySelector('#turn-replay');if(!panel)return;panel.hidden=false;panel.innerHTML=`<span>`+
    `<small>TURN RESOLVED · ${index}/${total}</small>${esc(text)}</span><button class="ghost small" data-cmd="skip-replay">Skip</button>`;announce(text);},
  finish(){const panel=document.querySelector('#turn-replay');if(panel)panel.hidden=true;}
});
const renderHold=createRenderHold(()=>render());
const renderScheduler=createRenderScheduler(requestAnimationFrame,({activeId})=>{
  navigation.scroll();paint();bindBoard();
  const canvas=document.querySelector('#battle-board'),encounter=state?.encounter;
  const motionQueued=Boolean(pendingMotion);
  if(canvas&&encounter&&!uses3D())loadTacticalArt(encounter).then(()=>{
    if(!canvas.isConnected||document.querySelector('#battle-board')!==canvas||state?.encounter!==encounter)return;
    paint(currentAnimation);
    if(!motionQueued&&!currentAnimation&&!pendingMotion)startAtmosphere(canvas,encounter);
  });
  if(pendingMotion&&!uses3D()){
    const motion=pendingMotion;pendingMotion=null;
    cancelMotion=playEncounterMotion(canvas,motion.before,motion.after,
      {command:motion.command,reducedMotion:settings.reducedMotion||modal.open,quality:graphics.mode,
        renderFrame:frame=>{
          if(canvas?.isConnected&&document.querySelector('#battle-board')===canvas){
            currentAnimation=frame;paint(frame);if(frame===null&&cancelMotion)startAtmosphere(canvas,encounter);
          }
        }});
  }
  if(pendingReplay){replay.start(pendingReplay,settings.reducedMotion||document.hidden);pendingReplay=null;}
  navigation.focus(activeId,state?.encounter);
});
function render(){
  // A running performance check owns the 3D stage; the page catches up after it.
  if(renderHold.defer())return;
  // Time and pace follow this chronicle's difficulty until the player chooses their own.
  const session=activeSession();
  followDifficulty(settings,session?.difficulty);
  cleanupSiteMedia();
  stopMotion();
  replay.stop();
  const route=navigation.prepare({screen,state,session,world:fullWorld(),camp:campMode()});
  document.documentElement.dataset.reduced=settings.reducedMotion;
  document.documentElement.dataset.quality=graphics.mode;
  document.documentElement.dataset.contrast=settings.highContrast?'high':'standard';
  document.documentElement.dataset.hud=settings.compactHud===false?'full':'compact';
  document.documentElement.style.setProperty('--text-scale',settings.textScale||1);document.documentElement.dataset.textScale=String(settings.textScale||1);
  // Release temporary save locks before reconciling disabled controls.
  sessionControls.release();
  const views={skirmish:skirmishView,title:titleView,battle,promotion,ending,realtimeCamp,camp};
  updatePage(app,views[route.name]());
  navigation.restore(route);
  refreshTrackedErrand();
  syncSessionControls();
  const worldTarget=fieldTarget();
  if(worldTarget)mountField(worldTarget);
  else if(uses3D()){
    const motion=pendingMotion,cmd=command(),checked=cmd?Game.preview(state,cmd):null,
      commendations=Object.fromEntries((state.company||[]).map(v=>[v.id,v.commendations||0]));
    pendingMotion=null;
    battleStage.mount(document.querySelector('#battle-board'),
      {encounter:state.encounter,chapter:state.chapter,rank:state.rank,stratagem:state.stratagem,commendations,selected,targets:targets(),
        target:target?{...target,action,previewBadge:previewBadge(checked,action),previewBadges:previewBadges(state,cmd,checked)}:focusTile?{...focusTile,action}:null,
        grid:showGrid,route:routeAt(hoverTile),reach:reach(),quality:graphics.mode,figureStyle:settings.figureStyle,actionCamera:settings.actionCamera!==false,
        battleRemains:settings.battleRemains!==false,adaptiveResolution:settings.adaptiveResolution,motionSpeed:settings.fastMotion?2:1,
        holdDelay:settings.holdDelay,reducedMotion:settings.reducedMotion,audio:settings.audio,audioVolume:settings.audioVolume,paused:modal.open,
        onPick:p=>{if(p)selectPoint(p);},onHover:boardHover,onFrame:cost=>graphics.recordFrame(cost,{hidden:document.hidden,active:!modal.open}),motion});
  }else battleStage.release();
  if(field&&!worldTarget)disposeField();
  // A restore can replace the encounter while its previous field still exists.
  // Use the reconciled runtime so old health/results cannot colour the new mix.
  soundscape.update(session,screen,field?.runtime?.world);
  mountCeremony();mountPainting();
  void mountIdentityPreview();
  if(screen==='title')cleanupSiteMedia=setupSiteMedia(app);
  if(screen!=='skirmish')prepareChapterArt();
  renderScheduler.schedule({activeId:route.activeId});
  askSoldier();
  offerStory();
}
// The recruit's training and appearance as chosen in the open panel (New Game, or a chronicle's one-time choice).
function recruitChoice(){
  const path=modal.querySelector('input[name="recruit-path"]:checked')?.value??'legionary';
  return {path,appearance:Object.fromEntries([...modal.querySelectorAll('[data-appearance]')].map(el=>[el.dataset.appearance,Number(el.value)]))};
}
// A chronicle begun before 0.40 is asked once, in camp, to choose its soldier's training (build brief §3.17).
// Choosing grants the training points of the chapters it has completed; until then the rules read a Legionary.
let soldierAsked=false;
function askSoldier(){
  if(soldierAsked||!state||state.soldier||screen!=='game'||state.phase!=='camp'||state.archiveReplay||settings.controlsModel!=='realtime'||modal.open)return;
  soldierAsked=true;queueMicrotask(()=>{if(!modal.open&&!state.soldier)showSoldierPanel('adopt');});
}
// ——— The story, told in scenes over the page (story-scene.js): a chapter's opening, what a decision or a result
// brought, the oath and a chapter's close. Each stage is offered once, when nothing else is open; Settings can leave
// the story to the camp list. A scene that ends, read or skipped, notes its passages as told in the chronicle. ———
let story=null,storyOffered=null;
const storyMode=()=>({live:controlsFor(settings,state.chapter)==='realtime'});
function offerStory(){
  const key=screen!=='game'||settings.storyScenes===false?null:storyDue(state);if(!key||key===storyOffered)return;
  queueMicrotask(()=>{if(modal.open||screen!=='game'||key===storyOffered||storyDue(state)!==key)return;storyOffered=key;openStory();});
}
function openStory({replay=false}={}){
  story={...currentStory(state,storyMode()),state,replay,index:0};
  if(settings.audio)(field?.runtime?.stage?.sound??battleStage.stage?.sound)?.cue?.('story-chord',{intensity:.7});
  showModal(story.heading.title,storyScene(story),{pause:true,scene:true});mountCeremony();mountPainting();
}
function openCampfire(){
  const fire=campfireCheckIn(state);if(!fire){toast('No campfire gathering is due right now.');return;}
  story={key:fire.id,chapter:state.chapter,heading:{kind:'decision',title:fire.title,note:fire.subtitle},lines:fire.lines,state,replay:true,index:0};
  if(settings.audio)(field?.runtime?.stage?.sound??battleStage.stage?.sound)?.cue?.('story-chord',{intensity:.7});
  showModal(story.heading.title,storyScene(story),{pause:true,scene:true});mountCeremony();mountPainting();
}
function deploySkirmish(seed){
  // Menu has paused the campaign. Keep its exact world (including queued orders)
  // and make it available to the normal close/save path while we are away.
  const saved=syncFieldIntoChronicle();
  if(!saved.ok){toast(saved.message,{problem:true});return;}
  sessions.deploy(skirmishConfig,field,seed);
  modal.close();render();
}
function skirmishCallbacks(session){
  return {
    onMenu:menuOrClose,
    onPanel(name){
      if(name==='options')showSettings();
      else if(name==='help')showHelp('battles');
      else toast('Campaign panels are unavailable in a skirmish.');
    },
    onHud:world=>soundscape.update(session,screen,world),
    onEnd(world){
      if(session!==skirmish)return;
      session.encounter.status=world.status;
      render();
    }
  };
}
function skirmishView(){
  return `<main id="main" class="encounter-frame realtime-frame world-first" data-outcome="${esc(skirmish.world.status)}" data-key="rt-main:${esc(skirmish.id)}">`+
    `${skirmishBanner({config:skirmishConfig,world:skirmish.world})}<div id="rt-host" class="rt-host" data-key="rt-host:${esc(skirmish.id)}"></div></main>`;
}
// The next passage or the one before, in place; Continue on the last one ends the scene.
async function turnStory(by){
  if(!story)return;const index=story.index+by;if(index<0)return;
  if(index>=story.lines.length){await endStory();return;}
  stopPassage();story.index=index;updatePage(modal.querySelector('.scene-passage'),storyPassage(story));modal.querySelector('.scene-passage').scrollTop=0;
  // Back rests on the first passage: the focus must not rest on it.
  if(!index)modal.querySelector('[data-cmd="scene-next"]').focus({preventScroll:true});
}
function stopPassage(){
  soundscape.stopVoice();
  if(story?.reading)try{globalThis.speechSynthesis?.cancel();story.reading=false;}catch{}
}
async function endStory(){
  const told=story;if(!told)return;
  stopPassage();story=null;if(modal.open)modal.close();mountCeremony();mountPainting();
  if(told.replay)return;
  // A save under way finishes first; by then another chronicle may be open, or the march begun.
  for(let waited=0;sessionGate.busy&&waited<8000;waited+=50)await new Promise(resolve=>setTimeout(resolve,50));
  if(state===told.state&&storyDue(state)===told.key)await change(()=>Game.setStoryProgress(state,told.lines.length-1),{tone:null,silent:true});
}
// One 3D ceremony and one drifting painting at a time: an open scene's, else the page's.
function mountCeremony(){
  const host=(story?modal:app).querySelector('[data-ceremony]');
  if(host&&settings.battleView!=='2d'&&!failed3D)ceremony.mount(host,{kind:host.dataset.ceremony,name:state?.name,appearance:state?.soldier?.appearance,
    quality:graphics.mode,reducedMotion:settings.reducedMotion,figureStyle:settings.figureStyle,raise:story?.13:0});else ceremony.release();
}
function mountPainting(){
  const host=paintingHost(story?modal:app,{title:screen==='title',ceremony3D:settings.battleView!=='2d'&&!failed3D});
  if(host)scenePainting.mount(host,{chapter:state?.chapter,quality:graphics.mode,reducedMotion:settings.reducedMotion});else scenePainting.release();
}
// ——— The real-time field (0.40): one per fight, kept between renders. The
// world steps on the page; the chronicle receives it only when it is saved
// (pause, a hidden page, F2) or resolved. ———
let field=null;
// A field's world handed to the field built after it for another view (rebuildField).
let keptField=null;
// The field after a victory (release 14, core/realtime/aftermath.js): walked on the page, never saved. Null, or the
// won encounter being walked and whether its road has already named what is left behind. A reload shows the result.
let walking=null;
const walkingNow=()=>!!walking&&state?.phase==='encounter'&&state.encounter?.id===walking.id&&state.encounter.status==='won'&&Game.isRealtime(state);
// What the field's HUD says while it is walked: the encounter, with the walk's own objective.
const fightBase=()=>!walkingNow()?state.encounter:{...state.encounter,objective:state.archiveReplay?'Look over the field, then take the road back.'
  :'Search the fallen and the chests, then take the road to camp.'};
// Release 12: a real-time battle or chamber fills the window; navigation.overlay names a page-drawn section shown over
// the world on request (the chamber's records), which Esc or its button closes.
function fullWorld(){return !!fieldTarget();}
function togglePageOverlay(name,source=null){
  // Chosen from the Menu: the Menu closes, and the list (or the world) takes the focus here and now.
  if(modal.open){modalFocusPlaced=true;modal.close();}
  navigation.toggle(name,source);render();
  navigation.focusOverlay(field?.element?.querySelector('canvas'));
}
// Esc from the scene closes a page overlay before it opens the Menu.
const menuOrClose=()=>{if(navigation.overlay){togglePageOverlay(navigation.overlay);return;}showNavigation();};
// What the field plays: a fight's saved world, or (a chamber) the Contest itself, which a retry or a load replaces.
const fieldSource=()=>screen==='skirmish'?skirmish.world:chamberMode()?state.encounter:state?.encounter?.realtime?.resume??state?.encounter?.realtime?.world??null;
// A camp walks in real time when its chapter does (and the 3D view is on: 2D parity comes with its own view).
function campMode(){return !!state&&screen==='game'&&state.phase==='camp'&&!state.archiveReplay&&controlsFor(settings,state.chapter)==='realtime'&&!!campFor(state.chapter);}
// A Contest is walked as a chamber once its chapter's chamber exists (chamberFor), in practice too.
function chamberMode(){return !!state&&screen==='game'&&state.phase==='encounter'&&state.encounter?.kind==='contest'&&chamberFor(state.archiveReplay?.controls?{...settings,controlsModel:state.archiveReplay.controls}:settings,state.chapter);}
// What the page's field shows now: a real-time fight, a walkable camp, a chamber, or nothing.
function fieldTarget(){
  if(screen==='skirmish'&&skirmish)return {kind:'field',key:`skirmish:${skirmish.id}`,skirmish:true};
  if(screen==='title'||!state)return null;
  if(Game.isRealtime(state))return {kind:'field',key:`fight:${state.encounter.id}`};
  if(chamberMode())return {kind:'chamber',key:`chamber:${state.encounter.id}`};
  if(campMode())return {kind:'camp',key:campRuntimeKey(state)};
  return null;
}
// The stage's encounter for a camp: its fine map, nothing to fight.
function campBase(world){
  const c=campFor(state.chapter);
  return {id:c.id,kind:'battle',type:'camp',chapter:state.chapter,title:c.title,objective:c.purpose,
    width:world.map.width,height:world.map.height,terrain:world.map.terrain,units:[],weather:null,timeOfDay:'day',
    ...(world.campPresentation?{campPresentation:world.campPresentation}:{})};
}
function mountField(target){
  const host=document.querySelector('#rt-host');if(!host)return;
  if(field&&(field.kind!==target.kind||!field.element.isConnected||(target.kind==='field'&&field.key!==target.key)))disposeField();
  if(field?.failed){
    // A checkpoint retry or a walk after victory may use the same encounter
    // id. Do not put the old result back into a new fight on recovery.
    if(field.owner!==activeSession()||field.key!==target.key||field.source!==fieldSource()||field.walking!==walkingNow())disposeField();
    else if(field.view!==flatView()&&!field.reloading){keptField=field.retained;disposeField();}
    else return;
  }
  if(field){
    if(field.runtime&&target.kind==='field'&&!target.skirmish&&field.source!==fieldSource()){
      // A retry or a load brings another fight here: the same field plays it.
      walking=null;field.source=fieldSource();field.runtime.load(Game.realtimeWorld(state),state.encounter);
      if(state.archiveReplay?.turning||state.encounter.realtime?.resume)field.runtime.keepPaused();
    }else if(field.runtime&&target.kind==='chamber'){
      // A retry, a patron's re-run or a load brings another session of the chamber; otherwise the chamber follows the Contest.
      if(field.source!==fieldSource()){field.source=fieldSource();field.runtime.load(field.makeWorld(state),state.encounter);}else field.runtime.chamberSync();
    }else if(field.runtime&&target.kind==='camp'&&field.key!==target.key){
      // The camp changed (a decision, another encounter ahead): the same field walks the new one, from where the soldier stands.
      const was=field.runtime.world.actors.find(a=>a.id==='hero'),next=Game.createCampWorld(state),hero=next.actors.find(a=>a.id==='hero');
      if(was&&field.chapter===state.chapter)Object.assign(hero,{x:was.x,z:was.z,px:was.x,pz:was.z,fx:was.fx,fz:was.fz});
      field.key=target.key;field.chapter=state.chapter;field.runtime.load(next,campBase(next));refreshCampMarks();
    }else if(field.runtime&&target.kind==='camp')refreshCampMarks();
    mountFieldStage();return;
  }
  const markupState=activeSession();
  host.insertAdjacentHTML('beforeend',fieldMarkup({state:markupState,keymap,kind:target.kind}));
  const element=host.querySelector('.rt-field'),ticket={};watchWorldArea(element);
  // A field built again for another view (rebuildField) takes over the world its predecessor held.
  const kept=keptField?.kind===target.kind&&keptField.key===target.key?keptField:null;keptField=null;
  field={ticket,kind:target.kind,key:target.key,chapter:markupState.chapter,encounterId:markupState.encounter?.id??null,source:fieldSource(),element,runtime:null,retained:kept};
  Promise.all([import('../showcase/realtime-field.js'),import('../core/realtime/chamber-world.js')]).then(([{createRealtimeField,fieldDom},{createChamberWorld}])=>{
    if(field?.ticket!==ticket||!element.isConnected)return;
    // A hearing's chamber has its presiding magistrate at the tribunal.
    const camp=target.kind==='camp',chamber=target.kind==='chamber';field.makeWorld=s=>createChamberWorld(s,{magistrate:Chamber.isHearing(s)});
    const world=kept?.world??(target.skirmish?skirmish.world:camp?Game.createCampWorld(state):chamber?field.makeWorld(state):walkingNow()?Game.createAftermathWorld(state):Game.realtimeWorld(state));
    const base=target.skirmish?skirmish.encounter:camp?campBase(world):chamber?state.encounter:fightBase();
    const cbs=target.skirmish?skirmishCallbacks(markupState):camp?campCallbacks():chamber?chamberCallbacks():fieldCallbacks();
    field.runtime=createRealtimeField({dom:fieldDom(element),world,base,options:settings,keymap,appearance:()=>activeSession()?.soldier?.appearance,
      holdDelay:()=>settings.holdDelay??450,callbacks:cbs,kind:target.kind,recorder:playMetrics});
    field.retained=null;syncSessionControls();handOverNote(field.runtime);
    // A checkpoint is the moment the player returns to. Rebuilding only
    // the view keeps the live clock's state instead.
    if(kept?.paused||state?.archiveReplay?.turning||(!kept&&!target.skirmish&&base.realtime?.resume))field.runtime.keepPaused();
    // A panel may open while the runtime module is still loading. Inherit its
    // pause before attaching a renderer, and leave keyboard focus in the panel.
    if(modal.open&&modal.dataset.stagePause!=='false')field.runtime.pauseFor('panel');
    mountFieldStage();if(camp)refreshCampMarks();if(!modal.open&&(camp||markupState.encounter?.status==='active'||walkingNow()))element.querySelector('canvas')?.focus({preventScroll:true});
    // A chamber built again for another view (the 3D view failing) keeps the conversation that was open: Escape still
    // closes it, rather than opening the Menu, and the failure's notice is the last thing said.
    if(kept?.talking)field.runtime.chamber?.talk(kept.talking,{quiet:true});
  }).catch(error=>fieldFailed(ticket,error));
}
function fieldFailed(ticket,error){
  if(field?.ticket!==ticket||!field.element.isConnected||field.failed)return;
  console.error(error);
  const {element}=field;
  // Freeze a handover as well as a newly created world. A later retry gets
  // the same orders and clock, with no listeners running under the message.
  field.retained=retainField(field)??field.retained;
  field.failed=true;field.owner=activeSession();field.view=flatView();field.walking=walkingNow();field.flatLoading=false;
  field.runtime?.dispose();field.runtime=null;field.flat?.dispose();field.flat=null;
  battleStage.release();worldArea?.disconnect();
  element.dataset.failed='';delete element.dataset.kind;
  element.innerHTML=fieldRecovery({kind:field.kind,skirmish:screen==='skirmish',practice:!!state?.archiveReplay});
  const note=document.querySelector('body>.system-feedback');
  if(floatingNote&&note&&!note.hidden){
    if(floatingNote.problem)element.querySelector('[role="status"]').textContent=note.textContent;
    note.hidden=true;clearTimeout(toastTimer);floatingNote=null;
  }
  syncSessionControls();
  if(!modal.open&&!navigation.overlay){
    const result=element.closest('main')?.querySelector('.rt-result h2');
    (result??element.querySelector('h2')).focus();
  }
}
function retryField(){
  if(!field?.failed||field.reloading)return;
  keptField=field.retained;disposeField();render();
}
async function recoverField(command,button){
  const failed=field;
  if(!failed?.failed||failed.reloading||screen!=='game'||!state||state!==sessions.chronicle()||!failed.element.contains(button))return;
  const note=failed.element.querySelector('[role="alert"]');
  if(command==='export-field'){
    const snapshot=syncFieldIntoChronicle();
    if(!snapshot.ok){note.textContent=snapshot.message;return;}
    await showExport();return;
  }
  // Failed module imports can stick for the lifetime of a document. Only
  // leave on explicit request, with this exact chronicle safely on disk.
  failed.reloading=true;button.disabled=true;
  try{
    const saved=await saveBeforeQuit();
    if(field!==failed||state!==failed.owner||!button.isConnected)return;
    if(saved&&!modal.open&&!saveConflict&&!sessionGate.busy&&!saves.dirty(state)){location.reload();return;}
    note.textContent='Could not confirm the save. Stay on this page and export your save code.';
  }finally{failed.reloading=false;button.disabled=false;}
}
// ——— The chamber (from Chapter VII): its walks, speeches and yields are recorded in the
// chronicle like any Contest command (chamber.js checks them); the field animates what they did. ———
// The guided opening in real time (realtime-lessons.js), while Settings → Guided opening is on.
const lessonFor=kind=>(world,seen)=>settings.guide===false?null:realtimeLesson({state,world,kind,
  seen:kind==='chamber'?{...seen,talked:chamberKnown().size>0}:seen,keymap,progress:settings.lessonProgress});
function rememberExercise(id,complete){settings.lessonProgress=rememberLesson(settings.lessonProgress,id,complete);saveSettings();}
function chamberCallbacks(){
  return {
    lesson:lessonFor('chamber'),onLessonProgress:rememberExercise,onMenu:menuOrClose,onPanel:name=>openPanel(name),onQuickSave:()=>quickSave(),
    chamber:{state:()=>state,apply:chamberApply,known:id=>chamberKnown().has(id),ask:id=>{if(!chamberKnown().has(id)){chamberKnown().add(id);render();}},
      inspect:id=>showModal('Inspect a document',documentPreview(state,id))}
  };
}
function chamberApply(op,beginWalk){
  return new Promise(resolve=>{
    let outcome=null;
    const run=()=>{outcome=op.kind==='walk'?Chamber.walk(state,op.unitId,op.tile):op.kind==='speak'?Chamber.speak(state,op.command):op.kind==='yield'?Chamber.yieldFloor(state)
      :{ok:false,message:'That is not a chamber command.'};
      // The rules have accepted the destination. Show the walk during the
      // transaction. The gate and the in-flight command still await storage.
      if(op.kind==='walk'&&outcome?.ok)beginWalk?.();
      return outcome;};
    const action=op.command?.action??op.command?.kind,tone=op.kind==='walk'?null:op.kind==='yield'?'turn':['threaten','denounce'].includes(action)?'threaten':['promise','agreement'].includes(action)?'agreement':'click';
    Promise.resolve(change(run,{tone,record:op,silent:true,afterRender:()=>resolve(outcome)})).then(()=>resolve(outcome));
  });
}
// A speech from the page's own panels (a case, the policy motion, a precedent, an agreement): through the chamber, so its hour can end.
async function chamberSpeech(command,{afterRender=null,tone='agreement'}={}){
  let outcome=null;
  await change(()=>{outcome=Chamber.speak(state,command);return outcome;},{tone,record:{kind:'speak',command},afterRender:()=>{if(outcome?.ok)field?.runtime?.chamberSync(outcome);afterRender?.();}});
}
// The interests asked about in this chamber: free knowledge, kept for the session and not in the save.
let chamberAsked={key:null,ids:new Set()};
function chamberKnown(){const key=state?.encounter?.id??null;if(chamberAsked.key!==key)chamberAsked={key,ids:new Set()};return chamberAsked.ids;}
function startCampaignEncounter(){
  return change(()=>Game.startEncounter(state,{...(state.chapter===12?{route:state.route||'backer'}:{}),
    ...(controlsFor(settings,state.chapter)==='realtime'?{controls:'realtime'}:{})}),{reset:true});
}
// Practice plays an encounter as the chronicle would: in real time where its chapter does.
function practiceOptions(source,id,options={}){
  const chapter=Game.archiveEncounters(source).find(e=>e.id===id)?.chapter;
  if(options.controls)return options;
  return controlsFor(settings,chapter)==='realtime'?{...options,controls:'realtime'}:options;
}
// ——— Camp: conversations, places and the people with something new to say. ———
function refreshTrackedErrand(){
  const guide=state?errandTracker.read(state):null,grid=screen==='game'&&state?.phase==='camp'&&!state.archiveReplay?app.querySelector('.rt-camp-grid,.camp-grid'):null;
  let host=app.querySelector('#tracked-errand');
  if(!guide||!grid){host?.remove();return;}
  if(!host){host=document.createElement('section');host.id='tracked-errand';host.className='tracked-errand';host.dataset.live='true';host.setAttribute('aria-label','Tracked optional errand');grid.before(host);}
  const html=trackedErrandPanel(guide);if(host._errandMarkup!==html){updatePage(host,html);host._errandMarkup=html;}
}
function trackErrand(id){
  if(!errandTracker.select(state,id)){toast('That errand cannot be tracked in this camp.');return;}
  refreshTrackedErrand();if(modal.open&&modal.dataset.soldier==='mission'){
    showSoldierPanel('mission');modal.querySelector(`[data-cmd="untrack-errand"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  }
  announce(`Tracking ${errandTracker.read(state).title}.`);
}
function untrackErrand(){
  const fromBanner=!!document.activeElement?.closest('#tracked-errand'),id=errandTracker.read(state)?.id;
  errandTracker.clear();refreshTrackedErrand();if(modal.open&&modal.dataset.soldier==='mission'){
    showSoldierPanel('mission');modal.querySelector(`[data-cmd="track-errand"][data-id="${CSS.escape(id??'')}"]`)?.focus({preventScroll:true});
  }
  if(fromBanner)(field?.element?.querySelector('canvas')??app.querySelector('[data-cmd="soldier-panel"][data-id="mission"]'))?.focus();announce('Errand tracking cleared.');
}
function goToErrand(id){
  if(sessionGate.busy){toast('Please wait for the current save to finish.');return;}
  const realtimeCamp=campMode(),runtime=realtimeCamp&&field?.kind==='camp'?field.runtime:null;
  if(realtimeCamp&&!runtime){toast('The camp is still opening. Try again in a moment.');return;}
  const action=errandDestinationAction(state,id,runtime?.world??null);
  if(!action){toast('This errand has no available destination here.');return;}
  if(action.panel){showSoldierPanel(action.panel);return;}
  if(action.tree){showConversation(action.tree);return;}
  if(modal.open)modal.close();
  const outcome=runtime.issue(action.command);
  if(outcome.ok){runtime.follow();announce('Destination queued. Your soldier will walk there when the camp resumes.');}
}
function campCallbacks(){
  return {
    lesson:lessonFor('camp'),onTalk:id=>{const a=field?.runtime?.world.actors.find(x=>x.id===id);if(a?.talk)showConversation(a.talk.tree);},
    // A chest opens its contents (release 11), the way out leaves camp (release 14); other objects their conversation.
    onObject:id=>{const o=field?.runtime?.world.objects.find(x=>x.id===id);if(o?.container){showSoldierPanel('container',o.container);return;}
      if(o?.kind==='exit'){void leaveCamp(o);return;}if(o?.talk)showConversation(o.talk);},
    onMenu:menuOrClose,onPanel:name=>openPanel(name),onHud:world=>{noteVisit(world);refreshMissionPanel();},onQuickSave:()=>quickSave()
  };
}
// Release 14: the way out to the next encounter (camp-world.js campExitFor) leaves through the same departure as
// the gate's March out. While a save runs it waits; whatever is still missing, the sentry says, and nothing
// changes; once the column has marched, a short card names where it is going while that place is built.
async function leaveCamp(o){
  if(sessionGate.busy){toast('Saving… use the way out again in a moment.');return;}
  const problem=Game.departureCheck(state);
  if(problem){toast(`The gate sentry: “${problem}”`,{problem:true});return;}
  await startCampaignEncounter();
  if(state?.phase==='encounter'&&state.encounter?.id===o.exit?.to)showAreaCard({way:o.name,area:o.exit.area});
}
// The card between areas: presentation only, over the page while the next world is built, then gone.
let areaCard=null;
function showAreaCard({way,area}){
  areaCard?.remove();areaCard=null;if(!area)return;
  const card=document.createElement('div');card.className='area-card';card.setAttribute('role','status');
  card.innerHTML=`<p class="area-card-way">${esc(way??'')}</p><p class="area-card-title">${esc(area)}</p>`;
  document.body.append(card);areaCard=card;
  setTimeout(()=>{card.classList.add('is-leaving');setTimeout(()=>{card.remove();if(areaCard===card)areaCard=null;},settings.reducedMotion?0:450);},settings.reducedMotion?1100:1700);
}
function noteVisit(world){
  const place=Game.campPlaceAt(world);if(!place||!state.soldier||Game.campVisited(state).includes(place)||sessionGate.busy)return;
  change(()=>Game.campVisit(state,place),{tone:null,silent:true});
}
// A speech mark over everyone whose conversation offers something new: an errand, a decision, the oath or a reward.
let wayOutSeen={at:null,ready:false};
function refreshCampMarks(){
  const world=field?.runtime?.world;if(!world||field.kind!=='camp')return;const marks={};
  for(const a of world.actors.filter(x=>x.talk))if(Game.campHasNews(state,a.talk.tree))marks[a.id]={text:'“',color:'#f1d38a'};
  field.runtime.setMarks(marks);
  // The way out, marked once nothing keeps the column in camp; said once when it becomes so while the camp is open.
  const wayOut=campWayOut(state,world),at=`${state.chapter}:${state.encounterIndex}`;
  if(wayOutSeen.at!==at)wayOutSeen={at,ready:!!wayOut};
  else if(wayOut&&!wayOutSeen.ready){wayOutSeen.ready=true;announce(`Ready to march: ${wayOut.label} is marked.`);}
  else if(!wayOut)wayOutSeen.ready=false;
  field.runtime.setWayOut?.(wayOut);
  field.runtime.setGuidance?.(campNextTask(state,world));
}
let conversation=null;
function showConversation(treeId,nodeId=null){
  const view=Game.campConversation(state,treeId,nodeId);if(!view){toast('No one answers.');return;}
  showModal(view.speaker,`<p class="dialogue-text">${esc(view.text)}</p><ol class="dialogue-options" aria-label="Replies: press a number">`+
    view.options.map((o,i)=>`<li><button class="dialogue-option ${o.needs.length?'is-dimmed':''}" data-cmd="reply" data-id="${o.index}" ${o.needs.length?'aria-disabled="true"':''}>`+
      `<kbd>${i+1}</kbd> ${o.needs.length?`<span class="dialogue-needs">[${esc(o.needs.join(', '))}]</span> `:''}<span>${esc(o.text)}</span>`+
      `${o.preview.length?` <small>${esc(o.preview.join(' · '))}</small>`:''}</button></li>`).join('')+'</ol>',{pause:true});
  conversation={treeId,nodeId:view.nodeId};modal.dataset.conversation=treeId;
}
async function replyConversation(index){
  if(!conversation)return;const origin=conversation,{treeId,nodeId}=origin;
  const view=Game.campConversation(state,treeId,nodeId),option=view?.options.find(o=>o.index===index);
  if(option?.needs.length){toast(`Needs ${option.needs.join(', ')}.`);return;}
  let outcome=null;
  await change(()=>{outcome=Game.campReply(state,{treeId,nodeId,index});return outcome;},{tone:'click',silent:true,afterRender:()=>{
    if(!outcome?.ok)return;refreshCampMarks();
    // Navigation remains available during persistence. Commit the reply, but
    // do not replace a newer panel (even the same tree reopened at this node).
    if(conversation===origin&&modal.open){
      if(outcome.open){modal.close();if(outcome.open!=='march')followUp(outcome.open);}else if(outcome.next){showConversation(treeId,outcome.next);}else modal.close();
    }
    if(outcome.message)toast(outcome.message);
  }});
  // The gate's March out reply explicitly starts another saved command. Finish
  // this reply's transaction before taking that next step, without queuing input.
  if(outcome?.ok&&outcome.open==='march')await startCampaignEncounter();
}
// What a reply opens next: a panel, the War Council, the practice post, or the march.
function followUp(open){
  if(open==='march'){startCampaignEncounter();return;}
  if(open==='council'){showCouncil();return;}
  if(open==='preparation'){
    // Release 12: the preparation lives in the camp list, which opens over the world for it.
    if(campMode()&&navigation.overlay!=='services'){navigation.overlay='services';render();}
    const section=document.getElementById('camp-preparation');
    if(section){
      section.open=true;
      // close() queues its event. Let the dialog's normal focus restoration
      // and field release finish before handing focus to this destination.
      modal.addEventListener('close',()=>{
        if(section.isConnected&&!modal.open){section.querySelector('summary')?.focus();section.scrollIntoView({block:'nearest'});}
      },{once:true});
    }return;
  }
  if(open==='practice'){showModal('Practice completed encounters',practicePanel(state)||'<p>No completed encounter to practise yet.</p>');return;}
  if(open.startsWith('trainer:')){showSoldierPanel('trainer',open.slice(8));return;}
  showSoldierPanel(open);
}
function showCouncil(){
  const voices=warCouncilAdvisories(state);
  showModal('The War Council',(voices.length?voices.map(a=>`<article class="war-council-card"><div><span class="eyebrow">${esc(a.role)} · ${esc(a.focus)}</span>`+
    `<h4>${esc(a.name)}</h4><blockquote>“${esc(a.quote)}”</blockquote></div></article>`).join(''):'<p>No officers are present to advise you.</p>')+
    '<div class="panel-actions"><button data-cmd="conversation" data-id="table">Back to the table</button></div>');
}
// The camp's map (M): its places, and travel to those already walked to.
function showCampMap(){
  const visited=new Set(Game.campVisited(state));
  showModal('The camp',campMapView(state,field?.runtime?.world)+`<ul class="rt-camp-places">${CAMP_PLACES.map((id,i)=>`<li><span><strong>${i+1}. ${esc(campPlaceName(state.chapter,id))}</strong> <small>${esc(campPlaceHint(state.chapter,id))}</small></span>`+
    `<div class="camp-route-actions"><button data-cmd="camp-walk" data-id="${id}">Walk there</button><button data-cmd="camp-travel" data-id="${id}" ${visited.has(id)||id==='gate'?'':'disabled title="Walk there once to unlock fast travel."'}>${visited.has(id)||id==='gate'?'Fast travel':'Not yet visited'}</button></div></li>`).join('')}</ul>`);
}
function campWalk(place){
  const runtime=field?.kind==='camp'?field.runtime:null,p=runtime?.world?.places?.[place];if(!p)return;
  if(modal.open)modal.close();
  if(navigation.overlay){navigation.overlay='';render();}
  const result=runtime.issue({actorId:runtime.world.heroId,kind:'move',payload:{x:p.x,z:p.z+2}});
  if(result.ok){runtime.follow();announce(`Walking to ${campPlaceName(state.chapter,place)}.`);}
}
function updateCampStatus(){
  const panel=modal.querySelector('[data-camp-report]');if(!panel||!modal.open)return;
  const write=(id,value)=>{
    const p=panel.querySelector('#'+id);
    if(p.textContent!==value)p.textContent=value;
    p.hidden=!value;
  };
  write('camp-save',saveProblem||(saving?'Saving…':lastSaved?'Chronicle saved':memoryOnly?'Playing in memory. Export a save code before closing.':''));
  write('camp-offline',desktop?'All chapters are installed.':offlineNotice({offline,chapterReady:currentChapterOffline,progress:offlineProgress})||'This chapter is not fully downloaded yet.');
  write('camp-art',artProgress);
}
function showCampStatus(){
  if(!campMode())return;
  const chapter=Game.getChapter(state),task=campNextTask(state);
  showModal('Camp status',`<div data-camp-report><p class="eyebrow">Chapter ${roman(chapter.id)} · ${esc(state.rank)}</p>
    <h3>${esc(chapter.encounters[state.encounterIndex]?.title||chapter.title)}</h3>
    <p>${esc(task.label)} · ${esc(task.detail)}</p>
    <p id="camp-save" role="status"></p><p id="camp-offline" role="status"></p><p id="camp-art" role="status"></p>
    <div class="panel-actions"><button data-cmd="saves">Save &amp; load</button>
    <button data-cmd="camp-settings">${desktop?'Save settings':'Saves &amp; offline'}</button></div></div>`,{pause:true});
  updateCampStatus();
}
function goToCampTask(){
  const runtime=field?.kind==='camp'&&field.runtime,task=campNextTask(state,runtime?.world);if(!task)return;
  if(task.panel){if(modal.open)modal.close();navigation.overlay='services';render();return;}
  const command=campTaskCommand(task,runtime?.world);
  if(!command){if(task.tree)showConversation(task.tree);return;}
  if(modal.open)modal.close();
  if(navigation.overlay){navigation.overlay='';render();}
  const result=runtime.issue(command);
  if(result.ok){runtime.follow();announce(task.depart?`Walking to ${task.label.replace(/^The\b/,'the')}. Use it when you are ready.`:`${task.label}. Your soldier will approach when the camp resumes.`);}
}
function campTravel(place){
  const runtime=field?.runtime,p=runtime?.world.places?.[place];if(!p){toast('The camp is not open.');return;}
  if(modal.open)modal.close();const outcome=runtime.issue({actorId:runtime.world.heroId,kind:'travel',payload:{x:p.x,z:p.z+2}});
  if(outcome.ok){runtime.follow();announce(`${campPlaceName(state.chapter,place)}.`);}
}
function mountFieldStage(){
  const runtime=field?.runtime;if(!runtime)return;
  const canvas=field.element.querySelector('canvas'),view=settings.battleView==='2d'||failed3D?'2d':'3d';
  // A canvas keeps the kind of drawing it was first given, 2D or WebGL. A view of the other kind
  // (Settings, or the 3D view failing) gets a new field around the same world, which plays on as it stood.
  if(canvas.dataset.drawn&&canvas.dataset.drawn!==view){rebuildField();return;}
  canvas.dataset.drawn=view;
  // The 2D view (or no WebGL): the same field drawn flat, with the same commands and lists.
  if(view==='2d'){
    battleStage.release();
    if(!field.flat&&!field.flatLoading){
      const mine=field;mine.flatLoading=true;
      import('../showcase/flat-stage.js').then(({FlatStage})=>{
        if(field!==mine||!canvas.isConnected)return;mine.flatLoading=false;
        mine.flat=new FlatStage(canvas,{quality:graphics.mode,onFrame:cost=>{graphics.recordFrame(cost,{hidden:document.hidden,active:!modal.open});field?.runtime?.frameDone(cost,{tier:graphics.mode,visible:!document.hidden&&!modal.open&&!performanceCheck});}});
        mine.flat.setAudio(settings.audio,settings.audioVolume);mine.flat.setReducedMotion(settings.reducedMotion);
        mine.runtime?.attach(mine.flat);canvas.parentElement.dataset.ready='true';
      }).catch(error=>fieldFailed(mine.ticket,error));
    }
    return;
  }
  if(field.flat){field.flat.dispose();field.flat=null;}
  const own=battleStage.mount(canvas,{encounter:runtime.stageView(),chapter:field.chapter??state?.chapter??1,rank:activeSession()?.rank??'Tribune',commendations:{},live:true,input:false,
    quality:graphics.mode,figureStyle:settings.figureStyle,actionCamera:settings.actionCamera!==false,battleRemains:settings.battleRemains!==false,
    adaptiveResolution:settings.adaptiveResolution,motionSpeed:1,holdDelay:settings.holdDelay,reducedMotion:settings.reducedMotion,audio:settings.audio,
    audioVolume:settings.audioVolume,paused:modal.open&&modal.dataset.stagePause!=='false',
    onFrame:cost=>{graphics.recordFrame(cost,{hidden:document.hidden,active:!modal.open});field?.runtime?.frameDone(cost,{tier:graphics.mode,visible:!document.hidden&&!modal.open&&!performanceCheck});},
    onReady:stage=>{if(field?.runtime)field.runtime.attach(stage);}});
  if(own&&runtime.stage!==own)runtime.attach(own);
}
function disposeField(){const old=field;field=null;worldArea?.disconnect();worldArea=null;old?.runtime?.dispose();old?.flat?.dispose();old?.element?.remove();}
// Release 12: the page's own overlays (a fight's result, the chamber's members, the camp's list) open over the world's
// area, between the strip and the bar, which stay in reach. The page notes where that area lies, as the window,
// the text size or the bar change it (--rt-world-top and --rt-world-bottom, from the top and bottom of the page's main).
let worldArea=null;
function watchWorldArea(element){
  worldArea?.disconnect();worldArea=null;
  const workspace=element.querySelector('.rt-workspace'),root=document.documentElement;
  if(!workspace||typeof ResizeObserver!=='function')return;
  const place=()=>{
    const main=element.closest('main');if(!main||!workspace.isConnected)return;
    const m=main.getBoundingClientRect(),w=workspace.getBoundingClientRect();
    root.style.setProperty('--rt-world-top',`${Math.max(0,Math.round(w.top-m.top))}px`);
    root.style.setProperty('--rt-world-bottom',`${Math.max(0,Math.round(m.bottom-w.bottom))}px`);
  };
  worldArea=new ResizeObserver(place);worldArea.observe(workspace);worldArea.observe(element);place();
}
// The field built again around the world it holds: the soldier, the fight, its clock and a pause the
// player chose stand where they were. Only the page's own state (lists, camera, selection) starts afresh.
function rebuildField(){
  const old=field;if(!old?.runtime)return;
  keptField=retainField(old);
  disposeField();const target=fieldTarget();if(target)mountField(target);else keptField=null;
}
// For the automated checks (browser smoke): a read-only view of the fight and the same commands a player gives.
window.__realtime={world:()=>field?.runtime?.world??null,issue:command=>field?.runtime?.issue(command)??{ok:false},paused:()=>field?.runtime?.paused??null};
// The same for a chamber: what the rules hold (read-only) and whether the field is playing the rivals' hour or the division.
window.__chamber={active:()=>chamberMode()&&!!field?.runtime?.chamber,hour:()=>chamberMode()?Chamber.hourView(state):null,
  coalition:()=>chamberMode()?Chamber.coalitionView(state):null,reach:id=>chamberMode()?Chamber.reach(state,id):[],
  unit:id=>chamberMode()?structuredClone(state.encounter.units.find(u=>u.id===id)??null):null,busy:()=>field?.runtime?.chamber?.busy??null,
  talking:()=>field?.runtime?.chamber?.talking??null,pending:()=>field?.runtime?.chamber?.pending??null,stage:()=>field?.runtime?.stage??null,
  // The Command list's own path (chamber-control.js use): a walk, a speech, a conversation or a yield, as a player gives them.
  use:command=>field?.runtime?.chamber?.use(command)??false};
// Keep the chronicle's copy of the fight: the resume point after a pause, a hidden page or a quick save.
// ——— Quick save and the named saves (§3.17). ———
// A picture of the moment for a save: the 2D canvas as it stands, or a frame the 3D stage draws for it.
// Without one the slot shows its number.
function savePicture(){
  try{
    const c=field?.flat?field.element.querySelector('canvas'):null;
    if(c){const t=document.createElement('canvas');t.width=160;t.height=90;t.getContext('2d').drawImage(c,0,0,160,90);return t.toDataURL('image/jpeg',.6);}
    return field?.runtime?.stage?.picture?.(160,90)??null;
  }catch{return null;}
}
function slotSummary(){
  const ch=Game.getChapter(state),e=state.encounter;
  return `Chapter ${roman(state.chapter)} · ${e&&state.phase==='encounter'?e.title:state.phase==='camp'?'In camp':ch.title}`;
}
// Bring the fight in progress into the chronicle first, so the save holds it exactly.
function syncFieldIntoChronicle({pause=false}={}){
  const runtime=field?.runtime,world=runtime?.world??field?.retained?.world;
  if(screen!=='game'||field?.kind!=='field'||!world||!Game.isRealtime(state)||state.encounter.status!=='active'||state.archiveReplay)return {ok:true};
  // Native close can arrive mid-round without opening a menu or hiding the page.
  if(pause&&runtime)setPaused(runtime.clock,true);
  const saved=Game.saveRealtime(state,world);
  if(saved.ok)field.source=fieldSource();
  return saved;
}
const canRetryFile=()=>desktop&&screen==='game'&&state&&!state.archiveReplay&&!memoryOnly&&saveProblem&&!saveConflict;
async function retryFileSave(){
  if(!canRetryFile()||sessionGate.busy)return;
  const snapshot=syncFieldIntoChronicle();if(!snapshot.ok){toast(snapshot.message,{problem:true});return;}
  const saved=await sessionGate.run(()=>persist());
  render();if(modal.open&&modal.dataset.panel==='saves')showSaves();
  toast(saved.ok?'The save file is up to date.':saveProblem,{problem:!saved.ok});
}
const {show:showSaves,quick:quickSave,act:manualSaveAction}=manualSaves({
  modal,showModal,toast,download,desktop,getState:()=>state,summary:()=>state?slotSummary():'',
  fileWarning:()=>canRetryFile()?saveProblem:'',
  capture:()=>{const snapshot=syncFieldIntoChronicle();if(!snapshot.ok)throw new Error(snapshot.message);return savePicture();},
  load:load=>replaceCampaign({load,save:value=>saveLocal(value,{replace:true}),message:'Save loaded.'})
});
// A live field normally keeps its DOM through an autosave. Refresh the
// warning when a background write fails or its next retry succeeds.
async function persistField(){
  const previous=saveProblem,result=await persist();
  if(previous!==saveProblem)render();
  return result;
}
function saveField(world){
  if(!Game.isRealtime(state)||state.encounter.status!=='active'||state.archiveReplay)return;
  const result=world?Game.saveRealtime(state,world):Game.clearResume(state);
  if(!result.ok)return;
  if(field)field.source=fieldSource();
  if(saveConflict||saves.refreshCheckpoint(state)||sessionGate.busy)return;
  sessionGate.run(persistField).catch(error=>{if(error.code!=='SESSION_BUSY')console.error(error);});
}
// A fight's end is handed to the chronicle once a save in progress is done (release 14): refused while the session
// was busy, the result used to wait for a reload. The field is ended and frozen meanwhile; a newer fight replaces it.
function recordFieldEnd(world,waited=0){
  if(sessionGate.busy){if(waited<1200&&field?.runtime?.world===world)setTimeout(()=>recordFieldEnd(world,waited+1),50);return;}
  return change(()=>{const r=Game.resolveRealtime(state,world);if(field)field.source=fieldSource();return r;});
}
function fieldCallbacks(){
  return {
    onHud:world=>soundscape.update(state,screen,world),
    tape:world=>startFieldTape(state,world),
    lesson:lessonFor('field'),onLessonProgress:rememberExercise,onSave:world=>saveField(world),
    // Play resumed: the resume point is discarded on this first tick, so it is never used twice.
    onResume:()=>saveField(null),
    onQuickSave:()=>quickSave(),
    onEnd:world=>recordFieldEnd(world),
    onMenu:menuOrClose,
    onPanel:name=>fieldPanel(name),
    onTalk:id=>fieldTalk(id),
    onLoot:id=>fieldLoot(id),
    // A chest or cache opened on the field (release 11): its window, like a fallen enemy's. After a victory (release
    // 14) the chronicle records an unlocked one open as well (its lid lifts), unless a save is being written; the road
    // out leaves the field.
    onObject:(id,actorId)=>{const world=field?.runtime?.world,o=world?.objects.find(x=>x.id===id);if(!o||actorId!==world.controlled)return;
      if(o.kind==='exit'&&world.aftermath){void leaveField(o);return;}
      if(o.kind!=='container')return;
      showFieldContainer(o);
      if(world.aftermath&&!o.opened&&(!o.lock||o.unlocked)&&!sessionGate.busy)void walkChange(()=>Game.openFieldContainer(state,{objectId:o.id}),`box:${o.id}`,{silent:true});}
  };
}
// The panel keys (guide "Panels"), in the field and in camp.
function openPanel(name){
  if(['kit','character','decorations','company','orders'].includes(name))showSoldierPanel(name==='orders'?'mission':name);
  else if(name==='journal')showJournal();
  else if(name==='chronicle')showSoldierPanel('chronicle');
  // Shift+M in the field arrives as its action's name (map_overlay): it opens the map as M does (release 12).
  else if(['map','overlay','map_overlay'].includes(name))campMode()?showCampMap():showMap();
  else if(name==='options')showSettings();
  // Help opens the guide where the player is: the chamber at its Contests, a fight at its battles, a camp at the campaign.
  else if(name==='help')showHelp(chamberMode()?'political-contests':Game.isRealtime(state)?'battles':campMode()?'the-campaign':undefined);
}
const fieldPanel=name=>openPanel(name);
// The soldier's panels (soldier-views.js): each command goes to Game.soldierCommand,
// and the panel is drawn again with the focus where it was.
let kitSelected=null,soldierPanel=null;
// The inventory's open section in its list mode (narrow windows and 200% text), and what its soldier's figure says.
let inventoryTab=null,soldierPreviewStatus='Preparing the model…';
// The mission orders panel's field intelligence follows the field while it is open (at most once a second).
let missionPanelAt=0;
function refreshMissionPanel(){
  const now=performance.now();if(!modal.open||soldierPanel?.name!=='mission'||modal.dataset.soldier!=='mission'||now-missionPanelAt<1000)return;
  missionPanelAt=now;showSoldierPanel('mission');
}
let soldierPreview=null,soldierPreviewGeneration=0;
// The page's figure of the soldier (the profile card, a promotion, the accession). The page is patched in place, so
// what the figure says is kept for its next render as well as shown: a render with the figure already drawn (a
// Settings change, a save) would otherwise put back "Preparing the model…" under it.
let identityPreview=null,identityCanvas=null,identityGeneration=0,identityKey='',identityStatus='Preparing the model…';
async function mountIdentityPreview(){
  const canvas=app.querySelector('[data-soldier-preview]');
  const key=JSON.stringify([state?.name,state?.rank,state?.chapter,state?.soldier?.appearance,state?.soldier?.worn]);
  if(canvas===identityCanvas&&key===identityKey)return;
  identityGeneration++;identityPreview?.dispose();identityPreview=null;identityCanvas=canvas;identityKey=key;
  const generation=identityGeneration,host=canvas?.closest('.soldier-model'),status=host?.querySelector('[data-preview-status]');
  const say=text=>{if(generation!==identityGeneration)return;identityStatus=text;if(status)status.textContent=text;};
  say('Preparing the model…');
  if(!canvas||!state?.soldier||lightPack(settings))return;
  if(typeof globalThis.WebGLRenderingContext==='undefined'){say('Your equipment remains available in the character panel.');return;}
  try{
    const {mountSoldierPreview}=await import('../showcase/soldier-preview.js');
    if(generation!==identityGeneration||!canvas.isConnected)return;
    const preview=identityPreview=mountSoldierPreview(canvas,{soldier:state.soldier,name:state.name,chapter:state.chapter,rank:state.rank,onError:say});
    for(const button of host.querySelectorAll('[data-preview-turn]'))button.onclick=()=>preview.rotate(Number(button.dataset.previewTurn)*Math.PI/6);
    host.querySelector('[data-preview-reset]').onclick=()=>preview.reset();
    host.querySelector('[data-preview-detail]').onclick=()=>{preview.inspectFace?.();canvas.scrollIntoView({block:'start',behavior:'instant'});};
    await preview.ready;
    if(canvas.dataset.preview!=='unavailable')say('Your soldier, carrying the kit earned in this chronicle.');
  }catch{say('Your equipment remains available in the character panel.');}
}
function disposeSoldierPreview(){soldierPreviewGeneration++;soldierPreview?.dispose();soldierPreview=null;}
async function showSoldierPreview(){
  const canvas=modal.querySelector('[data-soldier-preview]');
  // The inventory is patched in place: what the figure says is kept for its next render as well as shown.
  const say=text=>{soldierPreviewStatus=text;const status=modal.querySelector('[data-preview-status]');if(status)status.textContent=text;};
  soldierPreviewStatus='Preparing the model…';
  if(!canvas||lightPack(settings))return;const generation=soldierPreviewGeneration,listed=modal.querySelector('.inventory')?'around him':'below';
  if(typeof canvas.getContext!=='function'||typeof globalThis.WebGLRenderingContext==='undefined'){
    say(`Your equipped items are listed ${listed}.`);return;
  }
  try{
    const {mountSoldierPreview}=await import('../showcase/soldier-preview.js');
    if(generation!==soldierPreviewGeneration||!modal.open||!canvas.isConnected)return;
    const recruit=!!modal.querySelector('[data-appearance]');
    const preview=soldierPreview=mountSoldierPreview(canvas,{soldier:recruit?createSoldier(recruitChoice()):state.soldier,name:recruit?'Your recruit':state.name,chapter:recruit?1:state.chapter,rank:recruit?'Tiro':state.rank,uncovered:recruit,cloaked:recruit,
      reducedMotion:settings.reducedMotion,onError:text=>{if(generation===soldierPreviewGeneration)say(text);}});
    for(const button of modal.querySelectorAll('[data-preview-turn]'))button.onclick=()=>preview.rotate(Number(button.dataset.previewTurn)*Math.PI/6);
    const reset=modal.querySelector('[data-preview-reset]');if(reset)reset.onclick=()=>preview.reset();
    const detail=modal.querySelector('[data-preview-detail]');if(detail)detail.onclick=()=>{preview.inspectFace?.();canvas.scrollIntoView({block:'start',behavior:'instant'});};
    await preview.ready;
    if(generation===soldierPreviewGeneration&&canvas.dataset.preview!=='unavailable')say(listed==='around him'?'Drag or use the arrows to turn him.':'Drag or use the arrows to inspect your equipped outfit.');
  }catch{if(generation===soldierPreviewGeneration)say(`Model unavailable. Your equipped items are listed ${listed}.`);}
}
function showSoldierPanel(name,arg=null){
  if(!state)return;
  // A chamber's world is its people, not a fight: the panels read the chronicle there.
  const samePanel=modal.open&&modal.dataset.soldier===name&&(soldierPanel?.arg??null)===(arg??null),openDetails=samePanel?[...modal.querySelectorAll('details[id][open]')].map(el=>el.id):[],scroll=samePanel?modal.scrollTop:0;
  const world=field&&field.kind!=='chamber'?field.runtime?.world??null:null,spoils=world?world.spoils.map(x=>x.itemId):state.encounter?.staged?.spoils??[];
  if(!samePanel){kitSelected=null;inventoryTab=null;}
  // Release 13: the kit, the traders, a camp chest, the fallen and a field's cache open the one inventory, with what
  // they bring beside the pack.
  const loot=name==='loot'?lootSide(arg):null;
  const inventory=title=>()=>[title,kitPanel(state,{light:lightPack(settings),selected:kitSelected,spoils,other:loot??otherFor(name,arg),tab:inventoryTab,previewStatus:soldierPreviewStatus,
    documents:name==='kit'&&chamberMode()?Chamber.hearingDocuments(state):[]})];
  const panels={kit:inventory('Equipment'),character:()=>['Training',soldierCharacterPanel(state)],
    decorations:()=>['Decorations & titles',decorationsPanel(state)],company:()=>['Company & standing orders',soldierCompanyPanel(state,{world})],
    orders:()=>['Standing orders',ordersEditor(state,arg)],'squad-orders':()=>[`${(state.company?.find(v=>v.id===arg)?.name??'The').split(' ').at(-1)}’s squad: standing orders`,squadOrdersEditor(state,arg)],
    quartermaster:inventory(SHOPS.quartermaster.title),trader:inventory(SHOPS.trader.title),smith:inventory(SHOPS.smith.title),
    container:inventory(Game.campContainerView(state,arg)?.container.name??'Container'),loot:inventory(loot?.title??'Search'),
    trainer:()=>[trainerName(state,arg),trainerPanel(state,arg)],
    adopt:()=>['Your soldier’s training',adoptPanel(state,{light:lightPack(settings),grants:Object.fromEntries(['legionary','explorator','librarius'].map(p=>[p,tpAuditTotal(Math.max(0,...(state.completed??[])),p)]))})],
    mission:()=>['Mission orders',missionOrdersPanel(state,{world,requirements:requirements(),trackedErrand:errandTracker.read(state)?.id})],chronicle:()=>['The chronicle',chroniclePanel(state,storyMode())]};
  const [title,body]=(panels[name]??panels.character)();
  const tabs=['kit','character','company','decorations'],nav=tabs.includes(name)?`<nav class="soldier-sections" aria-label="Soldier sections">${[['kit','Equipment'],['character','Training'],['company','Company'],['decorations','Honours']].map(([id,label])=>`<button data-cmd="soldier-panel" data-id="${id}"${name===id?' aria-current="page"':''}>${label}</button>`).join('')}</nav>`:'';
  const isInventory=INVENTORY_PANELS.includes(name)&&!!state.soldier;
  if(samePanel&&(name==='mission'||isInventory)){
    // Live intelligence must not replace Back/Close underneath a click or
    // refocus the heading every second. Keep the dialog and patch its contents.
    // The inventory is patched too, so its soldier's figure keeps its canvas and
    // the focused piece stays focused (release 13).
    const active=document.activeElement;
    updatePage(modal.querySelector('.modal-body'),isInventory?nav+body:body);
    for(const id of openDetails){const el=modal.querySelector(`#${CSS.escape(id)}`);if(el)el.open=true;}
    modal.scrollTop=scroll;
    if(isInventory){soldierPreview?.setSoldier?.(state.soldier);inventoryInput.refresh();
      if(active&&!active.isConnected)modal.querySelector('[data-key="inv-details"] button:not([disabled]),.pack-grid .pack-item,#panel-title')?.focus({preventScroll:true});}
    return;
  }
  const active=document.activeElement,keep=modal.open&&modal.contains(active)?['cmd','kind','uid','place','attribute','course','item','companion','preset','id']
    .map(k=>active.dataset?.[k]!==undefined?`[data-${k}="${CSS.escape(active.dataset[k])}"]`:'').join(''):'';
  showModal(title,nav+body,{back:['orders','squad-orders'].includes(name)?'company':'menu',pause:name==='chronicle'});soldierPanel={name,arg};modal.dataset.soldier=name;
  if(isInventory)modal.dataset.inventory='true';
  if(!modal.querySelector('[data-appearance]'))void showSoldierPreview();
  for(const id of openDetails){const el=document.getElementById(id);if(el)el.open=true;}
  if(samePanel)modal.scrollTop=scroll;
  if(keep){const again=modal.querySelector(keep);if(again&&!again.disabled)again.focus({preventScroll:true});}
}
function soldierAct(command){
  return change(()=>Game.soldierCommand(state,command),{tone:'click',afterRender:()=>{if(soldierPanel)showSoldierPanel(soldierPanel.name,soldierPanel.arg);}});
}
function fieldTalk(id){
  const world=field?.runtime?.world,person=world?.actors.find(a=>a.id===id);if(!person)return;
  showModal(person.name,`<p>${esc(person.talk?.line??`${person.name} nods. “Keep your shield up.”`)}</p>`);
}
function fieldLoot(id){
  const world=field?.runtime?.world,body=world?.actors.find(a=>a.id===id);if(!body)return;
  showLoot(body);
}
// The items already chosen from this body in the take waiting for the next tick (while paused, the window's choices wait there).
function pendingTake(world,bodyId){return [...world.queue].reverse().find(c=>c.kind==='take'&&c.actorId===world.controlled&&c.payload.targetId===bodyId)?.payload.items??[];}
// What a fallen man or a field's cache still holds, beside what this fight's take waits to carry off (arg "body:<id>"
// or "box:<id>"), for the inventory's other side; null once the world or the thing is gone.
function lootSide(arg){
  const world=field?.runtime?.world;if(!world||typeof arg!=='string')return null;
  if(arg.startsWith('body:')){const body=world.actors.find(a=>a.id===arg.slice(5));if(!body)return null;
    return {kind:'loot',title:`Search ${body.name}`,id:body.id,left:[...(body.loot??[])],pending:[...pendingTake(world,body.id)],cmd:'rt-take',empty:'Nothing left worth taking.'};}
  if(arg.startsWith('box:')){const o=world.objects.find(x=>x.id===arg.slice(4));if(!o)return null;
    // After a victory (release 14) a chest still locked opens with its key, once taken here, or by force.
    const hero=world.actors.find(a=>a.id===world.heroId),need=Object.entries(o.lock?.force??{});
    const lock=world.aftermath&&o.lock&&!o.unlocked?{key:o.lock.key,force:o.lock.force??{},hasKey:world.spoils.some(x=>x.itemId===o.lock.key),
      strong:need.length>0&&need.every(([k,v])=>(hero?.attributes?.[k]??0)>=v)}:null;
    return {kind:'loot',title:o.name,id:o.id,left:[...(o.contents??[])],pending:[...pendingTakeFrom(world,o.id)],cmd:'rt-take-from',empty:'It is empty.',lock};}
  return null;
}
function showLoot(body){
  if(!field?.runtime?.world)return;
  showSoldierPanel('loot',`body:${body.id}`);
}
function takeLoot(bodyId,itemId){
  const runtime=field?.runtime,world=runtime?.world,body=world?.actors.find(a=>a.id===bodyId);if(!body)return;
  if(world.aftermath){void walkChange(()=>Game.takeSpoils(state,{bodyId,items:itemId==='*'?[...(body.loot??[])]:[itemId]}),`body:${bodyId}`);return;}
  const pending=pendingTake(world,bodyId),left=[...body.loot];for(const id of pending)left.splice(left.indexOf(id),1);
  const items=itemId==='*'?[...pending,...left]:[...pending,itemId];
  if(!runtime.issue({actorId:world.controlled,kind:'take',payload:{targetId:bodyId,items}}).ok)return;
  showLoot(body);
  // Running, the take happens on the next tick: show what is left once it has.
  if(!runtime.paused)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(modal.open&&soldierPanel?.name==='loot'&&soldierPanel.arg===`body:${bodyId}`)showLoot(body);}));
}
// A battlefield chest or cache (release 11): what is left inside beside the take waiting for the next tick.
function pendingTakeFrom(world,objectId){return [...world.queue].reverse().find(c=>c.kind==='takeFrom'&&c.actorId===world.controlled&&c.payload.objectId===objectId)?.payload.items??[];}
function showFieldContainer(o){
  if(!field?.runtime?.world)return;
  showSoldierPanel('loot',`box:${o.id}`);
}
function takeFromField(objectId,itemId){
  const runtime=field?.runtime,world=runtime?.world,o=world?.objects.find(x=>x.id===objectId);if(!o)return;
  if(world.aftermath){void walkChange(()=>Game.takeFromContainer(state,{objectId,items:itemId==='*'?[...(o.contents??[])]:[itemId]}),`box:${objectId}`);return;}
  const pending=pendingTakeFrom(world,objectId),left=[...o.contents];for(const id of pending)left.splice(left.indexOf(id),1);
  const items=itemId==='*'?[...pending,...left]:[...pending,itemId];
  if(!runtime.issue({actorId:world.controlled,kind:'takeFrom',payload:{objectId,items}}).ok)return;
  showFieldContainer(o);
  if(!runtime.paused)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(modal.open&&soldierPanel?.name==='loot'&&soldierPanel.arg===`box:${objectId}`)showFieldContainer(o);}));
}
function resetSelection(){
  selected='hero';action=null;target=null;orderDestination=null;focusTile=null;
  walking=null;keptField=null;pendingMotion=null;pendingReplay=null;navigation.reset();
}
function enterPractice(sandbox){
  if(!sessions.enterPractice(sandbox))return;
  resetSelection();
  modal.close();render();
}
// Practice over: the chronicle as it was left.
function exitArchive(){
  if(!sessions.exitPractice())return;
  resetSelection();render();
  toast('Returned from the Archive to your active chronicle.');
}
// ——— The field after a victory (release 14, core/realtime/aftermath.js) ———
// Walk the field: the same field plays the won fight's world again, peaceful, until the road is taken. A field still
// opening (its code loading) starts on the walked field instead, since mountField builds it from `walking`: a click
// made as soon as the result shows is not lost.
function walkField(){
  if(field&&field.kind!=='field'){toast('There is no field to walk here.');return;}
  const world=Game.createAftermathWorld(state);if(!world){toast('There is no won field to walk.');return;}
  walking={id:state.encounter.id,warned:false};if(field?.runtime)field.runtime.load(world,fightBase());render();
  field?.element.querySelector('canvas')?.focus({preventScroll:true});
  announce(state.archiveReplay?'Practice: look over the field, then take the road back.':'The field is yours. Search the fallen and the chests, then take the road to camp.');
}
// Back to the result: the field shows the fight as it ended.
function endWalk(){
  walking=null;if(field?.runtime&&field.kind==='field'&&Game.isRealtime(state))field.runtime.load(Game.realtimeWorld(state),state.encounter);render();
}
// A search or a take on the walked field is the chronicle's (game.js): the walking field follows it, and the window
// it came from (body:<id> or box:<id>) shows what is left while it is still the one open. A window closed, or another
// opened, while the change was saving stays as the player left it: reopening it would pause the field again.
function walkChange(run,panel,{silent=false}={}){
  const showing=()=>modal.open&&soldierPanel?.name==='loot'&&soldierPanel.arg===panel;
  return change(()=>{const r=run(),world=field?.runtime?.world;if(r.ok&&world?.aftermath)Game.syncAftermath(world,state);return r;},
    {silent,afterRender:()=>{if(panel&&field?.runtime?.world?.aftermath&&showing())showSoldierPanel('loot',panel);}});
}
// The road out: the first time anything worth taking is still on the field it names what, and the next time it
// records the result as Continue does (a second record is refused by the chronicle). In Practice it goes back.
async function leaveField(o){
  if(sessionGate.busy){toast('Saving… take the road again in a moment.');return;}
  if(state.archiveReplay){walking=null;exitArchive();return;}
  const left=Game.fieldUnsearched(state);
  if(left.length&&walking&&!walking.warned){walking.warned=true;
    toast(`Still on the field: ${left.slice(0,4).map(u=>u.kind==='body'?`${u.name} (fallen)`:u.name).join(', ')}${left.length>4?` and ${left.length-4} more`:''}. Take the road again to leave it.`,{problem:true});return;}
  walking=null;const chapter=state.chapter;
  await change(()=>library.commit(state),{reset:true,tone:'promotion'});
  // A scene of the story that opens over the camp takes the card's place.
  const told=settings.storyScenes!==false&&storyDue(state);
  if(state?.phase==='camp'&&state.chapter===chapter&&!told)showAreaCard({way:o.name,area:campFor(chapter)?.title});
}
function stopMotion(){
  battleStage.stop();const stop=cancelMotion,stopAmbient=cancelAmbient;cancelMotion=null;cancelAmbient=null;if(stop)stop();currentAnimation=null;
  if(stopAmbient)stopAmbient();ambientTime=null;
}
function startAtmosphere(canvas=document.querySelector('#battle-board'),encounter=state?.encounter){
  if(uses3D()||!canvas?.isConnected||modal.open||document.hidden||state?.encounter!==encounter)return;
  cancelAmbient?.();
  cancelAmbient=playAmbientScene(canvas,{continuous:true,reducedMotion:settings.reducedMotion,quality:graphics.mode,onFrame:time=>{
    ambientTime=time;if(canvas.isConnected&&document.querySelector('#battle-board')===canvas&&state?.encounter===encounter&&!currentAnimation)paint();
  }});
}
function paint(animation=null){
  if(document.hidden||screen==='title'||!state?.encounter)return;
  const canvas=document.querySelector('#battle-board');if(!canvas?.isConnected)return;
  if(uses3D())return;
  const started=performance.now();
  drawBattle(canvas,state.encounter,selected,targets(),focusTile,state.chapter,
    {action,target,hover:hoverTile,route:animation?null:routeAt(hoverTile),reach:animation?[]:reach(),grid:showGrid,animation,ambientTime,quality:graphics.mode,
      maxPixelRatio:graphics.profile.maxPixelRatio});
  graphics.recordFrame(performance.now()-started,{hidden:document.hidden,active:true});
}
// Keep the current camp or fight visible while optional models download.
// A late reply must not switch the view after another request or chapter.
let viewRequest=0;
async function switchView(value){
  const chapter=state?.chapter,choice=++viewRequest,next={...settings};
  if(!chooseView(next,value))return;
  if(lightPack(settings)&&value!=='light'&&!offline&&chapter&&offlineWorker){
    const ready=await ensureView({worker:offlineWorker,messages:navigator.serviceWorker,chapter,view:packView(next),
      onProgress:percent=>{if(choice===viewRequest){offlineProgress=`Downloading 3D inspection · ${percent}%`;updateLoadingStatus();}}});
    if(choice!==viewRequest)return;
    offlineProgress='';updateLoadingStatus();
    if(chapter!==state?.chapter||!ready){
      const select=document.getElementById('battle-view');if(select)select.value='light';
      toast('Kept lightweight view. Reconnect and select the view again to finish downloading.');return;
    }
  }
  chooseView(settings,value);failed3D=false;saveSettings();render();
  if(modal.open&&modal.dataset.inventory&&soldierPanel){
    showSoldierPanel(soldierPanel.name,soldierPanel.arg);
    if(!lightPack(settings)&&!soldierPreview)void showSoldierPreview();
  }
  if(value==='light')announce('Lightweight tactical view. Choose a different view under Graphics to download the models.');
}
function updateLoadingStatus(){
  const regions=[['art-loading-status',artProgress],
    ['offline-status',offlineNotice({offline,chapterReady:currentChapterOffline&&!!state,progress:offlineProgress})]];
  for(const [id,text]of regions){
    let node=document.getElementById(id);
    if(!node&&text){
      node=document.createElement('div');node.id=id;node.className='offline-banner';node.setAttribute('role','status');
      document.querySelector('.topbar')?.after(node);
    }
    if(node){node.textContent=text;node.hidden=!text;
      // On the camp strip's line (campaign-views.js worldCampBar) a long notice ends in an ellipsis: its tooltip is the whole.
      if(node.classList.contains('world-line-status')){if(text)node.title=text;else node.removeAttribute('title');}}
  }
  updateCampStatus();
  const progress=document.querySelector('#settings-offline-status');
  if(progress)progress.textContent=offline?`${allChapters.charAt(0).toUpperCase()+allChapters.slice(1)} are available offline.`:offlineProgress||(currentChapterOffline&&state?`Chapter ${roman(state.chapter)} `+
    `is available offline in this view. Changing views may need a connection.`:'The current chapter is not fully cached yet.');
}
// The offline pack follows the view: a change to the 2D view or painted figures requests the chapter's 2D art.
function requestCurrentChapter({allowTitle=false}={}){
  const key=state&&`${state.chapter}:${offlineView()}`;
  if(!offlineWorker||(screen==='title'&&!allowTitle)||!state||cachedChapterRequest===key)return;
  cachedChapterRequest=key;currentChapterOffline=offline;
  if(!fullDownloadRequested)offlineProgress='';
  const request=chapterRequest(state.chapter);
  offlineWorker.postMessage({type:'cache-chapter',...request});
  offlineWorker.postMessage({type:'offline-status',...request});
}
function prepareChapterArt({retry=false,allowTitle=false}={}){
  if((screen==='title'&&!allowTitle)||!state)return;
  const chapter=state.chapter,key=`${chapter}:${offlineView()}`;
  if(loadedArtChapter!==key){
    loadedArtChapter=key;currentChapterOffline=offline;const request=++artRequest;
    prefetchChapter(chapter,
      {retry,next:!lightPack(settings),skip:path=>!viewDecodes(path,{flat:flatView(),painted:settings.figureStyle==='painted'}),
        shouldPrefetchNext:()=>request===artRequest&&screen!=='title'&&!document.hidden,
        onProgress:progress=>{if(request!==artRequest)return;artProgress=progress.completed<progress.total?`Preparing `+
      `chapter artwork · ${progress.completed}/${progress.total}`:progress.failed?'Some artwork is unavailable. Readable tactical '+
      'symbols remain available.':'';updateLoadingStatus();}}).then(()=>{if(request===artRequest)offlineWorker?.postMessage({type:'offline-status',...chapterRequest(chapter)});});
  }
  requestCurrentChapter({allowTitle});updateLoadingStatus();
}
let boardInput=null; // {board,binding}: the board keeps its bindings through page updates
function bindBoard(){
  const board=document.querySelector('#battle-board');if(!board||!state.encounter)return;
  if(boardInput?.board===board){boardInput.binding.configure({holdDelay:settings.holdDelay});return;}
  boardInput?.binding.dispose();
  boardInput={board,binding:bindBoardInput(board,{threeD:uses3D(),holdDelay:settings.holdDelay,current:()=>hoverTile,
    pick:(x,y)=>pickBattlePoint(board,state.encounter,x,y),
    inside:p=>{const e=state.encounter;return p.x>=0&&p.y>=0&&p.x<e.width&&p.y<e.height;},
    hover:point=>{boardHover(point);board.style.cursor=point?'pointer':'default';paint(currentAnimation);},
    select:selectPoint,cancel:cancelCommand,activate:()=>selectPoint(focusTile||selectedUnit()),
    step:([dx,dy])=>{
      const e=state.encounter,from=focusTile??selectedUnit();
      focusTile={x:Math.max(0,Math.min(e.width-1,from.x+dx)),y:Math.max(0,Math.min(e.height-1,from.y+dy))};
      boardHover(focusTile);if(uses3D())battleStage.stage?.setSelection(selected,targets(),focusTile);paint();
      announce(cursorAnnouncement(state.encounter,focusTile,routeAt(focusTile)));
    }})};
  board.dataset.bound='true';
}
async function confirmCommand(){
  const c=command();
  if(c&&Game.preview(state,c).ok){
    const callout=Game.companionCallout(state.encounter,c)||Game.delegateCallout(state.encounter,c);
    await change(()=>{const res=Game.act(state,c);if(res?.ok&&callout)res.message=`${res.message} `+
  `· ${callout.speaker} (${callout.rankTitle||callout.bloc}): “${callout.text}”`;return res;},{tone:action,command:c,clearSelection:true});
  }
}
function chooseAction(next){
  action=next;target=null;orderDestination=null;
  const legal=targets(),atFocus=legal.find(t=>samePoint(t,focusTile));
  if(atFocus)target=atFocus;else if(legal.length===1)target=legal[0];
  render();if(target)announce(Game.preview(state,command()).message);
}
// One click walks: the ordinary legal move command, so the rules check it, the
// save records it and Undo Move can take it back until the unit acts.
async function walk(intent){
  action='move';target=intent.target;orderDestination=null;feedback='';
  const c=command();if(!c||!Game.preview(state,c).ok){action=null;target=null;render();return;}
  await change(()=>{const res=Game.act(state,c);if(res?.ok)res.message=walkMessage(c,intent,controlKeys(settings.keyBindings).undo);return res;},
    {tone:'move',command:c,clearSelection:true});
}
function cancelCommand(){action=null;target=null;orderDestination=null;feedback='';render();announce('Command cancelled. No action was spent.');}
function selectPoint(point){
  if(sessionGate.busy)return;
  const intent=directIntent(state,{selected,action,target,point,moveOnClick:!settings.confirmMoves});if(intent.kind==='none')return;
  focusTile={x:point.x,y:point.y};hoverTile=null;
  if(intent.kind==='move'){walk(intent);return;}
  if(intent.kind==='confirm'){confirmCommand();return;}
  if(intent.kind==='select'){selected=intent.unitId;action=null;target=null;orderDestination=null;feedback='';render();return;}
  if(intent.kind==='preview'){
    action=intent.action;target=intent.target;orderDestination=null;feedback='';render();
    announce(Game.preview(state,command()).message+' Activate the target again, or use Confirm.');return;
  }
  const said=pointAnnouncement(state.encounter,point,routeAt(point));
  action=null;target=null;orderDestination=null;render();announce(said);
}
const persist=()=>saves.persist(state);
async function change(fn,{reset=false,tone='click',turn=false,silent=false,command:issuedCommand=null,record=null,clearSelection=false,afterRender=null}={}){
  if(sessionGate.busy){toast('Please wait for the current save to finish.');return;}
  if(saveConflict){toast(saveProblem);return;}
  return sessionGate.run(async()=>{
    stopMotion();
    replay.stop();
    try{
      const accepted=beforeOrder(state,record??issuedCommand);
      const before=snapshotEncounter(state.encounter),commandSnapshot=issuedCommand?structuredClone(issuedCommand):null,result=fn();
      if(result?.ok===false){render();afterRender?.();toast(result.message,{problem:true});return;}
      accepted?.();
      if(record&&chamberMode())playMetrics.order();
      if(reset){pendingMotion=null;feedback='';selected='hero';action=null;target=null;orderDestination=null;focusTile=null;}
      else{
        const after=snapshotEncounter(state.encounter);pendingMotion={before,after,command:commandSnapshot};
        if(turn)pendingReplay=turnReplaySteps(before,after,state.encounter?.turnEvents||[]);
      }
      if(clearSelection){action=null;target=null;orderDestination=null;}
      const saved=await persist();
      // An unavailable optional library cannot roll back a career or
      // overwrite the primary save failure message.
      const stored=await library.flush({memoryOnly:memoryOnly||!saved.ok});
      if(state?.archiveReplay?.challenge&&state.encounter?.status!=='active')showBest(state,await library.score(state));
      if(tone&&!(uses3D()&&issuedCommand)){
        const status=state.encounter?.status;const cue=before?.status==='active'&&status&&status!=='active'?(status==='won'?'victory':'defeat'):tone;
        sound(cue,settings.audio,settings.audioVolume);
      }
      render();
      afterRender?.();
      if(!saved.ok)toast(saveProblem);
      else if(!stored)toast('Result recorded. This device could not store the practice departure. Free practice remains available.');
      else if(result?.message&&!silent)toast(result.message);
    }catch(error){toast(`The action could not be completed: ${error.message}`);console.error(error);}
  });
}
function refreshOpenLedger(){if(modal.open&&modal.dataset.panel==='obligations-alliances')showLedger();}
// `prepare` sets what the new chronicle's first page needs (New Game's play mode), once it has replaced the old one.
async function replaceCampaign({load,save,message,prepare=null}){
  const result=await saves.replace({load,save,prepare});
  if(result.busy)toast('Please wait for the current save to finish.');
  else if(result.ok)toast(result.warning||message,{problem:!!result.warning});
  else{if(result.error.code!=='PAST_DEMO')render();toast(result.error.message);}
  return result;
}
let modalReturn=null,modalFocusPlaced=false;
// `scene` gives the whole window to the body, which brings its own heading and buttons (story-scene.js).
function showModal(title,body,{menu=false,back='menu',pause=false,scene=false}={}){
  const panelId=title.toLowerCase().replace(/[^a-z]+/g,'-');
  const samePanel=modal.open&&modal.dataset.panel===panelId;
  const openDetails=samePanel?[...modal.querySelectorAll('details[id][open]')].map(el=>el.id):[];
  // Replacing a dialog ends its local interaction. A Menu exit must not keep a
  // hidden conversation's save restriction or a mission panel's refresh hook.
  if(!samePanel){conversation=null;soldierPanel=null;delete modal.dataset.conversation;delete modal.dataset.soldier;delete modal.dataset.inventory;inventoryInput.cancel();}
  if(scene){modal.dataset.scene='true';modal.setAttribute('aria-describedby','scene-words');}else{story=null;delete modal.dataset.scene;modal.removeAttribute('aria-describedby');}
  disposeSoldierPreview();
  // The Menu, a conversation and the chronicle always pause the world (release 12); other panels follow
  // Pause in panels. A live 3D world advances with its renderer, so both must follow this choice.
  const pauseWorld=menu||pause||settings.panelPause!==false,stagePause=!field?.runtime||pauseWorld;
  modal.dataset.stagePause=String(stagePause);
  stopMotion();pendingMotion=null;replay.stop();battleStage.pause(stagePause);if(pauseWorld)field?.runtime?.pauseFor('panel');
  if(!modal.open){const el=document.activeElement;modalReturn={element:el,cmd:el?.dataset?.cmd,id:el?.id};}
  modal.dataset.panel=panelId;
  modal.setAttribute('aria-labelledby','panel-title');modal.removeAttribute('aria-label');
  const returnButton=back?`<button class="text-link modal-back" ${back==='company'?'data-cmd="soldier-panel" data-id="company"':'data-cmd="menu"'}>← ${back==='company'?'Company':'Menu'}</button>`:'';
  modal.innerHTML=scene?body:`<div class="modal-head"><div>${returnButton}<h2 id="panel-title" tabindex="-1">${esc(title)}</h2>`+
    `</div><button class="ghost modal-close" data-cmd="close-modal" aria-label="Close panel">Close <kbd>Esc</kbd></button></div><div class="modal-body">${body}</div>`;
  rememberPage(modal);
  syncSessionControls();
  for(const id of openDetails){const detail=document.getElementById(id);if(detail?.tagName==='DETAILS')detail.open=true;}
  modal.scrollTop=0;if(!modal.open)modal.showModal();
  modal.querySelector(scene?'[data-cmd="scene-next"]':'#panel-title').focus({preventScroll:true});
  if(modal.querySelector('[data-appearance]'))void showSoldierPreview();
}
// ——— Remapping a key (Settings → Controls): Change listens for the next key pressed. ———
let rebinding=null;
const actionName=action=>KEY_GROUPS.flatMap(([,rows])=>rows).find(([a])=>a===action)?.[1]??action;
function startRebind(action){
  if(!keymap[action])return;rebinding=action;const row=modal.querySelector(`.key-row[data-action="${CSS.escape(action)}"]`);row?.classList.add('listening');
  const b=row?.querySelector('[data-cmd="rebind"]');if(b)b.textContent='Press a key…';
  const status=modal.querySelector('#rebind-status');if(status)status.textContent=`Press the new key for ${actionName(action)}, or Esc to cancel.`;
}
function finishRebind(message,{problem=false}={}){
  const action=rebinding;rebinding=null;const top=modal.scrollTop;showSettings('controls');keysOpen();
  const row=modal.querySelector(`.key-row[data-action="${CSS.escape(action)}"]`);const group=row?.closest('details');if(group)group.open=true;modal.scrollTop=top;
  const status=modal.querySelector('#rebind-status');if(status){status.textContent=message;status.classList.toggle('warning',problem);}
  announce(message);modal.querySelector(`.key-row[data-action="${CSS.escape(action)}"] [data-cmd="rebind"]`)?.focus({preventScroll:true});
}
// The key list stays open while the player is remapping.
const keysOpen=()=>{const list=modal.querySelector('details.key-map');if(list)list.open=true;};
// The shared map changes in place: the field's keys, bars and hints follow at once.
function useKeymap(next){
  for(const action of Object.keys(keymap))keymap[action]=[...next[action]];settings.realtimeKeys=keymapChanges(keymap);saveSettings();
  if(field)relabelField(field.element,{state:activeSession(),keymap,kind:field.kind});field?.runtime?.relabel?.();
}
document.addEventListener('keydown',event=>{
  if(!rebinding)return;
  // A modifier alone waits for the key it modifies.
  if(['Shift','Control','Alt','Meta','AltGraph'].includes(event.key))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(event.key==='Escape'){finishRebind(`${actionName(rebinding)} is unchanged.`);return;}
  const binding=eventBinding(event);if(!binding){finishRebind(`Ctrl, Cmd and Alt belong to the browser. ${actionName(rebinding)} is unchanged.`,{problem:true});return;}
  const action=rebinding,r=remapAction(keymap,action,binding);
  if(r.problem){finishRebind(`${r.problem} ${actionName(action)} is unchanged.`,{problem:true});return;}
  const holder=Object.keys(keymap).find(a=>a!==action&&keymap[a].includes(binding));useKeymap(r.keymap);
  finishRebind(`${actionName(action)} is now ${keyLabel(binding)}.${holder?` ${actionName(holder)} takes ${keymap[holder].map(keyLabel).join(' or ')}.`:''}`);
},true);
modal.addEventListener('cancel',event=>{if(rebinding)event.preventDefault();});
// Release 12: Esc closes the page's overlay (the camp list, the chamber's records) when focus is in it.
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!navigation.overlay||modal.open||event.defaultPrevented)return;
  if(!navigation.contains(event.target))return;
  event.preventDefault();togglePageOverlay(navigation.overlay);
});
modal.addEventListener('keydown',event=>{
  if(!modal.dataset.conversation||event.altKey||event.ctrlKey||event.metaKey)return;const n=Number(event.key);
  if(n>=1&&n<=9){const b=modal.querySelectorAll('[data-cmd="reply"]')[n-1];if(b){event.preventDefault();b.click();}}
});
// In a scene the arrows turn its passages and Enter is Continue wherever the focus rests: a click on the words leaves it
// on the scene, and Tab has one stop outside the dialog. A held Enter or Space turns only one.
document.addEventListener('keydown',event=>{
  if(!story||!modal.open||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
  if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();const by=event.key==='ArrowRight'?1:-1;if(!event.repeat&&story.index+by<story.lines.length)void turnStory(by);}
  else if(!['Enter',' '].includes(event.key))return;
  else if(event.repeat)event.preventDefault();
  // On a button, Enter is the button's own.
  else if(event.key==='Enter'&&!event.target?.closest?.('button,a,summary')){
    event.preventDefault();modal.querySelector('[data-cmd="scene-next"]')?.focus({preventScroll:true});void turnStory(1);
  }
});
modal.addEventListener('close',()=>{
  // A reply can close this dialog and another camp desk can reopen it before
  // the queued native close event arrives. That old event must not erase the
  // new conversation, release its pause or move focus into the background.
  // The page may already have placed the focus itself when it closed the dialog (release 12: the Menu closing for
  // the camp's list); the event comes later, by when the player may have moved on, so it leaves the focus alone.
  const placed=modalFocusPlaced;modalFocusPlaced=false;
  if(modal.open)return;
  // Esc ends a scene as Skip does.
  void endStory();disposeSoldierPreview();inventoryInput.cancel();
  rebinding=null;const prior=modalReturn;modalReturn=null;
  const el=placed?null:prior?.element?.isConnected?prior.element:prior?.id?document.getElementById(prior.id):prior?.cmd?document.querySelector(`[data-cmd="${CSS.escape(prior.cmd)}"]`):null;
  if(el?.isConnected)el.focus({preventScroll:true});
  else if(!placed){const main=document.getElementById('main');if(main){main.tabIndex=-1;main.focus({preventScroll:true});}}
  battleStage.pause(false);startAtmosphere();field?.runtime?.release('panel',{focus:!placed});
  // The world takes the focus back (release), unless it returns into a list open over the world (release 12):
  // the camp's list, or the chamber's members, keeps it for the keyboard.
  if(el?.isConnected&&navigation.overlay&&navigation.contains(el))el.focus({preventScroll:true});
  soldierPanel=null;conversation=null;delete modal.dataset.soldier;delete modal.dataset.conversation;delete modal.dataset.scene;
  // A stage of the story reached while this dialog was open (a decision at the table, say) opens now.
  offerStory();
});
async function showExport(){showExportCode(await saveCode(Game.codeState(sessions.chronicle())));}
// Settings → Run performance check. The battle is measured where it stands:
// the panel closes, and until the check ends a status band covers the page so
// neither pointer nor keys can reach the board (Escape or Cancel stop it).
let performanceCheck=null,performanceReport=null;
async function startPerformanceCheck(){
  if(performanceCheck)return;
  if(!uses3D()||!battleStage.stage?.isReady){showModal('Performance check','<p>Open a battle in the 3D view, then run the check from Settings.</p>'+
    '<div class="panel-actions settings-controls"><button data-cmd="close-modal">Close</button></div>');return;}
  modal.close();stopMotion();pendingMotion=null;replay.stop();
  const check=performanceCheck=createCheckBand();renderHold.hold();
  const names={performance:'Performance',balanced:'Balanced',high:'High quality'};
  try{
    performanceReport=await runPerformanceCheck(battleStage,
      {current:graphics.mode,graphics,adaptive:settings.adaptiveResolution!==false,app:{version:CONFIG.version,revision:CONFIG.revision??'source'},isCancelled:()=>check.cancelled,
      onProgress:({tier,index,total,step})=>{check.show(step==='simulation'?'Checking simulation timing. Escape cancels.':
        `Performance check ${index+1} of ${total}: ${step==='build'?'building':step==='steady'?'checking repeat stability for':'measuring'} ${names[tier]}. Escape cancels.`);}});
  }catch(error){performanceReport=null;toast(`The performance check stopped: ${error.message||error}`);}
  finally{check.close();performanceCheck=null;renderHold.release();}
  if(performanceReport?.tiers.length)showPerformanceCheck(performanceReport);
  else if(performanceReport)toast(performanceReport.interrupted?'The performance check was interrupted. Keep this tab visible and rerun it.':'The performance check was cancelled before it measured a quality.');
}
async function showShare(selectedTheme='imperial'){
  shareFile=null;
  showSharePreview(selectedTheme);
  const canvas=document.querySelector('#reign-card');
  const summary={name:state.name,route:state.route,theme:selectedTheme,laurels:reignLaurels(state),url:CONFIG.siteUrl||(platformKind()==='desktop'?'':new URL('./',location.href).href),
    choices:[state.decisions.ch9==='mercy'?'Mercy after victory':'Order after victory',
      state.decisions.ch4==='withdraw'?'A commander who preserved the ranks':'A commander who held the line',
      state.decisions.ch11==='independent'?'A voice earned by service':'Power built on alliances'],
    stats:{encounters:(state.history||[]).length,turns:(state.history||[]).reduce((n,h)=>n+(h.turns||0),0),
      commendations:(state.company||[]).reduce((n,v)=>n+(v.commendations||0),0)}};
  const file=await prepareShareCard({canvas,summary,loadPortrait:()=>loadArt(heroPortrait('Augustus')),loadScene:()=>loadArt(chapterScene(12)),
    draw:drawReignCard,downloadButton:modal.querySelector('[data-cmd="download-card"]'),shareButton:modal.querySelector('[data-cmd="share-card"]'),
    makeFile:blob=>new File([blob],'imperium-reign.png',{type:'image/png'})});
  if(canvas.isConnected)shareFile=file;
}
async function showRecovery(){
  try{
    const entries=await listRecoverySaves();
    showRecoveryRecords(entries);
  }catch(error){toast(error.message);}
}
async function previewRecovery(id,sequence){
  try{
    const restored=await readRecoverySave(id);pendingRecovery={id,sequence};
    showRecoveryVerified(restored);
  }catch(error){toast(error.message);}
}
function useRestoredState(restored){
  disposeField();
  battleStage.release();
  errandTracker.clear();
  story=null;storyOffered=null;
  sessions.replace(restored);resetSelection();modal.close();render();
}
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
document.addEventListener('input',event=>{
  if(event.target.id!=='help-search')return;
  const query=event.target.value.trim(),results=modal.querySelector('#help-search-results'),browse=modal.querySelector('#help-browse');
  if(!results||!browse)return;
  results.hidden=!query;browse.hidden=!!query;results.innerHTML=query?helpSearchResults(GUIDE_HELP,query):'';
});
document.addEventListener('pointerdown',()=>{soundscape.unlock();if(settings.audio){battleStage.unlock();field?.flat?.sound?.unlock();}},{passive:true});
document.addEventListener('keydown',()=>{soundscape.unlock();if(settings.audio){battleStage.unlock();field?.flat?.sound?.unlock();}});
document.addEventListener('click',
  async event=>{
    const node=event.target.closest?.('.tabula-node[data-theatre]');
    if(node?.dataset?.theatre&&modal.open){
      const key=globalThis.CSS?.escape?CSS.escape(node.dataset.theatre):node.dataset.theatre,
        detail=modal.querySelector(`details.tabula-theatre[data-theatre="${key}"]`);
      if(detail){detail.open=true;detail.scrollIntoView({behavior:'smooth',block:'nearest'});}return;
    }
    const b=event.target.closest('[data-cmd]');if(!b||b.disabled)return;const id=b.dataset.id,cmd=b.dataset.cmd;
    switch(cmd){
      case 'retry-field':retryField();break;
      case 'reload-field':case 'export-field':await recoverField(cmd,b);break;
      case 'retry-offline':{
        const registration=await navigator.serviceWorker.getRegistration();
        if(registration?.active){
          fullDownloadRequested=true;offlineProgress=`Downloading ${allChapters}…`;updateLoadingStatus();registration.active.postMessage('cache-campaign');
          toast('Downloading '+
  'all chapter artwork for offline play. Progress appears '+
  'here and in the game header.');
        }else toast('Offline content is available from the production build.');break;
      }
case 'close-modal':modal.close();break;
case 'page-overlay':togglePageOverlay(id,b);break;
case 'rt-take':takeLoot(id,b.dataset.item);break;
case 'rt-take-from':takeFromField(id,b.dataset.item);break;
case 'conversation':
  // From the camp list (Menu → Camp, release 12): the soldier goes to the person first, then they talk.
  if(b.dataset.place&&campMode()&&field?.runtime){if(navigation.overlay)navigation.overlay='';campTravel(b.dataset.place);}
  showConversation(id);break;
case 'reply':await replyConversation(Number(id));break;
case 'camp-travel':if(navigation.overlay){navigation.overlay='';render();}campTravel(id);break;
case 'camp-walk':campWalk(id);break;
case 'camp-next':goToCampTask();break;
case 'camp-status':showCampStatus();break;
case 'camp-settings':showSettings('saves');break;
case 'track-errand':trackErrand(id);break;
case 'untrack-errand':untrackErrand();break;
case 'errand-destination':goToErrand(id);break;
case 'command-list':modal.close();field?.runtime?.toggleList(true);break;
case 'saves':showSaves();break;
case 'retry-file-save':await retryFileSave();break;
case 'slot-save':case 'slot-load':case 'slot-delete':case 'slot-export':case 'slot-original':case 'slot-retire':
case 'confirm-slot':await manualSaveAction(cmd,id);break;
case 'end-iron':await change(()=>Game.endIronDiscipline(state));if(modal.open)showSaves();break;
case 'soldier':{const d=b.dataset;
  // The editors open; they change nothing until saved.
  if(d.kind==='orders-edit'||d.kind==='squad-orders-edit'){showSoldierPanel(d.kind==='orders-edit'?'orders':'squad-orders',d.companion);break;}
  if(['wear','drop','give','sell','takeOff','pickUp','takeFrom','applyLoadout'].includes(d.kind))kitSelected=null;
  await soldierAct({kind:d.kind,uid:d.uid,place:d.place,attribute:d.attribute,courseId:d.course,itemId:d.item,companionId:d.companion,preset:d.preset,replace:d.replace==='true',path:d.path,from:d.from,
    containerId:d.container,method:d.method,indices:d.indices===undefined?undefined:d.indices.split(',').map(Number)});
  break;}
case 'known-service':if(knownServices(state).some(service=>service.id===id))showSoldierPanel(id);break;
case 'review-kit':if(state?.soldier&&state.phase==='camp')showSoldierPanel('kit');break;
case 'inspect-kit':inspectKit(true);break;
case 'close-inspection':inspectKit(false);break;
case 'saved-outfits':{
  if(!state?.soldier||state.phase!=='camp'||state.archiveReplay)break;
  showSoldierPanel('kit');inventoryTab='other';showSoldierPanel('kit');
  const plans=modal.querySelector('#inv-loadouts');if(plans){plans.open=true;plans.querySelector('summary').focus();}break;
}
case 'soldier-panel':showSoldierPanel(id,b.dataset.arg??null);break;
case 'adopt-soldier':{const choice=recruitChoice();soldierPanel={name:'character'};await soldierAct({kind:'adopt',...choice});break;}
case 'kit-select':kitSelected=kitSelected===id?null:id;showSoldierPanel(soldierPanel?.name??'kit',soldierPanel?.arg??null);break;
case 'inventory-tab':inventoryTab=id;showSoldierPanel(soldierPanel?.name??'kit',soldierPanel?.arg??null);break;
case 'inventory-carry':if(!inventoryInput.carry(id))toast('Choose a piece in the pack to move it.');break;
case 'orders-save':{
  const slots=[0,1,2,3].map(i=>[modal.querySelector(`#orders-action-${i}`)?.value,modal.querySelector(`#orders-target-${i}`)?.value]).filter(([a])=>a)
    .map(([a,t])=>[a,['follow_close','follow_far','stay_hidden','withdraw'].includes(a)?'hero':t]);
  await soldierAct({kind:'orders',companionId:id,slots});soldierPanel={name:'company'};showSoldierPanel('company');break;}
case 'squad-orders-save':{
  // Hold the line takes no target; the rest keep the one chosen (or the soldier).
  const slots=[0,1,2,3].map(i=>[modal.querySelector(`#squad-orders-action-${i}`)?.value,modal.querySelector(`#squad-orders-target-${i}`)?.value||null]).filter(([a])=>a)
    .map(([a,t])=>[a,a==='hold_line'?null:t??'hero']);
  await soldierAct({kind:'squad-orders',companionId:id,slots});soldierPanel={name:'company'};showSoldierPanel('company');break;}
case 'soldier-party':{
  const party=[...modal.querySelectorAll('[data-cmd="soldier-party"]')].filter(x=>x.checked).map(x=>x.dataset.id);
  if(party.length>3){b.checked=false;toast('Up to three companions march with you.');break;}
  await soldierAct({kind:'party',party});break;}
case 'rt-open-box':if(field?.runtime?.world?.aftermath){await walkChange(()=>Game.openFieldContainer(state,{objectId:id,method:b.dataset.method}),`box:${id}`);break;}
  await change(()=>Game.openFieldContainer(state,{objectId:id,method:b.dataset.method}));break;
case 'walk-field':walkField();break;
case 'walk-field-end':endWalk();break;
case 'rt-box-take':await change(()=>{const o=state.encounter?.realtime?.world.objects.find(x=>x.id===id);return Game.takeFromContainer(state,{objectId:id,items:[...(o?.contents??[])]});});break;
case 'rt-spoils':await change(()=>{const body=state.encounter?.realtime?.world.actors.find(a=>a.id===id);
  return Game.takeSpoils(state,{bodyId:id,items:b.dataset.item==='*'?[...(body?.loot??[])]:[b.dataset.item]});});break;
case 'retry-chapter':if(state){loadedArtChapter=0;cachedChapterRequest=0;offlineProgress='';prepareChapterArt({retry:true,allowTitle:true});toast('Retrying '+
  'this chapter’s artwork. Other chapters are optional.');}break;
case 'home':modal.close();sessions.home();resetSelection();loadedArtChapter=0;artRequest++;artProgress='';clearBattleCache();render();break;
case 'new':showNew();break;
case 'begin':{
  const selectedMode=document.querySelector('input[name="new-play-mode"]:checked')?.value??newGamePlayMode(settings);
  const candidate=Game.newGame(document.querySelector('#name-input').value,undefined,
    {featureEdition:35,progression:true,missions:true,...recruitChoice(),difficulty:document.querySelector('input[name="campaign-difficulty"]:checked')?.value||'standard',
      ironDiscipline:!!document.querySelector('#iron-discipline')?.checked});
  if(document.querySelector('#new-soundscape')?.checked){
    settings.audio=true;settings.music=true;settings.ambience=true;settings.voices=true;saveSettings();soundscape.configure(settings);soundscape.unlock();
  }
  // Starting over only replaces the automatic save.
  const result=await replaceCampaign({load:async()=>candidate,save:value=>saveLocal(value,{replace:true}),
    message:'Chapter I. You are a Tiro: a recruit in training.',prepare:()=>{choosePlayMode(settings,selectedMode);saveSettings();}});
  if(result.error?.code==='SAVE_UNAVAILABLE'){
    pendingNew=candidate;pendingNewMode=selectedMode;
    showStorageUnavailable(result.error);
  }
  break;
}
case 'begin-unsaved':if(pendingNew&&!sessionGate.busy){
  const candidate=pendingNew;pendingNew=null;choosePlayMode(settings,pendingNewMode);pendingNewMode=null;saveSettings();
  saves.reset(candidate,{memoryOnly:true,warning:'Playing in memory. Export a save code before closing this tab.'});
  useRestoredState(candidate);toast(saveProblem);
}break;
case 'continue':modal.close();sessions.resume();render();break;
case 'map':showMap();break;
case 'chapter-info':showMap(Number(id));break;
case 'history':showHistory();break;
case 'settings':showSettings();break;
case 'settings-section':showSettings(id);modal.querySelector(`[data-settings-page="${CSS.escape(id)}"] .settings-page-title`)?.focus({preventScroll:true});break;
case 'help':showHelp();break;
case 'ledger':showLedger();break;
case 'journal':showJournal();break;
case 'character':showCharacter();break;
case 'privacy':showPrivacy();break;
case 'credits':showCredits();break;
case 'quit':desktop?.quit?.();break;
case 'menu':showNavigation();break;
case 'menu-section':showNavigation(id);break;
case 'story-scene':openStory({replay:true});break;
case 'campfire-scene':openCampfire();break;
case 'scene-speak':{
  const line=story?.lines?.[story.index];
  if(!settings.voiceVolume){toast('Speech volume is zero. Adjust it in Sound settings.');break;}
  if(!line||!speakLine(line.text,{enabled:true,volume:settings.voiceVolume}))toast('Browser speech synthesis is unavailable on this device.');
  else story.reading=true;
  break;
}
case 'scene-next':await turnStory(1);break;
case 'scene-back':await turnStory(-1);break;
case 'scene-skip':await endStory();break;
case 'skirmish-setup':showModal('Frontier skirmish',skirmishSetupView(skirmishConfig),{menu:true});break;
case 'launch-skirmish':{
  skirmishConfig={
    theatre:modal.querySelector('input[name="skirmish-theatre"]:checked')?.value??skirmishConfig.theatre,
    mode:modal.querySelector('#skirmish-mode')?.value??skirmishConfig.mode,
    faction:modal.querySelector('#skirmish-faction')?.value??skirmishConfig.faction,
    path:modal.querySelector('#skirmish-path')?.value??skirmishConfig.path,
    doctrine:modal.querySelector('#skirmish-doctrine')?.value??skirmishConfig.doctrine,
    difficulty:modal.querySelector('#skirmish-difficulty')?.value??skirmishConfig.difficulty,
    weather:modal.querySelector('#skirmish-weather')?.value??skirmishConfig.weather,
    timeOfDay:modal.querySelector('#skirmish-time')?.value??skirmishConfig.timeOfDay
  };
  deploySkirmish();break;
}
case 'skirmish-retry':deploySkirmish(((Date.now()&0xfffffff)^275251)>>>0);break;
case 'exit-skirmish':{
  modal.close();disposeField();
  keptField=sessions.leaveFrontier();
  render();break;
}
case 'choose':await change(()=>Game.choose(state,id));break;
case 'oath':await change(()=>Game.swearOath(state));break;
case 'prepare':await change(()=>Game.prepare(state,id));break;
case 'skip-relief':rememberExercise('relief',false);render();document.querySelector('#river')?.focus();break;
case 'dismiss-guide':settings.guide=false;saveSettings();render();announce('Tips hidden. Turn on Learning tips in Settings → Readability.');break;
case 'reset-lessons':settings.lessonProgress=lessonProgress();settings.guide=true;saveSettings();showSettings('general');announce('Optional exercises restored. They appear when the relevant action is available.');break;
case 'operation-choice':await change(()=>Game.chooseOperation(state,id),{tone:null});break;
case 'specialize-veteran':{
  const path=document.getElementById('veteran-path-'+id)?.value;if(path)await change(()=>Game.specializeVeteran(state,id,path),{tone:null});break;
}
case 'agreement-demand':
      case 'agreement-counter':if(chamberMode()){await chamberSpeech({kind:'agreement',targetId:id,terms:cmd==='agreement-demand'?'demand':'counteroffer'});break;}
        await change(()=>Game.negotiateAgreement(state,id,cmd==='agreement-demand'?'demand':'counteroffer'),
        {record:{kind:'agreement',targetId:id,terms:cmd==='agreement-demand'?'demand':'counteroffer'},tone:()=>{if(uses3D())battleStage.stage?.sound?.cue('agreement',{intensity:.7});}});
        break;
case 'agreement-honour':
      case 'agreement-break':await change(()=>Game.settleAgreement(state,id,cmd==='agreement-honour'),
        {tone:cmd==='agreement-honour'?'agreement':'threaten',afterRender:refreshOpenLedger});
        break;
case 'company-package':await change(()=>Game.prepareCompany(state,id),{tone:null});break;
case 'company-up':
      case 'company-down':{
        const ids=[...Game.companyPlan(state).selectedIds],from=Number(id),to=from+(cmd==='company-up'?-1:1);
        if(to>=0&&to<ids.length){[ids[from],ids[to]]=[ids[to],ids[from]];await change(()=>Game.selectCompany(state,ids),{tone:null});}break;
      }
case 'voice-briefing':{
  if(!settings.voiceVolume){toast('Speech volume is zero. Adjust it in Sound settings.');break;}
  settings.voices=true;saveSettings();soundscape.configure(settings);
  if(!await soundscape.speak(id)&&b.isConnected)toast('The recording is unavailable. The complete line is printed here.');
  break;
}
case 'negotiate':await change(()=>Game.negotiate(state,id));break;
case 'stratagem':await change(()=>Game.selectStratagem(state,id));break;
case 'judge':await change(()=>Game.judge(state,id));break;
case 'allocation-preset':{
  const [r,f,t]=(id||'2,2,2').split(',').map(Number),rEl=document.querySelector('#river'),fEl=document.querySelector('#farms'),
    tEl=document.querySelector('#town');
  if(rEl&&fEl&&tEl){
    rEl.value=r;fEl.value=f;tEl.value=t;const prev=document.querySelector('#allocation-preview');
    if(prev)prev.outerHTML=allocationDraftPreview({river:r,farms:f,town:t});
    announce(`Preset ${r}-${f}-${t} `+
  `selected. Review the preview and dispatch when ready.`);
  }break;
}
case 'allocate':await change(()=>Game.allocate(state,
  {river:Number(document.querySelector('#river').value),farms:Number(document.querySelector('#farms').value),town:Number(document.querySelector('#town').value)}));
  break;
case 'route':await change(()=>Game.chooseRoute(state,id));break;
case 'start':await startCampaignEncounter();break;
case 'unit':case 'select-unit':selected=id;action=null;target=null;orderDestination=null;focusTile=null;render();break;
case 'inspect-delegate':if(chamberMode()){
  const records=navigation.overlay==='records';
  if(records)togglePageOverlay('records');
  if(modal.open){modalFocusPlaced=true;modal.close();}
  field?.runtime?.chamber?.talk(id,{origin:records?document.getElementById('members-menu'):null});break;
}{
  const unit=state?.encounter?.units?.find(u=>u.id===id&&!u.hidden&&u.role==='voter');
  if(unit){
    focusTile={x:unit.x,y:unit.y,unitId:unit.id};action=null;target=null;orderDestination=null;render();if(uses3D())battleStage.focusPoint(focusTile);
    announce(`Inspecting ${unit.name} `+
  `(${unit.bloc}). No speech has been spent.`);
  }break;
}
case 'action':chooseAction(id);break;
case 'cancel-action':cancelCommand();break;
case 'undo-move':await change(()=>Game.undoMove(state,selected),{tone:'move',record:{kind:'undo',unitId:selected},clearSelection:true});break;
case 'view-3d':await switchView(uses3D()?'2d':'3d');break;
case 'download-models':await switchView('2d');break;
case 'camera-home':battleStage.home();break;
case 'camera-focus':battleStage.focus();break;
case 'camera-horizon':if(battleStage.stage){battleStage.horizon();announce('Horizon view. Camera only; your orders are unchanged.');}break;
case 'camera-speed':settings.fastMotion=!settings.fastMotion;saveSettings();battleStage.speed(settings.fastMotion?2:1);render();
  announce(`3D playback speed ${settings.fastMotion?'2×':'1×'}.`);break;
case 'camera-in':battleStage.zoom(-3);break;
case 'camera-out':battleStage.zoom(3);break;
case 'toggle-grid':showGrid=!showGrid;render();break;
case 'confirm':await confirmCommand();break;
case 'skip-replay':replay.stop();break;
case 'end-turn':await change(()=>Game.endTurn(state),{tone:'turn',turn:true,command:{action:'endTurn'},clearSelection:true});break;
case 'retry':if(state?.encounter?.status==='lost')await change(()=>Game.retry(state),{reset:true,tone:'click'});else showRetry();break;
case 'retry-confirm':modal.close();await change(()=>Game.retry(state),{reset:true});break;
case 'commit':await change(()=>library.commit(state,{memoryOnly}),{reset:true,tone:'promotion'});break;
case 'first-decree':await change(()=>Game.firstDecree(state,id,b.dataset.terms),{tone:'promotion'});break;
case 'seal-roll':await change(()=>Game.sealPayRoll(state,id),{tone:'promotion'});break;
case 'advance':await change(()=>Game.advanceChapter(state,{lastChapter:demoLastChapter()}),{reset:true,tone:'promotion'});break;
case 'send-relief':await change(()=>Game.sendRelief(state,id),{tone:'agreement'});break;
case 'withdraw-escort':await change(()=>Game.withdrawEscort(state),{reset:true});break;
case 'ferry-answer':await change(()=>Game.answerFerryPetition(state,id),{reset:true});break;
case 'fallback':await change(()=>Game.acceptFallback(state),{reset:true});break;
case 'replay':if(Game.replayLastEncounter)await change(()=>Game.replayLastEncounter(state),{reset:true});else toast('Use the encounter checkpoint save to '+
  'return and demonstrate the missing capability.');break;
case 'settle-honour':case 'settle-break':await change(()=>Game.settleObligation(state,id,cmd==='settle-honour'),{afterRender:refreshOpenLedger});break;
case 'export':await showExport();break;
case 'export-held':if(heldChronicle)showExportCode(await saveCode(Game.codeState(heldChronicle)));break;
      case 'export-unreadable':{
        try{
          const list=await listUnreadableSaves();if(!list.length){toast('No unreadable save data is stored on this device.');break;}
          const text=await readUnreadableSave(list[0].index);
          download(new Blob([text],{type:'application/json'}),`imperium-unreadable-save-${new Date().toISOString().slice(0,10)}.json`);
          // Downloaded: the player may now discard it from this device (a damaged record no archive can keep blocks saving).
          downloadedUnreadable={checksum:list[0].checksum,bytes:list[0].bytes};showSettings('saves');
          modal.querySelector('[data-cmd="discard-unreadable"]')?.focus();
          announce('The '+
        'preserved unreadable save data was downloaded. Your current chronicle is unchanged.');
        }catch(error){toast(error.message);}break;
      }
case 'discard-unreadable':if(downloadedUnreadable){
  const size=downloadedUnreadable.bytes<1e6?`${Math.max(1,Math.round(downloadedUnreadable.bytes/1e3))} kB`:`${(downloadedUnreadable.bytes/1e6).toFixed(1)} MB`;
  showModal('Discard the unreadable save data?',`<p>The unreadable save data you downloaded (${size}) will be removed from this device. `+
    'Keep the downloaded file: it will be the only copy.</p><p>Your current chronicle is not affected.</p>'+
    '<div class="panel-actions"><button class="primary" data-cmd="confirm-discard-unreadable">Discard it</button>'+
    '<button data-cmd="settings-section" data-id="saves">Keep it</button></div>');
}break;
case 'confirm-discard-unreadable':if(downloadedUnreadable){
  const {checksum}=downloadedUnreadable;downloadedUnreadable=null;let removed=0;
  try{removed=await discardUnreadableSave(checksum);}catch(error){toast(error.message);}
  try{preservedUnreadable=(await listUnreadableSaves()).length;}catch{preservedUnreadable=0;}
  showSettings('saves');
  const message=removed?'The unreadable save data was removed from this device.':'That save data is no longer on this device.';
  // A chronicle the damaged record kept from saving (played in memory, or with a failed save) is saved now.
  if(removed&&!saving&&!saveConflict&&!sessionGate.busy&&saves.dirty(state)){
    const saved=await sessionGate.run(()=>saves.persist(state,{retryMemory:true})).catch(()=>null);render();
    announce(saved?.ok?`${message} Your chronicle is saved.`:`${message} ${saveProblem||'The chronicle could not be saved yet.'}`);
  }else announce(removed&&!state&&pendingNew?`${message} Begin your new game again: it will save.`:message);
}break;
case 'restore':showRestore();break;
case 'recovery':await showRecovery();break;
case 'preview-recovery':await previewRecovery(id,Number(b.dataset.sequence));break;
case 'confirm-recovery':if(pendingRecovery){
  const recovery=pendingRecovery;
  const result=await replaceCampaign({load:()=>restoreRecovery(recovery.id,{confirmed:true,expectedSequence:recovery.sequence}),message:'Earlier '+
  'checkpoint restored. The displaced chronicle is in recovery records.'});if(result.ok)pendingRecovery=null;
}break;
case 'takeover':showTakeover();break;
case 'confirm-takeover':await replaceCampaign({load:()=>takeOverSaveSession({confirmed:true}),message:'Latest chronicle loaded. This tab can now save safely.'});
  break;
case 'copy-code':try{
  await navigator.clipboard.writeText(document.querySelector('#save-code').value);toast('Save code copied.');
}catch{document.querySelector('#save-code').select();toast('Select and copy the highlighted save code.');}
  break;
case 'download-code':download(new Blob([document.querySelector('#save-code').value],{type:'text/plain'}),'imperium-save.txt');break;
case 'paste-code':{
  const field=document.querySelector('#restore-code');
  if(!desktopApp||!field)break;
  const prior=field.value;
  try{
    const text=(await navigator.clipboard.readText()).trim();
    if(!field.isConnected||!modal.open||field.value!==prior)break;
    if(!/^SAC1J?\./.test(text)||text.length>3000000){
      toast('No Imperium save code found. Copy the code from your demo or choose a saved text file.');
      break;
    }
    field.value=text;
    modal.querySelector('[data-cmd="import-code"]')?.focus();
    toast('Code pasted. Validate it to review the chronicle before you restore it.');
  }catch{if(field.isConnected)toast('Clipboard unavailable. Choose a saved text file or paste the code into the box.');}
  break;
}
case 'import-code':try{
  const original=document.querySelector('#restore-code').value;
  const {state:imported,restarted}=await reviewCode(original);
  if(pastDemo(imported,demo)){toast(pastDemoMessage(imported,demo));break;}
  pendingImport={imported,original,restarted};showImportVerified(imported,restarted);
}catch(error){toast(error.message);}
  break;
case 'original-code':if(pendingImport?.restarted)download(new Blob([pendingImport.original],{type:'text/plain'}),'imperium-original.txt');break;
case 'confirm-import':if(pendingImport){
  const candidate=pendingImport.imported;
  const result=await replaceCampaign({load:async()=>candidate,save:value=>saveLocal(value,{replace:true}),message:'Chronicle '+
  'restored. Chapter access was checked from earned milestones.'});if(result.ok)pendingImport=null;
}break;
case 'share':await showShare();break;
case 'download-card':document.querySelector('#reign-card').toBlob(blob=>download(blob,'imperium-reign.png'));break;
case 'challenge':
  if(!state?.archiveReplay&&state?.history?.some(h=>h.id===id))showModal('Seeded challenge',challengeForm(id,settings.controlsModel));
  break;
case 'copy-challenge':{
  const input=modal.querySelector('#challenge-code'),code=state?.archiveReplay?.challenge??input?.value;
  try{
    if(await library.share(code))toast('Challenge code copied.');
    else{input?.focus();input?.select();toast('Copy this code to share your start · '+code);}
  }catch(error){toast(error.message);}
  break;
}
case 'play-challenge':case 'served':case 'turning-point':{
  if(sessionGate.busy||!state||state.archiveReplay)break;
  const source=state,encounter=state.encounter;
  const value=cmd==='turning-point'?document.getElementById('replay-moment')?.value:document.getElementById('challenge-code')?.value;
  await sessionGate.run(async()=>{
    try{
      const sandbox=cmd==='served'?await library.served(source,id):cmd==='turning-point'?await library.branch(source,value):await library.challenge(source,value);
      if(source!==state||encounter!==state.encounter||screen!=='game'||!b.isConnected)return;
      enterPractice(sandbox);
    }catch(error){toast(error.message,{problem:true});}
  });
  break;
}
case 'practice-escort':
case 'archive-replay':{
  const source=sessions.chronicle(),res=cmd==='practice-escort'?Game.practiceEscort(source):Game.createArchiveReplay(source,id,practiceOptions(source,id));
  if(res.ok){
    enterPractice(res.state);toast(res.message);
  }else toast(res.message);
  break;
}
case 'exit-archive':exitArchive();break;
case 'invoke-precedent':if(chamberMode()){await chamberSpeech({kind:'precedent',id});break;}await change(()=>Game.invokePrecedent(state,id),{tone:'agreement',record:{kind:'precedent',id}});break;
case 'performance-check':await startPerformanceCheck();break;
case 'performance-check-save':if(performanceReport)download(new Blob([JSON.stringify(performanceReport,null,2)+'\n'],{type:'application/json'}),
  `imperium-performance-${performanceReport.measuredAt.slice(0,10)}.json`);
  break;
case 'performance-check-use':if(performanceReport){
  modal.close();stopMotion();pendingMotion=null;graphics.setMode(performanceReport.recommendation);settings.quality=graphics.mode;settings.qualityChoice=graphics.chosen;saveSettings();
  clearBattleCache();render();
  announce(`Graphics `+
  `quality set to ${performanceReport.recommendation}.`);
}break;
case 'play-report':showModal('Live play report',playReportView(playMetrics.report()));break;
case 'clear-play-report':playMetrics.clear();showModal('Live play report',playReportView(playMetrics.report()));break;
case 'save-play-report':{
  const report=playMetrics.report();
  download(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}),'imperium-play-'+report.build.revision+'.json');break;
}
case 'render-report':{const report=battleStage.stage?.stats?.();showModal('Current frame report',report?`<p>Current quality: ${esc(report.quality)}. Measured `+
  `in this browser; no claim of physical-device testing.</p>`+
  `<p>Graphics backend: ${esc(report.device?.renderer??'Unavailable')} `+
  `· ${report.device?.software?'software rendering':'hardware status requires device verification'}</p>`+
  `<pre class="frame-report">${esc(JSON.stringify(report.frameProfile,null,2))}</pre>`+
  `<p>GPU query: ${report.gpu?.supported?'available':'unavailable'} · resolution scale ${report.resolution?.scale??1} · `+
  `draws ${report.calls}</p>`:'<p>Open a 3D encounter to collect a frame report.</p>');break;}
case 'expanded-upgrade':await change(()=>Game.enableExpandedCampaign(state));break;
case 'approach-upgrade':await change(()=>Game.enableFieldApproaches(state));break;
case 'field-approach':await change(()=>Game.chooseFieldApproach(state,id));break;
case 'command-upgrade':await change(()=>Game.enableCommandCampaign(state));break;
case 'operational-plan':await change(()=>Game.chooseOperationalPlan(state,id));break;
case 'inspect-case':if(chamberMode())showModal('Inspect a document',documentPreview(state,id));else showModal('Present a documented case',casePreview(state,id));break;
case 'present-case':if(chamberMode()){await chamberSpeech({kind:'case',id},{afterRender:()=>{if(state.encounter?.commandCampaign?.case===id)modal.close();}});break;}
  await change(()=>Game.presentCase(state,id),
  {record:{kind:'case',id},tone:'agreement',afterRender:()=>{if(state.encounter?.commandCampaign?.case===id)modal.close();}});
  break;
case 'reset-controls':settings.keyBindings={...CONTROL_DEFAULTS};saveSettings();render();showSettings();break;
case 'rebind':startRebind(id);break;
case 'restart-realtime':await change(()=>Game.restartInRealtime(state));break;
case 'help-section':showHelp(id);modal.scrollTop=0;break;
case 'reset-keys':useKeymap(keymapFrom());showSettings();keysOpen();announce('Every key is back to its default.');modal.querySelector('[data-cmd="reset-keys"]')?.focus();break;
case 'field-action':await change(()=>Game.fieldAction(state,id),{tone:'brace',record:{kind:'field',id}});break;
case 'policy-motion':case 'policy-amend':{const terms=cmd==='policy-motion'?'original':'amended';
  if(chamberMode()){await chamberSpeech({kind:'policy',id,terms});break;}await change(()=>Game.tablePolicy(state,id,terms),{tone:'agreement',record:{kind:'policy',id,terms}});break;}
case 'invoke-fieldwork':await change(()=>Game.invokeFieldwork(state,id),
  {record:{kind:'fieldwork',id},tone:'brace',afterRender:()=>{if(uses3D())battleStage.stage?.sound?.cue('fieldwork',{intensity:.75});}});
  break;
case 'apply-archive-mutators':{
  if(!state.archiveReplay||state.archiveReplay.challenge||state.archiveReplay.served||state.archiveReplay.turning)break;
  const opts={difficulty:document.querySelector('#archive-difficulty')?.value,weather:document.querySelector('#archive-weather')?.value,
    timeOfDay:document.querySelector('#archive-time')?.value,route:document.querySelector('#archive-route')?.value,
    doctrine:document.querySelector('#archive-doctrine')?.value,controls:document.querySelector('#archive-controls')?.value},
    source=sessions.chronicle(),res=Game.createArchiveReplay(source,state.archiveReplay.encounterId,practiceOptions(source,state.archiveReplay.encounterId,opts));
  if(res.ok){enterPractice(res.state);toast(res.message);}else toast(res.message);
  break;
}
case 'scrub-step':{
  const x=b.dataset.x!==''?Number(b.dataset.x):null,y=b.dataset.y!==''?Number(b.dataset.y):null;
  if(Number.isFinite(x)&&Number.isFinite(y)){
    focusTile={x,y};if(b.dataset.unit&&state.encounter?.units?.some(u=>u.id===b.dataset.unit))selected=b.dataset.unit;
    if(uses3D())battleStage.focusPoint(focusTile);else paint();
  }
  if(b.title)toast(b.title);break;
}
case 'share-card':{
  const file=shareFile;if(!file){toast('The card is still being prepared.');break;}
  try{
    if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:'My Imperium reign'});else{
      download(file,'imperium-reign.png');toast('Card downloaded. Share it using your preferred app.');
    }
  }catch(error){if(error.name!=='AbortError')toast('Sharing was unavailable. Use Download card.');}
  break;
}
    }
  });
document.addEventListener('input',event=>{
  const control=event.target;
  if(control.matches?.('[data-appearance],input[name="recruit-path"]')){disposeSoldierPreview();void showSoldierPreview();return;}
  if(['river','farms','town'].includes(control?.id)){
    const prev=document.querySelector('#allocation-preview');
    if(prev)prev.outerHTML=allocationDraftPreview({river:Number(document.querySelector('#river')?.value),farms:Number(document.querySelector('#farms')?.value),
      town:Number(document.querySelector('#town')?.value)});
  }
});
document.addEventListener('change',async event=>{
  const control=event.target;
  if(control.id==='challenge-list'){document.getElementById('challenge-code').value=control.value;return;}
  if(control.dataset?.binding){
    const next=remapControl(settings.keyBindings,control.dataset.binding,control.value);
    if(next){settings.keyBindings=next;saveSettings();render();showSettings();document.getElementById(control.id)?.focus();}return;
  }
  // The pointer's habits, labels, objective markers and floating numbers: stored, and the live field reads them at once.
  if(control.dataset.rtSetting){const key=control.dataset.rtSetting;settings[key]=control.type==='checkbox'?control.checked:!!control.value;saveSettings();
    field?.runtime?.setOption?.(key,settings[key]);return;}
  if(control.id==='adaptive-quality'){
    settings.adaptiveQuality=control.checked;
    if(control.checked){qualityLock?.();qualityLock=null;}
    else{qualityLock??=graphics.suspendAdaptation();graphics.setMode(graphics.chosen);}
    settings.quality=graphics.mode;settings.qualityChoice=graphics.chosen;saveSettings();render();return;
  }
  const toggle=SETTING_TOGGLES[control.id];
  if(toggle){settings[toggle.key]=control.checked;saveSettings();if(toggle.stage)battleStage[toggle.stage](control.checked);if(toggle.render)render();return;}
  if(control.id==='hold-delay'){settings.holdDelay=holdDelay(control.value);saveSettings();render();return;}
  if(control.dataset.pace){const key=control.dataset.pace;choosePace(settings,key,control.type==='checkbox'?control.checked:control.value);saveSettings();
    field?.runtime?.setOption?.(key,settings[key]);return;}
  if(control.id==='controls-model'){
    if(!choosePlayMode(settings,control.value,{state})){control.value=settings.controlsModel;toast('Return to camp to change play mode. The current encounter keeps its controls.');return;}
    saveSettings();render();showSettings('controls');modal.querySelector('#controls-model')?.focus({preventScroll:true});return;
  }
  if(control.matches?.('.realtime-chapter')){
    if(!canChangePlayMode(state)){showSettings('controls');toast('Return to camp to change play mode.');return;}
    const chapters=[...document.querySelectorAll('.realtime-chapter')].filter(box=>box.checked).map(box=>Number(box.value));
    Object.assign(settings,normalizeControls({...settings,realtimeChapters:chapters}));saveSettings();return;
  }
  if(['river','farms','town'].includes(control.id)){
    const prev=document.querySelector('#allocation-preview');
    if(prev)prev.outerHTML=allocationDraftPreview({river:Number(document.querySelector('#river')?.value),farms:Number(document.querySelector('#farms')?.value),
      town:Number(document.querySelector('#town')?.value)});
  }
  if(control.matches('.company-slot')){
    const ids=[...document.querySelectorAll('.company-slot')].map(node=>node.value);await change(()=>Game.selectCompany(state,ids),{tone:null});
  }
  if(['music-setting','ambience-setting','voices-setting'].includes(control.id)){
    settings[control.id.replace('-setting','')]=control.checked;saveSettings();soundscape.configure(settings);soundscape.unlock();
  }
  if(['soundtrack-volume','ambience-volume','voice-volume'].includes(control.id)){
    const channel=control.id.replace('-volume','Volume'),level=audioLevel(Number(control.value)/100);
    settings[channel]=level;saveSettings();soundscape.configure(settings);soundscape.unlock();
    const percent=Math.round(level*100)+'%',label=document.querySelector('#'+control.id+'-value');
    if(label)label.textContent=percent;control.setAttribute?.('aria-valuetext',percent);
  }
  if(control.id==='figure-style'){
    settings.figureStyle=FIGURE_STYLES.includes(control.value)?control.value:'sculpted';saveSettings();battleStage.figures(settings.figureStyle);
    requestCurrentChapter();
  }
  if(control.id==='delegate-inspect'){
    const unit=state.encounter.units.find(u=>u.id===control.value&&!u.hidden&&u.role==='voter');
    if(unit){
      focusTile={x:unit.x,y:unit.y,unitId:unit.id};action=null;target=null;orderDestination=null;render();
      announce('Considering an agreement with '+unit.name+'. No speech has been spent.');
    }
  }
  if(control.id==='unit-select'){selected=control.value;action=null;target=null;orderDestination=null;render();}
  if(control.id==='action-select')chooseAction(control.value||null);
  if(control.id==='restore-file'&&control.files?.[0]){
    const file=control.files[0],field=document.querySelector('#restore-code');if(file.size>3000000){toast('Save file is too large.');return;}
    const text=await file.text();if(field?.isConnected)field.value=text;
  }
  if(control.id==='audio-volume'){
    settings.audioVolume=audioLevel(Number(control.value)/100);saveSettings();soundscape.configure(settings);soundscape.unlock();
    battleStage.audio(settings.audio,settings.audioVolume);field?.flat?.setAudio(settings.audio,settings.audioVolume);battleStage.unlock();const label=document.querySelector('#audio-volume-value');
    if(label)label.textContent=Math.round(settings.audioVolume*100)+'%';sound('click',settings.audio,settings.audioVolume);
  }
  if(control.id==='desktop-fullscreen'){desktop?.window?.setFullscreen?.(control.checked);}
  if(control.id==='text-size'){settings.textScale=Number(control.value);saveSettings();render();}
  if(control.id==='battle-view')await switchView(control.value);
  if(control.id==='graphics-quality'){
    stopMotion();pendingMotion=null;graphics.setMode(control.value);settings.quality=graphics.mode;settings.qualityChoice=graphics.chosen;saveSettings();clearBattleCache();render();
  }
  if(control.id==='target-select'){
    const i=control.value;target=i===''?null:targets()[Number(i)];orderDestination=null;render();if(target)announce(Game.preview(state,command()).message);
  }
  if(control.id==='formation-kind'){formation=control.value;render();}
  if(control.id==='order-kind'){orderAction=control.value;orderDestination=null;render();}
  if(control.id==='order-destination'){
    const [x,y]=(control.value||'').split(',').map(Number);orderDestination=control.value&&Number.isInteger(x)&&Number.isInteger(y)?{x,y}:null;render();
    if(target)announce(Game.preview(state,command()).message);
  }
  if(control.id==='reign-card-theme'){await showShare(control.value);return;}
  if(['audio-setting','motion-setting'].includes(control.id)){
    stopMotion();pendingMotion=null;replay.stop();settings[control.id==='audio-setting'?'audio':'reducedMotion']=control.checked;saveSettings();
    soundscape.configure(settings);soundscape.unlock();document.documentElement.dataset.reduced=settings.reducedMotion;
    battleStage.audio(settings.audio,settings.audioVolume);field?.flat?.setAudio(settings.audio,settings.audioVolume);battleStage.reduced(settings.reducedMotion);field?.flat?.setReducedMotion(settings.reducedMotion);mountPainting();
    if(settings.audio){battleStage.unlock();if(!uses3D())sound('click',true,settings.audioVolume);}else stopAudio();paint();
  }
});
// Panel keys away from the field (camp, promotion, the record): I, C, J, Q, L, M, R, A, O and ?.
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.repeat||modal.open||screen!=='game'||!state||Game.isRealtime(state)||sessionGate.busy)return;
  if(event.target?.closest?.('input,select,textarea,[contenteditable="true"],canvas'))return;
  const action=actionFor(event,keymap);if(!action)return;
  if(action==='quick_save'){event.preventDefault();quickSave();return;}
  const name=action==='help'?'help':action==='map_overlay'?'map':action.startsWith('panel_')?action.slice(6):null;
  if(!name||(state.phase==='encounter'&&!['kit','character','decorations','company','journal','chronicle','options','help'].includes(name)))return;
  event.preventDefault();openPanel(name);
});
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.repeat||event.altKey||event.ctrlKey||event.metaKey||modal.open||screen!=='game'||state?.phase!=='encounter'||sessionGate.busy)return;
  // A real-time field or a chamber takes its keys on its own scene (realtime-field.js).
  if(Game.isRealtime(state)||chamberMode())return;
  if(event.target?.closest?.('input,select,textarea,[contenteditable="true"]'))return;
  const shortcut=controlAction(event.key,settings.keyBindings);
  if(uses3D()){
    if(shortcut==='horizon'){
      event.preventDefault();if(battleStage.stage){battleStage.horizon();announce('Horizon view. Camera only; your orders are unchanged.');}return;
    }
    if(shortcut==='focus'){event.preventDefault();battleStage.focus();announce('Camera focused on active unit.');return;}
    if(event.key==='Home'){event.preventDefault();battleStage.home();announce('Camera reset to default overview.');return;}
    if(event.key==='+'||event.key==='='){event.preventDefault();battleStage.zoom(-3);return;}
    if(event.key==='-'){event.preventDefault();battleStage.zoom(3);return;}
  }
  if(state.encounter.status!=='active')return;
  const next=keyboardAction(event.key,Game.getActions(state,selected));
  if(next){event.preventDefault();chooseAction(next);return;}
  if(event.key==='Escape'){event.preventDefault();cancelCommand();}
  else if(shortcut==='undo'&&Game.canUndoMove(state,selected).available){
    event.preventDefault();change(()=>Game.undoMove(state,selected),{tone:'move',record:{kind:'undo',unitId:selected},clearSelection:true});
  }
  else if(shortcut==='next'){
    event.preventDefault();selected=nextReadyUnit(state,selected);action=null;target=null;focusTile=null;render();announce(`Selected ${selectedUnit().name}.`);
  }
  else if(shortcut==='endTurn'){event.preventDefault();change(()=>Game.endTurn(state),{tone:'turn',turn:true,command:{action:'endTurn'},clearSelection:true});}
  else if(shortcut==='grid'){event.preventDefault();showGrid=!showGrid;render();}
});
window.addEventListener('resize',()=>{stopMotion();requestAnimationFrame(()=>{paint();startAtmosphere();});});
// Before the desktop app closes (desktop/main.js asks when its window is closing, the Menu's Quit included): a save under
// way finishes, then what has changed is saved, as when the page is hidden. The app closes on the answer, and asks the
// player before closing on a chronicle it could not save.
async function saveBeforeQuit(){
  for(let waited=0;sessionGate.busy&&waited<8000;waited+=100)await new Promise(resolve=>setTimeout(resolve,100));
  const primary=sessions.chronicle();if(!primary)return true;
  if(memoryOnly||saveConflict||sessionGate.busy)return false;
  const snapshot=syncFieldIntoChronicle({pause:true});
  if(!snapshot.ok){toast(snapshot.message,{problem:true});return false;}
  if(!saves.dirty(primary))return true;
  try{const result=await sessionGate.run(()=>saves.persist(primary));return !!result?.ok;}catch{return false;}
}
if(desktop){
  desktop.onQuitRequest?.(async()=>{let saved=false;try{saved=await saveBeforeQuit();}finally{desktop.quitReady?.(saved);}});
  const showFullscreen=value=>{desktopApp.fullscreen=!!value;const box=document.getElementById('desktop-fullscreen');if(box)box.checked=!!value;};
  desktop.window?.onFullscreenChange?.(showFullscreen);Promise.resolve(desktop.window?.isFullscreen?.()).then(showFullscreen,()=>{});
}
document.addEventListener('visibilitychange',()=>{
  document.documentElement.dataset.hidden=document.hidden;
  if(document.hidden){
    playMetrics.interrupt();stopAudio();stopMotion();pendingMotion=null;replay.stop();
    if(state&&!state.archiveReplay&&!memoryOnly&&!saving&&!saveConflict&&!sessionGate.busy&&saves.dirty(state))sessionGate.run(async()=>{
      await persist();render();
    }).catch(error=>{if(error.code!=='SESSION_BUSY')console.error(error);});
  }else render();
});
subscribeSaveChanges(()=>{if(state&&saves.external()){render();announce(saveProblem);}});
const loaded=await loadLocal();
if(pastDemo(loaded.state,demo))heldChronicle=loaded.state;
sessions.replace(heldChronicle?null:loaded.state,'title');
saves.reset(state,{warning:loaded.fileProblem||'',initial:true});render();reportAchievements(state);
// A damaged chronicle is preserved, never deleted: say where it is kept.
if(loaded.error)toast(loaded.error+' The unreadable data stays on this device; Settings can download it.');
else if(loaded.fileProblem||loaded.warning)toast(loaded.fileProblem||loaded.warning);
try{preservedUnreadable=(await listUnreadableSaves()).length;}catch{preservedUnreadable=0;}
// The web build's offline cache. The desktop app has every file installed and Steam updates it (platform.js).
// The source tree has no generated worker or matching inventory.
if(CONFIG.revision&&usesOfflineCache()&&'serviceWorker'in navigator){
  navigator.serviceWorker.addEventListener('message',event=>{
    const data=event.data;
    if(data?.type==='offline-ready'){offline=true;currentChapterOffline=true;fullDownloadRequested=false;offlineProgress='';}
    else if(data?.type==='offline-progress'){offline=false;if(fullDownloadRequested)offlineProgress=`Downloading ${allChapters} · ${data.percent}%`;}
    else if(data?.type==='chapter-offline'||data?.type==='offline-error'){
      if(data.chapter&&(state?.chapter!==data.chapter||data.view&&data.view!==offlineView()))return;
      if(data.type==='chapter-offline'){
        if(!data.view&&Boolean(data.flat)!==chapterRequest(data.chapter).flat)return;
        currentChapterOffline=data.ready;
        if(!fullDownloadRequested){
          if(data.ready)offlineProgress='';
          else if(!offlineProgress||offlineProgress.startsWith('Downloading chapter '))offlineProgress=`Downloading chapter ${roman(data.chapter)} · ${data.percent}%`;
        }
      }else if(!data.chapter||!fullDownloadRequested){offlineProgress=data.message;fullDownloadRequested=false;}
    }
    updateLoadingStatus();
  });
  try{
    const hadController=Boolean(navigator.serviceWorker.controller);
    const registration=await navigator.serviceWorker.register('./sw.js');
    watchEditionUpdates(registration,{hadController,onReady:()=>toast('A new edition is downloaded. Close and reopen the game after saving to use it.')});
    const ready=await navigator.serviceWorker.ready;offlineWorker=ready.active;
    offlineWorker?.postMessage({type:'offline-status',...chapterRequest(state?.chapter)});
    window.addEventListener('online',()=>{
      if(!currentChapterOffline&&screen==='game'){cachedChapterRequest=0;requestCurrentChapter();}
    });
    requestCurrentChapter();
  }catch{/* Source preview has no generated worker; production build includes it. */}
}
