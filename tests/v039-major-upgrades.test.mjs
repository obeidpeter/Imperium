import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.js';
import * as Game from '../src/core/game.js';
import {CHAPTERS} from '../src/data/campaign.js';
import * as Chamber from '../src/core/chamber.js';
import {WORLD_VERSION,createWorld,queueCommand,run,step} from '../src/core/realtime/simulation.js';
import {blowSetup} from '../src/core/realtime/combat.js';
import {smokeBetween} from '../src/core/realtime/sight.js';
import {
  CHAMPION_SIGNATURES,PATH_TECHNIQUES,RIPOSTE_ATTACK,RIPOSTE_DAMAGE,SMOKE_FLARE_TICKS,
  TACTICAL_READ_ATTACK,TIMED_GUARD_TICKS,commandPauseIntel,computeFormationLine,pathTechniqueFor
} from '../src/core/realtime/path-combat.js';
import {commandPauseMarkup} from '../src/showcase/tactical-pause-overlay.js';
import {LATIN_ORDERS,REGIONAL_THEMES,latinCommandCallout,regionalMotifSamples,speakLine} from '../src/ui/regional-audio.js';
import {battleSoundPlan} from '../src/showcase/battle-sound.js';
import {chamberHemicycleMarkup} from '../src/ui/chamber-hemicycle.js';
import {sampleAnimalMotion,sampleCampPatrol} from '../src/showcase/camp-activity.js';
import {campfireCheckIn} from '../src/data/campfire-scenes.js';
import {SKIRMISH_DOCTRINES,SKIRMISH_FACTIONS,SKIRMISH_MODES,SKIRMISH_THEATRES,createSkirmishWorld} from '../src/core/realtime/skirmish.js';
import {skirmishBanner,skirmishSetupView} from '../src/ui/skirmish-view.js';
import {GAMEPAD_BUTTONS,createGamepadController} from '../src/ui/gamepad.js';
import {RADIAL_ABILITY_SLOTS,RADIAL_ORDER_SLOTS,radialSelectionFromAxis,radialWheelMarkup} from '../src/ui/gamepad-radial.js';
import {stageCamera} from '../src/showcase/stage-camera.js';
import {FIELD_YAW} from '../src/showcase/camera-bearing.js';
import {finaleLayout} from '../src/showcase/environment-finale.js';
import {aurelianWallPieces} from '../src/showcase/aurelian-walls.js';

const openMap=(w=16,h=12)=>({id:'test-open',width:w,height:h,terrain:Array.from({length:h},()=>Array.from({length:w},()=>'grass'))});

