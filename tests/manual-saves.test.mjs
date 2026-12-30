import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/core/game.js';
import {step,worldHash} from '../src/core/realtime/simulation.js';
import {createManualSaves,SLOT_IDS,writeSlot} from '../src/ui/save-slots.js';
import {reviewCode} from '../src/ui/storage.js';
import {checkedLocalUpdate,deviceRecords} from '../src/ui/device-records.js';

const legacy='imperium.slots',prefix=legacy+'.v2.';
function memory(){
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)};
}
const make=storage=>createManualSaves({storage,indexedDB:null});
const chronicle=(seed=275)=>G.newGame('Aurelius Marcellus',seed,{featureEdition:35,progression:true});
function original(state=chronicle(),ids=SLOT_IDS){
  const temp=memory(),entries={};
  for(const id of ids){
    writeSlot(id,state,{name:'Old '+id,summary:'Ch I'},temp);
    const record=JSON.parse(temp.getItem(prefix+id));delete record.version;
    entries[id]=record;
  }
  return JSON.stringify(entries);
}

test('all six slots migrate separately without changing an original byte, reappearing after deletion or overwriting newer records',async()=>{
  const storage=memory(),s=chronicle(),text=original(s);
  storage.setItem(legacy,text);
  const store=make(storage),rows=await store.list();
  assert.equal(storage.getItem(legacy),text);
  for(const [i,id] of SLOT_IDS.entries()){
    assert.ok(storage.getItem(prefix+id));assert.equal(rows[i].name,'Old '+id);
    assert.equal(G.serialize(await store.read(id)),G.serialize(s));
    assert.equal((await store.export(id)).text,G.serialize(s));
  }
  await store.remove('1',rows[1].revision);
  await store.write('2',chronicle(281),{name:'New'},rows[2].revision);
  const fresh=make(storage),again=await fresh.list();
  assert.ok(again[1].empty);assert.equal(again[2].name,'New');
  assert.equal(storage.getItem(legacy),text);
  assert.throws(()=>fresh.discardOriginal('stale'),/changed/);
  fresh.discardOriginal(text);assert.equal(storage.getItem(legacy),null);
  assert.equal(G.serialize(await make(storage).read('5')),G.serialize(s));
});

test('a broken collection and a read failure cannot be mistaken for an empty library',async()=>{
  const storage=memory(),store=make(storage),text=original().slice(0,-1);
  storage.setItem(legacy,text);
  await assert.rejects(store.write('3',chronicle()),/cannot be read/);
  assert.equal(store.original(),text);assert.equal(storage.getItem(prefix+'3'),null);
  store.discardOriginal(text);
  await store.write('2',chronicle());
  storage.setItem(legacy,text);
  await assert.rejects(store.write('3',chronicle()),/changed/);
  const [intact]=await store.recover();assert.equal(intact.id,'2');
  assert.equal((await store.export('2',intact.revision)).text,G.serialize(chronicle()));
  const broken=make({...storage,getItem(){throw new Error('read blocked');}});
  await assert.rejects(broken.write('quick',chronicle()),/read blocked/);
  assert.equal(storage.getItem(prefix+'quick'),null);
});

test('interrupted migration is recoverable per slot, verifies commits and retries without double writing',async()=>{
  const storage=memory(),text=original(),local=deviceRecords(legacy+'.v2',{storage,indexedDB:null});
  storage.setItem(legacy,text);let stop=true;
  const store=createManualSaves({storage,records:{...local,update(id,fn){
    if(stop&&id==='2')throw new Error('interrupted');
    return local.update(id,fn);
  }}});
  await assert.rejects(store.list(),/interrupted/);
  assert.equal(storage.getItem(legacy),text);
  assert.throws(()=>store.discardOriginal(text),/changed/);
  const intact=await store.recover();assert.equal(intact.length,6);
  assert.equal((await store.export('5',intact[5].revision)).text,G.serialize(chronicle()));
  stop=false;assert.equal((await store.list()).length,6);
  const faulty=createManualSaves({storage,records:{...local,read:async()=>['wrong']}});
  await assert.rejects(faulty.list(),/changed/);
  assert.equal(storage.getItem(legacy),text);
});

