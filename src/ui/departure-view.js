import {departureForecast,reliefOptions} from '../core/deployment.js';
import {HISTORICAL_NOTES} from '../data/campaign.js';
import {esc,northeastArrow} from './view-helpers.js';

const context=[
  'The lead identity seal','Abritus and the plague','A composite career, not the standard ladder',
  'Third-century equipment and scale','The Euphrates fortress','Valerian and professional commanders',
  'Equestrian standing and legion command','Withdrawal from Dacia','Aurelian’s campaigns',
  'Acting office and dux','The governorship and the Senate','History and the point of divergence'
];
export function chapterNote(s){
  const item=HISTORICAL_NOTES.find(n=>n.title===context[s.chapter-1]);
  if(!item)return '';
  const label=s.chapter===12?'Alternate succession after Aurelian':'History · '+item.title;
  const extra=s.chapter===3?'The missing wage, the clerk’s copy and the later hearings are invented for this career. ':
    s.chapter===5?'Excavators at Dura-Europos found mines beneath the western wall. Your fort and the evacuation under your command are fictional. ':
    s.chapter===11?'The petition here takes place while Aurelian is alive. ':'';
  return `<details class="camp-disclosure" id="chapter-note"><summary>${esc(label)}</summary><p>${esc(extra+item.text)}</p>
    ${item.url?`<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Read the source for this note ${northeastArrow}</a>`:''}</details>`;
}
// The map is a public terrain plan. Unobserved troops and optional finds
// are deliberately absent. Its text alternative describes every new route.
function mapMarkup(f){
  if(!f.map)return '';
  const rows=f.map.map((row,y)=>row+(f.wide?(y===2?f.defence?'G^':'#^':y===5?f.defence?'B=':'~=':y===6&&f.flank?'F=':y<3?'X^':'X='):''));
  const colours={'#':'#635748',X:'#57534b','~':'#276773',f:'#82a999','^':'#af8c59',m:'#677b63','=':'#f4dda7'};
  let art='';
  for(const [y,row]of rows.entries())for(const [x,c]of [...row].entries()){
    const marker='GBF'.includes(c);
    art+=`<rect x="${x*16}" y="${y*16}" width="15.5" height="15.5" fill="${marker?'#174839':colours[c]??'#d7c090'}"/>`;
    if(marker)art+=`<text x="${x*16+8}" y="${y*16+12}" text-anchor="middle" fill="#fff9d8" font-size="11" font-weight="bold">${c}</text>`;
  }
  return `<figure><svg aria-hidden="true" viewBox="0 0 ${rows[0].length*16} 128">${art}</svg><figcaption>Dark ground blocks passage. Pale roads mark firm ground.${f.wide?' G gate · B bridge · F flank.':''}</figcaption></figure>`;
}
export function departureMap(s){
  const f=departureForecast(s);if(!f||s.tacticsEdition!==35)return '';
  const options=reliefOptions(s);
  const routeText=f.routes.map(r=>r.label+' · '+(r.unlocked?'open':r.deficits.join(' and '))).map(esc);
  return `<section class="departure-map" aria-label="Departure forecast"><h3>Departure forecast</h3><div class="departure-balance">
    ${mapMarkup(f)}<div><strong>${f.available} supplies in camp</strong>
    ${f.entries.map(r=>`<p>${esc(r.label)} · ${esc(r.name)}<br>${r.cost?'−'+r.cost:'Free'} · ${r.balance} left</p>`).join('')}
    <p><strong>${f.running} after departure</strong> · ${f.due} due now · ${f.reserve} pledged in all</p>
    <p>${f.after<0?-f.after+' short':f.after+' free after reserves'}. ${esc(f.advice)}</p></div></div>
    ${[f.roads,f.march,f.defence?'Defence +'+f.defence:'',f.response,f.overlap].filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join('')}
    ${s.chapter>=5?`<details ${s.chapter===12?'open':''}><summary>Roads to Rome · ${f.routes.filter(r=>r.unlocked).length} political routes open</summary>
      <p>${esc(f.window)}</p><ul>${routeText.map(r=>'<li>'+r+'</li>').join('')}</ul><p>Field victory and costly backing remain available.</p></details>`:''}
    ${options.length?`<details><summary>Release stores for relief · once in your career</summary>
      <p>Trade army support for civilian relief and returned supply wagons. Once issued, the warrant stands.</p>
      ${options.map(o=>`<p>${esc(o.summary)}</p><button data-cmd="send-relief" data-id="${o.id}" ${o.available?'':'disabled'}>${esc(o.label)}</button>`).join('')}</details>`:
      s.reliefOrder?`<p>The relief convoy departed in Chapter ${s.reliefOrder.chapter}. ${s.reliefOrder.officer?'Titus Valens has withdrawn his support.':''}</p>`:''}</section>`;
}
