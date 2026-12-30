import {missionContract} from './mission-contracts.js';
import {battleTraining,earnedCommendations} from './leadership.js';
import {ATTRIBUTES,ATTRIBUTE_NAMES,BASE_ATTRIBUTES,TRAINING_PATHS,ABILITIES,FIELD_ORDER} from '../data/realtime-rules.js';
import {ITEMS,SLOTS,WORN_PLACES,PACK,STARTING_KIT} from '../data/items.js';
import {TP,COURSES,TRAINERS,DECORATIONS,DECORATION_AWARDS,TITLES,COMPANION_RANKS,COMPANIONS,PAY,PROMOTION_ISSUE,APPEARANCE,PATHS,quartermasterStock,smithStock}
  from '../data/soldier.js';
import {STANDING} from '../data/realtime-rules.js';
import {TRADER_STOCK} from '../data/camps.js';
import {containerById,containerChapter,containersInField} from '../data/containers.js';
import {slotProblem} from './realtime/party.js';
import {squadOrderProblem} from './realtime/squad-orders.js';
import {SQUAD_STANDING} from '../data/realtime-squads.js';
import {clone,result} from './shared.js';

// The soldier (build brief §3.5, §3.12–§3.13): his training path and
// appearance, base attributes, training points, courses, decorations and
// titles, the kit he wears by place and layer, his 10 × 6 pack, what he left
// on the ground in each area, and his purse. Pure functions over the campaign
// state; nothing here reads the clock or the random generator.

export const SOLDIER_VERSION=1;
const MAX_ATTRIBUTE=60,GROUND_LIMIT=24,PACK_LIMIT=60;
const sum=(a,b)=>{const out={...a};for(const [k,v]of Object.entries(b??{}))out[k]=(out[k]??0)+v;return out;};

export function createSoldier({path='legionary',appearance={},chosen=true}={}){
  if(!PATHS.includes(path))throw new Error('Choose Legionary, Explorator or Librarius training.');
  const base={...BASE_ATTRIBUTES};for(const [k,v]of Object.entries(TRAINING_PATHS[path].mods))base[k]+=v;
  const kit=STARTING_KIT.recruit,soldier={version:SOLDIER_VERSION,path,chosen,appearance:normalAppearance(appearance),base,tp:0,tpEarned:0,
    rewarded:{capabilities:[],encounters:[],errands:[],commendations:[]},courses:[],decorations:[],titles:[],worn:{...kit.worn},pack:[],ground:{},nextUid:1,
    denarii:kit.denarii,paid:[],issued:[],companions:{},flags:{},errands:{}};
  for(const id of kit.pack)packAdd(soldier,id);
  return soldier;
}
function normalAppearance(a={}){
  const pick=(key,value)=>Number.isInteger(value)&&value>=0&&value<APPEARANCE[key].length?value:0;
  return {hair:pick('hair',a.hair),beard:pick('beard',a.beard),tunic:pick('tunic',a.tunic),cloak:pick('cloak',a.cloak)};
}
// A chronicle begun before 0.40 has no soldier record, and loading it never
// adds one: it keeps its exact saved state. Until the player adopts a soldier
// (the one-time choice of training and appearance), the rules read a default
// Legionary with the kit his chapter would have issued.
export function soldierOf(state){
  if(state.soldier)return state.soldier;
  const s=createSoldier({path:'legionary',chosen:false});issuePromotions({soldier:s},Math.max(0,(state.chapter??1)-1));return s;
}
export function adoptSoldier(state,{path='legionary',appearance={}}={}){
  if(state.soldier?.chosen)return result(false,'Your soldier’s training is already chosen.');
  if(state.phase==='encounter')return result(false,'Choose your soldier’s training in camp.');
  if(!PATHS.includes(path))return result(false,'Choose Legionary, Explorator or Librarius training.');
  const kept=state.soldier,s=createSoldier({path,appearance});
  if(kept){s.tp=kept.tp;s.tpEarned=kept.tpEarned;s.rewarded=kept.rewarded;s.worn=kept.worn;s.pack=kept.pack;s.ground=kept.ground;s.nextUid=kept.nextUid;
    s.denarii=kept.denarii;s.paid=kept.paid;s.issued=kept.issued;s.companions=kept.companions;s.flags=kept.flags;s.errands=kept.errands;s.courses=kept.courses;
    s.decorations=kept.decorations;s.titles=kept.titles;if(kept.opened)s.opened=kept.opened;}
  else issuePromotions({soldier:s},Math.max(0,state.chapter-1));
  state.soldier=s;return result(true,`${TRAINING_PATHS[path].name} training recorded.`);
}

// Effective attributes: base, plus decorations, titles and worn charms.
export function soldierAttributes(soldier){
  let out={...soldier.base};
  for(const id of soldier.decorations)out=sum(out,DECORATIONS[id]?.bonus);
  for(const id of soldier.titles)out=sum(out,TITLES[id]?.bonus);
  for(const id of wornIds(soldier))out=sum(out,ITEMS[id]?.bonus);
  return out;
}
// The merged effects of the courses taken, for the rules (combat.js reads them):
// these add up; the others replace a value.
const ADDITIVE=new Set(['restriction','attack','health','rallyRadius','resolve']);
export function courseEffects(courses=[]){
  const out={};
  for(const id of courses)for(const [k,v]of Object.entries(COURSES[id]?.effect??{}))out[k]=ADDITIVE.has(k)?(out[k]??0)+v:v;
  return out;
}

