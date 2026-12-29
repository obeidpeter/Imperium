import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/core/game.js';
import {loadoutPreview,commitSoldierRewards} from '../src/core/soldier.js';
import {returnBrief,returnBriefMarkup,districtReport,governorLesson} from '../src/ui/career-readout.js';
import {knownServices,marchReview,readyToMarch} from '../src/ui/march-review.js';
import {restrictionSummary,inventoryScreen} from '../src/ui/inventory-views.js';
import {inspectPiece} from '../src/ui/kit-inspection.js';
const fresh=()=>G.newGame('Livia',275,{featureEdition:35,progression:true,missions:true});
const act=(s,kind,data={})=>G.soldierCommand(s,{kind,preset:'march',...data});
const tally=s=>[...Object.values(s.worn),...s.pack.map(p=>p.id),...Object.values(s.ground).flat().map(p=>p.id)].sort();
test('saved kit uses legal wear and take-off, survives export and never creates or destroys an item',()=>{
  let s=fresh();const original=tally(s.soldier);
  assert.ok(act(s,'saveLoadout').ok);
  assert.ok(act(s,'takeOff',{place:'head:1'}).ok);
  assert.ok(act(s,'takeOff',{place:'shield:0'}).ok);
  assert.ok(act(s,'saveLoadout',{preset:'court'}).ok);
  s=G.deserialize(G.serialize(s));const before=structuredClone(s);
  const trial=loadoutPreview(s,'march');assert.ok(trial.ok);assert.equal(trial.changes.length,2);assert.deepEqual(s,before);
  assert.ok(!act(s,'saveLoadout').ok,'Existing plans require replacement consent');
  assert.ok(act(s,'applyLoadout').ok);assert.deepEqual(s.soldier,trial.soldier);
  assert.deepEqual(tally(s.soldier),original);
  assert.ok(act(s,'applyLoadout',{preset:'court'}).ok);
  assert.deepEqual(s.soldier.worn,before.soldier.worn);
  assert.deepEqual(tally(s.soldier),original);
  assert.ok(act(s,'saveLoadout',{replace:true}).ok);
  assert.deepEqual(s.soldier.loadouts.march,s.soldier.worn);
});
test('an incomplete set, a full pack, another screen or a forged slot cannot make a partial swap',()=>{
  const s=fresh();
  for(const place of ['shield:0','head:1']){
    if(place==='shield:0')assert.ok(act(s,'saveLoadout').ok);
    assert.ok(act(s,'takeOff',{place}).ok);
  }
  const shield=s.soldier.pack.find(p=>p.id==='training_shield');
  assert.ok(act(s,'drop',{uid:shield.uid}).ok);
  const before=structuredClone(s);assert.ok(!act(s,'applyLoadout').ok);assert.deepEqual(s,before);
  const f=fresh();f.soldier.loadouts={march:{}};
  f.soldier.pack=Array.from({length:60},(_,i)=>({uid:'i'+(i+1),id:'wine_skin',x:i%10,y:Math.floor(i/10)}));
  const packed=structuredClone(f);assert.ok(!act(f,'applyLoadout').ok);assert.deepEqual(f,packed);
  for(const preset of ['bad','__proto__',null,[]])assert.ok(!act(s,'saveLoadout',{preset}).ok);
  s.soldier.loadouts.march={'head:1':'spatha'};assert.throws(()=>G.deserialize(G.serialize(s)),/saved kit/i);
  s.phase='encounter';assert.ok(!act(s,'saveLoadout').ok);
  s.phase='camp';s.archiveReplay={};assert.ok(!act(s,'applyLoadout').ok);
});
test('the return card and march review name the first debt from both books and only link visited services',()=>{
  const s=fresh();s.log.push('A witness <signed> the roll.');
  s.obligations.push({id:'staff',to:'Aelia',promise:'Seed',status:'open',cost:2,due:5});
  s.progression.agreements.push({id:'pay',personName:'Sextus',pledge:'Pay the guard',cost:3,status:'open',due:3});
  assert.match(returnBrief(s).debt,/Sextus.*3 supplies.*III/);assert.match(returnBrief(s).task,/decision/i);
  assert.match(returnBriefMarkup(s),/&lt;signed&gt;/);
  assert.equal(marchReview(s).due.length,2);assert.deepEqual(knownServices(s),[]);
  s.soldier.flags['visited:1:quartermaster']=true;
  assert.ok(knownServices(s).some(d=>d.id==='smith'));
  const before=structuredClone(s);assert.match(readyToMarch(s),/known-service/);assert.deepEqual(s,before);
  s.chapter=2;assert.deepEqual(knownServices(s),[]);
});
test('the next muster shows changed equipment, while focus and inspection describe its practical effects',()=>{
  const s=fresh();
  commitSoldierRewards(s,{id:'ch1-training',staged:{}});
  assert.ok(act(s,'takeOff',{place:'head:1'}).ok);
  assert.ok(marchReview(s).kit.some(t=>t.includes('Empty')));
  const helmet=s.soldier.pack.find(p=>p.id==='galea');
  const original=structuredClone(s);assert.match(inspectPiece(s,helmet.uid),/Replaces Empty/);
  const html=inventoryScreen(s);assert.match(html,/Inspect full size/);assert.match(html,/inv-equipment-list/);
  assert.match(html,/Saved outfits/);assert.deepEqual(s,original);
  assert.match(restrictionSummary({restriction:21,run:4.26,recoveryTicks:14,staminaPerSecond:6}),/2 off Attack and Defence.*4.26 m\/s.*0.70 s/);
});
test('the relief lesson can be hidden, with the second dispatch still showing the trade-off',()=>{
  assert.match(governorLesson({}),/Mara/);assert.equal(governorLesson({lessonProgress:{dismissed:['relief']}}),'');
  assert.match(districtReport({farms:1,river:2,town:3}),/no seed/);
  assert.match(districtReport({farms:2,river:2,town:2}),/keeps seed/);
});
