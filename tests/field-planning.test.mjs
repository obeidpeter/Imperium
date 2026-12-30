import test from 'node:test';
import assert from 'node:assert/strict';
import {createSkirmishWorld} from '../src/core/realtime/skirmish.js';
import {formationPlan,centeredFormation} from '../src/core/realtime/formation-plan.js';
import {describeFormation} from '../src/ui/formation-feedback.js';
import {queueCommand,run,worldHash} from '../src/core/realtime/simulation.js';
import {tacticalShapes} from '../src/showcase/tactical-geometry.js';
import {createSquadControl} from '../src/showcase/squad-control.js';
import {quickOrders,selectionSummary} from '../src/ui/field-roster.js';
import {standardIcon,standardNumber} from '../src/ui/standards.js';
import {validateWorld} from '../src/core/realtime/validate.js';
import {realtimeLesson} from '../src/ui/realtime-lessons.js';
import {nextIndex} from '../src/ui/controller-navigation.js';
const muster=()=>{
  const {world:w}=createSkirmishWorld({mode:'cohort',seed:275});
  const allies=w.squads.filter(q=>q.side==='ally');
  return {w,allies,q:allies[0],ids:allies.map(q=>q.id)};
};
test('a directed advance survives a JSON snapshot and holds the facing that was previewed',()=>{
  const {w,q}=muster(),before=structuredClone(w);
  const goal={x:q.x+4,z:q.z},end={x:goal.x,z:goal.z+6};
  const plan=formationPlan(w,[q.id],goal,end);
  assert.deepEqual(w,before);
  assert.equal(plan.cost,1);assert.equal(plan.remaining,w.command.left-1);
  assert.match(describeFormation(plan),/Face W 270°.*m wide.*4 m march.*1 Command/);
  assert.equal(queueCommand(w,plan.lines[0].intent.command).ok,true);
  const copy=JSON.parse(JSON.stringify(w));validateWorld(copy,reason=>assert.fail(reason));
  const paused=tacticalShapes(w,{paused:true});
  assert.ok(paused.route.length>0);assert.equal(paused.ground.routes.find(r=>r.id===q.id).facing.x,-1);
  run(w,80);run(copy,80);assert.equal(worldHash(w),worldHash(copy));
  assert.deepEqual([q.order.kind,q.fx,q.fz],['hold',-1,0]);
  assert.ok(Math.hypot(q.x-goal.x,q.z-goal.z)<.2);
});
test('a tiny directed step cannot stall in the ordinary path tolerance',()=>{
  const {w,q}=muster();
  const p=centeredFormation(w,[q.id],{x:q.x+.5,z:q.z},0);
  assert.equal(queueCommand(w,p.lines[0].intent.command).ok,true);
  run(w,70);assert.equal(q.order.kind,'hold');assert.equal(q.fz,1);
});
test('invalid headings are refused in a command and in a restored order',()=>{
  const {w,q}=muster(),request=formationPlan(w,[q.id],q,{x:q.x,z:q.z+4}).lines[0].intent.command;
  for(const facing of [{fx:0,fz:0},{fx:10},{fx:NaN},{fz:'1'}]){
    const before=worldHash(w);
    const c=structuredClone(request);Object.assign(c.payload.order,facing);
    assert.equal(queueCommand(w,c).ok,false);assert.equal(worldHash(w),before);
  }
  assert.equal(queueCommand(w,request).ok,true);w.queue[0].payload.order.fz=2;
  assert.throws(()=>validateWorld(w,s=>{throw Error(s);}));
});
test('multi-order previews account for replacements, shared credit, blocked men and the map edge without touching RNG',()=>{
  const {w,ids,allies}=muster();w.command.left=1;
  const p={x:21,z:13};
  assert.equal(queueCommand(w,{kind:'order',actorId:'hero',payload:{squads:[ids[0]],order:{kind:'hold'}}}).ok,true);
  const before=structuredClone(w);
  const plan=centeredFormation(w,ids.slice(0,2),p,Math.PI*.25);
  assert.equal(plan.accepted,1);assert.equal(plan.credit,1);assert.equal(plan.remaining,0);
  assert.ok(plan.blocked);const shapes=tacticalShapes(w,{formationDrag:plan});
  assert.equal(shapes.blocked.length,plan.blocked*2);assert.ok(shapes.formation.length>10);
  assert.deepEqual(w,before);
  const edge=formationPlan(w,[ids[0]],{x:-3,z:-2},p);
  assert.ok(edge.rerouted);assert.match(describeFormation(edge),/Nearest reachable/);
  const overlapping=formationPlan(w,ids.slice(0,2),p,p);
  assert.ok(overlapping.blocked>=overlapping.lines[1].men.length);
  assert.equal(standardNumber(w,allies[1]),2);
  w.command.left=2;
  const actual=centeredFormation(w,ids.slice(0,2),p,.7);
  for(const line of actual.lines)assert.ok(queueCommand(w,line.intent.command).ok);
  assert.equal(actual.remaining,w.command.left);
});
test('an editable line can be turned, moved and cancelled without leaving a reservation or spending a tick',()=>{
  const {w,q}=muster(),plans=[];
  const input=createSquadControl({world:()=>w,dom:{},presenter:()=>({setFormationDrag:p=>plans.push(p)}),issue:c=>queueCommand(w,c),say:()=>{}});
  input.select({squadId:q.id});const before=structuredClone(w);
  input.openPlan();input.turn(1);input.advanceBy(2);const shown=plans.at(-1);
  assert.ok(shown.width>0);assert.equal(w.command.left,before.command.left);
  input.closePlan();assert.equal(plans.at(-1),null);assert.deepEqual(w,before);
  input.openPlan();input.turn(1);input.advanceBy(2);input.confirmPlan();
  assert.equal(w.tick,0);assert.deepEqual(w.queue[0].payload.order,shown.lines[0].intent.order);
});
test('the command lesson points to a live ally and can be skipped without changing the field',()=>{
  const {w}=muster();w.encounterId='ch4-gate';const before=worldHash(w);
  const state={chapter:4},l=realtimeLesson({state,world:w});
  assert.equal(l.id,'orders');assert.ok(w.squads.find(s=>s.id===l.firstOrder.id&&s.side==='ally'));
  assert.ok(!realtimeLesson({state,world:w,progress:{dismissed:['orders']}})?.firstOrder);
  assert.equal(worldHash(w),before);
});
test('roster, role signs and controller focus preserve stable unit numbers and all action bindings',()=>{
  const {w,q,allies}=muster();const summary=selectionSummary(w,[allies[1].id]);
  assert.equal(summary.number,2);assert.equal(summary.name,allies[1].name);
  q.morale=25;assert.ok(selectionSummary(w,[q.id]).warning);
  const buttons=['hold','restore','line','shield-wall','charge','feigned_retreat'].map((kind,key)=>({kind,key}));
  for(const options of [{},{horse:true},{shaken:true}]){
    const {primary,more}=quickOrders(buttons,options);
    assert.equal(primary.length,3);assert.deepEqual([...primary,...more].sort((a,b)=>a.key-b.key),buttons);
    if(options.shaken)assert.ok(primary.some(b=>b.kind==='restore'));
  }
  assert.equal(new Set(['engineer','infantry','guard','cavalry','archer'].map(standardIcon)).size,5);
  assert.equal(nextIndex(3,0,-1),2);assert.equal(nextIndex(3,2,1),0);assert.equal(nextIndex(0,-1,1),-1);
});
