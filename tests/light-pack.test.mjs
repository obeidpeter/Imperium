import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {lightModules,moduleClosure,staticImportClosure} from '../scripts/module-closure.mjs';
import {loadSettings} from '../src/ui/settings.js';
import {packView,chooseView,lightPack,ensureView} from '../src/ui/light-pack.js';
import {chapterAssets,chapterAudioAssets,chapterOfflineAssets,chapterFlatAssets,viewDecodes,splitChapterPack,TACTICAL_2D_ONLY} from '../src/ui/art.js';
import {recruitChoices,kitPanel} from '../src/ui/soldier-views.js';
import {newGame} from '../src/core/game.js';

test('existing inspections keep their regular 2D models and opt-in is explicit',()=>{
  for(const stored of [{battleView:'2d'},{battleView:'2d',lightPack:'yes'},{battleView:'3d',lightPack:true}]){
    const s=loadSettings(JSON.stringify(stored));
    assert.equal(lightPack(s),false);assert.equal(packView(s),stored.battleView);
    assert.ok(chooseView(s,'light'));assert.equal(s.battleView,'2d');assert.equal(packView(loadSettings(JSON.stringify(s))),'light');
    assert.ok(!chooseView(s,'bad'));assert.equal(packView(s),'light');
    assert.ok(chooseView(s,'2d'));assert.equal(packView(s),'2d');
    s.figureStyle='painted';chooseView(s,'3d');assert.equal(packView(s),'painted');assert.equal(packView(s,true),'2d');
  }
});
test('rank portraits never present drag or rotation controls, inventory retains the actual equipped items',()=>{
  const s=newGame('Aurelius',37,{featureEdition:35,missions:true,progression:true});
  const html=kitPanel(s,{light:true});
  assert.match(html,/data-cmd="download-models"/);assert.match(html,/Equipped items/);
  for(const body of [html,recruitChoices({light:true})]){
    assert.match(body,/hero-recruit.webp/);assert.doesNotMatch(body,/data-soldier-preview|data-preview-turn/);
  }
  assert.match(kitPanel(s),/data-soldier-preview/);
});
test('each lightweight chapter keeps its own portraits, tactical art, voices, dynamic code and no 3D materials',()=>{
  const scripts=['./src/showcase/flat-stage.js','./src/showcase/realtime-field.js','./src/showcase/actor-kit.js'];
  for(let n=1;n<=12;n++){
    const {light}=splitChapterPack(chapterOfflineAssets(n,[...scripts,'./assets/textures/complexion-male-v018.webp',
      './assets/models/roman-human-v017.glb','./assets/showcase/character-materials-v016.webp']));
    const pack=new Set([...light,...chapterFlatAssets(n)]);
    for(const f of [...scripts,...chapterAssets(n),...chapterAudioAssets(n)])assert.ok(pack.has(f),n+' '+f);
    assert.ok(light.every(f=>!/^\.\/assets\/(models|textures|showcase)\//.test(f)));
    const paint=chapterFlatAssets(n).filter(p=>viewDecodes(p,{painted:true}));
    assert.ok(TACTICAL_2D_ONLY.every(p=>!paint.includes(p)&&pack.has(p)));
  }
});
test('every tactical download follows dynamic scenes but leaves the 3D engine out',async()=>{
  const root=fileURLToPath(new URL('../',import.meta.url)),entry='src/ui/app.js';
  const [tactical,all,shell]=await Promise.all([lightModules(root),moduleClosure(root,entry),staticImportClosure(root,entry)]);
  for(const name of ['realtime-field','flat-stage','field-scene'])assert.ok(tactical.has('./src/showcase/'+name+'.js'),name);
  for(const name of ['stage','live-figures','soldier-preview','ceremony']){
    const path='./src/showcase/'+name+'.js';
    assert.ok(all.includes(path),name);assert.ok(!tactical.has(path),name);
  }
  assert.ok(all.some(path=>path.startsWith('./vendor/three/')));
  assert.ok([...tactical].every(path=>!path.startsWith('./vendor/')));
  for(let chapter=1;chapter<=12;chapter++){
    const {light,shared}=splitChapterPack(chapterOfflineAssets(chapter,all),tactical);
    for(const path of all.filter(p=>!shell.includes(p)&&p.startsWith('./src/showcase/'))){
      assert.equal(light.includes(path),tactical.has(path),chapter+' '+path);
      assert.ok(shared.includes(path),chapter+' '+path);
    }
    assert.ok(light.every(path=>!path.startsWith('./vendor/')));
  }
});
test('model requests check chapter, view, current worker and readiness before switching',async()=>{
  const sent=[],messages=new EventTarget(),worker={postMessage:m=>sent.push(m)};
  const message=(data,source=worker)=>messages.dispatchEvent(Object.assign(new Event('message'),{source,data:{type:'chapter-offline',chapter:5,view:'2d',...data}}));
  const options={worker,messages,chapter:5,view:'2d'};
  let percent=null;
  const first=ensureView({...options,onProgress:n=>{percent=n;}});
  message({ready:true},{});message({ready:true,view:'light'});message({chapter:1,ready:true});
  message({percent:43});assert.equal(percent,43);message({type:'offline-error'});
  assert.equal(await first,false);message({percent:90});assert.equal(percent,43);
  const second=ensureView(options);message({ready:true});assert.ok(await second);
  assert.deepEqual(sent[0],{type:'cache-chapter',chapter:5,view:'2d',flat:true});
  assert.equal(await ensureView({...options,timeout:1}),false);
});
