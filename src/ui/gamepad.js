import {RADIAL_ABILITY_SLOTS,RADIAL_ORDER_SLOTS,radialSelectionFromAxis} from './gamepad-radial.js';

// Native Standard Gamepad & Steam Deck polling controller.
// Translates XInput / Steam Deck sticks, triggers, bumpers, and D-pad into
// action-map semantics, smooth analog movement (walk vs run), camera pan, and
// LB/RB radial action wheels. Injectable `getGamepads` makes it 100% testable in Node.

export const GAMEPAD_BUTTONS=Object.freeze({
  A:0,B:1,X:2,Y:3,LB:4,RB:5,LT:6,RT:7,VIEW:8,MENU:9,L3:10,R3:11,
  DPAD_UP:12,DPAD_DOWN:13,DPAD_LEFT:14,DPAD_RIGHT:15
});

export const GAMEPAD_GLYPHS=Object.freeze({
  pause:'RT',slow_time:'LT',act_on_target:'A',cancel_or_menu:'B',
  combat_toggle:'X',target_next_enemy:'Y',ability_radial:'LB',order_radial:'RB',
  camera_follow:'R3',walk_toggle:'L3',menu:'Menu',map_overlay:'View',
  party_prev:'◀',party_next:'▶',snap_left:'▲',snap_right:'▼'
});

const pressed=btn=>typeof btn==='object'?Boolean(btn?.pressed||(btn?.value??0)>0.5):Boolean(btn);
const axisVal=(v,dz)=>Math.abs(v)<dz?0:(v-Math.sign(v)*dz)/(1-dz);

