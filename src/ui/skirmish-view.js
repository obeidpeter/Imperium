import {SKIRMISH_DOCTRINES,SKIRMISH_FACTIONS,SKIRMISH_MODES,SKIRMISH_THEATRES} from '../core/realtime/skirmish.js';
import {TRAINING_PATHS} from '../data/realtime-rules.js';
import {esc} from './view-helpers.js';

// Frontier Skirmish & War-Room configurator modal + standalone skirmish shell.
// Runs completely outside the player's primary campaign chronicle and never saves over it.

export const DEFAULT_SKIRMISH_CONFIG=Object.freeze({
  theatre:'danube-road',faction:'goths',mode:'cohort',path:'legionary',
  difficulty:'standard',weather:'clear',timeOfDay:'day',doctrine:'adaptive'
});

const DOCTRINE_LABELS=Object.freeze({
  adaptive:'Adaptive (chapter planner)',
  'flank-left':'Left-flank sweep',
  pincer:'Double pincer',
  fix:'Frontal press',
  feint:'Feigned withdrawal'
});

export function skirmishSetupView(config=DEFAULT_SKIRMISH_CONFIG){
  const c={...DEFAULT_SKIRMISH_CONFIG,...config};
  const select=(id,label,entries,current)=>`<label class="skirmish-field" for="${id}"><span>${esc(label)}</span><select id="${id}">`+
    `${entries.map(([val,text])=>`<option value="${esc(val)}"${current===val?' selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
  const theatreCards=Object.values(SKIRMISH_THEATRES).map(t=>`<label class="skirmish-theatre-card${c.theatre===t.id?' is-selected':''}">`+
    `<input type="radio" name="skirmish-theatre" value="${esc(t.id)}"${c.theatre===t.id?' checked':''}>`+
    `<strong>${esc(t.name)}</strong><small>${esc(t.year)} · ${esc(t.summary)}</small></label>`).join('');
  return `<div class="skirmish-setup"><div class="panel-lead"><p class="eyebrow">FRONTIER SKIRMISH · WAR-ROOM SANDBOX</p>`+
    `<p>Test formations, timed counter-ripostes, and training-path techniques across five historical theatres. Your campaign chronicle stays untouched.</p></div>`+
    `<fieldset class="skirmish-theatres"><legend>Theatre of operations</legend><div class="skirmish-theatre-grid">${theatreCards}</div></fieldset>`+
    `<div class="skirmish-grid">`+
    select('skirmish-mode','Engagement mode',Object.values(SKIRMISH_MODES).map(m=>[m.id,m.name]),c.mode)+
    select('skirmish-faction','Opposing force',Object.values(SKIRMISH_FACTIONS).map(f=>[f.id,f.name]),c.faction)+
    select('skirmish-path','Training path & loadout',Object.entries(TRAINING_PATHS).map(([k,v])=>[k,v.name]),c.path)+
    select('skirmish-doctrine','Enemy doctrine',SKIRMISH_DOCTRINES.map(d=>[d,DOCTRINE_LABELS[d]??d]),c.doctrine)+
    select('skirmish-difficulty','Difficulty',[['story','Story'],['standard','Standard'],['veteran','Veteran']],c.difficulty)+
    select('skirmish-weather','Weather',[['clear','Clear'],['mist','Mist'],['rain','Rain'],['dust','Dust']],c.weather)+
    select('skirmish-time','Time of day',[['day','Day'],['dawn','Dawn'],['dusk','Dusk'],['night','Night']],c.timeOfDay)+
    `</div><div class="panel-actions"><button class="primary" data-cmd="launch-skirmish">Deploy to skirmish →</button>`+
    `<button data-cmd="close-modal">Close</button></div></div>`;
}

export function skirmishBanner({config,world}){
  const t=SKIRMISH_THEATRES[config.theatre]??SKIRMISH_THEATRES['danube-road'];
  const m=SKIRMISH_MODES[config.mode]??SKIRMISH_MODES.cohort;
  const f=SKIRMISH_FACTIONS[config.faction]??SKIRMISH_FACTIONS.goths;
  const done=world&&world.status!=='active';
  return `<div class="archive-banner skirmish-banner" role="status"><div><span class="eyebrow">FRONTIER SKIRMISH · SANDBOX</span>`+
    `<strong>${esc(t.name)} · ${esc(m.name)} vs ${esc(f.name)}</strong>`+
    `<span>${done?(world.status==='won'?'Victory on the field!':'The field was lost.'):'Primary campaign save is untouched.'}</span></div>`+
    `<div class="skirmish-banner-actions"><button class="ghost small" data-cmd="skirmish-setup">Configure</button>`+
    `<button class="ghost small" data-cmd="skirmish-retry">Restart</button>`+
    `<button class="ghost small" data-cmd="exit-skirmish">Exit skirmish →</button></div></div>`;
}
