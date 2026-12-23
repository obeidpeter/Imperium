import test from 'node:test';
import assert from 'node:assert/strict';
import * as Game from '../src/core/game.js';
import {CHAPTERS,OATH,sceneLines} from '../src/data/campaign.js';
import {speakerCaption,stagedStoryLines,storyDue,storyHeading} from '../src/data/story-stages.js';
import {currentStory,storyPassage,storyScene,storySpeaker,storyTranscript} from '../src/ui/story-scene.js';
import {chroniclePanel} from '../src/ui/soldier-views.js';
import {chapterAssets} from '../src/ui/art.js';
import {Document} from './mini-dom.mjs';
import {bootApp} from './inert-app.mjs';

const documentFor=html=>{const doc=new Document();doc.body.innerHTML=html;return doc;};
// Authored stages, isolated from play: not evidence of a legal route.
function at(chapter,{index=0,decided=true,phase='camp',decisions={},oath=chapter>1,patron=0}={}){
  const state=Game.newGame('Titus Test'),data=CHAPTERS[chapter-1];
  Object.assign(state,{chapter,encounterIndex:index,phase,oath,decisions:{...decisions,...(decided?{[data.decision.id]:decisions[data.decision.id]??data.decision.options[0].id}:{})}});
  state.relationships.patron=patron;
  if(index)state.history=[{id:data.encounters[index-1].id,chapter,kind:data.encounters[index-1].kind,turns:8,losses:0,veterans:[]}];
  return state;
}
// Every stage of the campaign's story, in the branches that change who is there to speak.
function* stages(){
  for(const chapter of CHAPTERS)for(const lucan of ['carry','leave'])for(const varro of ['save','obey'])for(const patron of [-10,10])for(const option of chapter.decision.options){
    const decisions={...(chapter.id>2?{ch2:lucan}:{}),...(chapter.id>6?{ch6:varro}:{}),[chapter.decision.id]:option.id},settings={decisions,patron};
    yield at(chapter.id,{...settings,decided:false,decisions:Object.fromEntries(Object.entries(decisions).filter(([id])=>id!==chapter.decision.id))});
    for(let index=0;index<chapter.encounters.length;index++)yield at(chapter.id,{...settings,index});
    yield at(chapter.id,{...settings,index:chapter.encounters.length,phase:'promotion'});
    if(chapter.id===12)yield at(12,{...settings,index:chapter.encounters.length,phase:'epilogue'});
  }
}
const turns={controlsModel:'turns',controlsChosen:true,battleView:'2d'};
const words=app=>app.find('#scene-words').textContent;
const scene=app=>app.modal().open&&app.modal().dataset.scene==='true';

test('real-time play is told in its own words: the same passages, line for line, with nothing about turns or tiles',()=>{
  const TURN_BASED=/\b(tiles?|tokens?|grid|(?:per|each|automatic) turn|command capacity|select an action|then confirm|spending your first movement)\b/i;
  let reworded=0;
  for(const state of stages()){
    const chapter=CHAPTERS[state.chapter-1];
    for(const [turnBased,realtime] of [...['intro','aftermath'].map(stage=>[sceneLines(chapter,stage,state),sceneLines(chapter,stage,state,{live:true})]),[stagedStoryLines(state),stagedStoryLines(state,{live:true})]]){
      assert.deepEqual(realtime.map(line=>line.speaker),turnBased.map(line=>line.speaker),'A reading position means the same passage in either mode');
      for(const [i,line] of realtime.entries()){
        assert.doesNotMatch(line.text,TURN_BASED,`Chapter ${chapter.id}`);assert.deepEqual(Object.keys(line),['speaker','text']);
        if(line.text!==turnBased[i].text)reworded++;
      }
    }
  }
  assert.ok(reworded>0);
  assert.match(sceneLines(CHAPTERS[0],'intro',null)[2].text,/clear tile/,'Turn-based play keeps the wording of its controls');
});

test('a stage of the story is due once: in camp, at a promotion and at the reign, never in a battle or in Practice',()=>{
  const state=Game.newGame('Titus');assert.equal(storyDue(state),'ch1:arrival');assert.equal(storyDue(null),null);
  assert.equal(Game.setStoryProgress(state,0).ok,true);assert.equal(storyDue(state),null,'A stage read in part is told');
  assert.equal(Game.choose(state,'cover').ok,true);assert.equal(storyDue(state),'ch1:briefing:0','A decision reaches a new one');
  assert.equal(Game.startEncounter(state).ok,true);assert.equal(storyDue(state),null);
  assert.equal(storyDue({...at(3),archiveReplay:true}),null);
  assert.equal(storyDue(at(3,{index:2,phase:'promotion'})),'ch3:promotion');assert.equal(storyDue(at(12,{index:2,phase:'epilogue'})),'ch12:epilogue');
});