test('a damaged entry stays exportable and blocks quick save but does not block intact neighbours',async()=>{
  const storage=memory(),store=make(storage),bad={payload:'truncated',checksum:'bad'};
  storage.setItem(legacy,JSON.stringify({...JSON.parse(original()),quick:bad}));
  const [quick,one]=await store.list();
  assert.ok(quick.damaged);
  await assert.rejects(store.read('quick'),/damaged/);
  await assert.rejects(store.write('quick',chronicle()),/damaged/);
  assert.deepEqual(await store.export('quick'),{text:JSON.stringify(bad),recovery:true});
  await store.write('1',chronicle(300),{},one.revision);
  assert.equal(G.serialize(await store.read('1')),G.serialize(chronicle(300)));
  assert.equal(storage.getItem(prefix+'quick'),JSON.stringify(bad));
});

test('replacing or deleting a stale slot is refused, including a write to a previously empty slot',async()=>{
  const storage=memory(),a=make(storage),b=make(storage);
  const first=await a.list();
  await b.write('1',chronicle());
  await assert.rejects(a.write('1',chronicle(300),{},first[1].revision),/changed/);
  const old=(await a.list())[1];
  await b.write('1',chronicle(301));
  await assert.rejects(a.remove('1',old.revision),/changed/);
  await assert.rejects(a.read('1',old.revision),/changed/);
  assert.equal(G.serialize(await b.read('1')),G.serialize(chronicle(301)));
});

test('quota exhaustion drops only the optional picture and preserves the old slot if even the payload cannot fit',async()=>{
  const storage=memory(),store=make(storage),put=storage.setItem;
  let full=false;
  storage.setItem=(key,value)=>{
    if(key===prefix+'1'&&(full||value.includes('data:image')))throw new DOMException('full','QuotaExceededError');
    put(key,value);
  };
  assert.deepEqual(await store.write('1',chronicle(),{thumbnail:'data:image/jpeg;base64,YQ=='}),{thumbnail:false});
  full=true;
  await assert.rejects(store.write('1',chronicle(300)),/No room/);
  assert.equal(G.serialize(await store.read('1')),G.serialize(chronicle()));
});

test('an unavailable IndexedDB library is never replaced by an empty local fallback',async()=>{
  const storage=memory();storage.setItem(prefix+'backend','idb');
  await assert.rejects(make(storage).write('1',chronicle()),/unavailable/);
  assert.equal(storage.getItem(prefix+'1'),null);assert.equal(storage.getItem(prefix+'backend'),'idb');
});

test('a quit mid-fight resumes exactly and earlier rule versions are reported before import without replacing the exported original',async()=>{
  const storage=memory(),s=chronicle();
  G.choose(s,G.getChapter(s).decision.options[0].id);
  assert.ok(G.startEncounter(s,{controls:'realtime'}).ok);
  const w=G.realtimeWorld(s);
  for(let i=0;i<80;i++)step(w);
  assert.ok(G.saveRealtime(s,w).ok);
  await make(storage).write('1',s);
  const current=await make(storage).review('1');
  assert.equal(current.restarted,false);assert.equal(worldHash(G.realtimeWorld(current.state)),worldHash(w));
  s.encounter.realtime.world.version=5;s.encounter.realtime.resume.version=5;
  const payload=JSON.stringify(s);
  let h=2166136261;
  for(let i=0;i<payload.length;i++)h=Math.imul(h^payload.charCodeAt(i),16777619);
  storage.setItem(legacy,JSON.stringify({2:{name:'Earlier fight',payload,checksum:(h>>>0).toString(16)}}));
  const store=make(storage),old=await store.review('2'),file=await store.export('2');
  assert.equal(old.restarted,true);assert.equal(G.realtimeWorld(old.state).tick,0);
  assert.equal(file.text,payload);assert.equal((await reviewCode(file.text)).restarted,true);
});

