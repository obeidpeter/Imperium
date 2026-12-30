// Run after npm run build. Development-only asset and worker regression checks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {PRESENTATION_BUDGET as budget} from '../src/ui/presentation-budget.js';
import {CONFIG} from '../src/config.js';
import {BUILD_ONLY,chapterAudioAssets,chapterFlatAssets,splitChapterPack} from '../src/ui/art.js';
import {chapterBodies,chapterHorses,desktopOnlyBodyFiles} from '../src/ui/actor-body-catalog.js';
import {chapterKitFiles,desktopOnlyKitFiles} from '../src/showcase/actor-kit-catalog.js';
import {chapterWorldFiles,desktopOnlyWorldFiles,worldFiles} from '../src/ui/world-catalog.js';

const manifest=JSON.parse(await readFile('docs/asset-manifest.json','utf8'));
for(const asset of manifest.assets){
  const data=await readFile(asset.path);
  assert.equal(data.length,asset.export.bytes,asset.id+' byte count');
  assert.equal(createHash('sha256').update(data).digest('hex'),asset.export.sha256,asset.id+' digest');
}
assert.ok(manifest.assets.filter(a=>a.path.startsWith('assets/portraits/')).reduce((s,a)=>s+a.export.bytes,0)<=400000);
assert.ok(manifest.assets.find(a=>a.id==='frontier-oath').export.bytes<=350000);
console.log('PASS asset manifest integrity and portrait/title budgets');

