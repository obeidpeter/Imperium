import {TP} from '../data/soldier.js';
import {alive} from './shared.js';

// Read the resolved units shared by both control modes. The paid reward is
// derived at commit, never accepted as a caller-supplied number of points.
const rescue=['ch2-marsh','ch6-wells'];
const escort=['ch3-rolls','ch4-wall','ch6-eagle','ch8-ferry'];
const line=['ch2-rearguard','ch4-gate','ch5-wall','ch8-crossing','ch9-wing'];
const finale='ch12-confrontation';
export function leadershipLimit(id){
  return id===finale?6:rescue.includes(id)||escort.includes(id)?4:line.includes(id)?3:0;
}
export function fieldCommendations({home,steady,ambush}){
  const out=[];
  if(home)out.push({id:'all-home',label:'Every companion came home on his feet',tp:2});
  if(steady)out.push({id:'steady',label:'You kept your feet and your strength',tp:1});
  if(ambush)out.push({id:'ambush',label:'You struck from cover',tp:1});
  return out;
}
const turnField=e=>e.contractEdition===1&&e.kind==='battle'&&e.controls!=='realtime';
export function earnedCommendations(e){
  if(!turnField(e))return e.staged?.commendations??[];
  if(e.status!=='won'||e.type==='training')return [];
  const hero=e.units.find(u=>u.id==='hero'),friends=e.units.filter(u=>u.side==='ally'&&u.veteranId);
  return fieldCommendations({home:friends.length>0&&friends.every(alive),steady:hero&&hero.hp>=hero.maxHp/2});
}
export function battleTraining(e){
  if(e.status&&e.status!=='won'||e.type==='training')return {combat:0,leadership:0,reason:'',total:0};
  let strikes=e.staged?.killTP??0;
  if(turnField(e)){
    const eligible=new Set(e.units.filter(u=>u.id==='hero'||u.side==='ally'&&u.veteranId).map(u=>u.id));
    strikes=e.units.filter(u=>u.side==='enemy'&&!alive(u)&&u.role!=='trainer'&&eligible.has(u.defeatedBy)).length;
  }
  const kills=Math.min(TP.killCap,Math.max(0,Math.floor(strikes)));
  let reason='';
  if(e.tacticsEdition===35&&e.kind==='battle'&&e.status==='won'){
    const escorts=e.units.filter(u=>u.role==='escort');
    const ranks=e.units.filter(u=>u.side==='ally'&&!u.id.startsWith('party'));
    const intact=escorts.length&&escorts.every(u=>alive(u)&&u.escorted!==false);
    if(rescue.includes(e.id)&&intact&&e.usedAbilities?.includes('assist'))reason='Wounded brought home';
    else if(escort.includes(e.id)&&intact)reason='Convoy brought through intact';
    else if(line.includes(e.id)&&ranks.length&&ranks.every(u=>alive(u)&&!u.broken&&u.morale>=40&&u.cohesion>=40))reason='Line held together';
    else if(e.id===finale&&['settlement','surrender'].includes(e.route))reason='Terms accepted';
  }
  const leadership=reason?leadershipLimit(e.id):0;
  const combat=Math.min(kills,TP.killCap-leadership);
  return {combat,leadership,reason,total:combat+leadership};
}
