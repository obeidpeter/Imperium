import * as T from '../../vendor/three/three.module.js';
import {CURIA_LAYOUT} from '../ui/world-layouts.js';
import {worldModelUrl} from '../ui/world-catalog.js';
import {batchStaticEnvironment} from './environment-batching.js';

// The Senate's Curia in Chapters XI and XII (worlds and gameplay plan, release 9):
// Blender-built in marble around the chamber board, its pieces authored in place
// (curia-kit-components.js), laid out as data (CURIA_LAYOUT). Presentation only:
// no piece takes picks, changes a route or stands on the board.
const chapterOf=e=>Number(/^ch(\d+)-/.exec(e?.id??'')?.[1]);
/** Whether a scene is one of the Curia's: a Contest of its chapters on the 8 x 8 board. */
export function hasCuria(e,{chapter=chapterOf(e),tileSize=2.5}={}){
  return e?.kind==='contest'&&chapter===chapterOf(e)&&CURIA_LAYOUT.chapters.includes(chapter)&&e.width===CURIA_LAYOUT.board&&e.height===CURIA_LAYOUT.board&&tileSize===2.5;
}
/** The Curia's pieces, each at the board's centre. The first, once loaded, hides the
 * code-built stand-ins; walls carry their cutaway and cast no shadow. */
export function curiaPlacements(e,{chapter=chapterOf(e),tileSize=2.5}={}){
  if(!hasCuria(e,{chapter,tileSize}))return [];
  const url=worldModelUrl(CURIA_LAYOUT.kit);
  return CURIA_LAYOUT.pieces.map((piece,i)=>({id:CURIA_LAYOUT.kit,url,component:piece.component,x:0,z:0,yaw:0,groundY:0,key:`curia:${chapter}:${piece.component}`,
    ...(i===0?{fallbackNames:[...CURIA_LAYOUT.replaces]}:{}),...(piece.floor?{floor:true}:{}),...(piece.shadow===false?{shadow:false}:{}),...(piece.cutaway?{cutaway:piece.cutaway}:{})}));
}
/** Where a chapter's generated prop stands in a Curia scene, or null. */
export const curiaPropSpot=(e,id,options)=>hasCuria(e,options)?CURIA_LAYOUT.props[id]??null:null;
/** A code-built piece the Curia replaces is batched within its own group, out of the
 * scene's shared batches, so the loaded Curia can hide it whole. Elsewhere it joins
 * the shared batches as before. */
export function keepAsCuriaStandIn(group,{e,profile,geometries}){
  if(!group||!hasCuria(e,{chapter:profile?.chapter}))return group;
  batchStaticEnvironment(group,{geometries,instanceThreshold:Infinity});
  group.traverse(o=>{if(o.isMesh)o.userData.environmentDynamic=true;});
  return group;
}
/** Each frame: a wall stands down while the camera is beyond its inner face. Returns
 * how many walls are down. */
const eye=new T.Vector3();
export function updateInteriorCutaway(group,camera){
  if(!group||!camera)return 0;
  camera.getWorldPosition(eye);let down=0;
  for(const model of group.children){
    const c=model.userData.interiorCutaway;if(!c)continue;
    const beyond=c.normal[0]*eye.x+c.normal[1]*eye.z>c.face;
    if(model.visible===beyond)model.visible=!beyond;
    if(beyond)down++;
  }
  return down;
}

// Spectators sit on the two outer tiers shared by the generated Curia and
// its fallback. No names, votes, picking handles, per-person rigs or lights.
export function seatObservers({root,e,p,m,tileSize,profile,instance,quality}){
  if(!hasCuria(e,{chapter:profile.chapter,tileSize}))return;
  const head=p.geo(new T.IcosahedronGeometry(1,0)),seats=[];
  const tunics=['#ebd6b9','#bac6bf','#e2cba5','#e1d0bb','#c8b89d'];
  const trim=['#ad392b','#be8c28','#42619b'],faces=['#b07049','#d29060','#906047','#bd8264'];
  const body=(x,y,z,w,h,d,colour,roll=0)=>instance('Curia gallery',p.box,m.ivory,[x,y,z],[w,h,d],[0,0,roll],new T.Color(colour));
  for(const side of [-1,1])for(let tier=1;tier<=2;tier++)for(let row=1;row<=7;row++){
    const centre=-2+(row-4)*2.85;
    if(centre< -9||tier===2&&row%3===1)continue;
    const bloc=(Math.floor((row-1)/2)+(side<0?1:0))%3;
    const n=quality==='performance'&&tier===2?1:(row+tier)%3===2?3:2;
    for(let i=0;i<n;i++){
      const k=row*5+tier*13+i*7+side,x=side*(11.22+tier),y=(tier+1)*.25+.5,z=centre+(i-(n-1)/2)*.73;
      const wool=tunics[k%tunics.length],lean=.02+(k%4)*.023;
      body(x,y+.315,z,.32,.61,.46,wool,side*lean*2);
      body(x-side*.23,y+.09,z,.57,.22,.42,wool);
      body(x-side*.45,y-.16,z,.18,.37,.37,wool);
      body(x-side*.19,y+.38,z+.105,.095,.46,.065,trim[bloc],side*lean);
      body(x-side*.26,y+.255,z-.14,.23,.09,.115,faces[k%4],side*.45);
      instance('Gallery portraits',head,m.ivory,[x-side*lean,y+.775,z],[.138,.189,.145],[0,-side*1.5,side*lean],new T.Color(faces[k%4]));
      if(k%5)instance('Gallery portraits',head,m.ivory,[x-side*lean+.027*side,y+.89,z],[.146,.099,.15],[0,0,side*lean],new T.Color(k%3?'#50372e':'#9e9587'));
      seats.push({x,y,z,bloc});
    }
    // Stripes over the front rail echo the three toga trims.
    if(tier===1&&row%2===0){
      const panelX=side*11.84;
      body(panelX,.575,centre,.065,.54,.62,trim[bloc]);
      for(let b=0;b<=bloc;b++)body(panelX-side*.04,.59,centre+(b-bloc/2)*.13,.035,.32,.055,'#efce80');
    }
  }
  root.userData.observers=seats;
}