const code=await readFile('dist/sw.js','utf8'),build=JSON.parse(await readFile('dist/build-report.json','utf8'));
const {CONFIG:builtConfig}=await import('../dist/src/config.js');
assert.equal(builtConfig.saveKey,CONFIG.saveKey,'The built rename must keep the existing campaign store.');
assert.equal(builtConfig.version,build.version);
assert.ok(build.initialGzipBytes<=budget.initialGzipBytes&&build.chapterOneGzipBytes<=budget.chapterOneGzipBytes&&build.completeGzipBytes<=budget.completeGzipBytes);
assert.equal(Object.keys(build.chapterDownloadGzipBytes).length,12);
for(const [chapter,sizes]of Object.entries(build.chapterDownloadGzipBytes)){
  assert.ok(sizes.light2D>0&&sizes.light2D<sizes.view2D,'Chapter '+chapter+' lightweight pack saves bytes');
  if(chapter==='1')assert.ok(sizes.light2D<=budget.chapterOneLightGzipBytes);
  assert.ok(sizes.view3D<=sizes.painted3D&&sizes.view2D<sizes.painted3D&&sizes.painted3D<=budget.chapterGroupGzipBytes,'Chapter '+chapter+' download '+JSON.stringify(sizes));
  if(chapter==='1')assert.equal(sizes.view3D,build.chapterOneGzipBytes,'Chapter I as the budget counts it');
}
assert.equal(build.chapterDownloadGzipBytes[1].view2D,build.chapterOneFlatGzipBytes);
assert.equal(build.largestChapterGzipBytes,Math.max(...Object.values(build.chapterDownloadGzipBytes).flatMap(Object.values)));
assert.equal(Object.keys(build.chapterAssets).length,12);
for(const paths of Object.values(build.chapterAssets))for(const path of paths)assert.ok(build.initialAssets.includes(path)||build.deferredAssets.includes(path),path);
for(const path of [...build.initialAssets,...build.deferredAssets].filter(path=>path.startsWith('./assets/')))assert.ok(manifest.assets.some(asset=>'./'+asset.path===path),'Missing provenance: '+path);
console.log('PASS declared startup/chapter1/per-chapter/campaign budgets, chapter groups and bundled asset provenance');
const audioPaths=manifest.assets.filter(a=>a.path.startsWith('assets/audio/')).map(a=>'./'+a.path);
assert.equal(audioPaths.length,18,'All original generated audio files have provenance');
for(const path of audioPaths){assert.ok(build.deferredAssets.includes(path),'Audio stays out of installation: '+path);assert.ok(!build.initialAssets.includes(path));}
for(let chapter=1;chapter<=12;chapter++){
  const bundled=build.chapterAssets[chapter].filter(path=>path.startsWith('./assets/audio/'));
  assert.deepEqual([...bundled].sort(),[...chapterAudioAssets(chapter)].sort(),'Chapter '+chapter+' audio set');
}
assert.ok(build.chapterAssets[2].includes('./assets/audio/ambience-rain.mp3'));
for(const n of [5,6,9])assert.ok(build.chapterAssets[n].includes('./assets/audio/ambience-dry.mp3'));
assert.ok(!build.chapterAssets[1].includes('./assets/audio/music-council.mp3'));
console.log('PASS complete audio provenance, deferred installation and chapter-specific soundscape groups');
const base='https://imperium.test/',handlers={},stores=new Map(),messages=[];
const normalize=p=>new URL(typeof p==='string'?p:p.url,base).href;
const cacheName='imperium:'+base+':'+build.revision;
let failing=null,offline=false;
const bytesFor=path=>readFile(new URL('../dist/'+path,import.meta.url));
const fetcher=async p=>{
  const url=normalize(p);
  if(offline||url===failing)throw Error('network unavailable');
  assert.ok(url.startsWith(base));
  return new Response(await bytesFor(url.slice(base.length)),{status:200});
};
async function checkFile(response,path){
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha(new Uint8Array(await response.arrayBuffer())),sha(await bytesFor(path)),path);
}
function cache(name){
  if(!stores.has(name))stores.set(name,new Map());const map=stores.get(name);
  return {match:async p=>map.get(normalize(p))?.clone(),put:async(p,r)=>map.set(normalize(p),r.clone()),add:async p=>{const r=await fetcher(p);map.set(normalize(p),r)},addAll:async ps=>{for(const p of ps){const r=await fetcher(p);map.set(normalize(p),r)}},keys:async()=>[...map.keys()]};
}
const caches={open:async n=>cache(n),keys:async()=>[...stores.keys()],delete:async n=>stores.delete(n)};
const client={postMessage:m=>messages.push(m)};
const self={registration:{scope:base},location:{origin:new URL(base).origin},clients:{matchAll:async()=>[client],claim:async()=>{}},addEventListener:(n,f)=>handlers[n]=f};
vm.runInNewContext(code,{self,crypto:webcrypto,caches,fetch:fetcher,URL,Request,Response,console});
async function event(name,data={}){let promise;handlers[name]({...data,waitUntil:p=>{promise=p},respondWith:p=>{promise=p}});return promise;}
await event('install');
assert.equal(stores.get(cacheName).size,build.initialFiles);
assert.ok(!stores.get(cacheName).has(normalize('./assets/portraits/hero-emperor.webp')));
assert.ok(build.showcaseAssets.includes('./showcase/index.html'));
assert.ok(build.showcaseAssets.includes('./vendor/three/three.module.js'));
assert.ok(build.showcaseAssets.includes('./vendor/three/three.core.js'));
assert.ok(build.showcaseAssets.includes('./vendor/three/LICENSE'));
for(const path of build.showcaseAssets){
  assert.ok(!build.initialAssets.includes(path),'3D study leaked into initial shell: '+path);
  assert.ok(!stores.get(cacheName).has(normalize(path)),'3D study downloaded at installation: '+path);
}
const standalone=path=>path.startsWith('./showcase/')||path==='./src/showcase/showcase.css';
const retiredCharacterAtlas='./assets/showcase/character-materials-v015.webp';
const retiredAssets=[retiredCharacterAtlas,'./assets/showcase/earth.webp','./assets/showcase/stone.webp','./assets/showcase/timber.webp'];
const activeAtlases=['./assets/showcase/character-materials-v016.webp','./assets/showcase/foliage-v016.webp','./assets/textures/complexion-male-v018.webp'];
// Historical artwork remains part of the complete package, but is not a
// dependency of a current actor or a cold chapter restore.
assert.ok(build.showcaseAssets.includes(retiredCharacterAtlas),'Complete 3D inventory retains the historical character atlas');
assert.ok(build.deferredAssets.includes(retiredCharacterAtlas),'Historical atlas stays in the complete deferred pack');
assert.deepEqual(await readFile('dist/'+retiredCharacterAtlas.slice(2)),await readFile(retiredCharacterAtlas.slice(2)),'Built historical atlas preserves its source bytes');
for(const path of activeAtlases)assert.ok(build.showcaseAssets.includes(path),'Active atlas omitted from the complete inventory: '+path);
const femaleAssets=['./assets/models/roman-woman-v018.glb','./assets/textures/complexion-female-v018.webp'];
for(const path of femaleAssets)assert.ok(build.showcaseAssets.includes(path)&&build.deferredAssets.includes(path),'Complete deferred inventory retains female resources: '+path);
// A world asset belongs to the chapters the world catalog names. The web build leaves out the
// files no web chapter carries (the desktop app has them all), so they are neither built nor listed there.
const world=new Set(worldFiles().map(file=>'./'+file));
const desktopOnly=new Set(build.target==='desktop'?[]:desktopOnlyWorldFiles().map(file=>'./'+file));
// So are the bodies no chapter's web download carries (actor-body-catalog.js).
const desktopOnlyBodies=build.target==='desktop'?[]:desktopOnlyBodyFiles().map(file=>'./'+file);
// And the kit no chapter's web download carries (actor-kit-catalog.js: G2's standards).
const desktopOnlyKit=build.target==='desktop'?[]:desktopOnlyKitFiles().map(file=>'./'+file);
assert.equal(build.desktopOnlyFiles,desktopOnly.size+desktopOnlyBodies.length+desktopOnlyKit.length,'Desktop-only world files, bodies and kit left out of the web build');
for(const path of [...desktopOnlyBodies,...desktopOnlyKit])assert.ok(!existsSync('dist/'+path.slice(2))&&![...build.initialAssets,...build.deferredAssets,...Object.values(build.chapterAssets).flat()].includes(path),'Desktop-only body or kit left out of the web build: '+path);
// A generated character body belongs to the chapters whose figures wear it.
const characterBody=path=>/^\.\/assets\/models\/characters\/([\w-]+)\.glb$/.exec(path)?.[1];
// A generated horse belongs to the chapters whose riders ride it.
const generatedHorse=path=>/^\.\/assets\/models\/horses\/([\w-]+)\.glb$/.exec(path)?.[1];
// A piece of generated kit belongs to the chapters whose figures wear or carry it.
const kitFile=path=>/^\.\/assets\/models\/kit\/[\w-]+\.glb$/.test(path);
const shared3D=build.showcaseAssets.filter(path=>!femaleAssets.includes(path)&&!standalone(path)&&!retiredAssets.includes(path)&&!world.has(path)&&!characterBody(path)&&!generatedHorse(path)&&!kitFile(path)&&!BUILD_ONLY.includes(path));
for(const path of BUILD_ONLY)assert.ok(build.deferredAssets.includes(path)&&Object.values(build.chapterAssets).every(paths=>!paths.includes(path)),'Only the complete download carries '+path);
for(const path of ['./vendor/three/addons/libs/basis/basis_worker.js','./vendor/three/addons/libs/basis/basis_transcoder.wasm','./vendor/three/addons/libs/meshopt_decoder.module.js'])assert.ok(shared3D.includes(path),'Every chapter decodes compressed models: '+path);
for(const [chapter,paths]of Object.entries(build.chapterAssets))for(const path of shared3D)assert.ok(paths.includes(path),'Chapter '+chapter+' omitted shared 3D resource: '+path);
for(const path of world){
  if(desktopOnly.has(path)){
    assert.ok(!existsSync('dist/'+path.slice(2))&&![...build.initialAssets,...build.deferredAssets,...Object.values(build.chapterAssets).flat()].includes(path),'Desktop-only world asset left out of the web build: '+path);
    continue;
  }
  assert.ok(build.deferredAssets.includes(path),'World asset built and deferred: '+path);
  for(const [chapter,paths]of Object.entries(build.chapterAssets))assert.equal(paths.includes(path),chapterWorldFiles(Number(chapter),{desktop:build.target==='desktop'}).includes(path.slice(2)),'Chapter '+chapter+' and world asset '+path);
}
assert.deepEqual(build.deferredAssets.filter(path=>path.startsWith('./assets/models/chapters/')&&!world.has(path)),[],'Every chapter model is in the world catalog');
for(const path of build.showcaseAssets.filter(characterBody))for(const [chapter,paths]of Object.entries(build.chapterAssets))assert.equal(paths.includes(path),chapterBodies(Number(chapter),{desktop:build.target==='desktop'}).includes(characterBody(path)),'Chapter '+chapter+' and character body '+path);
for(const path of build.showcaseAssets.filter(kitFile))for(const [chapter,paths]of Object.entries(build.chapterAssets))assert.equal(paths.includes(path),chapterKitFiles(Number(chapter),{desktop:build.target==='desktop'}).includes(path.slice(2)),'Chapter '+chapter+' and kit '+path);
for(const path of build.showcaseAssets.filter(generatedHorse))for(const [chapter,paths]of Object.entries(build.chapterAssets))assert.equal(paths.includes(path),chapterHorses(Number(chapter)).includes(generatedHorse(path)),'Chapter '+chapter+' and generated horse '+path);
for(const [chapter,paths]of Object.entries(build.chapterAssets)){
  for(const path of femaleAssets)assert.ok(paths.includes(path),'Every chapter carries the woman\'s figure (Syra keeps the camp from Chapter I): '+path);
  assert.ok(!paths.includes(retiredCharacterAtlas),'Chapter '+chapter+' still downloads the superseded atlas');
  for(const path of activeAtlases)assert.ok(paths.includes(path),'Chapter '+chapter+' omitted active atlas: '+path);
}
for(const path of build.showcaseAssets.filter(standalone))assert.ok(!Object.values(build.chapterAssets).flat().includes(path),'Standalone study page entered campaign cache: '+path);
console.log('PASS active chapter atlases exclude superseded artwork while the complete inventory preserves its exact bytes');
await event('message',{data:'offline-status',source:client});
assert.equal(messages.at(-1).type,'offline-progress');
console.log('PASS shell-only install and truthful partial status');

