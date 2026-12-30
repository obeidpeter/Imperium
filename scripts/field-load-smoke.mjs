// Exercise real module failures on a fresh origin, before a worker can mask
// the fault. No runtime objects, saved bytes or browser caches are patched.
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {engine,openBrowser} from './playtest-browser.mjs';
import {closedBy,closePanel,settingsCommand} from './ui-smoke-navigation.mjs';
import {serveRequest} from './serve.mjs';
import {restoreCode,saveCode} from '../src/ui/storage.js';
import * as Game from '../src/core/game.js';
import {GAMEPAD_BUTTONS as B} from '../src/ui/gamepad.js';
import {PRACTICE_CARDS} from '../src/data/practice-cards.js';
import {playEncounter} from './autoplay.mjs';
import {CHAPTERS} from '../src/data/campaign.js';

const root=resolve('dist'),out=resolve('tests/visual-results/field-load-'+engine);
const build=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
await mkdir(out,{recursive:true});
const browser=await openBrowser({webgl:true}),errors=[];
let blocked='',misses=0,page;
const server=http.createServer((req,res)=>{
  if(blocked&&req.url==='/src/showcase/'+blocked+'.js'){
    ++misses;res.writeHead(503,{'Cache-Control':'no-store'});res.end('Unavailable');return;
  }
  serveRequest(req,res,root);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const url='http://127.0.0.1:'+server.address().port;
const snap=name=>page.screenshot({path:resolve(out,name+'.png'),timeout:30000});
const click=cmd=>page.locator('[data-cmd="'+cmd+'"]:visible').first().click();
const camp='.rt-field[data-kind="camp"] .rt-scene[data-ready="true"]';
const recovery='.rt-recovery';
const hero=()=>Game.newGame('Aurelius',275,{featureEdition:35,missions:true,progression:true});
async function open(block,{turns=false,width=390,large=false}={}){
  if(page)await page.context().close();
  blocked=block;misses=0;
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height:844}});
  page=await context.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(settings=>localStorage.getItem('sacramentum.settings')||localStorage.setItem('sacramentum.settings',JSON.stringify(settings)),{
    controlsModel:turns?'turns':'realtime',controlsChosen:true,battleView:turns||block==='stage'?'3d':'2d',lightPack:!turns&&block!=='stage',
    quality:'performance',qualityChoice:'performance',coach:false,guide:false,highContrast:large,textScale:large?2:1,
    reducedMotion:true,storyScenes:false,paceChosen:true
  });
  await page.goto(url);
}
async function restore(state){
  await settingsCommand(page,'restore');await page.fill('#restore-code',await saveCode(state));
  await click('import-code');await closedBy(page,()=>click('confirm-import'));
}
async function exportFailed(){
  await click('export-field');const state=await restoreCode(await page.locator('#save-code').inputValue());
  await closePanel(page);return state;
}
async function interruption(name,options){
  await open(name,options);
  const state=hero();await restore(state);
  await page.locator(recovery).waitFor();assert.ok(misses>0);
  assert.match(await page.locator(recovery+' h2').innerText(),/camp/i);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await snap(name);
  const copy=await exportFailed();
  assert.equal(copy.name,state.name);assert.equal(copy.phase,'camp');
  await click('retry-field');await page.locator(recovery).waitFor();
  if(name==='realtime-field'){
    // A real second tab replaces its auto save. The first tab must refuse
    // to reload, and its own edition of the career is still exportable.
    const original=page,screen=await page.locator(recovery).elementHandle();
    page=await page.context().newPage();await page.goto(url);
    await restore(Game.newGame('Lucan',514,{featureEdition:35,missions:true,progression:true}));
    await page.locator(recovery).waitFor();await page.close();page=original;
    await page.locator('[data-cmd="takeover"]').first().waitFor({state:'attached'});
    assert.ok(await screen.evaluate(node=>node.isConnected),'The save warning must leave the live field in place');
    await snap('conflict');
    await click('reload-field');
    await page.locator(recovery+' [role="alert"]').filter({hasText:/could not confirm/i}).waitFor();
    assert.deepEqual(await exportFailed(),copy);
    console.log('PASS missing field, failed retry and another tab’s save leave the original career exportable');
  }else{
    blocked='';
    await Promise.all([page.waitForEvent('load'),click('reload-field')]);
    await click('continue');await page.locator(camp).waitFor();
    await settingsCommand(page,'export');
    assert.deepEqual(await restoreCode(await page.locator('#save-code').inputValue()),copy);
    await closePanel(page);await snap('restored');
    console.log('PASS missing tactical renderer, saved reload and Continue restore the same camp');
  }
}
async function fallback(){
  await open('stage');await restore(hero());
  await page.locator(camp+' canvas[data-drawn="2d"]').waitFor();
  assert.ok(misses>0);assert.equal(await page.locator(recovery).count(),0);
  console.log('PASS missing WebGL module falls back to the tactical field');
}
async function interruptedResult(){
  const state=Game.deserialize(JSON.stringify(PRACTICE_CARDS['VOTE-275']));
  assert.ok(Game.startEncounter(state,{controls:'turns'}).ok);
  assert.equal(playEncounter(state).status,'won');
  await open('realtime-field',{width:320,large:true});await restore(state);
  await page.locator(recovery).waitFor();assert.ok(misses>0);
  const result=page.locator('.chamber-result');
  await page.waitForFunction(()=>document.activeElement?.id==='chamber-result-title');
  const reachable=async control=>{
    await control.scrollIntoViewIfNeeded();
    assert.ok(await control.evaluate(el=>{
      const b=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),'Control remains reachable after the backdrop fails');
  };
  await page.keyboard.press('Tab');
  const commit=result.locator('[data-cmd="commit"]');
  await page.waitForSelector('[data-cmd="commit"]:focus');
  await reachable(commit);
  assert.ok(await page.evaluate(()=>{
    const result=document.querySelector('.rt-result'),recovery=document.querySelector('.rt-recovery');
    return result.getBoundingClientRect().bottom<=recovery.getBoundingClientRect().top&&
      document.querySelector('main').scrollWidth<=innerWidth+1;
  }));
  for(const command of ['retry-field','reload-field','export-field','menu']){
    await reachable(page.locator(recovery+' [data-cmd="'+command+'"]'));
  }
  await snap('result');
  assert.deepEqual((await exportFailed()).encounter,state.encounter);
  await commit.click();await page.waitForSelector('.camp-page');
  console.log('PASS a completed hearing retains keyboard access, export and Record when its chamber cannot load');
}
async function controller(){
  await open('flat-stage');await restore(hero());await page.locator(recovery).waitFor();
  assert.ok(misses>0);
  await page.evaluate(()=>{
    const pad={connected:true,buttons:[],axes:[0,0,0,0]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.pressPad=key=>new Promise(done=>{
      pad.buttons=Array.from({length:16},(_,i)=>({pressed:key===i}));
      requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    });
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  const press=async key=>{
    await page.evaluate(key=>window.pressPad(key),key);
    await page.evaluate(()=>window.pressPad(-1));
  };
  for(let i=0;i<16&&!await page.locator('[data-cmd="export-field"]:focus').count();i++)await press(B.DPAD_DOWN);
  assert.equal(await page.locator('[data-cmd="export-field"]:focus').count(),1);
  await press(B.A);
  const code=await page.locator('#save-code').inputValue();
  assert.equal((await restoreCode(code)).name,hero().name);
  console.log('PASS the D-pad and A can export without a running field');
}
async function preview(){
  await open('',{turns:true,width:1280});
  const state=hero();
  assert.ok(Game.choose(state,CHAPTERS[0].decision.options[0].id).ok);
  assert.ok(Game.startEncounter(state).ok);
  await restore(state);
  await page.locator('.battle-3d[data-ready="true"]').waitFor({timeout:180000});
  const effect=page.locator('.world-unit[data-unit-id="dummy"] strong');
  await page.locator('#action-throw').click();
  await effect.filter({hasText:'−2 HP'}).waitFor();
  await effect.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
  const box=await effect.boundingBox();
  assert.ok(box.y>=0&&box.y+box.height<=844&&box.x>=0&&box.x+box.width<=1280);
  await snap('target');
  await click('cancel-action');
  await page.waitForFunction(()=>!document.querySelector('.world-unit[data-unit-id="dummy"] strong')?.textContent);
  console.log('PASS the 3D training partner shows the projected javelin damage until cancellation');
}
try{
  console.log('Build',build.revision);
  await interruption('realtime-field',{width:320,large:true});
  await interruption('flat-stage');
  await interruptedResult();await controller();
  await fallback();
  if(engine==='chromium')await preview();
  assert.deepEqual(errors,[]);
}catch(error){
  if(page){console.error((await page.locator('body').innerText().catch(()=>'')).slice(-500));await snap('failure').catch(()=>{});}
  throw error;
}finally{await browser.close();server.close();}
