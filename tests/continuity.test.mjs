import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as G from '../src/core/game.js';
import {commitments,epilogue} from '../src/data/campaign.js';
import {campfireCheckIn} from '../src/data/campfire-scenes.js';
import {campFor,campPersonPresent,campPersonSpot} from '../src/data/camps.js';
import {warCouncilAdvisories} from '../src/ui/campaign-upgrade-views.js';
import {trainerName} from '../src/ui/soldier-views.js';
import {briefingFor} from '../src/ui/soundscape-data.js';
import {runCommandCampaign} from '../scripts/command-autoplay.mjs';

const {scenes}=JSON.parse(readFileSync(new URL('./fixtures/graphics-scenes.json',import.meta.url),'utf8'));
const camp=n=>G.deserialize(JSON.stringify(scenes.find(s=>s.id==='camp-'+n).state));
test('both mentor outcomes and both comrades remain consistent on repeated visits through Rome',()=>{
  for(const chapter of [6,7,8,9,10,11,12])for(const ch6 of ['obey','save'])for(const ch2 of ['leave','carry']){
    const s=camp(chapter),id=ch2==='leave'?'sabinus':'lucan';
    s.decisions={...s.decisions,ch6,ch2};
    s.company.find(v=>v.id==='lucan').id=id;
    const before=JSON.stringify(s),fire=campfireCheckIn(s),council=warCouncilAdvisories(s),alive=ch6==='save';
    assert.equal(fire.lines[0].speaker.split(' · ')[0],alive?'Varro':'Veteran instructor');
    if(chapter===12&&!alive)assert.match(fire.lines[0].text,/vine stick/);
    assert.equal(council.some(a=>a.id==='varro'),alive);
    assert.equal(fire.lines.some(l=>l.speaker.toLowerCase()===id),true);
    assert.ok(!fire.lines.some(l=>l.speaker===(id==='lucan'?'Sabinus':'Lucan')));
    if(!alive){
      assert.ok(!campFor(chapter).people.some(p=>p.id==='varro'&&campPersonPresent(s,p)));
      assert.notEqual(briefingFor(s)?.id,'varro');
      assert.match(trainerName(s,'campidoctor'),/veteran instructor/);
      assert.match(epilogue(s).find(p=>p.title==='The people behind the titles').text,/Varro/);
    }
    assert.deepEqual(campfireCheckIn(s),fire);assert.equal(JSON.stringify(s),before);
    const soldier=s.company.find(v=>v.id===id);soldier.recovery=1;
    const person=campFor(chapter).people.find(p=>p.veteran===id);
    if(person)assert.equal(campPersonSpot(s,person).place,'valetudinarium');
    assert.ok(!warCouncilAdvisories(s).some(a=>a.id===id));
    const lines=campfireCheckIn(s).lines;
    assert.ok(!lines.some(l=>l.speaker.toLowerCase()===id));
    assert.ok(lines.some(l=>l.text.includes('infirmary')));
  }
});
test('the accession ledger accounts for every ordinary promise and named agreement exactly once',()=>{
  const s=camp(12);
  s.obligations=[{id:'unpaid',promise:'Rowers’ wages',to:'Ferry master',status:'open'}];
  s.progression={agreements:[{id:'late',pledge:'Road levy',personName:'Rufus',status:'open',cost:3},
    {id:'early',pledge:'Restore the ovens',personName:'Julia',status:'honoured',cost:1}]};
  const ledger=epilogue(s).find(p=>p.title==='The ledger at accession').text;
  for(const claim of commitments(s))assert.equal(ledger.split(claim.pledge).length,2);
  assert.match(ledger,/Rufus.*outstanding.*3 supplies/);assert.match(ledger,/Julia.*honoured/);
});
test('a lean legal career can pay successive claims against the running balance and still reach Augustus',()=>{
  const choices={ch2:'leave',ch3:'share',ch4:'hold',ch5:'countermine',ch6:'obey',ch7:'join',ch8:'soldiers',ch9:'severity',ch10:'settlers',ch11:'patron'};
  let pair;
  const r=runCommandCampaign({featureEdition:35,missions:true,seed:275,
    beforeCamp(s){
      const due=G.coalition(s).agreements.filter(a=>a.dueNow);
      if(due.length>1)pair=due.map(a=>a.id);
      const k=G.getChapter(s).decision.id;
      if(!s.decisions[k]&&choices[k])assert.ok(G.choose(s,choices[k]).ok);
    },
    onCheckpoint(s){
      // The decree now defers ordinary obligations to accession. Use the
      // field reserve to leave enough for either demand, but not both.
      const plan=G.operationalPlan(s);
      if(plan.enabled){
        const reserve=s.chapter!==8&&plan.options.find(p=>p.id==='reserve'&&p.available);
        assert.ok(G.chooseOperationalPlan(s,reserve?'reserve':'balanced').ok);
      }
      if(s.chapter===12)assert.equal(campfireCheckIn(s).lines[0].speaker,'Veteran instructor');
    }});
  assert.equal(r.state.rank,'Augustus');assert.ok(r.state.supplies>=0);
  assert.equal(pair?.length,2);
  assert.deepEqual(pair.map(id=>r.state.progression.agreements.find(a=>a.id===id)?.status),['honoured','broken']);
});
