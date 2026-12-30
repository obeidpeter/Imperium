// Touch has no hover. Holding a finger still on the board for a moment shows
// what a tap there would do (onHold gets the touch point), and the release that
// ends the hold is then swallowed so it commits nothing. Moving the finger
// further than the slop cancels the hold: that is a drag or a scroll.
// Presentation only: no game state, rules or gameplay randomness.
export const HOLD_MS=450,HOLD_SLOP=7;
// A timer over 100 ms late may be ahead of input queued during a long frame.
// Allow one extra input window in that case. A new animation frame can itself
// take seconds on a stalled GPU, so the wait is bounded and never repeated.
const LATE_MS=100,DRAIN_MS=120;
export function createTouchHold(onHold,{delay=HOLD_MS,slop=HOLD_SLOP,timers=globalThis}={}){
  let timer=null,start=null,held=false;
  const cancel=()=>{if(timer!==null)timers.clearTimeout(timer);timer=null;};
  const preview=()=>{
    timer=null;
    if(!start||held)return;
    held=true;
    onHold({clientX:start.x,clientY:start.y});
  };
  const moved=e=>Math.hypot(e.clientX-start.x,e.clientY-start.y)>slop;
  return {
    down(event){
      cancel();held=false;start=null;
      if(event.pointerType!=='touch')return;
      start={x:event.clientX,y:event.clientY,id:event.pointerId,time:event.timeStamp};
      const scheduled=timers.performance?.now();
      timer=timers.setTimeout(()=>{
        if(scheduled!=null&&timers.performance.now()-scheduled>delay+LATE_MS){
          timer=timers.setTimeout(preview,DRAIN_MS);
        }else preview();
      },delay);
    },
    move(event){
      if(start&&start.id===event.pointerId&&moved(event)){cancel();start=null;held=true;}
    },
    up(event){
      cancel();
      // A long render can deliver pointerup before the hold timer. Use the
      // times of the original input events, even when both arrive together.
      if(start&&event?.type==='pointerup'&&event.pointerType==='touch'){
        if(event.pointerId!==start.id||moved(event))held=true;
        else if(event.timeStamp-start.time>=delay)preview();
      }
      start=null;
    },
    configure(options={}){const next=Number(options.delay);if(Number.isFinite(next)&&next!==delay){cancel();held=false;start=null;delay=Math.max(250,Math.min(1200,next));}},
    // A hold or drag consumes its release once. The next press starts fresh.
    consume(){const was=held;held=false;return was;},
    dispose(){cancel();held=false;start=null;},
  };
}
