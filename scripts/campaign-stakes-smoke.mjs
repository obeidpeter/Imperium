import {engine,openBrowser} from './playtest-browser.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,closePanel,menuCommand,textContrast} from './ui-smoke-navigation.mjs';
import {rehearse,strategies} from './career-strategies.mjs';
import {playEncounter} from './autoplay.mjs';
import {restoreCode} from '../src/ui/storage.js';
import * as G from '../src/core/game.js';
const dist=fileURLToPath(new URL(process.env.SOURCE_SITE?'../':'../dist/',import.meta.url)),out=fileURLToPath(new URL('../tests/visual-results/campaign'+(engine==='chromium'?'':'-'+engine)+'/',import.meta.url));
const report={engine,build:process.env.SOURCE_SITE?'source':JSON.parse(await readFile(dist+'build-report.json','utf8')).revision,hardware:false,checks:[],errors:[]};

// Every screen comes from a legal career with an earned, portable checkpoint.
const checkpoints={};
rehearse(strategies[1],275,'standard',{onSave(s,id){
  if(['promotion-3','ch5-mine','ch7-council','ch11-accounts','ch11-adlection','promotion-12'].includes(id))checkpoints[id]=G.encodeSave(s);
}});
await mkdir(out,{recursive:true});
const server=http.createServer((req,res)=>serveRequest(req,res,dist));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await openBrowser({webgl:true});
let page;
const record=(text,data={})=>{console.log('ok - '+text);report.checks.push({text,...data});};
const role=id=>page.locator('[data-role="'+id+'"]');
const screenshot=label=>page.screenshot({path:out+label+'.png',timeout:30000});
const button=(cmd,id='')=>page.locator('[data-cmd="'+cmd+'"]'+(id?'[data-id="'+id+'"]':''));
async function open(id,width=390,settings={}){
  if(page)await page.context().close();
  page=await browser.newPage({viewport:{width,height:844},hasTouch:true});
  page.setDefaultTimeout(60000);page.on('pageerror',e=>{report.errors.push(e.message);console.error(e);});
  if(engine==='webkit'&&id==='promotion-3')await page.addInitScript(()=>performance.setResourceTimingBufferSize(1024));
  await page.addInitScript(extra=>localStorage.getItem('sacramentum.settings')||localStorage.setItem('sacramentum.settings',JSON.stringify({
    controlsModel:'realtime',controlsChosen:true,battleView:'2d',quality:'performance',qualityChoice:'performance',coach:false,guide:false,
    reducedMotion:true,storyScenes:false,paceChosen:true,...extra
  })),settings);
  await page.goto(url);
  if(!id){await page.waitForSelector('.hero-explore');return;}
  await settingsCommand(page,'restore');await page.fill('#restore-code',checkpoints[id]);
  await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
  if(id==='last-hour'){
    await page.waitForSelector('.rt-scene[data-ready="true"]');
    return;
  }
  await page.waitForSelector(id.startsWith('promotion-')?'#promotion-title':settings.controlsModel==='turns'?'.camp-page':'.camp-page .rt-scene[data-ready="true"]');
  if(id.startsWith('promotion-'))await textContrast(page,'.ceremony-record>summary');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no side scrolling at '+width);
}
async function readableAtWidths(selector,widths){
  for(const width of widths){
    await page.setViewportSize({width,height:844});
    const result=await page.evaluate(async selector=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const nodes=[...document.querySelectorAll(selector)],split=[];
      for(const node of nodes){
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),range=document.createRange();
        while(walker.nextNode()){
          const n=walker.currentNode;
          for(const word of n.data.matchAll(/[A-Za-z]{3,}/g)){
            range.setStart(n,word.index);range.setEnd(n,word.index+word[0].length);
            const boxes=[...range.getClientRects()].filter(r=>r.width>=1);
            if(boxes.length>1&&Math.abs(boxes[0].top-boxes.at(-1).top)>4)split.push(word[0]);
          }
        }
      }
      const caption=document.querySelector('.title-art .art-caption'),links=document.querySelector('.title-copy .hero-utilities');
      return {count:nodes.length,split,overflow:document.documentElement.scrollWidth-innerWidth,
        overlap:!!(caption&&links&&caption.getBoundingClientRect().top<links.getBoundingClientRect().bottom)};
    },selector);
    assert.ok(result.count>0&&result.overflow<=1&&!result.overlap,selector+' at '+width);
    assert.deepEqual(result.split,[],selector+' at '+width);
  }
}
async function largeText(){
  const widths=[320,390,580,761,844,1051,1280],settings={textScale:2,highContrast:true,lightPack:true};
  const inspect=selector=>readableAtWidths(selector,widths);
  await open(null,320,settings);await page.locator('.hero-explore svg[aria-hidden="true"]').waitFor();
  await inspect('.hero-facts strong,.career-path h3,.choice-preview h3,.gameplay-shot h3,.section-heading h2,.world-copy h2,.footer-brand strong');
  await open('promotion-3',320,settings);await page.locator('.ceremony-portrait [data-cmd="download-models"]').waitFor();
  await inspect('.ceremony-portrait figcaption,.ceremony-portrait [data-cmd="download-models"]');
  await page.setViewportSize({width:320,height:844});
  await page.locator('.ceremony-portrait figcaption').first().scrollIntoViewIfNeeded();
  await screenshot('wage-large');
  await open('promotion-12',320,settings);
  await page.locator('#decree-title').waitFor();
  await inspect('#promotion-title,.ceremony-record .career-brief h3,.appointment-choice h3');
  await page.locator('[data-cmd="first-decree"][data-terms="revise"]').first().click();
  await page.waitForSelector('[data-cmd="first-decree"]',{state:'detached'});
  await button('advance').click();await page.waitForSelector('#accession-title');
  await inspect('.accession-oath .soldier-model figcaption');
  await open('ch5-mine',320,settings);
  const status=page.locator('.camp-compact-status');
  await status.waitFor();await status.tap();
  await page.waitForSelector('#modal [data-camp-report]');
  assert.match(await page.locator('#modal [data-camp-report]').innerText(),/Chapter V/i);
  await page.locator('#modal [data-cmd="camp-settings"]').tap();
  await page.locator('#settings-offline-status').waitFor();await closePanel(page);
  await page.locator('.rt-scene[data-ready="true"]').waitFor();
  await screenshot('camp-large');
  record('Large text keeps headings and equipment labels whole through the final oath. Compact camp opens the full save and download report.',{widths});
}
// WebKit reports cancelled artwork requests as page errors during a reload.
// Keep the error listener active. Wait for the portrait and the Chapter IV
// prefetch started by this full, tactical Chapter III promotion to finish.
async function reloadPromotion(){
  if(engine==='webkit'){
    await page.waitForFunction(async()=>{
      const {artCacheStats,chapterAssets}=await import('./src/ui/art.js');
      if(artCacheStats().pending||[...document.querySelectorAll('[data-preview-status]')].some(el=>/^Preparing/.test(el.textContent)))return false;
      const {constrainedConnection}=await import('./src/ui/asset-loader.js');
      if(constrainedConnection())return true;
      const fetched=new Set(performance.getEntriesByType('resource').filter(entry=>entry.initiatorType==='fetch').map(entry=>entry.name));
      return chapterAssets(4).every(path=>fetched.has(new URL(path,location.href).href));
    },null,{polling:250,timeout:180000});
  }
  await page.reload();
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
  await reloadPromotion();await menuCommand(page,'settings');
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
  await reloadPromotion();await page.locator('[data-cmd="continue"]').first().click();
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
  const labels=()=>role('motionButton').locator('.rt-long,.rt-short').allTextContents();
  if(id==='ch11-adlection')assert.deepEqual(await labels(),['Sponsor','Sponsor']);
  await role('motionButton').click();await page.locator('[data-hearing-talk]').click();
  const docs=page.locator('.rt-talk-docs');await docs.waitFor();assert.match(await docs.innerText(),match);
  await screenshot(id);await page.locator('[data-present="'+document+'"]').tap();
  await page.waitForFunction(()=>document.querySelector('.rt-talk')?.hidden||document.querySelector('.rt-talk-docs [data-present]:disabled'));
  if(id==='ch11-adlection')assert.deepEqual(await labels(),['Vote agenda','Agenda']);
  record('Named evidence is readable and presentable in '+id);
}
async function admissionBoard(){
  await open('ch11-adlection',390,{controlsModel:'turns',textScale:2});
  await (await revealControl(page,'[data-cmd="start"]')).click();
  const summary=await revealControl(page,'#command-doctrine summary');
  assert.match(await summary.innerText(),/Choose a sponsor/i);
  if(!await page.locator('#command-doctrine').evaluate(el=>el.open))await summary.click();
  const id='provincial-guarantee';
  const inspect=await revealControl(page,'[data-cmd="inspect-case"][data-id="'+id+'"]');
  const eligibility=await textContrast(page,'.case-options article:first-child .muted');
  await inspect.click();
  const present=button('present-case',id);await present.waitFor();
  const price=page.locator('#modal .case-preview-table');
  assert.ok(await price.locator('tbody tr').count()>0);
  const tableWidths=[320,580,761,1280,390];
  await readableAtWidths('#modal .case-preview-table :is(caption,th,td)',tableWidths);
  const caption=await textContrast(page,'.case-preview-table caption');
  await price.scrollIntoViewIfNeeded();await screenshot('admission-board');
  await present.tap();
  await page.waitForFunction(()=>document.querySelector('#command-doctrine summary')?.textContent.trim().startsWith('Evidence'));
  record('Turn-based petition shows legible eligibility, prices and exact vote changes before Longinus accepts',{eligibility,caption,textScale:2,tableWidths});
}
// Hold the same Web Lock used by the game. Wait for a real write to queue
// before inspecting the screen, and always let the pending save finish.
async function duringChamberSave(action,check){
  await page.evaluate(()=>new Promise((held,reject)=>{
    navigator.locks.request('sacramentum-save',()=>new Promise(release=>{
      window.releaseVoteSave=release;held();
    })).catch(reject);
  }));
  try{
    await action();
    await page.waitForFunction(async()=>(await navigator.locks.query()).pending.some(lock=>lock.name==='sacramentum-save'));
    await check();
  }finally{await page.evaluate(()=>{window.releaseVoteSave();delete window.releaseVoteSave;});}
}
// Reach the last speech through normal play. The sponsor changes the agenda
// immediately. The speech must also finish saving before we can end the hour.
async function recordVote(){
  const s=G.decodeSave(checkpoints['ch11-adlection']);
  assert.ok(G.startEncounter(s,{controls:'realtime'}).ok);
  playEncounter(s,{beforeTurn(state){
    if(state.encounter.turn===state.encounter.turnLimit)checkpoints['last-hour']=G.encodeSave(state);
  }});
  assert.equal(s.encounter.status,'lost');
  await open('last-hour',580);
  await role('motionButton').click();await page.locator('[data-hearing-talk]').click();
  await duringChamberSave(()=>page.locator('[data-present="earned-office"]').tap(),async()=>{
    await page.waitForFunction(()=>document.querySelector('[data-role="motionButton"] .rt-short')?.textContent==='Agenda');
    assert.equal(await page.evaluate(()=>window.__chamber.pending()),1);
  });
  await page.waitForFunction(()=>window.__chamber.pending()===0);
  await role('yieldButton').tap();
  const commit=page.locator('.chamber-result.result-won [data-cmd="commit"]');
  await commit.waitFor();
  await page.waitForFunction(()=>window.__chamber.pending()===0);
  await duringChamberSave(()=>commit.click(),async()=>{
    // The page still shows the chamber until storage confirms the write.
    await page.waitForFunction(()=>document.querySelector('[data-role="rivalsBand"]')?.hidden);
    await commit.waitFor();
  });
  await page.waitForSelector('.cinematic-promotion');
  await settingsCommand(page,'export');
  const saved=await restoreCode(await page.locator('#save-code').inputValue());
  await closePanel(page);
  assert.equal(saved.phase,'promotion');
  assert.equal(saved.commandCampaign.records.at(-1).case,'earned-office');
  assert.equal(saved.history.filter(h=>h.id==='ch11-adlection').length,1);
  record('Recording the vote retires the chamber while the promotion save waits for storage');
}
async function decree(){
  await open('promotion-12');const entry=page.locator('[data-cmd="first-decree"][data-terms="revise"]').first();
  await entry.scrollIntoViewIfNeeded();await screenshot('first-petition');await entry.tap();
  await page.waitForSelector('[data-cmd="first-decree"]',{state:'detached'});
  assert.match(await page.locator('#decree-title').locator('..').innerText(),/renegotiated/);
  await button('advance').tap();await page.getByText(/The first petition/i).first().waitFor({state:'attached'});
  assert.match(await page.locator('main').textContent(),/renegotiated/);
  await textContrast(page,'.legacy-chapter>summary');
  record('A named renegotiation survives the oath and appears in the epilogue');
}
try{
  const tasks={largeText,seal,voice,map,milan:()=>hearing('ch7-council','survivor-witness',/Lucan.*allowance/s),
    rome:()=>hearing('ch11-accounts','public-accounts',/Milan.*both seals/s),
    admission:()=>hearing('ch11-adlection','earned-office',/Faustus.*Army [-−]6.*Longinus.*Public [-−]4/is),admissionBoard,recordVote,decree};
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