test('1. Tactical Pause & Path Combat: timed guard riposte, all 3 path techniques, quick weapon swap, champion telegraphs & formation line',()=>{
  assert.equal(WORLD_VERSION,7,'WORLD_VERSION remains 7 for save compatibility');

  // Timed guard & riposte + quick weapon swap + Legionary shield_press.
  const world=createWorld({
    map:openMap(),seed:42,
    actors:[
      {id:'hero',name:'Titus',side:'player',role:'soldier',path:'legionary',trainingPath:'legionary',
        kit:['tunic','hamata','gladius','scutum'],reserveWeapon:'spear',at:[10,10],face:[1,0],drawn:true},
      {id:'ally1',name:'Varro',side:'ally',role:'companion',kit:['tunic','gladius','scutum'],at:[8.5,10],face:[1,0],drawn:true},
      {id:'foe1',name:'Raider',side:'enemy',role:'infantry',kit:['tunic','axe'],at:[11.5,10],face:[-1,0],alert:true,aware:['hero']}
    ]
  });
  assert.equal(queueCommand(world,{actorId:'hero',kind:'ability',payload:{abilityId:'brace'}}).ok,true);
  step(world);
  const hero=world.actors.find(a=>a.id==='hero'),foe=world.actors.find(a=>a.id==='foe1');
  assert.equal(hero.braceStartedAt,0);
  // Guarantee a frontal melee block within TIMED_GUARD_TICKS by forcing shield block on a fresh blow.
  hero.attributes={...hero.attributes,agi:30};
  let triggered=false;
  for(let i=0;i<12&&!triggered;i++){
    world.blows.push({attackerId:'foe1',defenderId:'hero'});
    const evs=step(world);
    if(evs.some(e=>e.kind==='riposte-ready'&&e.actorId==='hero'))triggered=true;
  }
  assert.ok(triggered,'blocking a melee blow inside the timed guard window opens Counter-Riposte');
  assert.ok(hero.riposteUntil>world.tick);
  const setup=blowSetup(world,hero,foe);
  assert.ok(setup.mods.some(m=>m.label==='Counter-riposte'&&m.kind==='attack'&&m.value===RIPOSTE_ATTACK));
  assert.ok(setup.mods.some(m=>m.label==='Counter-riposte'&&m.kind==='damage'&&m.value===RIPOSTE_DAMAGE));
  // Resolving one melee blow consumes riposteUntil.
  world.blows.push({attackerId:'hero',defenderId:'foe1'});
  step(world);
  assert.equal(hero.riposteUntil,0);

  // Legionary path technique: shield_press pushes & staggers enemy and braces nearby ally.
  const beforeX=foe.x;
  hero.stamina=30;hero.staggerUntil=0;
  assert.equal(pathTechniqueFor(hero).id,'shield_press');
  assert.equal(queueCommand(world,{actorId:'hero',kind:'pathTechnique'}).ok,true);
  const techEvents=step(world);
  assert.ok(techEvents.some(e=>e.kind==='path-technique'&&e.technique==='shield_press'));
  assert.ok(foe.x>beforeX,'enemy pushed back by shield_press');
  assert.ok(foe.staggerUntil>world.tick,'enemy staggered by shield_press');
  assert.ok(world.actors.find(a=>a.id==='ally1').braceUntil>world.tick,'nearby ally braced by shield_press');

  // Quick weapon swap swaps gladius <-> spear.
  assert.equal(queueCommand(world,{actorId:'hero',kind:'swapWeapon'}).ok,true);
  const swapEvents=step(world);
  assert.ok(swapEvents.some(e=>e.kind==='weapon-swap'&&e.weapon==='spear'&&e.previous==='gladius'));
  assert.ok(hero.kit.includes('spear'));
  assert.equal(hero.reserveWeapon,'gladius');

  // Explorator smoke_flare blocks sightlines and prunes after SMOKE_FLARE_TICKS.
  const expWorld=createWorld({
    map:openMap(),seed:99,
    actors:[{id:'hero',name:'Scout',side:'player',role:'soldier',trainingPath:'explorator',kit:['tunic','spatha'],at:[6,10],face:[1,0],drawn:true},
      {id:'foe',name:'Archer',side:'enemy',role:'archer',kit:['tunic','bow'],at:[18,10],face:[-1,0]}]
  });
  assert.equal(smokeBetween(expWorld,{x:6,z:10},{x:18,z:10}),false);
  assert.equal(queueCommand(expWorld,{actorId:'hero',kind:'pathTechnique',payload:{x:12,z:10}}).ok,true);
  step(expWorld);
  assert.equal(smokeBetween(expWorld,{x:6,z:10},{x:18,z:10}),true,'signal smoke blocks line of sight');
  run(expWorld,SMOKE_FLARE_TICKS+2);
  assert.equal(smokeBetween(expWorld,{x:6,z:10},{x:18,z:10}),false,'smoke screen clears after duration');

  // Librarius tactical_read marks enemies (+4 Attack) and restores 1 Command pip.
  const libWorld=createWorld({
    map:openMap(),seed:101,
    actors:[{id:'hero',name:'Clerk',side:'player',role:'soldier',trainingPath:'librarius',kit:['tunic','gladius','scutum'],at:[8,10],face:[1,0],drawn:true},
      {id:'foe',name:'Guard',side:'enemy',role:'guard',kit:['tunic','spear'],at:[14,10],face:[-1,0]}]
  });
  libWorld.command={capacity:3,left:1,round:1};
  assert.equal(queueCommand(libWorld,{actorId:'hero',kind:'pathTechnique'}).ok,true);
  step(libWorld);
  assert.equal(libWorld.command.left,2,'tactical_read restores 1 Command pip');
  const libSetup=blowSetup(libWorld,libWorld.actors[0],libWorld.actors[1]);
  assert.ok(libSetup.mods.some(m=>m.label==='Tactical read'&&m.value===TACTICAL_READ_ATTACK));

  // Champion heavy-attack telegraph + dodge stagger.
  const champWorld=createWorld({
    map:openMap(),seed:77,
    actors:[
      {id:'hero',name:'Titus',side:'player',role:'soldier',kit:['tunic','hamata','gladius','scutum'],at:[10,10],face:[1,0],drawn:true},
      {id:'champion-gate',name:'Gate Champion',side:'enemy',role:'champion',kit:['tunic','hamata','axe'],at:[12,10],face:[-1,0],alert:true,aware:['hero']}
    ]
  });
  champWorld.telegraphsEnabled=true;
  const champ=champWorld.actors.find(a=>a.id==='champion-gate');
  let warned=false,dodged=false;
  for(let t=0;t<45;t++){
    const evs=step(champWorld);
    if(evs.some(e=>e.kind==='champion-telegraph')){
      warned=true;
      const intel=commandPauseIntel(champWorld);
      assert.equal(intel.telegraphs.length,1);
      assert.match(commandPauseMarkup(intel,{paused:true}),/COMMAND PAUSE/);
      assert.match(commandPauseMarkup(intel,{paused:true}),/Cleaving arc/);
      // Hero sidesteps behind champion to dodge the telegraphed arc.
      champWorld.actors[0].x=15;champWorld.actors[0].z=15;
    }
    if(evs.some(e=>e.kind==='telegraph-dodged'))dodged=true;
  }
  assert.ok(warned&&dodged,'champion fires telegraphed heavy strike and staggers when hero sidesteps');
  assert.ok(Object.keys(CHAMPION_SIGNATURES).length>=10);
  assert.deepEqual(Object.keys(PATH_TECHNIQUES).sort(),['explorator','legionary','librarius']);

  // Drag-to-orient formation line geometry.
  const line=computeFormationLine({x:10,z:10},{x:10,z:22},3);
  assert.equal(line.length,3);
  assert.equal(line[1].z,16);
  assert.ok(Math.abs(line[0].fx)<1.01&&Math.abs(line[0].fz)<1e-6,'perpendicular facing computed cleanly');
});

