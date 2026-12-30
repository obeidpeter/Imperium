import * as T from '../../vendor/three/three.module.js';
import {gridToWorld,hash,terrainAt,RIVER_WATER_LEVEL} from './environment-layout.js';

// A paired wheel track through the western gate. Follow the existing ground,
// including its off-board extension. A strip is one draw even on a long road.
export function wheelRuts({root,e,roads,height,p,m}){
  if(e.id!=='ch1-road')return;
  const vertices=[],indices=[],uv=[];
  for(const [a,b]of roads){
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    if(length<1e-5)continue;
    const ux=dx/length,uz=dz/length,steps=Math.ceil(length/.39);
    for(const side of [-1,1]){
      for(let i=0;i<=steps;i++){
        const x=a.x+dx*i/steps,z=a.z+dz*i/steps;
        const centre=.67*side+.067*Math.sin(x*.71+z*.63);
        const r=.037+.031*hash(x,z,186),at=vertices.length/3;
        for(const edge of [-1,1]){
          const rx=x-uz*(centre+edge*r),rz=z+ux*(centre+edge*r);
          vertices.push(rx,height(rx,rz)+.022,rz);uv.push(edge<0?0:1,i*.38);
        }
        if(i)indices.push(at-2,at-1,at,at,at-1,at+1);
      }
    }
  }
  if(!indices.length)return;
  const tracks=p.geo(new T.BufferGeometry());
  tracks.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  tracks.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  tracks.setIndex(indices);tracks.computeVertexNormals();
  const mesh=p.mesh(root,tracks,m.mud);mesh.castShadow=false;mesh.name='Wagon ruts through the gate';
  root.userData.wheelTrack={vertices:vertices.length/3,west:Math.min(...roads.flat().map(a=>a.x))};
}

// Work from wet-to-dry boundaries only. Wading lanes and every playable
// centre stay clear. The highest reeds grow back from the ford itself.
export function dressBanks({root,e,wet,tileSize,height,instance,pebble,reed,m,p}){
  if(!wet.some(cell=>cell.type==='river')||!wet.some(cell=>cell.type==='ford'))return;
  let silt=0,reeds=0,equipment=0;
  for(const cell of wet){
    const {x,y}=cell,at=gridToWorld(cell,e,tileSize);
    for(const [dx,dz]of [[1,0],[-1,0],[0,1],[0,-1]]){
      if(x+dx<0||y+dz<0||x+dx>=e.width||y+dz>=e.height)continue;
      const dry=terrainAt(e,x+dx,y+dz);
      if(!['grass','road','sand','earth','plain','marsh','rubble','forest','open'].includes(dry))continue;
      const ford=cell.type==='ford';
      const offset=(across,along)=>[at.x+dx*across-dz*along,at.z+dz*across+dx*along];
      if(ford&&equipment<2&&dry!=='road'){
        const [gx,gz]=offset(tileSize*.53,-tileSize*.34);
        const g=p.group(root,gx,height(gx,gz)+.035,gz,Math.atan2(dx,dz)+.23);
        g.name='Abandoned kit at the waterline';
        if(!equipment){
          p.plank(g,0,.09,0,.59,.08,.82,m.red);
          p.mesh(g,p.cylinder,m.brass,0,.16,0,.115,.092,.115);
          p.plank(g,-.15,.138,0,.044,.02,.81,m.wood);
        }else{
          p.beam(g,[0,.05,-.62],[0,.11,.81],.037,m.wood);
          p.plank(g,0,.1,-.55,.22,.05,.63,m.darkWood);
          p.plank(g,-.25,.14,.03,.34,.28,.56,m.cloth);
        }
        equipment++;
      }
      for(let k=0;k<5;k++){
        const seed=x*71+y*19+dx*3+dz,along=(k-2+hash(seed,k)*.67)*tileSize*.18;
        const [sx,sz]=offset(tileSize*(.48+.15*hash(k,seed)),along),sy=height(sx,sz);
        const scale=.28+hash(k,seed,23)*.37;
        if(sy<RIVER_WATER_LEVEL-.24||sy>.08)continue;
        instance('River silt',pebble,m.mud,[sx,sy-.015,sz],[scale,.065,scale*.64],[0,hash(seed,k,31)*2.8,0],
          new T.Color(ford?'#e6c28e':'#cfbfa1'));
        silt++;
        if(!ford&&hash(k,seed,48)>.33&&dry!=='road'){
          instance('River reeds',reed,m.dryGrass,[sx,sy-.04,sz],[1.44,scale*1.33,1.54],[0,seed,0],new T.Color('#becb91'));
          reeds++;
        }
      }
    }
  }
  root.userData.shoreline={silt,reeds,equipment};
}
