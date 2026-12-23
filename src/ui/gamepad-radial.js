// Radial action wheels for Gamepad / Steam Deck play (LB = Ability Wheel, RB = Squad Order Wheel).
// Pure math and SVG/HTML markup; no DOM globals required.

const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);

export const RADIAL_ABILITY_SLOTS=Object.freeze([
  {id:'strike',label:'Strike',kind:'ability',abilityId:'strike'},
  {id:'brace',label:'Brace',kind:'ability',abilityId:'brace'},
  {id:'pathTechnique',label:'Path Technique',kind:'pathTechnique'},
  {id:'throw_pilum',label:'Throw Pilum',kind:'ability',abilityId:'throw_pilum'},
  {id:'bind_wounds',label:'Bind Wounds',kind:'ability',abilityId:'bind_wounds'},
  {id:'scout',label:'Scout',kind:'ability',abilityId:'scout'},
  {id:'swapWeapon',label:'Swap Weapon',kind:'swapWeapon'},
  {id:'rally',label:'Rally',kind:'ability',abilityId:'rally'}
]);

export const RADIAL_ORDER_SLOTS=Object.freeze([
  {id:'advance',label:'Advance',kind:'order',order:'advance'},
  {id:'attack',label:'Attack',kind:'order',order:'attack'},
  {id:'hold',label:'Hold Fast',kind:'order',order:'hold'},
  {id:'shield-wall',label:'Shield Wall',kind:'order',order:'shield-wall'},
  {id:'wedge',label:'Wedge',kind:'order',order:'wedge'},
  {id:'withdraw',label:'Withdraw',kind:'order',order:'withdraw'}
]);

// Map right-stick (x, y) where +x is right and +y is down into a slice index [0..count-1], or -1 inside deadzone.
export function radialSelectionFromAxis(x,y,count,{deadzone=.25}={}){
  if(!count||!Number.isFinite(x)||!Number.isFinite(y))return -1;
  const mag=Math.hypot(x,y);if(mag<deadzone)return -1;
  // Angle 0 at 12 o'clock (-y), increasing clockwise.
  const angle=(Math.atan2(x,-y)+Math.PI*2)%(Math.PI*2);
  const step=(Math.PI*2)/count;
  return Math.floor(((angle+step/2)%(Math.PI*2))/step)%count;
}

export function radialWheelMarkup(items,activeIndex=-1,title='Actions'){
  if(!items?.length)return '';
  const size=248,c=size/2,rOuter=106,rInner=44,n=items.length,step=(Math.PI*2)/n;
  const slices=items.map((item,i)=>{
    const a0=i*step-Math.PI/2-step/2,a1=a0+step,am=(a0+a1)/2;
    const active=i===activeIndex;
    const p=(rad,a)=>`${(c+Math.cos(a)*rad).toFixed(1)} ${(c+Math.sin(a)*rad).toFixed(1)}`;
    const d=`M ${p(rInner,a0)} L ${p(rOuter,a0)} A ${rOuter} ${rOuter} 0 0 1 ${p(rOuter,a1)} L ${p(rInner,a1)} A ${rInner} ${rInner} 0 0 0 ${p(rInner,a0)} Z`;
    const tx=(c+Math.cos(am)*((rInner+rOuter)/2)).toFixed(1),ty=(c+Math.sin(am)*((rInner+rOuter)/2)).toFixed(1);
    return `<g class="rt-radial-slice${active?' is-active':''}"><path d="${d}" fill="${active?'#665127':'#212923eb'}" stroke="${active?'#f3d48d':'#6d7463'}" stroke-width="${active?2.4:1.2}"/>`+
      `<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="middle" font-size="10" font-weight="${active?700:600}" fill="${active?'#fff4d1':'#e9e1cf'}">${esc(item.label)}</text></g>`;
  }).join('');
  const centerText=activeIndex>=0&&items[activeIndex]?items[activeIndex].label:title;
  return `<div class="rt-radial-wheel" role="status" aria-live="polite" aria-label="${esc(title)} radial menu">`+
    `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${slices}`+
    `<circle cx="${c}" cy="${c}" r="${rInner-2}" fill="#171e1a" stroke="#b69757" stroke-width="1.5"/>`+
    `<text x="${c}" y="${c}" text-anchor="middle" dominant-baseline="middle" font-size="10.5" font-weight="700" fill="#f3d48d">${esc(centerText)}</text>`+
    `</svg></div>`;
}