failing=normalize('./src/showcase/stage.js');
await event('message',{data:{type:'cache-chapter',chapter:11},source:client});
assert.equal(messages.at(-1).ready,false,'A cold later chapter must not claim readiness with missing renderer code');
failing=null;await event('message',{data:{type:'cache-chapter',chapter:11},source:client});
assert.equal(messages.at(-1).ready,true);
for(const path of shared3D)assert.ok(stores.get(cacheName).has(normalize(path)),'Cold Senate restore omitted: '+path);
for(const path of femaleAssets)assert.ok(stores.get(cacheName).has(normalize(path)),'Cold Senate restore omitted female resource: '+path);
assert.ok(!stores.get(cacheName).has(normalize(retiredCharacterAtlas)),'Cold Senate restore must not fetch historical character artwork');
assert.ok(!stores.get(cacheName).has(normalize('./assets/scenes/danube.webp')),'Cold later restore must not require opening chapter art');
console.log('PASS cold Chapter XI restore retries missing shared renderer and caches its own complete resource group');

const first=splitChapterPack(build.chapterAssets[1]);
const uncached=first.scenery.filter(path=>!stores.get(cacheName).has(normalize(path)));
assert.ok(uncached.length>0);
await event('message',{data:{type:'cache-chapter',chapter:1,view:'2d'},source:client});
assert.equal(messages.at(-1).view,'2d');assert.equal(messages.at(-1).ready,true);
for(const path of [...first.shared,...chapterFlatAssets(1)])assert.ok(stores.get(cacheName).has(normalize(path)),path);
for(const path of uncached)assert.ok(!stores.get(cacheName).has(normalize(path)),'2D loaded scenery: '+path);
await event('message',{data:{type:'offline-status',chapter:1,view:'painted'},source:client});
assert.equal(messages.at(-1).ready,false,'Painted 3D still needs the chapter scenery');
console.log('PASS 2D caches shared dependencies and tactical art without preloading 3D scenery');

