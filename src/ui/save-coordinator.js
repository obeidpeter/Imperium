import {commitReplacement,createSessionGate} from './session-gate.js';

// One owner for save revisions and conflicts. A write acknowledges the
// revision it started with even if the player resumed while storage waited.
export function createSaveCoordinator({saveLocal,onBusyChange,update,report=()=>{},publish,validate=()=>{},show=()=>{},now=()=>new Date().toISOString()}){
  const gate=createSessionGate({onBusyChange});
  const status={saving:false,memoryOnly:false,lastSaved:'',saveProblem:'',saveConflict:false};
  let revision='',generation=0,writing=null;
  const change=values=>{Object.assign(status,values);update?.({...status});};
  function reset(state,{warning='',memoryOnly=false,initial=false}={}){
    generation++;
    revision=state&&!memoryOnly&&!warning?JSON.stringify(state):'';
    change({saving:false,memoryOnly,saveConflict:false,saveProblem:warning,lastSaved:initial||memoryOnly||warning?'':now()});
  }
  function external(){
    if(status.memoryOnly)return false;
    generation++;
    change({saveConflict:true,lastSaved:'',saveProblem:'The chronicle changed in another tab. Load the latest save to continue here, or export this tab’s progress.'});
    return true;
  }
  function failed(error){
    change({lastSaved:'',saveProblem:status.saveConflict?status.saveProblem:error.message,saveConflict:status.saveConflict||error.code==='SAVE_CONFLICT'});
    return {ok:false,error};
  }
  function dirty(state){
    return !!state&&!state.archiveReplay&&(status.memoryOnly||!!status.saveProblem||JSON.stringify(state)!==revision);
  }
  // Pause, resume, page hide and edits to queued orders can happen while
  // the storage lock is held elsewhere. Only refresh a write that already
  // owns this exact career. No world, callback or future write is queued.
  function refreshCheckpoint(state){
    if(!writing||writing.state!==state||writing.ticket!==generation||state.archiveReplay)return false;
    writing.refresh=true;return true;
  }
  async function persist(state,{retryMemory=false}={}){
    if(!state||state.archiveReplay||status.memoryOnly&&!retryMemory)return {ok:true,skipped:true};
    if(status.saveConflict)return {ok:false,error:Object.assign(new Error(status.saveProblem),{code:'SAVE_CONFLICT'})};
    const ticket=generation,operation={state,ticket,refresh:false};
    writing=operation;
    change({saving:true});show(true);
    try{
      let captured=JSON.stringify(state),savedAt;
      while(true){
        operation.refresh=false;
        savedAt=await saveLocal(state);
        if(generation!==ticket)return {ok:false,superseded:true};
        revision=captured;
        if(!operation.refresh)break;
        // The game supplied a newer snapshot. Collapse multiple changes
        // and duplicate visibility/pagehide notifications into one write.
        captured=JSON.stringify(state);
        if(captured===revision)break;
      }
      change({lastSaved:savedAt,memoryOnly:false,saveProblem:'',saveConflict:false});
      report(state);return {ok:true};
    }catch(error){return generation===ticket?failed(error):{ok:false,superseded:true};}
    finally{writing=null;change({saving:false});show(false,status.lastSaved);}
  }
  async function replace({load,save,prepare}){
    if(gate.busy)return {ok:false,busy:true};
    return gate.run(async()=>{
      change({saving:true});let warning='';
      try{
        await commitReplacement({load:async()=>{
          const candidate=await load();validate(candidate);
          if(candidate?.archiveReplay)throw Error('Practice cannot replace the chronicle.');
          return candidate;
        },save,publish:(candidate,problem)=>{
          warning=problem;reset(candidate,{warning});prepare?.();
          publish(candidate);report(candidate);
        }});
        return {ok:true,warning};
      }catch(error){
        if(error.code==='PAST_DEMO')return {ok:false,error};
        return failed(error);
      }finally{change({saving:false});}
    });
  }
  return {gate,persist,replace,reset,external,dirty,refreshCheckpoint,read:()=>({...status})};
}
