// npm run smoke:story: the story told in scenes (docs/player-guide-0.40.md, The story) in headless Chromium, through the
// visible interface. Build first. The chapter's opening and first decision are reached from New Game in the page; the
// oath's camp is earned under Node with legal commands and restored through the Restore dialog.
//  1. New Game opens The Oath: every passage in turn with its speaker, portrait and painting, the camp held behind it.
//     The chronicle keeps it as told, and a reload doesn't tell it again.
//  2. The decision at the table is answered by its own scene. Esc ends it, and the camp list shows it again, changing nothing.
//  3. The oath is sworn before Signifer Quintus in its own words, with its seal and its painting; and, sworn in the
//     turn-based camp with the 3D view, the ceremony is staged over the painting and goes with its scene.
//  4. On a phone with text at 200% and high contrast, every passage and button of a scene can be reached.
//  5. With Story scenes off in Settings, New Game goes straight to the camp, whose list still has every word.
// PLAYWRIGHT_MODULE and SMOKE_CPU_THROTTLE as for the other checks. --dist=DIR, --headed, --only=opening,oath,…
import assert from 'node:assert/strict';
import http from 'node:http';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,isAbsolute,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {serveRequest} from './serve.mjs';
import {closePanel,menuCommand,openCampList,passStory,revealControl,settingsCommand,storyScenesOff,throttleCpu} from './ui-smoke-navigation.mjs';
import {playRealtime} from './realtime-autoplay.mjs';
import * as Game from '../src/core/game.js';
import {CHAPTERS,OATH} from '../src/data/campaign.js';
import {saveCode,restoreCode} from '../src/ui/storage.js';

const arg=(name,fallback)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
const dist=resolve(arg('dist',fileURLToPath(new URL('../dist/',import.meta.url)))),only=arg('only','').split(',').filter(Boolean);
const output=fileURLToPath(new URL('../tests/visual-results/story/',import.meta.url));
await access(join(dist,'index.html')).catch(()=>{throw new Error('Build the game first: npm run build');});
let playwright;
for(const specifier of [process.env.PLAYWRIGHT_MODULE,'playwright'].filter(Boolean)){
  try{const m=await import(isAbsolute(specifier)?pathToFileURL(specifier).href:specifier);playwright=m.chromium?m:m.default;break;}catch{}
}
assert.ok(playwright?.chromium,'Set PLAYWRIGHT_MODULE to an installed Playwright module.');

// Chapter I's camp after the drill, where the oath can be sworn.
function oathCamp(){
  const state=Game.newGame('Aurelius Marcellus',275,{featureEdition:35,progression:true,missions:true}),legal=result=>assert.ok(result.ok,result.message);
  legal(Game.choose(state,CHAPTERS[0].decision.options[0].id));legal(Game.startEncounter(state,{controls:'realtime'}));
  playRealtime(state);assert.equal(state.encounter.status,'won');legal(Game.commitEncounter(state));return state;
}

