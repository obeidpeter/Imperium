// Compare the same two routes through a real victory. Count DOM activations
// (including opening the menus) and elapsed wall time, without timing reading.
// Keep all career state and the exported code in the isolated context.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {engine,mobile,openBrowser} from './playtest-browser.mjs';
import {serveRequest} from './serve.mjs';
import {runRealtimeCampaign} from './realtime-autoplay.mjs';
import {settingsCommand,closedBy,closePanel,revealControl,openCampList} from './ui-smoke-navigation.mjs';
import {restoreCode} from '../src/ui/storage.js';
import * as G from '../src/core/game.js';

const root=resolve('dist'),out=resolve(process.env.MARCH_OUT||'tests/visual-results/march');
const {revision}=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
const report={revision,engine,visits:[],errors:[]};
const server=http.createServer((req,res)=>serveRequest(req,res,root));
await mkdir(out,{recursive:true});
let won,meeting;
runRealtimeCampaign({seed:275,throughChapter:2,ready:[1,2],onEncounter(s){
  if(s.encounter.id==='ch2-marsh'){assert.equal(s.encounter.status,'won');won=G.encodeSave(s);}
},onCommitted(s){
  if(s.chapter===2&&s.phase==='camp'){
    const visited=G.deserialize(G.serialize(s));assert.ok(G.campVisit(visited,'quartermaster').ok);meeting=G.encodeSave(visited);
  }
}});
assert.ok(won&&meeting);
const browser=await openBrowser();
let page;
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  for(const [width,textScale] of [[390,1],[1280,1],[320,2]]){
    const context=await browser.newContext({viewport:{width,height:width<600?844:800},...(width<600?mobile:{}),serviceWorkers:'block'});
    page=await context.newPage();page.setDefaultTimeout(30000);
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.addInitScript(textScale=>{
      localStorage.setItem('sacramentum.settings',JSON.stringify({
        textScale,controlsModel:'realtime',controlsChosen:true,battleView:'2d',lightPack:true,quality:'performance',qualityChoice:'performance',
        storyScenes:false,guide:false,coach:false,reducedMotion:true,fastMotion:true,paceChosen:true,audio:false
      }));
      window.actions=[];
      document.addEventListener('click',event=>{
        if(!event.isTrusted)return;
        const node=event.target.closest('button,summary');
        if(node)window.actions.push(node.dataset.cmd||node.dataset.role||node.nodeName.toLowerCase());
      },true);
    },textScale);
    await page.goto('http://127.0.0.1:'+server.address().port);
    const el=s=>page.locator(s).first();
    const saveIdle=()=>page.waitForFunction(()=>!/Saving/.test(document.querySelector('.save-status')?.textContent??''));
    const waitWorld=kind=>el('.rt-field[data-kind="'+kind+'"] .rt-scene[data-ready="true"]').waitFor();
    async function restore(code){
      await settingsCommand(page,'restore');await page.fill('#restore-code',code);
      await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
      await saveIdle();
    }
    const mark=()=>page.evaluate(()=>({start:performance.now(),offset:window.actions.length}));
    async function record(task,quick,from){
      const data=await page.evaluate(({start,offset})=>({ms:Math.round(performance.now()-start),steps:window.actions.slice(offset)}),from);
      const row={width,textScale,task,quick,...data,clicks:data.steps.length};report.visits.push(row);
      console.log('PASS',width,task,quick?'review':'menu',row.clicks,'clicks',row.ms,'ms',data.steps.join(' → '));
      return row;
    }
    if(textScale>1){
      await restore(meeting);await waitWorld('camp');await saveIdle();
      assert.equal(await el('html').getAttribute('data-text-scale'),'2');
      await checkStrip();
      await page.screenshot({path:resolve(out,revision+'-'+width+'-large.png')});
      await page.click('#march-menu');await el('#march-review > summary').click();
      const smith=el('[data-cmd="known-service"][data-id="smith"]');await smith.scrollIntoViewIfNeeded();await smith.click();
      await el('#modal[open][data-soldier="smith"] .inventory').waitFor();
      console.log('PASS',width,'200% text with a readable shortcut and usable armourer');
      await context.close();continue;
    }
    async function checkStrip(){
      const size=await el('#march-menu').evaluate(n=>({scroll:n.scrollWidth,client:n.clientWidth,doc:document.documentElement.scrollWidth,width:innerWidth}));
      assert.ok(size.scroll<=size.client+1&&size.doc<=size.width+1,'Unclipped march action '+JSON.stringify(size));
      const options=await el('[data-role="controlOptions"] > summary').evaluate(n=>{
        const range=document.createRange();range.selectNodeContents(n);
        const r=n.getBoundingClientRect(),text=range.getBoundingClientRect();
        return {lines:range.getClientRects().length,left:text.left>=Math.max(r.left,0)-1,right:text.right<=Math.min(innerWidth,r.right)+1};
      });
      assert.deepEqual(options,{lines:1,left:true,right:true},'Camp Options fits on one line');
    }
    for(const quick of [false,true]){
      await restore(won);
      const commit=el('.rt-result [data-cmd="commit"]');await commit.waitFor();await saveIdle();
      const t=await mark();await commit.click();await waitWorld('camp');await saveIdle();
      assert.equal(await page.locator('#march-review [data-cmd="known-service"]').count(),0);
      await checkStrip();
      if(quick)await page.click('#march-menu');else await openCampList(page);
      await el('#camp-services').waitFor();await el('#camp-services [data-cmd="start"]').click();
      await waitWorld('field');
      const row=await record('victory-to-departure',quick,t);
      assert.equal(row.clicks,quick?3:4);
      await saveIdle();await settingsCommand(page,'export');
      const after=await restoreCode(await el('#save-code').inputValue());await closePanel(page);
      assert.equal(after.encounter.id,'ch2-rearguard');
      assert.equal(after.history.filter(h=>h.id==='ch2-marsh').length,1);
    }
    for(const quick of [false,true]){
      await restore(meeting);await waitWorld('camp');await saveIdle();
      if(quick){
        await el('#march-menu').focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.activeElement?.id==='camp-services');
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement?.id==='march-menu');
        await page.screenshot({path:resolve(out,revision+'-'+width+'-camp.png')});
      }
      const t=await mark();
      if(quick){
        await page.click('#march-menu');await page.click('#march-review > summary');
        await page.click('[data-cmd="known-service"][data-id="smith"]');
      }else{
        await (await revealControl(page,'[data-cmd="conversation"][data-id="hub:smith"]')).click();
        await el('#modal [data-cmd="reply"]').click();
      }
      await el('#modal[open][data-soldier="smith"] .inventory').waitFor();
      const row=await record('armourer',quick,t);
      assert.equal(row.clicks,quick?3:5);
      await closePanel(page);
      if(quick){
        await el('#march-review').scrollIntoViewIfNeeded();
        await page.screenshot({path:resolve(out,revision+'-'+width+'-review.png')});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
    }
    await context.close();
  }
  assert.deepEqual(report.errors,[]);
  await writeFile(resolve(out,revision+'-march.json'),JSON.stringify(report,null,2)+'\n');
}catch(error){
  if(page&&!page.isClosed()){
    console.error((await page.locator('body').innerText()).slice(-590));
    await page.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});
  }
  throw error;
}finally{await browser.close();server.close();}
