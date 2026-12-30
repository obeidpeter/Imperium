import {esc} from './view-helpers.js';
import {challengeCode,challengeScore,drills,practiceSeeds} from '../core/practice.js';
import {turningPoints} from '../core/turning-points.js';
const savedScores=new WeakMap();
export function showBest(state,score){
  if(score&&state?.encounter)savedScores.set(state.encounter,score);
}
export function practiceChoices(s,id){
  const h=s.history?.find(row=>row.id===id);
  const served=h?.served?'<button data-cmd="served" data-id="'+esc(id)+'">As served · original kit</button>':'';
  if(!Object.hasOwn(drills,id)||!h||h.result!=='won')return served;
  return served+'<button data-cmd="challenge" data-id="'+esc(id)+'">Seeded challenge</button>';
}
export function challengeForm(id,mode){
  const options=['turns','realtime'].flatMap(control=>practiceSeeds.map(seed=>{
    const code=challengeCode(id,seed,control);
    return '<option value="'+code+'"'+(seed===275&&mode===control?' selected':'')+'>'+code+' · '+
      (control==='turns'?'Turns':id==='ch11-accounts'?'Chamber':'Real time')+'</option>';
  }));
  return '<p>Repeat a Standard campaign start with Gaius Marcellus, the same clerk, his equipment, wounds, promises and seed. Everyone using one code gets this start.</p>'+
    '<label for="challenge-list">Scenario and seed</label><select id="challenge-list">'+options.join('')+'</select>'+
    '<p>Win to score up to 1,000. Keep your people standing for up to 600 points, finish early for 250 and keep supplies for 150. Pledges count against your reserve. Compare the same code only.</p>'+
    '<label for="challenge-code">Share this code or enter one you received</label><input id="challenge-code" maxlength="32" spellcheck="false" value="'+challengeCode(id,275,mode)+'">'+
    '<div class="panel-actions"><button data-cmd="copy-challenge">Copy code</button><button class="primary" data-cmd="play-challenge">Begin challenge</button></div>'+
    '<p>No career rewards. Only the best score for this code stays on this device.</p>';
}
export function practiceLabel(m,unit){
  if(m.challenge)return 'Standard · '+esc(m.challenge)+' · Your save is untouched.';
  if(m.turning)return 'Turning point · Try another order. The original result is unchanged.';
  return (m.served?'As served · ':'')+'Chronicle record: '+m.recordedTurns+' '+unit+' · '+m.recordedLosses+' withdrawn. Primary save is untouched.';
}
export function practiceResult(s){
  if(!s?.encounter)return '';
  const a=challengeScore(s);
  if(a){
    const high=savedScores.get(s.encounter);
    return '<section class="practice-score"><strong>'+esc(a.code)+' · '+a.points+'/1,000 points</strong><p>'+
      (a.won?'':'A win is needed to score. ')+a.standing+'/'+a.total+' standing · '+esc(a.time)+' · '+a.supplies+
      ' supplies after '+a.pledged+' pledged.'+(high?' Best '+high.best+(high.local?' on this device.':' this session.'):'')+'</p>'+
      '<button data-cmd="copy-challenge">Copy challenge code</button></section>';
  }
  const options=turningPoints(s);
  if(!options.length)return '';
  return '<details class="practice-score"><summary>Try another order</summary><p>Revisit a moment in this encounter. Your original result stays here. No rewards or saves in practice.</p>'+
    '<label for="replay-moment">Turning point</label><select id="replay-moment">'+
    options.map(p=>'<option value="'+p.index+'/'+p.order+'">'+esc(p.label)+'</option>').join('')+
    '</select><button data-cmd="turning-point">Replay from here</button></details>';
}