test('2. Regional Audio Motifs, Expanded Foley Recipes & Latin Command Cues',()=>{
  const original=Math.random;Math.random=()=>{throw new Error('Must not touch Math.random');};
  try{
    const themes=new Set();
    for(const [chapter,expected] of [[1,'danube'],[5,'east'],[8,'senate'],[12,'imperial']]){
      const a=regionalMotifSamples(chapter,'engaged');
      const b=regionalMotifSamples(chapter,'engaged');
      assert.deepEqual(a,b,'regional motifs are deterministic');
      assert.equal(a.theme,expected);
      assert.equal(a.samples[0],0);
      assert.equal(a.samples.at(-1),0);
      assert.ok(a.samples.byteLength<256*1024);
      assert.ok(a.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=.6));
      themes.add(a.theme);
    }
    assert.equal(themes.size,Object.keys(REGIONAL_THEMES).length);
    assert.equal(regionalMotifSamples(1,'silent'),null);
  }finally{Math.random=original;}

  // New procedural foley recipes strictly obey <= 3 layers and <= 1.3 s duration limits.
  for(const cue of ['order-testudo','order-cuneus','order-charge','champion-horn','pilum-stick','siege-launch','riposte','senate-murmur','senate-acclaim','story-chord']){
    const plan=battleSoundPlan(cue);
    assert.ok(plan.layers.length>=1&&plan.layers.length<=3,`${cue} layer count`);
    assert.ok(plan.layers.every(l=>l.offset+l.duration<=1.3),`${cue} duration limit`);
  }

  // Latin command cues map friendly orders and ignore enemies.
  const w={heroId:'hero',squads:[{id:'s1',side:'ally'},{id:'e1',side:'enemy'}]};
  assert.equal(latinCommandCallout([{kind:'order',squadId:'s1',order:'shield-wall'}],w).latin,LATIN_ORDERS['shield-wall'].latin);
  assert.equal(latinCommandCallout([{kind:'order',squadId:'s1',order:'wedge'}],w).cue,'order-cuneus');
  assert.equal(latinCommandCallout([{kind:'order',squadId:'e1',order:'advance'}],w),null);
  assert.equal(speakLine('Hello',{enabled:false}),false,'speech synthesis stays off by default');
});

