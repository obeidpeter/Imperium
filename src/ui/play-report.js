import {esc} from './view-helpers.js';

const timing=sample=>sample.count?[sample.p50,sample.p95,sample.p99].join(' / ')+' ms · '+sample.count+' samples':'No samples';
const value=v=>Number.isFinite(v)?v+' ms':'Unmeasured';
const mark=v=>v===true?'met':v===false?'missed':'unmeasured';
export function playReportView(r){
  const top=r.fromNavigation;
  const lines=r.visits.slice().reverse().map((v,i)=>{
    const t=v.target;
    const title=[v.scene,v.view,v.tier,v.camera,v.width+' × '+v.height].join(' · ');
    const data=[
      ['Frame intervals',timing(v.frame)],['Drawing',timing(v.render)],['Simulation steps',timing(v.step)],['Interface',timing(v.hud)],
      ['Move to first changed frame',timing(v.movement)],['Longest main-thread task',value(v.longTasks?.maxMs)],
      ['Sampled peak JS heap',v.peakJSHeapBytes?(v.peakJSHeapBytes/1e6).toFixed(1)+' MB':'Unavailable'],
      ['Activity',v.orders+' orders · '+v.contacts+' contacts · '+v.interruptedMoves+' interrupted moves'],
      ['Frame budget',mark(t.frame)+' · '+t.frameLimitMs+' ms at '+t.fps+' fps'],
      ['Step budget',mark(t.step)+' · 4 ms'],['Movement budget',mark(t.input)+' · 100 ms'],
      ['Stall budget',mark(t.stalls)+' · 100 ms']
    ];
    return '<details '+(i===0?'open':'')+'><summary>'+esc(title)+' · '+(t.active?'active':'insufficient play')+'</summary>'+
      '<dl class="result-record">'+data.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl></details>';
  });
  const changes=r.changes.map(c=>'<li>'+esc([c.scene,c.from+' → '+c.to,c.reason].filter(Boolean).join(' · '))+'</li>');
  return '<p>Build '+esc(r.build.revision)+' · '+esc(r.build.version)+'</p>'+
    '<p>From launch, including reading time · First playable scene '+value(top.sceneReady)+' · Field ready '+value(top.fieldReady)+' · First order '+value(top.firstFieldOrder)+'</p>'+
    '<p>Times show the median, 95th and 99th percentiles. Movement ends when the game draws a changed position. The display may add delay.</p>'+
    '<div class="panel-actions"><button data-cmd="save-play-report">Save local report</button><button data-cmd="clear-play-report">Clear measurements</button></div>'+
    '<p>This session only. The report omits your name, commands and saved game. Nothing is uploaded.</p>'+
    (changes.length?'<h3>Graphics changes</h3><ul>'+changes.join('')+'</ul>':'')+
    (lines.length?lines.join(''):'<p>Open a live camp, chamber or battlefield and move to start measuring.</p>');
}
