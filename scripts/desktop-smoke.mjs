// npm run smoke:desktop: the desktop app for Steam (desktop/; docs/desktop.md) in Electron, driven through its visible
// interface by Playwright. Build first (npm run build:desktop) and install the app's packages (cd desktop && npm ci).
// On Linux without a display, run it under xvfb-run, as CI does.
//  1. The app opens on its own origin, app://imperium, with the bridge and without a service worker; the title page and
//     Settings speak of the installed game (no "Free browser play", no offline section, a Fullscreen setting).
//  2. New Game through the visible panel reaches the first camp, and the save is written as a file.
//  3. The Menu's Quit closes the app after the save.
//  4. Relaunched with only the save file (the profile's own storage deleted, as after a reinstall or on a second PC
//     through Steam Cloud), it offers to continue the same chronicle.
//  5. Closing the native window during a running drill keeps the latest battle tick through relaunch.
// No request may leave app://imperium (data: and blob: URLs are the page's own).
// PLAYWRIGHT_MODULE as for the other checks; SMOKE_CPU_THROTTLE slows the page as theirs do.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {existsSync,readFileSync,readdirSync,rmSync,mkdirSync,writeFileSync,rmdirSync,renameSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isAbsolute,join} from 'node:path';
import {passStory,throttleCpu} from './ui-smoke-navigation.mjs';

let pw;
for(const p of [process.env.PLAYWRIGHT_MODULE,'playwright'].filter(Boolean))try{const m=await import(isAbsolute(p)?pathToFileURL(p).href:p);pw=m._electron?m:m.default;break;}catch{}
assert.ok(pw?._electron,'Set PLAYWRIGHT_MODULE to an installed Playwright.');
const desktopDir=fileURLToPath(new URL('../desktop/',import.meta.url)),gameDir=fileURLToPath(new URL('../dist-desktop/',import.meta.url));
const out=fileURLToPath(new URL('../tests/visual-results/desktop/',import.meta.url)),userData=join(out,'user-data');
// DESKTOP_APP=packaged drives the packaged app (npm run package:linux or package:win in desktop/), which serves the
// game from its own resources folder; otherwise the repository's Electron runs desktop/ on dist-desktop/.
// Chromium refuses to run as root with its sandbox (a container); everywhere else the sandbox stays on.
const packaged=process.env.DESKTOP_APP==='packaged',sandbox=process.getuid?.()===0?['--no-sandbox']:[];
assert.ok(packaged||existsSync(join(gameDir,'index.html')),'Build first: npm run build:desktop');
// Only the repository's Electron is needed (requiring it downloads its binary when it is missing).
let electronPath;if(!packaged)try{electronPath=createRequire(join(desktopDir,'package.json'))('electron');}catch{}
assert.ok(packaged||electronPath&&existsSync(electronPath),'Install the desktop app’s packages first: cd desktop && npm ci');
rmSync(out,{recursive:true,force:true});mkdirSync(userData,{recursive:true});

