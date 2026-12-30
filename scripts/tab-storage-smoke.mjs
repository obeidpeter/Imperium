// Two independent pages on one fresh local origin. This checks the built
// storage module directly. The separate smoke:slots suite uses the save UI.
import http from 'node:http';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
import {serveRequest} from './serve.mjs';
import {engine,openBrowser} from './playtest-browser.mjs';
const repeats=Number(process.env.TAB_RACES||12);
assert.ok(Number.isSafeInteger(repeats)&&repeats>0);
const target=process.argv[2];
const {revision}=JSON.parse(await readFile('dist/build-report.json','utf8'));
const summary={revision,engine,results:[],errors:[]};
const server=http.createServer((req,res)=>{
 if(req.url==='/tabs'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<!doctype html><html lang="en"><title>Disposable Imperium records</title><body><p>Manual record test</p></body></html>');return}
 return serveRequest(req,res,resolve('dist'));
});
const browser=await openBrowser();
summary.browser=browser.version();
try{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 for(const driver of ['idb','local']){
  const context=await browser.newContext({serviceWorkers:'block'});
  const pages=await Promise.all([context.newPage(),context.newPage()]);
  try{
   await Promise.all(pages.map(async (page,i)=>{
    page.setDefaultTimeout(90000);
    page.on('pageerror',err=>summary.errors.push(err.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/tabs');
    await page.evaluate(async ({driver,i})=>{
     const G=await import('./src/core/game.js'),S=await import('./src/ui/save-slots.js');
     const fresh=n=>G.newGame('Titus Marcellus',n,{featureEdition:35,progression:true});
     const create=()=>S.createManualSaves(driver==='local'?{indexedDB:null}:{});
     const oldCode='Earlier chapter';
     if(i===0){
      const records={};
      for(const name of S.SLOT_IDS){
       S.writeSlot(name,fresh(200+Number(name==='quick'?0:name)),{name:oldCode+' '+name},{
        getItem:()=>null,setItem:(_,v)=>{records[name]=JSON.parse(v);delete records[name].version;}
       });
      }
      localStorage.setItem('imperium.slots',JSON.stringify(records));
     }
     const {createSaveStore}=await import('./src/ui/storage.js');
     const campaign=backend=>createSaveStore({
      namespace:'imperium-smoke-campaign',BroadcastChannel:null,...(backend==='local'?{indexedDB:null}:{})
     });
     window.h={fresh,G,S,create,store:create(),campaign,active:campaign(driver)};
    },{driver,i});
   }));
   const sync=page=>page.evaluate(async()=>{
    const {store}=window.h;window.h.rows=await store.list();
    return {where:localStorage.getItem('imperium.slots.v2.backend'),locks:!!navigator.locks?.request,slots:window.h.rows.map(x=>[x.id,x.revision,x.name])};
   });
   const [ref,same]=await Promise.all(pages.map(sync));
   assert.deepEqual(ref,same);assert.equal(ref.where,driver);
   if(driver==='local')assert.equal(ref.locks,true,'Web Locks required for this cross-page fallback test');
   assert.equal(ref.slots.length,6);assert.ok(ref.slots.every(v=>v[1]&&v[2]==='Earlier chapter '+v[0]));
   const keep=await pages[0].evaluate(()=>localStorage.getItem('imperium.slots'));
   const race=(p,id,op,seed)=>p.evaluate(async({id,op,seed})=>{
    const {store,rows,fresh}=window.h;
    const rev=rows.find(v=>v.id===id).revision;
    try{
     if(op==='delete')await store.remove(id,rev);
     else if(op==='replace')await store.write(id,fresh(seed),{name:'Chapter '+seed},rev);
     else if(op==='read')await store.read(id,rev);
     else if(op==='export')await store.export(id,rev);
     else throw Error(op);
     return {op,seed,ok:true};
    }catch(err){return {op,seed,ok:false,message:err.message}}
   },{id,op,seed});
   const confirm=(p,id,seed)=>p.evaluate(async({id,seed})=>{
    const {G,store,fresh}=window.h;
    const row=(await store.list()).find(s=>s.id===id);
    if(!seed)return row.empty===true;
    const result=await store.export(id,row.revision);
    return !result.recovery&&result.text===G.serialize(fresh(seed))&&G.serialize(await store.read(id,row.revision))===result.text;
   },{id,seed});
   const initial=await pages[0].evaluate(()=>window.h.store.original());
   assert.equal(initial,keep);assert.ok(keep.length>200);
   const stale=r=>{assert.equal(r.ok,false);assert.match(r.message,/slot changed/i)};
   const counts={read:0,export:0,replace:0,delete:0};
   let passes=0;
   for(let iteration=0;iteration<repeats;iteration++){
    const both=await Promise.all(pages.map(sync));assert.deepEqual(both[0],both[1]);
    const outcomes=await Promise.all(pages.map((p,i)=>race(p,'2','replace',400+iteration*2+i)));
    const good=outcomes.filter(t=>t.ok),bad=outcomes.filter(t=>!t.ok);
    assert.equal(good.length,1);assert.equal(bad.length,1);
    stale(bad[0]);
    for(const op of Object.keys(counts)){
     stale(await race(pages[outcomes.indexOf(bad[0])],'2',op,650+iteration));
     counts[op]++;
    }
    for(const p of pages){
     assert.ok(await confirm(p,'2',good[0].seed));assert.ok(await confirm(p,'quick',200));
    }
    passes++;
   }
   await Promise.all(pages.map(sync));
   const separate=await Promise.all([race(pages[0],'3','replace',700),race(pages[1],'4','replace',701)]);
   assert.ok(separate.every(t=>t.ok));
   await Promise.all(pages.map(sync));
   const competing=await Promise.all([race(pages[0],'1','delete',null),race(pages[1],'1','replace',710)]);
   assert.equal(competing.filter(r=>r.ok).length,1);stale(competing.find(r=>!r.ok));
   for(const p of pages){
    await p.evaluate(()=>{window.h.store=window.h.create()});
    assert.ok(await confirm(p,'1',competing.find(v=>v.ok).seed));
    assert.ok(await confirm(p,'3',700));assert.ok(await confirm(p,'4',701));
    assert.ok(await confirm(p,'5',205));
   }
   await Promise.all(pages.map(sync));
   assert.ok((await race(pages[0],'5','delete',null)).ok);stale(await race(pages[1],'5','replace',704));
   for(const p of pages){
    await p.evaluate(()=>{window.h.store=window.h.create()});
    assert.equal(await p.evaluate(()=>window.h.store.original()),keep);
    assert.ok(await confirm(p,'5',null));assert.ok(await confirm(p,'4',701));
   }
   const firstEmpty=await Promise.all(pages.map(sync));assert.deepEqual(firstEmpty[0],firstEmpty[1]);
   const concurrent=await Promise.all(pages.map((p,i)=>race(p,'5','replace',740+i)));
   assert.equal(concurrent.filter(t=>t.ok).length,1);stale(concurrent.find(t=>!t.ok));
   assert.ok(await confirm(pages[0],'5',concurrent.find(v=>v.ok).seed));
   // Storage may stop responding. Test missing IndexedDB via the module dependency,
   // with the existing backend marker intact and the backup still available.
   if(driver==='idb'){
    const unavailable=await pages[1].evaluate(async()=>{
     const {S,fresh}=window.h,isolated=S.createManualSaves({indexedDB:null});
     try{await isolated.write('5',fresh(810),{name:'Unavailable'});return false}
     catch(e){return /unavailable/.test(e.message)&&localStorage.getItem('imperium.slots.v2.backend')==='idb'&&!localStorage.getItem('imperium.slots.v2.5')}
    });
    assert.equal(unavailable,true);
    assert.ok(await confirm(pages[0],'5',concurrent.find(v=>v.ok).seed));
   }
   // Competing autosaves must check their observed sequence under the same
   // lock. No channel messages, sleeps, or retries help a losing writer.
   const load=p=>p.evaluate(async()=>{
    const {active}=window.h,{state}=await active.loadLocal();
    return {name:state?.name,sequence:(await active.getSaveSession()).sequence};
   });
   const save=(p,name)=>p.evaluate(async name=>{
    const {active,fresh}=window.h,game=fresh(229);
    game.name=name;
    try{await active.saveLocal(game);return {name,ok:true}}
    catch(e){return {name,ok:false,code:e.code,message:e.message}}
   },name);
   let latest={name:'Claudius',sequence:1};
   assert.ok((await save(pages[0],latest.name)).ok);
   async function campaignRace(i){
    const before=await Promise.all(pages.map(load));
    assert.deepEqual(before,[latest,latest]);
    const attempts=await Promise.all(pages.map((p,n)=>save(p,'Aulus '+(2*i+n))));
    const wins=attempts.filter(a=>a.ok);
    assert.equal(wins.length,1,JSON.stringify(attempts));
    assert.equal(attempts.find(a=>!a.ok).code,'SAVE_CONFLICT');
    latest={name:wins[0].name,sequence:latest.sequence+1};
   }
   for(let i=0;i<repeats;i++)await campaignRace(i);
   assert.deepEqual(await Promise.all(pages.map(load)),[latest,latest]);
   if(driver==='local'){
    // A repaired IndexedDB must see fallback progress and leave a working
    // mirror even if the next relaunch has no database again.
    for(const backend of ['idb','local']){
     await pages[0].evaluate(async backend=>{
      await window.h.active.close();
      window.h.active=window.h.campaign(backend);
     },backend);
     assert.deepEqual(await load(pages[0]),latest);
     const name=backend==='idb'?'Marcus':'Aurelius';
     const result=await save(pages[0],name);
     assert.ok(result.ok,JSON.stringify(result));
     latest={name,sequence:latest.sequence+1};
     assert.deepEqual(await load(pages[0]),latest);
    }
    // One page loses IDB while its neighbour still has it. Both must
    // agree which transaction won, even with storage events in flight.
    await pages[1].evaluate(async()=>{
     await window.h.active.close();
     window.h.active=window.h.campaign('idb');
    });
    for(let i=0;i<repeats;i++)await campaignRace(repeats+i);
    assert.deepEqual(await Promise.all(pages.map(load)),[latest,latest]);
   }
   // The first two tabs might disagree about database availability.
   // Race initial selection itself, before the backend marker exists.
   const openings=driver==='local'?Math.min(24,repeats):0;
   for(let round=0;round<openings;round++){
    const name='imperium-smoke-new-'+round;
    const first=await Promise.all(pages.map((page,i)=>page.evaluate(async ({name,idb,i})=>{
     const {deviceRecords}=await import('./src/ui/device-records.js');
     const records=deviceRecords(name,idb?{}:{indexedDB:null});
     try{
      await records.update('example',before=>{
       if(before!==null)throw Error('Already filled');
       return String(i);
      });
      return true;
     }catch(e){
      if(/Already filled|slot changed|unavailable/.test(e.message))return false;
      throw e;
     }
    },{name,idb:i===round%2,i})));
    assert.equal(first.filter(Boolean).length,1,'independent backends both accepted a first write, or both failed');
    const saved=await pages[0].evaluate(async name=>{
     const {deviceRecords}=await import('./src/ui/device-records.js');
     return (await deviceRecords(name).read(['example']))[0];
    },name);
    assert.equal(saved,String(first.indexOf(true)));
   }
   const record={driver,openings,mixedRaces:driver==='local'?repeats:0,automaticRaces:repeats,backendRoundTrip:driver==='local',webLocks:ref.locks,slotsMigrated:ref.slots.length,overwriteRaces:passes,rejected:counts,distinctSlots:2,reopen:true,originalBytesPreserved:true,competingDelete:competing.find(r=>r.ok).op,emptyRace:true,unavailableIDB:driver==='idb'?'blocked':'not applicable'};
   summary.results.push(record);
   console.log('PASS',engine,revision,driver,JSON.stringify(record));
  }finally{await context.close()}
 }
 assert.deepEqual(summary.errors,[]);
 if(target)await writeFile(target,JSON.stringify(summary,null,2)+'\n');
}finally{server.close();await browser.close()}
