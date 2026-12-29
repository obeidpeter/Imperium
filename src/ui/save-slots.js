import {serialize,deserializeReport,SAVE_LIMIT} from '../core/game.js';
import {deviceRecords,deviceStorage,localRecords} from './device-records.js';

const LEGACY='imperium.slots',LIBRARY=LEGACY+'.v2',DELETED='{"version":2,"deleted":true}';
export const SLOT_IDS=Object.freeze(['quick','1','2','3','4','5']);
const checksum=text=>{let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};
const picture=value=>typeof value==='string'&&value.length<120000&&/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(value)?value:null;
const check=id=>{if(!SLOT_IDS.includes(id))throw new Error('Unknown save slot.');};
const stale=()=>new Error('That slot changed. Reopen Saves to review the latest version.');
const damaged=()=>new Error('That save is damaged or incompatible. Download the original before deleting the slot.');
const full=()=>new Error('No room for this save. Export a save code or remove an unwanted slot.');
const parse=text=>{try{return JSON.parse(text);}catch{return null;}};
const token=raw=>raw==null?'':checksum(raw);
function fromLegacy(storage){
  if(!storage)throw new Error('The original save store is unavailable. Check device storage access and try again.');
  const original=storage.getItem(LEGACY)??null;
  const entries=original===null?{}:parse(original);
  if(!entries||typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).some(id=>!SLOT_IDS.includes(id))){
    throw new Error('The old save collection cannot be read. Download the original in Saves. It has not been overwritten.');
  }
  return entries;
}
function pack(state,{name='',summary='',thumbnail=null}={}){
  const payload=serialize(state);
  if(payload.length>SAVE_LIMIT)throw new Error('This chronicle exceeds the portable save limit.');
  return {version:2,name:String(name).slice(0,60),summary:String(summary).slice(0,120),savedAt:new Date().toISOString(),
    thumbnail:picture(thumbnail),payload,checksum:checksum(payload)};
}
function entry(raw){
  if(raw===null||raw===DELETED)return null;
  const value=parse(raw);
  if(!value||![undefined,2].includes(value.version)||typeof value.payload!=='string'||checksum(value.payload)!==value.checksum)throw damaged();
  return value;
}
function review(raw){
  const value=entry(raw);
  if(!value)throw new Error('That save is empty.');
  try{return deserializeReport(value.payload);}catch{throw damaged();}
}
function row(id,raw){
  const revision=token(raw);
  try{
    const e=entry(raw);
    if(!e)return {id,revision,empty:true};
    return {id,revision,name:String(e.name??'').slice(0,60),summary:String(e.summary??'').slice(0,120),
      savedAt:e.savedAt,thumbnail:picture(e.thumbnail)};
  }catch{return {id,revision,damaged:true,name:'Unreadable save',summary:'Download the original before removing it.'};}
}
function replace(raw,candidate,expected){
  if(expected!==undefined&&token(raw)!==expected)throw stale();
  if(entry(raw))review(raw); // A valid checksum alone does not establish compatibility.
  return JSON.stringify(candidate);
}
const outOfRoom=e=>['QuotaExceededError','NS_ERROR_DOM_QUOTA_REACHED'].includes(e?.name);