test('3. Living Political Chambers: SVG Coalition Hemicycle & Career Exhibits',()=>{
  const coalition={
    votes:{for:4,against:3,total:7,majority:4},
    committed:[{id:'v1',name:'Sextus',bloc:'Veterans',letter:'V',stance:3}],
    wavering:[{id:'v2',name:'Marcus',bloc:'Civic',letter:'C',stance:1}],
    against:[{id:'v3',name:'Lucius',bloc:'Landholders',letter:'L',stance:-2}]
  };
  const svg=chamberHemicycleMarkup(coalition,{selectedId:'v2',atRiskIds:['v2']});
  assert.match(svg,/<svg[^>]+class="rt-hemicycle-svg"/);
  assert.match(svg,/data-person="v1"/);
  assert.match(svg,/data-person="v2"[^>]*is-risk|is-risk[^>]*data-person="v2"/);
  assert.match(svg,/ROSTRA/);

  // Career Exhibits: earned via decorations / librarius path, usable once per Contest through Chamber.speak.
  const state=Game.newGame('Aurelius');
  state.chapter=7;state.phase='encounter';
  state.soldier={...(state.soldier??{}),path:'librarius',decorations:['corona_civica']};
  state.encounter={
    id:'ch7-senate',kind:'contest',status:'active',turn:1,turnLimit:6,width:8,height:8,
    terrain:Array.from({length:8},()=>Array(8).fill('chamber')),
    electorate:4,majority:3,promises:[],hardened:[],cooldowns:{},recordUses:[],log:[],
    units:[
      {id:'hero',name:'Aurelius',side:'player',role:'speaker',x:2,y:4,hp:10,maxHp:10,resolve:10,maxResolve:10,moved:false,acted:false,move:3},
      {id:'ally',name:'Crispus',side:'ally',role:'speaker',x:2,y:5,hp:10,maxHp:10,resolve:10,maxResolve:10,moved:false,acted:false,move:3},
      {id:'vet1',name:'Gaius',side:'neutral',role:'voter',bloc:'Veterans',interest:'service',stance:0,x:5,y:3,hp:1,maxHp:1,moved:false,acted:false,move:0},
      {id:'civ1',name:'Decimus',side:'neutral',role:'voter',bloc:'Civic',interest:'law',stance:0,x:5,y:5,hp:1,maxHp:1,moved:false,acted:false,move:0}
    ]
  };
  const exhibits=Chamber.careerExhibits(state);
  assert.ok(exhibits.some(e=>e.id==='exhibit_corona'&&e.available));
  assert.ok(exhibits.some(e=>e.id==='exhibit_librarius'&&e.available));
  const res=Chamber.speak(state,{kind:'exhibit',id:'exhibit_corona'});
  assert.equal(res.ok,true);
  assert.equal(state.encounter.units.find(u=>u.id==='vet1').stance,1,'Veterans delegate moved +1 by Civic Crown exhibit');
  assert.equal(Chamber.presentExhibit(state,'exhibit_librarius').ok,false,'only one career exhibit per Contest');
});

test('4. Animated Living Camps: Ambient Patrols, G4 Animal Motion & Reactive Campfire Scenes',()=>{
  const campWorld={
    kind:'camp',heroId:'hero',
    campPresentation:{ambient:[{id:'sentry1',routine:'watch'},{id:'smith1',routine:'work'}]},
    actors:[{id:'hero',x:2,z:2,alive:true},{id:'sentry1',x:12,z:12,alive:true,moving:false,action:null}]
  };
  const patrol=sampleCampPatrol(campWorld,campWorld.actors[1],{time:3.5,reducedMotion:false});
  assert.ok(patrol&&Number.isFinite(patrol.dx)&&Number.isFinite(patrol.yaw));
  assert.equal(campWorld.actors[1].x,12,'camp patrol never mutates simulation coordinates');
  assert.equal(sampleCampPatrol(campWorld,campWorld.actors[1],{time:3.5,reducedMotion:true}),null,'reducedMotion halts ambient patrol');
  campWorld.actors[0].x=11;campWorld.actors[0].z=12;
  assert.equal(sampleCampPatrol(campWorld,campWorld.actors[1],{time:3.5,reducedMotion:false}),null,'sentry pauses patrol when hero approaches within 3.2 m');

  for(const id of ['g4-horse-bay','g4-mule-pack','g4-ox-grey','g4-camp-dog']){
    const m=sampleAnimalMotion(id,{x:4,z:8},{time:5.2,reducedMotion:false});
    assert.ok(Number.isFinite(m.yOffset)&&Number.isFinite(m.pitch)&&Number.isFinite(m.scaleY));
    assert.deepEqual(sampleAnimalMotion(id,{x:4,z:8},{time:5.2,reducedMotion:true}),{yOffset:0,pitch:0,yawOffset:0,scaleY:1});
  }

  const state=Game.newGame('Aurelius');
  assert.equal(campfireCheckIn(state),null,'no campfire check-in before first battle');
  state.chapter=4;state.completed=[1,2,3];
  state.history=[{id:'ch3-station',chapter:3,kind:'battle',result:'won',losses:0}];
  state.company=[{id:'varro',name:'Optio Varro',recovery:1}];
  state.soldier={...(state.soldier??{}),decorations:['phalerae']};
  const fire=campfireCheckIn(state);
  assert.ok(fire&&fire.lines.length>=3);
  assert.ok(fire.lines.some(l=>l.speaker==='Varro'&&/The silent station.*Every formation held/.test(l.text)));
  assert.ok(fire.lines.some(l=>l.speaker==='Firmus'&&/Varro/.test(l.text)));
  assert.ok(fire.lines.some(l=>l.speaker==='Clerk'&&/Phalerae/.test(l.text)));
  assert.ok(!fire.lines.some(l=>l.speaker==='Aelia'),'Aelia has yet to meet the soldier in Chapter IV');
  state.chapter=8;
  assert.ok(campfireCheckIn(state).lines.some(l=>l.speaker==='Aelia'&&/Phalerae/.test(l.text)));
});