await event('message',{data:{type:'cache-chapter',chapter:1},source:client});
assert.equal(messages.at(-1).type,'chapter-offline');assert.equal(messages.at(-1).ready,true);
for(const path of first.scenery)assert.ok(stores.get(cacheName).has(normalize(path)),path);
await event('message',{data:{type:'offline-status',chapter:1,view:'painted'},source:client});
assert.equal(messages.at(-1).ready,true,'Switching from tactical to 3D also completes the painted view');
assert.ok(!stores.get(cacheName).has(normalize('./assets/portraits/hero-emperor.webp')));
assert.ok(!messages.some(m=>m.type==='offline-ready'));
console.log('PASS chapter 1 caches separately and never claims all chapters are offline');
for(const path of chapterAudioAssets(1))assert.ok(stores.get(cacheName).has(normalize(path)),'Opening chapter omitted audio: '+path);

for(const path of shared3D)assert.ok(stores.get(cacheName).has(normalize(path)),'Chapter I failed to cache 3D dependency: '+path);
assert.ok(!stores.get(cacheName).has(normalize(retiredCharacterAtlas)),'Chapter I must not fetch historical character artwork');
for(const path of build.showcaseAssets.filter(standalone))assert.ok(!stores.get(cacheName).has(normalize(path)),'Chapter I downloaded standalone study page: '+path);
offline=true;
for(const path of shared3D){const resource=await event('fetch',{request:{method:'GET',url:normalize(path),mode:'cors'}});await checkFile(resource,path);}
offline=false;
const studyPage=await event('fetch',{request:{method:'GET',url:normalize('./showcase/index.html'),mode:'navigate'}});
await checkFile(studyPage,'./showcase/index.html');
console.log('PASS chapter-cached shared 3D dependencies survive offline reads; standalone page stays deferred until requested');

