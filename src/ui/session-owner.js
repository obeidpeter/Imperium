// The title, practice and Frontier may outlive a particular renderer.
// Only the primary chronicle can be exported or resumed from the title.
import {startSkirmish} from './skirmish-session.js';

export function createSessionOwner(publish=()=>{}){
  let primary=null,practice=null,skirmish=null,screen='title';
  const state=()=>practice??primary;
  function send(){
    publish({screen,state:state(),skirmish});
  }
  function replace(candidate,next='game'){
    if(candidate?.archiveReplay)throw new Error('Practice is separate from the chronicle.');
    primary=candidate;practice=null;skirmish=null;screen=candidate?next:'title';
    send();
  }
  function enterPractice(sandbox){
    if(!primary||!sandbox?.archiveReplay||sandbox===primary||skirmish)return false;
    practice=sandbox;screen='game';send();return true;
  }
  function exitPractice(){
    if(!practice||skirmish)return false;
    practice=null;screen='game';send();return true;
  }
  function deploy(config,field,seed){
    skirmish=startSkirmish(config,{screen,field,previous:skirmish,seed});
    screen='skirmish';send();
  }
  function leaveFrontier(){
    if(!skirmish)return null;
    const origin=skirmish.origin;
    screen=origin.screen;skirmish=null;send();
    return origin.field;
  }
  return {replace,enterPractice,exitPractice,deploy,leaveFrontier,
    home:()=>replace(primary,'title'),resume:()=>replace(primary),
    active:()=>skirmish??state(),chronicle:()=>primary};
}
