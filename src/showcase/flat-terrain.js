// Ground marks are cached in the map image. Keep legal cells, tower heights
// and blocked tents in agreement with navigation after a bridge or gate opens.
import {TILE,navGrid,terrainName} from '../core/realtime/navigation.js';

const water=new Set(['ford','river','marsh']);
const tan={grass:'#70805c',road:'#af9666',marsh:'#596e61',sand:'#cbb180',rock:'#706a5b',ford:'#719998',river:'#3b6871',high:'#9b9c6d',
  wall:'#847362',stone:'#afa691',camp:'#9e8461',floor:'#bdb49c',bench:'#96533d',chamber:'#c2b79e',rubble:'#a58769',ditch:'#635b43'};
const edges=[[0,-1],[1,0],[0,1],[-1,0]];
const grain=(x,z,seed)=>(((Math.imul(x+43,73856093)^Math.imul(z+19,19349663)^Math.imul(seed+9,83492791))>>>0)%1021)/1021;
const draw=(c,a,b,color,width)=>{
  c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.strokeStyle=color;c.lineWidth=width;c.stroke();
};
function face(c,points,color){
  c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();
  c.fillStyle=color;c.fill();
}
export function terrainMark(map,x,z){
  const grid=navGrid(map),per=Math.round(TILE/grid.cell),mid=Math.floor(per/2),idx=(z*per+mid)*grid.cols+x*per+mid;
  const type=terrainName(map.terrain[z][x]),solid=!!grid.solid[idx],elevation=grid.height[idx];
  return {type,solid,elevation,cover:solid&&['rock','wall','river'].includes(type),
    lift:type==='wall'?1.02:type==='rock'?.68:Math.min(.52,elevation*.28)};
}
export function paintTerrain(c,world,v,at){
  const map=world.map,W=map.width,H=map.height,tw=v.tw,th=v.th;
  const tiles=Array.from({length:H},(_,z)=>Array.from({length:W},(_,x)=>terrainMark(map,x,z)));
  const stone=world.kind==='chamber'||world.chapter>=11,sand=[5,6,9].includes(world.chapter);
  const shade=(p,y)=>({x:p.x,y:p.y-y});
  for(let z=0;z<H;z++)for(let x=0;x<W;x++){
    const tile=tiles[z][x],{type,solid,cover,elevation}=tile,h=tile.lift*th;
    const offset=(u,t)=>shade(at(x+u,z+t),h);
    const pts=[offset(0,0),offset(1,0),offset(1,1),offset(0,1)],mid=offset(.5,.5);
    const base=tan[type]??tan.grass;
    face(c,pts,base);c.lineWidth=1;c.strokeStyle=base;c.stroke();
    // A broken wash in the local palette, followed by engraved details.
    const salt=grain(x,z,1);face(c,pts,salt>.54?'#ffefd110':'#3525150b');
    for(let i=1;i<=2;i++){
      const below=tiles[z+edges[i][1]]?.[x+edges[i][0]]?.lift??0;
      if(tile.lift<=below)continue;
      const a=pts[i],b=pts[i+1],depth=h-below*th;
      face(c,[a,b,shade(b,-depth),shade(a,-depth)],i===1?'#76634a':'#514b3b');
      if(type==='wall')for(let j=1;j<3;j++)draw(c,shade(a,-depth*j/3),shade(b,-depth*j/3),'#312819aa',.85);
    }
    if(water.has(type)){
      for(let k=1;k<=6;k++){
        const p=offset(.12+.71*grain(x,z,k),.16+.71*grain(z,x,9+k));
        draw(c,p,{x:p.x+tw*(.035+.11*grain(z,x,k)),y:p.y+th*.04},k%3?'#d3eddb75':'#102b3e66',k%3?1:1.25);
      }
      if(type==='ford')for(let i=0;i<3;i++){
        const t=.2+i*.29,p=offset(.38+grain(x,z,i)*.24,t);c.fillStyle='#d8bc8f';
        c.beginPath();c.ellipse(p.x,p.y,tw*.067,tw*.031,0,0,Math.PI*2);c.fill();
      }
    }else if(type==='road'||type==='floor'||type==='stone'||type==='chamber'){
      const along=tiles[z][x-1]?.type===type||tiles[z][x+1]?.type===type;
      if(type==='road'&&!stone){
        for(const t of [.26,.74])draw(c,along?offset(0,t):offset(t,0),along?offset(1,t):offset(t,1),'#64412862',Math.max(.7,tw*.032));
      }else{
        draw(c,offset(0,.5),offset(1,.5),'#61544360',1);
        draw(c,offset(.32,0),offset(.32,.5),'#61544360',1);
        draw(c,offset(.77,.5),offset(.77,1),'#61544360',1);
        draw(c,offset(0,.53),offset(1,.53),'#fff2d941',1);
      }
    }else if(type!=='wall'){
      for(let i=0;i<4;i++){
        const a=.12+.77*grain(x,z,i),b=.10+.72*grain(z,x,6+i),p=offset(a,b);
        if(type==='grass'&&i<2){
          draw(c,p,{x:p.x-tw*.042,y:p.y-th*.11},'#38462d86',1);
          draw(c,p,{x:p.x+tw*.044,y:p.y-th*.14},'#d8d78a9c',1);
        }else draw(c,p,offset(a+.08,b),i%2?'#ffe7ba85':'#513a2757',Math.max(.9,tw*.021));
      }
    }
    if(type==='wall'){draw(c,offset(.08,.44),offset(.92,.44),'#42372880',1.2);draw(c,offset(.44,.44),offset(.44,.98),'#42372880',1.1);}
    if(type==='rock')face(c,[offset(.1,.6),offset(.37,.1),offset(.8,.33),offset(.49,.82)],'#ad9f8278');
    for(let i=0;i<4;i++){
      const [dx,dz]=edges[i],other=tiles[z+dz]?.[x+dx],a=pts[i],b=pts[(i+1)%4];
      const boundary=solid&&!other?.solid,step=elevation>(other?.elevation??0);
      const stroke=(tone,width)=>draw(c,a,b,tone,width);
      if(boundary){
        stroke('#271f19',Math.max(2.5,tw*.059));
        stroke(cover?'#f9d494':'#dec9a3',1.2);
        for(const t of [.22,.5,.78]){
          const p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
          draw(c,p,{x:p.x+(mid.x-p.x)*.22,y:p.y+(mid.y-p.y)*.22},'#3b3028',1.4);
        }
      }else if(step){stroke('#fff0bc',1.8);}
      else if(i<2)stroke('#35251537',.8);
      if(!other&&sand)stroke('#987347',1.4);
    }
    if(elevation>0&&tw>=18&&!solid){
      for(const lift of [0,3]){const a=mid.x,b=mid.y+lift,l=Math.max(3,tw*.1);
        draw(c,{x:a-l,y:b},{x:a,y:b-2.5},'#523a21',1.4);draw(c,{x:a,y:b-2.5},{x:a+l,y:b},'#523a21',1.4);}
    }
  }
}

