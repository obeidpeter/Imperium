import test from 'node:test';
import {createHash,webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const template=await readFile(new URL('../scripts/service-worker.template.js',import.meta.url),'utf8');
const base='https://imperium.test/game/',revision='test-edition';
const initial=['./index.html','./src/ui/app.js','./assets/title.webp'];
const groups={1:['./assets/first.webp'],12:['./assets/final.webp']},flatGroups={1:['./assets/first-2d.webp']};
const scenery='./assets/models/scenery/test.glb';
const packs={1:{shared:groups[1],scenery:[scenery]},12:{shared:groups[12],scenery:[]}};
const files=[...initial,...groups[1],...groups[12],...flatGroups[1],scenery];

function harness(manifest=packs){
  const handlers={},stores=new Map(),messages=[],fetches=[];
  let fail=null,stale=null,httpCopy=null,offline=false,skipCalls=0;
  const faults={};
  const normalize=path=>new URL(typeof path==='string'?path:path.url,base).href;
  const fetcher=async request=>{
    const url=normalize(request);fetches.push({url,cache:request.cache});
    if(offline||url===fail||faults.interrupt===url&&request.cache==='force-cache')throw Error('Unavailable');
    const old=url===stale||url===httpCopy&&request.cache==='force-cache';
    return new Response((old?'previous:':'current:')+url);
  };
  const cache=name=>{
    if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);
    return {
      match:async path=>{if(faults.read===normalize(path))throw Error('Cache unavailable');return store.get(normalize(path))?.clone();},
      put:async(path,response)=>{if(faults.write===normalize(path))throw Error('Quota');store.set(normalize(path),response.clone());},
      keys:async()=>[...store.keys()]};
  };
  const client={postMessage:message=>messages.push(message)};
  const self={registration:{scope:base},location:{origin:new URL(base).origin},clients:{matchAll:async()=>[client],claim:async()=>{}},skipWaiting:()=>{skipCalls++;},addEventListener:(name,handler)=>handlers[name]=handler};
  const inventory=Object.fromEntries(files.map(p=>[p,createHash('sha256').update('current:'+normalize(p)).digest('hex')]));
  const code=template.replaceAll('__REVISION__',revision).replace('__ALL_FILES__',JSON.stringify(inventory)).replace('__INITIAL_FILES__',JSON.stringify(initial)).replace('__CHAPTER_FILES__',JSON.stringify(manifest)).replace('__CHAPTER_FLAT_FILES__',JSON.stringify(flatGroups));
  vm.runInNewContext(code,{self,crypto:webcrypto,caches:{open:async name=>cache(name),keys:async()=>[...stores.keys()],delete:async name=>stores.delete(name)},fetch:fetcher,URL,Request,Response,console});
  const fire=async(name,data={})=>{let result;handlers[name]({...data,waitUntil:p=>{result=p;},respondWith:p=>{result=p;}});return result;};
  return {fire,client,messages,stores,fetches,cache,normalize,faults,cacheName:'imperium:'+base+':'+revision,
    setStale:path=>{stale=path?normalize(path):null;},setFail:path=>{fail=path?normalize(path):null;},
    setHttpCopy:path=>{httpCopy=normalize(path);},
    setOffline:value=>{offline=value;},skipCalls:()=>skipCalls};
}
test('a failed HTTP cache read gets one fresh attempt and never accepts another edition',async()=>{
  const h=harness(),url=h.normalize(initial[1]),request={url,mode:'cors',method:'GET'};
  h.faults.interrupt=url;h.setStale(url);
  await assert.rejects(h.fire('fetch',{request}),/different edition/);
  assert.deepEqual(h.fetches.map(f=>f.cache),['force-cache','reload']);
  assert.ok(!h.stores.get(h.cacheName).has(url));
  h.setStale(null);
  assert.equal(await (await h.fire('fetch',{request})).text(),'current:'+url);
  h.setOffline(true);
  assert.equal(await (await h.fire('fetch',{request})).text(),'current:'+url);
  assert.equal(h.fetches.length,4);
});
test('a live module remains readable with no cache access and still requires matching bytes',async()=>{
  const h=harness(),url=h.normalize(initial[1]),request={url,mode:'cors',method:'GET'};
  h.faults.read=url;
  assert.equal(await (await h.fire('fetch',{request})).text(),'current:'+url);
  h.setStale(url);
  await assert.rejects(h.fire('fetch',{request}),/different edition/);
  assert.ok(!h.stores.get(h.cacheName).has(url));
});
test('a full cache cannot strand concurrent imports or certify an incomplete chapter',async()=>{
  const h=harness(),url=h.normalize(initial[1]),request={url,mode:'cors',method:'GET'};
  const pack=()=>h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});
  await h.fire('install');h.stores.get(h.cacheName).delete(url);h.fetches.length=0;h.faults.write=url;
  const [a,b]=await Promise.all([h.fire('fetch',{request}),h.fire('fetch',{request}),pack()]);
  assert.equal(await a.text(),'current:'+url);assert.equal(await b.text(),'current:'+url);
  assert.equal(h.fetches.filter(f=>f.url===url).length,1);
  assert.ok(!h.stores.get(h.cacheName).has(url));
  assert.ok(h.messages.some(m=>m.type==='offline-error'));assert.equal(h.messages.at(-1).ready,false);
  h.faults.write=null;await pack();
  assert.equal(h.messages.at(-1).ready,true);assert.ok(h.stores.get(h.cacheName).has(url));
});

