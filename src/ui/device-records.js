// Individual device-only records. An update reads the old value and writes the
// new one in one transaction. A request's success is not the commit signal.
export function deviceStorage(name){
  try{return globalThis[name];}catch{return null;}
}
const unavailable=()=>new Error('Device storage is unavailable. Export a save code and try again.');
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
  function open(){
    if(opening)return opening;
    const previous=storage?.getItem(marker);
    // Never replace an existing library with an apparently empty fallback.
    if(previous==='local')return null;
    opening=new Promise((resolve,reject)=>{
      let finished=false;
      const failed=()=>{
        if(finished)return;
        finished=true;
        if(previous==='idb'||!storage){reject(unavailable());return;}
        try{storage.setItem(marker,'local');resolve(null);}catch{reject(unavailable());}
      };
      try{
        if(!indexedDB){failed();return;}
        const request=indexedDB.open(name,1);
        request.onupgradeneeded=()=>request.result.createObjectStore('records');
        request.onblocked=request.onerror=failed;
        request.onsuccess=()=>{
          const db=request.result;
          if(finished){db.close();return;}
          finished=true;
          db.onversionchange=()=>{db.close();opening=null;};
          try{storage?.setItem(marker,'idb');}catch{/* Full localStorage need not block IndexedDB. */}
          resolve(db);
        };
      }catch{failed();}
    }).catch(e=>{opening=null;throw e;});
    return opening;
  }
  async function transact(keys,edit){
    const db=await open();
    if(!db){
      if(!edit)return local.read(keys);
      const locks=deviceStorage('navigator')?.locks;
      const write=async()=>local.update(keys[0],edit);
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