// Training points: 4 a point below 20, 5 from 20, 6 from 30, on the base value.
export const attributeCost=value=>value<20?TP.below20:TP.from20+Math.floor((value-20)/TP.step);
export function raiseAttribute(state,attribute){
  const s=state.soldier;if(!ATTRIBUTES.includes(attribute))return result(false,'Choose an attribute.');
  if(state.phase==='encounter')return result(false,'Spend training points in camp.');
  const value=s.base[attribute],cost=attributeCost(value);
  if(value>=MAX_ATTRIBUTE)return result(false,`${ATTRIBUTE_NAMES[attribute]} is already at its highest.`);
  if(s.tp<cost)return result(false,`Raising ${ATTRIBUTE_NAMES[attribute]} needs ${cost} training points.`);
  s.tp-=cost;s.base[attribute]++;return result(true,`${ATTRIBUTE_NAMES[attribute]} rises to ${s.base[attribute]} for ${cost} training points.`);
}
export function grantTP(state,amount,reason=''){
  const n=Math.max(0,Math.floor(amount));if(!n)return 0;state.soldier.tp+=n;state.soldier.tpEarned+=n;
  if(reason)state.log?.push?.(`${n} training ${n===1?'point':'points'}: ${reason}`);return n;
}

// Courses: once each, from a trainer whose chapter has come.
export function courseOptions(state,trainerId){
  const s=state.soldier,trainer=TRAINERS[trainerId];if(!trainer)return [];
  return Object.values(COURSES).filter(c=>c.trainer===trainerId).map(c=>{
    const taken=s.courses.includes(c.id),open=state.chapter>=trainer.chapter;
    const reason=taken?'Already taken.':!open?`${trainer.title} teaches from Chapter ${trainer.chapter}.`:s.tp<c.tp?`Needs ${c.tp} training points.`
      :s.denarii<c.denarii?`Needs ${c.denarii} denarii.`:null;
    return {...c,taken,available:!reason,reason};
  });
}
export function takeCourse(state,courseId){
  const c=COURSES[courseId];if(!c)return result(false,'Unknown course.');if(state.phase==='encounter')return result(false,'Courses are taught in camp.');
  const option=courseOptions(state,c.trainer).find(o=>o.id===courseId);if(!option.available)return result(false,option.reason);
  const s=state.soldier;s.tp-=c.tp;s.denarii-=c.denarii;s.courses.push(c.id);
  return result(true,`${c.name} learnt: ${c.summary}`);
}
// Techniques the soldier can use now, in the field bar's order.
export function knownAbilities(state){
  const s=soldierOf(state);
  // Specialists' actions belong to veteran companions, never to the soldier himself.
  return FIELD_ORDER.filter(id=>{const a=ABILITIES[id],u=a?.unlock??{};return a?.kind!=='specialist'&&(u.course?s.courses.includes(u.course):(u.chapter??1)<=state.chapter);});
}