await mkdir(output,{recursive:true});
const server=http.createServer((req,res)=>serveRequest(req,res,dist));await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=`http://127.0.0.1:${server.address().port}/`,file=`report${only.length?`-${only.join('-')}`:''}.json`;
const browser=await playwright.chromium.launch({headless:!process.argv.includes('--headed'),executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const report={method:'Automated Chromium through the visible interface: New Game, and a camp earned under Node with legal commands and restored from its code',
  build:JSON.parse(await readFile(join(dist,'build-report.json'),'utf8')).revision,softwareRendering:true,physicalDeviceTest:false,checks:[],errors:[],scriptFailures:[]};
const record=(name,detail={})=>{report.checks.push({name,...detail});console.log(`ok - ${name}`);};

async function open(viewport,choose=async()=>{}){
  const context=await browser.newContext({viewport}),page=await context.newPage();await throttleCpu(page);page.setDefaultTimeout(60000);
  page.on('pageerror',error=>report.errors.push(error.message));page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
  page.on('requestfailed',request=>{if(request.resourceType()==='script')report.scriptFailures.push({url:request.url(),error:request.failure()?.errorText});});
  await page.goto(base);await menuCommand(page,'settings');
  await (await revealControl(page,'#battle-view')).selectOption('2d');await (await revealControl(page,'#graphics-quality')).selectOption('performance');
  await choose(page);await closePanel(page);return page;
}
const begin=async page=>{await page.locator('[data-cmd="new"]:visible').first().click();await page.locator('#modal [data-cmd="begin"]').click();};
async function camp(page){
  const el=await page.waitForSelector('.rt-field[data-kind="camp"] .rt-scene[data-ready="true"],.rt-recovery');
  assert.ok(!await el.evaluate(e=>e.classList.contains('rt-recovery')),'The field could not load. See errors and scriptFailures.');
}
const told=page=>page.waitForFunction(()=>!document.querySelector('#modal').open&&!/Saving/.test(document.querySelector('.save-status')?.textContent??''));
async function chronicle(page){
  await settingsCommand(page,'export');const code=await page.locator('#save-code').inputValue();await closePanel(page);return restoreCode(code);
}
// What the open scene shows, once its pictures are drawn.
async function scene(page){
  await page.waitForFunction(()=>{const m=document.querySelector('#modal');
    return m.open&&m.dataset.scene==='true'&&[...m.querySelectorAll('.story-scene img')].every(i=>i.complete&&i.naturalWidth>0);});
  return page.evaluate(()=>{
    const m=document.querySelector('#modal'),q=s=>m.querySelector(s),text=s=>q(s)?.textContent.trim()??null,box=s=>{const r=q(s).getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    return {title:text('#panel-title'),note:text('.scene-place')??text('.scene-head .eyebrow'),count:text('.scene-count'),speaker:text('.scene-speaker strong'),caption:text('.scene-speaker span'),words:text('#scene-words'),
      next:text('.scene-next').replace(/\s*→$/,''),skip:text('.scene-skip'),backOff:q('[data-cmd="scene-back"]').disabled,painting:q('.scene-art img').getAttribute('src'),picture:q('.scene-line img')?.getAttribute('src')??null,
      ceremony:q('[data-ceremony]')?.dataset.ceremony??null,focus:document.activeElement?.dataset.cmd??document.activeElement?.tagName,described:m.getAttribute('aria-describedby'),
      covers:box('.story-scene'),window:{width:innerWidth,height:innerHeight},tick:window.__realtime.world()?.tick??null};
  });
}
const next=async(page,key='Enter')=>{const count=await page.textContent('.scene-count');await page.keyboard.press(key);
  await page.waitForFunction(was=>document.querySelector('.scene-count')?.textContent!==was,count);};

async function opening(){
  const page=await open({width:1280,height:800});await begin(page);await page.waitForFunction(()=>!!window.__realtime?.world());
  const first=await scene(page),expected=Game.storyLines(Game.newGame('Aurelius Marcellus'),{live:true,records:false});
  assert.equal(first.title,'The Oath');assert.ok(first.note.includes(CHAPTERS[0].location),'The scene names the place');
  assert.equal(first.focus,'scene-next');assert.equal(first.described,'scene-words');assert.equal(first.backOff,true);
  assert.deepEqual([first.covers.width,first.covers.height],[first.window.width,first.window.height],'The scene has the whole window');
  await page.screenshot({path:join(output,'opening.png')});
  const passages=[first];while(passages.length<expected.length){await next(page,passages.length%2?'Enter':'ArrowRight');passages.push(await scene(page));}
  assert.deepEqual(passages.map(p=>p.words),expected.map(line=>line.text),'Every passage of the opening, in the words for real-time play');
  assert.deepEqual(passages.map(p=>p.count),expected.map((_,i)=>`Passage ${i+1} of ${expected.length}`));
  for(const [i,p] of passages.entries())if(expected[i].speaker!=='Narrator'){assert.equal(p.speaker,expected[i].speaker);assert.ok(p.caption,`${p.speaker} is introduced`);assert.ok(p.picture,`${p.speaker} is seen`);}
  assert.ok(passages.some(p=>p.speaker==='Lucan'),'Lucan is met before the decision about him');
  assert.ok(passages.every(p=>p.focus==='scene-next'),'The focus stays on the button');assert.equal(passages.at(-1).next,'To the camp');
  await next(page,'ArrowLeft');assert.equal((await scene(page)).words,expected.at(-2).text,'Back reads the passage before');
  // The keys do not need the focus on a button. A click on the words leaves it on the scene: Enter is still Continue.
  await page.locator('#scene-words').click();await next(page);assert.equal((await scene(page)).focus,'scene-next','Enter from the words turns the passage and returns the focus to the button');
  // Tab has one stop outside the dialog, where nothing has the focus: the arrows still turn the passages.
  await next(page,'ArrowLeft');await page.evaluate(()=>document.activeElement.blur());await next(page,'ArrowRight');
  assert.equal((await scene(page)).tick,first.tick,'The camp waits while the story is told');
  await page.keyboard.press('Enter');await told(page);await camp(page);
  await page.waitForFunction(tick=>window.__realtime.world().tick>tick,first.tick);
  assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('.rt-field')),true,'The camp has the keys again');
  assert.equal(Game.storyProgress(await chronicle(page)),expected.length-1,'The chronicle keeps the opening as told');
  await page.reload();await page.locator('[data-cmd="continue"]:visible').first().click();await camp(page);await page.waitForFunction(()=>window.__realtime.world().tick>0);
  assert.equal(await page.evaluate(()=>document.querySelector('#modal').open),false,'Told once: Continue goes back to the camp');
  record(`New Game tells The Oath in ${expected.length} passages over the held camp, once`);
  await decision(page);await page.context().close();
}

async function decision(page){
  const before=await chronicle(page),option=CHAPTERS[0].decision.options[0];
  await (await revealControl(page,'[data-cmd="conversation"][data-id="table"]')).click();await page.locator('#modal [data-cmd="reply"]').first().waitFor();
  await page.keyboard.press('1');
  const answer=await scene(page);assert.equal(answer.title,option.label);assert.match(answer.note,/Your decision/);
  await page.screenshot({path:join(output,'decision.png')});
  await page.keyboard.press('Escape');await told(page);
  const kept=await chronicle(page);assert.ok(Game.choose(before,option.id).ok);assert.ok(Game.setStoryProgress(before,Game.storyLines(before,{records:false}).length-1).ok);
  assert.equal(Game.serialize(kept),Game.serialize(before),'The decision and its telling are all that changed');
  // The camp list has the same words, and shows them again.
  const again=await revealControl(page,'#camp-services [data-cmd="story-scene"]');
  assert.ok((await page.locator('#camp-services .story-transcript').textContent()).includes(answer.words),'The camp list keeps the words');
  await again.click();const replay=await scene(page);assert.equal(replay.words,answer.words);assert.match(replay.skip,/^Close/);
  await page.locator('#modal [data-cmd="scene-skip"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.cmd),'story-scene','The focus returns to the camp list');
  assert.equal(Game.serialize(await chronicle(page)),Game.serialize(kept),'Seen again, the story changes nothing');
  record('the first decision is answered by its own scene, and the camp list shows it again');
}

// The camp after the drill, restored; its own scene is passed.
async function restoreOathCamp(viewport,choose){
  const page=await open(viewport,choose);
  await settingsCommand(page,'restore');await page.locator('#restore-code').fill(await saveCode(oathCamp()));await page.locator('#modal [data-cmd="import-code"]').click();
  await page.locator('#modal [data-cmd="confirm-import"]').click();await passStory(page,/drill/i);return page;
}
async function oath(){
  const page=await restoreOathCamp({width:1280,height:800},async page=>(await revealControl(page,'#controls-model')).selectOption('realtime'));await camp(page);
  await (await revealControl(page,'#camp-services [data-cmd="conversation"][data-id="ch1:signifer"]')).click();
  await page.locator('#modal [data-cmd="reply"]').filter({hasText:/oath/i}).first().click();
  const sworn=await scene(page);assert.equal(sworn.title,'The military oath');assert.equal(sworn.ceremony,'oath');assert.match(sworn.painting,/frontier-oath/);
  assert.equal(sworn.words,`“${OATH}”`,'The oath is told in its own words');assert.match(sworn.picture,/oath-seal/);
  assert.equal(await page.locator('.ceremony-canvas').count(),0,'The 2D view keeps the painting');
  await page.keyboard.press('Escape');await told(page);assert.equal((await chronicle(page)).oath,true);
  record('the oath is sworn before Signifer Quintus, in its own words, with its seal and painting');await page.context().close();
}
async function ceremony(){
  const page=await restoreOathCamp({width:960,height:600},async page=>(await revealControl(page,'#battle-view')).selectOption('3d'));
  await page.locator('.camp-page [data-cmd="oath"]').click();assert.equal((await scene(page)).title,'The military oath');
  await page.waitForSelector('#modal [data-ceremony="oath"][data-ceremony-ready="true"] .ceremony-canvas',{timeout:240000});
  await page.locator('#modal [data-cmd="scene-skip"]').click();await told(page);
  assert.equal(await page.locator('.ceremony-canvas').count(),0,'The ceremony ends with its scene');
  record('in the 3D view the oath is staged over its painting, and the stage goes with the scene');await page.context().close();
}

async function phone(){
  const page=await open({width:390,height:844},async page=>{await (await revealControl(page,'#text-size')).selectOption('2');await (await revealControl(page,'#high-contrast')).check();});
  await begin(page);let shown=await scene(page),count=0;
  for(;;){
    count++;
    const layout=await page.evaluate(async()=>{
      const m=document.querySelector('#modal'),passage=m.querySelector('.scene-passage'),r=el=>el.getBoundingClientRect(),q=s=>r(m.querySelector(s));passage.scrollTop=passage.scrollHeight;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const title=q('#panel-title'),skip=q('.scene-skip'),words=q('#scene-words'),controls=q('.scene-controls'),buttons=[...m.querySelectorAll('button')].map(b=>({text:b.textContent.trim(),...JSON.parse(JSON.stringify(r(b)))}));
      // A word on two lines was broken in the middle.
      const broken=[];for(const el of m.querySelectorAll('h2,p,button')){const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        for(let node;(node=walk.nextNode());)for(const word of node.data.matchAll(/[^\s-]+/g)){const range=document.createRange();range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);
          if(new Set([...range.getClientRects()].map(b=>Math.round(b.top))).size>1)broken.push(word[0]);}}
      return {broken,heading:Math.round(q('.scene-head').height),page:document.documentElement.scrollWidth,modal:m.scrollWidth,passage:passage.scrollWidth-passage.clientWidth,covered:Math.round(words.bottom-controls.top),
        overlap:Math.min(title.right,skip.right)-Math.max(title.left,skip.left)>1&&Math.min(title.bottom,skip.bottom)-Math.max(title.top,skip.top)>1,
        buttons:buttons.map(b=>({text:b.text,height:Math.round(b.height),inside:b.left>=0&&b.right<=innerWidth+1&&b.top>=0&&b.bottom<=innerHeight+1}))};
    });
    const label=`Passage ${count}: ${JSON.stringify(layout)}`;
    assert.ok(layout.page<=391&&layout.modal<=391&&layout.passage<=1,`Nothing is wider than the phone. ${label}`);
    assert.deepEqual(layout.broken,[],label);assert.ok(layout.heading<844/3,`The heading leaves the words their room. ${label}`);
    assert.ok(layout.covered<=1,`The last line can be read above the buttons. ${label}`);assert.equal(layout.overlap,false,label);
    assert.ok(layout.buttons.every(b=>b.inside&&b.height>=44),`Every button is in reach. ${label}`);
    if(count===2)await page.screenshot({path:join(output,'phone-large-text.png')});
    if(shown.next==='To the camp')break;await next(page);shown=await scene(page);
  }
  await page.locator('#modal [data-cmd="scene-next"]').click();await told(page);await camp(page);
  record(`a phone with text at 200% and high contrast: ${count} passages, every word and button in reach`);await page.context().close();
}

async function off(){
  const page=await open({width:1280,height:800},storyScenesOff);await begin(page);await camp(page);await page.waitForFunction(()=>window.__realtime.world().tick>0);
  assert.equal(await page.evaluate(()=>document.querySelector('#modal').open),false,'New Game goes straight to the camp');
  await openCampList(page);const list=await (await revealControl(page,'#camp-services .story-transcript')).textContent();
  for(const line of Game.storyLines(Game.newGame('Aurelius Marcellus'),{live:true}))assert.ok(list.includes(line.text),'The camp list has every word');
  record('Story scenes off: straight to the camp, with every word in its list');await page.context().close();
}

// The 3D ceremony is built in software here, which takes longest: the other checks run beside it.
const beside=[opening,oath,phone,off],wanted=check=>!only.length||only.includes(check.name);
async function run(list){for(const check of list.filter(wanted)){const started=Date.now();await check();console.log(`# ${check.name}: ${Math.round((Date.now()-started)/1000)} s`);}}
try{
  await Promise.all([run([ceremony]),run(beside)]);
  assert.deepEqual(report.errors,[],'No page errors');report.passed=true;
}catch(error){
  report.passed=false;report.failure=error.stack;
  for(const [i,context] of browser.contexts().entries())await context.pages()[0]?.screenshot({path:join(output,`failure-${i}.png`),timeout:60000}).catch(()=>{});
  throw error;
}finally{await writeFile(join(output,file),JSON.stringify(report,null,2));await browser.close();server.close();}
console.log(`PASS: ${report.checks.length} story checks; report in ${output}${file}`);
