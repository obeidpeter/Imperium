// Demo, full game and test deployments can share a host.
const PREFIX='imperium:'+self.registration.scope+':';
const CACHE=PREFIX+'__REVISION__';
const INVENTORY=__ALL_FILES__;
const FILES=Object.keys(INVENTORY);
const INITIAL=__INITIAL_FILES__;
const CHAPTERS=__CHAPTER_FILES__;
// Each chapter's 2D art, added to its pack for the 2D view and painted figures.
const FLAT=__CHAPTER_FLAT_FILES__;
const absolute=path=>new URL(path,self.registration.scope).href;
const KNOWN=new Map(FILES.map(path=>[absolute(path),INVENTORY[path]]));
const inflight=new Map(),chapterDownloads=new Map();
let campaignDownload=null;

async function send(data,source){
  if(source)source.postMessage(data);
  else for(const client of await self.clients.matchAll({includeUncontrolled:true}))client.postMessage(data);
}
async function contents(cache){
  return new Set((await cache.keys()).map(request=>typeof request==='string'?absolute(request):request.url));
}
async function count(paths){
  const present=await contents(await caches.open(CACHE));
  return paths.filter(path=>present.has(absolute(path))).length;
}
async function report(source,progress=false){
  const completed=await count(FILES);
  if(progress&&completed===FILES.length)return;
  await send({type:completed===FILES.length?'offline-ready':'offline-progress',completed,loaded:completed,total:FILES.length,assets:completed,percent:Math.floor(completed*100/FILES.length),revision:'__REVISION__'},source);
  return completed;
}
// Older pages requested both the painted 3D and tactical art with flat:true.
const viewOf=data=>data.view??(data.flat?'legacy-flat':'3d');
function chapterFiles(chapter,view){
  const {shared,scenery,light,paint}=CHAPTERS[chapter];
  // Painted figures need action sheets and unit atlases. Terrain is sculpted.
  if(view==='painted'&&paint)return [...new Set([...INITIAL,...shared,...scenery,...paint])];
  if(view==='light')return [...new Set([...INITIAL,...(light??shared),...(FLAT[chapter]??[])])];
  return [...new Set([...INITIAL,...shared,...(view==='2d'?[]:scenery),...(view==='3d'?[]:FLAT[chapter]??[])])];
}
async function reportChapter(chapter,source,view,progress=false){
  if(!Object.hasOwn(CHAPTERS,chapter)||!VIEWS.includes(view))return;
  const required=chapterFiles(chapter,view),completed=await count(required);
  if(progress&&completed===required.length)return;
  await send({type:'chapter-offline',chapter:Number(chapter),view,flat:view!=='3d',ready:completed===required.length,completed,total:required.length,percent:Math.floor(completed*100/required.length),revision:'__REVISION__'},source);
}
async function matchesFile(response,url){
  if(!response?.ok||response.status!==200)return false;
  const bytes=await response.clone().arrayBuffer();
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===KNOWN.get(url);
}
// Never mix game logic, models or audio from different editions. Reuse a
// downloaded file only when it has exactly this build's expected bytes.
async function verified(url,previous=[]){
  for(const old of previous){
    if(!old.urls.has(url))continue;
    try{
      const response=await old.cache.match(url);
      if(await matchesFile(response,url))return response;
    }catch{} // A damaged old copy need not prevent a fresh download.
  }
  // Try the opening page's HTTP cache first. A failed read or an interrupted
  // transfer gets the same single fresh attempt as a stale copy.
  if(!previous.length)try{
    const hit=await fetch(new Request(url,{cache:'force-cache'}));
    if(await matchesFile(hit,url))return hit;
  }catch{}
  const response=await fetch(new Request(url,{cache:'reload'}));
  if(!await matchesFile(response,url))throw new Error('Asset unavailable or from a different edition');
  return response;
}
function cacheFile(cache,url,previous){
  if(!inflight.has(url))inflight.set(url,(async()=>{
    const response=await verified(url,previous);
    // A module import can join the chapter download. Keep its verified
    // response for the live page even if storage fills up during the write.
    const script=url.endsWith('.js')?response:null;
    try{await cache.put(url,script?response.clone():response);}
    catch(error){if(!script)throw error;return {script,error};}
    return {script};
  })().finally(()=>inflight.delete(url)));
  return inflight.get(url);
}
async function ensure(path,previous=[]){
  const url=absolute(path),cache=await caches.open(CACHE);
  if(await cache.match(url))return false;
  const {error}=await cacheFile(cache,url,previous);
  if(error)throw error; // Offline readiness requires a durable copy.
  return true;
}
// Mark only completed downloads. Receipts live in the edition cache, never
// in a save file, and are excluded from the file count shown to the player.
const RECEIPT=absolute('./.imperium-packs/');
const VIEWS=['light','2d','3d','painted','legacy-flat'];
function packFiles(key){
  if(key==='campaign')return FILES;
  const [chapter,view,...rest]=key.split('/');
  if(rest.length)return [];
  return Object.hasOwn(CHAPTERS,chapter)&&VIEWS.includes(view)?chapterFiles(chapter,view):[];
}
async function remember(key){
  const cache=await caches.open(CACHE);
  await cache.put(RECEIPT+key,new Response('complete'));
}
async function previousEditions(){
  const previous=[];
  for(const key of await caches.keys()){
    if(key===CACHE)continue;
    const legacy=/^(?:imperium|sacramentum)-[a-f0-9]{12}$/.test(key);
    if(!legacy&&!key.startsWith(PREFIX))continue;
    const cache=await caches.open(key),urls=await contents(cache);
    if(legacy&&!urls.has(absolute('./index.html')))continue;
    // A legacy cache could contain identical builds at two different paths.
    const shared=legacy&&[...urls].some(url=>url.endsWith('/index.html')&&!KNOWN.has(url));
    previous.push({key,cache,urls,legacy,shared});
  }
  return previous;
}
// Before receipts, an installed chapter can be recognised by its local
// artwork. Only the new recordings and code changed in the upgrade.
function legacyPacks(urls){
  const artwork=paths=>paths.filter(p=>p.startsWith('./assets/')&&!p.startsWith('./assets/audio/voice-')&&!INITIAL.includes(p));
  const complete=paths=>paths.length>0&&paths.every(p=>urls.has(absolute(p)));
  if(complete(artwork(FILES))&&urls.has(absolute('./showcase/index.html')))return ['campaign'];
  const packs=[];
  for(const chapter of Object.keys(CHAPTERS))for(const view of ['3d','2d','light']){
    if(complete(artwork(chapterFiles(chapter,view))))packs.push(chapter+'/'+view);
  }
  return packs;
}
async function carryPacks(previous,activating=false){
  const needed=new Set(activating?[]:INITIAL),packs=new Set();
  const present=activating?await contents(await caches.open(CACHE)):new Set();
  for(const {urls,legacy} of previous){
    const keys=legacy?legacyPacks(urls):[...urls].filter(u=>u.startsWith(RECEIPT)).map(u=>u.slice(RECEIPT.length));
    for(const key of keys){
      if(present.has(RECEIPT+key))continue;
      const paths=packFiles(key);
      if(!paths.length)continue;
      packs.add(key);
      for(const path of paths)needed.add(path);
    }
  }
  // Limit simultaneous response bodies, especially for model-heavy packs.
  // Reject installation as a whole if one new file cannot be fetched. The
  // browser keeps the active edition and its old offline chapters intact.
  const paths=[...needed];
  let complete=true;
  for(let i=0;i<paths.length;i+=8){
    const batch=await Promise.allSettled(paths.slice(i,i+8).map(p=>ensure(p,previous)));
    const failure=batch.find(r=>r.status==='rejected');
    if(failure){
      if(!activating)throw failure.reason;
      complete=false; // Still copy unchanged files when activation is offline.
    }
  }
  for(const key of packs){
    const paths=packFiles(key);
    if(complete||await count(paths)===paths.length)await remember(key);
  }
  return complete;
}
async function install(){
  const existing=(await caches.keys()).includes(CACHE);
  try{await carryPacks(await previousEditions());}
  catch(error){
    if(!existing)await caches.delete(CACHE);
    throw error;
  }
}
async function download(paths,{chapter,view,source}={}){
  try{
    let added=0;
    for(const path of paths){
      if(!await ensure(path))continue;
      // A cache-wide key scan per asset makes long packs quadratic. Report
      // the first fetch and periodic progress, then verify the final set.
      if(added++%16===0){
        if(chapter)await reportChapter(chapter,source,view,true);else await report(source,true);
      }
    }
    if(await count(paths)!==paths.length)throw new Error('Incomplete offline pack');
    await remember(chapter?chapter+'/'+view:'campaign');
  }catch{
    const message=chapter&&view!=='2d'&&view!=='light'&&await count(chapterFiles(chapter,'2d'))===chapterFiles(chapter,'2d').length
      ?'Some 3D artwork is unavailable. The 2D view is ready offline. Reconnect to finish downloading.'
      :chapter&&view!=='light'&&await count(chapterFiles(chapter,'light'))===chapterFiles(chapter,'light').length
      ?'The lightweight tactical view is available offline. Reconnect to finish downloading the models.'
      :'Some artwork is unavailable. Reconnect and try again. Saved progress stays on this device.';
    return {type:'offline-error',chapter:chapter||null,view,message};
  }
}

