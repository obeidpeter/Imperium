// Reactive campfire scenes: character-voiced moments in camp reacting directly
// to the latest committed battle, wounded comrades, decorations earned,
// Lucan/Sabinus branch choices, and broken political obligations. Pure over state.

import {CHAPTERS,present,recovering,commitments} from './campaign.js';
import {campFor,campPersonPresent} from './camps.js';
import {DECORATIONS} from './soldier.js';

export const VINE_STICK='I brought Varro’s vine stick. See the notch below the grip? He cut it the night you came to camp. He said I should put it in your hand when you reached Rome.';

const roman=n=>['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][n]??String(n);

export function campfireCheckIn(state){
  if(state?.phase!=='camp')return null;
  const last=state.history?.findLast(entry=>entry.kind==='battle');
  if(state.chapter<2&&!last)return null;
  const company=state.company??[];
  const wounded=company.filter(v=>(v.recovery??0)>0);
  const decs=state.soldier?.decorations??[];
  const broken=commitments(state).filter(o=>o.status==='broken');
  const lines=[],mentor=present(state,'mentor');
  const inCamp=id=>campFor(state.chapter)?.people.some(p=>p.id===id&&campPersonPresent(state,p));
  const instructor=mentor?(state.chapter>=7?'Varro · letter':'Varro'):'Veteran instructor';

  if(state.chapter===12){
    lines.push({speaker:instructor,text:mentor?
      'The campfires burn all the way down the Via Flaminia. Men polish eagles they have carried since the Danube.':
      VINE_STICK});
    lines.push({speaker:inCamp('crispus')?'Crispus':'Crispus · dispatch',text:state.meters?.political>=60
      ?'Word from the Curia is steadier than I dared hope. Senators who mocked our northern commissions now ask for private audience.'
      :'Rome’s walls are high, and the Senate is frightened. Every cohort you win before dawn saves a Roman street from fire.'});
  }else if(last){
    const battle=CHAPTERS[last.chapter-1]?.encounters.find(e=>e.id===last.id);
    const title=battle?.title??`Chapter ${roman(last.chapter)}`;
    const report=last.losses===0?'Every formation held the line.':
      last.losses===1?'One formation withdrew.':
      Number.isInteger(last.losses)?`${last.losses} formations withdrew.`:'The watch is set.';
    lines.push({speaker:instructor,text:`The report is in for “${title}”. ${report} The men are eating hot pulse and mending straps.`});
  }else{
    lines.push({speaker:instructor,text:'First watch is set. Rest your shoulders while the camp is quiet—tomorrow the frontier will ask for everything we have.'});
  }

  if(wounded.length){
    const names=wounded.slice(0,2).map(v=>v.name).join(' and ');
    lines.push({speaker:recovering(state,'firmus')?'Surgeon':'Firmus',text:`${names} will mend. No heavy kit until the stitching knits. Give the surgeons oil and linen when you can.`});
  }
  if(decs.length){
    const recent=decs.at(-1);
    const label=typeof recent==='string'?DECORATIONS[recent]?.name??recent.replace(/_/g,' '):recent?.name??'a decoration';
    lines.push(inCamp('aelia')?
      {speaker:'Aelia',text:`The clerks already entered ${label} on your service roll. Soldiers remember who bled beside them. Senators remember what is stamped in bronze.`}:
      {speaker:'Clerk',text:`I entered ${label} on the roll. Your old file asked me to read the citation twice.`});
  }
  if(broken.length){
    lines.push({speaker:inCamp('crispus')?'Crispus':'Clerk',text:`Be warned: ${broken.length} ${broken.length===1?'pledge':'pledges'} went unanswered in the last province. Men with long memories sit in the Curia.`});
  }
  const comrade=state.decisions?.ch2?(present(state,'comrade')?'lucan':'sabinus'):
    company.find(v=>v.id==='lucan'||v.id==='sabinus')?.id;
  if(comrade&&recovering(state,comrade)){
    lines.push({speaker:'Narrator',text:`A folded scrap from ${comrade==='lucan'?'Lucan':'Sabinus'} arrives from the infirmary. “Keep my place by the fire.”`});
  }else if(comrade==='lucan'){
    lines.push({speaker:'Lucan',text:'You trusted the column when the safe men wanted to wait for paper orders. That loyalty will not be forgotten when the frost breaks.'});
  }else if(comrade==='sabinus'){
    lines.push({speaker:'Sabinus',text:'Discipline and clear accounts kept this province from tearing itself apart. Keep your seal ready for the next dispatch.'});
  }

  if(lines.length<2){
    lines.push({speaker:'Narrator',text:'Sparks lift from the watch-fire into the cold air. Somewhere along the rampart, a sentry answers the changing of the watch.'});
  }
  return {
    id:`campfire-${state.chapter}-${last?.id??'open'}`,
    title:'By the Watch-Fire',
    subtitle:`Chapter ${roman(state.chapter)} · Evening in Camp`,
    lines
  };
}
