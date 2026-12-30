// Verify a local package, including a cross-built one. Native launch and
// platform-specific behaviour are checked separately in desktop-smoke.mjs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir,stat,open} from 'node:fs/promises';
import {join} from 'node:path';

const target=process.argv[2]??(process.platform==='win32'?'win':process.platform);
assert.ok(['win','linux'].includes(target),'Use win or linux');
const windows=target==='win',dir=join('desktop','out',target+'-unpacked');
const resources=join(dir,'resources'),archive=join(resources,'app.asar'),game=join(resources,'game');
const asar=createRequire(new URL('../desktop/package.json',import.meta.url))('@electron/asar');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const source=await json('desktop/package.json'),build=await json('dist-desktop/build-report.json');
const packaged=JSON.parse(asar.extractFile(archive,'package.json'));
assert.equal(packaged.version,source.version);assert.equal(source.version,build.version);
assert.equal(build.edition,'full');assert.equal(build.target,'desktop');
assert.equal(packaged.main,source.main);assert.equal(packaged.steamAppId,source.steamAppId);

// Keep store art, Steam depot manifests, developer notes and other build
// outputs out of the consumer app. Compare the actual shell code as well.
const shell=source.build.files.filter(s=>!s.startsWith('!'));
const list=asar.listPackage(archive).map(p=>p.replaceAll('\\','/').replace(/^\//,''));
assert.deepEqual(list.filter(s=>!s.includes('/')&&s!=='node_modules').sort(),shell.sort(),'Unexpected files in the desktop shell');
for(const file of shell){
  if(file==='package.json')continue;
  assert.ok(asar.extractFile(archive,file).equals(await readFile(join('desktop',file))),file+' differs from source');
}
const binding=join(resources,'app.asar.unpacked','node_modules','steamworks.js');
const native=join(binding,'dist',windows?'win64':'linux64');
assert.deepEqual(await readdir(join(binding,'dist')),[windows?'win64':'linux64']);
const required=windows?['steam_api64.dll','steamworksjs.win32-x64-msvc.node']:['libsteam_api.so','steamworksjs.linux-x64-gnu.node'];
for(const path of [join(dir,'LICENSE.electron.txt'),join(dir,'LICENSES.chromium.html'),join(binding,'LICENSE'),...required.map(f=>join(native,f))]){
  assert.ok((await stat(path)).size>0,path);
}
const binary=await open(join(dir,windows?'Imperium.exe':'imperium'),'r');
try{
  const header=Buffer.alloc(4);
  await binary.read(header,0,4,0);
  if(windows)assert.equal(header.toString('ascii',0,2),'MZ');
  else assert.equal(header.toString('hex'),'7f454c46');
}finally{await binary.close();}

const files=async folder=>(await readdir(folder,{recursive:true,withFileTypes:true}))
  .filter(entry=>entry.isFile()).map(e=>join(e.parentPath,e.name).slice(folder.length+1)).sort();
const paths=(await files('dist-desktop')).filter(p=>p!=='build-report.json');
assert.equal(paths.length,build.files);
assert.deepEqual(await files(game),paths,'Packaged game inventory differs from the desktop release');
let bytes=0;
for(const file of paths){
  const original=await readFile(join('dist-desktop',file));
  assert.ok(original.equals(await readFile(join(game,file))),file+' differs from the desktop release');
  bytes+=original.length;
}
assert.equal(bytes,build.bytes);
console.log(JSON.stringify({target,version:packaged.version,revision:build.revision,gameFiles:paths.length,gameBytes:bytes,
  shellBytes:(await stat(archive)).size,storeAssets:0,steamBinding:required,steamConfigured:!!packaged.steamAppId}));
