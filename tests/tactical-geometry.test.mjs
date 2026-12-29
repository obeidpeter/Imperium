import test from 'node:test';
import assert from 'node:assert/strict';
import {championSector,tickChampionTelegraphs,tacticalGround} from '../src/core/realtime/path-combat.js';
import {createWorld,restoreWorld,step,worldHash} from '../src/core/realtime/simulation.js';
import {validateWorld} from '../src/core/realtime/validate.js';
import {tacticalShapes,tacticalWarnings} from '../src/showcase/tactical-geometry.js';

function windingUp(){
  const map={width:14,height:12,terrain:Array.from({length:12},()=>Array(14).fill('grass'))};
  const w=createWorld({map,seed:0,actors:[
    {id:'hero',name:'Titus',side:'player',role:'soldier',kit:['tunic','hamata','gladius','scutum'],at:[10,10],drawn:true},
    {id:'champion-gate',name:'Champion',side:'enemy',role:'champion',kit:['tunic','hamata','axe'],at:[12,10],face:[-1,0],alert:true,aware:['hero']}
  ]});
  w.telegraphsEnabled=true;
  assert.ok(step(w).some(e=>e.kind==='champion-telegraph'));
  return w;
}
test('both views draw the contact boundary, including its two angular edges and the tip',()=>{
  const w=windingUp(),t=w.actors[1].telegraph,sector=championSector(t);
  const shapes=tacticalShapes(w),[origin,...edge]=shapes.fills[0].points;
  assert.deepEqual(origin,{x:t.x,z:t.z});
  for(const p of edge)assert.ok(sector.contains(p));
  const dx=t.arc,dz=Math.sqrt(1-dx*dx);
  for(const sign of [-1,1]){
    const edge={x:t.x-dx,z:t.z+sign*dz};
    assert.ok(sector.contains(edge));
    assert.ok(!sector.contains({...edge,x:edge.x+.0001}));
    assert.ok(sector.contains({...edge,x:edge.x-.0001}));
  }
  assert.ok(sector.contains({x:t.x-t.radius,z:t.z}));
  assert.ok(!sector.contains({x:t.x-t.radius-.0001,z:t.z}));
});
test('a collision during wind-up cannot move the committed hit or turn a sidestep into a hit on resume',()=>{
  for(const inside of [true,false]){
    const w=restoreWorld(windingUp()),[target,champ]=w.actors,t=champ.telegraph;
    target.x=t.x-t.radius+(inside?.001:-.001);
    champ.x+=inside?.32:-.32;
    w.tick=t.contact;
    tickChampionTelegraphs(w);
    assert.equal(w.blows.some(b=>b.telegraphed),inside);
    if(inside)assert.deepEqual(w.blows[0].from,{x:t.x,z:t.z});
    else assert.ok(w.events.some(e=>e.kind==='telegraph-dodged'));
  }
});
test('a stagger interrupts the attack and the warning and there is no concurrent ordinary swing',()=>{
  const w=windingUp(),champ=w.actors[1];
  for(let i=0;i<7;i++){step(w);assert.ok(!champ.action);}
  champ.staggerUntil=w.tick+4;
  assert.deepEqual(tacticalGround(w).telegraphs,[]);
  const at=champ.telegraph.contact;
  while(w.tick<=at)step(w);
  assert.equal(champ.telegraph,null);
  assert.ok(!w.events.some(e=>e.attackerId===champ.id));
});
test('smoke, time left, paused paths and facing arrows survive a save in one shared read-only projection',()=>{
  const w=windingUp();
  w.smokeClouds=[{x:10,z:10,radius:4.5,until:w.tick+80}];
  w.actors[0].path=[{x:5,z:6}];
  const before=worldHash(w);
  const drag={start:{x:4,z:6},end:{x:12,z:6},count:3};
  const shapes=tacticalShapes(w,{paused:true,formationDrag:drag});
  assert.ok(shapes.danger.length&&shapes.route.length&&shapes.smoke.length&&shapes.formation.length);
  assert.deepEqual(shapes,tacticalShapes(restoreWorld(w),{paused:true,formationDrag:drag}));
  assert.equal(tacticalShapes(w).route.length,0);
  assert.match(tacticalWarnings(shapes.ground),/Titus in 1.2 s.*4.5 m radius for 4.0 s/);
  assert.equal(before,worldHash(w));
  w.tick+=80;assert.deepEqual(tacticalShapes(w).smoke,[]);
});
test('reject malformed warning geometry before loading it in either renderer',()=>{
  const w=windingUp(),fail=why=>{throw new Error(why);};
  validateWorld(w,fail);
  w.actors[1].telegraph.fx=-2;
  assert.throws(()=>validateWorld(w,fail),/champion warning/);
  w.smokeClouds=[null];
  assert.throws(()=>validateWorld(w,fail),/signal smoke/);
});
