import {manualSaveProblem} from '../core/game.js';
import {esc} from './view-helpers.js';
import {createManualSaves} from './save-slots.js';

function slotCard(s,summary,problem,backedUp,recovery){
  const id=s.id,label=id==='quick'?'Quick save':s.empty?'Slot '+id:s.name||'Slot '+id;
  const detail=s.empty?'Empty':s.damaged?s.summary:[s.summary,s.savedAt&&new Date(s.savedAt).toLocaleString()].filter(Boolean).join(' · ');
  const button=(action,text,disabled=false)=>`<button data-cmd="slot-${action}" data-id="${id}" aria-label="${text} · ${esc(label)}"${disabled?' disabled':''}>${text}</button>`;
  return `<li class="save-slot">${s.thumbnail?`<img src="${esc(s.thumbnail)}" width="160" height="90" alt="">`:
    `<span class="save-slot-blank" aria-hidden="true">${id==='quick'?'F2':id}</span>`}<div><strong>${esc(label)}</strong>
    <small>${esc(detail)}</small>${id!=='quick'&&!s.damaged?`<label class="visually-hidden" for="slot-name-${id}">Name for slot ${id}</label>
    <input id="slot-name-${id}" maxlength="60" value="${esc(s.empty?summary:s.name)}">`:''}</div>
    <div class="save-slot-actions">${button('save','Save here',problem||s.damaged)}${button('load','Load',s.empty||s.damaged)}
    ${s.empty?'':button('export',s.damaged?'Download original':'Export')+button('delete','Delete',recovery||s.damaged&&!backedUp)}</div></li>`;
}
const transfer=`<details class="soldier-details"><summary>Move a save between devices</summary>
  <p>Copy a code or paste the contents of an exported slot. Import checks the code before replacing your campaign.</p>
  <div class="panel-actions"><button data-cmd="export">Export save code</button><button data-cmd="restore">Import save code</button></div></details>`;

