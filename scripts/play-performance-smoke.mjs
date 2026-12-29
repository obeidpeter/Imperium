// Repeated scene transitions, a real order and movement on legal starts.
// The URL flag only exposes read-only observation in this driver.
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {serveRequest} from './serve.mjs';
import {revealControl,settingsCommand,closedBy,closePanel,menuCommand} from './ui-smoke-navigation.mjs';
import * as G from '../src/core/game.js';
import {runCommandCampaign} from './command-autoplay.mjs';

const ids=(process.env.PLAY_SCENES||'ch1-road,ch5-mine,ch8-ferry,ch11-accounts,ch12-confrontation,ch1-road').split(',');
const starts={};
const sustain=Number(process.env.PLAY_SUSTAIN||0);
assert.ok(Number.isFinite(sustain)&&sustain>=0&&sustain<=60,'PLAY_SUSTAIN adds 0–60 seconds per scene');
const reduced=process.env.PLAY_MOTION!=='full';
const tier=process.env.PLAY_TIER||'performance',view=process.env.PLAY_VIEW||'2d';
const root=resolve('dist'),out=resolve(process.env.PLAY_OUT||'tests/visual-results/play-performance');
const {revision}=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
await mkdir(out,{recursive:true});
runCommandCampaign({seed:275,difficulty:'standard',featureEdition:35,missions:true,onCheckpoint(s){
  const id=G.getChapter(s).encounters[s.encounterIndex].id;
  if(!ids.includes(id))return;
  const save=G.deserialize(G.serialize(s));
  const started=G.startEncounter(save,{controls:'realtime',...(save.chapter===12?{route:'backer'}:{})});
  assert.ok(started.ok,started.message);starts[id]=G.encodeSave(save);
}});
const mod=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await (mod.chromium||mod.default.chromium).launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const server=http.createServer((req,res)=>serveRequest(req,res,root)),errors=[];
const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});
page.setDefaultTimeout(view==='3d'?180000:30000);
page.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
const board=page.locator('#rt-board');
const waitTicks=n=>page.evaluate(()=>window.__realtime.world().tick).then(start=>page.waitForFunction(
  target=>window.__realtime.world().tick>=target,start+n,{polling:80}));
async function order(id){
  await board.focus();
  const deployed=await page.evaluate(()=>{const w=window.__realtime.world();return w.deployment&&!w.deployment.done;});
  if(deployed){
    await page.locator('[data-role="advanceButton"]').click();
    await page.locator('[data-role="advanceButton"]').click();
  }else if(await page.evaluate(()=>window.__realtime.paused()))await page.keyboard.press('KeyP');
  await page.waitForFunction(()=>!window.__realtime.paused());
  await board.focus();
  if(id==='ch11-accounts'){
    await waitTicks(5);
    const before=await page.evaluate(()=>window.__chamber.unit('hero'));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(x=>window.__chamber.unit('hero').x>x&&window.__chamber.pending()===0,before.x);
    await waitTicks(15);
  }
  else{
    await waitTicks(4);
    for(const key of ['ArrowRight','ArrowUp','ArrowLeft','ArrowDown']){
      await page.keyboard.down(key);await waitTicks(4);await page.keyboard.up(key);await waitTicks(2);
    }
    await waitTicks(8);
  }
  if(sustain)await page.waitForFunction(limit=>{
    const w=window.__realtime.world();
    return w.tick>=limit||window.__realtime.paused()||(w.status&&w.status!=='active');
  },await page.evaluate(()=>window.__realtime.world().tick)+Math.ceil(sustain*20),{timeout:(view==='3d'?600:120)*1000,polling:200});
  if(!await page.evaluate(()=>window.__realtime.paused()))await page.keyboard.press('KeyP');
}
async function show(){
  await menuCommand(page,'settings');
  assert.equal(await (await revealControl(page,'#adaptive-quality')).isChecked(),false);
  await (await revealControl(page,'[data-cmd="play-report"]')).click();
  await page.waitForSelector('[data-cmd="save-play-report"]');
}
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  await page.addInitScript(({tier,view,reduced})=>localStorage.setItem('sacramentum.settings',JSON.stringify({
    controlsModel:'realtime',controlsChosen:true,battleView:view,lightPack:view==='2d',quality:tier,qualityChoice:tier,coach:false,guide:false,
    audio:false,fastMotion:true,reducedMotion:reduced,storyScenes:false,paceChosen:true,gameSpeed:1,pauseSighted:false,pauseHurt:false,
    pauseObjective:false,pauseSquad:false,pauseOrder:false
  })),{tier,view,reduced});
  await page.goto('http://127.0.0.1:'+server.address().port+'/?dev');
  await menuCommand(page,'settings');await (await revealControl(page,'#adaptive-quality')).uncheck();await closePanel(page);
  for(const id of ids){
    assert.ok(starts[id],id);
    await settingsCommand(page,'restore');await page.fill('#restore-code',starts[id]);
    await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
    await page.waitForSelector('.rt-field .rt-scene[data-ready="true"]');
    console.log('Playing',id,view,tier);await order(id);
    if(id==='ch1-road')await page.screenshot({path:resolve(out,revision+'-orders-'+view+'.png')});
  }
  await show();
  await page.screenshot({path:resolve(out,revision+'-report-'+view+'.png')});
  const pending=page.waitForEvent('download');await page.click('[data-cmd="save-play-report"]');
  const download=await pending,path=resolve(out,revision+'-'+tier+'-'+view+'.json');
  await download.saveAs(path);
  const report=JSON.parse(await readFile(path,'utf8'));
  assert.equal(report.build.revision,revision);if(ids.some(id=>id!=='ch11-accounts'))assert.ok(report.fromNavigation.firstFieldOrder>0);
  assert.ok(!JSON.stringify(report).includes('Progression witness'));
  for(const v of report.visits)console.log(v.scene,v.view,v.camera,v.frame.count,v.step.count,v.orders,v.movement.count,v.target.active);
  for(const id of new Set(ids)){
    const visits=report.visits.filter(v=>v.scene===id);
    assert.ok(visits.length,id+' included');
    assert.ok(visits.every(v=>v.tier===tier&&v.view===view));
    assert.ok(visits.some(v=>v.target.active&&v.step.count&&v.movement.count&&v.orders),id+' moving');
    if(sustain)assert.ok(visits.some(v=>v.step.count>=sustain*15),id+' sustained active steps');
  }
  if(ids[0]===ids.at(-1)&&ids.length>1)assert.ok(new Set(report.visits.filter(r=>r.scene===ids[0]).map(r=>r.sequence)).size>=2);
  await page.click('[data-cmd="clear-play-report"]');
  await page.getByText(/Open a live camp/).waitFor();
  assert.deepEqual(errors,[]);console.log('Passed',revision,view,tier);
}catch(error){
  console.error((await page.locator('body').innerText()).slice(-400));await page.screenshot({path:resolve(out,revision+'-error.png')});throw error;
}finally{await browser.close();server.close();}
