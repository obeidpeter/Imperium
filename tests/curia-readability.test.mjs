import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/core/game.js';
import * as C from '../src/core/chamber.js';
import {createChamberWorld} from '../src/core/realtime/chamber-world.js';
import {runCommandCampaign} from '../scripts/command-autoplay.mjs';
import {createChamberControl} from '../src/showcase/chamber-control.js';
import {delegatePortrait} from '../src/ui/delegate-portrait.js';
import {DEFAULT_KEYMAP} from '../src/ui/action-map.js';

let checkpoint,recordedVote;
function council(){
  if(!checkpoint){const done=new Error('reached council');
    try{runCommandCampaign({featureEdition:35,onCheckpoint(s){if(G.getChapter(s).encounters[s.encounterIndex]?.id==='ch7-council')checkpoint=G.serialize(s);},
      onResolved(s){if(s.encounter.id==='ch7-council'){recordedVote=G.serialize(s);throw done;}}});}
    catch(error){if(error!==done)throw error;}}
  const s=G.deserialize(checkpoint);assert.ok(G.startEncounter(s).ok);return s;
}
const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);

test('a distant delegate says current distance, speech reach and a next-hour plan without spending a speech',()=>{
  const s=council(),e=s.encounter,hero=e.units.find(u=>u.id==='hero');
  const far=e.units.find(u=>u.role==='voter'&&distance(hero,u)>1&&!C.walkBeside(s,hero.id,'persuade',u));
  assert.ok(far);const before=G.serialize(s),row=C.conversation(s,hero.id,far.id).speeches.find(r=>r.action==='persuade');
  assert.equal(row.ok,false);assert.equal(row.walk,undefined);
  assert.match(row.message,new RegExp(`${distance(hero,far)*C.SEAT} m away; Persuade reaches 2 m`));
  assert.match(row.message,/cannot reach speaking distance this hour/);assert.match(row.message,/No speech is spent/);
  assert.doesNotMatch(row.message,/Promises are limited/);assert.equal(G.serialize(s),before);
});

test('the same speech restriction reports a walk, spent speech, exhausted promises and a used Record precisely',()=>{
  const s=council(),e=s.encounter,hero=e.units.find(u=>u.id==='hero');
  const nearby=e.units.find(u=>u.role==='voter'&&distance(hero,u)>1&&C.walkBeside(s,hero.id,'persuade',u));
  assert.match(C.speechProblem(s,hero.id,'persuade',nearby.id),/Walk \d+ m along the aisle first/);
  assert.match(C.speechProblem(s,hero.id,'persuade','speaker-ally'),/needs a voting member/);
  const row=C.conversation(s,hero.id,nearby.id).speeches.find(r=>r.action==='persuade');assert.ok(row.walk&&row.command);
  hero.acted=true;assert.match(C.speechProblem(s,hero.id,'persuade',nearby.id),/has spoken this hour/);
  hero.acted=false;e.promises=['first','second'];assert.match(C.speechProblem(s,hero.id,'promise',nearby.id),/Both promises have been used/);
  e.recordUses=[nearby.id];assert.match(C.speechProblem(s,hero.id,'record',nearby.id),/already heard your Record/);
});

function controller(s,apply=async()=>null){
  const world=createChamberWorld(s),messages=[],spoken=[],canvas=Object.assign(new EventTarget(),{dataset:{},focus(){}});
  const conversation={hidden:false,children:['stale'],classList:{remove(){}},replaceChildren(){this.children=[];}};
  const coalition={innerHTML:'',querySelectorAll(){return [];}};
  const rivalsBand={hidden:true,skip:{},querySelector(sel){return sel==='[data-skip]'?this.skip:null;}};
  const control=createChamberControl({world:()=>world,canvas,dom:{conversation,coalition,rivalsBand},keymap:DEFAULT_KEYMAP,
    rules:{state:()=>s,known:()=>false,ask(){},apply},takeControl:id=>{world.controlled=id;},
    presenter:()=>({setReach(){},setMarks(){},setRoute(){}}),say(){},message:text=>messages.push(text),announce:text=>spoken.push(text)});
  return {control,world,messages,spoken,conversation,coalition,rivalsBand};
}

