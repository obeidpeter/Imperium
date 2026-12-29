// Bearings follow map coordinates. The camera may be looking back along the line.
export function describeFormation(plan){
  const bearing=(Math.round(Math.atan2(plan.fx,-plan.fz)*180/Math.PI)+360)%360;
  const compass=['N','NE','E','SE','S','SW','W','NW'][Math.round(bearing/45)%8];
  const distances=plan.lines.map(l=>Math.round(l.distance)),lo=Math.min(...distances),hi=Math.max(...distances);
  const warnings=[];
  if(plan.rerouted)warnings.push('Nearest reachable ground');
  if(plan.blocked)warnings.push(`${plan.blocked} crossed slots cannot fit`);
  if(plan.accepted<plan.count)warnings.push(`${plan.accepted} of ${plan.count} can advance`);
  return [`Face ${compass} ${bearing}°`,`${plan.width.toFixed(1)} m wide`,`${lo===hi?hi:lo+'–'+hi} m march`,
    `${plan.cost} Command${plan.credit?' ('+plan.credit+' returned)':''}, ${plan.remaining} left`,...warnings].join(' · ');
}
