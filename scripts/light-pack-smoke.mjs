// A clean profile downloads the chapter through the game. Shut the network
// off, close the tab, and use only visible controls on a new page.
import {engine,mobile,openBrowser} from './playtest-browser.mjs';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {serveRequest} from './serve.mjs';
import {menuCommand,closePanel,revealControl,passStory,textContrast} from './ui-smoke-navigation.mjs';
import {deserialize} from '../src/core/game.js';

const browser=await openBrowser();
const root=resolve('dist'),out=resolve(process.env.LIGHT_OUT||'tests/visual-results/light'+(engine==='chromium'?'':'-'+engine));
const build=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
const rich=path=>/^\/assets\/(models|textures|showcase)\//.test(path);
const renderer=path=>/^\/(vendor\/|src\/showcase\/(stage|live-figures|soldier-preview|ceremony)\.js)/.test(path);
let allowModels=false;
const requests=[],server=http.createServer((req,res)=>{
  requests.push(req.url);
  if(!allowModels&&(rich(req.url)||renderer(req.url))){res.writeHead(503);res.end();return;}
  serveRequest(req,res,root);
});
await mkdir(out,{recursive:true});
let page;
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const context=await browser.newContext({viewport:{width:390,height:844},...mobile});
  const port=server.address().port,url='http://127.0.0.1:'+port;
  const errors=[],misses=[];
  const snap=name=>page.screenshot({path:resolve(out,build.revision+'-'+name+'.png')});
  async function open(){
    page=await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('requestfailed',r=>{if(!r.url().endsWith('/sw.js')&&!/ABORTED/.test(r.failure().errorText))misses.push([r.url(),r.failure().errorText]);});
    await page.goto(url);
  }
  const click=cmd=>page.locator('[data-cmd="'+cmd+'"]:visible').first().click();
  const seeCamp=()=>page.locator('.rt-field[data-kind="camp"] .rt-scene[data-ready="true"]').waitFor();
  const slot=cmd=>page.locator('#modal [data-cmd="slot-'+cmd+'"][data-id="1"]');
  await open();
  await menuCommand(page,'settings');await (await revealControl(page,'#battle-view')).selectOption('light');await closePanel(page);
  await click('new');
  assert.equal(await page.locator('#modal [data-soldier-preview]').count(),0);
  await click('begin');await passStory(page);await seeCamp();
  await menuCommand(page,'settings');await revealControl(page,'#settings-offline-status');
  await page.locator('#settings-offline-status').filter({hasText:/chapter I is available offline/i}).waitFor({timeout:120000});
  await snap('download');
  assert.deepEqual(requests.filter(rich),[],'Lightweight recruited without models');
  assert.deepEqual(requests.filter(renderer),[],'Lightweight play and the offline pack need no 3D renderer');
  console.log('PASS downloaded Chapter I',build.revision,build.chapterDownloadGzipBytes[1],new Set(requests).size,'URLs');
  // Shut down the origin itself. In WebKit the offline emulation can reject
  // navigation before the controlling service worker receives the request.
  await new Promise(done=>{server.close(done);server.closeAllConnections();});
  assert.equal(server.listening,false);
  if(engine==='chromium')await context.setOffline(true);
  await page.close();await open();await click('continue');await seeCamp();await snap('camp');
  await page.locator('#rt-board').focus();await page.keyboard.press('KeyI');
  await page.locator('#modal [data-cmd="inventory-tab"][data-id="worn"]').click();
  await click('inspect-kit');
  const img=page.locator('#modal .inventory .kit-portrait img');
  await img.waitFor();assert.ok(await img.evaluate(el=>el.complete&&el.naturalWidth>0));
  assert.equal(await page.locator('.inventory .worn-socket').count(),15);
  assert.equal(await page.locator('#modal [data-soldier-preview]').count(),0);
  const modelButton='#modal .inventory [data-cmd="download-models"]';
  await page.locator(modelButton).waitFor({state:'visible'});
  const contrast=await textContrast(page,modelButton);
  console.log('PASS lightweight inspection button contrast',contrast.ratio.toFixed(2));
  await snap('kit');await click('close-inspection');await closePanel(page);
  await menuCommand(page,'saves');await slot('save').click();await slot('export').waitFor();
  const [file]=await Promise.all([page.waitForEvent('download'),slot('export').click()]);
  const saved=deserialize(await readFile(await file.path(),'utf8'));
  assert.equal(saved.phase,'camp');assert.equal(saved.chapter,1);
  await closePanel(page);
  await (await revealControl(page,'[data-cmd="conversation"][data-id="table"]')).click();
  await page.locator('#modal [data-cmd="reply"]').first().click();await passStory(page);
  await (await revealControl(page,'[data-cmd="start"]')).click();
  await page.waitForSelector('.rt-field[data-kind="field"] .rt-scene[data-ready="true"]');
  await snap('battle');
  console.log('PASS offline cold launch, walkable camp, equipment, save, export and battle');
  await menuCommand(page,'saves');await slot('load').click();await click('confirm-slot');await seeCamp();
  await page.locator('#modal[open]').waitFor({state:'hidden'});
  await menuCommand(page,'saves');
  const [restored]=await Promise.all([page.waitForEvent('download'),slot('export').click()]);
  assert.deepEqual(deserialize(await readFile(await restored.path(),'utf8')),saved);
  await closePanel(page);await seeCamp();await snap('recovered');
  assert.deepEqual(errors,[]);assert.deepEqual(misses,[]);
  await menuCommand(page,'settings');
  const view=await revealControl(page,'#battle-view');
  await view.selectOption('2d');
  await page.waitForFunction(()=>document.querySelector('#battle-view').value==='light');
  assert.equal(await view.inputValue(),'light','An unavailable upgrade never abandons the offline view');
  allowModels=true;
  await new Promise(done=>server.listen(port,'127.0.0.1',done));
  if(engine==='chromium')await context.setOffline(false);
  await view.selectOption('2d');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sacramentum.settings')).lightPack===false,null,{timeout:120000});
  assert.ok(requests.some(rich),'Reconnect downloaded the models');
  assert.ok(requests.some(renderer),'The richer view obtained its renderer only on request');
  assert.deepEqual(errors,[]);
  console.log('PASS offline recovery, interrupted model download and successful retry');
}catch(error){
  if(page){console.error((await page.locator('body').innerText()).slice(-800));await page.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});}
  throw error;
}finally{await browser.close();server.close();}
