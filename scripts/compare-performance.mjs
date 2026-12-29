import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {REPORT_KIND,assessPlay} from '../src/ui/live-performance.js';

const group=v=>[v.scene,v.kind,v.view,v.camera,v.tier,v.width+'x'+v.height].join(' · ');
const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?Math.round((b-a)*1000)/1000:null;
export function compare(a,b){
  for(const r of [a,b])if(r?.tool!==REPORT_KIND||r.format!==1||!Array.isArray(r.visits)||!r.build?.revision)
    throw Error('Expected two Live play reports from Performance diagnostics.');
  const key=r=>[r.build.version,r.build.revision,r.build.platform,r.build.edition].join(' ');
  const active=r=>r.visits.filter(v=>assessPlay(v).active);
  const pool=active(a),matches=[],unmatched=[];
  for(const candidate of active(b)){
    const i=pool.findIndex(v=>group(v)===group(candidate));
    if(i===-1){unmatched.push(group(candidate));continue;}
    const [prior]=pool.splice(i,1);
    const response={scene:group(prior),visits:[prior.sequence,candidate.sequence],frames:[prior.frame.count,candidate.frame.count],
      contacts:[prior.contacts,candidate.contacts],orders:[prior.orders,candidate.orders],
      changeMs:{},before:assessPlay(prior),after:assessPlay(candidate)};
    for(const k of ['movement','frame','step','hud','render'])response.changeMs[k+'P95']=delta(prior[k].p95,candidate[k].p95);
    response.changeMs.maxTask=delta(prior.longTasks?.maxMs,candidate.longTasks?.maxMs);
    response.changeHeapBytes=delta(prior.peakJSHeapBytes,candidate.peakJSHeapBytes);
    matches.push(response);
  }
  return {reference:key(a),candidate:key(b),matches,onlyReference:pool.map(group),onlyCandidate:unmatched,
    note:'Candidate minus reference. Compare the same device, inputs and checkpoint. Null means unavailable. Visits paired in order within the same scene, view, camera, tier and buffer size.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const files=process.argv.slice(2);
  if(files.length!==2)throw Error('Usage: npm run compare:performance -- reference.json candidate.json');
  const comparison=compare(...await Promise.all(files.map(async f=>JSON.parse(await readFile(f,'utf8')))));
  console.log(JSON.stringify(comparison,null,2));
  if(!comparison.matches.length)process.exitCode=1;
}
