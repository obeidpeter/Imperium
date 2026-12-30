// Portable facilitator sheet. Use the same public commands and the same
// witness as the campaign UI check. No copy of the player's local record.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {strict as assert} from 'node:assert';
import {rehearse,strategies} from './career-strategies.mjs';
import {saveCode,restoreCode} from '../src/ui/storage.js';
import * as G from '../src/core/game.js';

const list=new Map([
  ['promotion-3','III · The pay chest'],
  ['ch5-mine','V · Orders at the mine'],
  ['ch7-council','VII · The Milan council'],
  ['ch8-ferry','VIII · The convoy'],
  ['ch11-accounts','XI · The inquiry'],
  ['ch12-confrontation','XII · The last approach'],
  ['promotion-12','XII · First decree']
]);
const build=JSON.parse(await readFile('dist/build-report.json','utf8'));
assert.equal(build.edition,'full','Build the full game first');
const states=new Map();
const route=rehearse(strategies.find(s=>s.name==='Relief'),275,'standard',{name:'Gaius Marcellus',
  onSave(s,id){if(list.has(id))states.set(id,G.serialize(s));}});
assert.equal(route.rank,'Augustus');
const files=[];
for(const [id,label] of list){
  const json=states.get(id);assert.ok(json,'Missing '+id);
  const s=G.deserialize(json);
  if(id.startsWith('promotion-')){
    assert.equal(id,'promotion-'+s.chapter);assert.equal(s.phase,'promotion');
    if(s.chapter===3)assert.equal(G.payHearing(s).witness,'Lucan');
  }else{
    assert.equal(s.phase,'camp');assert.equal(G.getChapter(s).encounters[s.encounterIndex].id,id);
    assert.equal(s.payRoll.seal,'double');assert.equal(s.payRoll.witness,'lucan');
    if(id==='ch11-accounts')assert.match(G.rollHistory(s).join(' '),/Lucan gave public evidence/);
  }
  const code=await saveCode(s);
  assert.equal(G.serialize(await restoreCode(code)),G.serialize(s),'Portable checkpoint '+id);
  files.push({id,label,code});
}
const out=resolve('tests/visual-results/playtest/Imperium-playtest.html');
const load=f=>readFile(new URL(f,import.meta.url),'utf8');
const js=await load('playtest-observer.mjs');
const html=(await load('playtest-observer.html'))
  .replace('/*data*/',()=>JSON.stringify({build:build.revision,version:build.version,files}).replaceAll('<','\\u003c'))
  .replace('/*observer*/',()=>js);
await mkdir(dirname(out),{recursive:true});
await writeFile(out,html);
console.log('Verified',files.length,'earned full-game checkpoints for',build.revision,'in',out);