// The old container stays byte-for-byte intact. A deleted slot gets a small
// tombstone so that a retained legacy copy cannot resurrect it on reload.
export function createManualSaves({storage=deviceStorage('localStorage'),indexedDB=deviceStorage('indexedDB'),
  records=deviceRecords(LIBRARY,{storage,indexedDB})}={}){
  let migration,source,verified=false;
  const original=()=>storage?.getItem(LEGACY)??null;
  async function migrate(){
    const old=fromLegacy(storage);
    for(const id of SLOT_IDS){
      if(!Object.hasOwn(old,id))continue;
      const raw=JSON.stringify(old[id]);
      // Invalid entries are copied verbatim for recovery. A malformed
      // collection, by contrast, is never treated as a set of empty slots.
      const copy=await records.update(id,prior=>prior===null?raw:undefined);
      const [saved]=await records.read([id]);
      if(copy!==saved)throw stale();
    }
    if(original()!==source)throw stale();
    verified=true;
  }
  function ready(){
    const current=original();
    if(migration&&current!==source)throw new Error('The original collection changed. Download it before reopening the game.');
    source=current;
    return migration??=migrate().catch(e=>{migration=null;verified=false;throw e;});
  }
  // A previous copy or quota error must not lock the player out of
  // exporting their intact saves. Recovery never writes either store.
  async function recovery(keys){
    let old={},values;
    try{old=fromLegacy(storage);}catch{/* An unreadable collection remains available in full. */}
    try{values=await records.read(keys);}catch(error){
      if(!keys.some(id=>Object.hasOwn(old,id)))throw error;
      values=[];
    }
    return keys.map((id,i)=>values[i]??(Object.hasOwn(old,id)?JSON.stringify(old[id]):null));
  }
  async function raw(id,expected){
    check(id);
    let value;
    try{await ready();[value]=await records.read([id]);}
    catch(error){
      if(expected===undefined)throw error;
      [value]=await recovery([id]);
    }
    if(expected!==undefined&&token(value)!==expected)throw stale();
    return value;
  }
  return {
    original,
    canRetire(){
      if(verified&&source===original())return true;
      // A structurally broken container can only be recovered as a whole.
      try{fromLegacy(storage);return false;}catch{return original()!==null;}
    },
    discardOriginal(text){
      if(text===null||text!==original()||!this.canRetire())throw stale();
      storage.removeItem(LEGACY);migration=null;verified=false;
    },
    async recover(){
      const values=await recovery(SLOT_IDS);
      return SLOT_IDS.map((id,i)=>row(id,values[i])).filter(s=>!s.empty);
    },
    async list(){
      await ready();
      const values=await records.read(SLOT_IDS);
      return SLOT_IDS.map((id,i)=>row(id,values[i]));
    },
    async write(id,state,options,expected){
      check(id);
      const value=pack(state,options); // Capture the exact click before any I/O.
      await ready();
      const commit=()=>records.update(id,old=>replace(old,value,expected));
      try{await commit();}catch(e){
        if(!outOfRoom(e))throw e;
        if(!value.thumbnail)throw full();
        value.thumbnail=null;
        try{await commit();}catch(error){throw outOfRoom(error)?full():error;}
      }
      return {thumbnail:!!value.thumbnail};
    },
    async review(id,expected){return review(await raw(id,expected));},
    async read(id,expected){return review(await raw(id,expected)).state;},
    async export(id,expected){
      const value=await raw(id,expected);
      if(value===null||value===DELETED)throw stale();
      // Always export the original, even if loading upgrades an old fight.
      try{return {text:entry(value).payload,recovery:false};}
      catch{return {text:value,recovery:true};}
    },
    async remove(id,expected){
      check(id);await ready();
      await records.update(id,old=>{
        if(old===null||expected!==token(old))throw stale();
        return Object.hasOwn(fromLegacy(storage),id)?DELETED:null;
      });
    }
  };
}

// Synchronous local adapter for existing offline tools and storage tests.
// Like the browser fallback it writes one versioned key per slot.
function localSlot(storage,id){
  check(id);
  const old=fromLegacy(storage);
  return localRecords(LIBRARY+'.',storage).read([id])[0]??(Object.hasOwn(old,id)?JSON.stringify(old[id]):null);
}
export function listSlots(storage=globalThis.localStorage){return SLOT_IDS.map(id=>row(id,localSlot(storage,id)));}
export function writeSlot(id,state,options={},storage=globalThis.localStorage){
  const raw=localSlot(storage,id),candidate=pack(state,options);
  const put=()=>localRecords(LIBRARY+'.',storage).update(id,()=>replace(raw,candidate));
  try{put();}catch(e){if(!outOfRoom(e))throw e;candidate.thumbnail=null;put();}
}
export function readSlot(id,storage=globalThis.localStorage){return review(localSlot(storage,id)).state;}
export function clearSlots(storage=globalThis.localStorage){
  fromLegacy(storage);
  for(const id of SLOT_IDS)storage.removeItem(LIBRARY+'.'+id);
  storage.removeItem(LEGACY);
}
