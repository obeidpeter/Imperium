import * as THREE from '../../vendor/three/three.module.js';
import {hash,terrainAt,gridToWorld} from './environment-layout.js';
import {stagingEdge} from './environment-staging.js';
import {FINALE_CROWD_DATA,FINALE_CROWD_SOURCE,FINALE_CROWD_CLIPS} from './finale-crowd-data.js';
import {aurelianWallBounds,aurelianWallPieces} from './aurelian-walls.js';
import {FINALE_STANDARD_MODELS,worldAssetShown} from '../ui/world-catalog.js';

// The finale's approach to Rome. Aurelian's new brick curtain (begun AD 271,
// still rising in 275) runs north and south from the gate: finished stretches
// are crenellated, others stand part-built behind scaffolding, with a square
// tower about every thirty metres. The claimant's cohorts stand before it and
// the commander's own legions are drawn up behind the western edge.
// Presentation only: all of it stands outside the legal board, is instanced
// into a few shared batches and is never a picking target.
// A legionary at distance: legs and tunic, torso, helmeted head (about 1.75 m).
export function createMassedSoldierGeometry({detail='near'}={}){
  const data=FINALE_CROWD_DATA[detail]??FINALE_CROWD_DATA.near,geometry=new THREE.BufferGeometry();
  for(const name of ['position','normal','color'])geometry.setAttribute(name,new THREE.Float32BufferAttribute(data[name],3));
  // At about a dozen pixels the face and shins used to disappear into the
  // ranks behind. Recover the lit edges on the mesh itself, in linear space.
  const {position,color}=geometry.attributes;
  for(let i=0;i<position.count;i++){
    const y=position.getY(i);if(y>1.73||Math.abs(position.getX(i))>.219)continue;
    if(y>1.48){
      const helmet=y>1.59;
      color.setXYZ(i,helmet?.72:.69,helmet?.6:.39,helmet?.37:.23);
    }else if(y>.11&&y<.5)color.setXYZ(i,.45,.33,.215);
  }
  // The two joints each vertex follows through the baked clips, and their weights.
  geometry.setAttribute('crowdJoint',new THREE.Float32BufferAttribute(data.skinIndex,2));geometry.setAttribute('crowdWeight',new THREE.Float32BufferAttribute(data.skinWeight,2));
  geometry.setIndex(data.index);geometry.computeBoundingBox();geometry.computeBoundingSphere();geometry.userData.crowdSource=FINALE_CROWD_SOURCE;return geometry;
}
// Each man's clip and his place in it, from where he stands: about one in six cheers now and
// then, the rest stand watch, each at his own moment. The shader reads the same values.
const fract=x=>x-Math.floor(x);
export function crowdClip(x,z){const seed=fract(Math.sin(x*12.9898+z*78.233)*43758.5453);return {clip:seed>.83?'cheer':'stand',offset:fract(seed*7.31)};}
/** The frames a man at (x, z) blends at `time` (seconds): CPU mirror of the crowd's shader. */
export function crowdFrame(time,x=0,z=0){
  const {frames,duration}=FINALE_CROWD_CLIPS,{clip,offset}=crowdClip(x,z),f=fract(time/duration+offset)*frames,from=Math.floor(f)%frames;
  return {clip,from,to:(from+1)%frames,blend:f-Math.floor(f)};
}
/** A joint's baked transform: quaternion [x,y,z,w] and translation, for tests and tools. */
export function crowdJointTransform(clip,frame,joint){
  const {frames,joints,clips,data}=FINALE_CROWD_CLIPS,at=((clips.indexOf(clip)*frames+frame)*joints+joint)*7;
  return {quaternion:data.slice(at,at+4),translation:data.slice(at+4,at+7)};
}
// One texel row per frame: each joint's quaternion, then its translation.
function crowdClipTexture(){
  const {frames,joints,clips,data}=FINALE_CROWD_CLIPS,width=joints*2,height=frames*clips.length,texels=new Float32Array(width*height*4);
  for(let row=0;row<height;row++)for(let j=0;j<joints;j++){const at=(row*joints+j)*7,o=(row*width+j*2)*4;texels.set(data.slice(at,at+4),o);texels.set([...data.slice(at+4,at+7),1],o+4);}
  const texture=new THREE.DataTexture(texels,width,height,THREE.RGBAFormat,THREE.FloatType);texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.generateMipmaps=false;texture.needsUpdate=true;
  texture.name='massed legion clips';return texture;
}
function crowdMaterial(source,time,clips){
  const material=source.clone(),previous=source.onBeforeCompile,key=source.customProgramCacheKey?.bind(source);material.color.set(0xffffff);material.vertexColors=true;
  const {frames,duration}=FINALE_CROWD_CLIPS;
  material.onBeforeCompile=(shader,renderer)=>{previous?.call(material,shader,renderer);shader.uniforms.massedCrowdTime=time;shader.uniforms.massedCrowdClips={value:clips};
    shader.vertexShader=`uniform float massedCrowdTime;
      uniform sampler2D massedCrowdClips;
      attribute vec2 crowdJoint;
      attribute vec2 crowdWeight;
      vec3 crowdRotate(vec4 q,vec3 v){return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
      vec3 crowdPose(float row,float joint,vec3 v,bool point){
        vec4 q=texelFetch(massedCrowdClips,ivec2(int(joint)*2,int(row)),0),t=texelFetch(massedCrowdClips,ivec2(int(joint)*2+1,int(row)),0);
        return crowdRotate(q,v)+(point?t.xyz:vec3(0.0));
      }
      vec3 crowdSkin(float clip,float frame,vec3 v,bool point){
        float row=clip*${frames.toFixed(1)}+frame;
        return crowdPose(row,crowdJoint.x,v,point)*crowdWeight.x+crowdPose(row,crowdJoint.y,v,point)*crowdWeight.y;
      }
      `+shader.vertexShader;
    // The same choice of clip and moment as crowdClip()/crowdFrame() above.
    const place=`vec2 crowdAt=instanceMatrix[3].xz;float crowdSeed=fract(sin(crowdAt.x*12.9898+crowdAt.y*78.233)*43758.5453);
      float crowdClipRow=crowdSeed>.83?1.0:0.0,crowdF=fract(massedCrowdTime/${duration.toFixed(2)}+fract(crowdSeed*7.31))*${frames.toFixed(1)};
      float crowdFrom=mod(floor(crowdF),${frames.toFixed(1)}),crowdTo=mod(crowdFrom+1.0,${frames.toFixed(1)}),crowdBlend=fract(crowdF);`;
    shader.vertexShader=shader.vertexShader.replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
      ${place}
      objectNormal=normalize(mix(crowdSkin(crowdClipRow,crowdFrom,objectNormal,false),crowdSkin(crowdClipRow,crowdTo,objectNormal,false),crowdBlend));`);
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      transformed=mix(crowdSkin(crowdClipRow,crowdFrom,transformed,true),crowdSkin(crowdClipRow,crowdTo,transformed,true),crowdBlend);`);
  };
  material.customProgramCacheKey=()=>`${key?.()??''}:massed-legion-v042`;return material;
}
// The spacing of a block's files and of its ranks, in metres.
const FILE_GAP=.92,RANK_GAP=1.05;
export function finaleLayout(e,tileSize=2.5,{quality='balanced'}={}){
  const hx=e.width*tileSize/2,gate=stagingEdge(e,'east',tileSize,6.8),wallX=gate.x+1.4,perf=quality==='performance';
  const files=perf?6:8,ranks=perf?4:5,blocks=[];
  // The commander's legions behind the western edge, facing the gate.
  for(const [i,z] of [-13.5,-4.5,4.5,13.5].entries())blocks.push({side:'commander',x:-hx-12-(i%2)*1.5,z,yaw:Math.PI/2,files,ranks});
  // The claimant's cohorts drawn forward before the walls, clear of wall_gate (gateHalf=12.2) and Aurelian's curtain.
  for(const z of [gate.z-15,gate.z+15])blocks.push({side:'claimant',x:hx+3.6,z,yaw:-Math.PI/2,files:perf?5:6,ranks:perf?3:4});
  // Each block's ground, to the shoulders of its outer men: the walls' works keep off it.
  for(const b of blocks){
    const across=(b.files-1)/2*FILE_GAP+.3,deep=(b.ranks-1)/2*RANK_GAP+.3,turned=Math.abs(Math.sin(b.yaw))>.5,hx=turned?deep:across,hz=turned?across:deep;
    b.footprint={minX:b.x-hx,maxX:b.x+hx,minZ:b.z-hz,maxZ:b.z+hz};
  }
  return {wallX,gateZ:gate.z,gateGap:8.2,reach:58,blocks};
}
/** Where a block's vexillum stands: on the block's axis, a little before its front rank, turned with it. */
export function finaleStandardSpot(block){
  const c=Math.cos(block.yaw),s=Math.sin(block.yaw),out=(block.ranks-1)/2*RANK_GAP+.9;
  return {side:block.side,x:block.x+s*out,z:block.z+c*out,yaw:block.yaw};
}
/** Each side's code-built vexilla, a batch of poles and one of cloths, where the side's generated vexillum (G2) can
 * stand in their place: the generated one hides them once it is placed (scenery-models.js). */
