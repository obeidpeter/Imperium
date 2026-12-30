import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrowdWorld,measureTicks,measureTicksInBatches,tickSample} from '../src/core/realtime/benchmark-worlds.js';
test('the three default simulation workloads show contact, movement and HP loss, not just elapsed time',()=>{
  const report=measureTicks({ticks:420});
  for(const key of ['actors15','actors82','squads6']){
    const sample=report[key];
    assert.equal(sample.active,true,key);
    assert.ok(sample.contacts>0&&sample.moved>0&&sample.hpLost>0);
    assert.ok(sample.firstContact>0&&sample.firstContact<=sample.ticks);
  }
  const idle=tickSample(createCrowdWorld({actors:15,idle:true}),{ticks:420});
  while(idle.advance()){}
  assert.equal(idle.result().active,false);assert.equal(idle.result().meetsTarget,false);
});
test('yielding between batches preserves the tick results and cancellation takes effect at the next yield',async()=>{
  const scenarios=[['actors15',()=>createCrowdWorld({actors:15,seed:11})]];
  const options={ticks:420,now:()=>0,scenarios};
  let yields=0;
  const actual=await measureTicksInBatches({...options,yieldTask:async()=>{yields++;}});
  const direct=tickSample(scenarios[0][1](),options);while(direct.advance()){}
  assert.deepEqual(actual.actors15,direct.result());
  assert.equal(yields,21);
  let stop=false;
  const cancelled=await measureTicksInBatches({...options,stopped:()=>stop,yieldTask:async()=>{stop=true;yields++;}});
  assert.equal(cancelled,null);assert.equal(yields,22);
});