await cache('sacramentum-5c7fa4c3da91').put('./index.html',new Response('OLD TITLE'));
await cache('sacramentum-5c7fa4c3da91').put('./assets/portraits/hero-emperor.webp',new Response('OLD ART'));
const fresh=await event('fetch',{request:{method:'GET',url:normalize('./assets/portraits/hero-emperor.webp'),mode:'cors'}});
await checkFile(fresh,'./assets/portraits/hero-emperor.webp');
console.log('PASS version-scoped lookup ignores old artwork');

failing=normalize(build.deferredAssets.find(p=>p.startsWith('./assets/')&&!stores.get(cacheName).has(normalize(p))));
await event('message',{data:'cache-campaign',source:client});
assert.equal(messages.at(-1).type,'offline-progress');
assert.ok(messages.some(m=>m.type==='offline-error'));
assert.ok(!messages.some(m=>m.type==='offline-ready'));
console.log('PASS failed deferred fetch does not claim offline readiness');

failing=null;await event('message',{data:'cache-campaign',source:client});
assert.equal(messages.at(-1).type,'offline-ready');
assert.equal(messages.at(-1).completed,build.files);
console.log('PASS retry completes all deferred assets and reports readiness');

offline=true;
const response=await event('fetch',{request:{method:'GET',url:base,mode:'navigate'}});
await checkFile(response,'./index.html');
for(const path of build.showcaseAssets)assert.ok(stores.get(cacheName).has(normalize(path)),'Complete download omitted 3D dependency: '+path);
const historicalAtlas=await event('fetch',{request:{method:'GET',url:normalize(retiredCharacterAtlas),mode:'cors'}});
await checkFile(historicalAtlas,retiredCharacterAtlas);
for(const path of audioPaths){const audio=await event('fetch',{request:{method:'GET',url:normalize(path),mode:'cors'}});await checkFile(audio,path);}
const offlineStudy=await event('fetch',{request:{method:'GET',url:normalize('./showcase/'),mode:'navigate'}});
await checkFile(offlineStudy,'./showcase/index.html');
console.log('PASS server-unavailable navigation uses current shell cache');

assert.ok(!code.includes('skipWaiting('));await event('activate');
assert.ok(!stores.has('sacramentum-5c7fa4c3da91'));
await cache('imperium-5c7fa4c3da91').put('./index.html',new Response('OLD IMPERIUM'));
await cache('unrelated-game').put('./index.html',new Response('UNRELATED'));
const currentCount=stores.get(cacheName).size;await event('activate');
assert.ok(!stores.has('imperium-5c7fa4c3da91'));assert.equal(stores.get(cacheName).size,currentCount);
assert.equal(await(await cache('unrelated-game').match('./index.html')).text(),'UNRELATED');
console.log('PASS both-brand activation cleanup preserves the current edition and unrelated caches; no forced skipWaiting');