// A controlled renderer view makes delayed localStorage notifications
// deterministic. Each renderer has its own map but sees the same cache.
function sharedRevisions(){
  const entries=new Map();
  const cache={
    async match(key){return entries.has(key)?new Response(entries.get(key)):undefined;},
    async put(key,res){entries.set(key,await res.text());},
    async delete(key){return entries.delete(key);}
  };
  const cacheStorage={open:async()=>cache};
  return {cache,entries,update:(storage,edit,key='slot')=>checkedLocalUpdate(storage,key,edit,{cacheStorage})};
}
test('a delayed renderer cannot overwrite, delete or resurrect a newer local slot even inside the lock',async()=>{
  const {update,entries}=sharedRevisions(),a=memory(),b=memory();
  await update(a,()=> 'The original');
  b.setItem('slot','The original');
  await update(a,()=> 'A different save');
  let edited=false;
  for(const value of ['Another save',null]){
    await assert.rejects(update(b,()=>{edited=true;return value;}),/slot changed/);
  }
  assert.equal(edited,false);
  assert.equal(a.getItem('slot'),'A different save');
  assert.equal(b.getItem('slot'),'The original');
  b.setItem('slot',a.getItem('slot'));
  await update(b,()=>null);
  await assert.rejects(update(a,()=> 'Resurrected'),/slot changed/);
  assert.equal(entries.size,1);
  a.removeItem('slot');
  await update(a,()=> 'Replacement');
  assert.equal(a.getItem('slot'),'Replacement');
  assert.match([...entries.values()][0],/^\{"revision":"[a-f0-9]{64}","source":"local"\}$/);
});
test('a full local store rolls back its reservation so the smaller save can retry',async()=>{
  const {update,entries}=sharedRevisions(),store=memory(),set=store.setItem;
  store.setItem=(key,text)=>{if(text.length>12)throw new DOMException('Full','QuotaExceededError');set(key,text);};
  await assert.rejects(update(store,()=> 'too many bytes'),{name:'QuotaExceededError'});
  assert.equal(entries.size,0);
  await update(store,()=> 'Old copy');
  const before=[...entries];
  await assert.rejects(update(store,()=> 'a save with an optional picture'),{name:'QuotaExceededError'});
  assert.equal(store.getItem('slot'),'Old copy');
  assert.deepEqual([...entries],before);
  await update(store,()=> 'Just a save');
  assert.equal(store.getItem('slot'),'Just a save');
});
test('failed metadata I/O leaves intact local bytes and can never be mistaken for an empty slot',async()=>{
  const {update,cache}=sharedRevisions(),store=memory();
  await update(store,()=> 'Old copy');
  const fail=async()=>{throw Error('Storage unavailable');};
  cache.put=fail;
  await assert.rejects(update(store,()=> 'Replacement'),/unavailable/);
  cache.match=fail;
  await assert.rejects(update(store,()=>null),/unavailable/);
  assert.equal(store.getItem('slot'),'Old copy');
});
test('a storage change during reservation aborts the write and preserves the newly arrived bytes',async()=>{
  const {update,cache}=sharedRevisions(),store=memory(),put=cache.put;
  cache.put=async(...args)=>{await put(...args);store.setItem('slot','Arrived while waiting');};
  await assert.rejects(update(store,()=> 'Obsolete'),/slot changed/);
  assert.equal(store.getItem('slot'),'Arrived while waiting');
});
test('damaged or interrupted revision metadata prevents further replacement without deleting the original',async()=>{
  const {update,entries}=sharedRevisions(),store=memory();
  await update(store,()=> 'Intact');
  const key=[...entries.keys()][0];
  for(const value of ['{','null','{}','{"revision":"-","source":"unknown"}']){
    entries.set(key,value);
    await assert.rejects(update(store,()=> 'Replacement'),/unavailable/);
    assert.equal(store.getItem('slot'),'Intact');
  }
  // An interruption between a successful reservation and setItem leaves
  // a valid digest of different bytes. Preserve the readable copy.
  entries.set(key,JSON.stringify({revision:'0'.repeat(64),source:'local'}));
  await assert.rejects(update(store,()=>null),/slot changed/);
  assert.equal(store.getItem('slot'),'Intact');
});