test('CACHE-01 install and activation fetch only the opening shell without forcing activation',async()=>{
  const h=harness();await h.fire('install');await h.fire('activate');
  assert.equal(h.fetches.length,initial.length);assert.equal(h.skipCalls(),0);
  assert.equal(h.stores.get(h.cacheName).has(h.normalize(groups[12][0])),false);
  await h.fire('message',{data:{type:'offline-status',chapter:1},source:h.client});
  assert.equal(h.messages.find(m=>m.type==='chapter-offline').ready,false);
  assert.equal(h.messages.some(m=>m.type==='offline-ready'),false);
});
test('CACHE-02 current chapter caching reports chapter-ready without claiming the full campaign',async()=>{
  const h=harness();await h.fire('install');
  await h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});
  const status=h.messages.at(-1);assert.equal(status.type,'chapter-offline');assert.equal(status.ready,true);assert.equal(status.chapter,1);
  assert.deepEqual(new Set(h.stores.get(h.cacheName).keys()),new Set([...initial,...groups[1],scenery,'./.imperium-packs/1/3d'].map(h.normalize)));
  assert.ok(h.stores.get(h.cacheName).has(h.normalize(scenery)));
  assert.equal(h.messages.some(m=>m.type==='offline-ready'),false);
});
test('CACHE-03 failed chapter fetch stays incomplete and a retry completes only that chapter',async()=>{
  const h=harness();await h.fire('install');h.setFail(groups[1][0]);
  await h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});
  assert.equal(h.messages.at(-1).ready,false);assert.ok(h.messages.some(m=>m.type==='offline-error'));
  h.setFail(null);await h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});
  assert.equal(h.messages.at(-1).ready,true);assert.equal(h.stores.get(h.cacheName).has(h.normalize(groups[12][0])),false);
});
test('CACHE-04 concurrent chapter and explicit whole-campaign requests share network fetches',async()=>{
  const h=harness();await h.fire('install');
  await Promise.all([h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client}),h.fire('message',{data:'cache-campaign',source:h.client})]);
  assert.deepEqual(new Set(h.stores.get(h.cacheName).keys()),new Set([...files,'./.imperium-packs/1/3d','./.imperium-packs/campaign'].map(h.normalize)));
  for(const path of files)assert.equal(h.fetches.filter(f=>f.url===h.normalize(path)).length,1,path);
  assert.ok(h.messages.some(m=>m.type==='offline-ready'));
});
test('CACHE-05 new revision ignores old artwork and reloads reused HTTP asset URLs',async()=>{
  const h=harness();await h.fire('install');await h.cache('sacramentum-124ccd1010ae').put(groups[12][0],new Response('OLD'));
  h.setHttpCopy(groups[12][0]);
  const request={method:'GET',url:h.normalize(groups[12][0]),mode:'cors'};
  const response=await h.fire('fetch',{request});assert.ok((await response.text()).startsWith('current:'));
  assert.deepEqual(h.fetches.slice(-2).map(f=>f.cache),['force-cache','reload']);
  await h.fire('fetch',{request});assert.equal(h.fetches.filter(f=>f.url===request.url).length,2);
});
test('CACHE-06 offline navigation and downloaded chapter assets survive server unavailability',async()=>{
  const h=harness();await h.fire('install');await h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});h.setOffline(true);
  const shell=await h.fire('fetch',{request:{method:'GET',url:base,mode:'navigate'}});
  assert.ok((await shell.text()).includes('index.html'));
  const art=await h.fire('fetch',{request:{method:'GET',url:h.normalize(groups[1][0]),mode:'cors'}});
  assert.ok((await art.text()).includes('first.webp'));
  await assert.rejects(h.fire('fetch',{request:{method:'GET',url:h.normalize(groups[12][0]),mode:'cors'}}));
});
test('CACHE-07 incomplete initial install fails and leaves the old edition untouched',async()=>{
  const h=harness();for(const name of ['sacramentum-124ccd1010ae','imperium-a5b7bb7578ba'])await h.cache(name).put('./index.html',new Response('old working shell'));
  h.setFail(initial[1]);await assert.rejects(h.fire('install'));
  for(const name of ['sacramentum-124ccd1010ae','imperium-a5b7bb7578ba'])assert.equal(await(await h.cache(name).match('./index.html')).text(),'old working shell');
  assert.equal(h.skipCalls(),0);
});

