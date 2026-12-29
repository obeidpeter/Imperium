// One set of world-space marks for the canvas, WebGL and command list.
// These functions never sample the simulation or change its state.
import {TIME} from '../data/realtime-rules.js';
import {championSector,computeFormationLine,tacticalGround} from '../core/realtime/path-combat.js';
import {span} from '../core/realtime/navigation.js';

export const countdown=warning=>(Math.ceil(warning.remainingTicks*10/TIME.ticksPerSecond)/10).toFixed(1)+' s';
export function tacticalWarnings(intel){
  return [...intel.telegraphs.map(t=>`${t.attacker} · ${t.name} at ${t.target} in ${countdown(t)}. ${t.radius} m reach. Brace or step clear.`),
    ...(intel.volley?[intel.volley.message+' Open mission details for cover and a feint.']:[]),
    ...intel.smokeClouds.map(c=>`Signal smoke at ${Math.round(c.x)}, ${Math.round(c.z)}. ${c.radius} m radius for ${countdown(c)}.`)].join(' ');
}

function circle(c,radius,n=28){
  const points=[];
  for(let i=0;i<=n;i++){
    const a=i*2*Math.PI/n;
    points.push({x:c.x+Math.cos(a)*radius,z:c.z+Math.sin(a)*radius});
  }
  return points;
}
function add(pairs,points){
  for(let i=1;i<points.length;i++)pairs.push([points[i-1],points[i]]);
}
function arrow(pairs,p,ux,uz,size){
  const x=p.x-ux*size,z=p.z-uz*size;
  pairs.push([p,{x:x-uz*size*.5,z:z+ux*size*.5}],[p,{x:x+uz*size*.5,z:z-ux*size*.5}]);
}
export function tacticalShapes(w,{paused=false,formationDrag=null}={}){
  const ground=tacticalGround(w,paused),danger=[],smoke=[],route=[],formation=[],blocked=[],fills=[];
  for(const t of ground.telegraphs){
    const sector=championSector(t),shape=sector.outline();
    add(danger,shape);
    // The second edge advances to contact over this attack's own wind-up.
    const fraction=Math.max(.1,Math.min(1,1-t.remainingTicks/Math.max(1,t.contact-t.start)));
    add(danger,sector.outline(fraction));
    fills.push({points:shape,color:'#ed371b44'});
  }
  if(ground.volley){
    const {from,to}=ground.volley,dx=to.x-from.x,dz=to.z-from.z,d=span(dx,dz);
    if(d>.1){
      const a=Math.min(5,d),tip={x:from.x+dx*a/d,z:from.z+dz*a/d};
      add(danger,[from,tip]);arrow(danger,tip,dx/d,dz/d,Math.min(1,a*.35));
    }
  }
  for(const cloud of ground.smokeClouds){
    const shape=circle(cloud,cloud.radius);
    add(smoke,shape);add(smoke,circle(cloud,cloud.radius*.55,16));
    fills.push({points:shape,color:'#acc0d34d'});
  }
  for(const r of ground.routes){
    add(route,[r.from,...r.points]);
    const end=r.points.at(-1);if(!end)continue;
    const prev=r.points.at(-2)??r.from,dx=end.x-prev.x,dz=end.z-prev.z,d=span(dx,dz);
    if(d>.05)arrow(route,end,dx/d,dz/d,.65);
  }
  if(formationDrag?.lines){
    for(const {point:s,half,men,points} of formationDrag.lines){
      const tip={x:s.x+s.fx*1.8,z:s.z+s.fz*1.8};
      const edge=k=>({x:s.x+k*s.fz*half,z:s.z-k*s.fx*half});
      formation.push([edge(-1),edge(1)],[s,tip]);arrow(formation,tip,s.fx,s.fz,.62);
      add(route,points);
      for(const m of men){
        if(m.blocked)for(const d of [-.34,.34])blocked.push([{x:m.x-.34,z:m.z-d},{x:m.x+.34,z:m.z+d}]);
        else add(formation,circle(m,.32,8));
      }
    }
  }else if(formationDrag?.start&&formationDrag?.end){
    const {start,end,count}=formationDrag;
    formation.push([start,end]);
    for(const s of computeFormationLine(start,end,count)){
      const tip={x:s.x+s.fx*1.4,z:s.z+s.fz*1.4};
      formation.push([s,tip]);arrow(formation,tip,s.fx,s.fz,.45);
      add(formation,circle(s,.42,10));
    }
  }
  return {danger,smoke,route,formation,blocked,fills,ground};
}
