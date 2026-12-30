// Convert a real-time world to a stage encounter without loading a renderer.
// The same positions, casualties and objectives feed both views.
import {standardNumber} from '../ui/standards.js';
import {ITEMS} from '../data/realtime-rules.js';
import {actorById} from '../core/realtime/abilities.js';
import {containerById} from '../data/containers.js';
import {campActivityFor} from './camp-activity.js';

export const TILE=2.5;
// Simulation metres (from the map's north-west corner) as the stage's fractional tiles, and back.
export const stageTile=(x,z)=>({x:x/TILE-.5,y:z/TILE-.5});
export const simPoint=(world,ground)=>ground&&{x:ground.x+world.map.width*TILE/2,z:ground.z+world.map.height*TILE/2};
export const worldPoint=(world,p)=>({x:p.x-world.map.width*TILE/2,z:p.z-world.map.height*TILE/2});
// The figure shows what the rules use: a trained soldier's kit, and a shield only for a man who carries one.
// A man outside a squad stands alone (no formation crowd).
// In a chamber (chamber-world.js) each figure carries the Contest's own readings: his
// bloc (the toga trim and letter), a member's stance (his posture and marker) and a speaker's Resolve.
export const aidStatus=a=>a.alive&&(a.down||a.carriedBy)?a.carriedBy?'Carried':'Needs aid':null;
export function stageUnit(actor,{appearance,campActivity}={}){
  const unit={id:actor.id,name:actor.name,side:actor.side,role:actor.role,...(actor.mounted?{mounted:true}:{}),...stageTile(actor.x,actor.z),hp:actor.hp,maxHp:actor.maxHp,facing:'east',morale:80,
    intent:'',hidden:false,trained:actor.side==='player',shield:actor.kit.some(id=>ITEMS[id]?.shield),crowd:false,
    ...((actor.id==='hero'||actor.side==='player'||actor.veteranId)&&!actor.civic?{equipment:[...actor.kit]}:{}),
    ...(actor.id==='hero'&&appearance?{appearance:{...appearance}}:{}),...(campActivity?{campActivity}:{})};
  if(aidStatus(actor))unit.aid=aidStatus(actor);
  const c=actor.civic;if(!c)return unit;
  // A hearing's presiding magistrate wears the toga and presides: no stance and no Resolve.
  if(c.role==='magistrate')return {...unit,role:'speaker',trained:false,shield:false,presides:true};
  return {...unit,trained:false,shield:false,bloc:c.bloc,interest:c.interest,vote:c.vote,...(c.role==='voter'?{stance:c.stance}:{resolve:c.resolve,maxResolve:c.maxResolve,blunted:c.blunted})};
}
// A squad (from Chapter IV) is drawn as one figure, its foremost standing man,
// with his comrades as that figure's crowd (formation.js), each where the world
// puts him. Its readout is the squad's: strength and morale.
export const upright=a=>!!a&&a.alive&&!a.down&&!a.carriedBy;
export const shownMember=a=>upright(a)&&!(a.hidden&&a.side==='enemy');
// The man the figure shows: the standing man with the lowest slot or, once all
// have fallen, the last to fall (the lowest slot among them).
export function squadLeader(world,squad){
  let lead=null,last=null;
  for(const id of squad.members){
    const m=actorById(world,id);if(!m)continue;
    if(shownMember(m)){if(!lead||m.slot<lead.slot)lead=m;}
    else if(!m.alive&&(!last||m.diedAt>last.diedAt||m.diedAt===last.diedAt&&m.slot<last.slot))last=m;
  }
  return lead??last;
}
export function squadUnit(world,squad){
  const lead=squadLeader(world,squad),at=lead??{x:squad.x,z:squad.z};
  return {id:squad.id,name:squad.name,side:squad.side,role:squad.role,...stageTile(at.x,at.z),hp:Math.ceil(squad.strength-1e-9),maxHp:squad.maxStrength,
    facing:'east',morale:squad.morale,intent:'',hidden:false,trained:squad.side!=='enemy',shield:!!lead?.kit?.some(id=>ITEMS[id]?.shield),
    crowd:Math.max(0,squad.maxMen-1),squad:true,standard:standardNumber(world,squad)};
}
// The field objects as the stage's field features draw them (battlefield-features.js), on the
// fine map's tiles: a shut gate is its gate and timber across the rest of its line, and a
// breached one rubble on each of its tiles; a footbridge or a breach is a section on each
// tile of its crossing. Each carries its line (structure-registry.js) and a gate who holds it.
function stageField(world){
  const f=world.field;if(!f)return null;const tile=v=>Math.floor(v/2.5),objects=[];
  for(const o of world.objects??[]){
    if(!o.field)continue;const base={kind:o.kind,label:o.name,state:o.state,orientation:o.orientation,progress:o.progress,required:o.required,
      ...(o.state==='burning'?{rounds:Math.max(1,o.rounds)}:{}),...(o.fortified&&o.kind==='gate'?{holder:o.holder??null,integrity:o.integrity}:{})};
    if(o.cells?.length){
      const mid=Math.floor(o.cells.length/2);
      o.cells.forEach(([x,y],i)=>{
        if(o.kind==='bridge'||o.kind==='breach'||o.kind==='gate'&&o.state==='breached')objects.push({...base,id:`${o.id}-${i}`,x,y,line:o.id,...(i===mid?{}:{section:true})});
        else if(i===mid)objects.push({...base,id:o.id,x,y,line:o.id});
        else if(o.state==='closed')objects.push({id:`${o.id}-timber-${i}`,kind:'barricade',label:o.name,state:'intact',x,y,line:o.id,gatePanel:true});
      });
    }else objects.push({...base,id:o.id,x:tile(o.x),y:tile(o.z)});
  }
  return {landmark:f.landmark,objects,choice:f.choice,outcome:f.outcome,deadline:f.deadline};
}
// The ground the stage draws: the world's, with a shut gate's line shown as the ground under
// it (the gate and its timber stand there instead, and open without rebuilding the ground).
function stageTerrain(world){
  const gates=(world.objects??[]).filter(o=>o.field&&['gate','breach'].includes(o.kind)&&o.cells?.length);if(!gates.length)return world.map.terrain;
  const terrain=world.map.terrain.map(row=>[...row]);for(const g of gates)for(const [x,y]of g.cells)terrain[y][x]=g.kind==='breach'?'grass':g.under;return terrain;
}
// The stage's encounter: the campaign map with the world's actors, and no turn-based markers.
// A campaign battle's world walks an upsampled map (2.5 m tiles); the stage builds that one.
export function stageEncounter(encounter,world,{appearance,wayOut=null}={}){
  const fine=world.map.width!==encounter.width||world.map.height!==encounter.height?{width:world.map.width,height:world.map.height,terrain:stageTerrain(world)}:{};
  const squads=(world.squads??[]).filter(q=>q.members.some(id=>{const m=actorById(world,id);return m&&(!m.hidden||m.side!=='enemy');})).map(q=>squadUnit(world,q));
  return {...encounter,...fine,units:[...world.actors.filter(a=>!a.squadId&&(!a.hidden||a.side!=='enemy')).map(a=>stageUnit(a,{appearance,campActivity:campActivityFor(world,a.id)})),...squads],...stageMission(world),
    field:stageField(world),containers:stageContainers(world),fortifications:world.fortifications??null,elevations:world.map.elevations??[],operation:null,reinforcements:[],status:'active',turn:1,log:[],
    ...stageWayOut(world,wayOut),...stageAftermath(world)};
}
// The walked field after a win (aftermath.js): where the beaten side's fallen lie, in metres from the board's corner,
// for the gear the stage lays beside them (field-models.js). No other field carries it.
function stageAftermath(world){
  if(!world.aftermath)return {};
  return {aftermath:{fallen:(world.actors??[]).filter(a=>a.side==='enemy'&&!a.alive&&Number.isFinite(a.x)&&Number.isFinite(a.z)).map(a=>({id:a.id,x:+a.x.toFixed(2),z:+a.z.toFixed(2)}))}};
}
// A camp's way out, marked once the page says the column can march (app.js campWayOut): on the stage's tiles.
function stageWayOut(world,wayOut){
  const exit=wayOut&&world.kind==='camp'?(world.objects??[]).find(o=>o.kind==='exit'):null;
  return exit?{wayOut:{...stageTile(exit.x,exit.z),label:wayOut.label??exit.name}}:{};
}
// The containers in sight (container-props.js), in the stage's centred metres, each
// facing the middle of the board: closed, open with something left, or open and
// emptied. A hidden cache stays off the stage until it is found. On a won field
// walked again (release 14, aftermath.js) the road to camp is a waypost among them,
// its board pointing away from the middle; a camp's way out is its scenery's.
export function stageContainers(world){
  const hx=world.map.width*TILE/2,hz=world.map.height*TILE/2,camp=world.kind==='camp';
  const boxes=(world.objects??[]).filter(o=>o.kind==='container'&&!o.hidden).map(o=>{
    const x=o.x-hx,z=o.z-hz,d=Math.hypot(x,z)||1,data=containerById(o.container),open=camp?!!o.opened:!!o.opened;
    return {id:o.id,box:data?.kind??'chest',x,z,face:[+(-x/d).toFixed(3),+(-z/d).toFixed(3)],open,
      empty:camp?!!o.empty:open&&!o.contents?.length,lockable:!!data?.lock,locked:camp?!!o.locked&&!!data?.lock:!!o.lock&&!o.unlocked};
  });
  const ways=camp?[]:(world.objects??[]).filter(o=>o.kind==='exit').map(o=>{const x=o.x-hx,z=o.z-hz,d=Math.hypot(x,z)||1;
    return {id:o.id,box:'waypost',x,z,face:[+(x/d).toFixed(3),+(z/d).toFixed(3)]};});
  return [...boxes,...ways];
}
// The objective's markers as the board shows them (stage-readout.js missionReadouts): the goal, the
// positions to secure and the next wave, on the stage's 2.5 m tiles. A camp or chamber has none.
function stageMission(world){
  const m=world.mission;if(!m||world.kind==='camp'||world.kind==='chamber')return {mission:null,goal:null};const tile=p=>({x:Math.floor(p.x/2.5),y:Math.floor(p.z/2.5)});
  const wave=(m.waves??[]).find(w=>!w.arrived);
  return {mission:{mode:m.mode,rounds:true,points:(m.points??[]).map(p=>({...tile(p),secured:!!p.secured})),waves:wave?[{...tile(wave),turn:wave.round,arrived:false}]:[]},
    goal:m.goal?tile(m.goal):null};
}
