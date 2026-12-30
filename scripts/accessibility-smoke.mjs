// Real UI operations on legally earned checkpoints. No simulation patching.
// Emulated touch, gamepad readings and the browser accessibility tree cover
// different paths. Human screen reader and physical device checks remain.
import {engine,mobile,openBrowser} from './playtest-browser.mjs';
import {GAMEPAD_BUTTONS as B} from '../src/ui/gamepad.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,fieldPanel,closePanel,menuCommand,textContrast} from './ui-smoke-navigation.mjs';
import {runCommandCampaign} from './command-autoplay.mjs';
import * as G from '../src/core/game.js';
import {CONFIG} from '../src/config.js';
import {TIME} from '../src/data/realtime-rules.js';
const dist=fileURLToPath(new URL('../dist/',import.meta.url)),out=fileURLToPath(new URL('../tests/visual-results/access'+(engine==='chromium'?'':'-'+engine)+'/',import.meta.url));
const report={engine,build:JSON.parse(await readFile(dist+'build-report.json','utf8')).revision,hardware:false,checks:[],errors:[]};
const cases=new Set(['ch1-road','ch2-marsh','ch4-gate','ch5-mine','ch7-council','ch11-accounts']),checkpoints={},stop=new Error('earned');
try{
  runCommandCampaign({featureEdition:35,missions:true,onCheckpoint:s=>{
    const id=G.getChapter(s).encounters[s.encounterIndex]?.id;
    if(cases.delete(id))checkpoints[id]=G.encodeSave(s);
    if(!cases.size)throw stop;
  }});
}catch(error){if(error!==stop)throw error;}
assert.equal(cases.size,0);
await mkdir(out,{recursive:true});
const server=http.createServer((req,res)=>serveRequest(req,res,dist));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/?dev';
const browser=await openBrowser({webgl:true});
let page;
const record=(text,data={})=>{console.log('ok - '+text);report.checks.push({text,...data});};
const role=id=>page.locator('[data-role="'+id+'"]');
const screenshot=label=>page.screenshot({path:out+label+'.png',timeout:30000});
async function start(id,{width=390,height=844,textScale=1,guide=false,camp=false,turns=false,highContrast=true}={}){
  if(page)await page.context().close();
  page=await browser.newPage({viewport:{width,height},...mobile});
  page.setDefaultTimeout(30000);page.on('pageerror',e=>{report.errors.push(e.message);console.error(e);});
  await page.addInitScript(settings=>localStorage.setItem('sacramentum.settings',JSON.stringify(settings)),{
    controlsModel:turns?'turns':'realtime',controlsChosen:true,battleView:'2d',quality:'performance',qualityChoice:'performance',coach:false,guide,
    highContrast,reducedMotion:true,storyScenes:false,textScale,paceChosen:true,
    pauseSighted:false,pauseHurt:false,pauseSquad:false,pauseObjective:false,pauseOrder:false
  });
  await page.goto(url);await settingsCommand(page,'restore');await page.fill('#restore-code',checkpoints[id]);
  await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
  await page.waitForSelector(turns?'.camp-page:not(.realtime-camp)':'.camp-page .rt-scene[data-ready="true"]');
  if(!camp){
    await (await revealControl(page,'[data-cmd="start"]')).tap();
    await page.waitForSelector(turns?'#battle-board':'.rt-field:not([data-kind="camp"]) .rt-scene[data-ready="true"]');
  }
  assert.equal(await page.locator('html').getAttribute('data-text-scale'),String(textScale));
  assert.equal(await page.locator('html').getAttribute('data-contrast'),highContrast?'high':'standard');
}
const snapshot=()=>page.evaluate(()=>JSON.stringify(window.__realtime.world()));
async function keyboard(button){await button.focus();await page.keyboard.press('Enter');}
// A focus event alone is insufficient. A camera button mounted behind an
// open panel can receive focus even while completely covered.
async function visibleFocus(panel,edge=''){
  const result=await panel.evaluate(async(root,edge)=>{
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const current=document.activeElement;
    if(!root.contains(current))return 'left the panel for '+current.outerHTML.slice(0,120);
    if(edge){
      const buttons=[...root.querySelectorAll('button:enabled')].filter(b=>b.tabIndex>=0&&b.getClientRects().length);
      if(current!==buttons.at(edge==='first'?0:-1))return 'missed the '+edge+' button';
    }
    const rect=current.getBoundingClientRect();
    const top=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    return current.contains(top)?'visible':'covered or offscreen '+current.outerHTML.slice(0,120);
  },edge);
  assert.equal(result,'visible',await panel.getAttribute('data-role')+' · '+result);
}
async function checkPanelEdges(panel){
  await panel.locator('button:visible:enabled').first().focus();
  await page.keyboard.press('Shift+Tab');await visibleFocus(panel,'last');
  await page.keyboard.press('Tab');await visibleFocus(panel,'first');
}
async function controller(){
  await page.evaluate(()=>{
    const pad={connected:true,buttons:[],axes:[0,0,0,0]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.pressPad=buttons=>new Promise(resolve=>{
      pad.buttons=Array.from({length:16},(_,i)=>({pressed:buttons.includes(i)}));
      requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    });
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  return async(...buttons)=>{
    await page.evaluate(keys=>window.pressPad(keys),buttons);
    await page.evaluate(()=>window.pressPad([]));
  };
}
async function seek(pad,selector){
  const path=[];
  for(let i=0;i<100;i++){
    const current=await page.evaluate(s=>{
      const n=document.activeElement;
      return n?.matches(s)?true:n?.dataset?.role||n?.dataset?.cmd||n?.id||n?.getAttribute('aria-label')||n?.textContent?.trim().slice(0,20);
    },selector);
    if(current===true)return;
    path.push(current);await pad(B.DPAD_DOWN);
  }
  throw Error('The D-pad could not reach '+selector+' via '+path.slice(-28).join(', '));
}
async function padControls(){
  const pad=await controller();
  const choose=async selector=>{await seek(pad,selector);await pad(B.A);};
  const enter=async()=>pad(B.LB,B.DPAD_UP);
  await enter();
  return {pad,choose,enter};
}
// Stall only the browser's write lock. Pause, resume and pause again
// through the real keys while the first checkpoint is still in flight.
async function checkpoint(){
  await start('ch1-road');
  const board=page.locator('#rt-board');
  const resume=async()=>{
    const tick=JSON.parse(await snapshot()).tick;
    await board.focus();await page.keyboard.press('p');
    await page.waitForFunction(t=>!window.__realtime.paused()&&window.__realtime.world().tick>t+2,tick);
  };
  const pause=async()=>{
    await page.keyboard.press('p');await page.waitForFunction(()=>window.__realtime.paused());
    return JSON.parse(await snapshot()).tick;
  };
  const saved=()=>page.waitForFunction(()=>document.querySelector('.save-status').textContent==='Saved');
  const read=async()=>G.deserialize(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).payload,CONFIG.saveKey)).encounter.realtime;
  const reopen=async tick=>{
    await page.reload();await page.locator('[data-cmd="continue"]').first().click();
    await page.waitForSelector('.rt-field .rt-scene[data-ready="true"]');
    assert.equal(await page.evaluate(()=>window.__realtime.paused()),true);
    assert.equal(JSON.parse(await snapshot()).tick,tick);
  };
  if(await page.evaluate(()=>window.__realtime.paused()))await resume();
  await page.evaluate(()=>new Promise(held=>{
    navigator.locks.request('sacramentum-save',()=>new Promise(release=>{window.releaseSave=release;held();}));
  }));
  let first,latest;
  try{
    first=await pause();
    await page.waitForFunction(()=>document.querySelector('.save-status').textContent==='Saving…');
    await resume();latest=await pause();assert.ok(latest>first);
  }finally{await page.evaluate(()=>window.releaseSave());}
  await saved();assert.equal((await read()).resume.tick,latest);
  await reopen(latest);
  await board.focus();await page.keyboard.press('n');
  await page.waitForFunction(t=>window.__realtime.world().tick>t&&window.__realtime.paused(),latest,{timeout:90000});
  await saved();
  const afterRound=latest+TIME.roundTicks;
  assert.equal((await read()).resume.tick,afterRound);await reopen(afterRound);
  await resume();await saved();assert.equal((await read()).resume,undefined);
  record('Keyboard · a slow save keeps the latest pause, a single round and the consumed resume point',{first,latest,afterRound});
}
async function padOrder(){
  await start('ch5-mine',{textScale:2});
  const initial=JSON.parse(await snapshot());
  const {pad,choose}=await padControls();
  await choose('[data-role="rosterButton"]');await choose('.rt-standard:not(:disabled)');
  await choose('[data-role="planButton"]');
  await choose('[data-role="planRight"]');await choose('[data-role="planAhead"]');
  assert.match(await role('planReadout').textContent(),/Face .*m wide.*Command/);
  await pad(B.B);await role('orderPlan').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'planButton');
  assert.deepEqual(JSON.parse(await snapshot()),initial);
  await pad(B.A);await choose('[data-role="planAhead"]');await choose('[data-role="planConfirm"]');
  assert.ok(JSON.parse(await snapshot()).queue.some(c=>c.kind==='order'));
  await choose('[data-role="orderReviewButton"]');await choose('[data-review-action="cancel"]:enabled');
  const restored=JSON.parse(await snapshot());
  assert.equal(restored.command.left,initial.command.left);
  assert.deepEqual(restored.queue,initial.queue);assert.equal(restored.tick,initial.tick);
  record('Controller only at 200% · select a squad, cancel placement, commit and refund a formation order');
}
async function padCouncil(){
  await start('ch7-council',{width:580,height:700});
  const {pad,choose}=await padControls();
  await choose('[data-role="speechToggle"]');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.speech),'persuade');
  await pad(B.B);
  assert.equal(await role('speechToggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'speechToggle');
  await choose('#members-menu');await choose('#chamber-members > summary');
  await choose('.delegate-list [data-cmd="inspect-delegate"]');
  await role('conversation').waitFor({state:'visible'});
  await page.locator('#chamber-records').waitFor({state:'hidden'});
  await pad(B.B);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'members-menu');
  await choose('[data-role="coalitionDetails"] > summary');
  const seats=page.locator('[data-role="coalition"] .rt-seat');
  let member;
  for(const seat of await seats.all()){
    const id=await seat.getAttribute('data-person');
    await choose('.rt-seat[data-person="'+id+'"]');
    await role('conversation').waitFor({state:'visible'});
    if(await role('conversation').locator('[data-walk]').count()){member=id;break;}
    await pad(B.B);
  }
  assert.ok(member,'Found a delegate within walking distance');
  const stance=()=>page.evaluate(id=>window.__chamber.unit(id).stance,member);
  const before=await stance();
  await choose('[data-ask]');assert.equal(await stance(),before);
  await choose('[data-walk]');await page.waitForFunction(()=>window.__chamber.pending()===0);
  await choose('[data-speak="persuade"]');await page.waitForFunction(()=>window.__chamber.pending()===0);
  assert.ok(await stance()>before);
  await pad(B.B);assert.equal(await page.evaluate(()=>document.activeElement.dataset.person),member);
  await pad(B.B);await choose('[data-role="yieldButton"]');
  await page.waitForFunction(()=>/^Hour 2/.test(document.querySelector('[data-role=roundLabel]').textContent));
  record('Controller only · open and close member records, ask, approach and persuade a named voter, then hear the reply');
}
async function padSave(){
  await start('ch5-mine',{camp:true});
  const {pad,choose}=await padControls();
  await choose('#march-menu');await choose('#march-review > summary');
  await pad(B.B);await pad(B.B);
  await page.locator('#camp-services').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'march-menu');
  await choose('[data-role="menuButton"]');await choose('#modal [data-cmd="saves"]');
  const slot=action=>'[data-cmd="slot-'+action+'"][data-id="1"]:enabled';
  await page.waitForSelector(slot('save'));await choose(slot('save'));
  await page.waitForSelector(slot('load'));await choose(slot('load'));await choose('[data-cmd="confirm-slot"]');
  await page.waitForSelector('dialog[open]',{state:'hidden'});await page.waitForSelector('.camp-page .rt-scene[data-ready="true"]');
  await page.waitForSelector('#march-menu');
  assert.equal(JSON.parse(await snapshot()).queue.length,0);
  record('Controller only · review camp, return to the march button, save and reload without a stray action');
}
async function turnOrders(){
  for(const highContrast of [false,true]){
    await start('ch5-mine',{turns:true,highContrast,textScale:highContrast?2:1});
    const selected='.command-roster button[aria-pressed="true"]';
    await page.locator(selected).waitFor();
    const readings=[];
    for(const selector of ['#command-camera-options > summary',selected+' small',selected+' .roster-mark']){
      readings.push(await textContrast(page,selector));
    }
    const group=page.getByRole('group',{name:'Select a unit',exact:true});
    await group.getByRole('button',{pressed:true}).waitFor();
    await page.locator('#command-mission-record>summary').click();
    readings.push(await textContrast(page,'#command-mission-record .objective-item .check'));
    record('Turn-based camera and selected unit · '+(highContrast?'high contrast at 200%':'standard'),{readings});
  }
}
// A page can fit the viewport even when a translated or enlarged glyph
// overflows its own button. Check the text range against the actual target.
async function containedMarks(locator){
  const marks=await locator.evaluateAll(nodes=>nodes.map(n=>{
    const range=document.createRange();range.selectNodeContents(n);
    const ink=range.getBoundingClientRect(),box=n.getBoundingClientRect(),parent=n.parentElement.getBoundingClientRect();
    return {width:box.width,height:box.height,ink:Math.min(ink.left-box.left,box.right-ink.right,ink.top-box.top,box.bottom-ink.bottom),
      side:Math.min(box.left-parent.left,parent.right-box.right)};
  }));
  assert.ok(marks.length);
  for(const m of marks)assert.ok(m.width>=43.9&&m.height>=43.9&&m.ink>=1&&m.side>=-1,JSON.stringify(m));
  return marks.length;
}
async function turnVotes(){
  await start('ch7-council',{turns:true,width:320,height:700,textScale:2});
  await page.locator('#command-mission-record>summary').click();
  const track=page.locator('#command-mission-record .vote-track'),buttons=track.locator('button.vote-seat');
  await buttons.first().waitFor();
  const widths=[320,390,580,1024];
  for(const width of widths){
    await page.setViewportSize({width,height:700});
    const seats=await containedMarks(track.locator('.vote-seat'));
    assert.ok(seats>await buttons.count(),'Fixed speaker votes also need room');
    await buttons.last().tap({trial:true});
  }
  const voter=buttons.last();
  const name=await voter.getAttribute('aria-label');assert.match(name,/^Inspect /);
  await keyboard(voter);
  await page.locator('#announcement').filter({hasText:'No speech has been spent'}).waitFor({state:'attached'});
  assert.ok((await page.locator('#announcement').textContent()).includes(name.split(' (')[0].slice(8)));
  record('Fixed votes and delegate buttons fit at 200% text. Inspecting a delegate spends no speech.',{widths});
}
async function formation(){
  await start('ch5-mine',{width:320,height:640,textScale:2});
  assert.ok(await page.getByRole('button',{name:/Roster/}).isVisible());
  const initial=await snapshot();await screenshot('200-percent');
  await role('rosterButton').tap();await page.locator('.rt-standard').first().tap();await role('planButton').tap();
  const beforeMove=await role('planReadout').textContent();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await role('planReadout').textContent(),beforeMove,'the marker responds while a plan button has focus');
  await page.keyboard.press('ArrowLeft');
  await role('planRight').tap();await role('planAhead').tap();
  assert.match(await role('planReadout').textContent(),/Face .*m wide.*Command/);
  const clipped=await role('orderPlan').evaluate(plan=>{
    const box=plan.getBoundingClientRect();
    return [...plan.querySelectorAll('button,[data-role=planReadout]')].filter(n=>{
      const r=n.getBoundingClientRect();
      return r.top<Math.max(0,box.top)-1||r.left<0||r.right>innerWidth+1||r.bottom>Math.min(innerHeight,box.bottom)+1||
        n.matches('button')&&(r.height<44||r.width<44);
    }).map(n=>n.dataset.role);
  });
  assert.deepEqual(clipped,[],'cost, facing and all six touch controls fit together');
  await screenshot('plan');await role('planCancel').tap();
  assert.equal(await snapshot(),initial);assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'planButton');
  await keyboard(role('planButton'));await keyboard(role('planAhead'));await keyboard(role('planConfirm'));
  assert.ok(JSON.parse(await snapshot()).queue.some(q=>q.kind==='order'&&Number.isFinite(q.payload.order.fx)));
  await role('orderReviewButton').tap();await checkPanelEdges(role('orderReview'));
  await page.locator('[data-review-action="cancel"]:enabled').first().tap();
  assert.equal(JSON.parse(await snapshot()).command.left,JSON.parse(initial).command.left);
  await role('closeOrderReview').tap();
  await page.locator('[data-more-orders] summary').tap();
  for(const cmd of await page.locator('[data-more-orders] button').all())await cmd.tap({trial:true});
  await page.locator('[data-more-orders] summary').tap();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  record('320px at 200% and high contrast · tap placement, cancellation, keyboard confirmation and Command refund');
  await page.locator('#rt-board').focus();await page.keyboard.press('Home');
  await page.locator('[data-more-actions] summary').tap();
  for(const control of await page.locator('[data-more-actions] button:visible:enabled').all())await control.tap({trial:true});
  await page.locator('[data-more-actions] [data-close-disclosure]').tap();
  for(const size of [{width:320,height:640},{width:390,height:844},{width:580,height:700},{width:844,height:390}]){
    await page.setViewportSize(size);await role('listButton').tap();await visibleFocus(role('commandList'));
    await checkPanelEdges(role('commandList'));
    const actor=role('listActors').locator('input:checked');
    const prior=await actor.inputValue();
    await actor.focus();await page.keyboard.press('ArrowRight');
    assert.notEqual(await actor.inputValue(),prior);
    assert.ok(await actor.evaluate(el=>el===document.activeElement),'Switching units keeps the selected radio focused');
    await visibleFocus(role('commandList'));
    await role('actionSearch').focus();await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'listButton');
    await role('rosterButton').tap();
    await page.getByRole('group',{name:'Choose your unit',exact:true}).waitFor();
    await containedMarks(page.locator('[data-close-roster]'));
    await page.locator('[data-close-roster]').tap();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'rosterButton');
    await page.keyboard.press('Enter');
    assert.ok(await role('roster').evaluate(dock=>{
      const current=document.activeElement,box=current.getBoundingClientRect(),panel=dock.getBoundingClientRect();
      return dock.contains(current)&&current.matches('button.controlled,button.selected')&&
        box.top>=panel.top-1&&box.bottom<=panel.bottom+1;
    }),'The keyboard selection is visible even after scrolling to Close roster');
    await checkPanelEdges(role('roster'));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'rosterButton');
  }
  record('Tab in both directions, switch units and restore focus in enlarged portrait and landscape views');
  await keyboard(role('rosterButton'));
  await page.locator('[data-close-roster]').focus();
  await page.setViewportSize({width:1280,height:900});
  await role('rosterButton').waitFor({state:'hidden'});
  await visibleFocus(role('roster'));
  assert.equal(await role('rosterButton').getAttribute('aria-expanded'),'false');
  await page.setViewportSize({width:390,height:844});
  await role('rosterButton').waitFor();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'rosterButton');
  assert.equal(await role('roster').isVisible(),false);
  record('Window changes keep the active unit reachable when the roster changes between drawer and permanent controls');
}
async function hearingFocus(){
  await start('ch11-accounts',{textScale:2});
  await keyboard(role('motionButton'));await visibleFocus(role('conversation'));
  await keyboard(page.locator('[data-hearing-talk]'));
  await page.locator('.rt-talk-docs').waitFor();
  await visibleFocus(role('conversation'));await checkPanelEdges(role('conversation'));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'motionButton');
  record('At 200% text the first hearing action is visible, Tab stays on the evidence and Escape returns to the motion');
}
async function firstOrder(){
  await start('ch4-gate',{guide:true});
  await role('firstOrder').waitFor({state:'visible'});
  assert.equal(JSON.parse(await snapshot()).tick,0);await role('firstOrder').tap();
  const w=JSON.parse(await snapshot()),order=w.queue.find(c=>c.kind==='order');
  assert.equal(order.payload.order.kind,'hold');assert.ok(w.squads.some(q=>q.id===order.payload.squads[0]&&q.side==='ally'));
  assert.equal(w.tick,0);record('The northern ladder lesson queues one legal Hold before time starts');
}
async function rescue(){
  await start('ch2-marsh');
  const pad=await controller();await pad(4,12);await pad(2);
  await role('commandList').waitFor({state:'visible'});
  const names=await role('listOptions').ariaSnapshot();assert.match(names,/Use: Bind wounds: Wounded Lucan/);
  await seek(pad,'button[aria-label="Use: Bind wounds: Wounded Lucan"]');await pad(0);
  const q=JSON.parse(await snapshot()).queue;assert.ok(q.some(c=>c.payload?.abilityId==='bind_wounds'));
  await pad(1);await role('commandList').waitFor({state:'hidden'});await pad(1);
  await pad(B.RT);
  await page.waitForFunction(()=>window.__realtime.world().actors.some(a=>a.escort?.wounded&&a.escort.escorted)||window.__realtime.world().used.includes('assist'),null,{timeout:60000});
  assert.equal(JSON.parse(await snapshot()).used.includes('assist'),true);
  record('Controller list navigation selects Lucan by name and binding his wounds makes him able to travel');
}
async function vote(){
  await start('ch7-council',{width:580,height:700});
  await keyboard(page.locator('[data-role="coalitionDetails"]>summary'));
  const people=page.locator('[data-role="coalition"] [data-person]');
  let member;
  for(let i=0;i<await people.count();i++){
    await keyboard(people.nth(i));await role('conversation').waitFor({state:'visible'});
    if(await page.locator('[data-role="conversation"] [data-walk]').count()){
      member=await page.evaluate(()=>window.__chamber.talking());break;
    }
    await page.locator('[data-role="conversation"] [data-close]').tap();
    if(!await people.first().isVisible())await keyboard(page.locator('[data-role="coalitionDetails"]>summary'));
  }
  assert.ok(member);const stance=()=>page.evaluate(id=>window.__chamber.unit(id).stance,member),before=await stance();
  await keyboard(page.locator('[data-role="conversation"] [data-ask]'));assert.equal(await stance(),before);
  await keyboard(page.locator('[data-role="conversation"] [data-walk]'));await page.waitForFunction(()=>window.__chamber.pending()===0);
  const appeal=page.locator('[data-role="conversation"] [data-speak="persuade"]');await appeal.waitFor();
  assert.match(await role('conversation').ariaSnapshot(),/Persuade/);
  await keyboard(appeal);await page.waitForFunction(()=>window.__chamber.pending()===0);
  assert.ok(await stance()>before);await page.locator('#rt-board').focus();await page.keyboard.press('Escape');
  await page.keyboard.press('KeyY');await role('rivalsBand').waitFor({state:'visible'});await page.keyboard.press('Space');
  await page.waitForFunction(()=>/^Hour 2/.test(document.querySelector('[data-role=roundLabel]').textContent));
  record('Keyboard and accessible names · choose a voter, hear an interest, walk, persuade and handle the opposing speeches');
}
async function outfit(){
  await start('ch5-mine',{camp:true});
  await fieldPanel(page,'kit');await page.locator('[data-cmd="inventory-tab"][data-id="worn"]').tap();
  await page.locator('[data-cmd="inspect-kit"]').tap();await page.locator('.inventory[data-inspecting] .inv-equipment-list').waitFor();
  assert.match(await page.locator('.inventory').ariaSnapshot(),/Defence/);
  await screenshot('inspect-kit');await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.cmd),'inspect-kit');
  await page.locator('[data-cmd="inventory-tab"][data-id="other"]').tap();await page.locator('#inv-loadouts>summary').tap();
  await page.locator('[data-kind="saveLoadout"][data-preset="march"]').tap();
  await page.locator('[data-kind="applyLoadout"][data-preset="march"]').waitFor({state:'visible'});
  await closePanel(page);await menuCommand(page,'saves');
  const save=page.locator('[data-cmd="slot-save"][data-id="1"]'),load=page.locator('[data-cmd="slot-load"][data-id="1"]');
  await keyboard(save);await page.waitForFunction(()=>document.querySelector('[data-cmd=slot-load][data-id="1"]')?.disabled===false);
  await keyboard(load);const pad=await controller();await seek(pad,'[data-cmd="confirm-slot"]');await pad(0);
  await page.waitForSelector('.camp-page .rt-scene[data-ready="true"]');await page.waitForSelector('dialog[open]',{state:'hidden'});
  assert.equal(JSON.parse(await snapshot()).queue.length,0,'Confirming a save load never orders the newly loaded soldier');
  record('Touch full-size inspection, keyboard return, saving a kit plan and controller confirmation of a slot load');
}
try{
  for(const run of [formation,hearingFocus,firstOrder,rescue,vote,outfit,padOrder,padCouncil,padSave,checkpoint,turnOrders,turnVotes]){
    if(process.env.ACCESS_CASE&&!process.env.ACCESS_CASE.split(',').includes(run.name))continue;
    console.log('Running '+run.name);await run();
  }
  assert.deepEqual(report.errors,[]);report.passed=true;
}finally{
  if(!report.passed&&page){
    await screenshot('failure').catch(()=>{});
    await writeFile(out+'failure.txt',await page.locator('body').innerText({timeout:2500}).catch(()=>''));
  }
  await writeFile(out+'report.json',JSON.stringify(report,null,2)+'\n');
  await browser.close();await new Promise(done=>server.close(done));
}
