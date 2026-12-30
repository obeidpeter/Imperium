import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as Game from '../src/core/game.js';
import {TIME} from '../src/data/realtime-rules.js';
import {createWorld,queueCommand,restoreWorld,step} from '../src/core/realtime/simulation.js';
import {createSkirmishWorld} from '../src/core/realtime/skirmish.js';
import {findRoute,navGrid} from '../src/core/realtime/navigation.js';
import {missionTick} from '../src/core/realtime/mission.js';

// Use the original checkpoint with the expanded map enabled to exercise the
// real gate and bridge geometry without replaying a whole campaign per case.
const fixtures=JSON.parse(readFileSync(new URL('./fixtures/graphics-scenes.json',import.meta.url),'utf8'));
const checkpoint=fixtures.scenes.find(s=>s.id==='board-ch12-confrontation').state.snapshot;
function finale(){
  const state=Game.deserialize(JSON.stringify(checkpoint));
  assert.ok(Game.enableExpandedCampaign(state).ok);
  assert.ok(Game.startEncounter(state,{route:'backer',controls:'realtime'}).ok);
  return state;
}

test('combat defaults apply before rendering, on Retry and on resume of earlier v7 saves',()=>{
  const state=finale();
  assert.equal(state.encounter.realtime.world.telegraphsEnabled,true);
  assert.ok(Game.retry(state).ok);
  assert.equal(state.encounter.realtime.world.telegraphsEnabled,true);
  const saved=state.encounter.realtime.world;
  delete saved.telegraphsEnabled;
  assert.equal(Game.realtimeWorld(Game.deserialize(Game.serialize(state))).telegraphsEnabled,true);
  saved.telegraphsEnabled=false;
  assert.equal(Game.realtimeWorld(state).telegraphsEnabled,false);
});

test('the Praetorian reserve is a finale rule independent of heavy attacks and absent from skirmishes',()=>{
  const field=Game.realtimeWorld(finale());
  const skirmish=createSkirmishWorld({theatre:'aurelian-walls',mode:'cohort'}).world;
  field.telegraphsEnabled=false;
  for(const w of [skirmish,{...structuredClone(field),difficulty:'story'},field]){
    // Force the first round boundary below the strength threshold.
    w.tick=TIME.roundTicks-1;
    for(const q of w.squads)if(q.side==='enemy')q.strength=q.maxStrength/2;
    missionTick(w);
    assert.equal(!!w.mission.escalated,w===field);
    assert.equal(w.squads.some(q=>q.id==='reinforce-praetorian'),w===field);
  }
});

for(const [id,expected] of [['gate','breached'],['bridge','repaired']]){
  test(`the soldier can walk up to the finale ${id} and work from the near bank`,()=>{
    const w=Game.realtimeWorld(finale()),hero=w.actors.find(a=>a.id===w.heroId),object=w.objects.find(o=>o.id===id);
    // Isolate movement and repeated work commands from incoming blows and victory.
    w.actors=[hero];w.squads=[];w.party=[];delete w.command;delete w.deployment;
    Object.assign(w.mission,{mode:'hold',holdRequired:30,waves:[]});
    const across={x:w.map.width*2.5-6,z:object.z};
    assert.equal(findRoute(navGrid(w.map),hero,across).reasonCode,'PATH_BLOCKED');
    for(let t=0;t<1500&&!object.done;t++){
      if(!hero.order&&!hero.action)assert.ok(queueCommand(w,{actorId:hero.id,kind:'interact',payload:{objectId:id}}).ok);
      step(w);
      if(!t)assert.equal(hero.action,null,'work cannot start from the deployment area');
    }
    assert.equal(object.state,expected);
    assert.equal(findRoute(navGrid(w.map),hero,across).reasonCode,undefined);
  });
}

test('a champion attacks the original target after a change of control and a save during wind-up',()=>{
  const map={width:16,height:12,terrain:Array.from({length:12},()=>Array(16).fill('grass'))};
  const w=createWorld({map,seed:0,party:['varro'],actors:[
    {id:'hero',name:'Titus',side:'player',role:'soldier',kit:['tunic','hamata','gladius','scutum'],at:[10,10],drawn:true},
    {id:'varro',name:'Varro',side:'player',role:'companion',kit:['tunic','hamata','gladius','scutum'],at:[5,10],drawn:true},
    {id:'champion-gate',name:'Champion',side:'enemy',role:'champion',kit:['tunic','hamata','axe'],at:[12,10],face:[-1,0],alert:true,aware:['hero']}
  ]});
  w.telegraphsEnabled=true;
  assert.ok(step(w).some(e=>e.kind==='champion-telegraph'&&e.targetId==='hero'));
  const contact=w.actors[2].telegraph.contact;
  assert.ok(queueCommand(w,{actorId:'varro',kind:'control'}).ok);
  const resumed=restoreWorld(w);
  while(resumed.tick<=contact)step(resumed);
  assert.equal(resumed.controlled,'varro');
  assert.ok(resumed.events.some(e=>e.attackerId==='champion-gate'&&e.defenderId==='hero'));
  assert.ok(!resumed.events.some(e=>e.kind==='telegraph-dodged'));
});