// Kit. Worn places are "slot:layer"; the rules' kit list is the worn ids in paperdoll order.
export const wornIds=soldier=>WORN_PLACES.map(place=>soldier.worn[place]).filter(Boolean);
export function placeFor(itemId,worn={}){
  const item=ITEMS[itemId];if(!item?.slot)return null;
  if(item.slot==='charm')return worn['charm:0']?worn['charm:1']?'charm:0':'charm:1':'charm:0';
  return `${item.slot}:${item.layer}`;
}
export function wearProblem(state,itemId,attributes=soldierAttributes(state.soldier)){
  const item=ITEMS[itemId];if(!item)return 'Unknown item.';if(!item.slot)return `${item.name} cannot be worn.`;
  for(const [k,v]of Object.entries(item.requires)){
    if(k==='chapter'){if(state.chapter<v)return `Needs Chapter ${v}.`;continue;}
    if((attributes[k]??0)<v)return `Needs ${ATTRIBUTE_NAMES[k]} ${v}.`;
  }
  return null;
}
// The pack: a 10 × 6 grid, each item taking its shape.
const cells=(x,y,{w,h})=>{const out=[];for(let dy=0;dy<h;dy++)for(let dx=0;dx<w;dx++)out.push((y+dy)*PACK.cols+x+dx);return out;};
function occupied(pack,except=null){const used=new Set();for(const e of pack)if(e.uid!==except)for(const c of cells(e.x,e.y,ITEMS[e.id].shape))used.add(c);return used;}
export function packFits(pack,itemId,x,y,except=null){
  const shape=ITEMS[itemId]?.shape;if(!shape||x<0||y<0||x+shape.w>PACK.cols||y+shape.h>PACK.rows)return false;
  const used=occupied(pack,except);return cells(x,y,shape).every(c=>!used.has(c));
}
export function packSpot(pack,itemId){
  for(let y=0;y<PACK.rows;y++)for(let x=0;x<PACK.cols;x++)if(packFits(pack,itemId,x,y))return {x,y};
  return null;
}
// Add to the first free place (or a given one): the new entry, or null if it does not fit.
export function packAdd(soldier,itemId,at=null){
  const spot=at&&packFits(soldier.pack,itemId,at.x,at.y)?at:packSpot(soldier.pack,itemId);if(!spot||soldier.pack.length>=PACK_LIMIT)return null;
  const entry={uid:`i${soldier.nextUid++}`,id:itemId,x:spot.x,y:spot.y};soldier.pack.push(entry);return entry;
}
// A place the player chose in the pack (release 13: a piece dragged or carried there): {x,y}, or null for
// the first free place. A chosen place must take the piece whole; nothing falls back to another place.
const chosenSpot=at=>at&&Number.isInteger(at.x)&&Number.isInteger(at.y)?{x:at.x,y:at.y}:null;
function spotProblem(soldier,itemId,at){
  if(!at)return null;if(soldier.pack.length>=PACK_LIMIT)return 'Your pack is full. Sort it, or drop something.';
  return packFits(soldier.pack,itemId,at.x,at.y)?null:'It does not fit there.';
}
const TYPE_ORDER=['weapon','shield','body','head','arms','legs','feet','belt','charm',null];
// Sort: first fit, largest area first, then by type (§3.13).
export function sortPack(soldier){
  const items=[...soldier.pack].sort((a,b)=>{const A=ITEMS[a.id],B=ITEMS[b.id];
    return B.shape.w*B.shape.h-A.shape.w*A.shape.h||TYPE_ORDER.indexOf(A.slot)-TYPE_ORDER.indexOf(B.slot)||(a.id<b.id?-1:a.id>b.id?1:0);});
  const placed=[],left=[];
  for(const e of items){const spot=packSpot(placed,e.id);if(spot)placed.push({...e,...spot});else left.push(e);}
  soldier.pack=placed;return left;
}
export function moveInPack(state,uid,x,y){
  const s=state.soldier,e=s.pack.find(p=>p.uid===uid);if(!e)return result(false,'That item is not in your pack.');
  if(!packFits(s.pack,e.id,x,y,uid))return result(false,'It does not fit there.');e.x=x;e.y=y;return result(true,`${ITEMS[e.id].name} moved.`);
}
// To the pack, or to this area's ground strip if the pack is full.
function stow(soldier,itemId,area){
  if(packAdd(soldier,itemId))return 'pack';
  const strip=soldier.ground[area]??=[];if(strip.length>=GROUND_LIMIT)strip.shift();strip.push({uid:`i${soldier.nextUid++}`,id:itemId});return 'ground';
}
// Wear a piece from the pack, or from the ground here (release 13: dragged onto him); the piece it replaces
// goes to the pack or the ground. A charm may name which of the two charm places it takes.
export function wear(state,uid,{area=areaOf(state),place:chosen=null}={}){
  const s=state.soldier,strip=s.ground[area]??[];let entry=s.pack.find(p=>p.uid===uid),fromGround=false;
  if(!entry){entry=strip.find(g=>g.uid===uid);fromGround=!!entry;}
  if(!entry)return result(false,'Choose an item from your pack.');
  const problem=wearProblem(state,entry.id);if(problem)return result(false,problem);
  if(chosen!==null&&(typeof chosen!=='string'||!WORN_PLACES.includes(chosen)||!placeMatches(chosen,entry.id)))
    return result(false,`The ${ITEMS[entry.id].name} is not worn there.`);
  const place=chosen??placeFor(entry.id,s.worn),old=s.worn[place];
  if(fromGround){s.ground[area]=strip.filter(g=>g.uid!==uid);if(!s.ground[area].length)delete s.ground[area];}else s.pack=s.pack.filter(p=>p.uid!==uid);
  s.worn[place]=entry.id;
  if(old){const where=stow(s,old,area);return result(true,`You wear the ${ITEMS[entry.id].name}; the ${ITEMS[old].name} goes ${where==='pack'?'to your pack':'on the ground'}.`);}
  return result(true,`You wear the ${ITEMS[entry.id].name}.`);
}
// Take a piece off: to the pack's first free place (or the ground when it is full), to a chosen place in
// the pack, or straight onto the ground here.
export function takeOff(state,place,{area=areaOf(state),at=null,ground=false}={}){
  const s=state.soldier,id=s.worn[place];if(!id)return result(false,'Nothing is worn there.');
  const spot=chosenSpot(at);
  if(ground){
    if(ITEMS[id].keep)return result(false,`You keep the ${ITEMS[id].name}.`);
    delete s.worn[place];const strip=s.ground[area]??=[];if(strip.length>=GROUND_LIMIT)strip.shift();strip.push({uid:`i${s.nextUid++}`,id});
    return result(true,`You leave the ${ITEMS[id].name} on the ground here.`);
  }
  if(spot){const problem=spotProblem(s,id,spot);if(problem)return result(false,problem);delete s.worn[place];packAdd(s,id,spot);return result(true,`The ${ITEMS[id].name} goes to your pack.`);}
  delete s.worn[place];const where=stow(s,id,area);return result(true,`The ${ITEMS[id].name} goes ${where==='pack'?'to your pack':'on the ground'}.`);
}
export function drop(state,uid,{area=areaOf(state)}={}){
  const s=state.soldier,entry=s.pack.find(p=>p.uid===uid);if(!entry)return result(false,'Choose an item from your pack.');
  if(ITEMS[entry.id].keep)return result(false,`You keep the ${ITEMS[entry.id].name}.`);
  s.pack=s.pack.filter(p=>p.uid!==uid);const strip=s.ground[area]??=[];if(strip.length>=GROUND_LIMIT)strip.shift();strip.push({uid:entry.uid,id:entry.id});
  return result(true,`You leave the ${ITEMS[entry.id].name} on the ground here.`);
}
export function pickUp(state,uid,{area=areaOf(state),at=null}={}){
  const s=state.soldier,strip=s.ground[area]??[],entry=strip.find(g=>g.uid===uid);if(!entry)return result(false,'That item is not here.');
  const spot=chosenSpot(at),problem=spotProblem(s,entry.id,spot);if(problem)return result(false,problem);
  if(!packAdd(s,entry.id,spot))return result(false,'Your pack is full. Sort it, or drop something.');
  s.ground[area]=strip.filter(g=>g.uid!==uid);if(!s.ground[area].length)delete s.ground[area];return result(true,`You take the ${ITEMS[entry.id].name}.`);
}
// Take all: everything that fits moves to the pack; the rest stays.
export function takeAll(soldier,items){
  const taken=[],left=[];for(const id of items)(packAdd(soldier,id)?taken:left).push(id);return {taken,left};
}
export const areaOf=state=>state.phase==='encounter'&&state.encounter?`field:${state.encounter.id}`:`camp:${state.chapter}`;

