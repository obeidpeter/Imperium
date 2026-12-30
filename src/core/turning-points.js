// In-memory only. The portable save, retries and simulation receive no
// recording fields. Each window has its own full start, so dropping one
// cannot leave a later command depending on a missing earlier segment.
import * as G from './game.js';
import * as Chamber from './chamber.js';
import {TIME} from '../data/realtime-rules.js';
import {alive,clone} from './shared.js';
import {step,queueCommand,snapshotWorld,restoreWorld,worldHash} from './realtime/simulation.js';
import {deploy,soundTheAdvance} from './realtime/deployment.js';
import {turningPoint,drills} from './practice.js';

const windows=new WeakMap();
export const RECORD_LIMITS=Object.freeze({windows:4,ticks:100,orders:96,turns:6,commandBytes:4096,snapshotBytes:G.SAVE_LIMIT});
const eligible=s=>!!(s?.encounter&&Object.hasOwn(drills,s.encounter.id)&&!s.ironDiscipline&&!s.archiveReplay);
const live=s=>s?.encounter?.controls==='realtime';
// The board can undo a chain of moves within a turn. Those origins and
// their shared capability credit are deliberately absent from save codes.
// Keep them only on this in-memory recording, even across a window break.
function origins(s){
  return s.encounter.units.filter(u=>u.moveOrigin).map(u=>({
    id:u.id,position:{...u.moveOrigin},credit:{...u.moveOrigin.credit}
  }));
}
function withOrigins(s,list){
  for(const {id,position,credit} of list){
    const unit=s.encounter.units.find(u=>u.id===id);
    const start=Object.defineProperty({...position},'credit',{value:{...credit}});
    Object.defineProperty(unit,'moveOrigin',{value:start,writable:true,configurable:true});
  }
  return s;
}
const boardHash=s=>worldHash({state:s,origins:origins(s)});
function situation(s,w){
  const votes=G.voteCount(s);
  if(votes)return votes.for+' votes for · '+votes.majority+' needed';
  const friends=(w?.actors??s.encounter.units).filter(u=>['player','ally'].includes(u.side));
  return friends.filter(u=>w?u.alive&&!u.down:alive(u)).length+'/'+friends.length+' standing';
}
function take(s,w){
  const text=w?snapshotWorld(w):JSON.stringify(s);
  const undo=w?[]:origins(s);
  if(text.length+JSON.stringify(undo).length>RECORD_LIMITS.snapshotBytes)return null;
  const at=w?w.tick:s.encounter.turn;
  return {text,undo,context:situation(s,w),at,end:at,inputs:[],live:!!w,hash:null};
}
function tape(s){
  if(!eligible(s))return null;
  let tape=windows.get(s.encounter);
  if(!tape){tape=[];windows.set(s.encounter,tape);}
  return tape;
}
function rotate(t,s,w){
  const record=take(s,w);
  if(!record)return null;
  t.push(record);if(t.length>RECORD_LIMITS.windows)t.shift();
  return record;
}
function append(record,at,input){
  const raw=JSON.stringify(input);
  if(raw?.length<=RECORD_LIMITS.commandBytes)record.inputs.push({at,input:JSON.parse(raw)});
  else record.incomplete=true;
}
// Start before a command can replace a reservation. A view-only remount
// reuses the original world and tape. A resumed world starts a new window.
export function startFieldTape(s,w){
  const t=tape(s);if(!t||!live(s)||w.status!=='active')return null;
  if(t.at(-1)?.end!==w.tick)rotate(t,s,w);
  return {
    accepted(input){
      const r=t.at(-1);if(!r)return;
      append(r,w.tick,input);
      if(r.incomplete||r.inputs.length>=RECORD_LIMITS.orders){
        r.hash=worldHash(w);rotate(t,s,w);
      }
    },
    advanced(){
      const r=t.at(-1);if(!r)return;
      r.end=w.tick;
      if(w.status!=='active'||w.tick-r.at>=RECORD_LIMITS.ticks){
        r.hash=worldHash(w);
        if(w.status==='active')rotate(t,s,w);
      }
    }
  };
}
// Capture a turn just before its checked action. A refused command, an
// inspect and any pure preview leave the recording unchanged.
export function beforeOrder(s,input){
  if(!input||!eligible(s)||live(s)||s.encounter.status!=='active')return null;
  const t=tape(s),e=s.encounter;
  const open=t.at(-1),next=!open||open.hash||open.inputs.length>=RECORD_LIMITS.turns;
  const window=next?take(s,null):open;
  if(!window)return null;
  const at=e.turn;
  return ()=>{
    if(e!==s.encounter)return;
    if(next){t.push(window);if(t.length>RECORD_LIMITS.windows)t.shift();}
    append(window,at,input);window.end=e.turn;
    if(window.incomplete||e.status!=='active'||window.inputs.length===RECORD_LIMITS.turns)window.hash=boardHash(s);
  };
}
function replayOrder(s,c){
  switch(c.kind){
    case 'walk':return Chamber.walk(s,c.unitId,c.tile);
    case 'speak':return Chamber.speak(s,c.command);
    case 'yield':return Chamber.yieldFloor(s);
    case 'case':return G.presentCase(s,c.id);
    case 'policy':return G.tablePolicy(s,c.id,c.terms);
    case 'agreement':return G.negotiateAgreement(s,c.targetId,c.terms);
    case 'precedent':return G.invokePrecedent(s,c.id);
    case 'undo':return G.undoMove(s,c.unitId);
    case 'field':return G.fieldAction(s,c.id);
    case 'fieldwork':return G.invokeFieldwork(s,c.id);
  }
  return c.action==='endTurn'?G.endTurn(s):G.act(s,c);
}
const run=(w,c)=>c.kind==='place'?deploy(w,c):c.kind==='advance'?soundTheAdvance(w):queueCommand(w,c);
function describe(c,e){
  const input=c.command??c,label=input.action??input.payload?.ability??input.kind;
  const readable=word=>word?.replace?.(/([a-z])([A-Z])/g,'$1 $2').replaceAll('-',' ').toLowerCase();
  const name=id=>id==='hero'?'You':e.units.find(u=>u.id===id&&!u.hidden)?.name;
  const target=name(input.targetId??input.payload?.targetId);
  return [name(input.actorId??input.unitId),readable(label),target??readable(input.id)].filter(Boolean).join(' · ');
}
// Pick the start of any retained interval, or immediately before an
// individual order. Re-simulate up to the resolved end to verify the
// original path, then branch from an independent copy of the chosen point.
export function turningPoints(s){
  const t=windows.get(s?.encounter);
  if(!t||s.encounter.status==='active'||!eligible(s))return [];
  return t.flatMap((r,index)=>{
    if(!r.hash||r.incomplete)return [];
    const when=at=>r.live?(at/TIME.ticksPerSecond).toFixed(1)+' s':(s.encounter.kind==='contest'?'Hour ':'Turn ')+at;
    const span=when(r.at)+(r.at===r.end?'':' – '+when(r.end));
    const options=[{index,order:-1,label:span+' · '+r.context}];
    for(let i=0;i<r.inputs.length;i++){
      const item=r.inputs[i];
      if(!['setOptions','setWalk','stop'].includes(item.input.kind))
        options.push({index,order:i,label:when(item.at)+' · before '+describe(item.input,s.encounter)});
    }
    return options;
  });
}
export async function replayTo(s,index,order=-1,{yieldTask=()=>Promise.resolve()}={}){
  const r=windows.get(s?.encounter)?.[index];
  if(!r||!turningPoints(s).some(o=>o.index===index&&o.order===order))throw Error('That moment is unavailable. Retry is still available.');
  const w=r.live?restoreWorld(r.text):null,board=w?null:withOrigins(JSON.parse(r.text),r.undo);
  let branch=order===-1?r.text:null,undo=r.undo;
  async function advance(at){
    if(!w)return;
    if(at-r.at>RECORD_LIMITS.ticks||at<w.tick)throw Error('Unverified interval.');
    while(w.tick<at){
      const before=w.tick;step(w);if(w.tick<=before)throw Error('The replay ended early.');
      if(w.tick%10===0)await yieldTask();
    }
  }
  for(const [n,c] of r.inputs.entries()){
    await advance(c.at);
    if(order===n){branch=JSON.stringify(w??board);if(board)undo=origins(board);}
    if(!(w?run(w,c.input):replayOrder(board,c.input)).ok)throw Error('This order no longer matches the recording.');
  }
  await advance(r.end);
  if(!branch||(w?worldHash(w):boardHash(board))!==r.hash)throw Error('The recording changed. Your result is untouched.');
  const sandbox=turningPoint(s);
  if(w){
    const resumed=restoreWorld(branch);
    if(!G.saveRealtime(sandbox,resumed).ok)throw Error('The field could not be restored.');
    return sandbox;
  }
  const restored=withOrigins(G.deserialize(branch),undo);
  restored.archiveReplay=clone(sandbox.archiveReplay);restored.snapshot.archiveReplay=clone(sandbox.archiveReplay);
  return restored;
}
