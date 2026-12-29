import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,closePanel,menuCommand} from './ui-smoke-navigation.mjs';
import {rehearse,strategies} from './career-strategies.mjs';
import * as G from '../src/core/game.js';
const dist=fileURLToPath(new URL(process.env.SOURCE_SITE?'../':'../dist/',import.meta.url)),out=fileURLToPath(new URL('../tests/visual-results/campaign/',import.meta.url));
const module=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),chrome=module.chromium??module.default.chromium;
const report={build:process.env.SOURCE_SITE?'source':JSON.parse(await readFile(dist+'build-report.json','utf8')).revision,hardware:false,checks:[],errors:[]};

// Every screen comes from a legal career with an earned, portable checkpoint.
const checkpoints={};
rehearse(strategies[1],275,'standard',{onSave(s,id){
  if(['promotion-3','ch5-mine','ch7-council','ch11-accounts','promotion-12'].includes(id))checkpoints[id]=G.encodeSave(s);
}});
await mkdir(out,{recursive:true});
const server=http.createServer((req,res)=>serveRequest(req,res,dist));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chrome.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
let page;
const record=(text,data={})=>{console.log('ok - '+text);report.checks.push({text,...data});};
const role=id=>page.locator('[data-role="'+id+'"]');
const screenshot=label=>page.screenshot({path:out+label+'.png',timeout:30000});
const button=(cmd,id='')=>page.locator('[data-cmd="'+cmd+'"]'+(id?'[data-id="'+id+'"]':''));
async function open(id,width=390){
  if(page)await page.context().close();
  page=await browser.newPage({viewport:{width,height:844},hasTouch:true});
  page.setDefaultTimeout(60000);page.on('pageerror',e=>{report.errors.push(e.message);console.error(e);});
  await page.addInitScript(()=>localStorage.getItem('sacramentum.settings')||localStorage.setItem('sacramentum.settings',JSON.stringify({
    controlsModel:'realtime',controlsChosen:true,battleView:'2d',quality:'performance',qualityChoice:'performance',coach:false,guide:false,
    reducedMotion:true,storyScenes:false,paceChosen:true
  })));
  await page.goto(url);await settingsCommand(page,'restore');await page.fill('#restore-code',checkpoints[id]);
  await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
  await page.waitForSelector(id.startsWith('promotion-')?'#promotion-title':'.camp-page .rt-scene[data-ready="true"]');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no side scrolling at '+width);
}
async function voice(){
  await open('promotion-3');
  const hear=button('voice-briefing','lucan'),caption=page.locator('#voice-caption');
  await menuCommand(page,'settings');
  for(const [name,percent] of [['soundtrack',15],['ambience',35],['voice',75]]){
    const slider=await revealControl(page,'#'+name+'-volume');
    await slider.press('Home');
    for(let i=0;i<percent/5;i++)await slider.press('ArrowRight');
    assert.equal(await slider.getAttribute('aria-valuetext'),percent+'%');
  }
  await closePanel(page);
  await hear.tap();await caption.waitFor({state:'visible',timeout:15000});
  assert.match(await caption.innerText(),/Lucan.*last watch/);
  await menuCommand(page,'settings');
  await (await revealControl(page,'#voice-volume')).press('Home');
  await caption.waitFor({state:'hidden'});await closePanel(page);
  await hear.tap();await page.getByText(/Speech volume is zero/).first().waitFor({state:'visible'});
  assert.ok(!await caption.isVisible());
  await page.reload();await menuCommand(page,'settings');
  for(const [channel,value]of [['soundtrack','15'],['ambience','35'],['voice','0']]){
    const slider=await revealControl(page,'#'+channel+'-volume');
    assert.equal(await slider.inputValue(),value);
  }
  // Real decode of each new mono master. This is independent of host
  // playback volume and never asks the player to leave the campaign online.
  const decoded=await page.evaluate(async()=>{
    const audio=new OfflineAudioContext(1,32000,32000);
    const decoded=[];
    for(const voice of ['oath','lucan','sabinus','instructor']){
      const response=await fetch('./assets/audio/voice-'+voice+'.mp3');
      const clip=await audio.decodeAudioData(await response.arrayBuffer());
      let peak=0;
      for(const sample of clip.getChannelData(0))peak=Math.max(peak,Math.abs(sample));
      decoded.push({voice,seconds:clip.duration,channels:clip.numberOfChannels,peak});
    }
    return decoded;
  });
  for(const clip of decoded)assert.ok(clip.seconds>2&&clip.seconds<18&&clip.channels===1&&clip.peak>.1&&clip.peak<1);
  record('Independent levels persist, zero silences a witness, four spoken clips decode',{decoded});
}
async function seal(){
  await open('promotion-3');
  await button('seal-roll','double').scrollIntoViewIfNeeded();await screenshot('wage');
  await button('seal-roll','double').tap();await page.waitForSelector('.pay-receipt');
  assert.match(await page.locator('.pay-receipt').innerText(),/Lucan.*Crispus/s);
  assert.equal(await button('seal-roll').count(),0);
  await page.reload();await page.locator('[data-cmd="continue"]').first().click();
  await page.waitForSelector('.pay-receipt');await button('advance').tap();await page.waitForSelector('.camp-page');
  record('A second seal and the clerk’s receipt survive reload and advancement');
}
async function map(){
  await open('ch5-mine',580);
  await (await revealControl(page,'[data-cmd="operational-plan"][data-id="engineers"]')).click();
  await (await revealControl(page,'[data-cmd="field-approach"][data-id="breach"]')).click();
  const forecast=await revealControl(page,'.departure-map');await forecast.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('.departure-map')?.innerText.includes('9G open'));
  assert.match(await forecast.innerText(),/Defence \+25/);await screenshot('causeway');
  const note=await revealControl(page,'#chapter-note summary');if(!await page.locator('#chapter-note').evaluate(el=>el.open))await note.click();
  assert.match(await page.locator('#chapter-note').innerText(),/Dura-Europos/);
  record('Both engineering teams open the causeway in the running forecast and the optional history note opens');
}
async function hearing(id,document,match){
  await open(id,id==='ch11-accounts'?580:390);
  await (await revealControl(page,'[data-cmd="start"]')).click();await role('motionButton').waitFor();
  await role('motionButton').click();await page.locator('[data-hearing-talk]').click();
  const docs=page.locator('.rt-talk-docs');await docs.waitFor();assert.match(await docs.innerText(),match);
  await screenshot(id);await page.locator('[data-present="'+document+'"]').tap();
  await page.waitForFunction(()=>document.querySelector('.rt-talk')?.hidden||document.querySelector('.rt-talk-docs [data-present]:disabled'));
  record('Named evidence is readable and presentable in '+id);
}
async function decree(){
  await open('promotion-12');const entry=page.locator('[data-cmd="first-decree"][data-terms="revise"]').first();
  await entry.scrollIntoViewIfNeeded();await screenshot('first-petition');await entry.tap();
  await page.waitForSelector('[data-cmd="first-decree"]',{state:'detached'});
  assert.match(await page.locator('#decree-title').locator('..').innerText(),/renegotiated/);
  await button('advance').tap();await page.getByText(/The first petition/i).first().waitFor({state:'attached'});
  assert.match(await page.locator('main').textContent(),/renegotiated/);
  record('A named renegotiation survives the oath and appears in the epilogue');
}
try{
  const tasks={seal,voice,map,milan:()=>hearing('ch7-council','survivor-witness',/Lucan.*allowance/s),
    rome:()=>hearing('ch11-accounts','public-accounts',/Milan.*both seals/s),decree};
  for(const name of process.env.STAKES_CASE?.split(',')??Object.keys(tasks)){
    console.log('Running '+name);await tasks[name]();
  }
  assert.deepEqual(report.errors,[]);report.passed=true;
}catch(e){
  report.error=e.stack;await screenshot('failure').catch(()=>{});
  if(page)await writeFile(out+'failure.txt',await page.locator('body').innerText().catch(()=>''));
  throw e;
}finally{
  await writeFile(out+'report.json',JSON.stringify(report,null,2));await browser.close();server.closeAllConnections();server.close();
}
