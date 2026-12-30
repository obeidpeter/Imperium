import {ITEMS} from '../data/items.js';
import {selectionOf,otherFor,itemSummary} from './inventory-views.js';
import {equipmentComparison} from './soldier-comparison.js';

// Focus is a preview only. It must not pick up a piece, dismiss a comparison,
// or rebuild the item under a pointer that is just starting a drag.
export function inspectPiece(state,key,panel){
  const selected=selectionOf(state,key,{other:otherFor(panel?.name,panel?.arg)});
  if(!selected?.id)return '';
  const item=ITEMS[selected.id],comparison=item.slot&&selected.from!=='worn'?equipmentComparison(state.soldier,selected.id):null;
  const rows=comparison?.rows??[],effects=rows.map(r=>r.label+' '+r.before+' → '+r.after);
  return [item.name,comparison?'Replaces '+comparison.replaced:selectionLabel(selected),...effects,
    !effects.length?itemSummary(selected.id):''].filter(Boolean).join(' · ');
}
function selectionLabel(sel){return sel.from==='worn'?'Equipped':'';}
export function bindKitInspection(modal,source){
  function focus(event){
    const button=event.target.closest?.('[data-cmd="kit-select"]');
    const box=modal.querySelector('[data-item-preview]');if(!box)return;
    if(!button||!button.matches(':focus-visible')){box.hidden=true;return;}
    const {state,panel}=source(),text=inspectPiece(state,button.dataset.id,panel);
    box.hidden=!text;box.textContent=text;
    box.dataset.edge=button.getBoundingClientRect().top<innerHeight*.5?'bottom':'top';
  }
  function inspect(open){
    const inv=modal.querySelector('.inventory');if(!inv)return false;
    const toggle=inv.querySelector('[data-cmd="inspect-kit"]');
    if(!toggle)return false;
    inv.toggleAttribute('data-inspecting',open);toggle.setAttribute('aria-expanded',String(open));
    const target=open?inv.querySelector('[data-cmd="close-inspection"]'):toggle;
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
    return true;
  }
  modal.addEventListener('focusin',focus);
  modal.addEventListener('pointerdown',()=>{const box=modal.querySelector('[data-item-preview]');if(box)box.hidden=true;});
  modal.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!modal.querySelector('.inventory[data-inspecting]'))return;
    event.preventDefault();event.stopPropagation();inspect(false);
  },true);
  return inspect;
}
