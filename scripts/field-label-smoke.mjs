// Read the pixels of the actual 2D game canvas. Use each rendered label's
// most common fill and the lightest ink inside that plate, excluding borders.
// Keep base colours and measured values for both colour schemes on every terrain.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {serveRequest} from './serve.mjs';
import {CHAPTERS} from '../src/data/campaign.js';
import * as G from '../src/core/game.js';
import {runCommandCampaign} from './command-autoplay.mjs';
import {settingsCommand,closedBy} from './ui-smoke-navigation.mjs';
import {openBrowser,engine,mobile} from './playtest-browser.mjs';

const root=resolve('dist'),out=resolve(process.env.LABELS_OUT||'tests/visual-results/labels');
const {revision}=JSON.parse(await readFile(resolve(root,'build-report.json'),'utf8'));
const ids=['ch1-road','ch2-marsh','ch5-mine','ch8-ferry','ch11-accounts','ch12-confrontation'];
const starts=new Map();
runCommandCampaign({seed:275,difficulty:'standard',featureEdition:35,missions:true,onCheckpoint(state){
  const {id,terrain}=G.getChapter(state).encounters[state.encounterIndex];
  if(!ids.includes(id))return;
  const s=G.deserialize(G.serialize(state));
  const result=G.startEncounter(s,{controls:'realtime',...(s.chapter===12?{route:'backer'}:{})});
  assert.ok(result.ok,result.message);starts.set(id,{code:G.encodeSave(s),terrain});
}});
const surfaces=all=>new Set(all.map(e=>e.terrain));
assert.deepEqual(surfaces([...starts.values()]),surfaces(CHAPTERS.flatMap(c=>c.encounters)));
const report={revision,engine,errors:[],scenes:[]};
const server=http.createServer((req,res)=>serveRequest(req,res,root));
await mkdir(out,{recursive:true});
const browser=await openBrowser();
function readLabels(){
  const canvas=document.querySelector('#rt-board'),stage=window.__chamber.stage();
  const {width,height}=canvas.getBoundingClientRect(),sx=canvas.width/width,sy=canvas.height/height;
  const labels=stage.labelBoxes,obstacles=stage.reservedBoxes;
  const c=canvas.getContext('2d'),pixels=c.getImageData(0,0,canvas.width,canvas.height).data;
  const luminance=n=>{
    const rgb=[n>>16,n>>8&255,n&255].map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  };
  const hex=n=>'#'+n.toString(16).padStart(6,'0');
  const overlap=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
  const samples=[];
  for(const [i,l] of labels.entries()){
    const blocked=obstacles.some(o=>overlap(l,o))||labels.slice(i+1).some(o=>overlap(l,o));
    const offscreen=l.x<0||l.y<0||l.x+l.width>width+1||l.y+l.height>height+1;
    const x0=Math.ceil((l.x+3)*sx),x1=Math.floor((l.x+l.width-3)*sx);
    const y0=Math.ceil((l.y+3)*sy),y1=Math.floor((l.y+l.height-3)*sy);
    const colours=new Map();
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const j=4*(y*canvas.width+x),colour=pixels[j]*65536+pixels[j+1]*256+pixels[j+2];
      colours.set(colour,(colours.get(colour)||0)+1);
    }
    const fill=[...colours].sort((a,b)=>b[1]-a[1])[0][0];
    let ink=fill;
    for(const colour of colours.keys())if(luminance(colour)>luminance(ink))ink=colour;
    const ratio=(luminance(ink)+.05)/(luminance(fill)+.05);
    samples.push({id:l.id,blocked,offscreen,fill:hex(fill),ink:hex(ink),ratio:Math.round(ratio*100)/100});
  }
  return {canvas:[width,height],scroll:document.documentElement.scrollWidth,samples};
}
async function checkSpeeches(page){
  const toggle=page.locator('[data-role="speechToggle"]'),bar=page.locator('#rt-speeches');
  const controls=await page.evaluate(()=>['speechToggle','listButton','motionButton','panelsToggle'].map(role=>{
    const el=document.querySelector('[data-role="'+role+'"]'),r=el.getBoundingClientRect();
    return {role,inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
      size:Math.min(r.width,r.height),topmost:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  }));
  assert.deepEqual(controls.filter(c=>!c.inside||!c.topmost||c.size<44),[]);
  const hour=page.locator('[data-role=roundLabel]'),before=await hour.textContent();
  await page.locator('#rt-board').focus();await page.keyboard.press('s');
  await bar.waitFor({state:'visible'});assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  const actions=bar.locator('[data-speech]'),count=await actions.count();
  assert.ok(count>=7,'late-game choices');assert.equal(await toggle.locator('[data-role=speechCount]').textContent(),String(count));
  for(let i=0;i<count;i++){
    const action=actions.nth(i);
    assert.equal(await action.evaluate(el=>el===document.activeElement),true);
    assert.ok(await action.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=24&&el.scrollWidth<=el.clientWidth+1));
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Escape');await bar.waitFor({state:'hidden'});
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  await toggle.tap();
  const shot=revision+'-speeches-390.png';await page.screenshot({path:resolve(out,shot)});
  const action=actions.nth(1);await action.tap();await bar.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#rt-speeches button:nth-child(2)').getAttribute('aria-pressed')==='true');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'rt-board');
  assert.equal(await hour.textContent(),before,'choosing a speech does not spend the hour');
  return {shot,controls,count};
}
try{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  for(const [width,height,textScale,contrast] of [[1280,800,1,false],[580,700,1,true],[390,844,2,true]]){
    const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',...(width<640?mobile:{})});
    page.setDefaultTimeout(60000);page.on('pageerror',e=>report.errors.push(e.message));
    await page.addInitScript(settings=>localStorage.setItem('sacramentum.settings',JSON.stringify(settings)),{
      controlsModel:'realtime',controlsChosen:true,battleView:'2d',lightPack:true,quality:'performance',qualityChoice:'performance',
      guide:false,coach:false,highContrast:contrast,textScale,reducedMotion:true,storyScenes:false,paceChosen:true,audio:false
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/?dev');
    for(const [id,{code,terrain}] of starts){
      await settingsCommand(page,'restore');await page.fill('#restore-code',code);
      await page.click('[data-cmd="import-code"]');await closedBy(page,()=>page.click('[data-cmd="confirm-import"]'));
      await page.waitForSelector('.rt-field .rt-scene[data-ready="true"]');
      await page.waitForFunction(()=>window.__chamber.stage()?.labelBoxes?.length);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      assert.equal(await page.locator('html').getAttribute('data-contrast'),contrast?'high':'standard');
      const shot=revision+'-'+id+'-'+width+'.png';
      const result=await page.evaluate(readLabels);
      report.scenes.push({id,terrain,width,height,contrast,textScale,shot,...result});
      await page.screenshot({path:resolve(out,shot)});
      if(id==='ch11-accounts'&&width===390)report.speeches=await checkSpeeches(page);
      console.log(id,width,result.samples.length,'labels, lowest contrast',Math.min(...result.samples.map(x=>x.ratio)));
    }
    await page.context().close();
  }
  const labels=report.scenes.flatMap(s=>s.samples);
  assert.deepEqual(report.errors,[]);assert.ok(report.scenes.every(s=>s.samples.length&&s.scroll<=s.width+1));
  assert.deepEqual(labels.filter(s=>s.blocked||s.offscreen||s.ratio<4.5),[]);
  report.passed=true;console.log('PASS',revision,labels.length,'samples on',report.scenes.length,'fields and chambers');
}finally{
  await writeFile(resolve(out,revision+'-labels.json'),JSON.stringify(report,null,2)+'\n');
  await browser.close();server.close();
}