self.addEventListener('install',event=>event.waitUntil(install()));
// Waiting editions activate after old tabs close, never during an encounter.
// Remove obsolete editions under either brand; browser save stores are separate.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const previous=await previousEditions();
  // The open game may have finished another download while we were waiting.
  // Keep its cache if the server is unavailable for the last few changes.
  if(previous.length&&await carryPacks(previous,true).catch(()=>false)){
    for(const old of previous)if(!old.shared)await caches.delete(old.key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith((async()=>{
    const navigation=event.request.mode==='navigate';
    const page=navigation&&new URL(event.request.url).pathname.endsWith('/')?new URL('index.html',event.request.url).href:event.request.url;
    let cache;
    try{
      cache=await caches.open(CACHE);
      const hit=await cache.match(page);
      if(hit)return hit;
    }catch(error){
      if(KNOWN.has(page)&&page.endsWith('.js'))return verified(page);
      throw error;
    }
    // Known optional pages must load their own document before the campaign
    // fallback. Otherwise the cached title intercepts the first 3D-study visit.
    if(KNOWN.has(page)){
      try{
        const {script}=await cacheFile(cache,page);
        if(script)return script.clone();
        return await cache.match(page);
      }catch(error){if(!navigation)throw error;}
    }
    if(navigation){
      const shell=await cache.match('./index.html');if(shell)return shell;
    }
    return fetch(event.request);
  })());
});
self.addEventListener('message',event=>{
  const data=event.data;
  if(data==='offline-status'||data?.type==='offline-status')event.waitUntil((async()=>{await report(event.source);if(data.chapter)await reportChapter(data.chapter,event.source,viewOf(data));})());
  if(data?.type==='cache-chapter'&&Object.hasOwn(CHAPTERS,data.chapter)&&VIEWS.includes(viewOf(data))){
    const view=viewOf(data),key=`${data.chapter}:${view}`;
    if(!chapterDownloads.has(key))chapterDownloads.set(key,download(chapterFiles(data.chapter,view),{chapter:data.chapter,view,source:event.source}).finally(()=>chapterDownloads.delete(key)));
    event.waitUntil(chapterDownloads.get(key).then(async error=>{
      if(error)await send(error,event.source);
      await reportChapter(data.chapter,event.source,view);
    }));
  }
  // Only an explicit user request should send this message. No install/activate full warm.
  if(data==='cache-campaign'){
    if(!campaignDownload)campaignDownload=download(FILES).finally(()=>{campaignDownload=null;});
    event.waitUntil(campaignDownload.then(async error=>{
      if(error)await send(error,event.source);
      await report(event.source);
    }));
  }
});
