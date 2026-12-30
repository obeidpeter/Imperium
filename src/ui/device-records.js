// Individual device-only records. An update reads the old value and writes the
// new one in one transaction. A request's success is not the commit signal.
export function deviceStorage(name){
  try{return globalThis[name];}catch{return null;}
}
const unavailable=()=>new Error('Device storage is unavailable. Export a save code and try again.');
const changed=()=>new Error('That slot changed. Reopen Saves to review the latest version.');

// A Web Lock orders writers, but a second renderer may still see a snapshot
// from *before* the previous lock holder's localStorage update. Keep one small
// independent revision per key. A cache match is origin-wide, and never makes
// a network request. No save, name, or thumbnail is stored in this cache.
const nativeStorage=storage=>typeof Storage!=='undefined'&&storage instanceof Storage;
const revisionCache='imperium-save-revisions-v1';
const revisionKey=key=>'https://imperium.invalid/save-revisions/'+encodeURIComponent(key);
const revisionRecord=(tag,source='local')=>new Response(JSON.stringify({revision:tag,source}));
async function revision(value){
  if(value==null)return '-';
  const bytes=new TextEncoder().encode(value);
  const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
// Publish an IDB commit even when the local mirror cannot fit. Another tab
// without access to IDB must never base a write on that obsolete mirror.
export async function mirrorCommittedSave(storage,key,raw){
  if(!storage)return;
  try{storage.setItem(key,raw);}
  finally{
    if(nativeStorage(storage)){
      const caches=deviceStorage('caches');
      if(caches){
        const cache=await caches.open(revisionCache);
        await cache.put(revisionKey(key),revisionRecord(await revision(raw),'idb'));
      }
    }
  }
}
// A renderer can receive the storage event just after acquiring the lock.
// Only an exact match permits a write. Expiry only stops waiting for it.
function refresh(storage,key,raw){
  if(!nativeStorage(storage)||storage.getItem(key)!==raw)return;
  return new Promise(resolve=>{
    function end(){
      clearTimeout(timer);
      globalThis.removeEventListener('storage',change);
      resolve();
    }
    function change(event){if(event.storageArea===storage&&event.key===key)end();}
    const timer=setTimeout(end,500);
    globalThis.addEventListener('storage',change);
  });
}
async function readHead(response){
  if(!response)return;
  const head=await response.json();
  if(!['idb','local'].includes(head?.source)||!(head.revision==='-'||/^[0-9a-f]{64}$/.test(head.revision)))throw unavailable();
  return head;
}
async function checkedSnapshot(storage,key,head,stale){
  let raw=storage.getItem(key);
  if(head&&await revision(raw)!==head.revision){
    await refresh(storage,key,raw);
    raw=storage.getItem(key);
    if(await revision(raw)!==head.revision)throw stale();
  }
  return raw;
}
// When a fallback tab wrote last, even an IndexedDB writer has to see
// those bytes before opening its transaction. An IDB-only profile can
// still use its transactional store without Web Locks or Cache Storage.
export async function checkFallbackSave(storage,key,stale){
  if(!nativeStorage(storage))return;
  const caches=deviceStorage('caches');
  if(!caches)return;
  let response;
  try{response=await caches.match(revisionKey(key),{cacheName:revisionCache});}
  catch{return;} // No fallback can write through a blocked Cache API.
  const head=await readHead(response);
  if(head?.source==='local')await checkedSnapshot(storage,key,head,stale);
}
// Call only inside the existing Web Lock. Injected single-process storage
// adapters do not have separate renderer snapshots.
export async function checkedLocalUpdate(storage,key,edit,{stale=changed,blocked=unavailable,
  cacheStorage=nativeStorage(storage)?deviceStorage('caches'):undefined}={}){
  if(!storage)throw blocked();
  if(cacheStorage===undefined&&!nativeStorage(storage))return localRecords('',storage).update(key,edit);
  const url=revisionKey(key);
  let cache,head;
  try{
    cache=await cacheStorage.open(revisionCache);
    head=await readHead(await cache.match(url));
  }catch{throw blocked();}
  const raw=await checkedSnapshot(storage,key,head,stale);
  const value=edit(raw);
  if(value===undefined||value===raw)return raw;
  // Reserve the new revision first. If the metadata store is full or
  // unavailable the old save is still intact. Recheck after the async work.
  try{
    const next=await revision(value);
    await cache.put(url,revisionRecord(next));
  }catch{throw blocked();}
  try{
    if(storage.getItem(key)!==raw)throw stale();
    if(value===null)storage.removeItem(key);else storage.setItem(key,value);
    return value;
  }catch(error){
    if(head)await cache.put(url,revisionRecord(head.revision,head.source));else await cache.delete(url);
    throw error;
  }
}
export function localRecords(prefix,storage){
  return {
    read(keys){
      if(!storage)throw unavailable();
      return keys.map(k=>storage.getItem(prefix+k));
    },
    update(key,edit){
      if(!storage)throw unavailable();
      const name=prefix+key,current=storage.getItem(name),value=edit(current);
      if(value===undefined)return current;
      if(value===null)storage.removeItem(name);else storage.setItem(name,value);
      return value;
    }
  };
}

export function deviceRecords(name,{storage=deviceStorage('localStorage'),indexedDB=deviceStorage('indexedDB')}={}){
  const marker=name+'.backend',local=localRecords(name+'.',storage);
  let opening;
  function database(){
    if(!indexedDB)return null;
    return new Promise(resolve=>{
      let finished=false;
      const failed=()=>{finished=true;resolve(null);};
      try{
        const request=indexedDB.open(name,1);
        request.onupgradeneeded=()=>request.result.createObjectStore('records');
        request.onblocked=request.onerror=failed;
        request.onsuccess=()=>{
          const db=request.result;
          if(finished){db.close();return;}
          finished=true;
          db.onversionchange=()=>{db.close();opening=null;};
          resolve(db);
        };
      }catch{failed();}
    });
  }
  // On the first launch two tabs may disagree about IDB availability.
  // Choose the library once, under the same lock as fallback writes.
  // Distinguish an existing but temporarily inaccessible DB from a new one.
  async function choose(locked){
    const native=nativeStorage(storage);
    let previous=storage?.getItem(marker),cache;
    if(locked){
      try{cache=await deviceStorage('caches')?.open(revisionCache);}catch{}
      if(cache){
        const record=await cache.match(revisionKey(marker));
        if(record){
          const chosen=await record.text();
          if(!['local','idb'].includes(chosen)||(previous&&chosen!==previous))throw unavailable();
          previous=chosen;
        }
      }
    }
    if(previous==='local')return null;
    const db=await database();
    if(db){
      try{storage?.setItem(marker,'idb');}catch{/* A full mirror need not block IDB. */}
      try{await cache?.put(revisionKey(marker),new Response('idb'));}catch{}
      return db;
    }
    if(previous||!storage||(native&&!cache))throw unavailable();
    try{
      await cache?.put(revisionKey(marker),new Response('local'));
      storage.setItem(marker,'local');
    }catch{throw unavailable();}
    return null;
  }
  function open(){
    if(opening)return opening;
    const locks=nativeStorage(storage)&&deviceStorage('navigator')?.locks;
    const start=async()=>{
      if(!locks?.request)return choose(false);
      let entered=false;
      try{return await locks.request(name,()=>{entered=true;return choose(true);});}
      catch(error){if(entered)throw error;return choose(false);}
    };
    opening=start().catch(e=>{opening=null;throw e;});
    return opening;
  }
  async function transact(keys,edit){
    const db=await open();
    if(!db){
      if(!edit)return local.read(keys);
      const locks=deviceStorage('navigator')?.locks;
      if(!locks?.request&&nativeStorage(storage))throw unavailable();
      const write=()=>checkedLocalUpdate(storage,name+'.'+keys[0],edit);
      return locks?.request?locks.request(name,write):write();
    }
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('records',edit?'readwrite':'readonly'),table=tx.objectStore('records'),values=[];
      let failure;
      tx.onabort=()=>reject(failure||tx.error||unavailable());
      tx.oncomplete=()=>resolve(edit?values[0]:values);
      keys.forEach((key,i)=>{
        const r=table.get(key);
        r.onsuccess=()=>{
          values[i]=r.result??null;
          if(!edit)return;
          try{
            const next=edit(values[i]);
            if(next===undefined)return;
            if(next===null)table.delete(key);else table.put(next,key);
            values[i]=next;
          }catch(error){failure=error;tx.abort();}
        };
      });
    });
  }
  return {read:keys=>transact(keys),update:(key,edit)=>transact([key],edit)};
}
