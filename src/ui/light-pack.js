import {heroPortrait} from './art.js';
import {esc} from './view-helpers.js';

export const lightPack=settings=>settings?.battleView==='2d'&&settings.lightPack===true;
export const packView=(settings,failed=false)=>lightPack(settings)?'light':
  failed||settings.battleView==='2d'?'2d':settings.figureStyle==='painted'?'painted':'3d';
export function chooseView(settings,value){
  if(!['light','2d','3d'].includes(value))return false;
  settings.battleView=value==='light'?'2d':value;settings.lightPack=value==='light';return true;
}
// The rank portrait is in chapterAssets. Neither its image nor the drop
// target in the inventory implies a live rendering of the current equipment.
export function stillPortrait(rank='Tiro',{recruit=false}={}){
  return '<div class="kit-portrait"><img src="'+heroPortrait(rank)+'" width="400" height="400" alt="'+esc(rank)+' rank portrait"></div>'+
    '<figcaption>Rank portrait · lightweight view. '+(recruit?'Your appearance choices are saved.':'See equipped items under Equipment.')+'</figcaption>'+
    (recruit?'':'<button type="button" data-cmd="download-models">Download 3D inspection</button>');
}

// Finish downloading the requested pack before giving up an offline-safe
// view. An old worker, a different chapter and an unrelated view cannot
// collectively certify the new pack. The caller also rechecks navigation.
export function ensureView({worker,messages,chapter,view,onProgress,timeout=120000}){
  return new Promise(resolve=>{
    let timer;
    function finish(result){
      clearTimeout(timer);messages.removeEventListener('message',listen);resolve(result);
    }
    function listen({data,source}){
      if(source!==worker||data?.chapter!==chapter||data.view!==view)return;
      if(data.type==='offline-error')return finish(false);
      if(data.type!=='chapter-offline')return;
      if(data.ready)return finish(true);
      onProgress?.(data.percent);
    }
    messages.addEventListener('message',listen);
    timer=setTimeout(()=>finish(false),timeout);
    try{worker.postMessage({type:'cache-chapter',chapter,view,flat:view!=='3d'});}catch{finish(false);}
  });
}