test('keyboard target range and forecast refresh after a legal walk and speech without repeating announcements',()=>{
  const s=council(),e=s.encounter,hero=e.units.find(u=>u.id==='hero'),c=controller(s);
  const person=e.units.find(u=>u.role==='voter'&&distance(hero,u)>1&&C.walkBeside(s,hero.id,'persuade',u));
  for(let i=0;i<20&&c.control.target!==person.id;i++)c.control.act('target_next_enemy');
  assert.equal(c.control.target,person.id);const old=c.messages.at(-1),announcements=c.spoken.length;
  c.control.hover({actorId:hero.id},{refresh:true});assert.equal(c.messages.at(-1),old,'a stationary pointer refresh cannot replace the keyboard target');
  const place=C.walkBeside(s,hero.id,'persuade',person);assert.ok(C.walk(s,hero.id,place).ok);
  c.control.sync();c.control.update();const changed=c.messages.at(-1);
  assert.notEqual(changed,old);assert.match(changed,/2 m/);assert.match(changed,/Support \d+ → \d+/);
  assert.equal(c.spoken.length,announcements,'state refresh is silent');
  const result=C.speak(s,{unitId:hero.id,action:'persuade',x:person.x,y:person.y,targetId:person.id});assert.ok(result.ok);
  c.control.sync(result);c.control.update();assert.match(c.messages.at(-1),/has spoken this hour/);
  assert.equal(c.spoken.length,announcements);c.control.dispose();
});

// Main's CI after #58: a page update (a save finishing, say) syncs the chamber, and its readouts refreshed over the line
// U had just written. Held, U keeps the rivals' plans on the line; let go, the pointer's readout returns.
test('held U keeps the rivals’ plans on the line through the page’s updates; let go, the pointer’s readout returns',()=>{
  const s=council(),e=s.encounter,c=controller(s),person=e.units.find(u=>u.role==='voter');
  c.control.hover({actorId:person.id});const readout=c.messages.at(-1);assert.match(readout,/^Click: talk to /);
  c.control.rivalArrows();const plans=c.messages.at(-1);assert.match(plans,/challenges|attacks|no plan/);
  c.control.sync();c.control.update();assert.equal(c.messages.at(-1),plans,'a page update does not replace the plans while U is held');
  c.control.hover({actorId:person.id},{refresh:true});assert.equal(c.messages.at(-1),plans,'nor does a refresh of the pointer’s readout');
  c.control.hideRivals();assert.equal(c.messages.at(-1),readout,'let go, the pointer’s readout returns');
  c.control.sync();c.control.update();assert.equal(c.messages.at(-1),readout,'and the page’s updates refresh it again');
  c.control.dispose();
});

test('retry reset closes stale conversation DOM even when its selected person is already cleared',()=>{
  const c=controller(council());assert.equal(c.conversation.hidden,true,'mount clears old DOM');
  c.conversation.hidden=false;c.conversation.children=['old defeat or dialogue'];c.control.reset();
  assert.equal(c.conversation.hidden,true);assert.deepEqual(c.conversation.children,[]);assert.equal(c.control.target,null);
  assert.equal(c.messages.at(-1),'');c.control.dispose();
});

test('recording a vote retires the rivals and the division before the next frame or a skip',()=>{
  council();
  for(const stage of ['rivals','division'])for(const input of ['clock','skip']){
    const s=G.deserialize(recordedVote),c=controller(s);
    assert.equal(s.encounter.status,'won');
    c.control.sync({hourEnded:true,status:'won',events:s.encounter.turnEvents});
    if(stage==='division')c.control.skip();
    assert.ok(c.control.busy&&!c.rivalsBand.hidden);
    assert.ok(G.commitEncounter(s).ok);
    const before=G.serialize(s),actors=structuredClone(c.world.actors),calls=c.spoken.length;
    // The original page can still receive frames and input during the save.
    if(input==='skip')c.rivalsBand.skip.onclick();
    for(let i=1;i<=64;i++)c.control.update(10000+i*250);
    assert.equal(c.control.busy,false);
    assert.equal(c.rivalsBand.hidden,true);
    assert.equal(c.spoken.length,calls);
    assert.deepEqual(c.world.actors,actors);
    assert.equal(G.serialize(s),before);
    c.control.dispose();
  }
});

