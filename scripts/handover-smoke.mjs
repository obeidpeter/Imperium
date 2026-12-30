// Build and run smoke:demo, then package the full game before this check.
// Use an isolated profile. In ordinary runs the browser clipboard is a test
// double. HANDOVER_TEST_CLIPBOARD=isolated is only for an isolated display.
import assert from 'node:assert/strict';
import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve,join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import * as G from '../src/core/game.js';
import {restoreCode} from '../src/ui/storage.js';

const data=resolve('tests/visual-results'),out=join(data,'handover');
const parse=async file=>JSON.parse(await readFile(file,'utf8'));
const {revision,code}=await parse(join(data,'demo/handover.json'));
const demo=await parse(join(data,'demo/report.json'));
assert.equal(demo.edition,'demo');assert.equal(demo.lastChapter,3);
assert.equal(revision,demo.build,'Use the code and the report from the same demo check');
assert.ok(demo.checks.length>=5&&!demo.errors.length&&!demo.failedRequests.length,'Use a passing demo check');
if(process.env.HANDOVER_FROM_JOB!=='demo'){
  assert.equal(revision,(await parse('dist-demo/build-report.json')).revision,'Repeat smoke:demo on the current demo');
}
const sold=await restoreCode(code);
assert.equal(sold.chapter,3);assert.equal(sold.phase,'promotion');assert.equal(sold.payRoll.seal,'witness');
const expected=G.deserialize(G.serialize(sold));assert.ok(G.advanceChapter(expected).ok);assert.equal(expected.chapter,4);
// A live camp arrives at the gate. The first active HUD draw records that
// visit for fast travel, independently of the earlier promotion write.
assert.ok(G.campVisit(expected,'gate').ok);
const executablePath=resolve('desktop/out',process.platform==='win32'?'win-unpacked/Imperium.exe':'linux-unpacked/imperium');
const build=await parse('dist-desktop/build-report.json');
const moduleName=process.env.PLAYWRIGHT_MODULE||'playwright';
const mod=await import(isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName),electron=mod._electron??mod.default._electron;
const userData=await mkdtemp(join(tmpdir(),'imperium-handover-'));
const env={...process.env,IMPERIUM_USER_DATA:userData};
delete env.IMPERIUM_GAME_DIR; // Always test the build embedded in the package.
const native=process.env.HANDOVER_TEST_CLIPBOARD==='isolated';
const report={demo:revision,desktop:build.revision,platform:process.platform,controller:'emulated standard pad',
  clipboard:native?'native on an isolated display':'test input',errors:[],requests:[],checks:[]};
const note=name=>{report.checks.push(name);console.log('ok',name);};
await mkdir(out,{recursive:true});
let app,page;
async function press(...buttons){
  await page.evaluate(keys=>window.testButtons(keys),buttons);
  await page.evaluate(()=>window.testButtons([]));
}
async function choose(command){
  const selector='[data-cmd="'+command+'"]';
  await page.waitForSelector(selector,{state:'visible'});
  for(let i=0;i<80;i++){
    if(await page.evaluate(s=>document.activeElement?.matches(s),selector)){await press(0);return;}
    await press(13);
  }
  throw Error('No controller route to '+selector);
}
async function launch(){
  app=await electron.launch({executablePath,env,args:process.getuid?.()===0?['--no-sandbox']:[]});
  page=await app.firstWindow();page.setDefaultTimeout(90000);
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('request',req=>{if(!/^(app:\/\/imperium\/|data:|blob:|about:blank)/.test(req.url()))report.requests.push(req.url());});
  await page.context().setOffline(true);
  await page.waitForSelector('main');
  await page.evaluate(()=>localStorage.setItem('sacramentum.settings',JSON.stringify({
    controlsChosen:true,controlsModel:'realtime',battleView:'2d',lightPack:true,coach:false,
    guide:false,audio:false,storyScenes:false,paceChosen:true,reducedMotion:true
  })));
  await page.reload();await page.waitForSelector('main');
  await page.bringToFront();
  await page.waitForFunction(()=>document.hasFocus());
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  const current=await page.evaluate(async()=>(await import('./src/config.js')).CONFIG);
  assert.equal(current.platform,'desktop');assert.equal(current.revision,report.desktop);
  assert.equal(current.edition??'full','full');
  await page.evaluate(()=>{
    const pad={connected:true,buttons:[],axes:[0,0,0,0]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.testButtons=buttons=>new Promise(done=>{
      pad.buttons=Array.from({length:16},(_,i)=>({pressed:buttons.includes(i)}));
      requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    });
    window.dispatchEvent(new Event('gamepadconnected'));
  });
}
async function disk(){
  return G.deserialize((await parse(join(userData,'saves/campaign.json'))).payload);
}
async function checkCamp(){
  const start=Date.now();
  let state=await disk();
  while(!G.campVisited(state).includes('gate')&&Date.now()-start<30000){
    await new Promise(done=>setTimeout(done,100));state=await disk();
  }
  assert.deepEqual(state,expected);
}
async function quit(){
  if(!app)return;
  if(native)await app.evaluate(({clipboard})=>clipboard.clear()).catch(()=>{});
  await app.close();app=null;
}
async function clipboard(text){
  if(native)await app.evaluate(({clipboard},s)=>clipboard.writeText(s),text);
  else await page.evaluate(s=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>s}}),text);
}
try{
  await launch();
  assert.equal(await page.locator('[data-cmd="continue"]').count(),0);
  await choose('restore');await page.waitForSelector('#restore-code');
  await clipboard('Other text');await choose('paste-code');
  assert.equal(await page.inputValue('#restore-code'),'');
  await clipboard(code);await choose('paste-code');
  await page.waitForFunction(()=>document.querySelector('#restore-code').value.length>0);
  assert.equal(await page.inputValue('#restore-code'),code);
  note('A clean packaged app opens offline and receives the exact demo code with the D-pad and A');
  await choose('import-code');
  await page.waitForSelector('[data-cmd="confirm-import"]');
  await page.screenshot({path:join(out,'review.png')});
  await choose('confirm-import');
  await page.waitForSelector('[data-cmd="advance"]');
  assert.equal(G.serialize(await disk()),G.serialize(sold));
  note('Review and confirmation preserve the demo promotion, choices, equipment, witnesses and complete history');
  await choose('advance');
  await page.waitForSelector('.camp-page .rt-scene[data-ready="true"]');
  await checkCamp();
  note('The full game accepts the appointment, discovers the camp gate and writes the exact Chapter IV camp to disk');
  await quit();await launch();await choose('continue');
  await page.waitForSelector('.camp-page .rt-scene[data-ready="true"]');
  await page.screenshot({path:join(out,'chapter-iv.png')});
  await checkCamp();
  assert.deepEqual(report.requests,[]);assert.deepEqual(report.errors,[]);
  note('After a complete restart the D-pad resumes the same camp offline without external requests');
}catch(error){
  report.failure=String(error.message).slice(0,600);
  await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});throw error;
}finally{
  await quit();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