// Only the open Saves dialog owns its pending read or confirmation. A slow
// response must never reopen a panel or replace a different campaign.
export function manualSaves({modal,showModal,getState,summary,capture,load,download,toast,fileWarning,desktop,store=createManualSaves()}){
  let rows=[],generation=0,pending=null,saving=false,downloaded=null,loaded=null;
  const copies=new Map();
  const open=()=>modal.open&&modal.dataset.panel==='saves';
  const saveFile=(text,name)=>download(new Blob([text],{type:'text/plain'}),name);
  const alert=error=>toast(error.message,{problem:true});
  async function show(){
    const ticket=++generation,state=getState();
    pending=null;
    if(!open())showModal('Saves','<p role="status">Reading saves…</p>');
    let issue='',original=null,next=[];
    try{original=store.original();next=await store.list();}catch(error){
      issue=error.message;
      try{next=await store.recover();}catch{/* Keep the first actionable error. */}
    }
    if(ticket!==generation||!open()||state!==getState())return;
    rows=next;
    const problem=manualSaveProblem(state),warning=fileWarning();
    showModal('Saves',`<p class="panel-note">${esc(problem||'Save your place or continue an earlier game.')}
      ${state?.ironDiscipline?' <button class="text-link" data-cmd="end-iron">Turn off Iron discipline (it cannot be turned on again)</button>':''}</p>
      ${warning?`<p role="alert">${esc(warning)} <button data-cmd="retry-file-save">Retry file save</button></p>`:''}
      ${issue?`<p role="alert">${esc(issue)}</p><button data-cmd="saves">Try again</button>`:''}
      ${original===null?'':`<details id="original-collection"${issue?' open':''}><summary>Original save collection</summary>
      <p>The old collection is still here. Download a copy before removing it. Load a copied save first to verify it.</p>
      <button data-cmd="slot-original">Download collection</button>
      ${downloaded===original&&store.canRetire()&&(loaded===original||issue||rows.every(s=>s.empty||s.damaged))?'<button data-cmd="slot-retire">Remove old collection…</button>':''}</details>`}
      <ul class="save-slots">${rows.map(s=>slotCard(s,summary(),problem||issue,copies.get(s.id)===s.revision,!!issue)).join('')}</ul>
      <p class="panel-note">These slots stay on this device when you start over. ${desktop?'The desktop campaign file contains your automatic save. ':''}Export important slots separately.</p>${transfer}`);
  }
  async function save(id,name,revision){
    if(saving)return;
    const state=getState();
    const problem=manualSaveProblem(state)??(modal.open&&modal.dataset.conversation?'Finish this conversation before saving.':null);
    if(problem){toast(problem);return;}
    saving=true;
    try{
      const picture=capture();
      await store.write(id,state,{name,summary:summary(),thumbnail:picture},revision);
      if(getState()!==state)return;
      toast(id==='quick'?'Quick saved. Menu → Save & load opens it.':`Saved ${name}.`);
      if(open()||modal.open&&modal.dataset.panel==='replace-this-save-')await show();
    }catch(error){alert(error);}finally{saving=false;}
  }
  function confirm(kind,slot,extra={}){
    const [title,description,label]={
      load:['Load this save?','Your active chronicle will be replaced. The slot stays here.','Load save'],
      save:['Replace this save?','The previous save in this slot will be overwritten.','Replace save'],
      delete:['Delete this save?','This permanently removes this slot only. Your automatic save stays in place.','Delete slot'],
      retire:['Remove the original collection?','This removes the old collection from this device. Separate slots are kept.','Remove collection']
    }[kind];
    pending={kind,slot,state:getState(),...extra};
    showModal(title,`<p><strong>${esc(slot?.name)}</strong></p><p>${esc(slot?.summary)}</p>
      ${extra.restarted?'<p class="notice" role="alert">Earlier battle rules. This fight will restart from the encounter checkpoint. The original slot is preserved.</p>':''}
      <p>${description}</p><div class="panel-actions"><button class="primary" data-cmd="confirm-slot">${label}</button><button data-cmd="saves">Cancel</button></div>`);
  }
  async function act(cmd,id){
    try{
      if(cmd==='confirm-slot'){
        const p=pending;pending=null;
        if(!p||p.state!==getState())return;
        const ticket=generation,panel=modal.dataset.panel;
        if(p.kind==='retire'){store.discardOriginal(downloaded);downloaded=loaded=null;await show();}
        else if(p.kind==='delete'){
          await store.remove(p.slot.id,p.slot.revision);
          if(ticket===generation&&modal.open&&panel===modal.dataset.panel)await show();
        }else if(p.kind==='load'){
          const result=await load(()=>store.read(p.slot.id,p.slot.revision));
          if(result.ok)loaded=store.original();
        }
        else await save(p.slot.id,p.name,p.slot.revision);
        return;
      }
      if(!open())return;
      if(cmd==='slot-original'){
        const original=store.original();if(original===null)return;
        saveFile(original,'imperium-original-slots.json');downloaded=original;
        await show();return;
      }
      if(cmd==='slot-retire'&&downloaded!==null){confirm('retire');return;}
      const ticket=generation,s=rows.find(slot=>slot.id===id);
      if(!s)return;
      if(cmd==='slot-export'){
        const {text,recovery}=await store.export(id,s.revision);
        if(!open()||ticket!==generation)return;
        saveFile(text,`imperium-${recovery?'recovery':'slot'}-${id}.json`);
        copies.set(id,s.revision);if(s.damaged)await show();
      }else if(cmd==='slot-delete'){
        if(!s.damaged||copies.get(id)===s.revision)confirm('delete',s);
      }else if(cmd==='slot-load'){
        const {restarted}=await store.review(id,s.revision);
        if(open()&&ticket===generation)confirm('load',s,{restarted});
      }else if(cmd==='slot-save'){
        const name=id==='quick'?'Quick save':modal.querySelector('#slot-name-'+id)?.value||summary();
        if(s.empty||id==='quick')await save(id,name,s.revision);else confirm('save',s,{name});
      }
    }catch(error){alert(error);}
  }
  return {show,act,quick:()=>save('quick','Quick save')};
}