export const finaleVexillumBatches=side=>Object.freeze([`finale vexillum poles: ${side}`,`finale vexillum cloths: ${side}`]);
export function approachStyle(route){
  if(route==='settlement'||route==='surrender')return 'parley';
  return route==='defection'?'defection':'battle';
}
function stageVia({root,e,p,m,tileSize,instance,height,layout,style}){
  const hx=e.width*tileSize/2,gate=layout.gateZ;
  const cloth=style==='parley'?'#fff2c7':style==='defection'?'#822e52':'#ac382b';
  let slabs=0;
  const pave=(x,z,w,d,tone)=>{
    const y=height(x,z),rise=height(x+w*.5,z)-height(x-w*.5,z);
    instance('authored flagstones',p.box,m.marble,[x,y-.025,z],[w-.018,.078,d-.012],[0,0,Math.atan2(rise,w)],new THREE.Color(tone));
    slabs++;
  };
  // Old basalt beneath the approach. Restrict in-board stones to road
  // tiles so the gate, water, command posts and rock remain unmistakeable.
  for(let y=0;y<e.height;y++)for(let x=0;x<e.width;x++){
    if(terrainAt(e,x,y)!=='road')continue;
    const point=gridToWorld({x,y},e,tileSize);
    for(let row=-1;row<=1;row++)for(const side of [-1,1]){
      const split=(row===0?.09:-.07)*tileSize;
      pave(point.x+side*tileSize/4+split/2,point.z+row*tileSize/3,tileSize/2-side*split,tileSize/3,
        row===0?'#bfafa4':'#ae9b88');
    }
  }
  for(let i=0;i<9;i++)for(let row=-2;row<=2;row++)pave(hx+.5+i,gate+row*.824,1,.824,row===0?'#c9b299':'#b0967f');
  // Battered scaffolds left and right of the gate, well outside the
  // playable rectangle. Their cloth hangs toward the avenue.
  for(const side of [-1,1]){
    const x=layout.wallX-3.56,z=gate+side*7.85,y=height(x,z);
    for(const u of [-1.26,1.26])for(const d of [-.58,.58]){
      instance('finale timber',p.cylinder,m.wood,[x+d,y+3.3,z+u],[.079,7.55,.079]);
    }
    for(const sign of [-1,1]){
      instance('finale timber',p.cylinder,m.wood,[x-.58,y+2.8,z],[.065,5.18,.065],[sign*.509,0,0]);
    }
    for(const lift of [2.65,5.18])instance('Via scaffold',p.box,m.wood,[x,y+lift,z],[1.65,.16,3]);
    instance('massed legion shields',p.box,m.cloth,[x-.79,y+4.39,z],[.06,1.76,1.35],[0,0,0],new THREE.Color(cloth));
    // The parley canopy carries plain linen. To invite defections the two
    // sides' colours lean together. Battle flies separated red vexilla.
    for(let i=0;i<3;i++){
      const sx=hx+1.08+i*2.52,sz=gate+side*(style==='battle'?5.16:4.81-i*.64),base=height(sx,sz);
      const lean=style==='defection'?-.31*side:0,top=style==='parley'?3.26:3.92+i*.32;
      const dyed=style==='defection'?(i===0?'#48698c':i===1?'#b43a2e':cloth):cloth;
      instance('finale timber',p.cylinder,m.wood,[sx,base+top/2,sz+Math.sin(lean)*top/2],[.056,top,.056],[lean,0,0]);
      instance('massed legion shields',p.box,m.cloth,[sx,base+top-.73,sz+Math.sin(lean)*(top-.73)],[.09,1.12,.84],[lean,0,0],new THREE.Color(dyed));
      if(style==='parley'&&i===1){
        instance('massed legion shields',p.box,m.cloth,[sx,base+top-.37,sz],[5.14,.11,1.96],[side*.14,0,0],new THREE.Color('#fff2d1'));
        instance('Via scaffold',p.box,m.wood,[sx,base+.91,sz],[2,.18,.84]);
        for(const dx of [-.76,.76])instance('Via scaffold',p.box,m.wood,[sx+dx,base+.45,sz],[.18,.9,.62]);
      }
    }
  }
  root.userData.via={style,slabs,standards:6};
}
export function addFinaleApproach({root,e,p,m,profile,height,tileSize,quality,instance,geometries,animated=[],ownMaterial=material=>material,wallsKit=null,desktop}){
  if(profile.staging?.key!=='rome-approach')return null;
  const perf=quality==='performance',layout=finaleLayout(e,tileSize,{quality}),{wallX,gateZ,gateGap,reach}=layout;
  const tint=(hex,k)=>new THREE.Color(hex).multiplyScalar(.86+hash(k,17)*.24);
  const style=approachStyle(e.approach);
  stageVia({root,e,p,m,tileSize,instance,height,layout,style});
  const wall='squared mudbrick masonry';
  // Trees and ground cover keep off the walls' ground (environment.js), kit or code-built:
  // the curtain stands within the kit's footprint.
  const pieces=aurelianWallPieces(layout,{height});root.userData.finaleOccupied=pieces.map(aurelianWallBounds);
  // Aurelian's walls and gate built in Blender (aurelian-walls.js) when their kit has
  // loaded, placed once the scene's own lighting is set (environment.js); otherwise the
  // code-built curtain, in four-metre stretches north and south of the gate towers.
  if(wallsKit&&!perf)root.userData.finaleWalls={pieces};
  else for(const sign of [-1,1])for(let along=gateGap;along<reach;along+=4){
    const z=gateZ+sign*(along+2),k=Math.round(along*sign),base=height(wallX,z),tower=Math.abs(((along-gateGap)%30)-15)<2.1;
    const finished=hash(k,5)>.42||along<gateGap+6,top=tower?9.2:finished?7.2:2.6+hash(k,9)*2.6;
    for(let row=0;row<(perf?2:4);row++){const h=top/(perf?2:4);instance(wall,p.masonryBlock,m.brick,[wallX,base+h*(row+.5),z],[tower?4.6:2.6,h-.04,3.96],[0,0,0],tint('#b9785a',k*7+row));}
    if(finished||tower)for(let u=-1.6;u<=1.6;u+=1.07)instance(wall,p.masonryBlock,m.brick,[wallX-(tower?2.1:1.1),base+top+.32,z+u],[.5,.64,.56],[0,0,0],tint('#c58566',k+u*3));
    else if(!perf){
      // Scaffold poles, ledgers and a brick stack where the course stops.
      for(const u of [-1.6,1.6])for(const dx of [-1.9,1.9])instance('finale timber',p.cylinder,m.wood,[wallX+dx,base+(top+2.2)/2,z+u],[.07,top+2.2,.07]);
      for(const y of [top*.5,top+.9])for(const dx of [-1.9,1.9])instance('finale timber',p.cylinder,m.wood,[wallX+dx,base+y,z],[.05,3.4,.05],[Math.PI/2,0,0]);
      instance(wall,p.masonryBlock,m.brick,[wallX-3.4,height(wallX-3.4,z)+.35,z+hash(k,3)-.5],[1.2,.7,.9],[0,hash(k,4),0],tint('#b06f52',k));
    }
  }
  // Massed legions: bodies, shields and (above Performance) spears, instanced.
  const clips=crowdClipTexture(),body=p.geo(createMassedSoldierGeometry()),distant=p.geo(createMassedSoldierGeometry({detail:'distant'})),time={value:0},soldierMaterial=ownMaterial(crowdMaterial(m.cloth,time,clips));
  soldierMaterial.addEventListener?.('dispose',()=>clips.dispose());
  animated.push(t=>{time.value=t;});
  root.userData.massedCrowd={source:FINALE_CROWD_SOURCE.path,nearTriangles:FINALE_CROWD_SOURCE.triangles.near,distantTriangles:FINALE_CROWD_SOURCE.triangles.distant,animation:`the game's own ${FINALE_CROWD_CLIPS.clips.join(' and ')} clips baked on its rig, played on the GPU; planted feet`,near:0,distant:0};
  const colors={commander:{tunic:'#9b3a2c',shield:'#8e2f28'},claimant:{tunic:'#7c6f5c',shield:'#4b5e7a'}};
  for(const [b,block] of layout.blocks.entries()){
    const c=Math.cos(block.yaw),s=Math.sin(block.yaw),palette=colors[block.side];
    for(let r=0;r<block.ranks;r++)for(let f=0;f<block.files;f++){
      const lx=(f-(block.files-1)/2)*FILE_GAP+(hash(b,r,f)-.5)*.12,lz=-(r-(block.ranks-1)/2)*RANK_GAP,x=block.x+c*lx+s*lz,z=block.z-s*lx+c*lz,y=height(x,z),yaw=block.yaw+(hash(f,r,b)-.5)*.16,k=b*100+r*10+f;
      const detail=!perf&&r===0,scale=.97+hash(k,31)*.06;root.userData.massedCrowd[detail?'near':'distant']++;
      instance(detail?'massed legion front ranks':'massed legion figures',detail?body:distant,soldierMaterial,[x,y,z],[scale,scale,scale],[0,yaw,0],tint('#ffffff',k).multiplyScalar(detail?1.12:1.38));
      const cover=style==='parley'?.7:style==='defection'&&r%2?.75:1;
      const level=(.78+cover*.16+hash(k,71)*.04)*scale;
      instance('massed legion shields',p.box,m.cloth,[x+Math.sin(yaw)*.25-Math.cos(yaw)*.16,y+level,z+Math.cos(yaw)*.25+Math.sin(yaw)*.16],
        [.48,.72*cover,.066],[.1*(r%2),yaw+.09*(r%3-1),.046*(f%3-1)],tint(palette.shield,k+3));
    }
    // One vexillum per block, its cloth in the block's colours. Where the side's generated vexillum can stand (the
    // desktop app, above Performance), the code-built ones are batches of their own, which it hides once placed;
    // elsewhere they join the scene's timber and shields.
    const {x:sx,z:sz}=finaleStandardSpot(block),sy=height(sx,sz);
    const [poles,cloths]=!perf&&worldAssetShown(FINALE_STANDARD_MODELS[block.side],profile.chapter??12,desktop===undefined?{}:{desktop})?finaleVexillumBatches(block.side):['finale timber','massed legion shields'];
    instance(poles,p.cylinder,m.wood,[sx,sy+1.9,sz],[.05,3.8,.05]);
    instance(cloths,p.box,m.cloth,[sx,sy+3.2,sz],[.07,.8,.9],[0,block.yaw,0],tint(palette.shield,b+40));
  }
  root.userData.environmentLandmarks?.push('the rising Aurelian Walls');
  return layout;
}
