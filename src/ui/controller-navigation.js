import {GAMEPAD_BUTTONS as B} from './gamepad.js';
import {revealFocus} from './field-controls.js';

// The field reads analogue motion. A dialog, a list or an explicit focus
// request owns the pad instead, even when a 3D renderer has stopped drawing.
// Latch the release when leaving, so holding A cannot also swing a sword.
const selectors='button, summary, input, select, textarea, a[href], [tabindex="0"]';
function usable(el){
  if(el.matches(':disabled,[aria-disabled="true"],[type="hidden"]')||el.closest('[hidden],[inert],.visually-hidden'))return false;
  // Closed details can still report a layout box for their descendants.
  // The first direct summary is the only part in the focus sequence.
  for(let parent=el.parentElement;parent;parent=parent.parentElement){
    if(parent.tagName==='DETAILS'&&!parent.open&&!parent.querySelector(':scope > summary')?.contains(el))return false;
  }
  return !!el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
}
const down=button=>button===true||!!button?.pressed||button?.value>.5;
export function nextIndex(length,current,step){
  if(!length)return -1;
  if(current<0)return step>0?0:length-1;
  return (current+step+length)%length;
}
function stepValue(el,direction){
  if(el?.tagName==='SELECT'){
    const choices=[...el.options].filter(o=>!o.disabled);
    if(!choices.length)return;
    el.value=choices[nextIndex(choices.length,choices.indexOf(el.selectedOptions[0]),direction)].value;
  }else if(el?.type==='range'||el?.type==='number'){
    if(direction===1)el.stepUp();else el.stepDown();
  }else return false;
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  return true;
}
const overlay='.rt-field .rt-order-review:not([hidden]),.rt-field .rt-command-list:not([hidden]),.rt-field .rt-talk:not([hidden]),.rt-field .rt-order-plan:not([hidden]),.rt-field [data-roster-open] #rt-roster,.rt-field [data-role="speechToggle"][aria-expanded="true"] + #rt-speeches';
// Keep keyboard navigation on the visible layer. The camera and the
// battlefield remain mounted behind these panels. Escape and each panel's
// own close button still use its normal return-to-opener logic.
export function fieldPanelKey(event){
  if(event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey)return;
  if(event.key!=='Tab'&&event.key!=='Escape')return;
  const panel=event.target?.closest?.(overlay);
  if(!panel||panel.id==='rt-speeches')return;
  if(event.key==='Escape'){
    const close=panel.querySelector('[data-close-roster],[data-close],[data-role="closeOrderReview"],[data-role="closeListButton"],[data-role="planCancel"]');
    if(!close||!usable(close))return;
    event.preventDefault();event.stopPropagation();close.click();
    return;
  }
  // Don't override ordinary traversal, including arrow-key radio groups.
  // Wrap at the edges, including a programmatically focused panel heading.
  const controls=[...panel.querySelectorAll(selectors)].filter(el=>
    el.tabIndex>=0&&(el.type!=='radio'||el.checked)&&usable(el));
  const target=panelTabTarget(controls,event.target,event.shiftKey);
  if(!target)return;
  event.preventDefault();revealFocus(target);
}
export function panelTabTarget(controls,current,back){
  if(!controls.length)return null;
  const index=controls.indexOf(current);
  if(index<0||index===(back?0:controls.length-1))return back?controls.at(-1):controls[0];
  return null;
}
let mounted=null;
export const menuOwnsPad=()=>mounted?.owns()??false;
export const wakeMenuPad=()=>mounted?.start();