// Companions' own kit: worn pieces only. Give puts a piece on him and returns his old one.
export function companionWorn(state,id){return {...(COMPANIONS[id]?.worn??{}),...(state.soldier.companions[id]?.worn??{})};}
export function give(state,uid,companionId){
  const s=state.soldier,entry=s.pack.find(p=>p.uid===uid),profile=COMPANIONS[companionId];
  if(!entry||!profile)return result(false,'Choose an item and a companion.');
  const attributes=companionAttributes(state,companionId),problem=wearProblem(state,entry.id,attributes);
  if(problem)return result(false,`${profile.name}: ${problem}`);
  const worn=companionWorn(state,companionId),place=placeFor(entry.id,worn),old=worn[place];
  s.pack=s.pack.filter(p=>p.uid!==uid);(s.companions[companionId]??={worn:{}}).worn[place]=entry.id;
  const where=old?stow(s,old,areaOf(state)):null;
  return result(true,`${profile.name} takes the ${ITEMS[entry.id].name}${old?`; his ${ITEMS[old].name} goes ${where==='pack'?'to your pack':'on the ground'}`:''}.`);
}
export function companionRank(veteran){return [...COMPANION_RANKS].reverse().find(r=>(veteran?.commendations??0)>=r.commendations)??COMPANION_RANKS[0];}
export function companionAttributes(state,id){
  const profile=COMPANIONS[id];if(!profile)return {...BASE_ATTRIBUTES};
  let out={...BASE_ATTRIBUTES};for(const [k,v]of Object.entries(TRAINING_PATHS[profile.path].mods))out[k]+=v;out={...out,...profile.attributes};
  const veteran=state.company?.find(v=>v.id===id);out=sum(out,companionRank(veteran).bonus);
  for(const item of Object.values(companionWorn(state,id)))out=sum(out,ITEMS[item]?.bonus);
  return out;
}

// Prices: value × (1 ∓ min(0.2, max(0, Elo − 10)/100)). Traders buy at half value.
export const SELL_FACTOR=.5;
export function priceOf(itemId,eloquence,{selling=false}={}){
  const value=ITEMS[itemId]?.value??0,d=Math.min(.2,Math.max(0,eloquence-10)/100);
  return selling?Math.floor(value*SELL_FACTOR*(1+d)):Math.ceil(value*(1-d));
}
export function buy(state,itemId,{stock=null,at=null}={}){
  const s=state.soldier,item=ITEMS[itemId];if(!item)return result(false,'Unknown item.');if(stock&&!stock.includes(itemId))return result(false,'Not for sale here.');
  const price=priceOf(itemId,soldierAttributes(s).elo);if(s.denarii<price)return result(false,`Needs ${price} denarii.`);
  const spot=chosenSpot(at),problem=spotProblem(s,itemId,spot);if(problem)return result(false,problem);
  if(!packSpot(s.pack,itemId))return result(false,'Your pack is full. Sort it, or sell something.');
  s.denarii-=price;packAdd(s,itemId,spot);return result(true,`Bought the ${item.name} for ${price} denarii.`);
}
export function sell(state,uid){
  const s=state.soldier,entry=s.pack.find(p=>p.uid===uid);if(!entry)return result(false,'Choose an item from your pack.');
  const item=ITEMS[entry.id];if(item.keep||item.kind==='quest')return result(false,`You keep the ${item.name}.`);
  const price=priceOf(entry.id,soldierAttributes(s).elo,{selling:true});s.pack=s.pack.filter(p=>p.uid!==uid);s.denarii+=price;
  return result(true,`Sold the ${item.name} for ${price} denarii.`);
}
export function collectPay(state){
  const s=state.soldier;if(state.phase!=='camp')return result(false,'Pay is collected from the quartermaster in camp.');
  if(s.paid.includes(state.chapter))return result(false,'You have drawn this chapter’s pay.');
  const pay=PAY[state.chapter]??0;s.paid.push(state.chapter);s.denarii+=pay;return result(true,`You draw ${pay} denarii in pay.`);
}

// Kit issued with each promotion goes to the pack (or the camp ground).
export function issuePromotions(state,upToChapter){
  const s=state.soldier;
  for(let ch=1;ch<=upToChapter;ch++)if(PROMOTION_ISSUE[ch]&&!s.issued.includes(ch)){s.issued.push(ch);for(const id of PROMOTION_ISSUE[ch])stow(s,id,`camp:${ch+1}`);}
}
// Decorations for the deeds the campaign record shows (at a result's commit).
export function awardDecorations(state,encounterId){
  const s=state.soldier,awarded=[];
  for(const a of DECORATION_AWARDS){
    if(a.encounter!==encounterId||s.decorations.includes(a.decoration))continue;
    if(a.decision&&state.decisions[a.decision[0]]!==a.decision[1])continue;
    s.decorations.push(a.decoration);awarded.push(a.decoration);
  }
  return awarded;
}
export function awardTitle(state,id){
  const s=state.soldier;if(!TITLES[id]||s.titles.includes(id))return false;s.titles.push(id);return true;
}
export const donativeFor=encounterId=>missionContract(encounterId)?.reward.denarii??0;
export const objectiveTP=encounterId=>missionContract(encounterId)?.reward.objective??2;

