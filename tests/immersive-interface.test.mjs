import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as Game from '../src/core/game.js';
import {createCampaignViews} from '../src/ui/campaign-views.js';
import {fieldMarkup,realtimeEncounterView} from '../src/ui/realtime-view.js';
import {chamberEncounterView} from '../src/ui/chamber-view.js';
import {Document} from './mini-dom.mjs';

const fixtures=JSON.parse(readFileSync(new URL('./fixtures/graphics-scenes.json',import.meta.url),'utf8'));
const camp=chapter=>Game.deserialize(JSON.stringify(fixtures.scenes.find(s=>s.id===`camp-${chapter}`).state));
const documentFor=html=>{const doc=new Document();doc.body.innerHTML=html;return doc;};

test('all twelve camps fill the window (release 12): the strip, the world, and the camp list with the departure, services and a closed dossier',()=>{
  for(let chapter=1;chapter<=12;chapter++){
    const state=camp(chapter),before=Game.serialize(state),view=createCampaignViews(()=>({state,screen:'game',settings:{},lastSaved:'saved'}));
    const html=view.realtimeCamp(),doc=documentFor(html),host=doc.getElementById('rt-host'),services=doc.getElementById('camp-services');
    assert.ok(doc.querySelector('main.world-first'));
    assert.equal(doc.querySelector('header.site-header'),null,'no site header: the strip and the field\'s own Menu take its place');
    assert.equal(doc.querySelector('footer'),null,'no footer: the bar\'s Help takes its place');
    const bar=doc.querySelector('main > .world-camp-bar');assert.ok(bar,'the camp strip');assert.match(bar.textContent,/Chronicle saved/);
    assert.match(bar.querySelector('.eyebrow').textContent,new RegExp(`Next: `),'the next mission');
    assert.ok(html.indexOf('id="rt-host"')<html.indexOf('id="camp-services"'),'the world comes first');
    assert.equal(host.closest('.camp-sidebar'),null,'the world never shares a sidebar');
    assert.equal(services.getAttribute('tabindex'),'-1','the camp list receives focus when it opens');
    assert.ok(services.querySelector('[data-cmd="page-overlay"][data-id="services"]'),'it closes from its own button');
    assert.equal(doc.querySelector('a[href="#camp-services"]'),null,'no link to a list that is no longer on the page');
    assert.equal(doc.querySelectorAll('[data-cmd="start"]').length,1);assert.ok(services.contains(doc.querySelector('[data-cmd="start"]')),'March out heads the camp list');
    assert.equal(doc.querySelectorAll('h1').length,1);
    assert.equal(doc.querySelector('.world-departure .chapter-meta'),null,'rank explanations stay off the first screen');
    const records=doc.getElementById('camp-records');assert.equal(records.open,false);
    assert.ok(records.contains(doc.getElementById('campaign-chapters')));
    assert.ok(records.contains(doc.getElementById('camp-promotion')));
    assert.ok(services.querySelector('[data-cmd="conversation"][data-id="table"]'));
    for(const talk of services.querySelectorAll('#camp-people [data-cmd="conversation"]'))assert.ok(talk.getAttribute('data-place'),'a person in the list names where the soldier goes');
    assert.equal(Game.serialize(state),before,'layout does not change a save or consume randomness');
  }
});

test('the camp strip carries the offline and artwork notices on its own line, never as bands that take the world\'s room',()=>{
  // The owner's request after Gate 4: the "available offline" band came a few seconds after a camp opened and took the
  // world's top 41 pixels. The notices now sit on the strip, beside the save, and the page updates them there.
  for(let chapter=1;chapter<=12;chapter++){
    const state=camp(chapter),art='Preparing chapter artwork · 3/9';
    const doc=documentFor(createCampaignViews(()=>({state,screen:'game',settings:{},lastSaved:'saved',currentChapterOffline:true,artProgress:art})).realtimeCamp());
    const bar=doc.querySelector('main > .world-camp-bar');
    for(const [id,text] of [['offline-status','✓ This chapter is ready offline'],['art-loading-status',art]]){
      const node=doc.getElementById(id);assert.ok(node&&bar.contains(node),`Chapter ${chapter}: ${id} sits on the strip's line`);
      assert.equal(node.textContent,text);assert.equal(node.getAttribute('title'),text,'its whole text is its tooltip');assert.equal(node.hasAttribute('hidden'),false);
      assert.equal(node.getAttribute('role'),'status','it is still announced');
    }
    assert.equal(doc.querySelector('main > .offline-banner'),null,'no band under the strip');assert.equal(doc.querySelector('main > .art-loading-status'),null);
    const quiet=documentFor(createCampaignViews(()=>({state,screen:'game',settings:{},lastSaved:'saved'})).realtimeCamp());
    for(const id of ['offline-status','art-loading-status']){const node=quiet.getElementById(id);
      assert.ok(quiet.querySelector('main > .world-camp-bar').contains(node),'with nothing to say it waits on the line, for the page to fill');
      assert.equal(node.hasAttribute('hidden'),true);assert.equal(node.getAttribute('title'),null);}
  }
});

