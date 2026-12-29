// Test with a second real build using BASELINE_DIST, or with an older
// revision stamp and corresponding config bytes for a self-contained CI run.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import http from 'node:http';
import {resolve} from 'node:path';
import {engine,mobile,openBrowser} from './playtest-browser.mjs';
import {menuCommand,closePanel,revealControl} from './ui-smoke-navigation.mjs';
import {serveRequest} from './serve.mjs';
import {deserialize} from '../src/core/game.js';

const current=resolve('dist'),previous=process.env.BASELINE_DIST&&resolve(process.env.BASELINE_DIST);
const out=resolve(process.env.UPDATE_OUT||'tests/visual-results/update'+(engine==='chromium'?'':'-'+engine));
const sha=file=>createHash('sha256').update(file).digest('hex');
const read=(root,file)=>readFile(resolve(root,file),'utf8');
const {revision}=JSON.parse(await read(current,'build-report.json'));
const prior=previous?JSON.parse(await read(previous,'build-report.json')).revision:sha('prior-'+revision).slice(0,12);
assert.notEqual(prior,revision,'Select a different prior web build.');
const config=await read(current,'src/config.js'),oldConfig=config.replaceAll(revision,prior);
const oldWorker=(await read(current,'sw.js')).replaceAll(revision,prior).replace(sha(config),sha(oldConfig));
const report={engine,revision,prior,fixture:!previous,checks:[]};
let stage='before',page;
const requests={before:[],stale:[],valid:[]},errors=[];
const server=http.createServer((req,res)=>{
  if(req.url==='/observer'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<!doctype html><title>Update observer</title>');}
  if(!req.url.startsWith('/game/')){res.writeHead(404);return res.end();}
  req.url=req.url.slice(5);
  requests[stage].push(req.url);
  const js=data=>{res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(data);};
  if(!previous&&stage==='before'){
    if(req.url==='/sw.js')return js(oldWorker);
    if(req.url==='/src/config.js')return js(oldConfig);
  }
  if(stage==='stale'&&req.url==='/src/config.js')return js('// HTTP 200, wrong edition');
  return serveRequest(req,res,stage==='before'&&previous?previous:current);
});
await mkdir(out,{recursive:true});
const browser=await openBrowser();
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const context=await browser.newContext({viewport:{width:390,height:844},...mobile});
  const origin='http://127.0.0.1:'+server.address().port,scope=origin+'/game/';
  const observer=await context.newPage();await observer.goto(origin+'/observer');
  const open=async()=>{
    page=await context.newPage();page.setDefaultTimeout(45000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>localStorage.getItem('sacramentum.settings')||localStorage.setItem('sacramentum.settings',JSON.stringify({
      controlsModel:'realtime',controlsChosen:true,battleView:'2d',lightPack:true,quality:'performance',qualityChoice:'performance',
      coach:false,guide:false,audio:false,fastMotion:true,reducedMotion:true,storyScenes:false,paceChosen:true
    })));
    await page.goto(scope);
  };
  const click=cmd=>page.locator('[data-cmd="'+cmd+'"]:visible').first().click();
  const camp=()=>page.locator('.rt-field[data-kind="camp"] .rt-scene[data-ready="true"]').waitFor();
  const check=message=>{report.checks.push(message);console.log('PASS',message);};
  async function ready(name){
    await menuCommand(page,'settings');await revealControl(page,'#settings-offline-status');
    await page.locator('#settings-offline-status').filter({hasText:/chapter I is available offline/i}).waitFor({timeout:120000});
    await page.screenshot({path:resolve(out,name+'.png')});await closePanel(page);
  }
  async function exportSlot(save=false){
    await menuCommand(page,'saves');
    const button=cmd=>page.locator('#modal [data-cmd="slot-'+cmd+'"][data-id="1"]');
    if(save)await button('save').click();
    const [file]=await Promise.all([page.waitForEvent('download'),button('export').click()]);
    const code=await readFile(await file.path(),'utf8');await closePanel(page);
    return deserialize(code);
  }
  // A page outside the game scope can observe activation without keeping
  // the old worker alive. Capture both installation and rejection explicitly.
  const update=()=>observer.evaluate(async url=>{
    const reg=await navigator.serviceWorker.getRegistration(url);
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('update timeout')),120000);
      reg.addEventListener('updatefound',()=>{
        const worker=reg.installing;
        worker.addEventListener('statechange',()=>{
          if(['installed','redundant'].includes(worker.state)){
            clearTimeout(timeout);resolve(worker.state);
          }
        });
      },{once:true});
      reg.update().catch(reject);
    });
  },scope);
  const editions=()=>observer.evaluate(()=>caches.keys());
  const owns=async id=>(await editions()).some(key=>key.endsWith(id));
  const getVersion=()=>page.evaluate(async()=> (await fetch('./src/config.js')).text());
  await open();await click('new');await click('begin');await camp();
  await ready(prior+'-before');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.ok(await owns(prior));const saved=await exportSlot(true);
  assert.equal(saved.phase,'camp');assert.equal(saved.chapter,1);
  const first=await getVersion();
  check('Downloaded Chapter I and exported a manual slot in '+prior);
  stage='stale';
  assert.equal(await update(),'redundant');
  assert.ok(requests.stale.includes('/src/config.js'));assert.ok(await owns(prior));
  assert.equal(await owns(revision),false);
  assert.equal(await getVersion(),first);
  check('Rejected stale HTTP 200, retained old cache and kept the live game on its own code');
  stage='valid';
  assert.equal(await update(),'installed');
  assert.ok(await owns(prior));assert.ok(await owns(revision));assert.equal(await getVersion(),first);
  assert.ok(requests.valid.includes('/src/config.js'));
  const art=requests.valid.filter(p=>/^\/assets\//.test(p));
  assert.ok(!art.some(p=>/hero-recruit\.webp/.test(p)),'Unchanged portrait was already downloaded');
  if(!previous)assert.deepEqual(art,[]);
  check('Staged '+revision+' while playing. '+art.length+' new asset requests');
  // Bind to the exact waiting worker before the old tab closes. A transient
  // registration with a retiring worker can still describe the old build.
  await observer.evaluate(async url=>{
    const reg=await navigator.serviceWorker.getRegistration(url),next=reg.waiting;
    if(!next)throw new Error('No waiting update');
    window.activated=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('activation timeout')),120000);
      next.addEventListener('statechange',()=>{
        if(next.state==='activated'||next.state==='redundant'){
          clearTimeout(timer);resolve(next.state);
        }
      });
    });
  },scope);
  await page.close();
  assert.equal(await observer.evaluate(()=>window.activated),'activated');
  console.log('Activated caches',await editions());
  assert.equal(await owns(prior),false);assert.ok(await owns(revision));
  await new Promise(done=>{server.close(done);server.closeAllConnections();});
  if(engine==='chromium')await context.setOffline(true);
  await open();await click('continue');await camp();await ready(revision+'-offline');
  assert.equal(await getVersion(),config);assert.deepEqual(await exportSlot(),saved);
  assert.deepEqual(errors,[]);
  check('Continued offline in the new edition. The manual slot exported the identical career');
  report.network=Object.fromEntries(Object.entries(requests).map(([stage,list])=>[stage,{requests:list.length,unique:new Set(list).size,assets:list.filter(p=>p.startsWith('/assets/')).length}]));
  await writeFile(resolve(out,revision+'-from-'+prior+'.json'),JSON.stringify(report,null,2)+'\n');
}catch(error){
  if(page&&!page.isClosed()){
    console.error((await page.locator('body').innerText()).slice(-600));
    await page.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});
  }
  throw error;
}finally{await browser.close();server.close();}
