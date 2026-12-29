// Own the page route, overlays and restoration of focus. Keep renderers,
// battle state and transitions between chronicles out of the navigator.
const SECTIONS={records:'.chamber-records',services:'#camp-services'};
export function createScreenNavigation({app,document,window}){
  let current='',pendingScroll=false,resultKey='',overlay='',returnTo='';
  function reset(){
    current='';resultKey='';overlay='';returnTo='';
  }
  function prepare({screen,state,session,world,camp}){
    const chapter=state?.chapter,phase=state?.phase,encounter=state?.encounter;
    const name=screen==='skirmish'?'skirmish':screen==='title'?'title':
      phase==='encounter'?'battle':phase==='promotion'?'promotion':phase==='epilogue'?'ending':camp?'realtimeCamp':'camp';
    const key=[screen,screen==='skirmish'?session?.id:'',chapter,phase,encounter?.id||state?.encounterIndex].join(':');
    const changed=current!==key;
    if(changed){overlay='';returnTo='';current=key;pendingScroll=true;resultKey='';}
    if(!world||overlay==='records'&&encounter?.status!=='active')overlay='';
    const root=document.documentElement.dataset;
    root.phase=screen==='title'?'title':session?.phase||'camp';
    root.kind=session?.encounter?.kind||'';
    root.stage=session?.phase==='epilogue'||(session?.chapter===12&&session?.phase==='promotion')?'imperial':'service';
    root.world=world?'full':'';
    const panels=changed?[]:[...app.querySelectorAll('details[id][open]')].map(n=>n.id);
    const activeId=document.activeElement?.id;
    if(changed)app.replaceChildren();
    return {name,activeId,panels,changed};
  }
  function restore({panels}){
    const frame=app.querySelector('main.realtime-frame,main.realtime-camp');
    if(frame){if(overlay)frame.dataset.overlay=overlay;else delete frame.dataset.overlay;}
    frame?.querySelector?.('#march-menu')?.setAttribute('aria-expanded',String(overlay==='services'));
    frame?.querySelector?.('#members-menu')?.setAttribute('aria-expanded',String(overlay==='records'));
    for(const id of panels){const panel=document.getElementById(id);if(panel)panel.open=true;}
  }
  function scroll(){
    if(pendingScroll){window.scrollTo({top:0,behavior:'instant'});pendingScroll=false;}
  }
  function focus(activeId,encounter){
    const result=document.querySelector('.rt-result h2');
    const key=result?encounter?.id+':'+encounter?.status:'';
    if(result&&resultKey!==key){
      resultKey=key;result.focus({preventScroll:true});
      if(document.documentElement.dataset.world!=='full')result.closest('.rt-result').scrollIntoView({block:'start',behavior:'instant'});
    }else if(activeId&&(!document.activeElement||document.activeElement===document.body)){
      document.getElementById(activeId)?.focus({preventScroll:true});
    }
    if(!result)resultKey='';
  }
  function toggle(name,source){
    if(overlay===name){overlay='';return;}
    returnTo=['march-menu','members-menu'].includes(source?.id)?source.id:'';
    overlay=Object.hasOwn(SECTIONS,name)?name:'';
  }
  function focusOverlay(canvas){
    const shown=overlay?app.querySelector('main[data-overlay="'+overlay+'"] '+SECTIONS[overlay]):null;
    for(const b of app.querySelectorAll('[data-cmd="page-overlay"]:not([data-close-page])'))b.setAttribute('aria-expanded',String(b.dataset.id===overlay));
    const trigger=returnTo?document.getElementById(returnTo):null;
    if(shown){shown.tabIndex=-1;if(trigger)shown.scrollTop=0;}
    else returnTo='';
    (shown??trigger??canvas)?.focus({preventScroll:true});
  }
  return {reset,prepare,restore,scroll,focus,toggle,focusOverlay,
    get overlay(){return overlay;},
    set overlay(name){returnTo='';overlay=Object.hasOwn(SECTIONS,name)?name:'';},
    contains:el=>!!overlay&&!!el?.closest?.(SECTIONS[overlay])};
}
