// An earned hearing is the only imported fixture. Use the visible controls
// to enter a recording, leave it, play two challenges and try a different order.
import {engine,mobile,openBrowser} from './playtest-browser.mjs';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,closePanel,menuCommand} from './ui-smoke-navigation.mjs';
import {restoreCode} from '../src/ui/storage.js';
import {playEncounter} from './autoplay.mjs';
import * as G from '../src/core/game.js';
import {PRACTICE_CARDS} from '../src/data/practice-cards.js';

const root=resolve('dist'),out=resolve(process.env.PRACTICE_OUT||'tests/visual-results/practice'+(engine==='chromium'?'':'-'+engine));
const {revision}=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
const browser=await openBrowser();
const server=http.createServer((req,res)=>serveRequest(req,res,root));
const errors=[];
await mkdir(out,{recursive:true});
const page=await browser.newPage({viewport:{width:390,height:844},...mobile});
page.setDefaultTimeout(30000);
page.on('pageerror',err=>{errors.push(err.message);console.error(err);});
const snap=label=>page.screenshot({path:resolve(out,revision+'-'+label+'.png')});
const select=(cmd,id)=>'[data-cmd="'+cmd+'"]'+(id?'[data-id="'+id+'"]':'');
const click=async(cmd,id)=>{await (await revealControl(page,select(cmd,id))).click();};
const ready=async()=>page.waitForFunction(()=>!/Saving/.test(document.querySelector('.save-status')?.textContent??''));
async function checkSave(){
  await ready();await settingsCommand(page,'export');
  const state=await restoreCode(await page.locator('#save-code').inputValue());
  await closePanel(page);assert.ok(!state.archiveReplay);
  return state;
}
async function endHours(){
  for(let n=0;n<12;n++){
    const end=page.locator(select('end-turn')).first();
    await end.click();
    await end.waitFor({state:'detached',timeout:250}).catch(()=>{});
    await ready();
    if(await page.locator('.practice-score').count())break;
  }
}
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const original=G.deserialize(JSON.stringify(PRACTICE_CARDS['VOTE-275']));
  assert.ok(G.startEncounter(original,{controls:'turns'}).ok);
  assert.equal(playEncounter(original).status,'won');
  await page.addInitScript(()=>localStorage.getItem('sacramentum.settings')||localStorage.setItem('sacramentum.settings',JSON.stringify({
    controlsModel:'turns',controlsChosen:true,battleView:'2d',lightPack:true,quality:'performance',qualityChoice:'performance',coach:false,guide:false,
    audio:false,fastMotion:true,reducedMotion:true,storyScenes:false,paceChosen:true
  })));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  async function restore(s){
    await settingsCommand(page,'restore');await page.fill('#restore-code',G.encodeSave(s));
    await click('import-code');await closedBy(page,()=>click('confirm-import'));await ready();
  }
  const vote=original.encounter.id;
  await restore(original);await click('commit');await page.locator(select('served',vote)).first().waitFor({state:'attached'});
  const primary=await checkSave();
  assert.match(primary.history.at(-1).served,/^[a-f0-9]{16}$/);
  await page.reload();await click('continue');await click('served',vote);
  await page.locator('.archive-banner').getByText(/As served/).first().waitFor();
  await snap('as-served');assert.deepEqual(await checkSave(),primary);
  await menuCommand(page,'home');await click('continue');
  await page.locator(select('served',vote)).first().waitFor({state:'attached'});
  assert.deepEqual(await checkSave(),primary);
  console.log('ok - original equipment after reload, export and Home → Continue');
  await click('challenge',vote);
  await page.fill('#challenge-code','I1-VOTE-831-T');
  await snap('codes');await closedBy(page,()=>click('play-challenge'));
  await page.locator('.archive-banner').getByText(/I1-VOTE-831-T/).first().waitFor();
  await endHours();
  const score=page.locator('.practice-score').first();
  await score.waitFor();assert.match(await score.innerText(),/Best \d+ on this device/);
  await score.scrollIntoViewIfNeeded();await snap('score');
  await click('exit-archive');assert.deepEqual(await checkSave(),primary);
  await click('challenge','ch8-ferry');await page.selectOption('#challenge-list','I1-FORD-275-R');
  await closedBy(page,()=>click('play-challenge'));
  await page.locator('.rt-field .rt-scene[data-ready="true"]').waitFor();
  await snap('ford');await click('exit-archive');assert.deepEqual(await checkSave(),primary);
  console.log('ok - chamber score and live ford leave the chronicle unchanged');
  const renewed=G.deserialize(JSON.stringify(PRACTICE_CARDS['VOTE-275']));
  assert.ok(G.startEncounter(renewed,{controls:'turns'}).ok);
  await restore(renewed);await endHours();
  const result=await checkSave();assert.notEqual(result.encounter.status,'active');
  const moment=await revealControl(page,'#replay-moment');
  await moment.selectOption({index:(await moment.locator('option').count())-1});
  await snap('turning-point');await click('turning-point');
  await page.locator('.archive-banner').getByText(/Turning point/).first().waitFor();
  assert.deepEqual(await checkSave(),result);
  await click('exit-archive');assert.deepEqual(await checkSave(),result);
  console.log('ok - replay to just before the last vote and return to the original result');
  assert.deepEqual(errors,[]);console.log(revision);
}catch(error){
  console.error((await page.locator('body').innerText()).slice(-620));await snap('error');throw error;
}finally{await browser.close();server.close();}
