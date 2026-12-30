// A field sign belongs to a slot in the roster, even after another unit breaks.
// Paths use the same sixteen-unit grid for Canvas and the CSS-sized SVG badges.
const paths={
  infantry:[[[8,1],[11,6],[8,5],[5,6],[8,1]],[[8,5],[8,15]],[[3,8],[8,12],[13,8]]],
  guard:[[[3,2],[13,2],[13,9],[11,13],[8,15],[5,13],[3,9],[3,2]],[[8,3],[8,13]],[[4,7],[12,7]]],
  archer:[[[4,1],[9,4],[11,8],[9,12],[4,15],[4,1]],[[1,8],[15,8]],[[13,6],[15,8],[13,10]]],
  cavalry:[[[2,14],[4,7],[8,3],[8,1],[11,4],[15,8],[13,10],[9,8],[8,11],[11,14],[2,14]],[[4,4],[2,8]]],
  engineer:[[[2,14],[11,4]],[[7,2],[10,2],[14,6],[13,8],[7,2]],[[6,10],[11,15]]],
  raider:[[[3,15],[11,2]],[[7,2],[12,2],[15,6],[10,7],[7,2]]],
  commander:[[[4,15],[4,1],[14,2],[12,5],[14,8],[4,7]]]
};
const sign=role=>paths[role==='heavy'?'cavalry':role]??paths.infantry;
export function standardNumber(world,squad){
  return world.squads.filter(q=>(q.side==='enemy')===(squad.side==='enemy')).findIndex(q=>q.id===squad.id)+1;
}
export function standardIcon(role){
  const d=sign(role).map(p=>'M'+p.map(v=>v.join(' ')).join('L')).join('');
  return `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`;
}
export function paintStandard(c,role,x,y,size){
  const k=size/16;c.lineWidth=Math.max(1.25,1.6*k);c.beginPath();
  for(const line of sign(role)){
    let first=true;
    for(const [u,v] of line){if(first)c.moveTo(x+u*k,y+v*k);else c.lineTo(x+u*k,y+v*k);first=false;}
  }
  c.stroke();
}
export function paintFacing(c,x,y,dx,dy,size){
  const d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d;
  c.beginPath();c.moveTo(x+ux*size*.55,y+uy*size*.55);
  c.lineTo(x-ux*size*.4-uy*size*.41,y-uy*size*.4+ux*size*.41);
  c.lineTo(x-ux*size*.18,y-uy*size*.18);
  c.lineTo(x-ux*size*.4+uy*size*.41,y-uy*size*.4-ux*size*.41);
  c.fill();
}
