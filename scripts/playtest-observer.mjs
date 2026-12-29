// Inlined in the exported observer sheet by playtest-kit.mjs.
const el=id=>document.getElementById(id);
const activity=['Reading','Walking','Menus','Combat','Retries','Idle'];
const events=['Wrong input','Wrong target','Camera correction','Hidden control'];
const goals=[
  ['drill','Drill, pause, order and resume',7],
  ['witness','Explain the witness and predict the reply',6],
  ['threat','Identify the threatened squad and redirect it',7],
  ['resume','Save, leave and return as expected',8]
];
const clean=()=>({input:'Unspecified',checks:{},sessions:{},note:''});
const sheet=Array.from({length:8},clean);
let active=null,started=0;
const current=()=>sheet[el('slot').selectedIndex];
const session=()=>current().sessions[el('part').value]??={times:{},events:{},firstActionMs:null};
const elapsed=key=>(session().times[key]||0)+(active===key?performance.now()-started:0);
const total=()=>activity.reduce((sum,k)=>sum+elapsed(k),0);
const fmt=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const status=text=>{el('status').textContent=text;};
const tag=(parent,name,text)=>{
  const item=document.createElement(name);item.textContent=text;parent.append(item);return item;
};
function rows(){
  const results=el('results');results.replaceChildren();
  const table=tag(results,'table','');
  const header=tag(table,'tr','');
  for(const text of ['Task','Pass / observed','Goal','Status'])tag(header,'th',text);
  for(const [id,text,target] of goals){
    const r=tag(table,'tr','');
    const attempts=sheet.map(p=>p.checks[id]).filter(a=>a&&a!=='Unseen');
    const count=attempts.filter(a=>a==='Passed').length;
    const problem=id==='resume'&&attempts.some(a=>a==='Missed');
    const state=problem?'Investigate':attempts.length<8?'Open':count>=target?'Met':'Review';
    tag(r,'th',text);tag(r,'td',count+' / '+attempts.length);tag(r,'td',target+' / 8');
    tag(r,'td',state).className=problem?'danger':'result';
  }
}
function showTime(){
  const time=total(),marked=session().firstActionMs;
  el('clock').textContent=fmt(time);
  el('timing').textContent=(active||'Stopped')+(time>=1200000&&el('part').value==='Opening'?' · 20 minutes reached':'');
  el('totals').textContent=activity.map(k=>k+' '+fmt(elapsed(k))).join(' · ')+(marked===null?'':' · First action '+fmt(marked));
}
function refresh(){
  const p=current(),s=session();
  el('slot').disabled=el('part').disabled=el('discard').disabled=!!active;
  el('stop').disabled=!active;el('action').disabled=!active||s.firstActionMs!==null;
  el('input').value=p.input;el('note').value=p.note;
  for(const [id] of goals)el(id).value=p.checks[id]||'Unseen';
  for(const b of el('activities').children)b.setAttribute('aria-pressed',String(b.textContent===active));
  for(const b of el('events').children)b.textContent=b.dataset.name+' · '+(s.events[b.dataset.name]||0);
  showTime();rows();
}
function switchTo(next){
  if(active)session().times[active]=Math.round(elapsed(active));
  active=next;started=performance.now();refresh();
}
el('release').textContent='Imperium · '+kit.version+' · Web '+kit.build;
for(let i=0;i<sheet.length;i++)tag(el('slot'),'option','P'+(i+1));
el('slot').onchange=el('part').onchange=()=>{status('');refresh();};
el('input').onchange=()=>{current().input=el('input').value;};
el('note').oninput=()=>{current().note=el('note').value;};
for(const a of activity)tag(el('activities'),'button',a).onclick=()=>switchTo(a);
el('stop').onclick=()=>switchTo(null);
el('action').onclick=()=>{session().firstActionMs=Math.round(total());refresh();};
for(const k of events){
  const b=tag(el('events'),'button',k);b.dataset.name=k;
  b.onclick=()=>{const e=session().events;e[k]=(e[k]||0)+1;refresh();};
}
for(const [id,text] of goals){
  const row=tag(el('checks'),'label',text);row.className='check';
  const sel=tag(row,'select','');sel.id=id;
  for(const t of ['Unseen','Passed','Missed'])tag(sel,'option',t);
  sel.onchange=()=>{current().checks[id]=sel.value;rows();};
}
for(const f of kit.files)tag(el('checkpoint'),'option',f.label).value=f.id;
el('checkpoint').onchange=()=>{
  el('code').value=kit.files[el('checkpoint').selectedIndex].code;
  el('copy').textContent='Copy save code';
};
el('copy').onclick=async()=>{
  const code=el('code');code.select();
  try{await navigator.clipboard.writeText(code.value);el('copy').textContent='Code copied';}
  catch{code.focus();code.select();el('copy').textContent='Selected · use Copy';}
};
el('discard').onclick=()=>{
  if(!active&&confirm('Clear every observation for this player?')){
    sheet[el('slot').selectedIndex]=clean();refresh();status('Player cleared.');
  }
};
el('export').onclick=()=>{
  const players=structuredClone(sheet);
  if(active)players[el('slot').selectedIndex].sessions[el('part').value].times[active]=Math.round(elapsed(active));
  const file=JSON.stringify({format:1,build:kit.build,version:kit.version,units:'ms',players},null,2);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([file],{type:'application/json'}));
  a.download='Imperium-observations-'+kit.build+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  status('Download requested. Check the local file before closing.');
};
setInterval(()=>{if(active)showTime();},250);
el('checkpoint').onchange();refresh();