test('camp, battle and chamber have one fixed camera: no View choice in the strip, and the world first (release 12)',()=>{
  const state=Game.deserialize(JSON.stringify(fixtures.scenes.find(s=>s.id==='board-ch5-mine').state));
  for(const kind of ['camp','field','chamber']){
    const doc=documentFor(fieldMarkup({state,kind}));
    const roster=doc.getElementById('rt-roster');
    assert.equal(roster.getAttribute('role'),'group');
    assert.equal(roster.getAttribute('aria-label'),'Choose your unit');
    assert.equal(doc.querySelector('[data-role="cameraSelect"]'),null,`${kind}: the camera keeps one bearing; F, Z, H and the wheel move it`);
    assert.equal(doc.querySelector('select'),null,`${kind}: nothing to choose in the strip`);
    assert.ok(doc.querySelector('.rt-top [data-role="pauseButton"]'));assert.ok(doc.querySelector('.rt-top [data-role="menuButton"]'));
  }
  assert.ok(documentFor(realtimeEncounterView({state})).querySelector('main.world-first'));
  const chamber=Game.deserialize(JSON.stringify(fixtures.scenes.find(s=>s.id==='board-ch7-council').state));
  assert.ok(documentFor(chamberEncounterView({state:chamber})).querySelector('main.world-first'));
});

test('narrow controls share the full speech toolbar and announce the order preview once',()=>{
  const board=id=>Game.deserialize(JSON.stringify(fixtures.scenes.find(s=>s.id==='board-'+id).state));
  const field=documentFor(fieldMarkup({state:board('ch5-mine'),kind:'field'}));
  const plan=field.getElementById('rt-order-plan');
  assert.equal(plan.querySelectorAll('button').length,6);
  assert.equal(plan.querySelector('[data-role="planReadout"]').getAttribute('aria-live'),'polite');
  assert.equal(field.querySelector('[data-role="speechToggle"]'),null);
  const doc=documentFor(fieldMarkup({state:board('ch11-accounts'),kind:'chamber'}));
  assert.equal(doc.querySelector('[data-role="coalition"]').getAttribute('role'),'group');
  const toggle=doc.querySelector('[data-role="speechToggle"]');
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  const toolbar=doc.getElementById(toggle.getAttribute('aria-controls'));
  assert.equal(toolbar.getAttribute('role'),'toolbar');
  assert.equal(toolbar.getAttribute('aria-label'),'Speeches');
  assert.equal(doc.querySelector('[data-role="voteEstimate"]').getAttribute('aria-hidden'),'true');
  assert.ok(doc.querySelector('[data-role="voteProjection"]'));
  assert.equal(doc.getElementById('rt-order-plan'),null);
});

test('camp keeps one objective in its strip and the briefing over the world, and never hides what stops the departure (release 12)',()=>{
  for(let chapter=1;chapter<=12;chapter++){
    const state=camp(chapter),shell=createCampaignViews(()=>({state,screen:'game',settings:{}})).realtimeCamp();
    // Compare the live field independently of the host's stable identity.
    const field=fieldMarkup({state,kind:'camp'}),doc=documentFor(field),head=doc.querySelector('.rt-top'),page=documentFor(shell);
    assert.equal(head.querySelector('h2'),null,'there is no second title above the world');
    assert.equal(doc.querySelector('[data-role="missionHeadline"]'),null,'the departure objective is not repeated');
    assert.ok(field.indexOf('data-role="missionDetails"')>field.indexOf('id="rt-board"'));
    assert.ok(doc.querySelector('.rt-workspace [data-role="missionDetails"]'),'the briefing opens over the world');
    assert.equal(doc.querySelector('[data-role="missionDetails"]').open,false);
    assert.ok(head.querySelector('[data-role="pauseButton"]'));assert.equal(head.querySelector('[data-role="cameraSelect"]'),null);assert.ok(head.querySelector('[data-role="menuButton"]'));
    assert.equal(page.querySelectorAll('[data-cmd="start"]').length,1);
    const problem=Game.departureCheck(state);
    if(problem){
      const warning=page.getElementById('camp-departure-problem');assert.equal(warning.textContent,problem);assert.equal(warning.closest('details'),null);assert.equal(warning.hidden,false);
      const next=page.querySelector('.world-camp-bar .world-camp-problem');
      assert.equal(next.getAttribute('data-cmd'),'camp-next','the requirement is actionable from the world');
      assert.ok(next.textContent.trim().length>0);assert.ok(next.getAttribute('title').length>0,'the full task and destination remain available');
    }
  }
});

