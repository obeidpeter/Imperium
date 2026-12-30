// All records are optional, private to this device and outside the game
// save. Never use up the chronicle's localStorage quota for practice.
import {deviceRecords} from './device-records.js';
import {asServed,beginChallenge,practiceRecord,parseChallenge,challengeScore} from '../core/practice.js';
import {commitEncounter} from '../core/game.js';
import {replayTo} from '../core/turning-points.js';
import {demoLastChapter} from './platform.js';

const LIMIT=500000;
function entries(text){
  if(text===null)return [];
  if(typeof text!=='string'||text.length>LIMIT)throw Error('The local practice library is unreadable.');
  const list=JSON.parse(text);
  if(!Array.isArray(list)||list.length>3||list.some(x=>!x||typeof x.origin!=='string'||typeof x.stamp!=='string'))
    throw Error('This practice record could not be opened.');
  return list;
}
export function practiceLibrary({records=deviceRecords('imperium.practice.v1',{storage:null}),load=()=>import('../data/practice-cards.js')}={}){
  let pending=null,work=Promise.resolve();
  const highs=new Map(),missing=new Map();
  function commit(s,{memoryOnly=false}={}){
    // The primary result always comes first. Make the reference local to
    // this specific run. Only the validated stamp enters history.
    let rec=null;
    if(!memoryOnly)try{rec=practiceRecord(s);}catch{/* older checkpoints can still commit */}
    const outcome=commitEncounter(s);
    if(outcome.ok&&rec){
      s.history.at(-1).served=rec.stamp;
      pending=rec;
    }
    return outcome;
  }
  function flush({memoryOnly=false}={}){
    const rec=pending;pending=null;
    if(!rec)return Promise.resolve(true);
    if(memoryOnly){missing.set(rec.id,rec.stamp);return Promise.resolve(false);}
    work=work.then(async()=>{
      try{
        await records.update('start:'+rec.id,previous=>{
          const list=[rec,...entries(previous).filter(other=>other.stamp!==rec.stamp)].slice(0,3);
          while(list.length>1&&JSON.stringify(list).length>LIMIT)list.pop();
          const text=JSON.stringify(list);
          if(text.length>LIMIT)throw Error('The starting camp is too large.');
          return text;
        });
        missing.delete(rec.id);return true;
      }catch{missing.set(rec.id,rec.stamp);return false;}
    });
    return work;
  }
  async function served(source,id){
    const h=source?.history?.find(row=>row.id===id);
    if(!h?.served)throw Error('Choose a recorded departure from this chronicle.');
    await work;
    let record;
    try{
      const [text]=await records.read(['start:'+id]);
      record=entries(text).find(r=>r.stamp===h.served);
    }catch{/* Local recordings are optional. Do not replace damaged data. */}
    if(!record&&missing.get(id)===h.served)throw Error('The original camp could not be saved. Choose free practice to use your current kit.');
    return asServed(source,id,record);
  }
  async function challenge(source,code){
    const spec=parseChallenge(code);
    if(spec.chapter>(demoLastChapter()??12))throw Error('This exercise is beyond the demo.');
    return beginChallenge(source,code,(await load()).PRACTICE_CARDS);
  }
  async function share(text){
    // A short versioned key from the list, never a snapshot or player name.
    const {code}=parseChallenge(text);
    try{await navigator.clipboard.writeText(code);return true;}catch{return false;}
  }
  async function score(s){
    const summary=challengeScore(s);
    if(!summary)return null;
    const read=value=>/^\d{1,4}$/.test(value)&&Number(value)<=1000?Number(value):0;
    let best=highs.get(summary.code)??0,local=true;
    try{
      const next=await records.update('best:'+summary.code,old=>String(Math.max(read(old),summary.points)));
      best=read(next);
    }catch{local=false;best=Math.max(best,summary.points);}
    highs.set(summary.code,best);
    return {...summary,best,local};
  }
  async function branch(s,value){
    const [index,order]=value.split('/').map(Number);
    return replayTo(s,index,order,{yieldTask:()=>new Promise(resolve=>setTimeout(resolve,0))});
  }
  return {commit,flush,served,challenge,share,score,branch};
}
