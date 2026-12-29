// Procedural regional harmonic stems, authentic Latin command cues, and
// opt-in browser SpeechSynthesis for dramatic Story Scenes and military barks.
// Pure synthesis (no external files, no gameplay RNG); safe no-op in Node.

export const REGIONAL_THEMES=Object.freeze({
  danube:Object.freeze({id:'danube',label:'Danube Frontier',rootHz:110,fifths:[1,1.5,1.333,1.189],tempo:.6,drumHz:74}),
  east:Object.freeze({id:'east',label:'Eastern Siege & Palmyra',rootHz:123.47,fifths:[1,1.067,1.5,1.414],tempo:.5,drumHz:88}),
  senate:Object.freeze({id:'senate',label:'Roman Senate & Curia',rootHz:130.81,fifths:[1,1.5,1.25,2],tempo:.8,drumHz:66}),
  imperial:Object.freeze({id:'imperial',label:'Imperial Accession',rootHz:146.83,fifths:[1,1.5,2,1.333],tempo:.48,drumHz:72})
});

export function regionalThemeFor(chapter=1,kind='field'){
  if(kind==='chamber'||chapter===7||chapter===8)return REGIONAL_THEMES.senate;
  if(chapter===12)return REGIONAL_THEMES.imperial;
  if(chapter===5||chapter===6||chapter===9)return REGIONAL_THEMES.east;
  return REGIONAL_THEMES.danube;
}

// Deterministic, click-free regional stem accompanying adaptive tension (< 256 KB).
export function regionalMotifSamples(chapter=1,mood='engaged',{kind='field',sampleRate=22050}={}){
  if(!['engaged','urgent','chamber','ceremony'].includes(mood))return null;
  const theme=regionalThemeFor(chapter,kind),duration=2.4;
  const length=Math.round(duration*sampleRate),samples=new Float32Array(length);
  const urgent=mood==='urgent',step=urgent?theme.tempo*.5:theme.tempo;
  const pulses=[];for(let p=0;p<duration-.05;p+=step)pulses.push(p);
  let seed=(0x2468ace1^(chapter*7919))>>>0;
  for(let i=0;i<length;i++){
    const t=i/sampleRate;let v=0;
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    const noise=((seed>>>0)/2147483648)-1;
    // Regional percussion pulse (softer in chamber/ceremony, urgent double-time in battle).
    const drumGain=mood==='chamber'?.08:urgent?.26:.18;
    for(const [n,pulse]of pulses.entries()){
      const age=t-pulse;if(age<0||age>.26)continue;
      const accent=n%4===0?1:n%2===0?.68:.44;
      v+=(Math.sin(2*Math.PI*(theme.drumHz*age+3*(1-Math.exp(-age*22))))*Math.exp(-age*24)*drumGain
        +noise*Math.exp(-age*85)*.06)*accent*Math.min(1,age/.004);
    }
    // Regional modal harmonic fifths (low-passed warm brass/lyre resonance).
    const slot=Math.floor((t/duration)*theme.fifths.length)%theme.fifths.length;
    const f0=theme.rootHz,f1=f0*theme.fifths[slot];
    const pad=(Math.sin(2*Math.PI*f0*t)*.65+Math.sin(2*Math.PI*f1*t)*.35+Math.sin(2*Math.PI*f0*2*t)*.14);
    v+=pad*(urgent?.045:.035)*Math.sin(Math.PI*t/duration)**2;
    const env=Math.min(1,t/.01,(duration-t)/.03);
    samples[i]=Math.max(-.55,Math.min(.55,v*env));
  }
  samples[0]=0;samples[length-1]=0;
  return {theme:theme.id,label:theme.label,samples,sampleRate};
}

export const LATIN_ORDERS=Object.freeze({
  advance:Object.freeze({latin:'Signa inferte!',translation:'Advance the standards!',cue:'order-advance'}),
  hold:Object.freeze({latin:'Consistite!',translation:'Hold fast!',cue:'order-hold'}),
  'shield-wall':Object.freeze({latin:'Testudo!',translation:'Lock shields!',cue:'order-testudo'}),
  wedge:Object.freeze({latin:'Cuneum formate!',translation:'Form the wedge!',cue:'order-cuneus'}),
  line:Object.freeze({latin:'Acies dirigite!',translation:'Dress the line!',cue:'order-hold'}),
  attack:Object.freeze({latin:'Incursus!',translation:'Engage the enemy!',cue:'order-advance'}),
  charge:Object.freeze({latin:'Impetum facite!',translation:'Charge!',cue:'order-charge'}),
  withdraw:Object.freeze({latin:'Pedem referte!',translation:'Fall back in order!',cue:'order-withdraw'}),
  restore:Object.freeze({latin:'Ad signa!',translation:'To the standards!',cue:'order-rally'}),
  lie_in_wait:Object.freeze({latin:'In insidiis!',translation:'Hold in ambush!',cue:'order-hold'}),
  feigned_retreat:Object.freeze({latin:'Simulate fugam!',translation:'Feign flight!',cue:'order-withdraw'}),
  rally:Object.freeze({latin:'Roma invicta!',translation:'Rome unconquered!',cue:'order-rally'}),
  'advance-sounded':Object.freeze({latin:'Signa canite!',translation:'Sound the advance!',cue:'order-advance'})
});

export function latinCommandCallout(events,world){
  for(const e of events??[]){
    if(e.kind==='advance-sounded')return {...LATIN_ORDERS['advance-sounded'],actorId:world?.heroId??'hero'};
    if(e.kind==='rally')return {...LATIN_ORDERS.rally,actorId:e.actorId??world?.heroId??'hero'};
    if(e.kind==='path-technique'&&e.latin)return {latin:`${e.latin}!`,translation:e.technique,cue:'inspire',actorId:e.actorId};
    if(e.kind==='order'){
      const squad=world?.squads?.find(q=>q.id===e.squadId);
      if(!squad||squad.side==='enemy')continue;
      const entry=LATIN_ORDERS[e.order];
      if(entry)return {...entry,squadId:squad.id};
    }
  }
  return null;
}

// Strictly opt-in voice synthesis (off by default); never blocks or throws in Node or headless browsers.
export function speakLine(text,{enabled=false,rate=.96,pitch=.95,volume=1,lang='en-US',synth=globalThis.speechSynthesis}={}){
  if(!enabled||!text||!synth||typeof globalThis.SpeechSynthesisUtterance!=='function')return false;
  try{
    synth.cancel?.();
    const u=new globalThis.SpeechSynthesisUtterance(String(text));
    u.rate=Math.max(.6,Math.min(1.4,rate));
    u.pitch=Math.max(.6,Math.min(1.4,pitch));
    u.volume=Math.max(0,Math.min(1,volume));u.lang=lang;
    synth.speak?.(u);
    return true;
  }catch{return false;}
}
