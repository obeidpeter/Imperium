// Keep the same user actions on each engine. Firefox supports touch,
// but Playwright's mobile viewport emulation is WebKit/Chromium only.
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';

export const engine=process.env.PLAY_BROWSER||'chromium';
if(!['chromium','webkit','firefox'].includes(engine))throw Error('Choose chromium, webkit or firefox for PLAY_BROWSER.');
export const mobile={hasTouch:true,isMobile:engine!=='firefox'};
export async function openBrowser({webgl=false}={}){
  const name=process.env.PLAYWRIGHT_MODULE||'playwright';
  const pw=await import(isAbsolute(name)?pathToFileURL(name).href:name);
  const type=pw[engine]??pw.default[engine];
  const args=webgl&&engine==='chromium'?['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']:[];
  const browser=await type.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,args});
  console.log('Browser',engine,browser.version());
  return browser;
}
