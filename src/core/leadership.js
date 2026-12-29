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
export function battleTraining(e){
  const kills=Math.min(TP.killCap,Math.max(0,Math.floor(e.staged?.killTP??0)));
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
