import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrowdWorld} from '../src/core/realtime/benchmark-worlds.js';
import {invalidateGrid,navGrid,crossesCover} from '../src/core/realtime/navigation.js';
import {perceive,noticeRate} from '../src/core/realtime/ai.js';
import {restoreWorld,snapshotWorld,worldHash,step} from '../src/core/realtime/simulation.js';
import {PERCEPTION as P,TIME} from '../src/data/realtime-rules.js';
import {STRUCTURES} from '../src/data/structures.js';

function pair(){
  const w=createCrowdWorld({actors:2,seed:11});
  const [hero,enemy]=w.actors;
  Object.assign(hero,{x:1.5,z:3.75,drawn:true,moving:true,gait:'walk',effects:{quietFeet:true},kit:['sagum']});
  Object.assign(enemy,{x:4.5,z:3.75});
  w.weather='mist';w.timeOfDay='night';w.difficulty='veteran';
  return w;
}
test('notice responds on the next pass to small changes in sight, movement, cover and party',()=>{
  const w=pair(),[hero,enemy]=w.actors;
  function check(base=P.quietWalk,cover=1){
    const expected=(base+P.drawn)*(P.darkness*P.mist*cover*P.darkCloak)*(enemy.attributes.per/10)*
      (1-Math.min(.95,hero.attributes.field/100))*P.difficulty.veteran.notice;
    const before=enemy.ai.notice.hero=27;
    assert.equal(noticeRate(w,enemy,hero),expected);
    perceive(w);
    assert.equal(enemy.ai.notice.hero,before+expected*(1/TIME.ticksPerSecond));
    w.tick++;
  }
  check();
  w.smokeClouds=[{x:3,z:3.75,until:w.tick+1}];
  check(P.quietWalk,P.cover);check();
  w.objects=[{field:true,kind:'brazier',x:3,z:3.75,state:'burning'}];
  check(P.quietWalk,P.cover);w.objects[0].state='out';check();
  w.map.terrain[1][0]='marsh';invalidateGrid(w.map);check(P.walk);
  hero.gait='run';check(P.run);
  hero.moving=false;check(P.stand);
  hero.down=true;perceive(w);hero.down=false;check(P.stand);
  enemy.ai.notice.hero=100;hero.x=58;perceive(w);
  assert.equal(enemy.ai.notice.hero,100-P.decay/TIME.ticksPerSecond);
});
test('the empty-grid proof follows gates, tents and bridges and never suppresses an elevated deck',()=>{
  const w=pair(),[hero,enemy]=w.actors;
  enemy.x=12;const unblocked=noticeRate(w,enemy,hero);
  const change=value=>{w.map.terrain[1][2]=value;invalidateGrid(w.map);};
  for(const ground of ['wall','grass','river','stone','rock','grass']){
    change(ground);
    const covered=['wall','river','rock'].includes(ground);
    assert.equal(crossesCover(navGrid(w.map),hero,enemy),covered);
    assert.equal(noticeRate(w,enemy,hero)<unblocked,covered);
  }
  w.map.blocked=[[2,1]];invalidateGrid(w.map);
  assert.ok(noticeRate(w,enemy,hero)<unblocked);
  w.map.blocked=[];w.map.elevations=[[2,1,STRUCTURES.tower.deck]];w.fortifications={platforms:[{x:2,y:1}]};
  invalidateGrid(w.map);
  assert.equal(navGrid(w.map).hasCover,false);
  assert.ok(noticeRate(w,enemy,hero)<unblocked);
});
test('changing crowds and restoring a mid-fight save does not retain observers, ranks or enemies from the last tick',()=>{
  const w=createCrowdWorld({actors:42,seed:17});
  for(let i=0;i<80;i++)step(w);
  const reserve=w.actors.splice(14,10);
  for(let i=0;i<4;i++)step(w);
  w.actors.push(...reserve);
  w.smokeClouds=[{x:30,z:7,radius:8,until:w.tick+30}];
  const copy=restoreWorld(snapshotWorld(w));
  for(let i=0;i<80;i++){
    step(w);step(copy);
    if(i%10===0)assert.equal(worldHash(w),worldHash(copy));
  }
  assert.equal(snapshotWorld(w),snapshotWorld(copy));
});