export function createGamepadController({
  getGamepads=()=>globalThis.navigator?.getGamepads?.()??[],
  onAction=()=>{},
  onMoveAxis=()=>{},
  onCameraAxis=()=>{},
  onRadial=()=>{},
  onInputModeChange=()=>{},
  deadzone=.18
}={}){
  const prev=new Array(16).fill(false);
  let inputMode='keyboard',activeRadial=null,radialIndex=-1,radialCancelled=false,wasMoving=false,connected=false;

  const setMode=next=>{if(next!==inputMode){inputMode=next;onInputModeChange(next);}};

  function poll(now=0){
    const pads=Array.from(getGamepads()??[]).filter(Boolean);
    const pad=pads.find(p=>p.connected!==false)??null;
    if(!pad){
      if(connected){connected=false;radialCancelled=false;prev.fill(false);if(activeRadial){activeRadial=null;radialIndex=-1;onRadial(null);}}
      return {connected:false,inputMode};
    }
    connected=true;
    const buttons=pad.buttons??[],axes=pad.axes??[];
    const cur=Array.from({length:16},(_,i)=>pressed(buttons[i]));
    const justPressed=i=>cur[i]&&!prev[i];

    const lx=axisVal(axes[0]??0,deadzone),ly=axisVal(axes[1]??0,deadzone);
    const rx=axisVal(axes[2]??0,deadzone),ry=axisVal(axes[3]??0,deadzone);
    const anyActive=cur.some(Boolean)||Math.hypot(lx,ly)>.02||Math.hypot(rx,ry)>.02;
    if(anyActive)setMode('gamepad');

    // Radial wheel handling: LB = Ability Wheel, RB = Squad Order Wheel.
    const nextRadial=cur[GAMEPAD_BUTTONS.LB]?'ability':cur[GAMEPAD_BUTTONS.RB]?'order':null;
    // B cancels even when released before the bumper. Keep the wheel closed
    // until both bumpers are up so a held stick can't reselect the order.
    if(justPressed(GAMEPAD_BUTTONS.B)&&(nextRadial||activeRadial))radialCancelled=true;
    if(radialCancelled){
      if(activeRadial){activeRadial=null;radialIndex=-1;onRadial(null);}
    }else if(nextRadial){
      const items=nextRadial==='ability'?RADIAL_ABILITY_SLOTS:RADIAL_ORDER_SLOTS;
      const idx=radialSelectionFromAxis(rx,ry,items.length);
      const changed=activeRadial!==nextRadial||idx>=0&&radialIndex!==idx;
      if(activeRadial!==nextRadial||idx>=0)radialIndex=idx;
      activeRadial=nextRadial;
      if(activeRadial==='order'){
        if(justPressed(GAMEPAD_BUTTONS.DPAD_LEFT))onAction('squad_prev');
        if(justPressed(GAMEPAD_BUTTONS.DPAD_RIGHT))onAction('squad_next');
      }
      if(changed)onRadial({kind:activeRadial,items,activeIndex:radialIndex});
    }else if(activeRadial){
      const items=activeRadial==='ability'?RADIAL_ABILITY_SLOTS:RADIAL_ORDER_SLOTS;
      const chosen=radialIndex>=0?items[radialIndex]:null;
      const closedKind=activeRadial;
      activeRadial=null;radialIndex=-1;
      onRadial(null);
      if(chosen)onAction('radial_commit',{radial:closedKind,slot:chosen});
    }

    // Standard button edge triggers (skipped while a radial is being chosen except cancel).
    if(!activeRadial&&!radialCancelled){
      if(justPressed(GAMEPAD_BUTTONS.RT))onAction('pause');
      if(justPressed(GAMEPAD_BUTTONS.LT))onAction('slow_time');
      if(justPressed(GAMEPAD_BUTTONS.A))onAction('act_on_target');
      if(justPressed(GAMEPAD_BUTTONS.B))onAction('cancel_or_menu');
      if(justPressed(GAMEPAD_BUTTONS.X))onAction('combat_toggle');
      if(justPressed(GAMEPAD_BUTTONS.Y))onAction('target_next_enemy');
      if(justPressed(GAMEPAD_BUTTONS.MENU))onAction('menu');
      if(justPressed(GAMEPAD_BUTTONS.VIEW))onAction('map_overlay');
      if(justPressed(GAMEPAD_BUTTONS.L3))onAction('walk_toggle');
      if(justPressed(GAMEPAD_BUTTONS.R3))onAction('camera_follow');
      if(justPressed(GAMEPAD_BUTTONS.DPAD_LEFT))onAction('party_prev');
      if(justPressed(GAMEPAD_BUTTONS.DPAD_RIGHT))onAction('party_next');
      if(justPressed(GAMEPAD_BUTTONS.DPAD_UP))onAction('snap_left');
      if(justPressed(GAMEPAD_BUTTONS.DPAD_DOWN))onAction('snap_right');
    }

    // Left stick: smooth directional movement + analog walk (< 0.55) / run (>= 0.55).
    const moveMag=Math.hypot(lx,ly);
    if(moveMag>.05){
      wasMoving=true;
      onMoveAxis({x:lx,y:ly,magnitude:Math.min(1,moveMag),walk:moveMag<.55});
    }else if(wasMoving){
      wasMoving=false;
      onMoveAxis({x:0,y:0,magnitude:0,walk:false,stopped:true});
    }

    // Right stick: camera pan when no radial menu is open.
    if(!activeRadial&&!radialCancelled&&Math.hypot(rx,ry)>.05)onCameraAxis({x:rx,y:ry,now});
    if(!nextRadial)radialCancelled=false;

    for(let i=0;i<16;i++)prev[i]=cur[i];
    return {connected:true,inputMode,activeRadial,radialIndex,moving:wasMoving};
  }

  // Menu navigation holds the controls until every button is released.
  // Discard a half-finished wheel so release cannot issue a field command.
  function suspend(){
    prev.fill(false);radialCancelled=false;
    if(activeRadial){activeRadial=null;radialIndex=-1;onRadial(null);}
    if(wasMoving){wasMoving=false;onMoveAxis({x:0,y:0,magnitude:0,walk:false,stopped:true});}
  }

  return {
    poll,suspend,
    notifyKeyboardOrMouse(){setMode('keyboard');},
    get inputMode(){return inputMode;},
    get connected(){return connected;},
    get activeRadial(){return activeRadial;},
    dispose(){activeRadial=null;radialIndex=-1;radialCancelled=false;wasMoving=false;onRadial(null);}
  };
}
