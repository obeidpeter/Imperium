// One campaign contract. Each simulation supplies its own geometry, clock
// and phase transitions. No presentation, save or random state lives here.
import {CHAPTERS} from '../data/campaign.js';
import {MISSION_GUIDANCE} from '../data/campaign-guidance.js';
import {DONATIVES,TP} from '../data/soldier.js';
import {leadershipLimit} from './leadership.js';
import {admissionNeedsSponsor} from './hearings.js';

const drill=['move','strike','brace','throw'];
const camp=['prepare','stratagem','allocate','negotiate','judge'];
const field=new Set([...drill,'assist','scout','order','formation','rally','deploy']);
const contracts=new Map();
for(const chapter of CHAPTERS)for(const data of chapter.encounters){
  const contest=data.kind==='contest';
  const reward=Object.freeze({army:contest?0:3,political:contest?3:0,objective:TP.objective[data.id]??2,
    denarii:DONATIVES[data.id]??0,leadership:leadershipLimit(data.id)});
  const consequence=chapter.encounters.at(-1)===data?'Promotion review':'Return to camp';
  contracts.set(data.id,Object.freeze({id:data.id,kind:data.kind,chapter:chapter.id,title:data.title,objective:data.objective,
    ability:data.requiredAbility??null,reward,consequence}));
}
export const missionContract=id=>contracts.get(id);
export function missionBriefing(e,m=e?.mission){
  const contract=missionContract(e?.id),objective=m?.objective??m?.label??e?.objective??contract?.objective??'';
  const [heading,advice]=admissionNeedsSponsor(e)?['Choose a sponsor','Present a case, use Denounce and win a majority.']:
    e?.kind==='contest'?['Build a majority that will last',e.issue||'Persuade the chamber before the deadline.']:
    MISSION_GUIDANCE[m?.mode]??['Follow your orders',objective];
  return {heading,advice,objective,description:[heading,objective,advice!==objective?advice:''].filter(Boolean).join('. ')};
}

// A named action counts where it is assigned. The recruit's Brace is
// learned in the drill and still counts on the road, including without a
// shield. New mission campaigns enforce the same action on the live field
// and the board. Older campaigns retain the conditions of their own starts.
export function missingAbilities(s,e=s.encounter){
  const used=e.usedAbilities??[],chapter=s.chapterCapabilities?.[s.chapter]??[],modern=s.contractEdition===1;
  const required=modern?missionContract(e.id)?.ability??e.requiredAbility:e.requiredAbility;
  const missing=[];
  if(admissionNeedsSponsor(e))missing.push('sponsor');
  if(required&&!used.includes(required)&&!((camp.includes(required)||modern&&e.id==='ch1-road')&&chapter.includes(required)))missing.push(required);
  for(const id of e.requiredAbilities??[]){
    if(used.includes(id)||missing.includes(id))continue;
    if((modern||e.kind==='contest'||camp.includes(id))&&chapter.includes(id))continue;
    missing.push(id);
  }
  return missing;
}
export function fieldRequirements(s,e){
  if(s.contractEdition===1)return missingAbilities(s,e).filter(id=>field.has(id));
  return (e.requiredAbilities??[]).filter(id=>field.has(id));
}
export function hearingWon(tally,majority,missing){return tally.for>=majority&&!missing.length;}

// The inputs are objective facts, in the units of the calling simulation.
// Facts are computed lazily by the adapters, especially on every live tick.
export function objectiveReached(mode,f){
  if(f.special!==undefined)return f.special;
  switch(mode){
    case 'training':return drill.every(id=>f.used.includes(id));
    case 'clear':return f.noEnemies&&f.allWaves;
    case 'recover':return f.used.includes('scout')&&f.recovered;
    case 'extract':return f.escortsSafe&&f.commanderHere&&f.held;
    case 'hold':return (f.held||f.approachCleared===true)&&f.uncontested;
    case 'capture':case 'supply':return f.pointsSecured&&f.defence>0;
    case 'defection':return (f.defections??0)>=Math.min(3,f.rivals??3)||f.noEnemies;
    case 'settlement':return (f.meeting??0)>=2;
    case 'surrender':return f.pointsSecured&&f.commanderHere;
    default:return !!f.noEnemies;
  }
}