test('a retry of the same vote cannot inherit a pending walk or an old skip button',()=>{
  const s=council(),c=controller(s);
  const next=()=>{const result=C.yieldFloor(s);assert.ok(result.ok);c.control.sync({...result,hourEnded:true});};
  next();
  const skipPrevious=c.rivalsBand.skip.onclick,old=s.encounter;
  assert.ok(G.retry(s).ok);assert.notEqual(s.encounter,old);
  const actors=structuredClone(c.world.actors),text=G.serialize(s);
  c.control.skip();assert.equal(c.control.busy,false);
  assert.deepEqual(c.world.actors,actors);assert.equal(G.serialize(s),text);
  c.control.reset();next();skipPrevious();
  assert.ok(c.control.busy,'a queued skip from the first hour cannot skip a different hour');
  c.control.skip();assert.equal(c.control.busy,false);c.control.dispose();
});

test('a delayed chamber command cannot play over a retry or a disposed field',async()=>{
  for(const exit of ['retry','dispose']){
    const s=council();let release;
    const c=controller(s,async op=>{
      assert.equal(op.kind,'yield');const result=C.yieldFloor(s);assert.ok(result.ok);
      await new Promise(resolve=>{release=resolve;});return result;
    });
    assert.ok(c.control.act('yield_floor'));assert.equal(c.control.pending,1);
    if(exit==='retry'){assert.ok(G.retry(s).ok);c.control.reset();}
    else c.control.dispose();
    const before=G.serialize(s),actors=structuredClone(c.world.actors);
    release();await new Promise(setImmediate);
    assert.equal(c.control.pending,0);assert.equal(c.control.busy,false);
    assert.equal(c.rivalsBand.hidden,true);assert.deepEqual(c.world.actors,actors);
    assert.equal(G.serialize(s),before);if(exit==='retry')c.control.dispose();
  }
});

test('the ability-bar focus shortcut falls through without being mistaken for a numbered speech',()=>{
  const s=council(),c=controller(s),before=G.serialize(s);
  assert.equal(c.control.act('ability_bar'),false,'the field runtime owns toolbar focus');
  assert.equal(c.control.act('ability_2'),true,'numbered speech selection is still handled');
  assert.equal(G.serialize(s),before,'choosing focus or a speech without a target spends nothing');
  c.control.dispose();
});

test('the coalition strip shows both the current and conditional next-rival vote count',()=>{
  const s=council(),before=G.serialize(s),c=controller(s),v=C.coalitionView(s);
  assert.match(c.coalition.innerHTML,new RegExp(`<strong>${v.votes.for} of ${v.votes.total}</strong> for`));
  assert.match(c.coalition.innerHTML,new RegExp(`After the rivals’ reply: <strong>${v.whip.projectedVotesAfterRivals} of ${v.votes.total}</strong> for, if you change nothing`));
  assert.equal(G.serialize(s),before);c.control.dispose();
});

test('delegate medallions keep identity stable, react to stance, and escape untrusted labels',()=>{
  const person={id:'member2',name:'Civic delegate 1',role:'voter',bloc:'Civic',stance:1},before=JSON.stringify(person);
  assert.equal(delegatePortrait(person),delegatePortrait(person));assert.equal(JSON.stringify(person),before);
  assert.notEqual(delegatePortrait(person),delegatePortrait({...person,id:'member3'}));
  assert.notEqual(delegatePortrait(person),delegatePortrait({...person,stance:-1}));
  const unsafe=delegatePortrait({...person,name:'<img src=x onerror="alert(1)">'});
  assert.doesNotMatch(unsafe,/<img|onerror="/);assert.match(unsafe,/&lt;img/);
  assert.match(delegatePortrait(person,{decorative:true}),/aria-hidden="true"/);
  assert.doesNotMatch(delegatePortrait(person),/href=|Math\.random|<image/);
});
