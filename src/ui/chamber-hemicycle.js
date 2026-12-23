// Interactive semicircular Roman Curia Coalition Hemicycle (SVG).
// Groups voting delegates by bloc (Veterans, Landholders, Civic, Chamber),
// encodes stance visually and with text/ARIA, and highlights delegates at risk
// from rival lobbying next hour. Pure markup; clicks route through data-person.

const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const signed=n=>`${n>0?'+':''}${n}`;
const BLOC_ORDER=['Veterans','Landholders','Civic','Chamber'];
const BLOC_FILL={Veterans:'#d0564a',Landholders:'#d8ae4c',Civic:'#6a96dc',Chamber:'#a070b8'};

export function chamberHemicycleMarkup(coalition,{selectedId=null,atRiskIds=[]}={}){
  if(!coalition)return '';
  const risk=new Set(atRiskIds??[]);
  const all=[
    ...(coalition.committed??[]).map(m=>({...m,tier:'committed'})),
    ...(coalition.wavering??[]).map(m=>({...m,tier:'wavering'})),
    ...(coalition.against??[]).map(m=>({...m,tier:'against'}))
  ];
  if(!all.length)return '';
  all.sort((a,b)=>{
    const bi=BLOC_ORDER.indexOf(a.bloc),bj=BLOC_ORDER.indexOf(b.bloc);
    return (bi<0?99:bi)-(bj<0?99:bj)||b.stance-a.stance||String(a.name).localeCompare(String(b.name));
  });
  const W=320,H=132,cx=W/2,cy=H-14,outerR=104,innerR=68;
  const rows=all.length>10?[all.slice(0,Math.ceil(all.length/2)),all.slice(Math.ceil(all.length/2))]:[all];
  const seats=[];
  rows.forEach((row,rowIndex)=>{
    const r=rows.length===1?88:rowIndex===0?innerR:outerR;
    row.forEach((m,i)=>{
      const t=row.length===1?.5:i/(row.length-1);
      const angle=Math.PI*(.92-.84*t);
      const x=+(cx+Math.cos(angle)*r).toFixed(1),y=+(cy-Math.sin(angle)*r).toFixed(1);
      const isRisk=risk.has(m.id),isSelected=selectedId===m.id;
      const fill=m.tier==='committed'?'#c9a653':m.tier==='wavering'?'#5c7c58':'#423b37';
      const stroke=isSelected?'#ffffff':isRisk?'#ffcf6e':BLOC_FILL[m.bloc]??'#b6aa92';
      const label=`${m.name} (${m.bloc}, ${signed(m.stance)}, ${m.tier}${isRisk?', at risk next hour':''})`;
      seats.push(`<g class="rt-hemi-seat is-${m.tier}${isRisk?' is-risk':''}${isSelected?' is-selected':''}" role="button" tabindex="0" data-person="${esc(m.id)}" aria-label="${esc(label)}">`+
        `<title>${esc(label)}</title>`+
        `<circle cx="${x}" cy="${y}" r="${isSelected?12:10}" fill="${fill}" stroke="${stroke}" stroke-width="${isSelected||isRisk?2.6:2}"${m.tier==='wavering'?' stroke-dasharray="3 2"':''}/>`+
        `<text x="${x}" y="${y+3.5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#f7eed9">${esc(m.letter??m.bloc?.[0]??'?')}</text>`+
        `${isRisk?`<circle cx="${x+8}" cy="${y-8}" r="3.2" fill="#ffcf6e"/>`:''}</g>`);
    });
  });
  const v=coalition.votes??{for:0,against:0,total:all.length,majority:Math.floor(all.length/2)+1};
  return `<div class="rt-hemicycle" role="region" aria-label="Curia Coalition Hemicycle: ${v.for} of ${v.total} for, ${v.majority} needed">`+
    `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="rt-hemicycle-svg">`+
    `<path d="M ${cx-outerR-12} ${cy} A ${outerR+12} ${outerR+12} 0 0 1 ${cx+outerR+12} ${cy}" fill="none" stroke="#ffffff1c" stroke-width="1"/>`+
    `<path d="M ${cx-innerR+14} ${cy} A ${innerR-14} ${innerR-14} 0 0 1 ${cx+innerR-14} ${cy}" fill="none" stroke="#ffffff14" stroke-width="1"/>`+
    `<rect x="${cx-26}" y="${cy-8}" width="52" height="10" rx="2" fill="#3a332b" stroke="#b69757" stroke-width="1"/>`+
    `<text x="${cx}" y="${cy-1}" text-anchor="middle" font-size="7" fill="#e8cfa0" letter-spacing="0.8">ROSTRA</text>`+
    `${seats.join('')}</svg>`+
    `<div class="rt-hemicycle-legend">`+
    `<span class="is-committed">■ Committed (${coalition.committed?.length??0})</span>`+
    `<span class="is-wavering">◫ Wavering (${coalition.wavering?.length??0})</span>`+
    `<span class="is-against">□ Against (${coalition.against?.length??0})</span>`+
    `${risk.size?`<span class="is-risk">● At risk (${risk.size})</span>`:''}</div></div>`;
}