test('a missing preparation is named on the camp strip itself, not only in its tooltip (the owner\'s choice after PR 65)',()=>{
  for(const chapter of [8,9,10]){
    const state=camp(chapter);assert.equal(Game.choose(state,Game.getChapter(state).decision.options[0].id).ok,true);
    const problem=Game.departureCheck(state);assert.ok(problem,`Chapter ${chapter} still needs a preparation`);
    const page=documentFor(createCampaignViews(()=>({state,screen:'game',settings:{}})).realtimeCamp()),next=page.querySelector('.world-camp-bar .world-camp-problem');
    assert.equal(next.textContent,`${problem.replace(/\.$/,'')} →`,'the strip says what is missing');assert.equal(next.getAttribute('data-cmd'),'camp-next','and opens the camp list for it');
    assert.equal(next.getAttribute('title'),`${problem} · Review departure preparations`,'its tooltip holds the whole of it');
  }
});
test('the small camp strip names the destination and keeps its field when a warning arrives',()=>{
  for(const [chapter,compact] of [[1,'Table'],[8,'Terms'],[9,'Stratagem'],[10,'Convoys']]){
    const state=camp(chapter);
    if(chapter!==1)assert.ok(Game.choose(state,Game.getChapter(state).decision.options[0].id).ok);
    for(const saveProblem of ['','Storage is full.']){
      const doc=documentFor(createCampaignViews(()=>({state,settings:{},screen:'game',saveProblem})).realtimeCamp());
      assert.equal(doc.querySelector('.rt-camp-grid').getAttribute('data-key'),'walkable-camp');
      const task=doc.querySelector('.world-camp-problem');
      assert.equal(task.getAttribute('data-compact'),compact);
      assert.match(task.getAttribute('aria-label'),new RegExp(compact,'i'));
      assert.ok(doc.querySelector('[data-cmd="camp-status"]'));
    }
  }
});
test('the compact camp shell retains save recovery and conflict takeover outside optional content',()=>{
  const state=camp(5),html=createCampaignViews(()=>({state,screen:'game',settings:{},saveProblem:'Storage is full.',saveConflict:true})).realtimeCamp(),doc=documentFor(html);
  const warning=doc.querySelector('[role="alert"]');assert.match(warning.textContent,/Storage is full/);
  assert.ok(warning.querySelector('[data-cmd="export"]'));assert.ok(warning.querySelector('[data-cmd="takeover"]'));
  assert.equal(warning.closest('details'),null);assert.ok(html.indexOf('role="alert"')<html.indexOf('id="rt-host"'));
});

test('the camp strip offers one review once preparations are ready. Starting still uses the saved departure command',()=>{
  const state=camp(1),doc=()=>documentFor(createCampaignViews(()=>({state,screen:'game',settings:{}})).realtimeCamp());
  assert.ok(Game.departureCheck(state));assert.equal(doc().getElementById('march-menu'),null);
  assert.ok(Game.choose(state,Game.getChapter(state).decision.options[0].id).ok);
  assert.ok(!Game.departureCheck(state));
  const page=doc(),shortcut=page.getElementById('march-menu');
  assert.equal(shortcut.getAttribute('data-cmd'),'page-overlay');
  assert.equal(shortcut.getAttribute('aria-controls'),'camp-services');
  assert.equal(shortcut.getAttribute('data-id'),'services');
  assert.equal(page.querySelectorAll('[data-cmd="start"]').length,1);
  assert.equal(page.querySelectorAll('#march-review').length,1);
  assert.equal(page.querySelectorAll('[data-cmd="known-service"]').length,0);
});