export function bindControllerNavigation(doc,win){
  if(!win?.navigator?.getGamepads||typeof win.requestAnimationFrame!=='function')return null;
  let frame=0,prior=[],blocking=false,manual=false,lastRoot=null;
  const pad=()=>{try{return Array.from(win.navigator.getGamepads()??[]).find(p=>p&&p.connected!==false);}catch{return null;}};
  function panel(){
    const dialog=doc.querySelector('dialog[open]');if(dialog)return dialog;
    const field=doc.querySelector('.rt-field');
    if(!field||field.closest('.realtime-frame[data-outcome]:not([data-outcome="active"],[data-outcome="walking"])'))return doc.querySelector('#app');
    // The camp strip and the two page panels live outside the field renderer.
    // Once a panel opens, keep the D-pad and A inside it until it closes.
    const page=field.closest('main');
    if(page?.dataset.overlay==='services')return page.querySelector('#camp-services');
    if(page?.dataset.overlay==='records')return page.querySelector('.chamber-records');
    // No scene is listening for input while a field is unavailable.
    if(field.hasAttribute('data-failed'))return page??field;
    return doc.querySelector(overlay)??(manual?(page??field):null);
  }
  function exit(root){
    if(root.id==='rt-speeches'){root.previousElementSibling.click();return;}
    const disclosure=doc.activeElement?.closest?.('details[open]');
    if(disclosure&&root.contains(disclosure)){disclosure.open=false;disclosure.querySelector('summary')?.focus();return;}
    const closePage=root.querySelector('[data-close-page]');
    if(closePage&&usable(closePage)){closePage.click();return;}
    const back=['.inventory[data-inspecting] [data-cmd="close-inspection"]','[data-role="planCancel"]','[data-role="closeListButton"]','[data-role="closeOrderReview"]','[data-close-roster]','[data-cmd="close-modal"]','[data-cmd="scene-skip"]','[data-close]']
      .map(selector=>root.querySelector(selector)).find(el=>el&&usable(el));
    if(back){back.click();return;}
    manual=false;doc.querySelector('#rt-board')?.focus({preventScroll:true});
  }
  function poll(){
    frame=0;const device=pad();
    if(!device){prior=[];blocking=false;manual=false;delete doc.documentElement.dataset.padFocus;return;}
    if(!doc.hidden&&doc.hasFocus()){
      const now=Array.from({length:16},(_,i)=>down(device.buttons?.[i]));
      const edge=i=>now[i]&&!prior[i];
      if(now[B.LB]&&edge(B.DPAD_UP)&&!manual){manual=true;blocking=true;}
      const root=panel(),active=doc.activeElement;
      if(!root)manual=false;
      if(root&&now.some(Boolean)){
        blocking=true;
        if(now.some((v,i)=>v&&!prior[i])){
          doc.documentElement.dataset.padFocus='true';
          const controls=[...root.querySelectorAll(selectors)].filter(usable);
          const step=edge(B.DPAD_DOWN)||edge(B.DPAD_RIGHT)?1:edge(B.DPAD_UP)||edge(B.DPAD_LEFT)?-1:0;
          if(edge(B.B)||edge(B.MENU))exit(root);
          else if(step){
            if(!(edge(B.DPAD_RIGHT)||edge(B.DPAD_LEFT))||!root.contains(active)||!stepValue(active,step)){
              let index=controls.indexOf(active);
              for(let i=0;i<controls.length;i++){
                index=nextIndex(controls.length,index,step);
                const next=controls[index];next.focus({preventScroll:true});
                if(doc.activeElement!==next)continue;
                next.scrollIntoView({block:'nearest',inline:'nearest'});break;
              }
            }
          }else if(edge(B.A)){
            if(controls.includes(active))active.click();
            else controls[0]?.focus();
          }else if(edge(B.X)){
            const link=root.querySelector('[data-role="listButton"],[data-cmd="saves"]');
            if(link&&usable(link))link.click();
          }
        }
      }
      if(!now.some(Boolean))blocking=false;
      prior=now;lastRoot=root;
    }
    frame=win.requestAnimationFrame(poll);
  }
  function start(){if(!frame)frame=win.requestAnimationFrame(poll);}
  const clear=()=>{manual=false;delete doc.documentElement.dataset.padFocus;};
  win.addEventListener('gamepadconnected',start);doc.addEventListener('pointerdown',clear,true);doc.addEventListener('keydown',clear,true);
  mounted={start,owns:()=>!!(frame&&(blocking||lastRoot||panel())),dispose(){
    if(frame)win.cancelAnimationFrame(frame);frame=0;mounted=null;
    win.removeEventListener('gamepadconnected',start);doc.removeEventListener('pointerdown',clear,true);doc.removeEventListener('keydown',clear,true);
  }};
  if(pad())start();return mounted;
}