const packagedApp=join(desktopDir,'out',process.platform==='win32'?'win-unpacked/Imperium.exe':'linux-unpacked/imperium');
if(packaged)assert.ok(existsSync(packagedApp),`Package the app first: cd desktop && npm run package:${process.platform==='win32'?'win':'linux'}`);
const executable=packaged?packagedApp:electronPath,args=packaged?sandbox:[desktopDir,...sandbox];
const report={method:`Automated Electron (Playwright) on the ${packaged?'packaged app':'desktop build in the repository’s Electron'}, through the visible interface`,checks:[],requests:[],errors:[]};
const outside=url=>!/^(app:\/\/imperium\/|data:|blob:|about:blank|devtools:)/.test(url);
const env={...process.env,IMPERIUM_USER_DATA:userData,...(packaged?{}:{IMPERIUM_GAME_DIR:gameDir})};
const liveApps=[];
async function waitForFullscreen(app,page,expected){
  // waitForFunction treats a Promise as truthy before it resolves. Await the
  // bridge result explicitly so false cannot accidentally pass the assertion.
  const deadline=Date.now()+10000;
  const handle=process.platform==='linux'?await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getNativeWindowHandle().toString('hex')):null;
  const id=handle?`0x${Buffer.from(handle,'hex').readUInt32LE().toString(16)}`:null;
  for(;;){
    const bridge=await page.evaluate(()=>window.imperiumDesktop.window.isFullscreen());
    const fullscreen=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isFullScreen());
    // On X11, also wait for the window manager to acknowledge the request.
    const native=id?spawnSync('xprop',['-id',id,'_NET_WM_STATE'],{encoding:'utf8',timeout:5000}):null;
    if(native)assert.equal(native.status,0,`Read X11 window state: ${native.error?.message||native.stderr}`);
    if(bridge===expected&&fullscreen===expected&&(!native||native.stdout.includes('_NET_WM_STATE_FULLSCREEN')===expected))return;
    if(Date.now()>=deadline)throw Error(`Fullscreen did not settle to ${expected}: bridge=${bridge}, Electron=${fullscreen}; ${native?.stdout??''}`);
    await new Promise(resolve=>setTimeout(resolve,25));
  }
}
async function nativeShortcut(app,keyCode,modifiers=[]){
  // CDP page.keyboard bypasses Electron's before-input-event handler. Send real
  // Electron input to the focused window, without calling the toggle directly.
  await app.evaluate(async({BrowserWindow},shortcut)=>{
    const win=BrowserWindow.getAllWindows()[0],deadline=Date.now()+10000;
    win.focus();
    while(!win.isFocused()){
      if(Date.now()>=deadline)throw Error('The native window did not take keyboard focus');
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    win.webContents.focus();
    win.webContents.sendInputEvent({type:'keyDown',...shortcut});
    win.webContents.sendInputEvent({type:'keyUp',...shortcut});
  },{keyCode,modifiers});
}
async function launch(label){
  let app;
  try{app=await pw._electron.launch({executablePath:executable,args,env});}
  catch(error){
    // Playwright says only that the process failed to launch: run the app once by itself to show why (on Linux, often
    // Chromium's sandbox, when its setuid helper is not root-owned with mode 4755 and user namespaces are restricted).
    const run=spawnSync(executable,args,{env,encoding:'utf8',timeout:15000});
    const said=[run.error?.message,run.stdout,run.stderr].filter(Boolean).join('\n').split('\n').filter(line=>line.trim()).slice(-15).join('\n');
    throw new Error(`${label}: ${error.message}\nThe app, run by itself, said:\n${said||'(nothing)'}`);
  }
  liveApps.push(app);
  const page=await app.firstWindow();page.setDefaultTimeout(60000);await throttleCpu(page);
  if(process.platform==='linux')await app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0];win.smokeWindowTrace=[];
    const record=event=>win.smokeWindowTrace.push({event,fullscreen:win.isFullScreen(),bounds:win.getBounds(),normal:win.getNormalBounds()});
    for(const name of ['show','enter-full-screen','leave-full-screen','minimize','restore'])win.on(name,()=>record(name));
    win.webContents.on('before-input-event',(_event,input)=>{if(input.key==='F11'||input.key==='Enter')record(`${input.type} ${input.key} alt=${input.alt} repeat=${input.isAutoRepeat}`);});
  });
  page.on('request',request=>{const url=request.url();if(outside(url))report.requests.push(`${label}: ${url}`);});
  page.on('pageerror',error=>report.errors.push(`${label}: ${error.message}`));
  await page.waitForSelector('main');
  // The DOM can be ready while the app is still waiting for its first painted
  // frame before showing the native window. Native window checks need both.
  await app.evaluate(async({BrowserWindow})=>{
    const deadline=Date.now()+60000;
    while(!BrowserWindow.getAllWindows()[0]?.isVisible()){
      if(Date.now()>=deadline)throw Error('The game loaded but its native window was not shown');
      await new Promise(resolve=>setTimeout(resolve,25));
    }
  });
  await waitForFullscreen(app,page,await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isFullScreen()));
  return {app,page};
}
const closed=app=>new Promise(resolve=>app.process().once('exit',resolve));
// Fault-injection uses a separate save name and namespace in the disposable test
// profile. It never opens or changes the player's own chronicle.
async function regressionStore(page,namespace='desktop-save-regression'){
  return page.evaluate(async namespace=>{
    const {createSaveStore}=await import('./src/ui/storage.js');
    window.saveRegression?.close();
    const files=window.imperiumDesktop.saves;
    window.saveRegression=createSaveStore({namespace,mirror:{read:()=>files.read('regression'),readPrevious:()=>files.readPrevious('regression'),write:(text,options)=>files.write('regression',text,options)}});
    const loaded=await window.saveRegression.loadLocal();window.regressionState=loaded.state;return loaded;
  },namespace);
}

