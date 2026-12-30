// Run from the game root. --against should name a trusted checkout of the
// reference rules. Use identical seeds in alternating order on a quiet host.
import {strict as assert} from 'node:assert';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {writeFile} from 'node:fs/promises';

const {values}=parseArgs({options:{against:{type:'string'},report:{type:'string'},repeats:{type:'string',default:'1'},
  campaign:{type:'boolean'},check:{type:'boolean'}}});
const repeats=Number(values.repeats),seeds=[11,17,23];
assert.ok(Number.isSafeInteger(repeats)&&repeats>=1&&repeats<=20,'Use 1–20 repeats');
const cases={soldiers15:{actors:15},crowd82:{actors:82},idle82:{actors:82,idle:true},squads6:{squads:true}};
async function load(root){
  const read=path=>import(pathToFileURL(resolve(root,path)).href);
  const {createCrowdWorld,createSquadWorld,tickSample}=await read('src/core/realtime/benchmark-worlds.js');
  const {worldHash}=await read('src/core/realtime/simulation.js');
  const sample=(options,seed)=>{
    const world=options.squads?createSquadWorld({seed}):createCrowdWorld({...options,seed});
    const samples=[],checks=[];
    let start=null;
    const runner=tickSample(world,{now:()=>{
      const t=performance.now();
      if(start===null)start=t;
      else{samples.push(t-start);start=null;}
      return t;
    }});
    while(runner.advance())if(world.tick%100===0)checks.push([world.tick,worldHash(world)]);
    const {ticks,moved,contacts,hits,hpLost,firstContact,active,hash}=runner.result();
    assert.equal(samples.length,ticks);
    assert.ok(options.idle?!active&&!moved&&!contacts&&!hpLost:active&&hits>0,'Wrong activity for seed '+seed);
    return {samples,replay:{seed,ticks,moved,contacts,hits,hpLost,firstContact,checks,hash}};
  };
  const campaign=async()=>{
    const {runRealtimeCampaign,playRealtime}=await read('scripts/realtime-autoplay.mjs');
    const path=[];
    const {state}=runRealtimeCampaign({seed:275,throughChapter:12,difficulty:'standard',kit:'bare',
      play(s,options){
        const checks=[];
        const r=playRealtime(s,{...options,onTick(w){if(w.tick%100===0)checks.push([w.tick,worldHash(w)]);}});
        path.push({id:r.id,checks,hash:worldHash(r.world),status:r.status,incidents:r.incidents});
        return r;
      }});
    assert.equal(path.length,19);
    assert.equal(state.phase,'epilogue');
    return {path,rank:state.rank,supplies:state.supplies,meters:state.meters};
  };
  return {sample,campaign};
}
function summary(times){
  const a=times.sort((a,b)=>a-b),ms=n=>Number(n.toFixed(4)),q=p=>ms(a[Math.ceil(a.length*p)-1]);
  return {ticks:a.length,mean:ms(a.reduce((s,t)=>s+t,0)/a.length),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),over4ms:a.filter(t=>t>4).length};
}
const builds={current:await load('.')};
if(values.against)builds.reference=await load(values.against);
const report={node:process.version,cpu:cpus()[0].model,units:'ms per step, excluding hashing, decisions and measurement of activity',
  seeds,repeats,cases:{},meetsTarget:true};
for(const [name,options] of Object.entries(cases)){
  const runs={},expected=new Map();
  for(const [label,game] of Object.entries(builds)){
    game.sample(options,7);
    runs[label]=[];
  }
  for(let i=0;i<repeats*seeds.length;i++){
    const seed=seeds[i%seeds.length],order=Object.entries(builds);
    if(i%2)order.reverse();
    for(const [label,game] of order){
      const {samples,replay}=game.sample(options,seed);
      if(!expected.has(seed))expected.set(seed,replay);
      else assert.deepEqual(replay,expected.get(seed),name+' changed at seed '+seed);
      runs[label].push(...samples);
    }
  }
  const timings=Object.fromEntries(Object.entries(runs).map(([k,v])=>[k,summary(v)]));
  if(!options.idle&&timings.current.p95>4)report.meetsTarget=false;
  report.cases[name]={...timings,replay:[...expected.values()]};
  console.log(name,timings);
}
if(values.campaign){
  report.campaign=await builds.current.campaign();
  if(builds.reference)assert.deepEqual(report.campaign,await builds.reference.campaign(),'Campaign diverged');
  console.log('Standard campaign completed',report.campaign.path.length,'real-time missions');
}
if(values.report)await writeFile(values.report,JSON.stringify(report,null,2)+'\n');
if(values.check)assert.ok(report.meetsTarget,'Active p95 exceeded 4 ms');