// The soldier's record must be well formed (save validation).
// Camp containers (release 11, containers.js). What has been taken from each is
// recorded once in `soldier.opened`, as `id:index`, and a lock opened as
// `id:unlocked`; a container's remaining contents are what is not recorded.
const OPENED_LIMIT=300;
const openedOf=s=>s?.opened??[];
const OPENED_RECORD=/^([a-z0-9-]{1,40}):(\d{1,2}|unlocked)$/;
function validOpened(record){
  const m=typeof record==='string'?OPENED_RECORD.exec(record):null,c=m?containerById(m[1]):null;
  if(!c||containerChapter(c.id)===null)return false;
  return m[2]==='unlocked'?!!c.lock:Number(m[2])<c.contents.length;
}
// What a camp container holds now, read from the chronicle; null if it does not stand in this chapter's camp.
export function campContainerView(state,id){
  const c=containerById(id);if(!c||containerChapter(id)!==state.chapter)return null;
  const opened=new Set(openedOf(state.soldier)),unlocked=!c.lock||opened.has(`${id}:unlocked`);
  const remaining=c.contents.map((itemId,index)=>({index,itemId})).filter(e=>!opened.has(`${id}:${e.index}`));
  return {container:c,unlocked,remaining,empty:!remaining.length,touched:remaining.length<c.contents.length||(!!c.lock&&unlocked)};
}
// Open a camp container's lock with its key (the key is used up) or by force.
export function unlockContainer(state,id,method){
  const s=state.soldier,view=state.phase==='camp'?campContainerView(state,id):null;if(!s||!view)return result(false,'There is no such container in this camp.');
  if(view.unlocked)return result(false,`The ${view.container.name} is not locked.`);
  if(openedOf(s).length>=OPENED_LIMIT)return result(false,'The record of opened containers is full.');
  const lock=view.container.lock;
  if(method==='key'){
    const entry=s.pack.find(p=>p.id===lock.key);if(!entry)return result(false,`It needs the ${ITEMS[lock.key].name}.`);
    s.pack=s.pack.filter(p=>p.uid!==entry.uid);(s.opened??=[]).push(`${id}:unlocked`);
    return result(true,`The key turns and stays in the lock. The ${view.container.name} is open.`);
  }
  if(method==='force'){
    const need=Object.entries(lock.force??{});if(!need.length)return result(false,'This lock cannot be forced.');
    const attributes=soldierAttributes(s),short=need.filter(([k,v])=>(attributes[k]??0)<v);
    if(short.length)return result(false,`Forcing it needs ${short.map(([k,v])=>`${ATTRIBUTE_NAMES[k]} ${v}`).join(' and ')}. Its key is somewhere in this camp.`);
    (s.opened??=[]).push(`${id}:unlocked`);return result(true,`You force the lock of the ${view.container.name}.`);
  }
  return result(false,'Use its key, or force the lock.');
}
// Take from an open camp container: the chosen items (or all) that fit the pack; the rest stays. One item
// may go to a chosen place in the pack (release 13: dragged there), which must take it whole.
export function takeFromCampContainer(state,id,indices,{at=null}={}){
  const s=state.soldier,view=state.phase==='camp'?campContainerView(state,id):null;if(!s||!view)return result(false,'There is no such container in this camp.');
  if(!view.unlocked)return result(false,`The ${view.container.name} is locked.`);
  const wanted=indices??view.remaining.map(e=>e.index);
  if(!Array.isArray(wanted)||!wanted.length||wanted.length>12||new Set(wanted).size!==wanted.length||wanted.some(i=>!view.remaining.some(e=>e.index===i)))
    return result(false,'That is not there to take.');
  const spot=chosenSpot(at);
  if(spot){if(wanted.length!==1)return result(false,'Choose one item to place.');const problem=spotProblem(s,view.container.contents[wanted[0]],spot);if(problem)return result(false,problem);}
  const trial=clone(s),taken=[];for(const i of wanted)if(packAdd(trial,view.container.contents[i],spot))taken.push(i);
  if(!taken.length)return result(false,'Your pack is full. Sort it, or leave something on the ground.');
  if(openedOf(s).length+taken.length>OPENED_LIMIT)return result(false,'The record of opened containers is full.');
  s.pack=trial.pack;s.nextUid=trial.nextUid;(s.opened??=[]).push(...taken.map(i=>`${id}:${i}`));
  const names=taken.map(i=>ITEMS[view.container.contents[i]].name.toLowerCase());
  return result(true,`You take ${names.join(', ')}${taken.length<wanted.length?'; the rest stays, as your pack is full':''}.`);
}
// Store plans as item ids, never as more copies of the items. Work only
// from worn kit and the pack. A missing piece or an overflow aborts the
// entire change, including the next item number and the camp's ground.
export const LOADOUTS=Object.freeze({march:'Marching kit',line:'Battle line',court:'Court dress'});
const validWorn=w=>w&&typeof w==='object'&&!Array.isArray(w)&&Object.entries(w).every(([place,id])=>
  WORN_PLACES.includes(place)&&typeof id==='string'&&Object.hasOwn(ITEMS,id)&&placeMatches(place,id));
