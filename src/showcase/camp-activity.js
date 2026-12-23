// Cosmetic service routines. They never move a simulation actor, change a
// target position, schedule commands or consume gameplay randomness.
const ROUTINES=new Set(['watch','work','carry','rest']);
export function campActivityFor(world,actorId){
  if(world?.kind!=='camp')return null;
  const routine=world.campPresentation?.ambient?.find(a=>a.id===actorId)?.routine;
  return ROUTINES.has(routine)?routine:null;
}
export function sampleCampActivity(world,actor,{time=0,reducedMotion=false}={}){
  const routine=campActivityFor(world,actor?.id);
  if(!routine||!actor.alive||actor.moving||actor.action)return null;
  const hero=world.actors.find(a=>a.id===world.heroId);
  if(hero&&Math.hypot(actor.x-hero.x,actor.z-hero.z)<3.2)return null;
  // Unequal work/rest beats and a stable per-person offset avoid a camp of
  // synchronized swaying figures. No position or interaction target moves.
  let seed=0;for(const ch of actor.id)seed=(seed*31+ch.charCodeAt(0))>>>0;
  const duration={watch:14,work:9,carry:12,rest:17}[routine],seconds=Number.isFinite(time)?Math.max(0,time):0;
  const cycle=((seconds+seed%97/7)%duration)/duration;
  const active=cycle<.68?cycle/.68:1,beat=active>=1?0:Math.sin(active*Math.PI)**2;
  const phase=reducedMotion?.5:routine==='work'?beat*(.82+.18*Math.sin(active*Math.PI*6)):routine==='watch'?.5+.5*Math.sin(cycle*Math.PI*2)**3:beat;
  return {motion:`camp-${routine}`,phase};
}

// Deterministic presentation-only ambient camp patrol for sentries & porters when the hero is away (> 3.2 m).
// Never alters simulation actor coordinates, target picking, or RNG streams.
export function sampleCampPatrol(world,actor,{time=0,reducedMotion=false}={}){
  if(reducedMotion||world?.kind!=='camp'||!actor?.alive||actor.moving||actor.action)return null;
  const routine=campActivityFor(world,actor.id);
  if(routine!=='watch'&&routine!=='carry')return null;
  const hero=world.actors.find(a=>a.id===world.heroId);
  if(hero&&Math.hypot(actor.x-hero.x,actor.z-hero.z)<3.2)return null;
  let seed=0;for(const ch of actor.id)seed=(seed*31+ch.charCodeAt(0))>>>0;
  const period=routine==='watch'?18:14,seconds=Number.isFinite(time)?Math.max(0,time):0;
  const phase=((seconds+(seed%83)/5)%period)/period;
  const angle=((seed%12)/12)*Math.PI*2;
  const leg=phase<.35?phase/.35:phase<.5?1:phase<.85?1-(phase-.5)/.35:0;
  const paused=phase>=.35&&phase<.5||phase>=.85;
  const reach=routine==='watch'?1.15:.85;
  const dist=(leg-.5)*2*reach;
  const dir=phase<.5?angle:angle+Math.PI;
  return {dx:Math.cos(angle)*dist,dz:Math.sin(angle)*dist,yaw:paused?angle+Math.PI/2:dir,motion:paused?`camp-${routine}`:'walk',phase:paused?.5:(seconds*1.3)%1};
}

// Species-specific ambient idle/grazing/breathing motion for G4 camp & baggage animals (presentation only).
const ANIMAL_PATTERNS=Object.freeze({
  horse:{cycle:7.5,bob:.025,pitch:.09,sway:.05,breathe:.015},
  mule:{cycle:8.5,bob:.02,pitch:.11,sway:.04,breathe:.014},
  ox:{cycle:10.5,bob:.016,pitch:.08,sway:.03,breathe:.018},
  dog:{cycle:4.2,bob:.022,pitch:.06,sway:.12,breathe:.022}
});
export function sampleAnimalMotion(animalId,placement={},{time=0,reducedMotion=false}={}){
  const neutral={yOffset:0,pitch:0,yawOffset:0,scaleY:1};
  if(reducedMotion)return neutral;
  const id=String(animalId??'').toLowerCase();
  const species=id.includes('horse')||id.includes('cavalry')?'horse':id.includes('mule')||id.includes('donkey')?'mule':id.includes('ox')||id.includes('bull')?'ox':id.includes('dog')||id.includes('hound')?'dog':null;
  if(!species)return neutral;
  const pat=ANIMAL_PATTERNS[species];
  let seed=0;for(const ch of `${animalId}:${Math.round((placement.x??0)*10)}:${Math.round((placement.z??0)*10)}`)seed=(seed*31+ch.charCodeAt(0))>>>0;
  const t=(Number.isFinite(time)?Math.max(0,time):0)+(seed%61)/7;
  const c=(t%pat.cycle)/pat.cycle;
  const graze=c>.55&&c<.88?Math.sin(((c-.55)/.33)*Math.PI):0;
  return {
    yOffset:Math.sin(t*2.1)*.008-graze*pat.bob,
    pitch:graze*pat.pitch,
    yawOffset:Math.sin(t*(Math.PI*2/pat.cycle))*pat.sway,
    scaleY:1+Math.sin(t*2.4)*pat.breathe
  };
}