// A dark inset frame gives the tile edge a physical thickness and separates
// the playable floor from the room. Its edge and the benches are static.
export function paintSurround(c,world,v,at){
  const {width:w,height:h}=world.map,{tw,th}=v;
  const corners=d=>[at(-d,-d),at(w+d,-d),at(w+d,h+d),at(-d,h+d)];
  const court=world.kind==='chamber';
  const shade=corners(.17);
  face(c,shade.map(p=>({x:p.x,y:p.y+th*.64})),'#0c1211');
  for(let i=1;i<=2;i++){
    const a=shade[i],b=shade[i+1],drop=p=>({x:p.x,y:p.y+.53*th});
    face(c,[a,b,drop(b),drop(a)],i===1?'#65503c':'#443628');
  }
  for(const [n,tone]of [[.17,'#998159'],[.14,'#493327'],[.07,court?'#e4c184':'#a88d60'],[.025,'#3c3628']])face(c,corners(n),tone);
  if(!court)return;
  // Red benches run up the two outer sides of the chamber. Keep them
  // outside the map so the tactical floor always tells the truth.
  for(const edge of [0,1]){
    const f=(u,z)=>edge===0?at(u,z):at(z,u);
    for(let tier=1;tier<=2;tier++){
      const u=-tier*.58-.15;
      const seat=(x,z)=>{const p=f(x,z);return {...p,y:p.y-th*tier*.15};};
      for(let i=.28;i<h-.7;i+=1.18){
        const plank=[seat(u,i),seat(u+.48,i),seat(u+.48,i+.97),seat(u,i+.97)];
        face(c,plank.map(p=>({x:p.x,y:p.y+th*.24})),'#4d3127');
        face(c,plank,tier===2?'#7a392e':'#954b38');
        draw(c,plank[1],plank[2],'#d19d60',1.2);
      }
    }
    for(const j of [.45,h-1.16]){
      const base=f(-1.22,j),top={x:base.x,y:base.y-th*1.42};
      draw(c,base,top,'#786044',tw*.17);draw(c,base,top,'#cbb187',tw*.103);
      draw(c,{x:top.x-tw*.125,y:top.y},{x:top.x+tw*.125,y:top.y},'#f0d5a4',th*.16);
    }
  }
}
