import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from '../vendor/three/three.module.js';
import {createEnvironment} from '../src/showcase/environment.js';
import {createCampWorld} from '../src/core/realtime/camp-world.js';
import {campRuntimeKey} from '../src/ui/camp-runtime.js';
import {approachStyle} from '../src/showcase/environment-finale.js';
const scenes=JSON.parse(readFileSync(new URL('fixtures/campaign-3d.json',import.meta.url))).scenes;
const scene=id=>scenes.find(x=>x.id===id);
function inspect(e,visit,quality='performance'){
  const before=JSON.stringify(e);
  const env=createEnvironment(new T.Scene(),e,{chapter:Number(e.id.match(/^ch(\d+)/)[1]),quality,loadTextures:false});
  try{visit(env.group.userData,env.group);assert.equal(before,JSON.stringify(e));}finally{env.dispose();}
}

test('wagon tracks continue off the Danube board, the ford has uneven banks and lost kit',()=>{
  const road=scene('ch1-road').state.encounter;
  inspect(road,({wheelTrack})=>{
    assert.ok(wheelTrack.vertices>20&&wheelTrack.west< -road.width*1.25-3.1);
  });
  for(const id of ['ch8-crossing','ch8-ferry'])inspect(scene(id).state.encounter,({shoreline})=>{
    assert.ok(shoreline.silt>shoreline.reeds&&shoreline.reeds>0);
    assert.ok(shoreline.equipment>0&&shoreline.equipment<=2);
  });
});
test('the eastern stocks and cots reflect a won evacuation, low supplies and recovery without changing walkable ground',()=>{
  const state=structuredClone(scene('ch5-mine').state);state.phase='camp';state.encounter=null;state.supplies=4;
  state.decisions.ch2='carry';
  const camper=()=>{const w=createCampWorld(state);return {id:'ch5-camp',kind:'battle',type:'camp',...w.map,campPresentation:w.campPresentation};};
  const full=camper(),key=campRuntimeKey(state);
  inspect(full,({ward,engineerRack})=>{
    assert.equal(ward.linen,3);assert.equal(ward.prepared,true);
    assert.deepEqual(engineerRack,{tools:3,shields:2,stock:3});
  });
  state.supplies=1;
  for(const person of state.company.slice(0,2))person.recovery=1;
  const lean=camper();
  assert.notEqual(campRuntimeKey(state),key);
  assert.deepEqual(lean.terrain,full.terrain);
  inspect(lean,({ward,engineerRack})=>{
    assert.equal(ward.beds,2);assert.equal(ward.linen,1);assert.equal(engineerRack.stock,1);
  });
});
test('seated observers occupy only the Curia’s outer benches and add no voters',()=>{
  const e=scene('ch11-accounts').state.encounter;
  for(const quality of ['balanced','performance'])inspect(e,({observers})=>{
    assert.ok(observers.length>=24&&observers.every(o=>Math.abs(o.x)>e.width*1.25+.6&&Math.abs(o.x)<14));
    assert.equal(new Set(observers.map(s=>s.bloc)).size,3);
  },quality);
});
test('the approach to Rome frames a meeting, rival oaths or battle and keeps mass ranks instanced',()=>{
  const e=scene('ch12-confrontation').state.encounter;
  for(const [route,style]of [['battle','battle'],['settlement','parley'],['defection','defection']]){
    inspect({...e,route},({via,massedCrowd},root)=>{
      assert.equal(via.style,style);assert.equal(via.standards,6);assert.ok(via.slabs>45);
      assert.ok(massedCrowd.distant>100);
      assert.ok(root.getObjectByName('massed legion figures').isInstancedMesh);
    });
  }
  assert.equal(approachStyle('surrender'),'parley');assert.equal(approachStyle('backer'),'battle');
});