test('5. Multi-Theatre Frontier Skirmish & Archive War-Room Doctrine Mutators',()=>{
  assert.equal(Object.keys(SKIRMISH_THEATRES).length,5);
  assert.equal(Object.keys(SKIRMISH_FACTIONS).length,4);
  assert.equal(Object.keys(SKIRMISH_MODES).length,3);
  for(const theatre of Object.keys(SKIRMISH_THEATRES)){
    const {world,encounter}=createSkirmishWorld({theatre,faction:'persians',mode:'cohort',path:'explorator',doctrine:'pincer',seed:12345});
    assert.equal(world.version,WORLD_VERSION);
    assert.equal(world.doctrineOverride,'pincer');
    assert.equal(world.doctrine?.plan?.id,'pincer','skirmish honors doctrine override');
    assert.equal(encounter.width,world.map.width);
    run(world,30);
    assert.ok(world.tick===30);
  }
  const duel=createSkirmishWorld({theatre:'aurelian-walls',faction:'civil',mode:'duel',path:'legionary'});
  assert.ok(duel.world.actors.some(a=>a.role==='champion'));
  const waves=createSkirmishWorld({theatre:'abritus-marsh',faction:'goths',mode:'waves',path:'librarius'});
  assert.equal(waves.world.mission.waves.length,3);
  assert.match(skirmishSetupView(),/FRONTIER SKIRMISH/);
  assert.match(skirmishBanner({config:{theatre:'palmyra-avenue',mode:'cohort',faction:'palmyra'},world:waves.world}),/Palmyra Colonnade/);
  assert.ok(SKIRMISH_DOCTRINES.includes('pincer'));

  // Archive replay accepts doctrine & controls mutators without mutating source chronicle.
  const src=Game.newGame('Aurelius');
  const ch4Encounter=CHAPTERS[3].encounters[0].id;
  src.history=[{id:ch4Encounter,chapter:4,kind:'battle',turns:7,losses:0,veterans:[]}];
  const before=JSON.stringify(src);
  const replay=Game.createArchiveReplay(src,ch4Encounter,{controls:'realtime',doctrine:'pincer',difficulty:'veteran'});
  assert.equal(replay.ok,true,replay.message);
  assert.equal(replay.state.archiveReplay.doctrine,'pincer');
  assert.equal(replay.state.encounter.realtime.world.doctrineOverride,'pincer');
  assert.equal(replay.state.encounter.realtime.world.doctrine?.plan?.id,'pincer');
  assert.equal(JSON.stringify(src),before,'primary chronicle stays completely untouched');
});