test('a scene’s heading says what it tells of, and a speaker’s caption never tells the future',()=>{
  const kind=state=>storyHeading(state).kind;
  assert.deepEqual(storyHeading(at(1,{decided:false})),{kind:'arrival',title:'The Oath',note:`${CHAPTERS[0].year} · ${CHAPTERS[0].location}`});
  assert.deepEqual(storyHeading(at(1,{decisions:{ch1:'cover'}})),{kind:'decision',title:CHAPTERS[0].decision.options.find(o=>o.id==='cover').label,note:'Your decision'});
  assert.equal(storyHeading(at(1,{index:1})).note,'After the drill');assert.equal(kind(at(1,{index:1,oath:true})),'oath');
  assert.deepEqual([storyHeading(at(4,{index:1})).note,storyHeading(at(7,{index:1})).note],['After the battle','After the vote']);
  assert.equal(kind(at(5,{index:2,phase:'promotion'})),'closing');assert.equal(kind(at(12,{index:2,phase:'epilogue'})),'acclamation');
  assert.match(speakerCaption('Crispus',3),/^Tribune/);assert.match(speakerCaption('Crispus',11),/^Senator/);assert.doesNotMatch(speakerCaption('Lucan',1),/legion|wing|veterans/);
  assert.equal(speakerCaption('Aelia',5),null,'Nobody is introduced before they are met');
});

test('the men beside a recruit are counted one by one, and squads from Chapter IV; losses have a passage of their own',()=>{
  const told=(chapter,losses,veterans=[])=>{const state=at(chapter,{index:1});state.history[0]={...state.history[0],id:CHAPTERS[chapter-1].encounters[0].id,losses,veterans};return Game.storyLines(state,{records:false}).map(line=>line.text);};
  assert.match(told(3,0)[0],/ Everyone who marched out beside you came back; the company roll commends it\.$/);assert.match(told(3,1)[1],/^One of the men beside you was carried from the field/);
  assert.match(told(3,2)[1],/^Two of the men beside you were carried/);assert.doesNotMatch(told(3,1).join(' '),/formation/i);
  assert.match(told(4,0)[0],/ Every formation you led out came back; the company roll commends it\.$/);
  assert.match(told(4,1,[{name:'Titus Firmus',withdrawn:true},{name:'Gnaeus Rufus',withdrawn:false}])[1],/^One of your formations withdrew .* The recovery roll names Titus Firmus\. /);
  for(const chapter of [3,4])assert.equal(told(chapter,1).length,told(chapter,0).length+1,'A field nobody was lost on asks for no page of its own');
});

test('every scene shows one passage at a time, over its painting, and leaves the chronicle alone',()=>{
  for(const state of stages()){
    // The oath's painting is the title's too, so every player has it; a chapter's download has the rest.
    const pictures=new Set([...chapterAssets(state.chapter),'./assets/scenes/frontier-oath.webp']);
    const before=JSON.stringify(state),story=currentStory(state,{live:true}),{lines}=story;
    assert.ok(lines.length>=2,story.key);assert.ok(!lines.some(line=>['The company roll','The provincial record'].includes(line.speaker)),'The records stay on the page');
    for(const [index,line] of lines.entries()){
      const doc=documentFor(storyScene({...story,index})),who=storySpeaker(line.speaker,state.chapter),next=doc.querySelector('[data-cmd="scene-next"]').textContent;
      for(const picture of doc.querySelectorAll('img'))assert.ok(pictures.has(picture.getAttribute('src')),`Chapter ${state.chapter} downloads ${picture.getAttribute('src')}`);
      assert.equal(doc.querySelectorAll('.scene-art img').length,1);assert.equal(doc.querySelector('#panel-title').textContent,story.heading.title);
      assert.ok(doc.querySelector('#scene-words').textContent.includes(line.text));assert.equal(doc.querySelector('[data-cmd="scene-back"]').disabled,index===0);
      assert.equal(doc.querySelector('.scene-speaker strong')?.textContent,who.narrator?undefined:who.name);
      assert.match(next,index<lines.length-1?/^Continue/:/^(To the camp|To the appointment|See your reign)/);
    }
    assert.equal(JSON.stringify(state),before);
  }
  const named=name=>documentFor(storyPassage({chapter:7,heading:{kind:'arrival'},lines:[{speaker:name,text:'—'}]}));
  assert.ok(named('Severianus').querySelector('.scene-portrait'));assert.equal(named('Severianus’s messenger').querySelector('.scene-portrait'),null,'A messenger does not wear his master’s face');
});

