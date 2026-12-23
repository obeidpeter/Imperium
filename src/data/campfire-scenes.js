// Reactive campfire scenes: character-voiced moments in camp reacting directly
// to the latest committed battle, wounded comrades, decorations earned,
// Lucan/Sabinus branch choices, and broken political obligations. Pure over state.

const roman=n=>['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][n]??String(n);

export function campfireCheckIn(state){
  if(!state||state.phase!=='camp'||state.chapter<2&&!(state.completed?.length))return null;
  const last=state.completed?.at(-1)??null;
  const company=state.company??[];
  const wounded=company.filter(v=>(v.recovery??0)>0);
  const decs=state.soldier?.decorations??[];
  const broken=(state.obligations??[]).filter(o=>o.status==='broken');
  const lines=[];

  if(state.chapter===12){
    lines.push({speaker:'Varro',text:'The campfires burn all the way down the Via Flaminia. Men polish eagles they have carried since the Danube.'});
    lines.push({speaker:'Crispus',text:state.meters?.politics>=60
      ?'Word from the Curia is steadier than I dared hope. Senators who mocked our northern commissions now ask for private audience.'
      :'Rome’s walls are high, and the Senate is frightened. Every cohort you win before dawn saves a Roman street from fire.'});
  }else if(last){
    const title=last.title??`Chapter ${roman(state.chapter-1)}`;
    const losses=last.losses??0;
    if(losses===0){
      lines.push({speaker:'Varro',text:`Not a single veteran lost at ${title}. The new men look at the standard differently tonight—like it will actually bring them home.`});
    }else if(losses>=2){
      lines.push({speaker:'Varro',text:`We poured wine for the empty benches after ${title}. ${losses} good men did not march back through the gate. Keep the watches tight tonight.`});
    }else{
      lines.push({speaker:'Varro',text:`${title} cost us blood, but the line held where it counted. The men are eating hot pulse and mending straps.`});
    }
  }else{
    lines.push({speaker:'Varro',text:'First watch is set. Rest your shoulders while the camp is quiet—tomorrow the frontier will ask for everything we have.'});
  }

  if(wounded.length){
    const names=wounded.slice(0,2).map(v=>v.name).join(' and ');
    lines.push({speaker:'Firmus',text:`${names} will mend, though I have barred ${wounded.length===1?'him':'them'} from heavy kit until the stitching knits. Give the surgeons oil and linen when you can.`});
  }
  if(decs.length){
    const recent=decs.at(-1);
    const label=typeof recent==='string'?recent.replace(/_/g,' '):recent?.name??'a decoration';
    lines.push({speaker:'Aelia',text:`The clerks already entered ${label} on your service roll. Soldiers remember who bled beside them; senators remember what is stamped in bronze.`});
  }
  if(broken.length){
    lines.push({speaker:'Crispus',text:`Be warned: ${broken.length} ${broken.length===1?'pledge':'pledges'} went unanswered in the last province. Men with long memories sit in the Curia.`});
  }
  if(state.branch==='lucan'||state.decisions?.some?.(d=>String(d).includes('lucan'))){
    lines.push({speaker:'Lucan',text:'You trusted the column when the safe men wanted to wait for paper orders. That loyalty will not be forgotten when the frost breaks.'});
  }else if(state.branch==='sabinus'||state.decisions?.some?.(d=>String(d).includes('sabinus'))){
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