test('CACHE-08 Imperium activation cleans both obsolete brands while retaining its complete current cache and unrelated apps',async()=>{
  const h=harness();
  for(const name of ['sacramentum-124ccd1010ae','imperium-a5b7bb7578ba','another-game-v1','unrelated-imperium-notes'])await h.cache(name).put('./index.html',new Response(name));
  await h.fire('install');await h.fire('message',{data:'cache-campaign',source:h.client});
  assert.ok(h.stores.has('sacramentum-124ccd1010ae'),'Installation alone cannot retire the running old edition.');
  const current=[...h.stores.get(h.cacheName).keys()];await h.fire('activate');
  assert.ok(!h.stores.has('sacramentum-124ccd1010ae'));assert.ok(!h.stores.has('imperium-a5b7bb7578ba'));
  assert.deepEqual([...h.stores.get(h.cacheName).keys()],current);
  for(const name of ['another-game-v1','unrelated-imperium-notes'])assert.equal(await(await h.cache(name).match('./index.html')).text(),name);
  h.setOffline(true);const response=await h.fire('fetch',{request:{method:'GET',url:h.normalize(groups[12][0]),mode:'cors'}});
  assert.equal(await response.text(),'current:'+h.normalize(groups[12][0]));assert.equal(h.skipCalls(),0);
});
test('CACHE-09 a 3D player’s chapter leaves the 2D art out; the 2D view adds only that art to it',async()=>{
  const h=harness();await h.fire('install');
  await h.fire('message',{data:{type:'cache-chapter',chapter:1},source:h.client});
  assert.equal(h.messages.at(-1).ready,true);assert.equal(h.messages.at(-1).flat,false);
  assert.equal(h.stores.get(h.cacheName).has(h.normalize(flatGroups[1][0])),false,'A 3D player never downloads the 2D art');
  await h.fire('message',{data:{type:'offline-status',chapter:1,flat:true},source:h.client});
  const status=h.messages.at(-1);assert.equal(status.type,'chapter-offline');assert.equal(status.flat,true);
  assert.equal(status.ready,false,'The 2D view is not ready offline without its art');
  const before=h.fetches.length;
  await h.fire('message',{data:{type:'cache-chapter',chapter:1,flat:true},source:h.client});
  assert.equal(h.messages.at(-1).ready,true);assert.equal(h.messages.at(-1).flat,true);
  assert.deepEqual(h.fetches.slice(before).map(f=>f.url),flatGroups[1].map(h.normalize),'Only the 2D art is fetched; the 3D pack is reused');
  await h.fire('message',{data:{type:'cache-chapter',chapter:12,flat:true},source:h.client});
  assert.equal(h.messages.at(-1).ready,true,'A chapter without 2D art is ready for the 2D view with its pack alone');
});
test('CACHE-10 a cold 2D chapter stays usable offline while painted 3D waits for scenery',async()=>{
  const h=harness();await h.fire('install');
  const request=async(view,type='cache-chapter')=>{
    await h.fire('message',{data:{type,chapter:1,view,flat:view!=='3d'},source:h.client});
    const status=h.messages.at(-1);assert.equal(status.view,view);return status.ready;
  };
  assert.equal(await request('2d'),true);
  const store=h.stores.get(h.cacheName);
  assert.ok(store.has(h.normalize(groups[1][0]))&&store.has(h.normalize(flatGroups[1][0])));
  assert.ok(!store.has(h.normalize(scenery)));
  h.setOffline(true);
  assert.equal(await request('painted'),false);
  assert.ok(h.messages.some(m=>m.type==='offline-error'&&m.view==='painted'&&/2D view is ready/.test(m.message)));
  assert.equal(await request('3d','offline-status'),false);
  assert.equal(await request('2d','offline-status'),true);
  h.setOffline(false);
  const before=h.fetches.length;
  assert.equal(await request('painted'),true);
  assert.deepEqual(h.fetches.slice(before).map(f=>f.url),[h.normalize(scenery)]);
  h.setOffline(true);
  for(const view of ['2d','3d','painted'])assert.equal(await request(view),true);
});
test('CACHE-11 a cold painted chapter fetches both kinds of art and shares concurrent 2D requests',async()=>{
  const h=harness();await h.fire('install');
  await Promise.all(['2d','painted'].map(view=>h.fire('message',{data:{type:'cache-chapter',chapter:1,view,flat:true},source:h.client})));
  for(const view of ['2d','painted'])assert.ok(h.messages.some(m=>m.type==='chapter-offline'&&m.view===view&&m.ready));
  for(const path of [...groups[1],...flatGroups[1],scenery])assert.equal(h.fetches.filter(f=>f.url===h.normalize(path)).length,1,path);
});
test('CACHE-12 chapter readiness follows the exact view. A failed upgrade leaves the light pack playable',async()=>{
  const h=harness({...packs,1:{...packs[1],paint:[],light:[]}});await h.fire('install');
  const request=async(view,type='cache-chapter')=>{
    await h.fire('message',{data:{type,chapter:1,view,flat:view!=='3d'},source:h.client});
    return h.messages.at(-1);
  };
  const ready=await request('light');
  assert.ok(ready.ready);assert.equal(ready.total,initial.length+1);assert.equal(ready.revision,revision);
  assert.equal(h.fetches.length,initial.length+1);
  assert.ok(h.stores.get(h.cacheName).has(h.normalize(flatGroups[1][0])));
  h.setOffline(true);assert.ok(!(await request('2d')).ready);
  assert.ok(h.messages.some(m=>m.type==='offline-error'&&m.view==='2d'&&/lightweight/.test(m.message)));
  assert.equal((await request('light','offline-status')).ready,true);
  h.setOffline(false);
  const before=h.fetches.length;
  assert.equal((await request('2d')).ready,true);
  assert.deepEqual(h.fetches.slice(before).map(f=>f.url),groups[1].map(h.normalize));
  assert.equal((await request('painted','offline-status')).ready,false);
});
test('CACHE-13 painted figures skip tactical-only terrain. An older flat request still gets the combined pack',async()=>{
  const h=harness({...packs,1:{...packs[1],paint:[],light:[]}});await h.fire('install');
  const request=async data=>h.fire('message',{data:{type:'cache-chapter',chapter:1,flat:true,...data},source:h.client});
  await request({view:'painted'});
  const store=h.stores.get(h.cacheName);
  assert.ok(store.has(h.normalize(scenery)));assert.ok(!store.has(h.normalize(flatGroups[1][0])));
  assert.ok(h.messages.at(-1).ready);await request({});
  assert.ok(h.messages.at(-1).ready);assert.ok(h.messages.at(-1).flat);
  assert.ok(store.has(h.normalize(flatGroups[1][0])));
});

