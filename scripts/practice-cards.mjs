// Regenerate in a clean checkout. Both starts are earned by the same soldier
// through the public campaign commands. The files contain no player's data.
import {writeFile,readFile} from 'node:fs/promises';
import {strict as assert} from 'node:assert';
import {rehearse,strategies} from './career-strategies.mjs';
import * as G from '../src/core/game.js';

const data={};
for(const seed of [137,275,831]){
  rehearse(strategies.find(p=>p.name==='Senate'),seed,'standard',{name:'Gaius Marcellus',onSave(s,id){
    if(!['ch8-ferry','ch11-accounts'].includes(id))return;
    assert.equal(s.phase,'camp');assert.equal(G.getChapter(s).encounters[s.encounterIndex].id,id);
    const key=(id==='ch8-ferry'?'FORD':'VOTE')+'-'+seed;
    data[key]=G.deserialize(G.serialize(s));console.log(key,s.supplies,s.history.length);
  }});
}
assert.equal(Object.keys(data).length,6);
const url=new URL('../src/data/practice-cards.js',import.meta.url);
const body='// Generated from legal Standard Senate careers by node scripts/practice-cards.mjs.\n'+
  'export const PRACTICE_CARDS=Object.freeze({\n'+Object.entries(data).map(([k,v])=>'  "'+k+'":'+JSON.stringify(v)).join(',\n')+'\n});\n';
if(process.argv.includes('--check'))assert.ok(await readFile(url,'utf8')===body,'Regenerate the practice cards');
else await writeFile(url,body);
