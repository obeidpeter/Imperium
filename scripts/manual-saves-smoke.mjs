// A fresh browser profile with an earlier collection. All changes after
// installation go through the same controls as a player, including downloads.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {serveRequest} from './serve.mjs';
import {menuCommand,passStory,closePanel} from './ui-smoke-navigation.mjs';
import * as Game from '../src/core/game.js';
import {writeSlot} from '../src/ui/save-slots.js';
const mod=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const server=http.createServer((req,res)=>serveRequest(req,res,resolve('dist')));
const browser=await (mod.chromium||mod.default.chromium).launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  const state=Game.newGame('Aurelius Marcellus',280,{featureEdition:35,progression:true});
  let entry;
  writeSlot('2',state,{name:'Old slot'},{getItem:()=>null,setItem:(_,v)=>{entry=JSON.parse(v);}});
  delete entry.version;
  const original=JSON.stringify({2:entry,3:{...entry,payload:'truncated'}});
  await page.addInitScript(text=>{
    if(!sessionStorage.getItem('installed')){
      localStorage.setItem('imperium.slots',text);sessionStorage.setItem('installed','1');
    }
  },original);
  await page.goto('http://127.0.0.1:'+server.address().port);
  const slot=(cmd,id)=>page.locator('#modal [data-cmd="slot-'+cmd+'"][data-id="'+id+'"]');
  const button=cmd=>page.locator('#modal [data-cmd="'+cmd+'"]');
  const download=async control=>{
    const [file]=await Promise.all([page.waitForEvent('download'),control.click()]);
    return readFile(await file.path(),'utf8');
  };
  async function begin(){
    await page.locator('[data-cmd="new"]:visible').first().click();
    await page.locator('[name="new-play-mode"][value="turns"]').check();
    await button('begin').click();await passStory(page);
  }
  await begin();await menuCommand(page,'saves');
  await slot('save',1).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('imperium.slots.v2.backend')),'idb');
  assert.ok(await slot('delete',3).isDisabled());
  assert.match(await download(slot('export',3)),/truncated/);
  await slot('delete',3).click();await button('confirm-slot').click();
  await page.locator('#slot-name-1').fill('Home by the ford');
  await slot('save',1).click();await slot('export',1).waitFor();
  assert.ok(Game.deserialize(await download(slot('export',1))));
  await slot('save',1).click();await button('confirm-slot').click();await slot('export',1).waitFor();
  assert.equal(await download(slot('export',2)),Game.serialize(state));
  assert.ok(await page.locator('#modal').evaluate(m=>m.scrollWidth<=m.clientWidth+1),'No horizontal scrolling on phone');
  await closePanel(page);await menuCommand(page,'home');await begin();await menuCommand(page,'saves');
  await slot('load',1).waitFor();
  assert.ok(await slot('load',1).isEnabled(),'Starting over preserves previously saved campaigns');
  assert.ok(await slot('load',3).isDisabled());
  await slot('load',2).click();await button('confirm-slot').click();await passStory(page);
  await menuCommand(page,'saves');await page.locator('#original-collection summary').click();
  assert.equal(await download(button('slot-original')),original);
  await button('slot-retire').click();await button('confirm-slot').click();await slot('export',2).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('imperium.slots')),null);
  await page.reload();await menuCommand(page,'saves');
  assert.equal(await download(slot('export',2)),Game.serialize(state));
  assert.ok(await slot('load',3).isDisabled());
  assert.deepEqual(errors,[]);
  console.log('PASS · Chromium IndexedDB migration, recovery, overwrite, export, delete, new career, restore and reload at 390 × 844');
}finally{await browser.close();server.close();}
