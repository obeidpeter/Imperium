import {createSkirmishWorld} from '../core/realtime/skirmish.js';

// Hold the original scene across retries and theatre changes. A skirmish has
// its own playable state and never becomes the chronicle passed to storage.
export function startSkirmish(config,{screen,field,previous=null,seed}){
  const {world,encounter}=createSkirmishWorld({...config,seed});
  const origin=previous?.origin??{screen,field:retainField(field)};
  return {id:`${encounter.id}:${(previous?.attempt??0)+1}`,attempt:(previous?.attempt??0)+1,origin,
    chapter:encounter.chapter,phase:'encounter',difficulty:world.difficulty,encounter,world};
}

export function retainField(field){
  const runtime=field?.runtime;
  if(!runtime)return null;
  return {kind:field.kind,key:field.key,world:runtime.world,paused:runtime.pausedByPlayer,talking:runtime.chamber?.talking??null};
}
