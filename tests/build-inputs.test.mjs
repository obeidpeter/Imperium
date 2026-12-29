import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const run=promisify(execFile);
const script=fileURLToPath(new URL('../scripts/build.mjs',import.meta.url));

test('edition filters cannot follow a linked asset tree into the source',async t=>{
  const root=await mkdtemp(join(tmpdir(),'imperium-build-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'package.json'),JSON.stringify({name:'imperium'}));
  for(const name of ['index.html','icon.svg','manifest.webmanifest'])await writeFile(join(root,name),'');
  for(const name of ['icons','src','showcase','vendor','assets','original'])await mkdir(join(root,name));
  const source=join(root,'original');
  await mkdir(join(source,'characters'));
  const model=join(source,'characters','camp-porter.glb');
  await writeFile(model,'desktop original');
  await symlink(source,join(root,'assets','models'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(run(process.execPath,[script],{cwd:root}),error=>{
    assert.match(error.stderr,/linked build input with a copy: assets[\\/]models/);
    return true;
  });
  assert.equal(await readFile(model,'utf8'),'desktop original');
  await assert.rejects(readFile(join(root,'dist','assets','models','characters','camp-porter.glb')),{code:'ENOENT'});
});