export function loadoutPreview(state,preset){
  if(!state.soldier||state.phase!=='camp'||state.archiveReplay)return result(false,'Change saved kit in your campaign camp.');
  if(typeof preset!=='string'||!Object.hasOwn(LOADOUTS,preset))return result(false,'Choose a kit plan.');
  const source=state.soldier,plan=source.loadouts?.[preset];
  if(!validWorn(plan))return result(false,'Save a kit plan first.');
  const s=clone(source),trial={...state,soldier:s};
  const changes=WORN_PLACES.filter(place=>plan[place]!==s.worn[place]);
  const cannotFit=()=>result(false,'Make room in your pack. No piece will be left on the ground.');
  // Swap first. A space freed by wearing a new piece can take an old one.
  for(const place of changes.filter(p=>plan[p])){
    const id=plan[place];
    let entry=s.pack.find(p=>p.id===id);
    if(!entry){
      const other=changes.find(p=>s.worn[p]===id&&plan[p]!==id);
      if(!other)return result(false,`Bring the ${ITEMS[id].name} back to your pack first.`);
      const r=takeOff(trial,other);if(!r.ok)return r;
      entry=s.pack.find(p=>p.id===id);if(!entry)return cannotFit();
    }
    const r=wear(trial,entry.uid,{place});if(!r.ok)return r;
  }
  for(const place of changes.filter(p=>!plan[p]&&s.worn[p])){
    const r=takeOff(trial,place);if(!r.ok)return r;
  }
  if(JSON.stringify(s.ground)!==JSON.stringify(source.ground))return cannotFit();
  if(s.nextUid>1e9)return result(false,'No more pack item numbers are available.');
  return {ok:true,soldier:s,changes,message:changes.length?`${LOADOUTS[preset]} ready. ${changes.length} places changed.`:'Already wearing this kit.'};
}
function changeLoadout(state,{kind,preset,replace}){
  const s=state.soldier;
  if(state.phase!=='camp'||state.archiveReplay)return result(false,'Manage saved kit in your campaign camp.');
  if(typeof preset!=='string'||!Object.hasOwn(LOADOUTS,preset))return result(false,'Choose a kit plan.');
  if(kind==='saveLoadout'){
    if(s.loadouts?.[preset]&&replace!==true)return result(false,'Confirm before replacing this kit plan.');
    (s.loadouts??={})[preset]={...s.worn};
    return result(true,`${LOADOUTS[preset]} saved with this chronicle.`);
  }
  const r=loadoutPreview(state,preset);if(!r.ok)return r;
  s.worn=r.soldier.worn;s.pack=r.soldier.pack;s.nextUid=r.soldier.nextUid;
  return result(true,r.message);
}

