import {payHearing,rollHistory,admissionNeedsSponsor} from '../core/hearings.js';
import {decreeOptions,decreeAccount} from '../core/decrees.js';
import {VOICE_LINES} from './soundscape-data.js';
import {esc} from './view-helpers.js';

// Match the initial paint to the live controls, even while a scene loads.
export function agendaLabels(e){
  return admissionNeedsSponsor(e)?
    {long:'Sponsor',short:'Sponsor',title:'Choose a sponsor in the vote agenda. Present one case before the vote.'}:
    {long:'Vote agenda',short:'Agenda',title:'The policy motion, career precedents and the hearing’s documents'};
}

export function rollCard(state){
  const entries=rollHistory(state);if(!entries.length)return '';
  return `<section class="pay-receipt" aria-label="Filed testimony"><p class="eyebrow">MUSTER OFFICE · CLERK’S COPY</p>
    ${entries.map(line=>'<p>'+esc(line)+'</p>').join('')}
    ${state.payRoll?'<img src="./assets/portraits/oath-seal.webp" alt="Sealed entry" width="52" height="52">':''}</section>`;
}
export function payHearingPanel(state){
  const h=payHearing(state);if(!h)return state.payRoll?rollCard(state):'';
  const id=h.witness.toLowerCase(),line=VOICE_LINES[id];
  return `<section class="appointment-choice" aria-labelledby="roll-title">
    <p class="eyebrow">THE CLERK’S BENCH · AFTER THE RECOVERY</p><h2 id="roll-title">One unpaid watch</h2>
    <p>${esc(h.opening)} The report already bears the name of ${esc(h.clerk)}. Which entry will you file?</p>
    <blockquote>${esc(h.witness)} · “${esc(line.text)}” <button data-cmd="voice-briefing" data-id="${id}">Hear the witness</button></blockquote>
    <div>${h.options.map(o=>`<article><q>${esc(o.entry)}</q><p>${esc(o.summary)}</p>
      <button data-cmd="seal-roll" data-id="${o.id}" ${o.available?'':'disabled'}>${esc(o.label)}</button></article>`).join('')}</div>
    <p>One entry can be sealed. It follows you to Milan. Leave it blank and a later audit will need a reconstruction.</p>
    </section>`;
}
export function pivotalDelegates(whip){
  if(!whip?.pivots?.length)return '';
  const help=whip.early?` After replies from hour ${whip.early.turn}, hold the majority, finish the required actions and keep ${esc(whip.early.name)} in favour to close early.`:'';
  return `<p class="pivotal-delegates"><strong>Watch</strong> · ${whip.pivots.map(p=>esc(p.name)+' ('+esc(p.reason)+')').join(' · ')}${help}</p>`;
}

export function decreePanel(state){
  const plan=decreeOptions(state);if(!plan)return '';
  return `<section class="appointment-choice" aria-labelledby="decree-title"><p class="eyebrow">THE FIRST PETITION</p>
    <h2 id="decree-title">Whose claim comes first?</h2>
    ${decreeAccount(state)?'<p>'+esc(decreeAccount(state))+'</p>':''}
    ${plan.open?`<blockquote>“Caesar, there is a name beneath your seal. What answer shall I take back?”</blockquote><p>${plan.open} still open. On receiving the oath your declared terms will apply. ${esc(plan.defaultTerms)} ${esc(plan.balance)}.</p>`:''}
    ${plan.claims.length?`<p>You may decide one petition separately. Renegotiation replaces part of the payment with imperial service and costs three Political.</p>
      <div>${plan.claims.map(c=>`<article><h3>${esc(c.name)}</h3><p>${esc(c.pledge)} · ${c.cost} supplies</p>
        ${c.options.map(o=>`<button data-cmd="first-decree" data-id="${esc(c.key)}" data-terms="${o.terms}" ${o.available?'':'disabled'}>${o.label} · ${esc(o.effect)}</button>`).join('')}
      </article>`).join('')}</div>`:''}</section>`;
}