const previous='imperium:'+base+':012345abcdef';
const lightManifest={...packs,1:{...packs[1],paint:[],light:[]}};
const receipt=key=>'./.imperium-packs/'+key;
async function seed(h,paths,{name=previous,receipts=[],stale=[]}={}){
  const cache=h.cache(name);
  for(const path of paths)await cache.put(path,new Response((stale.includes(path)?'old:':'current:')+h.normalize(path)));
  for(const key of receipts)await cache.put(receipt(key),new Response('complete'));
}
test('CACHE-14 a light update reuses the correct files, rejects stale HTTP 200 and retries without touching the old revision',async()=>{
  const h=harness(lightManifest);
  const installed=[...initial,...flatGroups[1]];
  await seed(h,installed,{receipts:['1/light'],stale:[initial[1]]});
  h.setStale(initial[1]);
  await assert.rejects(h.fire('install'),/different edition/);
  assert.ok(h.stores.get(previous).has(h.normalize(receipt('1/light'))));
  assert.ok(!h.stores.has(h.cacheName),'A failed staged download releases the new cache');
  h.setStale(null);await h.fire('install');
  assert.deepEqual(h.fetches.map(f=>f.url),[initial[1],initial[1]].map(h.normalize));
  assert.ok(h.stores.has(previous),'Waiting for the playing edition to close');
  h.setOffline(true);await h.fire('activate');
  assert.ok(!h.stores.has(previous));
  assert.deepEqual(new Set(h.stores.get(h.cacheName).keys()),new Set([...installed,receipt('1/light')].map(h.normalize)));
  await h.fire('message',{source:h.client,data:{type:'offline-status',chapter:1,view:'light'}});
  assert.ok(h.messages.at(-1).ready);assert.equal(h.messages.at(-1).total,installed.length);
  assert.equal(h.skipCalls(),0);
});
test('CACHE-15 a previous full download carries missing files but a different scope cannot request downloads or be removed',async()=>{
  const h=harness(lightManifest),sibling='imperium:https://imperium.test/demo/:0123456789ab',old='imperium-112233445566';
  await seed(h,[...initial,...flatGroups[1]],{receipts:['1/light','1/3d/invalid','constructor/2d']});
  await seed(h,['https://imperium.test/demo/index.html'],{name:sibling,receipts:['campaign']});
  await seed(h,['https://imperium.test/demo/index.html'],{name:old});
  await h.fire('install');await h.fire('activate');
  assert.equal(h.fetches.length,0);assert.ok(h.stores.has(sibling));assert.ok(h.stores.has(old));
  const full=harness(lightManifest);
  await seed(full,files.filter(x=>x!==scenery),{receipts:['campaign']});
  await full.fire('install');assert.deepEqual(full.fetches.map(f=>f.url),[full.normalize(scenery)]);
  assert.ok(full.stores.get(full.cacheName).has(full.normalize(receipt('campaign'))));
  await full.fire('activate');full.setOffline(true);
  await full.fire('message',{data:'offline-status',source:full.client});assert.equal(full.messages.at(-1).type,'offline-ready');
});
test('CACHE-16 infer a legacy chapter from artwork. A shared legacy cache also belongs to a sibling deployment',async()=>{
  const h=harness(lightManifest),name='sacramentum-123456abcdef';
  await seed(h,[...initial,...groups[1],scenery,'https://imperium.test/other/index.html'],{name});
  await h.fire('install');await h.fire('activate');
  assert.equal(h.fetches.length,0);
  assert.ok(h.stores.get(h.cacheName).has(h.normalize(receipt('1/3d'))));
  assert.ok(!h.stores.get(h.cacheName).has(h.normalize(flatGroups[1][0])));
  assert.ok(h.stores.has(name));
});
test('CACHE-17 the old game can finish a new download after installation and close offline',async()=>{
  const h=harness(lightManifest);await seed(h,initial);
  await h.fire('install');
  await seed(h,[...groups[1],...flatGroups[1],scenery],{receipts:['1/light','1/3d']});
  h.setOffline(true);await h.fire('activate');
  assert.equal(h.fetches.length,0);
  for(const key of ['1/light','1/3d'])assert.ok(h.stores.get(h.cacheName).has(h.normalize(receipt(key))));
  assert.ok(!h.stores.has(previous));
});
test('CACHE-18 a late download with changed bytes cannot poison an offline activation',async()=>{
  const h=harness(lightManifest);await seed(h,initial);await h.fire('install');
  await seed(h,[...groups[1],scenery],{receipts:['1/3d'],stale:[scenery]});
  h.setOffline(true);await h.fire('activate');
  assert.ok(h.stores.has(previous));
  const store=h.stores.get(h.cacheName);
  assert.ok(store.has(h.normalize(groups[1][0])));assert.ok(!store.has(h.normalize(scenery)));assert.ok(!store.has(h.normalize(receipt('1/3d'))));
  h.setOffline(false);
  await h.fire('message',{data:{type:'cache-chapter',chapter:1,view:'3d'},source:h.client});
  assert.equal(h.messages.at(-1).ready,true);
  assert.equal(await store.get(h.normalize(scenery)).text(),'current:'+h.normalize(scenery));
});
test('CACHE-19 two requests joining a failed chapter both receive an error and can retry',async()=>{
  const h=harness();await h.fire('install');h.setFail(scenery);
  const data={type:'cache-chapter',chapter:1,view:'3d'},other=[];
  await Promise.all([h.fire('message',{data,source:h.client}),h.fire('message',{data,source:{postMessage:m=>other.push(m)}})]);
  for(const received of [h.messages,other]){
    assert.equal(received.filter(m=>m.type==='offline-error').length,1);
    assert.equal(received.at(-1).ready,false);
  }
  assert.ok(!h.stores.get(h.cacheName).has(h.normalize(receipt('1/3d'))));
  h.setFail(null);h.messages.length=0;
  await h.fire('message',{data,source:h.client});
  assert.equal(h.messages.filter(m=>m.ready).length,1);
  for(const chapter of ['constructor','__proto__','unknown'])await h.fire('message',{data:{...data,type:'offline-status',chapter},source:h.client});
});
