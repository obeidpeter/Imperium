// One presentation channel, even with the sound switched off. No read of the
// enemy plan, no stereo hints about a hidden unit, and no event written back.
import {MORALE} from '../data/realtime-squads.js';
export function createFieldAlerts({say,cue,now=()=>performance.now()}){
  let lastWorld,lastRefusal=-Infinity;
  const wavering=new Set();
  function refused(reason){
    const time=now();
    if(time-lastRefusal>900){cue('order-refused',{intensity:.88});lastRefusal=time;}
    say('× Order refused · '+reason,{warning:true,announce:true,priority:3,source:'input'});
  }
  function watch(world,events){
    if(world!==lastWorld){lastWorld=world;wavering.clear();lastRefusal=-Infinity;}
    let alarm=false;
    const lines=[];
    for(const q of world.squads??[]){
      if(q.side==='enemy'||q.strength<=0||q.broken||q.morale>MORALE.shaken){
        // Do not keep sounding the alarm as morale jitters around the threshold.
        if(q.morale>MORALE.shaken+5||q.broken||q.strength<=0)wavering.delete(q.id);
        continue;
      }
      if(q.morale<=MORALE.shaken&&!wavering.has(q.id)){wavering.add(q.id);lines.push(q.name);}
    }
    for(const e of events){
      if(e.kind!=='champion-telegraph')continue;
      const actor=world.actors.find(a=>a.id===e.actorId);
      if(!actor||actor.hidden||actor.down||!actor.alive)continue;
      if(!alarm)cue('champion-horn',{side:'enemy',intensity:1});
      alarm=true;
      say('⚠ '+actor.name+' winds up '+e.name+' · brace or step clear!',{warning:true,announce:true,priority:4,ms:3000,source:'simulation'});
    }
    if(lines.length){
      if(!alarm)cue('line-wavers',{intensity:1});
      say('⚑ Wavering · '+lines.join(', ')+'. Rally or withdraw.',{warning:true,announce:true,priority:3,ms:5200,source:'simulation'});
    }
    return alarm||!!lines.length;
  }
  return {watch,refused};
}
