// Regression checks for the Windows real-time playtest findings. Uses a built
// production site, fresh browser contexts, visible settings/import/start controls
// and ordinary keyboard/button actions. Checkpoints are earned by the legal
// campaign harness. The explicitly labelled layout probe temporarily changes
// presentation text/visibility only; no campaign or simulation state is injected.
// This is automated Chromium evidence, not a human or physical-device playtest.
// Run: node scripts/build.mjs && node scripts/realtime-polish-smoke.mjs
// Set PLAYWRIGHT_MODULE if Playwright is installed outside this repository.
import assert from 'node:assert/strict';
import http from 'node:http';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {menuCommand,storyScenesOff,revealControl,throttleCpu,watchEventLine,openRoster} from './ui-smoke-navigation.mjs';
import * as Game from '../src/core/game.js';
import {runCommandCampaign} from './command-autoplay.mjs';
import {step} from '../src/core/realtime/simulation.js';

const root=fileURLToPath(new URL('../dist/',import.meta.url));
await access(`${root}index.html`).catch(()=>{throw new Error('Build the production site first: node scripts/build.mjs');});
const build=JSON.parse(await readFile(`${root}build-report.json`,'utf8'));
let playwright;
for(const specifier of [process.env.PLAYWRIGHT_MODULE,'playwright'].filter(Boolean)){
  try{const module=await import(specifier);playwright=module.chromium?module:module.default;break;}catch{}
}
assert.ok(playwright?.chromium,'Set PLAYWRIGHT_MODULE to an installed Playwright module.');
const wanted=new Set(['ch1-training','ch1-road','ch2-marsh','ch5-mine','ch7-council']),codes=new Map(),stop=new Error('checkpoints earned');
try{runCommandCampaign({featureEdition:35,onCheckpoint:s=>{
  const id=Game.getChapter(s).encounters[s.encounterIndex]?.id;
  if(wanted.has(id)&&!codes.has(id))codes.set(id,Game.encodeSave(s));
  if(codes.size===wanted.size)throw stop;
}});}catch(error){if(error!==stop)throw error;}
assert.equal(codes.size,wanted.size,'Every checkpoint is reached through the legal campaign.');
// A legal failure: allow the drill's clock to run out without giving an order.
const failed=Game.decodeSave(codes.get('ch1-training'));
assert.equal(Game.startEncounter(failed,{controls:'realtime'}).ok,true);
const failedWorld=Game.realtimeWorld(failed);
for(let i=0;i<10000&&failedWorld.status==='active';i++)step(failedWorld);
assert.equal(failedWorld.status,'lost');assert.equal(Game.saveRealtime(failed,failedWorld).ok,true);
codes.set('failed-drill',Game.encodeSave(failed));
const output=fileURLToPath(new URL('../tests/visual-results/realtime-polish/',import.meta.url));await mkdir(output,{recursive:true});
const server=http.createServer((req,res)=>serveRequest(req,res,root));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/`;
const browser=await playwright.chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const problems=[],evidence={kind:'automated Chromium; legal checkpoints; no simulation injection',build:build.revision,
  view:'2D battlefields; WebGL equipped-kit preview',checks:[],
  limitations:['Kit rotation is exercised through visible controls and stable geometry. Rendered rotation needs manual Windows verification: Chromium headless-shell capture stalls after a WebGL turn.']};
const text=(page,selector)=>page.locator(selector).textContent();
const paused=page=>page.evaluate(()=>window.__realtime.paused());
const tick=page=>page.evaluate(()=>window.__realtime.world().tick);
async function pause(page,value=true){if(await paused(page)!==value)await page.click('[data-role="pauseButton"]');await page.waitForFunction(v=>window.__realtime.paused()===v,value);}
async function restore(viewport,id){
  const context=await browser.newContext({viewport}),page=await context.newPage();await throttleCpu(page);page.setDefaultTimeout(30000);
  page.on('pageerror',e=>problems.push(e.message));page.on('console',m=>{if(m.type()==='error')problems.push(m.text());});
  await page.goto(`${base}?dev`);
  await menuCommand(page,'settings');
  await (await revealControl(page,'#controls-model')).selectOption('realtime');
  await page.locator('#modal [data-cmd="close-modal"]').first().click();
  await menuCommand(page,'settings');await storyScenesOff(page);
  await revealControl(page,'#pause-sighted');
  await (await revealControl(page,'#battle-view')).selectOption('2d');
  await (await revealControl(page,'#graphics-quality')).selectOption('performance');
  for(const id of ['pause-sighted','pause-hurt','pause-squad','pause-objective','pause-order'])await (await revealControl(page,`#${id}`)).uncheck();
  await (await revealControl(page,'#modal [data-cmd="restore"]')).click();
  await page.fill('#restore-code',codes.get(id));await page.click('[data-cmd="import-code"]');await page.click('[data-cmd="confirm-import"]');
  if(id==='failed-drill'){await page.waitForSelector('.rt-result');return page;}
  await page.waitForSelector('.camp-page');await (await revealControl(page,'[data-cmd="start"]')).click();
  await page.waitForSelector(`.rt-field[data-kind="${id==='ch7-council'?'chamber':'field'}"] .rt-scene[data-ready="true"]`);
  if(['ch1-road','ch5-mine'].includes(id)){
    assert.equal(await paused(page),true,`${id}: a fresh battle gives a planning pause`);
    assert.equal(await tick(page),0,`${id}: reviewing the mission spends no battle time`);
    evidence.checks.push({name:`${id} opens paused before its first simulation tick`,pass:true});
  }
  if(id==='ch2-marsh'){
    assert.equal(await paused(page),true,'The first rescue opens paused for a safe look at the casualty, threat and marker');
    assert.equal(await tick(page),0,'Planning the first rescue spends no simulation time');
    evidence.checks.push({name:'First rescue opens paused before its first simulation tick',pass:true});
  }
  await pause(page);console.log(`ready - ${id} at ${viewport.width} × ${viewport.height}`);return page;
}
async function layout(page,label){
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.rt-veil')).opacity)===0);
  // Geometric checks use document coordinates: scrolling must not turn an
  // overlapping overlay into a false pass. No screenshot-dependent thresholds.
  const result=await page.evaluate(()=>{
    const board=document.querySelector('#rt-board'),r=board.getBoundingClientRect();
    const rect=el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
    const visible=el=>!el.hidden&&getComputedStyle(el).display!=='none'&&el.getClientRects().length;
    // Release 12: the strip, the bar and the chamber's bands never cover the action region; lessons, a conversation,
    // All actions, the log and an opened Votes & delegates drop over the world by design, inside its own area.
    // Compact groups use display:contents. Measure their actual buttons.
    const rail=(selector,child)=>{const el=document.querySelector(selector);return visible(el)?el:[...document.querySelectorAll(child)].find(visible);};
    const panels=[...document.querySelectorAll('.rt-top,.rt-hud,.rt-deploy,.rt-rivals,.rt-field>.rt-status-strip,.rt-chronicle-bar,.rt-chamber-strip')].filter(visible);
    const overlap=panels.filter(el=>{const b=el.getBoundingClientRect();return Math.min(b.right,r.right)-Math.max(b.left,r.left)>1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>1;}).map(el=>el.className);
    return {viewport:{w:innerWidth,h:innerHeight},canvas:rect(board),overlap,documentWidth:document.documentElement.scrollWidth,documentHeight:document.documentElement.scrollHeight,
      feedback:rect(document.querySelector('.rt-message-area')),units:rect(rail('.rt-unit-dock','.rt-roster-button')),actions:rect(rail('.rt-ability-area','.rt-primary-actions')),
      panels:panels.map(el=>({name:el.className,...rect(el)})),targetLive:document.querySelector('[data-role="targetLine"]')?.getAttribute('aria-live')};
  });
  assert.deepEqual(result.overlap,[],`${label}: controls, lessons and conversations never cover the action region`);
  assert.ok(result.canvas.h>=254&&result.canvas.w>=300,`${label}: usable canvas dimensions ${JSON.stringify(result.canvas)}`);
  assert.ok(result.documentWidth<=result.viewport.w+1,`${label}: no document-wide horizontal overflow`);
  assert.ok(result.documentHeight<=result.viewport.h+1,`${label}: nothing on the page scrolls`);
  // In the bar the message lines sit above the actions, and never over the units (beside them on a desktop, above on a phone).
  const apart=(a,b)=>a.x+a.w<=b.x+1||b.x+b.w<=a.x+1||a.y+a.h<=b.y+1||b.y+b.h<=a.y+1;
  assert.ok(result.actions.h>0&&result.units.h>0,`${label}: actions and unit selectors have visible hit areas`);
  assert.ok(result.feedback.y+result.feedback.h<=result.actions.y+1,`${label}: live target/feedback is above the ability row`);
  assert.ok(apart(result.feedback,result.units),`${label}: live target/feedback never covers the unit row`);
  assert.notEqual(result.targetLive,'assertive','Continuous target updates must not repeatedly interrupt speech');
  evidence.checks.push({name:label,...result});
  await page.locator('.rt-field').screenshot({path:`${output}${label}.png`});
}
async function stableGuidance(page,label){
  const result=await page.evaluate(()=>{
    const board=document.querySelector('#rt-board'),message=document.querySelector('[data-role="messageLine"]'),notice=document.querySelector('[data-role="notice"]');
    const box=el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
    const before=box(board),original=message.textContent,hidden=notice.hidden,body=notice.querySelector('[data-role="noticeBody"]'),oldBody=body.textContent;
    const world=JSON.stringify(window.__realtime.world());
    message.textContent='This delegate is outside speaking distance. Move closer within the highlighted area, or choose another delegate. No speech is spent. '.repeat(8);
    body.textContent='Opportunity secured. The engineer has opened a second route.';notice.hidden=false;
    const during=box(board),noticeBox=box(notice),guidance={overflow:getComputedStyle(message).overflowY,scroll:message.scrollHeight,height:message.clientHeight,focusable:message.tabIndex===0};
    notice.hidden=hidden;body.textContent=oldBody;message.textContent=original;
    return {before,during,after:box(board),noticeBox,guidance,unchanged:world===JSON.stringify(window.__realtime.world())};
  });
  assert.deepEqual(result.during,result.before,`${label}: long hover guidance and a battlefield notice cannot resize or move the world`);
  assert.deepEqual(result.after,result.before,`${label}: dismissing the notice cannot move a target under the pointer`);
  assert.ok(result.noticeBox[1]>=result.before[1]&&result.noticeBox[1]+result.noticeBox[3]<=result.before[1]+result.before[3],`${label}: the notice is anchored inside the visible world`);
  assert.equal(result.unchanged,true,'The synthetic presentation probe never changes the simulation');
  assert.equal(result.guidance.overflow,'auto');assert.ok(result.guidance.scroll>result.guidance.height,'Long guidance remains available by scrolling');
  assert.equal(result.guidance.focusable,true,'Keyboard users can focus and scroll the full guidance');
  evidence.checks.push({name:`Stable guidance geometry (${label}; synthetic presentation only)`,pass:true,...result});
}
try{
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
    const failed=await restore(viewport,'failed-drill');await failed.waitForFunction(()=>document.activeElement?.id==='rt-result-title');
    const box=await failed.locator('.rt-result [data-cmd="retry"]').boundingBox();
    assert.ok(box.y>=0&&box.y+box.height<=viewport.height,'Retry is visible without scrolling');
    await failed.locator('.rt-result [data-cmd="retry"]').click();
    await failed.waitForFunction(()=>window.__realtime.world().tick===0&&window.__realtime.world().status==='active');
    await failed.waitForSelector('.rt-scene[data-ready="true"]');
    assert.equal(await tick(failed),0);assert.equal(await paused(failed),true);
    await failed.waitForSelector('[data-role="lesson"]:not([hidden])');
    evidence.checks.push({name:`Failure focuses visible Retry and restarts the guided drill at tick zero (${viewport.width}px)`,pass:true});
    await failed.context().close();
  }
  const road=await restore({width:580,height:700},'ch1-road');
  await layout(road,'road-narrow');
  const untargeted=await road.evaluate(()=>document.querySelector('#rt-board').getBoundingClientRect().height);
  await road.locator('#rt-board').focus();await road.keyboard.press('KeyT');
  await road.waitForFunction(()=>/\d+ m.*HP/.test(document.querySelector('[data-role="targetLine"]')?.textContent??''));
  // Polish after Gate 4: the target's line takes the message line's place, and its details open over the world.
  assert.equal(await road.evaluate(()=>document.querySelector('#rt-board').getBoundingClientRect().height),untargeted,'Choosing a target by keyboard keeps the world’s size');
  evidence.checks.push({name:'Choosing a target by keyboard keeps the world’s size',pass:true,worldHeight:untargeted});
  // Polish after Gate 4: Escape closes Target details first, keeping the target and the Menu shut.
  await road.click('[data-role="targetDetails"] > summary');assert.equal(await road.evaluate(()=>document.querySelector('[data-role="targetDetails"]').open),true,'Target details open');
  await road.keyboard.press('Escape');
  assert.equal(await road.evaluate(()=>document.querySelector('[data-role="targetDetails"]').open),false,'Escape closes Target details');
  assert.equal(await road.evaluate(()=>!document.querySelector('[data-role="targetLine"]').hidden&&!document.querySelector('#modal')?.open),true,'and keeps the target, with the Menu shut');
  evidence.checks.push({name:'Escape closes Target details first, keeping the target',pass:true});
  await road.locator('#rt-board').focus();
  const before=await text(road,'[data-role="targetLine"]'),initial=Number(before.match(/(\d+) m/)?.[1]);
  assert.ok(initial>5,`The selected enemy starts at a measurable distance: ${before}`);
  await road.keyboard.press('Enter');await pause(road,false);
  await road.waitForFunction(start=>{
    const s=document.querySelector('[data-role="targetLine"]')?.textContent??'',distance=Number(s.match(/(\d+) m/)?.[1]);
    return Number.isFinite(distance)&&distance<=start-5;
  },initial,{timeout:60000});
  const approaching=await text(road,'[data-role="targetLine"]');
  assert.notEqual(approaching,before,'The chosen target forecast updates while movement closes the range');
  await road.waitForFunction(()=>{
    const w=window.__realtime.world(),h=w.actors.find(a=>a.id===w.controlled),t=w.actors.find(a=>a.id===h?.lock);
    const line=document.querySelector('[data-role="targetLine"]')?.textContent??'';
    return t?.alive&&Math.hypot(h.x-t.x,h.z-t.z)<=3&&/\b[0-3] m/.test(line)&&!line.includes('Ambush: he has not seen you');
  },null,{timeout:60000});
  evidence.checks.push({name:'target forecast follows approach and detection',before,approaching,melee:await text(road,'[data-role="targetLine"]')});
  // Reproduce the reported focus failure: List puts focus on Use; P must work
  // without manually returning focus to the canvas first.
  await pause(road,false);await road.click('[data-role="listButton"]');
  await road.locator('[data-role="listOptions"] button:not(:disabled)').first().focus();
  assert.equal(await road.evaluate(()=>document.activeElement?.textContent),'Use');
  const boardBox=()=>road.locator('#rt-board').boundingBox();
  const runningBox=await boardBox();
  // "Paused." shows for 2.6 s, which a slow frame can outlast: each change of the bar's event line is recorded as it
  // happens, with its tooltip and the world's height at that moment (read-only).
  await road.evaluate(()=>{const line=document.querySelector('[data-role="eventLine"]'),board=document.querySelector('#rt-board');window.__lineSnaps=[];
    new MutationObserver(()=>window.__lineSnaps.push({text:line.textContent,title:line.getAttribute('title'),height:board.getBoundingClientRect().height}))
      .observe(line,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['title']});});
  await road.keyboard.press('KeyP');await road.waitForFunction(()=>window.__realtime.paused());
  const stopped=await tick(road);await road.waitForTimeout(400);assert.equal(await tick(road),stopped,'P from a Use button stops every simulation tick');
  await road.waitForSelector('.rt-cmd-badge');
  assert.deepEqual(await boardBox(),runningBox,'Opening Command Pause keeps the same picking rectangle');
  // The owner's request after Gate 4: the bar's event line keeps its room, so a message coming or going never changes
  // the world's size. "Paused." is said, then clears while the world stays paused (nothing else is said meanwhile).
  await road.waitForFunction(()=>{const a=window.__lineSnaps,i=a.findIndex(x=>x.text==='Paused.');return i>=0&&a.slice(i+1).some(x=>x.text==='');},null,{timeout:15000})
    .catch(async()=>assert.fail(`"Paused." is said, then clears: ${JSON.stringify(await road.evaluate(()=>window.__lineSnaps))}`));
  const snaps=await road.evaluate(()=>window.__lineSnaps),said=snaps.find(x=>x.text==='Paused.'),cleared=snaps.slice(snaps.indexOf(said)+1).find(x=>x.text==='');
  const saying=said.height;
  assert.equal(said.title,'Paused.','The event line shows its whole message on hover');
  assert.equal(cleared.height,saying,'The world keeps its size when the event line empties');
  assert.equal(cleared.title,null,'An empty event line has no tooltip');
  evidence.checks.push({name:'The event line keeps its room: the world keeps its size as a message comes and goes',pass:true,worldHeight:saying});
  // Resuming saves the chronicle again, and the bar says so: "Saving…", then "Saved" once it is written, though nothing
  // else on the page changes meanwhile (it once kept "Saving…" until the page next redrew).
  await road.evaluate(()=>{const status=document.querySelector('.save-status');window.__saveSnaps=[];
    new MutationObserver(()=>window.__saveSnaps.push(status.textContent)).observe(status,{childList:true,characterData:true,subtree:true});});
  await road.keyboard.press('KeyP');await road.waitForFunction(t=>window.__realtime.world().tick>t,stopped);
  await road.waitForSelector('.rt-cmd-badge',{state:'hidden'});
  assert.deepEqual(await boardBox(),runningBox,'Leaving Command Pause keeps the same picking rectangle');
  await road.waitForFunction(()=>window.__saveSnaps.includes('Saving…')&&document.querySelector('.save-status')?.textContent==='Saved',null,{timeout:15000})
    .catch(async()=>assert.fail(`Resuming saves, then the bar says Saved: ${JSON.stringify(await road.evaluate(()=>({seen:window.__saveSnaps,now:document.querySelector('.save-status')?.textContent})))}`));
  evidence.checks.push({name:'Resuming saves the chronicle, and the bar says Saved once it is written',pass:true});
  await pause(road);await road.click('[data-role="listButton"]');
  evidence.checks.push({name:'Pause and resume from a focused command-list Use button',pass:true});
  await road.locator('#rt-board').focus();await road.keyboard.press('Home');
  await road.waitForFunction(()=>{const line=document.querySelector('[data-role="targetLine"]');return line?.hidden&&line.textContent==='';});
  evidence.checks.push({name:'Home clears the previous target readout',pass:true});
  await layout(road,'road-target-narrow');await road.context().close();

  const rescue=await restore({width:580,height:700},'ch2-marsh');
  await revealControl(rescue,'[data-role="objective"]');
  assert.match(await text(rescue,'[data-role="objective"]'),/every survivor/i);
  assert.match(await text(rescue,'[data-role="missionNext"]'),/Bind wounds/);
  assert.ok(!/\bAssist\b/.test(await text(rescue,'.rt-status-strip')),'Mission instructions use the available action vocabulary');
  await layout(rescue,'rescue-narrow');await rescue.context().close();

  for(const viewport of [{width:390,height:844},{width:580,height:700},{width:1280,height:900}]){
    const suffix=viewport.width<480?'phone':viewport.width<900?'narrow':'desktop',field=await restore(viewport,'ch5-mine');
    await stableGuidance(field,`chapter-v-${suffix}`);
    const height=await field.locator('#rt-board').evaluate(el=>el.getBoundingClientRect().height);
    assert.ok(height>=viewport.height*.5,'At least half of this viewport is available to the field');
    const compact=await openRoster(field);
    if(viewport.width<760)assert.ok(compact,'The compact roster can be expanded');
    const roster=await field.locator('[data-role="squadBar"]').evaluate(el=>({scroll:el.scrollWidth,width:el.clientWidth,cards:[...el.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,label:b.getAttribute('aria-label'),status:b.querySelector('.rt-standard-status')?.textContent};})}));
    assert.ok(roster.scroll<=roster.width+1,'All squad cards are visible without horizontal scrolling');
    assert.ok(roster.cards.every(r=>r.left>=0&&r.right<=viewport.width),'Every formation stays within the viewport');
    assert.equal(await field.locator('[data-role="squadBar"] .rt-standard-status:visible').count(),roster.cards.length,'Each formation shows its condition and current order');
    assert.ok(roster.cards.every(card=>card.label?.includes(card.status)&&/morale/i.test(card.label)),'Each squad has one accessible name including its condition and current order');
    if(viewport.width<760){
      const typography=await field.locator('[data-role="squadBar"]').evaluate(el=>[...el.querySelectorAll('.rt-standard-name,.rt-standard-status')].map(label=>parseFloat(getComputedStyle(label).fontSize)));
      assert.ok(typography.every(size=>size>=12),'Narrow squad names and current orders remain at least 12px');
    }
    for(const role of ['followButton','overviewButton','cutawayButton'])assert.equal(await field.locator(`[data-role="${role}"]`).isVisible(),true,`${role}: camera controls are discoverable`);
    await field.locator('[data-role="squadBar"] button').first().click();
    await field.waitForSelector('[data-role="commandCard"]:not([hidden])');
    await layout(field,`chapter-v-command-${suffix}`);
    await field.locator('#rt-board').focus();await field.keyboard.press('Shift+Digit3');
    if(compact){
      await field.waitForFunction(()=>document.querySelector('[data-role="rosterNumber"]').textContent==='#3');
      assert.ok(await field.locator('[data-role="rosterButton"]').isVisible());
      await openRoster(field);
    }
    const selection=await field.locator('[data-role="squadBar"] button.selected').last().evaluate(b=>{
      const r=b.getBoundingClientRect(),p=b.parentElement.getBoundingClientRect();return {left:r.left,right:r.right,parentLeft:p.left,parentRight:p.right};});
    assert.ok(selection.left>=selection.parentLeft-1&&selection.right<=selection.parentRight+1,'A hotkey reveals the selected squad card');
    if(compact){await field.locator('[data-close-roster]').click();await field.locator('#rt-board').focus();}
    await field.keyboard.press('Home');await field.waitForSelector('[data-role="commandCard"]',{state:'hidden'});
    assert.equal(await field.locator('[data-role="squadBar"] button.selected').count(),0,'Home clears squad command mode');
    assert.equal(await field.locator('[data-role="abilityBar"]').isVisible(),true);
    evidence.checks.push({name:`Squad hotkey reveals its card; Home restores soldier controls (${suffix})`,pass:true});
    await revealControl(field,'[data-role="deadlineLine"]');
    assert.match(await text(field,'[data-role="deadlineLine"]'),/Optional|opportunit/i,'Optional field opportunities remain visible');
    await field.locator('.rt-toolbox > summary').click();await layout(field,`chapter-v-controls-${suffix}`);
    await field.locator('.rt-toolbox > summary').click();
    // Release 12: the horizon is a glance held on H, and a 3D view: this 2D view says so and keeps its layout.
    const said=await watchEventLine(field);await field.locator('#rt-board').focus();await field.keyboard.down('KeyH');
    await said(/horizon is a 3D view/);
    await layout(field,`chapter-v-horizon-${suffix}`);await field.keyboard.up('KeyH');
    if(suffix==='desktop'){
      const stopped=await tick(field);await field.locator('#rt-board').focus();await field.keyboard.press('KeyI');
      await field.waitForSelector('#modal[open] [data-soldier-preview][data-preview="ready"]',{timeout:120000});
      await field.waitForFunction(()=>/Drag or use the arrows/.test(document.querySelector('[data-preview-status]')?.textContent??''),null,{timeout:120000});
      const model=field.locator('[data-soldier-preview]');
      await model.screenshot({path:`${output}equipped-soldier.png`});
      const buffer=await model.evaluate(c=>({width:c.width,height:c.height}));
      // This first patch was the blank-preview regression: its initial modal
      // HTML did not know which attributes belonged to the renderer.
      await field.locator('.pack-item').first().click();
      await field.waitForSelector('.inv-details:not(.is-empty)');
      assert.deepEqual(await model.evaluate(c=>({width:c.width,height:c.height})),buffer,'The first item comparison preserves the equipped preview drawing buffer');
      assert.equal(await model.getAttribute('data-preview'),'ready','The model remains ready after comparison');
      const comparison=await field.locator('.inv-details').boundingBox();
      assert.ok(comparison.y>=0&&comparison.y<viewport.height-100,'The selected item opens beside the pack, within the initial viewport');
      await model.screenshot({path:`${output}equipped-soldier-after-comparison.png`});
      await field.locator('#modal').screenshot({path:`${output}inventory-comparison-desktop.png`});
      evidence.checks.push({name:'First equipment comparison preserves WebGL buffer; details visible beside the pack',pass:true,buffer});
      const bounds=await model.boundingBox();
      await field.locator('[data-preview-turn="1"]').click();await field.waitForTimeout(250);
      assert.deepEqual(await model.boundingBox(),bounds,'Turning the model preserves the inspection canvas geometry');
      await model.focus();await field.keyboard.press('ArrowLeft');await field.locator('[data-preview-reset]').click();
      await field.keyboard.press('Escape');await field.waitForSelector('#modal[open]',{state:'hidden'});
      assert.equal(await tick(field),stopped,'Inspecting/rotating kit changes no battle time');assert.equal(await paused(field),true,'Kit inspection preserves an existing pause');
      evidence.checks.push({name:'equipped model loads; turn/reset controls preserve layout; closing preserves the battle pause',pass:true});
    }
    await field.context().close();
    const council=await restore(viewport,'ch7-council');
    await stableGuidance(council,`council-${suffix}`);
    await (await revealControl(council,'[data-role="coalition"] [data-person]')).click();
    await council.waitForSelector('[data-role="conversation"]:not([hidden])');
    await layout(council,`council-conversation-${suffix}`);
    assert.match(await text(council,'[data-role="coalition"]'),/needed/);
    await council.context().close();
  }
  assert.deepEqual(problems,[],'No browser page or console errors');
  assert.equal(JSON.parse(await readFile(`${root}build-report.json`,'utf8')).revision,build.revision,'The production build did not change during the checks');evidence.passed=true;
  await writeFile(`${output}report.json`,JSON.stringify(evidence,null,2)+'\n');
  console.log(`PASS: ${evidence.checks.length} real-time control, target, rescue and layout checks. Evidence: ${output}report.json`);
}catch(error){
  evidence.passed=false;evidence.error=error.stack;evidence.browserErrors=problems;
  for(const [i,context]of browser.contexts().entries())for(const [j,page]of context.pages().entries())
    await page.screenshot({path:`${output}failure-${i}-${j}.png`,fullPage:true}).catch(()=>{});
  await writeFile(`${output}report.json`,JSON.stringify(evidence,null,2)+'\n');throw error;
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