test('the oath is sworn in its own scene, in its own words, and they come back at the acclamation',()=>{
  const sworn=currentStory(at(1,{index:1,oath:true})),doc=documentFor(storyScene({...sworn,index:0}));
  assert.equal(doc.querySelector('#scene-words').textContent,`“${OATH}”`);assert.ok(doc.querySelector('.scene-seal'));
  assert.equal(doc.querySelector('.scene-art').dataset.ceremony,'oath');
  const reign=currentStory(at(12,{index:2,phase:'epilogue'})),index=reign.lines.findIndex(line=>line.text===OATH);
  assert.ok(index>=0);assert.equal(documentFor(storyScene({...reign,index})).querySelector('.scene-art').dataset.ceremony,'accession');
  assert.equal(reign.lines.filter(line=>line.text===OATH).length,1);
});

test('the camp list and the Chronicle keep every passage that applies, and only those',()=>{
  const state=at(1,{decided:false}),list=storyTranscript(state,{live:true}),lines=Game.storyLines(state,{live:true});
  const doc=documentFor(list);assert.ok(doc.querySelector('[data-cmd="story-scene"]'));assert.equal(doc.querySelectorAll('p').length,lines.length+1);
  for(const line of lines)assert.ok(doc.body.textContent.includes(line.text));
  // Two versions of a passage exist where a decision changes it: the Chronicle tells the one that happened.
  const chapter=CHAPTERS.find(c=>c.aftermath.some(line=>line.when)||c.intro.some(line=>line.when));
  for(const lucan of ['carry','leave']){
    const told=at(chapter.id,{index:2,phase:'promotion',decisions:{ch2:lucan}});told.completed=[...told.completed??[],chapter.id];
    const text=documentFor(chroniclePanel(told,{live:true})).body.textContent;
    for(const line of sceneLines(chapter,'intro',told,{live:true}))assert.ok(text.includes(line.text));
    for(const line of chapter.intro)if(!sceneLines(chapter,'intro',told).some(shown=>shown.text===line.text)&&!line.live)assert.ok(!text.includes(line.text));
    assert.ok(!text.includes('Aurelius Marcellus'),'The player’s own name stands in the passages');
  }
});

test('New Game opens the chapter’s story, passage by passage, and the chronicle keeps it as told',async t=>{
  const app=await bootApp(t,{name:'story-new',settings:turns});await app.click('new');await app.click('begin');
  assert.ok(scene(app),'The opening is told before anything is asked');
  const lines=sceneLines(CHAPTERS[0],'intro',app.saved()),painting=app.find('#modal .scene-art img');assert.equal(words(app),lines[0].text);
  assert.equal(app.modal().getAttribute('aria-describedby'),'scene-words');assert.equal(app.doc.activeElement.dataset.cmd,'scene-next');
  assert.equal(storyDue(app.saved()),'ch1:arrival','A scene left half-way is told again');
  for(let i=1;i<lines.length;i++){await app.click('scene-next');assert.equal(words(app),lines[i].text);}
  assert.ok(app.find('#modal .scene-art img')===painting,'The painting stays while the words change');
  assert.equal(app.doc.activeElement.dataset.cmd,'scene-next','The keyboard stays on Continue');
  // Lucan is met, in his own words, before the first decision asks about him.
  assert.ok(lines.some(line=>line.speaker==='Lucan'));
  await app.click('scene-next');
  assert.equal(app.modal().open,false);assert.equal(app.modal().dataset.scene,undefined);assert.equal(storyDue(app.saved()),null);
  assert.equal(app.saved().decisions.ch1,undefined);
  const again=await bootApp(t,{name:'story-again',save:app.saved(),settings:turns});
  await again.click('continue');assert.equal(scene(again),false,'A told stage is not told again');
});

