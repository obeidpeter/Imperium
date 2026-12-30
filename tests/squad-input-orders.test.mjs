import test from 'node:test';
import assert from 'node:assert/strict';
import {createSkirmishWorld} from '../src/core/realtime/skirmish.js';
import {orderDelayTicks} from '../src/core/realtime/command.js';
import {queueCommand,run} from '../src/core/realtime/simulation.js';
import {RADIAL_ORDER_SLOTS} from '../src/ui/gamepad-radial.js';
import {createGamepadController,GAMEPAD_BUTTONS} from '../src/ui/gamepad.js';
import {createSquadControl} from '../src/showcase/squad-control.js';

function setup(){
  const {world}=createSkirmishWorld({mode:'cohort'});
  const messages=[];
  const control=createSquadControl({world:()=>world,dom:{},presenter:()=>null,
    issue:c=>queueCommand(world,c),say:text=>messages.push(text)});
  const allies=world.squads.filter(s=>s.side==='ally');
  const enemy=world.squads.find(s=>s.side==='enemy');
  return {world,control,allies,enemy,messages};
}

test('B cancels a squad order until RB is released, even with the right stick held',()=>{
  const {RB,B,DPAD_RIGHT}=GAMEPAD_BUTTONS;
  const pad={axes:[0,0,0,-1]},actions=[];
  const controller=createGamepadController({getGamepads:()=>[pad],onAction:a=>actions.push(a)});
  const poll=(...held)=>{
    pad.buttons=Array.from({length:16},(_,i)=>held.includes(i));
    controller.poll();
  };
  poll(RB,DPAD_RIGHT);poll(RB,DPAD_RIGHT);
  poll(RB,B);poll(RB);poll(RB);poll();
  assert.deepEqual(actions,['squad_next'],'no party switch, repeated selection or cancelled order');
  poll(RB);poll(B);poll();
  assert.deepEqual(actions,['squad_next'],'B also cancels on the release frame');
  poll(RB);poll();
  assert.deepEqual(actions,['squad_next','radial_commit']);
});

test('each RB order reserves Command and reaches the selected squad after its delay',()=>{
  for(const {order} of RADIAL_ORDER_SLOTS){
    const {world,control,allies,enemy}=setup();
    const before=world.command.left;
    control.cycleSquad(1);
    if(order==='advance')control.moveMarker(10,0);
    control.radialOrder(order,enemy.members[0]);
    assert.equal(world.command.left,before-1,order);
    const payload=world.queue[0].payload;
    assert.deepEqual(payload.squads,[allies[0].id]);
    assert.equal(payload.order.kind,order);
    if(order==='attack')assert.equal(payload.order.targetId,enemy.id);
    if(order==='advance')assert.deepEqual(payload.order,{kind:'advance',...control.marker});
    run(world,orderDelayTicks(world)+1);
    assert.ok(world.events.some(e=>e.kind==='order'&&e.squadId===allies[0].id&&e.order===order),order);
  }
});

test('the wheel requests a destination or target before spending Command',()=>{
  const {world,control,allies,messages}=setup();
  const before=world.command.left;
  control.radialOrder('advance');
  assert.match(messages.at(-1),/marker/);
  assert.deepEqual(control.selection,allies.map(s=>s.id));
  control.moveMarker(10,0);
  control.radialOrder('attack');
  assert.match(messages.at(-1),/enemy/);
  assert.equal(control.marker,null,'a stale marker must not turn Attack into Advance');
  assert.equal(world.command.left,before);
  assert.deepEqual(world.queue,[]);
});

test('a dragged line assigns each squad its own destination, reporting partial and refused orders',()=>{
  const start={x:24,z:10},end={x:24,z:25};
  for(const available of [2,1,0]){
    const {world,control,allies,messages}=setup();
    world.command.left=available;
    control.select({index:0});control.select({index:1});
    control.formationLine(start,end);
    assert.equal(world.command.left,0);
    assert.deepEqual(world.queue.map(q=>q.payload.squads),allies.slice(0,available).map(s=>[s.id]));
    assert.deepEqual(world.queue.map(q=>q.payload.order),[start,end].slice(0,available).map(p=>({kind:'advance',...p,fx:-1,fz:0})));
    if(available===2)assert.match(messages.at(-1),/line set for 2 squads/);
    else assert.match(messages.at(-1),new RegExp(`^${available} of 2 squads ordered`));
    run(world,orderDelayTicks(world)+1);
    assert.deepEqual(world.events.filter(e=>e.kind==='order'&&e.order==='advance').map(e=>e.squadId),
      allies.slice(0,available).map(s=>s.id));
  }
});

test('a menu takes ownership of a held wheel without committing an order on release',()=>{
  const pad={connected:true,buttons:Array(16).fill(0),axes:[1,0,0,-1]};
  const actions=[],moves=[],radials=[];
  const controller=createGamepadController({getGamepads:()=>[pad],onAction:a=>actions.push(a),
    onMoveAxis:a=>moves.push(a),onRadial:r=>radials.push(r)});
  pad.buttons[GAMEPAD_BUTTONS.LB]={pressed:true};
  controller.poll();
  assert.equal(radials.at(-1)?.kind,'ability');
  controller.suspend();controller.suspend();
  assert.equal(radials.at(-1),null);
  assert.equal(moves.filter(m=>m.stopped).length,1);
  pad.buttons.fill(0);pad.axes.fill(0);controller.poll();
  assert.deepEqual(actions,[]);
  pad.buttons[GAMEPAD_BUTTONS.A]={pressed:true};controller.poll();
  assert.deepEqual(actions,['act_on_target']);
});
