import {computeFormationLine} from './path-combat.js';
import {formationSlots,frontageOf,menOf,shapeOf,slotPoint,squadById} from './squads.js';
import {liveSelection,orderIntent} from './order-intents.js';
import {reserveOrder,replaced,orderCosts} from './command.js';
import {clampToMap,findRoute,navGrid,span,walkable} from './navigation.js';

// A drag and a pair of taps both mark the line from its first standard to
// its last. The perpendicular points forward. A single squad faces the same
// way but occupies its natural frontage about the first standard.
export function formationPlan(world,selection,start,end){
  const ids=liveSelection(world,selection);
  if(!ids.length||![start?.x,start?.z,end?.x,end?.z].every(Number.isFinite))return null;
  const slots=computeFormationLine(start,end,ids.length),grid=navGrid(world.map);
  // Model reservations on private copies of the small mutable records. This
  // also handles replacement of a shared, already reserved group order.
  const trial={...world,command:{...world.command},queue:world.queue.filter(c=>c.kind==='order')
    .map(c=>({...c,payload:{...c.payload,squads:[...c.payload.squads],costs:{...c.payload.costs}}}))};
  const {fx,fz}=slots[0],lines=[],positions=[];
  let min=Infinity,max=-Infinity;
  for(const [index,id] of ids.entries()){
    const q=squadById(world,id),goal=slots[index]??slots[0],at=clampToMap(grid,goal,1);
    const route=findRoute(grid,q,at),point={...route.stopPoint,fx,fz};
    const distance=route.length;
    const intent=orderIntent(trial,[id],point);
    if(intent.command){
      const next={...intent.command,payload:{...intent.command.payload}};
      reserveOrder(trial,next);trial.queue.push(next);
    }
    const half=frontageOf(world,q)/2,offset=(point.x-start.x)*fz-(point.z-start.z)*fx;
    min=Math.min(min,offset-half);max=Math.max(max,offset+half);
    const men=formationSlots(shapeOf(q),menOf(world,q)).map(slot=>{
      const pos=slotPoint(point,slot);
      const occupied=positions.some(p=>span(pos.x-p.x,pos.z-p.z)<.7);
      const blocked=!walkable(grid,pos.x,pos.z)||occupied||!intent.command;
      positions.push(pos);
      return {...pos,blocked};
    });
    lines.push({id,name:q.name,point,men,half,distance,intent,points:[{x:q.x,z:q.z},...route.points],
      rerouted:span(point.x-goal.x,point.z-goal.z)>.1,blocked:men.filter(m=>m.blocked).length});
  }
  const sent=lines.filter(line=>line.intent.command).map(l=>l.id),accepted=sent.length;
  const cost=Object.values(orderCosts({kind:'advance'},sent)).reduce((a,b)=>a+b,0);
  const credit=replaced(world,sent);
  return {start,end,count:ids.length,lines,fx,fz,width:max-min,accepted,
    cost,credit,remaining:world.command.left+credit-cost,blocked:lines.reduce((n,line)=>n+line.blocked,0),rerouted:lines.some(l=>l.rerouted)};
}

// A marker, two buttons, or an analogue stick can place the same line without
// dragging. Keep the marker at its centre as spacing or direction changes.
export function centeredFormation(world,selection,center,yaw,gap=1){
  const ids=liveSelection(world,selection);
  if(!ids.length||!center)return null;
  const spacing=Math.max(...ids.map(id=>frontageOf(world,squadById(world,id))))+gap;
  const ux=Math.cos(yaw),uz=Math.sin(yaw),half=(ids.length-1)*spacing/2;
  const point=t=>({x:center.x+ux*t,z:center.z+uz*t});
  return formationPlan(world,ids,point(-half),point(half||spacing));
}
