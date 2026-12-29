// Real UI operations on legally earned checkpoints. No simulation patching.
// Emulated touch, gamepad readings and the browser accessibility tree cover
// different paths. Human screen reader and physical device checks remain.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,fieldPanel,closePanel,menuCommand} from './ui-smoke-navigation.mjs';
import {runCommandCampaign} from './command-autoplay.mjs';
import * as G from '../src/core/game.js';
const dist=fileURLToPath(new URL('../dist/',import.meta.url)),out=fileURLToPath(new URL('../tests/visual-results/access/',import.meta.url));
const module=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),chrome=module.chromium??module.default.chromium;
const report={build:JSON.parse(await readFile(dist+'build-report.json','utf8')).revision,hardware:false,checks:[],errors:[]};
const cases=new Set(['ch2-marsh','ch4-gate','ch5-mine','ch7-council']),checkpoints={},stop=new Error('earned');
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
const browser=await chrome.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
let page;
const record=(text,data={})=>{console.log('ok - '+text);report.checks.push({text,...data});};
const role=id=>page.locator('[data-role="'+id+'"]');
const screenshot=label=>page.screenshot({path:out+label+'.png',timeout:30000});
async function start(id,{width=390,height=844,textScale=1,guide=false,camp=false}={}){
  if(page)await page.context().close();
  page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(30000);page.on('pageerror',e=>{report.errors.push(e.message);console.error(e);});
  await page.addInitScript(settings=>localStorage.setItem('sacramentum.settings',JSON.stringify(settings)),{
    controlsModel:'realtime',controlsChosen:true,battleView:'2d',quality:'performance',qualityChoice:'performance',coach:false,guide,
    highContrast:true,reducedMotion:true,storyScenes:false,textScale,paceChosen:true,
    pauseSighted:false,pauseHurt:false,pauseSquad:false,pauseObjective:false,pauseOrder:false
  });
  await page.goto(url);await settingsCommand(page,'restore');await page.fill('#restore-code',checkpoints[id]);
  await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
  await page.waitForSelector('.camp-page .rt-scene[data-ready="true"]');
  if(!camp){
    await (await revealControl(page,'[data-cmd="start"]')).tap();
    await page.waitForSelector('.rt-field:not([data-kind="camp"]) .rt-scene[data-ready="true"]');
  }
  assert.equal(await page.locator('html').getAttribute('data-text-scale'),String(textScale));
  assert.equal(await page.locator('html').getAttribute('data-contrast'),'high');
}
const snapshot=()=>page.evaluate(()=>JSON.stringify(window.__realtime.world()));
async function keyboard(button){await button.focus();await page.keyboard.press('Enter');}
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
  for(let i=0;i<100;i++){
    if(await page.evaluate(s=>!!document.activeElement?.matches(s),selector))return;
    await pad(13);
  }
  throw Error('The D-pad could not reach '+selector);
}
async function formation(){
  await start('ch5-mine',{width:320,height:640,textScale:2});
  assert.ok(await page.getByRole('button',{name:/Roster/}).isVisible());
  const initial=await snapshot();await screenshot('200-percent');
  await role('rosterButton').tap();await page.locator('.rt-standard').first().tap();await role('planButton').tap();
  await role('planRight').tap();await role('planAhead').tap();
  assert.match(await role('planReadout').textContent(),/Face .*m wide.*Command/);
  await screenshot('plan');await role('planCancel').tap();
  assert.equal(await snapshot(),initial);assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'planButton');
  await keyboard(role('planButton'));await keyboard(role('planAhead'));await keyboard(role('planConfirm'));
  assert.ok(JSON.parse(await snapshot()).queue.some(q=>q.kind==='order'&&Number.isFinite(q.payload.order.fx)));
  await role('orderReviewButton').tap();await page.locator('[data-review-action="cancel"]:enabled').first().tap();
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
    await page.setViewportSize(size);await role('listButton').tap();await role('closeListButton').tap();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'listButton');
    await role('rosterButton').tap();await page.locator('[data-close-roster]').tap();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.role),'rosterButton');
  }
  record('All actions and the roster restore focus in enlarged portrait and landscape views');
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
  await role('pauseButton').tap();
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
  for(const run of [formation,firstOrder,rescue,vote,outfit]){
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