export function validateSoldier(state,fail){
  const s=state.soldier;if(s===undefined)return;
  const int=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max,ids=(list,table,max)=>Array.isArray(list)&&list.length<=max&&new Set(list).size===list.length
    &&list.every(id=>typeof id==='string'&&table[id]);
  if(!s||typeof s!=='object'||s.version!==SOLDIER_VERSION||!PATHS.includes(s.path)||typeof s.chosen!=='boolean')fail('soldier record.');
  if(!s.appearance||Object.keys(APPEARANCE).some(k=>!int(s.appearance[k],0,APPEARANCE[k].length-1)))fail('soldier appearance.');
  if(!s.base||ATTRIBUTES.some(k=>!int(s.base[k],1,MAX_ATTRIBUTE)))fail('soldier attributes.');
  if(!int(s.tp,0,9999)||!int(s.tpEarned,0,9999)||s.tp>s.tpEarned||!int(s.denarii,0,999999)||!int(s.nextUid,1,1e9))fail('soldier points or purse.');
  if(!ids(s.courses,COURSES,40)||!ids(s.decorations,DECORATIONS,40)||!ids(s.titles,TITLES,40))fail('soldier courses or honours.');
  if(!validWorn(s.worn))fail('worn kit.');
  if(s.lastWorn!==undefined&&!validWorn(s.lastWorn))fail('previous kit.');
  if(s.loadouts!==undefined&&(!s.loadouts||typeof s.loadouts!=='object'||Array.isArray(s.loadouts)||
    Object.entries(s.loadouts).some(([key,plan])=>!Object.hasOwn(LOADOUTS,key)||!validWorn(plan))))fail('saved kit.');
  if(!Array.isArray(s.pack)||s.pack.length>PACK_LIMIT||new Set(s.pack.map(e=>e?.uid)).size!==s.pack.length)fail('pack.');
  const used=new Set();
  for(const e of s.pack){if(!e||typeof e.uid!=='string'||!ITEMS[e.id]||!int(e.x,0,PACK.cols-1)||!int(e.y,0,PACK.rows-1))fail('pack item.');
    const shape=ITEMS[e.id].shape;if(e.x+shape.w>PACK.cols||e.y+shape.h>PACK.rows)fail('pack item place.');
    for(const c of cells(e.x,e.y,shape)){if(used.has(c))fail('overlapping pack items.');used.add(c);}}
  if(!s.ground||typeof s.ground!=='object'||Object.keys(s.ground).length>64||Object.entries(s.ground).some(([area,list])=>!/^(camp|field):[a-z0-9-]{1,40}$/.test(area)
    ||!Array.isArray(list)||list.length>GROUND_LIMIT||list.some(g=>!g||typeof g.uid!=='string'||!ITEMS[g.id])))fail('ground strips.');
  if(!Array.isArray(s.paid)||!s.paid.every(c=>int(c,1,12))||!Array.isArray(s.issued)||!s.issued.every(c=>int(c,1,12)))fail('pay record.');
  if(!s.rewarded||['capabilities','encounters','errands','commendations'].some(k=>!Array.isArray(s.rewarded[k])||s.rewarded[k].length>400))fail('reward record.');
  if(!s.companions||typeof s.companions!=='object'||Object.entries(s.companions).some(([id,c])=>!COMPANIONS[id]||!c?.worn
    ||Object.entries(c.worn).some(([place,item])=>!WORN_PLACES.includes(place)||!ITEMS[item]||!placeMatches(place,item))))fail('companion kit.');
  if(!s.flags||typeof s.flags!=='object'||Object.keys(s.flags).length>400||!s.errands||typeof s.errands!=='object'||Object.keys(s.errands).length>80)fail('soldier story record.');
  if(s.opened!==undefined&&(!Array.isArray(s.opened)||s.opened.length>OPENED_LIMIT||new Set(s.opened).size!==s.opened.length||!s.opened.every(validOpened)))
    fail('opened containers.');
  if(s.orders!==undefined&&(!s.orders||typeof s.orders!=='object'||Object.entries(s.orders).some(([id,slots])=>!COMPANIONS[id]||!Array.isArray(slots)||slots.length>4
    ||slots.some(slot=>!Array.isArray(slot)||slot.length!==2||slotProblem(slot)))))fail('standing orders.');
  if(s.party!==undefined&&(!Array.isArray(s.party)||s.party.length>3||new Set(s.party).size!==s.party.length||s.party.some(id=>!COMPANIONS[id])))fail('chosen party.');
  if(s.squadOrders!==undefined&&(!s.squadOrders||typeof s.squadOrders!=='object'||Object.entries(s.squadOrders).some(([id,slots])=>!COMPANIONS[id]||!Array.isArray(slots)
    ||!slots.length||slots.length>4||slots.some(slot=>squadOrderProblem(slot)||typeof slot[1]==='string'&&slot[1].startsWith('squad:')&&!COMPANIONS[slot[1].slice(6)]))))
    fail('squad standing orders.');
}
// A command's chosen place in the pack: undefined when it names none, null when it names one badly
// (both coordinates must be whole numbers), else {x,y}.
const spotOf=command=>command.x===undefined&&command.y===undefined?undefined:Number.isInteger(command.x)&&Number.isInteger(command.y)?{x:command.x,y:command.y}:null;
const PLACED=['takeOff','pickUp','buy','takeFrom'];
// The soldier's own commands, from the kit, character, trainer and company
// panels: one entry point, each refusal leaving the chronicle unchanged. Kit,
// training and orders change in camp; an encounter keeps the soldier it began with.
export function soldierCommand(state,command={}){
  const k=command.kind;
  if(k==='adopt')return adoptSoldier(state,command);
  if(!state.soldier)return result(false,'Choose your soldier’s training first.');
  if(state.phase==='encounter')return result(false,'Change kit, training and standing orders in camp.');
  const at=spotOf(command);if(at===null&&PLACED.includes(k))return result(false,'Choose a place in the pack.');
  switch(k){
    case 'raise':return raiseAttribute(state,command.attribute);
    case 'course':return takeCourse(state,command.courseId);
    case 'saveLoadout':case 'applyLoadout':return changeLoadout(state,command);
    case 'wear':return wear(state,command.uid,{place:command.place??null});
    case 'takeOff':return typeof command.place==='string'&&state.soldier.worn[command.place]?takeOff(state,command.place,{at,ground:command.ground===true})
      :result(false,'Nothing is worn there.');
    case 'drop':return drop(state,command.uid);
    case 'pickUp':return pickUp(state,command.uid,{at});
    case 'move':return Number.isInteger(command.x)&&Number.isInteger(command.y)?moveInPack(state,command.uid,command.x,command.y):result(false,'Choose a place in the pack.');
    case 'sort':{
      const trial=clone(state.soldier),left=sortPack(trial);
      if(left.length)return result(false,'Sorting would not fit everything; move pieces by hand.');
      state.soldier.pack=trial.pack;return result(true,'Pack sorted: the largest pieces first.');
    }
    case 'give':return give(state,command.uid,command.companionId);
    case 'buy':return buy(state,command.itemId,{stock:command.from==='trader'?TRADER_STOCK[state.chapter]??[]:command.from==='smith'?smithStock(state.chapter):
      quartermasterStock(state.chapter),at});
    case 'sell':return sell(state,command.uid);
    case 'unlock':return unlockContainer(state,command.containerId,command.method);
    case 'takeFrom':return takeFromCampContainer(state,command.containerId,command.indices,{at});
    case 'pay':return collectPay(state);
    case 'orders':return setStandingOrders(state,command.companionId,command.preset?STANDING.presets[command.preset]:command.slots);
    case 'squad-orders':return setSquadOrders(state,command.companionId,command.preset==='battle'?null:command.preset?SQUAD_STANDING.presets[command.preset]??[]:command.slots);
    case 'party':return chooseParty(state,command.party);
    default:return result(false,'Unknown command.');
  }
}
// A companion's standing orders for the fights to come: a preset or four slots.
export function setStandingOrders(state,id,slots){
  if(!COMPANIONS[id])return result(false,'Choose a companion.');
  if(!Array.isArray(slots)||slots.length>4)return result(false,'Choose up to four orders.');
  const problem=slots.map(slot=>Array.isArray(slot)&&slot.length===2?slotProblem(slot):'Choose an action.').find(Boolean);if(problem)return result(false,problem);
  (state.soldier.orders??={})[id]=slots.map(([a,t])=>[a,t]);return result(true,`${COMPANIONS[id].name}’s standing orders are set.`);
}
// A veteran's squad's standing orders (from Chapter IV), or null for the battle's own:
// he need not lead it; another officer keeps them while he marches with the soldier.
export function setSquadOrders(state,id,slots){
  const v=(state.company??[]).find(x=>x.id===id);if(!COMPANIONS[id]||!v)return result(false,'Choose a veteran of the company.');
  const name=v.name??COMPANIONS[id].name;
  if(slots===null){if(state.soldier.squadOrders){delete state.soldier.squadOrders[id];if(!Object.keys(state.soldier.squadOrders).length)delete state.soldier.squadOrders;}
    return result(true,`${name}’s squad will keep each battle’s own orders.`);}
  if(!Array.isArray(slots)||!slots.length||slots.length>4)return result(false,'Choose one to four orders.');
  const problem=slots.map(slot=>squadOrderProblem(slot)).find(Boolean);if(problem)return result(false,problem);
  if(slots.some(([,t])=>typeof t==='string'&&t.startsWith('squad:')&&(t.slice(6)===id||!COMPANIONS[t.slice(6)])))return result(false,'Choose another veteran’s squad to guard.');
  (state.soldier.squadOrders??={})[id]=slots.map(([a,t])=>[a,t]);return result(true,`${name}’s squad’s standing orders are set.`);
}
// Who marches with the soldier (from Chapter III): up to three fit veterans of the company roll.
export function chooseParty(state,party){
  if(!Array.isArray(party)||party.length>3||new Set(party).size!==party.length)return result(false,'Choose up to three companions.');
  const roll=state.company??[];
  for(const id of party){const v=roll.find(x=>x.id===id);if(!v||!COMPANIONS[id])return result(false,'Choose companions from the company roll.');
    if((v.recovery??0)>0)return result(false,`${v.name??COMPANIONS[id].name} is still recovering.`);}
  state.soldier.party=[...party];return result(true,party.length?`${party.length} ${party.length===1?'companion marches':'companions march'} with you.`:'You march alone.');
}
function placeMatches(place,id){const [slot,layer]=place.split(':'),item=ITEMS[id];return item.slot===slot&&(slot==='charm'||item.layer===Number(layer));}
export {SLOTS,PACK,ITEMS,COURSES,TRAINERS,DECORATIONS,TITLES,COMPANIONS,APPEARANCE,PATHS};
export const soldierSummary=state=>{const s=state.soldier;return {path:TRAINING_PATHS[s.path].name,attributes:soldierAttributes(s),tp:s.tp,denarii:s.denarii};};
export const cloneSoldier=s=>clone(s);

