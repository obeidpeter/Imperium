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

test('the 2D field reuses still profiles, mirrors the ink and never caches a hit or a changed kit as the old pose',async()=>{
  const {figureCache,paintFieldFigure}=await import('../src/showcase/flat-figures.js');
  let paints=0;
  const noop=()=>{},drawn=[],brush=new Proxy({},{get:(o,k)=>o[k]??noop});
  const context={...brush,save:noop,restore:noop,translate:noop,scale:noop,drawImage:source=>drawn.push(source)};
  const cache=figureCache(()=>({id:++paints,getContext:()=>brush}));
  const actor={alive:true,role:'infantry',kit:['spear'],fx:1,side:'ally',lastHitTick:-10};
  const run=(changes={},target=context)=>paintFieldFigure(target,{...actor,...changes},null,{x:5,y:4},{th:21},{cache,tick:9});
  run();run({fx:-1});run({kit:['bow']});run({braceUntil:10});run({side:'enemy'});
  assert.deepEqual(drawn.map(s=>s.id),[1,1,2,3,4]);
  for(const pose of [{moving:true,walked:4},{lastHitTick:8},{action:{kind:'attack',start:7,end:11}},{down:true}]){
    run(pose,brush);
  }
  assert.equal(paints,4);
  cache.clear();run();assert.equal(paints,5);
});
test('small marching ranks share poses while action, large figures and individuals stay animated',async()=>{
  const {figureCache,paintFieldFigure}=await import('../src/showcase/flat-figures.js');
  const noop=()=>{},brush=new Proxy({},{get:(o,k)=>o[k]??noop});
  let made=0;const images=[],mirrors=[];
  const context=new Proxy({drawImage:source=>images.push(source.id),scale:x=>mirrors.push(x)},{get:(o,k)=>o[k]??noop});
  const cache=figureCache(()=>({id:++made,getContext:()=>brush}));
  const actor={id:'rank',squadId:'s',alive:true,moving:true,walked:.13,side:'ally',kit:['spear'],lastHitTick:-1};
  const draw=(changes={},options={},th=27,pixelRatio=1)=>paintFieldFigure(context,{...actor,...changes},{role:'infantry'},{x:15,y:45},
    {th,pixelRatio},{cache,tick:10,...options});
  draw();draw({fx:-1});draw({walked:.14});draw({walked:.34});draw({braceUntil:15});
  assert.deepEqual(images,[1,1,1,2,3]);assert.ok(mirrors.some(x=>x<0));
  for(const changes of [{squadId:null},{id:'hero'},{down:true},{alive:false},{lastHitTick:9},{action:{kind:'strike',start:9,end:11}}]){
    draw(changes);
  }
  draw({}, {response:{facing:-1,weight:.8,motion:'assent'}});
  draw({}, {},32);draw({}, {},27,2);
  assert.equal(images.length,5);
  draw({},{reduced:true});draw({walked:8},{reduced:true});
  assert.equal(images.at(-1),images.at(-2));assert.equal(made,4);
});
test('ink limits evict old poses and fall back to vectors on oversized zoom',async()=>{
  const {figureCache}=await import('../src/showcase/flat-figures.js');
  const noop=()=>{};
  let creates=0;
  const cache=figureCache(()=>({id:++creates,getContext:()=>({scale:noop})}),64*68*8);
  const c={save:noop,restore:noop,translate:noop,scale:noop,drawImage:noop};
  const run=(k,s=.5)=>cache.draw(c,k,s,1,{x:0,y:0},noop);
  for(let i=0;i<9;i++)assert.ok(run(i));
  assert.ok(run(0));assert.equal(creates,10);
  assert.equal(run(11,4),false);assert.equal(creates,10);
});

test('only idle background figures share poses between frames and a changed pose always draws',async()=>{
  const {createActor}=await import('../src/showcase/actors.js');
  const a=createActor({id:'reserve',role:'infantry',side:'ally'},{quality:'performance'});
  await a.ready;
  const g=a.group,update=g.updateMatrixWorld;
  let calls=0;
  g.updateMatrixWorld=function(force){calls++;return update.call(this,force);};
  const idle={motion:'idle',time:1,dt:.016,direction:0,detailDistance:22,relaxIdle:true};
  const drawn=changes=>{const n=calls;a.update({...idle,...changes});return calls>n;};
  try{
    assert.ok(drawn({}));assert.equal(drawn({time:1.0001}),false);
    assert.ok(drawn({time:1.06}));
    for(const changes of [{braced:true},{},{morale:.4},{gazePitch:.04},{reducedMotion:true},{resetPose:true},
      {selected:true},{active:true},{detailDistance:13},{detailDistance:15},{relaxIdle:false},{relaxIdle:false}]){
      assert.ok(drawn(changes),JSON.stringify(changes));
    }
    assert.ok(drawn({}));assert.equal(drawn({}),false);
    g.position.z++;assert.ok(drawn({}));assert.equal(drawn({}),false);
    assert.ok(drawn({direction:1}));assert.ok(drawn({direction:1}),'turn in progress');
    assert.ok(drawn({motion:'hit',phase:.25}));assert.ok(drawn({motion:'hit',phase:.26}));
    assert.ok(drawn({}));assert.ok(drawn({}),'recovery');
  }finally{a.dispose();}
});
