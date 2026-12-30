// Drive the production page. Only read the running worlds and the saved
// envelope. The campaign comes from public commands and the import dialog.
import assert from 'node:assert/strict';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {menuCommand,revealControl,closePanel,storyScenesOff,textContrast} from './ui-smoke-navigation.mjs';
import {CONFIG} from '../src/config.js';
import * as Game from '../src/core/game.js';

const playwright=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {chromium}=playwright.default??playwright;
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const server=http.createServer((req,res)=>serveRequest(req,res,root));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
const page=await browser.newPage({viewport:{width:1280,height:800}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
const ready=()=>page.waitForSelector('.rt-scene[data-ready="true"]');
const world=()=>page.evaluate(()=>window.__realtime.world());
const saved=()=>page.evaluate(key=>localStorage.getItem(key),CONFIG.saveKey);
async function pause(value){
  if(await page.evaluate(()=>window.__realtime.paused())!==value)await page.locator('[data-role="pauseButton"]').click();
  await page.waitForFunction(v=>window.__realtime.paused()===v,value);
}

async function launch(){
  const launcher='.site-landing button[data-cmd="skirmish-setup"]';
  if(await page.locator(launcher).isVisible()){
    await textContrast(page,launcher);await page.hover(launcher);await textContrast(page,launcher);
  }
  await menuCommand(page,'skirmish-setup');
  await page.selectOption('#skirmish-mode','duel');
  await page.selectOption('#skirmish-difficulty','veteran');
  await page.selectOption('#skirmish-faction','persians');
  await page.click('[data-cmd="launch-skirmish"]');
  await ready();
  assert.equal((await world()).skirmish.mode,'duel');
  assert.equal(await page.locator('[data-panel="kit"]').count(),0);
  assert.equal(await page.getByText(/The real-time field could not start/).count(),0);
}

try{
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await menuCommand(page,'settings');await storyScenesOff(page);
  await (await revealControl(page,'#battle-view')).selectOption('2d');
  await (await revealControl(page,'#controls-model')).selectOption('realtime');
  for(const id of ['pause-sighted','pause-hurt','pause-squad','pause-objective','pause-order','round-pause']){
    await (await revealControl(page,'#'+id)).uncheck();
  }
  await closePanel(page);
  await launch();
  await pause(false);
  await page.waitForFunction(()=>window.__realtime.world().tick>2);
  await pause(true);
  const paused=await world();
  await menuCommand(page,'settings');
  assert.equal(await page.locator('#settings-saves').count(),0);
  await (await revealControl(page,'#text-size')).selectOption('1.25');
  await closePanel(page);
  // Headless Chromium keeps background tabs visible. Dispatch the same
  // visible-tab notification the page receives when a player returns.
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.deepEqual(await world(),paused,'settings and tab return keep the paused fight');
  await menuCommand(page,'menu');
  await page.click('#modal [data-cmd="skirmish-retry"]');await ready();
  assert.equal((await world()).encounterId,paused.encounterId);
  assert.equal(await page.locator('#modal[open]').count(),0);
  await pause(false);
  await page.waitForSelector('.skirmish-banner >> text=/Victory on the field|The field was lost/',{timeout:240000});
  assert.notEqual((await world()).status,'active');
  await page.click('.skirmish-banner [data-cmd="exit-skirmish"]');
  await page.waitForSelector('.landing-header');
  assert.equal(await saved(),null);
  console.log('ok - fresh skirmish through settings, tab return, restart, outcome and exit');

  const campaign=Game.newGame('Marcellus',275,{featureEdition:35,progression:true,missions:true,path:'legionary',difficulty:'standard'});
  assert.ok(Game.choose(campaign,'report').ok);
  assert.ok(Game.startEncounter(campaign,{controls:'realtime'}).ok);
  await menuCommand(page,'restore');
  await page.fill('#restore-code',Game.encodeSave(campaign));
  await page.click('[data-cmd="import-code"]');await page.click('[data-cmd="confirm-import"]');
  await ready();await pause(false);
  await page.waitForFunction(()=>window.__realtime.world().tick>2);
  await pause(true);
  const training=await world();
  await page.waitForFunction(({key,tick})=>{
    const envelope=JSON.parse(localStorage.getItem(key));
    return envelope&&JSON.parse(envelope.payload).encounter?.realtime?.resume?.tick===tick;
  },{key:CONFIG.saveKey,tick:training.tick});
  const before=await saved();
  await launch();
  await menuCommand(page,'menu');
  await page.click('#modal [data-cmd="exit-skirmish"]');await ready();
  assert.deepEqual(await world(),training,'return to the exact paused campaign world');
  assert.equal(await saved(),before,'skirmish never writes over the campaign');
  await page.reload();await page.waitForSelector('.landing-header');
  await launch();
  await page.click('.skirmish-banner [data-cmd="exit-skirmish"]');
  await page.waitForSelector('.landing-header');
  assert.equal(await saved(),before,'a title-screen skirmish keeps the saved game untouched');
  assert.deepEqual(errors,[]);
  console.log('ok - live campaign and saved title-screen skirmishes restore their origin');
}finally{
  await browser.close();
  server.close();
}
