export const roman = n => ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][n-1] || n;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
// The offline notice in the same words wherever it shows (the site header's band, the camp's strip, the page's updates):
// whether this chapter or all of them are ready, then any download under way.
export const offlineNotice = ({offline=false,chapterReady=false,progress=''}={}) =>
  [offline ? '✓ All chapters available offline' : chapterReady ? '✓ This chapter is ready offline' : '', progress].filter(Boolean).join(' · ');
export const actionNames = {guard:'Protect comrade',inspire:'Inspire company',volley:'Aimed volley',move:'Move',strike:'Strike',brace:'Brace',throw:'Throw javelin',assist:'Assist',scout:'Scout',order:'Order',formation:'Formation',rally:'Rally',deploy:'Deploy',persuade:'Persuade',promise:'Promise',threaten:'Threaten',address:'Address chamber',record:'Invoke record',denounce:'Denounce',rebut:'Rebut',oath:'Swear the oath',prepare:'Prepare',negotiate:'Negotiate',stratagem:'Stratagem',allocate:'Allocate',judge:'Judge'};
// Keep directional marks legible even on systems without a symbol font.
export const northeastArrow='<svg aria-hidden="true" focusable="false" width=".85em" height=".85em" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5 13 3M4 3h9v9"/></svg>';
export const actionSymbols = {guard:'▣',inspire:'✦',volley:'⇢',move:northeastArrow,strike:'╱',brace:'□',throw:'→',assist:'+',scout:'◎',order:'↠',formation:'≡',rally:'↑',deploy:'⊞',persuade:'◇',promise:'=',threaten:'!',address:'○',record:'▤',denounce:'−',rebut:'↶'};

export function companyPanel(roster = [], paths = {}) {
  const rankLabel = c => c >= 6 ? 'Evocatus Augusti · Gold phalerae & crest' : c >= 3 ? 'Optio cohortis · Silver phalerae' : c >= 1 ? 'Immunis · Bronze torque' : 'Miles gregarius';
  return `<details class="company-panel"><summary>Company roll · ${roster.length} companions</summary><div class="eyebrow">THE PEOPLE WHO FOLLOW YOU</div><h3>Your company’s service</h3><p class="briefing">Service is remembered. Wounds need recovery; no veteran is permanently lost through an ordinary tactical defeat.</p><div class="company-roster">${roster.map(v => `<article><strong>${esc(v.name)}</strong><small class="veteran-rank-badge">${esc(rankLabel(v.commendations || 0))}</small>${paths[v.id]?`<small>${esc(({protector:'Protector',leader:'Formation leader',ranged:'Ranged specialist'})[paths[v.id]])}${(v.commendations||0)>=6?' · Evocatus mastery':''}</small>`:''}<span>${v.service || 0} missions · ${v.commendations || 0} commendations</span><small>${v.recovery ? 'Recovering · reduced readiness for the next mission' : 'Ready for service'}</small></article>`).join('')}</div></details>`;
}
// The 0.38 Contest's words count turns; the chamber counts hours (its record, messages and result).
export const hourly=text=>String(text??'').replace(/\b(T|t)urn (\d+)/g,(m,t,n)=>`${t==='T'?'Hour':'hour'} ${n}`).replace(/\b(\d+) turns\b/g,'$1 hours')
  .replace(/\b1 turn\b/g,'1 hour');
