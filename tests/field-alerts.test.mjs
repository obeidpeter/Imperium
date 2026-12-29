import test from 'node:test';
import assert from 'node:assert/strict';
import {createFieldAlerts} from '../src/ui/field-alerts.js';
import {loadSettings} from '../src/ui/settings.js';
import {OATH} from '../src/data/campaign.js';
import {VOICE_LINES} from '../src/ui/soundscape-data.js';
import {VINE_STICK} from '../src/data/campfire-scenes.js';
import {chapterAudioAssets} from '../src/ui/art.js';
import {battleSoundPlan} from '../src/showcase/battle-sound.js';

test('Legacy levels carry over once. Chapter packs include the exact lines for both witnesses and the returning oath',()=>{
  const old=loadSettings('{"soundtrackVolume":0.2}');
  assert.deepEqual([old.voiceVolume,old.ambienceVolume],[.2,.2]);
  const separate=loadSettings('{"soundtrackVolume":0,"voiceVolume":0.8,"ambienceVolume":1.3}');
  assert.deepEqual([separate.soundtrackVolume,separate.voiceVolume,separate.ambienceVolume],[0,.8,1]);
  assert.equal(VOICE_LINES.oath.text,OATH);assert.equal(VOICE_LINES.instructor.text,VINE_STICK);
  for(const [chapter,id] of [[1,'oath'],[12,'oath'],[3,'lucan'],[3,'sabinus'],[12,'instructor']])
    assert.ok(chapterAudioAssets(chapter).includes('./assets/audio/voice-'+id+'.mp3'));
});

test('The captions still work on mute, unseen enemies stay silent, a wavering line is called once and failed orders always explain why',()=>{
  let time=0;const cues=[],spoken=[];
  const alerts=createFieldAlerts({now:()=>time,cue:k=>{cues.push(k);return false;},say:(text,o)=>spoken.push([text,o])});
  const actor={name:'Foe',id:'boss',hidden:true,alive:true},band={name:'First',side:'ally',strength:40,morale:64,id:'a'};
  const world={actors:[actor],squads:[band,{...band,side:'enemy',morale:15}]},events=[{kind:'champion-telegraph',actorId:'boss',name:'Blow'}];
  alerts.watch(world,events);assert.deepEqual(spoken,[]);
  actor.hidden=false;alerts.watch(world,events);assert.match(spoken.at(-1)[0],/⚠.*step clear/);
  assert.equal(spoken.at(-1)[1].priority,4);
  for(const n of [40,38,41,39,55,36]){band.morale=n;alerts.watch(world,[]);}
  assert.match(spoken.at(-1)[0],/⚑.*First/);
  alerts.refused('No Command');alerts.refused('Too far');assert.match(spoken.at(-1)[0],/×.*Too far/);
  time=1200;alerts.refused('No Command');
  assert.deepEqual(cues,['champion-horn','line-wavers','line-wavers','order-refused','order-refused']);
  assert.equal(new Set(cues.map(k=>JSON.stringify(battleSoundPlan(k).layers))).size,3);
  assert.ok(spoken.every(([,o])=>o.announce&&o.warning));
});
