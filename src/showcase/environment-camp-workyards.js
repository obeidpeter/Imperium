import * as T from '../../vendor/three/three.module.js';
import {chapterFiveServicePads} from './environment-ch5-pilot.js';
import {regionalServicePads} from './environment-regional-world.js';

// Furnishing is kept inside the already blocked service pockets. Its sides
// remain open to the existing actors and interaction anchors. Shared meshes
// join the ordinary environment batching and disposal lifecycle.
export function addCampWorkyards({root,e,p,m,height,tileSize,profile}){
  const pads=[...chapterFiveServicePads(e,tileSize),...regionalServicePads(e,tileSize)];
  if(!pads.length)return;
  const group=p.group(root,0,0,0);group.name='camp shaded work courts';
  const shades=[];
  for(const pad of pads){
    if(e.id==='ch5-camp')furnishCourtyard({root,pad,p,m,height,group,ward:e.campPresentation?.ward??{}});
    // Leave the water visible; its low surround and damp ground already form
    // a focal point. Supply and household bays get independent work canopies.
    if(/water|cistern/.test(pad.id))continue;
    const width=Math.min(3.05,pad.width-1.7),depth=Math.min(3.6,pad.depth-.7);
    if(width<1.2||depth<1.5)continue;
    const x=pad.x+.45,z=pad.z,g=p.group(group,x,height(x,z),z);
    g.name=`workcourt:${pad.id}`;
    const top=2.9,cloth=p.geo(new T.PlaneGeometry(width,depth,6,5));cloth.rotateX(-Math.PI/2);
    const a=cloth.attributes.position;
    for(let i=0;i<a.count;i++){const u=a.getX(i)/(width/2),v=a.getZ(i)/(depth/2);a.setY(i,top-.20*(1-u*u)*(1-v*v)+.035*Math.sin(u*8)*(1-v*v));}
    cloth.computeVertexNormals();p.mesh(g,cloth,m.cloth);
    for(const xx of [-width/2,width/2])for(const zz of [-depth/2,depth/2]){
      p.beam(g,[xx,0,zz],[xx,top+.06,zz],.045,m.darkWood);
      p.beam(g,[xx,top-.45,zz],[xx-Math.sign(xx)*.38,top,zz],.025,m.wood);
    }
    for(const zz of [-depth/2,depth/2])p.beam(g,[-width/2,top,zz],[width/2,top,zz],.035,m.wood);
    // Low timber edging and tied mats read as an occupied bay without adding
    // a wall, false doorway or detail outside the collision pocket.
    p.plank(g,0,.05,-depth/2,width,.10,.12,m.darkWood);
    const mat=p.plank(g,0,.025,depth/2-.33,width*.73,.035,.45,profile.vegetation==='arid'?m.rope:m.wood);mat.castShadow=false;
    shades.push({id:pad.id,x,z,width,depth,height:top});
  }
  root.userData.campWorkyards={shades};
  root.userData.environmentLandmarks.push('shaded supply and household work courts');
}

// All furnishings occupy the edges of five-metre blocked pads. The centre
// remains available for the generated or offline version of the service prop.
function furnishCourtyard({root,pad,p,m,height,group,ward}){
  const g=p.group(group,pad.x,height(pad.x,pad.z),pad.z);
  const stock=ward.scarce?1:3;
  if(pad.id==='ch5-cistern'){
    g.name='Capsarius linen and litter';
    const beds=ward.recovering>1?2:1;
    for(let i=0;i<beds;i++){
      const x=i===0?1.89:0,z=i===0?0:-1.91;
      const cot=p.group(g,x,0,z,i*Math.PI/2);
      for(const dx of [-.33,.33]){
        p.beam(cot,[dx,.47,-1.45],[dx,.47,1.45],.045,m.wood);
        for(const dz of [-.8,.8])p.plank(cot,dx,.23,dz,.065,.46,.065,m.darkWood);
      }
      p.plank(cot,0,.47,0,.62,.058,2.02,m.ivory);
      p.plank(cot,0,.56,-.78,.58,.12,.34,m.cloth);
      if(ward.recovering>i||ward.stretcher){
        p.plank(cot,0,.58,.22,.62,.16,1.42,m.cloth);
        for(const dz of [-.34,.72])p.plank(cot,0,.665,dz,.64,.025,.065,m.red);
      }
    }
    const line=p.group(g,0,0,2.14);
    for(const x of [-1.23,1.23])p.beam(line,[x,0,0],[x,2.17,0],.037,m.wood);
    p.beam(line,[-1.23,2.09,0],[1.23,2.09,0],.016,m.rope);
    for(let i=0;i<stock;i++){
      const x=(i-(stock-1)/2)*.67;
      p.plank(line,x,1.61,0,.54,1,.036,m.ivory);p.plank(line,x,1.21,.01,.54,.046,.051,m.red);
    }
    root.userData.ward={beds,linen:stock,prepared:!!(ward.stretcher||ward.recovering)};
  }else if(pad.id==='ch5-storage-jars'){
    g.name='Engineers tools and patched shields';
    const rack=p.group(g,0,0,-1.88);
    for(const x of [-1.7,1.7])p.plank(rack,x,.91,0,.12,1.82,.16,m.wood);
    for(const y of [.32,1.38])p.plank(rack,0,y,0,3.6,.12,.08,m.darkWood);
    for(let i=0;i<3;i++){
      const x=-1.44+i*.44;
      p.beam(rack,[x,.1,.26],[x+.1,1.82,.12],.036,m.wood);
      p.plank(rack,x+.1,1.7,.12,.36,.105,.17,m.iron).rotation.z=(i-1)*.17;
    }
    for(const x of [.36,1.12]){
      const shield=p.group(rack,x,.77,.21);
      p.plank(shield,0,0,0,.65,1.06,.09,m.red);
      p.plank(shield,0,.18,.06,.13,.84,.04,m.wood).rotation.z=.56;
      p.mesh(shield,p.cylinder,m.brass,0,0,.10,.13,.1,.13).rotation.x=Math.PI/2;
    }
    for(let i=0;i<stock;i++)p.plank(g,1.91,.19+.34*i,.39,.76,.33,1.27,m.rope);
    root.userData.engineerRack={tools:3,shields:2,stock};
  }
}