test('the arrows turn the passages, a held key turns one, and Esc ends the scene as Skip does',async t=>{
  const app=await bootApp(t,{name:'story-keys',save:Game.newGame('Titus'),settings:turns});
  assert.equal(app.modal().open,false,'The title page tells nothing');
  await app.click('continue');assert.ok(scene(app));
  const lines=sceneLines(CHAPTERS[0],'intro',app.saved()),press=(key,extra={},from=app.modal())=>{const event=Object.defineProperties(new Event('keydown',{bubbles:true,cancelable:true}),
    Object.fromEntries(Object.entries({key,repeat:false,...extra}).map(([name,value])=>[name,{value}])));from.dispatchEvent(event);return event;};
  assert.equal(press('ArrowRight').defaultPrevented,true);assert.equal(words(app),lines[1].text);
  press('ArrowRight',{repeat:true});assert.equal(words(app),lines[1].text);assert.equal(press('Enter',{repeat:true}).defaultPrevented,true,'A held Enter does not press Continue again');
  assert.equal(press('Enter',{},app.find('[data-cmd="scene-skip"]')).defaultPrevented,false,'On a button, Enter is the button’s own');assert.equal(words(app),lines[1].text);
  // The focus need not rest on a button: a click on the words leaves it on the scene, and Tab has one stop outside the dialog.
  assert.equal(press('Enter').defaultPrevented,true);assert.equal(words(app),lines[2].text,'From the scene itself, Enter is Continue');
  assert.equal(app.doc.activeElement.dataset.cmd,'scene-next','and the focus is back on the button');
  press('ArrowLeft',{},app.doc.body);assert.equal(words(app),lines[1].text,'The arrows turn the passages from outside the dialog too');
  press('Enter',{},app.doc.body);assert.equal(words(app),lines[2].text);press('ArrowLeft');
  press('ArrowLeft');press('ArrowLeft');assert.equal(words(app),lines[0].text);assert.equal(app.find('[data-cmd="scene-back"]').disabled,true);
  assert.equal(app.doc.activeElement.dataset.cmd,'scene-next','The focus does not rest on a button that is off');
  for(let i=0;i<lines.length+2;i++)press('ArrowRight');
  assert.ok(scene(app),'The arrows never end the scene');assert.equal(words(app),lines.at(-1).text);
  app.modal().close();await app.settle();
  assert.equal(scene(app),false);assert.equal(storyDue(app.saved()),null,'Esc counts it as told');
});

test('a decision’s consequence is told when it is made, once the dialog in hand has closed',async t=>{
  const app=await bootApp(t,{name:'story-decision',save:Game.newGame('Titus'),settings:turns});
  await app.click('continue');await app.click('scene-skip');assert.equal(app.modal().open,false);assert.equal(storyDue(app.saved()),null);
  await app.click('choose','cover');assert.ok(scene(app));
  assert.equal(app.find('#panel-title').textContent,CHAPTERS[0].decision.options.find(o=>o.id==='cover').label);assert.equal(app.find('.scene-speaker strong').textContent,'Lucan');
  assert.equal(app.saved().decisions.ch1,'cover','The choice is saved before its scene');
  await app.click('scene-next');await app.click('scene-next');assert.equal(app.modal().open,false);assert.equal(storyDue(app.saved()),null);
  // The camp list keeps the passages, and shows the scene again without changing the chronicle.
  const before=app.raw();await app.click('story-scene');assert.ok(scene(app));assert.match(app.find('[data-cmd="scene-skip"]').textContent,/^Close/);
  await app.click('scene-next');assert.match(app.find('[data-cmd="scene-next"]').textContent,/^Close/);await app.click('scene-next');
  assert.equal(app.modal().open,false);assert.equal(app.raw(),before);
});

test('Story scenes can be turned off: the camp list still has every word, and turning them on tells the stage in hand',async t=>{
  const app=await bootApp(t,{name:'story-off',save:Game.newGame('Titus'),settings:{...turns,storyScenes:false}});
  await app.click('continue');assert.equal(app.modal().open,false);
  assert.ok(app.page().includes(sceneLines(CHAPTERS[0],'intro',app.saved())[1].text.slice(0,40)));
  await app.click('menu');await app.click('settings');assert.equal(app.find('#story-scenes').checked,false);
  await app.change('#story-scenes',{checked:true});assert.equal(app.settings().storyScenes,true);assert.equal(scene(app),false,'Nothing opens over Settings');
  await app.click('close-modal');await app.settle();assert.ok(scene(app));
  // Another panel taking the scene's place leaves the stage untold, for the next visit.
  await app.command('settings');assert.equal(scene(app),false);assert.equal(app.modal().dataset.panel,'settings');assert.equal(storyDue(app.saved()),'ch1:arrival');
});
