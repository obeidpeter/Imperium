import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve,isAbsolute} from 'node:path';
import {restoreCode} from '../src/ui/storage.js';
const pw=process.env.PLAYWRIGHT_MODULE||'playwright';
const m=await import(isAbsolute(pw)?pathToFileURL(pw).href:pw);
const browser=await (m.chromium??m.default.chromium).launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH});
const root=resolve('tests/visual-results/playtest');
const build=JSON.parse(await readFile('dist/build-report.json','utf8'));
try{
  const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,offline:true});
  const page=await context.newPage(),errors=[],requests=[];
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))requests.push(r.url().split(':')[0]);});
  // Exercise the generated HTML entirely in memory with network blocked.
  await page.setContent(await readFile(resolve(root,'Imperium-playtest.html'),'utf8'));
  const choose=async(id,value)=>page.selectOption('#'+id,value);
  const click=async txt=>page.getByRole('button',{name:txt,exact:true}).click();
  await page.waitForSelector('#witness');
  for(const width of [320,390,1180]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Layout at '+width);
  }
  assert.equal(await page.locator('#checkpoint option').count(),7);
  for(const id of await page.locator('#checkpoint option').evaluateAll(items=>items.map(t=>t.value))){
    await choose('checkpoint',id);
    const state=await restoreCode(await page.inputValue('#code'));
    if(state.phase==='promotion')assert.equal(id,'promotion-'+state.chapter);
    else assert.ok(id.startsWith('ch'+state.chapter+'-'));
  }
  await page.screenshot({path:resolve(root,'observer.png'),fullPage:true});
  await choose('input','Touch');await click('Combat');
  assert.ok(await page.isDisabled('#slot'));
  await click('Mark first meaningful action');await click('Wrong input · 0');await click('Walking');await click('Stop');
  await choose('resume','Missed');assert.ok((await page.innerText('#results')).includes('Investigate'));
  for(let i=1;i<=8;i++){
    await choose('slot','P'+i);await choose('witness',i>6?'Missed':'Passed');await choose('drill',i>6?'Missed':'Passed');
  }
  assert.ok((await page.innerText('#results')).includes('Met'));
  assert.ok((await page.innerText('#results')).includes('Review'));
  await choose('slot','P1');await choose('part','Mine');await click('Menus');await click('Stop');
  const downloaded=page.waitForEvent('download');await click('Save observations');
  const raw=await readFile(await (await downloaded).path(),'utf8');
  const report=JSON.parse(raw),p=report.players[0],t=p.sessions.Opening;
  assert.equal(p.input,'Touch');assert.equal(report.build,build.revision);assert.equal(report.players.length,8);
  assert.ok(t.times.Combat>0&&t.times.Walking>0&&t.firstActionMs>0);
  assert.equal(t.events['Wrong input'],1);assert.ok(p.sessions.Mine.times.Menus>0);
  assert.ok(!raw.includes('SAC1'));assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  page.once('dialog',dialog=>dialog.accept());await click('Clear this player');
  assert.equal(await page.inputValue('#witness'),'Unseen');
  console.log('Passed',report.build,'offline sheet, seven imports, three widths, independent clocks, gates and private export');
}finally{await browser.close();}
