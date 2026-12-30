import {withdrawalOffer,ferryPetition} from '../core/withdrawal.js';
import {esc} from './view-helpers.js';
export function lastBoats(state){
  const o=withdrawalOffer(state);if(!o)return '';
  return `<details class="rt-retry-help"><summary>Withdraw with the survivors</summary><p>${esc(o.description)}</p>
    <div class="panel-actions"><button data-cmd="practice-escort">Practise from this checkpoint</button>
    <button data-cmd="withdraw-escort">Leave the cargo and withdraw</button></div></details>`;
}
export function landingPetition(state){
  const p=ferryPetition(state);if(!p)return '';
  return `<section class="sidebar-card" id="landing-petition"><h3>Aelia at the landing</h3><p>${esc(p.message)}</p>
    ${p.choices.map(c=>`<button data-cmd="ferry-answer" data-id="${c.id}" ${c.available?'':'disabled'}>${esc(c.label)} · ${esc(c.cost)}</button>`).join('')}
    <button data-cmd="archive-replay" data-id="ch8-ferry">Practise the escort without rewards</button></section>`;
}
