import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deserialize} from '../src/core/game.js';
import {campfireCheckIn} from '../src/data/campfire-scenes.js';
import {TRAINING_PATHS,ITEMS} from '../src/data/realtime-rules.js';
import {createSkirmishWorld,SKIRMISH_MODES,SKIRMISH_FACTIONS} from '../src/core/realtime/skirmish.js';
import {startSkirmish} from '../src/ui/skirmish-session.js';
import {createPanels} from '../src/ui/panels.js';
import {defaultSettings} from '../src/ui/settings.js';
import {keymapFrom} from '../src/ui/action-map.js';

const {scenes}=JSON.parse(readFileSync(new URL('./fixtures/graphics-scenes.json',import.meta.url),'utf8'));
const camp=n=>deserialize(JSON.stringify(scenes.find(s=>s.id==='camp-'+n).state));

test('Watch-fire dialogue uses the last committed battle, earned decoration and actual companion',()=>{
  const state=camp(5),last=state.history.at(-1);
  assert.equal(last.id,'ch4-wall');
  assert.equal(last.losses,1);
  const scene=campfireCheckIn(state);
  assert.equal(scene.id,'campfire-5-ch4-wall');
  assert.match(scene.lines[0].text,/Across the wall walk.*One formation withdrew/);
  assert.ok(scene.lines.some(l=>l.speaker==='Lucan'));
  assert.ok(scene.lines.some(l=>l.text.includes('Corona vallaris')));
  state.history.push({kind:'contest',losses:0});
  last.losses=3;
  state.decisions.ch2='leave';
  const revised=campfireCheckIn(state);
  assert.match(revised.lines[0].text,/Across the wall walk.*3 formations withdrew/);
  assert.ok(revised.lines.some(l=>l.speaker==='Sabinus'));
  const finale=camp(12);
  finale.meters.political=60;
  assert.ok(campfireCheckIn(finale).lines.some(l=>l.text.includes('steadier')));
});

test('Every skirmish training path, companion, opposing force and wave uses catalogue items',()=>{
  for(const path of Object.keys(TRAINING_PATHS))for(const mode of Object.keys(SKIRMISH_MODES))for(const faction of Object.keys(SKIRMISH_FACTIONS)){
    const {world}=createSkirmishWorld({path,mode,faction});
    const hero=world.actors.find(a=>a.id===world.heroId);
    assert.ok(hero.kit.some(id=>ITEMS[id].slot==='head'));
    assert.ok(hero.kit.some(id=>ITEMS[id].belt?.pilum>=hero.ammo.pilum));
    assert.ok(ITEMS[hero.reserveWeapon]);
    for(const unit of [...world.actors,...world.mission.waves.map(w=>w.squad.member)]){
      for(const id of unit.kit)assert.ok(ITEMS[id],id);
    }
  }
});

test('Skirmish restarts preserve the paused field and keep campaign commands out of the menu',()=>{
  const state=camp(5),field={kind:'camp',key:'camp-5',runtime:{world:{tick:47},pausedByPlayer:true}};
  const first=startSkirmish({},{screen:'game',field});
  const next=startSkirmish({mode:'duel'},{screen:'skirmish',previous:first});
  assert.equal(next.origin.screen,'game');
  assert.equal(next.origin.field.world,field.runtime.world);
  assert.equal(next.origin.field.paused,true);
  assert.notEqual(first.world,next.world);
  let body;
  const panels=createPanels(()=>({screen:'skirmish',state,settings:defaultSettings(),keymap:keymapFrom(),
    showModal:(_,html)=>{body=html;}}));
  panels.showNavigation();
  assert.match(body,/exit-skirmish/);
  assert.doesNotMatch(body,/data-cmd="(continue|soldier-panel|new|saves)"/);
  panels.showSettings('saves');
  assert.doesNotMatch(body,/data-settings-page="saves"|id="controls-model"/);
  assert.match(body,/id="game-speed"/);
});
