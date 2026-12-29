import test from 'node:test';
import assert from 'node:assert/strict';
import {actorPose,horsePose} from '../src/showcase/actor-pose.js';
import {stageUnit} from '../src/showcase/live-figures.js';
import {actorVisible,actorReadout} from '../src/showcase/stage-readout.js';
import {respondingDelegates} from '../src/showcase/chamber-control.js';
import {poseBank} from '../src/showcase/formation.js';

test('a living casualty has a supported silhouette, constant aid readout and a separate carrying pose',()=>{
  const a={id:'wounded',side:'ally',role:'escort',name:'Marcus',alive:true,hp:0,maxHp:15,x:2,z:1,kit:[],down:true};
  for(const [carriedBy,motion,text] of [[null,'supported','Needs aid'],['hero','carried','Carried']]){
    const u=stageUnit({...a,carriedBy});
    assert.equal(actorVisible(u),true);assert.equal(actorReadout(u).signal,'✚ '+text);
    const sample=(time,reducedMotion=false)=>actorPose({motion,phase:1,time,reducedMotion,health:0});
    const pose=sample(0);
    assert.ok(pose.bodyX<0);assert.notEqual(pose.bodyX,sample(.4).bodyX);
    assert.deepEqual(sample(0,true),sample(.4,true));
    assert.equal(pose.legs.every(l=>Object.values(l).every(Number.isFinite)),true);
    assert.ok(pose.feet[0].z>pose.feet[1].z);
  }
  assert.equal(actorVisible(stageUnit({...a,alive:false})),false);
  assert.equal(actorReadout(stageUnit({...a,hp:2,down:false})).type,'health');
  assert.ok(actorPose({motion:'dead',phase:1}).bodyX>0);
});
test('a turn shortens the inside stride, braking settles the horse and reduced motion cancels both offsets',()=>{
  const p={motion:'run',speed:4.3,locomotionDistance:3.25};
  const normal=horsePose(p),stop=horsePose({...p,braking:1}),turn=horsePose({...p,turnRate:3});
  assert.ok(stop.bodyPitch>normal.bodyPitch&&stop.bodyY<normal.bodyY);
  assert.ok(turn.bodyRoll<normal.bodyRoll);
  for(const [i,foot]of turn.feet.entries()){
    const before=normal.feet[i];
    if(foot.x>0)assert.ok(foot.y<=before.y+1e-9&&foot.z!==before.z);
    else assert.deepEqual(foot,before);
  }
  assert.deepEqual(horsePose({...p,braking:1,turnRate:-4,reducedMotion:true}),horsePose({...p,reducedMotion:true}));
});
test('shield recoil settles back to guard and shares the original strike clock',()=>{
  const p=phase=>actorPose({motion:'block',phase});
  assert.deepEqual(p(1),actorPose({motion:'idle',braced:true}));
  assert.ok(p(.15).shieldTilt>p(.65).shieldTilt);
  assert.ok(Math.abs(p(.15).hipZ)<.12);
  for(let i=0;i<3;i++)assert.ok(poseBank('archers',i)<poseBank('archers',i+6));
});
test('only the two strongest reactions turn to the speaker, giving vote changes priority',()=>{
  const changes=Object.freeze([{id:'a',from:-4,to:0},{id:'b',from:1,to:0},{id:'c',from:3,to:3},{id:'d',from:-1,to:2}]);
  assert.deepEqual(respondingDelegates(changes).map(v=>v.id),['d','b']);
  assert.deepEqual(respondingDelegates([changes[2]]),[]);
});

test('2D profile selection and the drawn terrain follow the same map as movement after a gate opens',async()=>{
  const {flatRole}=await import('../src/showcase/flat-figures.js');
  const {terrainMark}=await import('../src/showcase/flat-terrain.js');
  const {invalidateGrid}=await import('../src/core/realtime/navigation.js');
  assert.equal(flatRole({id:'hero',civic:{role:'speaker'}}),'civic');
  assert.equal(flatRole({role:'foot',mounted:true}),'cavalry');
  assert.equal(flatRole({kit:['bow']}),'archer');
  assert.equal(flatRole({role:'infantry'},{role:'engineer'}),'engineer');
  assert.equal(flatRole({role:'escort',side:'neutral'}),'civilian');
  const map={width:3,height:1,terrain:[['grass','wall','high']]};
  assert.equal(terrainMark(map,1,0).cover,true);
  assert.ok(terrainMark(map,2,0).lift>0);
  map.terrain[0][1]='road';invalidateGrid(map);
  assert.equal(terrainMark(map,1,0).solid,false);
});