try{
  // 1. The app's own origin, bridge and wording.
  {
    const {app,page}=await launch('first launch');
    const facts=await page.evaluate(async()=>({origin:location.origin,bridge:typeof window.imperiumDesktop?.saves?.write,
      steam:await window.imperiumDesktop?.steam?.status?.(),unlocked:await window.imperiumDesktop?.steam?.unlock?.(['ACH_CHAPTER_01']),
      workers:await Promise.resolve(navigator.serviceWorker?.getRegistrations?.()).then(list=>list?.length??0,()=>'unavailable'),footer:document.querySelector('.footer-version')?.textContent??'',
      manifest:!!document.querySelector('link[rel="manifest"]')}));
    assert.equal(facts.origin,'app://imperium');assert.equal(facts.bridge,'function');
    // The app's origin has no service workers at all (Chromium refuses them on it), which is stronger than none registered.
    assert.ok([0,'unavailable'].includes(facts.workers),'No service worker');
    assert.doesNotMatch(facts.footer,/browser/i);assert.equal(facts.manifest,false,'No install manifest');
    // Steam (desktop/steam.cjs) only with a Steam App ID: without one, the bridge says so and unlocks nothing.
    assert.equal(facts.steam?.available,false);assert.match(facts.steam?.reason??'',/No Steam App ID/);assert.deepEqual(facts.unlocked,{available:false,unlocked:[]});
    report.checks.push(`the app opens on app://imperium with its bridge, no service worker (${facts.workers===0?'none registered':'none possible on its origin'}) and no install manifest; without a Steam App ID, Steam is off and unlocks nothing`);

    // Settings: a Window group with Fullscreen, and no offline section on the saves page.
    await page.locator('[data-cmd="settings"]').first().click();await page.locator('#modal[open]').waitFor();
    await page.locator('[data-cmd="settings-section"][data-id="graphics"]').click();
    const box=page.locator('#desktop-fullscreen');await box.waitFor();
    const before=await page.evaluate(()=>window.imperiumDesktop.window.isFullscreen());
    assert.equal(await box.isChecked(),before,'The setting shows the window’s state');
    await box.click();await waitForFullscreen(app,page,!before);
    await box.click();await waitForFullscreen(app,page,before);
    await page.locator('[data-cmd="settings-section"][data-id="saves"]').click();
    assert.equal(await page.locator('#settings-offline-status').count(),0,'No offline section');
    assert.match(await page.locator('#settings-saves').textContent(),/Progress saves on this computer/);
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#modal[open]'));
    report.checks.push('Settings: Fullscreen follows and sets the window; the saves page has no offline section');

    // 2. New Game through the visible panel, to the first camp; the save is a file.
    await page.locator('[data-cmd="new"]').first().click();
    await page.locator('#modal [data-cmd="begin"]').click();
    await page.waitForFunction(()=>window.__realtime?.world()?.kind==='camp'||!!document.querySelector('.camp-page'),null,{timeout:180000});
    await passStory(page,/^The Oath$/);
    await page.waitForFunction(()=>/Chronicle saved/.test(document.querySelector('.save-status')?.textContent??''),null,{timeout:60000});
    const file=join(userData,'saves','campaign.json');assert.ok(existsSync(file),'The chronicle is a file');
    const envelope=JSON.parse(readFileSync(file,'utf8')),name=JSON.parse(envelope.payload).name;
    assert.equal(envelope.format,1);assert.ok(name,'The file holds the chronicle');
    report.checks.push(`New Game reaches the first camp, and the save is written to saves/campaign.json (${name})`);

    // 3. Quit from the Menu.
    await page.locator('[data-cmd="menu"]').first().click();await page.locator('#modal[open] [data-cmd="quit"]').click();
    await Promise.race([closed(app),new Promise((_,reject)=>setTimeout(()=>reject(new Error('The app did not close after Quit')),30000))]);
    report.checks.push('Quit to desktop closes the app');
    report.name=name;
  }
  // 4. Only the file left: the profile's own storage removed.
  for(const entry of readdirSync(userData))if(entry!=='saves')rmSync(join(userData,entry),{recursive:true,force:true});
  {
    const {app,page}=await launch('relaunch from the file');
    await page.locator('[data-cmd="continue"]').first().waitFor();
    assert.match(await page.locator('main').textContent(),new RegExp(report.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),'The chronicle continues from its file');
    await page.screenshot({path:join(out,'relaunch.png')});
    report.checks.push('relaunched with only the save file, the title offers to continue the same chronicle');
    await regressionStore(page);
    await page.evaluate(async()=>{const G=await import('./src/core/game.js');window.regressionState=G.newGame('Desktop save regression');await window.saveRegression.saveLocal(window.regressionState);});
    const file=join(userData,'saves','regression.json'),before=readFileSync(file,'utf8'),blocked=join(userData,'saves','regression.prev.json');
    mkdirSync(blocked);
    const failed=await page.evaluate(async()=>{const G=await import('./src/core/game.js');if(!G.soldierCommand(window.regressionState,{kind:'takeOff',place:'shield:0'}).ok)throw Error('Equipment command failed');try{await window.saveRegression.saveLocal(window.regressionState);return null;}catch(e){return e.code;}});
    assert.equal(failed,'SAVE_FILE_UNAVAILABLE');assert.equal(readFileSync(file,'utf8'),before);
    await app.close();rmdirSync(blocked);
    report.checks.push('a real backup-file write failure preserves the previous disk save and retains the newer local equipment state');
  }
  {
    const {app,page}=await launch('relaunch after failed save'),loaded=await regressionStore(page);
    assert.equal(loaded.state.soldier.worn['shield:0'],undefined);assert.match(loaded.warning,/Recovered local progress/);
    const file=join(userData,'saves','regression.json'),saved=readFileSync(file,'utf8');
    assert.equal(JSON.parse(JSON.parse(saved).payload).soldier.worn['shield:0'],undefined);
    report.checks.push('after a full app relaunch the newer local state wins over its unchanged old file and is written back safely');
    const held=join(userData,'saves','regression-held.json');renameSync(file,held);mkdirSync(file);
    try{
      const unreadable=await regressionStore(page);assert.match(unreadable.fileProblem,/cannot be read/);
      const code=await page.evaluate(async()=>{try{await window.saveRegression.saveLocal(window.regressionState);return null;}catch(e){return e.code;}});
      assert.equal(code,'SAVE_FILE_UNAVAILABLE');assert.equal(readFileSync(held,'utf8'),saved);
    }finally{rmdirSync(file);renameSync(held,file);}
    report.checks.push('a real file-read error is surfaced without replacing the existing save');
    await page.evaluate(()=>window.saveRegression.saveLocal(window.regressionState));
    const retried=readFileSync(file,'utf8');assert.notEqual(retried,saved);
    assert.equal(JSON.parse(retried).payload,JSON.parse(saved).payload);
    report.checks.push('when the same file becomes readable again, saving resumes and acknowledges the new revision');
    renameSync(file,held);mkdirSync(file);
    try{assert.match((await regressionStore(page)).fileProblem,/cannot be read/);}
    finally{rmdirSync(file);renameSync(held,file);}
    // A valid external rollback while the read was blocked: it belongs to this disposable profile.
    writeFileSync(file,saved);
    const conflict=await page.evaluate(async()=>{try{await window.saveRegression.saveLocal(window.regressionState);return null;}catch(e){return e.message;}});
    assert.match(conflict,/changed outside the game/);assert.equal(readFileSync(file,'utf8'),saved);
    report.checks.push('if the unreadable file changed externally, retry keeps both local progress and the external file');
    await nativeShortcut(app,'F11');
    await waitForFullscreen(app,page,false);
    await nativeShortcut(app,'Enter',['alt']);
    await waitForFullscreen(app,page,true);
    if(process.platform==='linux'){
      // Chromium's X11Window::OnXWindowStateChanged retains browser fullscreen
      // while iconified, so Electron's isMinimized() is not reliable there.
      // Check native minimize/restore in windowed mode; fullscreen was checked
      // separately above. Windows also covers minimizing from fullscreen.
      await nativeShortcut(app,'F11');
      await waitForFullscreen(app,page,false);
    }
    await app.evaluate(async({BrowserWindow})=>{
      const win=BrowserWindow.getAllWindows()[0];
      // Window managers acknowledge these requests asynchronously. Poll in
      // Electron's main process: a minimized renderer need not keep drawing.
      const waitFor=async minimized=>{
        const deadline=Date.now()+10000;
        while(win.isMinimized()!==minimized){
          if(Date.now()>=deadline)throw Error(`Window did not ${minimized?'minimize':'restore'}: ${JSON.stringify({visible:win.isVisible(),focused:win.isFocused(),fullscreen:win.isFullScreen(),minimized:win.isMinimized()})}`);
          await new Promise(resolve=>setTimeout(resolve,25));
        }
      };
      win.minimize();await waitFor(true);win.restore();await waitFor(false);win.focus();
    });
    await page.locator('[data-cmd="settings"]').first().click();
    await page.locator('#modal[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#modal[open]'));
    report.checks.push(`F11 and Alt+Enter toggle native fullscreen; the packaged window survives minimize and restore ${process.platform==='linux'?'in windowed mode':'from fullscreen'}, and Settings remains interactive`);
    // Closing the native window bypasses the Menu's pause. The quit handshake
    // must capture the live simulation even when the chronicle looks unchanged.
    await page.evaluate(async()=>{
      const G=await import('./src/core/game.js'),{saveLocal}=await import('./src/ui/storage.js');
      const state=G.newGame('Close during drill',275,{featureEdition:35,progression:true,missions:true});
      G.choose(state,G.getChapter(state).decision.options[0].id);
      if(!G.startEncounter(state,{controls:'realtime'}).ok)throw Error('Could not start the drill');
      localStorage.setItem('sacramentum.settings',JSON.stringify({battleView:'2d',storyScenes:false}));
      await saveLocal(state,{replace:true});
    });
    await page.reload();
    await page.locator('[data-cmd="continue"]').first().click();
    await page.waitForFunction(()=>window.__realtime?.paused()&&window.__realtime.world()?.tick===0);
    await page.locator('[data-role="pauseButton"]').click();
    await page.waitForFunction(()=>window.__realtime.world().tick>=10);
    const tick=await page.evaluate(()=>window.__realtime.world().tick),done=closed(app);
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());
    await Promise.race([done,new Promise((_,reject)=>setTimeout(()=>reject(Error('Native close did not finish')),30000))]);
    const stored=JSON.parse(JSON.parse(readFileSync(join(userData,'saves','campaign.json'),'utf8')).payload);
    assert.ok(stored.encounter.realtime.resume?.tick>=tick,'Closing captures at least the last observed tick');
    report.drillTick=stored.encounter.realtime.resume.tick;
  }
  {
    const {app,page}=await launch('relaunch during drill');
    await page.locator('[data-cmd="continue"]').first().click();
    await page.waitForFunction(()=>!!window.__realtime?.world());
    assert.ok(await page.evaluate(()=>window.__realtime.world().tick)>=report.drillTick,'The drill resumes where the window closed');
    report.checks.push('closing a running battle through the native window preserves its resume point through relaunch');
    await app.close();
  }
  assert.deepEqual(report.requests,[],'No request leaves app://imperium');
  assert.deepEqual(report.errors,[],'No page errors');
}catch(error){
  if(process.platform==='linux'){
    report.linuxWindows=[];
    for(const app of liveApps){
      const windows=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(win=>({handle:win.getNativeWindowHandle().toString('hex'),visible:win.isVisible(),fullscreen:win.isFullScreen(),minimized:win.isMinimized(),trace:win.smokeWindowTrace}))).catch(()=>[]);
      for(const win of windows){
        const id=`0x${Buffer.from(win.handle,'hex').readUInt32LE().toString(16)}`;
        const properties=spawnSync('xprop',['-id',id,'WM_STATE','_NET_WM_STATE','_NET_WM_WINDOW_TYPE'],{encoding:'utf8',timeout:5000});
        report.linuxWindows.push({...win,properties:properties.stdout,error:properties.error?.message||properties.stderr});
      }
    }
    console.error(JSON.stringify({linuxWindows:report.linuxWindows},null,2));
  }
  report.failure=String(error.stack??error);throw error;
}
finally{for(const app of liveApps)await app.close().catch(()=>{});writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
