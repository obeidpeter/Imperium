import {revealFocus,setExpanded,write} from './field-controls.js';
import {squadCardStatus} from './realtime-assistance.js';
import {ABILITIES} from '../data/realtime-rules.js';

// The short rail and expanded roster have a single selection. A command
// changes only through the existing standard, portrait or order controls.
export function selectionSummary(world,selection,ability){
  const squads=(world.squads??[]).filter(s=>s.side!=='enemy');
  const party=[world.heroId,...world.party].map(id=>world.actors.find(a=>a.id===id)).filter(Boolean);
  const squad=squads.find(s=>s.id===selection.at(-1)),actor=party.find(a=>a.id===world.controlled);
  const urgent=squads.filter(s=>s.strength>0&&(s.broken||s.morale<=40));
  const total=party.length+squads.length;
  if(squad)return {total,name:squad.name+(selection.length>1?' +'+(selection.length-1):''),
    number:squads.indexOf(squad)+1,order:squadCardStatus(world,squad),warning:urgent.length};
  if(!actor)return {total,name:'Company',number:'',order:'Select a soldier',warning:urgent.length};
  const queued=world.queue?.findLast(c=>c.actorId===actor.id&&c.kind!=='order');
  const status=actor.down?'Down':queued?(ABILITIES[queued.kind]?.name??queued.kind)+' queued':
    actor.action?.kind??actor.order?.kind??ABILITIES[ability]?.name??'Ready';
  return {total,name:actor.name,number:'',order:`${actor.hp}/${actor.maxHp} HP · ${status}`,warning:urgent.length};
}

export function fieldRoster(root,dom){
  const button=dom.rosterButton;
  if(!root||!button)return null;
  const dock=dom.roster,bar=button.closest('.rt-hud');
  const focusUnit=()=>revealFocus(dock.querySelector('button.selected:not([disabled])')??
    dock.querySelector('button.controlled:not([disabled])')??dock.querySelector('button:not([disabled])'));
  const show=(open,focus=false)=>{
    bar.toggleAttribute('data-roster-open',open);
    setExpanded(button,open);
    if(!focus)return;
    if(!open){button.focus({preventScroll:true});return;}
    // A soldier remains controlled while a squad is selected. Prefer that
    // squad, even if the soldier's portrait comes first in the document.
    focusUnit();
  };
  // The compact drawer becomes an inline roster on a wide field. Watch
  // the actual toggle, so the CSS remains the only layout breakpoint.
  // Hiding a focused button can move focus to body before this callback.
  const doc=button.ownerDocument,Resize=doc.defaultView?.ResizeObserver;
  let compact,last;
  function remember(event){
    last=button===event.target||dock.contains(event.target)?event.target:null;
  }
  const layout=Resize&&new Resize(()=>{
    if(!bar.getClientRects().length)return;
    const next=!!button.getClientRects().length;
    if(next===compact)return;
    compact=next;
    if(!compact&&bar.hasAttribute('data-roster-open'))show(false);
    if(!last?.isConnected||last.getClientRects().length||doc.activeElement!==last&&doc.activeElement!==doc.body)return;
    if(compact)revealFocus(button);
    else focusUnit();
  });
  layout?.observe(button);
  root.addEventListener('focusin',remember);
  function clicked(event){
    if(button.contains(event.target)){
      const opening=!bar.hasAttribute('data-roster-open');
      show(opening,!event.detail);
    }else if(dock.contains(event.target)){
      if(event.target.closest('[data-close-roster]'))show(false,true);
      else if(event.target.closest('button')&&!event.shiftKey)show(false);
    }else show(false);
  }
  function keys(event){
    if(event.key!=='Escape'||!bar.hasAttribute('data-roster-open'))return;
    event.preventDefault();event.stopPropagation();show(false,true);
  }
  root.addEventListener('click',clicked);root.addEventListener('keydown',keys,true);
  let previous='';
  return {
    update(world,selected,ability){
      const s=selectionSummary(world,selected,ability);
      const key=[s.total,s.name,s.number,s.order,s.warning].join('|');if(key===previous)return;
      previous=key;
      write(dom.rosterNumber,s.number?'#'+s.number:'');
      write(dom.rosterName,s.name);write(dom.rosterOrder,s.order);
      write(dom.rosterTotal,`Roster ${s.total}${s.warning?' · !'+s.warning:''}`);
      bar.toggleAttribute('data-unit-warning',!!s.warning);
      button.title=`${s.name} · ${s.order}. Roster · ${s.total} units.${s.warning?' '+s.warning+' need rallying.':''}`;
      button.setAttribute('aria-label',button.title);
    },
    close:()=>show(false),
    dispose(){
      layout?.disconnect();root.removeEventListener('focusin',remember);
      root.removeEventListener('click',clicked);root.removeEventListener('keydown',keys,true);
    }
  };
}

// The direct buttons change with the formation but retain their original
// key numbers. The complete card is always available at one more press.
export function quickOrders(buttons,{horse=false,shaken=false}={}){
  const chosen=horse?['hold','charge','feigned_retreat']:['hold',shaken?'restore':'line','shield-wall'];
  return {primary:buttons.filter(b=>chosen.includes(b.kind)),more:buttons.filter(b=>!chosen.includes(b.kind))};
}
