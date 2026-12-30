import {fielded,membersOf,squadCentre} from './squads.js';
import {sightBlocked} from './sight.js';
import {span} from './navigation.js';
import {TIME} from '../../data/realtime-rules.js';

// Only report an actual target seen from the friendly line. Knowing the
// enemy faction or guessing what its archers prefer is not observation.
const canSee=(w,a,b)=>span(a.x-b.x,a.z-b.z)<=32&&!sightBlocked(w,a,b);
const fit=a=>a.alive&&!a.down&&!a.carriedBy;
export function observedVolley(w){
  if(w?.kind!=='field'||w.status!=='active'||!w.squads?.length||!w.command)return null;
  for(const bow of w.squads){
    if(bow.role!=='archer'||bow.side!=='enemy'||!bow.plan?.targetId||bow.contact||bow.broken||!fielded(w,bow))continue;
    const target=w.squads.find(q=>q.id===bow.plan.targetId&&q.side==='ally'&&q.role==='engineer'&&fielded(w,q));
    const hero=bow.plan.targetId===w.heroId&&w.approach==='breach'&&w.actors.find(a=>a.id===w.heroId&&fit(a)&&!a.hidden);
    if(!hero&&!target||!membersOf(w,bow).some(m=>!m.hidden&&fit(m)))continue;
    const from=squadCentre(w,bow),to=hero||squadCentre(w,target);
    if(sightBlocked(w,from,to))continue;
    const scout=w.actors.find(a=>['player','ally'].includes(a.side)&&fit(a)&&canSee(w,a,from));
    if(!scout)continue;
    const squad=w.squads.filter(q=>q.side==='ally'&&q!==target&&!q.broken&&!q.contact&&fielded(w,q)&&
      !q.pending&&q.order?.kind!=='decoy'&&!w.queue.some(c=>c.kind==='order'&&c.payload.squads.includes(q.id))&&canSee(w,q,from))
      .sort((a,b)=>span(a.x-from.x,a.z-from.z)-span(b.x-from.x,b.z-from.z))[0];
    const aim=['east','south-east','south','south-west','west','north-west','north','north-east'][(Math.round(Math.atan2(to.z-from.z,to.x-from.x)*4/Math.PI)+8)%8];
    const order=(id,command)=>({kind:'order',actorId:w.controlled,payload:{squads:[id],order:command}});
    return {bow:bow.id,target:bow.plan.targetId,from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},aim,
      message:bow.name+' aiming '+aim+' at '+(hero?'the commander with the engineers':target.name)+'. A volley can interrupt work.',
      cover:hero?{kind:'ability',actorId:w.heroId,payload:{abilityId:'brace'}}:order(target.id,{kind:'shield-wall'}),
      coverText:hero?'Brace behind your shield':'Form a shield wall · 1 Command',
      feint:squad?order(squad.id,{kind:'decoy',targetId:bow.id}):null,feintText:squad?'Feint with '+squad.name+' · 1 Command':'No free squad in sight to feint'};
  }
  return null;
}
// The decoy only draws the named archers while visible, for one round.
// Archers still need range and a clear line to loose their arrows.
export function coveringFeint(w,bow,friends){
  return bow.role==='archer'?friends.find(q=>q.order?.kind==='decoy'&&q.order.targetId===bow.id&&
    w.tick-q.order.since<TIME.roundTicks&&!q.broken&&canSee(w,bow,squadCentre(w,q))):null;
}