test('6. Native Gamepad & Steam Deck Support + Radial Action Wheels',()=>{
  const actions=[],moves=[],pans=[],radials=[],modes=[];
  let pad={connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0,0,0]};
  const ctrl=createGamepadController({
    getGamepads:()=>[pad],
    onAction:(a,d)=>actions.push([a,d]),
    onMoveAxis:m=>moves.push(m),
    onCameraAxis:c=>pans.push(c),
    onRadial:r=>radials.push(r),
    onInputModeChange:m=>modes.push(m)
  });
  // Press RT (Pause) + push Left Stick halfway (analog walk).
  pad.buttons[GAMEPAD_BUTTONS.RT]={pressed:true,value:1};
  pad.axes=[.4,0,0,0];
  ctrl.poll(100);
  assert.equal(modes.at(-1),'gamepad');
  assert.equal(actions.at(-1)[0],'pause');
  assert.equal(moves.at(-1).walk,true,'half stick deflection walks');
  // Full Left Stick runs; holding RT does not double-fire Pause.
  pad.axes=[.95,0,.6,-.4];
  ctrl.poll(200);
  assert.equal(actions.length,1,'edge-triggered button does not repeat while held');
  assert.equal(moves.at(-1).walk,false,'full stick deflection runs');
  assert.ok(pans.length===1,'right stick pans camera when no radial is open');
  // Hold LB (Ability Radial) + point Right Stick North (slot 0: Strike), then release LB to commit.
  pad.buttons[GAMEPAD_BUTTONS.RT]={pressed:false,value:0};
  pad.buttons[GAMEPAD_BUTTONS.LB]={pressed:true,value:1};
  pad.axes=[0,0,0,-0.9];
  ctrl.poll(300);
  assert.equal(radials.at(-1).kind,'ability');
  assert.equal(radials.at(-1).activeIndex,0);
  pad.buttons[GAMEPAD_BUTTONS.LB]={pressed:false,value:0};
  ctrl.poll(350);
  assert.equal(radials.at(-1),null);
  assert.equal(actions.at(-1)[0],'radial_commit');
  assert.equal(actions.at(-1)[1].slot.id,'strike');
  assert.equal(radialSelectionFromAxis(0,0,8),-1,'center deadzone selects nothing');
  assert.equal(radialSelectionFromAxis(0,-1,RADIAL_ABILITY_SLOTS.length),0);
  assert.match(radialWheelMarkup(RADIAL_ORDER_SLOTS,2,'Squad orders'),/Hold Fast/);
});

test('7. Finale Staging, Route Advisor, Escalation & Opt-In 45° Camera Snap',()=>{
  const state=Game.newGame('Aurelius');
  state.chapter=11;state.meters={army:58,political:42,public:48};
  const adv=Game.finaleRouteAdvisor(state);
  assert.equal(adv.unlockedCount,1);
  assert.equal(adv.routes.find(r=>r.id==='defection').unlocked,true);
  assert.equal(adv.routes.find(r=>r.id==='settlement').unlocked,false);
  assert.deepEqual(adv.routes.find(r=>r.id==='settlement').deficits,['+8 Political Backing']);
  assert.deepEqual(adv.routes.find(r=>r.id==='surrender').deficits,['+12 Public Confidence']);

  // Finale staging draws claimant cohorts forward before the walls while staying clear of wall_gate (gateHalf=12.2) and wall_curtain.
  const layout=finaleLayout({width:10,height:8});
  const claimants=layout.blocks.filter(b=>b.side==='claimant');
  assert.equal(claimants.length,2);
  assert.ok(claimants.every(b=>Math.abs(b.z-layout.gateZ)===15&&b.footprint.minX>10*2.5/2));
  const pieces=aurelianWallPieces(layout);
  assert.ok(pieces.length>0);

  // Opt-in 45° camera snap rotates around FIELD_YAW and resets cleanly on home() / snapBearing(0).
  const mockStage={
    flat:false,fixedCamera:true,cameraView:'follow',focusMode:true,selected:'hero',
    orbit:{yaw:FIELD_YAW,pitch:.6,distance:14},
    encounter:{id:'ch4-bridge',kind:'battle',width:8,height:8,units:[{id:'hero',x:2,y:2,hp:10,maxHp:10}]},
    camera:{fov:45,aspect:1.6},baseTarget:new T.Vector3(),lookOffset:new T.Vector3(),
    world:u=>new T.Vector3(u.x*2.5,0,u.y*2.5),wake(){},
    ...stageCamera
  };
  assert.equal(mockStage.snapBearing(1),true);
  assert.ok(Math.abs(mockStage.orbit.yaw-(FIELD_YAW+Math.PI/4))<1e-6);
  assert.equal(mockStage.snapBearing(-1),true);
  assert.ok(Math.abs(mockStage.orbit.yaw-FIELD_YAW)<1e-6);
  mockStage.snapBearing(2);
  mockStage.home();
  assert.ok(Math.abs(mockStage.orbit.yaw-FIELD_YAW)<1e-6,'home() resets bearing cleanly to FIELD_YAW');
});