// Rewards at a result's commit (and nowhere else, so a retry or reload can
// never repeat them): the objective's TP once per encounter, one TP per
// capability newly demonstrated, field combat, leadership and commendation TP in
// either mode, decorations for marked deeds, and any donative.
export function rewardCapabilities(state){
  const s=state.soldier,granted=[];
  for(const [chapter,list]of Object.entries(state.chapterCapabilities??{}))for(const id of list){
    const key=`${chapter}:${id}`;if(s.rewarded.capabilities.includes(key))continue;s.rewarded.capabilities.push(key);granted.push(key);
  }
  return grantTP(state,granted.length*TP.perCapability);
}
export function commitSoldierRewards(state,e){
  const s=state.soldier;
  if(!s||state.archiveReplay||s.rewarded.encounters.includes(e.id)||e.status&&e.status!=='won')return {tp:0,decorations:[],denarii:0,spoils:[]};
  const award=battleTraining(e);let tp=0;
  s.lastWorn={...s.worn};s.rewarded.encounters.push(e.id);tp+=grantTP(state,objectiveTP(e.id));
  tp+=rewardCapabilities(state);
  tp+=grantTP(state,award.combat);
  tp+=grantTP(state,award.leadership,award.reason);
  for(const c of earnedCommendations(e))if(!s.rewarded.commendations.includes(`${e.id}:${c.id}`)){
    s.rewarded.commendations.push(`${e.id}:${c.id}`);tp+=grantTP(state,Math.max(TP.commendation.min,Math.min(TP.commendation.max,c.tp??1)));
  }
  const decorations=awardDecorations(state,e.id),denarii=donativeFor(e.id);s.denarii+=denarii;
  // What the soldier took from the field goes to his pack, or to the camp ground if it is full.
  const spoils=(e.staged?.spoils??[]).filter(id=>ITEMS[id]);for(const id of spoils)stow(s,id,`camp:${state.chapter}`);
  // A battle won in turns has no walkable field: his men search the found containers he could open
  // himself (a lock only if he is strong enough to force it) and leave what they find on the camp
  // ground for him to pick up (release 11).
  if(e.kind==='battle'&&e.controls!=='realtime'&&e.status==='won')for(const c of containersInField(e.id))if(!c.hidden&&(!c.lock||
    Object.entries(c.lock.force??{}).every(([k,v])=>(soldierAttributes(s)[k]??0)>=v)))for(const id of c.contents)if(ITEMS[id]&&ITEMS[id].kind!=='key'){
    const strip=s.ground[`camp:${state.chapter}`]??=[];if(strip.length>=GROUND_LIMIT)strip.shift();strip.push({uid:`i${s.nextUid++}`,id});spoils.push(id);}
  for(const line of e.staged?.journal??[])if(typeof line==='string')state.log.push(line.slice(0,240));
  return {tp,decorations,denarii,spoils,award};
}
