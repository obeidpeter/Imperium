import {missionReceipt} from '../core/game.js';
import {esc} from './view-helpers.js';
const signed=value=>(value>0?'+':'')+value;

// One description for the board, the live field and the walked chamber.
// Show changes on commit, with obligations separate from cash on hand.
export function receiptMarkup(state,receipt=missionReceipt(state)){
  if(!receipt)return '';
  const r=receipt,changes=[];
  for(const [id,name] of [['army','Army'],['political','Political standing'],['public','Public confidence']]){
    if(r.meters[id])changes.push(name+' '+signed(r.meters[id]));
  }
  if(r.supplies)changes.push('Supplies '+signed(r.supplies));
  if(r.debt)changes.push('Supplies owed later '+signed(r.debt));
  if(r.training)changes.push(r.training+' training points'+(r.leadership?' including '+r.leadership+' for leadership':''));
  if(r.denarii)changes.push(r.denarii+' denarii');
  if(r.decorations)changes.push(r.decorations+' new '+(r.decorations===1?'decoration':'decorations'));
  return '<details class="mission-receipt"><summary>When recorded · '+esc(r.consequence)+'</summary>'+
    '<p>'+esc(changes.join(' · ')||'The completed encounter enters your service record.')+'</p></details>';
}
