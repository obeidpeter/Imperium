import {paintTerrain,paintSurround} from './flat-terrain.js';
import {paintFieldFigure,paintAid,figureCache} from './flat-figures.js';
import {actorById} from '../core/realtime/abilities.js';
import {createFrameCadence} from './frame-budget.js';
import {createBattleSound} from './battle-sound.js';
import {paintFacing,paintStandard,standardNumber} from '../ui/standards.js';
// The real-time field in the 2D view (build brief "2D view parity"): the same
// world drawn on a canvas in the 0.38 view's isometric projection, on the
// encounter's fine map. It offers the field what the 3D stage does — picking,
// a camera that follows, zoom, the overview, live drawing every frame — so
// every command, key, list and readout works the same in both views.
// Presentation only: the world is read, never written.
import {tacticalShapes} from './tactical-geometry.js';
import {BLOC_STYLE} from '../ui/bloc-style.js';
import {FIELD_YAW,boundedOffset} from './camera-bearing.js';
import {fitStageText,layoutStageLabels} from './stage-label-layout.js';

const TILE=2.5,FALL_TICKS=16,FLOAT_MS=1300;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t;
// The way a marked place out of sight lies (stage-label-layout.js edgeToward), as the 3D labels show it.
export const EDGE_ARROWS={right:'→','down-right':'↘',down:'↓','down-left':'↙',left:'←','up-left':'↖',up:'↑','up-right':'↗'};
const SIDE={player:'#9fd3d0',ally:'#9fd3d0',neutral:'#e6dfc8',enemy:'#ef8f74'};
export class FlatStage{
  constructor(canvas,{onFrame=()=>{},quality='balanced'}={}){
    this.canvas=canvas;this.flat=true;this.ctx=canvas.getContext('2d',{alpha:false});this.onFrame=onFrame;this.live=null;this.cameraView='follow';this.selected='hero';
    if(!this.ctx)throw new Error('The tactical canvas is unavailable.');
    this.focusMode=true;this.zoomLevel=1;this.point=null;this.paused=false;this.disposed=false;this.ready=Promise.resolve();this.revealed=true;this.quality=quality;
    this.cadence=createFrameCadence({fps:60});this.resting=false;this.redraw=true;
    this.reducedMotion=false;this.sound=createBattleSound();this.cuesPlayed=0;this.terrain=null;
    // The 2D view does not turn: the arrow keys keep their screen directions (up is north-west on the board), the
    // real-time field's one bearing in both views (camera-bearing.js).
    this.orbit={pitch:.87,distance:12,target:{x:0,y:0,z:0},get yaw(){return FIELD_YAW;},set yaw(_){}};
    // A look away (a drag, the scene's edge, a log entry), in metres on the map; it springs back when the soldier moves.
    this.lookOffset={x:0,z:0};
    this.resize=new ResizeObserver(()=>{this.terrain=null;this.background=null;this.size=null;});this.resize.observe(canvas);
    this.frame=requestAnimationFrame(t=>this.tick(t));
  }
  createPresenter(options){return createFlatPresenter(this,options);}
  setLive(source){this.live=source??null;}
  sync(encounter){this.encounter=encounter;}
  wake(){this.redraw=true;}
  rebuildRemains(){}
  applyQuality(q){this.quality=q;this.wake();}
  setAudio(enabled,volume){this.sound.setEnabled(enabled,volume);}setReducedMotion(v){this.reducedMotion=!!v;}setPaused(v){this.paused=!!v;}
  zoom(delta){this.zoomLevel=clamp(this.zoomLevel*(delta<0?1.18:1/1.18),.45,3);this.terrain=null;}
  home(){this.cameraView='overview';this.terrain=null;this.lookOffset={x:0,z:0};}
  horizon(){}glance(){return false;}
  // Where the view looks from before a look away (metres on the map): the soldier, or the map's centre.
  lookAnchor(){
    const world=this.live?.world?.();if(!world)return null;
    const lower=world.kind==='chamber'?TILE:0;if(this.cameraView==='overview')return {x:world.map.width*TILE/2-lower,z:world.map.height*TILE/2-lower};
    const hero=world.actors.find(a=>a.id===world.controlled);return hero?{x:hero.x,z:hero.z}:null;
  }
  boardBounds(){const world=this.live?.world?.();return world?{minX:0,maxX:world.map.width*TILE,minZ:0,maxZ:world.map.height*TILE}:null;}
  // A drag (dx, dy in pixels): the ground follows the pointer, as on the 3D stage.
  pan(dx,dy){
    const v=this.lastView,anchor=this.lookAnchor();if(!v||!anchor||![dx,dy].every(Number.isFinite))return false;
    const a=dx/(v.tw/2),b=dy/(v.th/2),next=boundedOffset(anchor,{x:this.lookOffset.x-(a+b)/2*TILE,z:this.lookOffset.z-(b-a)/2*TILE},this.boardBounds());
    this.lookOffset=next;return true;
  }
  springBack({overview=false}={}){if(this.cameraView==='overview'&&!overview)return false;const moved=Math.hypot(this.lookOffset.x,this.lookOffset.z)>1e-3;this.lookOffset={x:0,z:0};return moved;}
  // A log entry or a wayfinder: the view looks there as a drag would.
  focusPoint(tile){
    const anchor=this.lookAnchor(),x=(tile.x+.5)*TILE,z=(tile.y+.5)*TILE;
    if(anchor){this.lookOffset=boundedOffset(anchor,{x:x-anchor.x,z:z-anchor.z},this.boardBounds());return;}
    this.cameraView='point';this.point={x,z};
  }
  dispose(){this.sound.dispose();this.disposed=true;cancelAnimationFrame(this.frame);this.resize.disconnect();this.terrain=null;this.background=null;}
  tick(now){
    if(this.disposed)return;
    this.frame=requestAnimationFrame(t=>this.tick(t));
    if(document.hidden||this.paused)return;
    // Sample input and advance the same 20 Hz simulation on every refresh.
    // While a player studies a paused map, save work on still frames.
    // Never cap a moving 2D field at 30, even on the lowest tier. A missed
    // refresh in that mode can delay a visible response by an extra frame.
    this.live?.beforeFrame?.(now);
    const resting=this.quality==='performance'&&!!this.live?.paused?.();
    if(resting!==this.resting){
      this.resting=resting;this.cadence.reset(resting?30:60);this.wake();
    }
    if(!this.cadence.shouldRender(now)&&!this.redraw)return;
    this.redraw=false;
    const start=performance.now();this.draw(now);this.onFrame(performance.now()-start);
  }
  // The view: tile size and centre for this frame.
  view(world,r=this.canvas.getBoundingClientRect()){
    const w=Math.max(1,r.width),h=Math.max(1,r.height),overview=this.cameraView==='overview';
    // A chamber's few tiles would fill the whole view: its overview leaves room for the header and the HUD over it.
    const span=world.map.width+world.map.height,fit=Math.min(w/(span/2),h/(span/4))*(world.kind==='chamber'?.84:.95);
    const tw=overview?fit:Math.max(fit,Math.min(w,h)/9)*this.zoomLevel,th=tw/2;
    const hero=actorById(world,world.controlled),alpha=this.live?.alpha?.()??1;
    // A chamber's overview sits a tile lower, clear of the header over its north edge (the tribunal).
    const lower=world.kind==='chamber'?TILE:0;
    const c=overview?{x:world.map.width*TILE/2-lower,z:world.map.height*TILE/2-lower}:this.cameraView==='point'&&this.point?this.point
      :hero?{x:lerp(hero.px,hero.x,alpha),z:lerp(hero.pz,hero.z,alpha)}:{x:0,z:0};
    const off=this.cameraView==='point'?{x:0,z:0}:this.lookOffset;
    return {w,h,tw,th,cu:(c.x+off.x)/TILE,cv:(c.z+off.z)/TILE,cx:w/2,cy:h/2};
  }
  // Metres on the map to the canvas, and back.
  screen(v,x,z){const u=x/TILE,t=z/TILE;return {x:v.cx+((u-t)-(v.cu-v.cv))*v.tw/2,y:v.cy+((u+t)-(v.cu+v.cv))*v.th/2};}
  ground(v,sx,sy){const a=(sx-v.cx)/(v.tw/2),b=(sy-v.cy)/(v.th/2);return {x:((a+b)/2+v.cu)*TILE,z:((b-a)/2+v.cv)*TILE};}
  pickPoint(event){
    const world=this.live?.world?.();if(!world)return {unitId:null,ground:null};
    const r=this.canvas.getBoundingClientRect(),v=this.lastView??this.view(world),sx=event.clientX-r.left,sy=event.clientY-r.top;
    const g=this.ground(v,sx,sy);let unitId=null,best=-Infinity;
    for(const a of world.actors){
      if(!a.alive||a.hidden&&a.side==='enemy')continue;const p=this.screen(v,a.x,a.z),hgt=v.th*3.1;
      if(Math.abs(sx-p.x)<=v.tw*.32&&sy<=p.y+v.th*.35&&sy>=p.y-hgt&&a.x+a.z>best){best=a.x+a.z;unitId=a.id;}
    }
    return {unitId,ground:{x:g.x-world.map.width*TILE/2,z:g.z-world.map.height*TILE/2}};
  }
  // The board's ground, drawn once for this tile size and kept.
  terrainImage(world,v){
    const key=`${world.map.width}x${world.map.height}:${v.tw.toFixed(2)}:${world.map.id}:${world.map.rev??0}`;if(this.terrain?.key===key&&this.terrain.map===world.map)return this.terrain;
    const W=world.map.width,H=world.map.height,pad=v.tw*2,width=(W+H)*v.tw/2+pad*2,height=(W+H)*v.th/2+pad*2+v.th*2;
    // The cached sheet can be much larger than the viewport at full zoom.
    // Bound the raster only. Labels, danger geometry and picking stay native.
    const ratio=Math.min(1,Math.sqrt(8e6/(width*height)),8192/Math.max(width,height));
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*ratio);canvas.height=Math.ceil(height*ratio);
    const c=canvas.getContext('2d');c.scale(ratio,ratio);
    const at=(u,t)=>({x:pad+(u-t+H)*v.tw/2,y:pad+v.th*2+(u+t)*v.th/2});
    paintSurround(c,world,v,at);paintTerrain(c,world,v,at);
    // Where map tile (0,0)'s top corner lands on the image.
    this.terrain={key,map:world.map,canvas,ratio,origin:at(0,0)};return this.terrain;
  }
  draw(now){
    const world=this.live?.world?.();if(!world)return;
    // Release 12: the window-filling 2D view draws at most 4 megapixels, whatever the screen.
    const r=this.size??=this.canvas.getBoundingClientRect(),d=Math.min(globalThis.devicePixelRatio||1,2,Math.sqrt(4e6/Math.max(1,r.width*r.height))),w=Math.max(1,Math.round(r.width*d)),h=Math.max(1,Math.round(r.height*d));
    if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;
    const c=this.ctx;
    if(!this.felt||this.felt.w!==w||this.felt.h!==h||this.felt.d!==d){
      const x=r.width/2,y=r.height/2,ink=c.createRadialGradient?.(x,y,0,x,y,Math.max(1,Math.hypot(x,y)));
      if(ink){ink.addColorStop(0,'#303d32');ink.addColorStop(.62,'#202d27');ink.addColorStop(1,'#0e1716');}
      this.felt={w,h,d,ink:ink??'#1b211d'};
    }
    const v=this.view(world,r);v.pixelRatio=d;this.lastView=v;
    const img=this.terrainImage(world,v),o=this.screen(v,0,0);
    // The camera often stays still while a company moves or the player
    // reviews orders. Composite the opaque ground once at display density.
    // In motion, paint directly rather than copying every frame twice.
    let layer=this.background;
    if(layer?.image!==img||layer?.felt!==this.felt){
      layer=this.background={image:img,felt:this.felt,source:null,ready:false,x:null,y:null};
    }
    const settled=layer.x===o.x&&layer.y===o.y;
    if(!settled){
      layer.x=o.x;layer.y=o.y;layer.ready=false;
    }else if(!layer.source&&w*h<=2_000_000){
      layer.source=document.createElement('canvas');layer.source.width=w;layer.source.height=h;
    }
    if(!layer.ready){
      const brush=layer.source&&settled?layer.source.getContext('2d',{alpha:false}):c;
      const target=brush||c;
      target.setTransform(d,0,0,d,0,0);target.fillStyle=this.felt.ink;target.fillRect(0,0,r.width,r.height);
      target.drawImage(img.canvas,o.x-img.origin.x,o.y-img.origin.y,img.canvas.width/img.ratio,img.canvas.height/img.ratio);
      layer.ready=target!==c;
    }
    if(layer.ready){
      c.setTransform(1,0,0,1,0,0);c.drawImage(layer.source,0,0);
      c.setTransform(d,0,0,d,0,0);
    }
    this.live?.draw?.(c,v,this,now);
  }
}

// What the 2D view draws of the world each frame: the figures (allegiance by
// ring shape: a full ring for friends, a spiked one for enemies, a dashed one
// for neutrals), the route, the target, ranges, work, missiles and the marks
// and numbers over people's heads. The field's presenter interface.
export function createFlatPresenter(stage,{world:getWorld,alpha:getAlpha,beforeFrame=()=>{},view=()=>({}),paused=()=>false}={}){
  const gestures=new Map(),pivots=new Set(),cache=figureCache();
  // Measurements only depend on the system font and the actual glyphs.
  // A long fight can generate a stream of changing damage and clock text.
  const widths=new Map(),shortened=new Map();
  function measure(c,font,text){
    const key=font+'|'+text;
    let width=widths.get(key);
    if(width===undefined){
      c.font=font;width=c.measureText(text).width;
      if(widths.size>=512)widths.clear();
      widths.set(key,width);
    }
    return width;
  }
  // Floating numbers and the objective's ring are the player's to turn off (Settings → Display).
  const numbers=()=>view().numbers!==false,markers=()=>view().markers!==false;
  let formationDrag=null,route=null,planned=null,ranges=false,marks={},selection=[],marker=null,zone=null,shownIntentions=null,threat=null,reach=null;const floating=new Map(),volleys=[];
  const presenter={
    beforeFrame,world:getWorld,alpha:getAlpha,paused,
    setFormationDrag(next){formationDrag=next;stage.wake?.();},
    setRoute(next){route=next;},setPlanned(next){planned=next;},setRanges(on){ranges=!!on;},setMarks(next){marks={...(next??{})};},
    // The squads selected on the page, and the keyboard's order marker (squad-control.js).
    setSelection(ids){selection=[...(ids??[])];},setMarker(point){marker=point?{x:point.x,z:point.z}:null;},
    setDeployment(next){zone=next?{...next}:null;},
    setIntentions(list){shownIntentions=list?list.map(i=>({...i})):null;},setThreat(area){threat=area?{...area}:null;},
    // A chamber (chamber-control.js): the places the speaker may walk to this hour, and a member's new stance for a moment.
    setReach(points){reach=points?.length?points.map(p=>({x:p.x,z:p.z})):null;},
    gesture(id,motion,{toward=null,ms=1600}={}){
      gestures.set(id,{motion,toward,ms,until:performance.now()+ms});stage.wake?.();
    },
    setPivots(rows){pivots.clear();for(const row of rows)pivots.add(row.id);stage.wake?.();},
    note(id,text,color='#f1dfa2'){floating.set(id,{text,color,until:performance.now()+FLOAT_MS*1.6});},
    onEvents(events){
      const now=performance.now();
      for(const e of events){
        if(e.kind==='hit'&&numbers())floating.set(e.defenderId,{text:`−${e.damage}${e.critical?'!':''}`,color:e.critical?'#ffcf6e':'#ffb39a',until:now+FLOAT_MS});
        if(e.kind==='block'&&numbers())floating.set(e.defenderId,{text:'Blocked',color:'#d6e3e8',until:now+FLOAT_MS});
        if(e.kind==='miss'&&numbers())floating.set(e.defenderId,{text:'Miss',color:'#cfd2cc',until:now+FLOAT_MS});
        if(e.kind==='heal'&&numbers())floating.set(e.targetId,{text:`+${e.amount}`,color:'#b8e0a8',until:now+FLOAT_MS});
        // A squad's volley: a flight of arrows from its ranks to the target squad.
        if(e.kind==='exchange'&&e.ranged)volleys.push({from:{x:e.fromX,z:e.fromZ},to:{x:e.x,z:e.z},start:now});
        if(e.kind==='fall'&&e.squadId&&numbers()){const f=floating.get(e.squadId),n=f?.until>now&&f.men?f.men+1:1;
          floating.set(e.squadId,{text:`−${n} ${n===1?'man':'men'}`,color:'#ffb39a',until:now+FLOAT_MS,men:n});}
      }
    },
    dispose(){cache.clear();widths.clear();},
    draw(c,v,flat,now){
      const w=getWorld(),alpha=getAlpha(),r=w.tick-1+alpha,hero=actorById(w,w.controlled);
      const distant=flat.cameraView==='overview'||v.tw<54;
      const chosen=new Set(selection),squadsById=new Map((w.squads??[]).map(q=>[q.id,q]));
      const at=a=>flat.screen(v,lerp(a.px??a.x,a.x,alpha),lerp(a.pz??a.z,a.z,alpha));
      const ellipse=(p,rx,stroke,{dash=null,width=2,fill=null}={})=>{c.beginPath();c.ellipse(p.x,p.y,rx,rx/2,0,0,Math.PI*2);if(fill){c.fillStyle=fill;c.fill();}
        if(stroke){c.setLineDash(dash??[]);c.lineWidth=width;c.strokeStyle=stroke;c.stroke();c.setLineDash([]);}};
      // A wavering group's morale ring: amber with a notch when shaken, crimson split in two when broken.
      const moraleRing=(p,broken)=>{const rx=v.tw*.62,ry=rx/2;c.lineWidth=3;c.strokeStyle=broken?'#c8323f':'#e0a23a';
        for(const [a0,a1]of broken?[[.18,Math.PI-.18],[Math.PI+.18,Math.PI*2-.18]]:[[-Math.PI/2+.3,Math.PI*1.5-.3]]){c.beginPath();c.ellipse(p.x,p.y,rx,ry,0,a0,a1);c.stroke();}};
      const line=(points,color,{dash=null,width=2}={})=>{if(points.length<2)return;c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
        c.setLineDash(dash??[]);c.lineWidth=width;c.strokeStyle=color;c.stroke();c.setLineDash([]);};
      const unit=v.tw/TILE;// pixels per metre along the board
      // Names are gathered as the scene is drawn and placed at the end, as the 3D view places its labels
      // (stage-label-layout.js): by priority and clear of one another, a name with no room giving way. Each name's
      // first place is exactly where it was drawn before. A tag rides above its name: a lasting mark (an enemy's notice,
      // a squad's low morale, the page's marks) has its room kept in the name's place, so no other name covers it; a
      // passing number does not, so names do not jump while blows land.
      const names=[],display=view(),scale=clamp(display.textScale??1,1,2);
      const paper=display.highContrast?'#050804':'#10201d',ink=display.highContrast?'#ffffff':'#fff4d8';
      let heroBody=null;const faces=[];
      const name=(id,text,x,baseline,{size,weight=600,color='#f6efdb',priority=50,pin=false,tag=null,reserve=false,kind='name',badge=null})=>{
        size=Math.ceil(Math.max(12,Math.min(size,17))*scale);
        const y=baseline+size*.2+12;
        if(!pin&&(x<0||x>v.w||y<0||y>v.h))return;
        if(tag)tag={...tag,size:Math.ceil(clamp(tag.size,12,18)*scale)};
        const font=`${weight} ${size}px system-ui`,tagH=tag&&reserve?Math.ceil(tag.size)+4:0;
        const extra=badge?2*size+9:0,maxWidth=Math.max(10,v.w-22-extra);
        const fullText=text;
        if(measure(c,font,text)>maxWidth-22){
          const key=font+'|'+maxWidth+'|'+text;
          if(!shortened.has(key)){
            if(shortened.size>=128)shortened.clear();
            shortened.set(key,fitStageText(text,maxWidth-22,label=>measure(c,font,label)));
          }
          text=shortened.get(key);
        }
        const width=Math.ceil(measure(c,font,pin?`↘ ${text}`:text))+(pin?16:8)+extra,height=Math.ceil(size)+(pin?10:6)+tagH;
        names.push({id,text,fullText,badge,font,size,color:kind==='float'?color:ink,priority,pin,tag,tagH,kind,visible:true,width,height,x,y});
      };
      // The deployment zone, tinted until the advance sounds.
      if(zone){const q=[flat.screen(v,zone.x0,zone.z0),flat.screen(v,zone.x1,zone.z0),flat.screen(v,zone.x1,zone.z1),flat.screen(v,zone.x0,zone.z1)];
        c.beginPath();q.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();c.fillStyle='#9fd3d022';c.fill();c.setLineDash([8,6]);c.lineWidth=2;c.strokeStyle='#9fd3d0';c.stroke();c.setLineDash([]);}
      // Objectives and objects.
      if(w.mission?.goal&&markers())ellipse(flat.screen(v,w.mission.goal.x,w.mission.goal.z),(w.mission.radius??2.5)*unit*.7,'#f1d38a',{dash:[6,4]});
      // A camp's way out once the column can march (the stage's encounter.wayOut, as the 3D view marks it): a ring at
      // it, and its name pinned, so that while it is out of sight the name waits at the view's edge with the way it lies.
      const wayOut=markers()&&w.kind==='camp'?flat.encounter?.wayOut:null,exit=wayOut?(w.objects??[]).find(o=>o.kind==='exit'):null;
      if(exit)ellipse(flat.screen(v,exit.x,exit.z),2.2*unit*.7,'#f1d38a',{dash:[6,4],width:2.5});
      // The tent lines' pitched tents (graphics plan, G3): a leather ridge tent on each pitch, its far roof and
      // gable first. The ridge runs along u, the roof falls to either side s; h lifts it on the screen.
      for(const t of w.campPresentation?.tentPitches??[]){
        const cx=t.x+w.map.width*TILE/2,cz=t.z+w.map.height*TILE/2,alongZ=t.ridge==='z',half=1.7,side=1.13,lift=v.th*2.8,wall=v.th*.7;
        const pt=(u,s,h)=>{const q=flat.screen(v,alongZ?cx+s:cx+u,alongZ?cz+u:cz+s);return {x:q.x,y:q.y-h};};
        const face=(points,fill)=>{c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();c.fillStyle=fill;c.fill();c.lineWidth=1;c.strokeStyle='#3b2a1c88';c.stroke();};
        const roof=s=>[pt(-half,s,0),pt(half,s,0),pt(half,s,wall),pt(half,0,lift),pt(-half,0,lift),pt(-half,s,wall)];
        const gable=u=>[pt(u,-side,0),pt(u,side,0),pt(u,side,wall),pt(u,0,lift),pt(u,-side,wall)];
        face(roof(-side),'#6f5038');face(gable(-half),'#5d432e');face(gable(half),'#7d5a3c');face(roof(side),'#946c47');
      }
      // The armourer's forge (release 11): an anvil on its block, behind him.
      const forge=w.campPresentation?.smithy;
      if(forge){const p=flat.screen(v,forge.x+w.map.width*TILE/2,forge.z+w.map.height*TILE/2);c.fillStyle='#5a4632';c.fillRect(p.x-v.tw*.08,p.y-v.th*.35,v.tw*.16,v.th*.35);
        c.fillStyle='#4a4d4a';c.fillRect(p.x-v.tw*.18,p.y-v.th*.52,v.tw*.36,v.th*.17);}
      for(const o of w.objects??[]){if(o.hidden)continue;const p=flat.screen(v,o.x,o.z);
        // A chest (release 11): low and wide, its lid raised once open, dim once emptied, a lock while locked.
        if(o.kind==='container'){const camp=w.kind==='camp',empty=camp?!!o.empty:!!o.opened&&!o.contents?.length,locked=camp?!!o.locked:!!o.lock&&!o.unlocked;
          c.fillStyle=empty?'#6b6050':o.opened?'#d9b25c':'#b0844a';c.fillRect(p.x-v.tw*.2,p.y-v.th*.5,v.tw*.4,v.th*.5);
          c.fillStyle=empty?'#57503f':'#7a5a2e';if(o.opened)c.fillRect(p.x-v.tw*.2,p.y-v.th*.95,v.tw*.4,v.th*.12);else c.fillRect(p.x-v.tw*.21,p.y-v.th*.58,v.tw*.42,v.th*.12);
          if(locked){c.fillStyle='#3b3f3a';c.beginPath();c.arc(p.x,p.y-v.th*.25,v.tw*.05,0,Math.PI*2);c.fill();}
          name(`object:${o.id}`,`${o.name}${empty?' (empty)':locked?' (locked)':''}`,p.x,p.y-v.th*1.1,{size:Math.max(10,v.th*.42),priority:60});continue;}
        // The way out of camp (release 14): a waymarker, its board pointing on, and its name below it (above, it
        // would meet the gate's).
        if(o.kind==='exit'){c.fillStyle='#5a4632';c.fillRect(p.x-v.tw*.04,p.y-v.th*1.5,v.tw*.08,v.th*1.5);
          c.fillStyle='#c49a4f';c.beginPath();c.moveTo(p.x-v.tw*.22,p.y-v.th*1.42);c.lineTo(p.x+v.tw*.14,p.y-v.th*1.42);c.lineTo(p.x+v.tw*.26,p.y-v.th*1.22);
          c.lineTo(p.x+v.tw*.14,p.y-v.th*1.02);c.lineTo(p.x-v.tw*.22,p.y-v.th*1.02);c.closePath();c.fill();c.fillStyle='#a8322b';c.fillRect(p.x-v.tw*.04,p.y-v.th*1.5,-v.tw*.14,v.th*.2);
          name(`object:${o.id}`,o.name,p.x,p.y+v.th*.6,{size:Math.max(10,v.th*.42),priority:72,pin:exit?.id===o.id});continue;}
        c.fillStyle=o.done&&!o.toggle?'#6b6050':o.state==='burning'?'#e07a2c':'#c49a4f';c.fillRect(p.x-v.tw*.12,p.y-v.th*1.1,v.tw*.24,v.th*1.1);
        // A lit brazier's smoke, and its reach.
        if(o.state==='burning'){ellipse(p,2.5*unit*.7,null,{fill:'#9b928355'});ellipse(p,3*unit*.7,'#e07a2c',{dash:[4,4],width:1.5});}
        name(`object:${o.id}`,o.field?`${o.name} (${o.state})`:o.name,p.x,p.y-v.th*1.3,{size:Math.max(10,v.th*.42),priority:65});}
      // The route a click would walk, and what the soldier will do on resume.
      if(route?.points?.length&&hero?.alive)line([at(hero),...route.points.map(p=>flat.screen(v,p.x,p.z))],'#f1dfa2',{dash:[8,5]});
      if(planned?.points?.length&&hero?.alive)line([at(hero),...planned.points.map(p=>flat.screen(v,p.x,p.z))],'#cfe7e488',{dash:[4,6]});
      for(const p of reach??[])ellipse(flat.screen(v,p.x,p.z),v.tw*.4,null,{fill:'#5fb3ad4d'});
      if(w.kind==='field'){
        const shapes=tacticalShapes(w,{paused:paused(),formationDrag});
        const screen=p=>flat.screen(v,p.x,p.z);
        for(const {points,color} of shapes.fills){
          c.beginPath();points.forEach((point,i)=>{const p=screen(point);if(i)c.lineTo(p.x,p.y);else c.moveTo(p.x,p.y);});
          c.closePath();c.fillStyle=color;c.fill();
        }
        const trace=(pairs,color,width)=>{
          if(!pairs.length)return;
          c.beginPath();
          for(const [start,end] of pairs){const a=screen(start),b=screen(end);c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);}
          c.strokeStyle='#141d1cc9';c.lineWidth=width+2;c.stroke();
          c.strokeStyle=color;c.lineWidth=width;c.stroke();
        };
        trace(shapes.route,'#9fd3d0',1.5);trace(shapes.smoke,'#d4e3f7',1.5);
        trace(shapes.formation,'#ffe193',2);trace(shapes.blocked,'#ff654b',3);trace(shapes.danger,'#ff755e',2.5);
      }
      // Figures, back to front.
      const shown=w.actors.filter(a=>!(a.hidden&&a.side==='enemy')&&(a.alive||r-a.diedAt<FALL_TICKS*6||a.loot?.length)).sort((a,b)=>(a.x+a.z)-(b.x+b.z));
      const aid=[],appearance=display.appearance;
      for(const a of shown){
        let p=a.alive&&a.telegraph?flat.screen(v,a.telegraph.x,a.telegraph.z):at(a);const carrier=a.carriedBy?w.actors.find(x=>x.id===a.carriedBy):null;if(carrier){const q=at(carrier);p={x:q.x+v.tw*.18,y:q.y-v.th*1.2};}
        // Full bounds include the tallest raised spear, morale ring,
        // casualty emblem and floating tags. A squad's standard and
        // warnings are placed separately, even when its lead is outside.
        const pad=Math.max(v.tw,26);
        if(p.x< -pad||p.x>v.w+pad||p.y< -pad||p.y>v.h+Math.max(v.th*4.5+96,110))continue;
        const lying=!a.alive||a.down||carrier,side=a.side;
        if(a.alive&&!carrier&&(!a.squadId||!distant)){
          if(side==='enemy'){ellipse(p,v.tw*.28,SIDE.enemy,{width:2});c.beginPath();for(let i=0;i<8;i++){const t=i/8*Math.PI*2;c.moveTo(p.x+Math.cos(t)*v.tw*.28,p.y+Math.sin(t)*v.tw*.14);
            c.lineTo(p.x+Math.cos(t)*v.tw*.36,p.y+Math.sin(t)*v.tw*.18);}c.strokeStyle=SIDE.enemy;c.stroke();}
          else ellipse(p,v.tw*.28,SIDE[side]??SIDE.player,{dash:side==='neutral'?[4,4]:null,width:2});
          if(a.id===w.controlled)ellipse(p,v.tw*.36,'#f1d38a',{width:2.5});
          if(a.squadId&&chosen.has(a.squadId))ellipse(p,v.tw*.36,'#f3d48d',{width:2.5});
          if(a.braceUntil>r||squadsById.get(a.squadId)?.braced)ellipse(p,v.tw*.42,'#f1d38a',{dash:[2,3],width:2});
          // A wavering war band (Chapters I–III): the ring at each of its men's feet.
          if(!a.squadId&&w.band&&w.band.state!=='steady'&&w.band.members.includes(a.id))moraleRing(p,w.band.state==='broken');
        }
        const civic=a.civic,g=gestures.get(a.id),gesture=g?.until>now?g:null;
        const to=gesture?.toward&&w.actors.find(member=>member.id===gesture.toward);
        const response=gesture&&{motion:g.motion,weight:flat.reducedMotion?.82:Math.sin((g.until-now)/g.ms*Math.PI),
          facing:to&&!flat.reducedMotion?Math.sign(at(to).x-p.x):0};
        if(gesture)ellipse(p,v.tw*.38,'#f6db95',{width:2});
        paintFieldFigure(c,a,squadsById.get(a.squadId),p,v,{tick:r,chapter:w.chapter??1,appearance,reduced:flat.reducedMotion,distant,response,cache});
        if(lying){
          if(a.alive)aid.push({x:p.x,y:p.y-v.th*1.1,size:clamp(v.th*.75,13,22)});
        }else{
          const hgt=v.th*2.6;
          if(a.id===w.controlled)heroBody={id:`actor:${a.id}`,x:p.x-v.tw*.28,y:p.y-hgt*1.16,width:v.tw*.56,height:hgt*1.16+v.th*.3};
          // In a chamber: a member's bloc letter and stance, a speaker's Resolve.
          if(civic?.role==='voter'){
            const t=`${BLOC_STYLE[civic.bloc]?.letter??''} ${civic.stance>0?'+':''}${civic.stance}`;
            const pivot=pivots.has(a.id);
            if(pivot)faces.push({id:'delegate:'+a.id,x:p.x-v.tw*.18,y:p.y-hgt,width:v.tw*.36,height:v.th*1.24});
            name('delegate:'+a.id,pivot?`${a.name} · ${t}`:t,p.x,p.y-hgt*1.13,
              {size:clamp(v.th*.42,10,15),weight:700,color:display.highContrast?'#fff':civic.stance>=1?'#d3f5b8':'#ffbead',priority:pivot?89:42});
          }
          else if(civic){const bw=v.tw*.5;c.fillStyle='#0d1715cc';c.fillRect(p.x-bw/2,p.y-hgt*1.18,bw,4);c.fillStyle='#8fb7d9';
            c.fillRect(p.x-bw/2,p.y-hgt*1.18,bw*clamp((civic.resolve??0)/Math.max(1,civic.maxResolve??1),0,1),4);}
          // Health over his head (a squad's strength is at its standard).
          else if(!a.squadId){const bw=v.tw*.5;c.fillStyle='#0d1715cc';c.fillRect(p.x-bw/2,p.y-hgt*1.18,bw,4);c.fillStyle=side==='enemy'?'#db9e81':'#abc89a';
            c.fillRect(p.x-bw/2,p.y-hgt*1.18,bw*clamp(a.hp/a.maxHp,0,1),4);}
          // Work in hand fills a ring.
          if(a.action?.kind==='work'){const k=clamp((r-a.action.start)/Math.max(1,a.action.end-a.action.start),0,1);c.beginPath();
            c.ellipse(p.x,p.y,v.tw*.46,v.tw*.23,0,-Math.PI/2,-Math.PI/2+k*Math.PI*2);c.strokeStyle='#f1d38a';c.lineWidth=3;c.stroke();}
        }
        // Names: his own, the target's, and everyone's in camp.
        const named=a.id===w.controlled||a.id===hero?.lock||w.kind==='camp'||w.party?.includes(a.id)||civic?.role==='speaker';
        const mark=marks[a.id]||noticeMark(w,a),float=floating.get(a.id)?.until>now&&floating.get(a.id),tag=float||mark;
        c.textAlign='center';
        // Close in (a chamber's few tiles fill the view) the names and marks stay text-sized.
        const tagSize=clamp(v.th*.6,12,22),nameSize=clamp(v.th*.4,10,16);
        if(named&&a.alive){
          name(`actor:${a.id}`,`${a.id===w.controlled?'★ ':''}${a.name}`,p.x,p.y-v.th*3.3,{size:nameSize,weight:650,
            priority:a.id===w.controlled?100:a.id===hero?.lock?90:w.party?.includes(a.id)||civic?.role==='speaker'?80:mark?75:70,tag:mark&&{...tag,size:tagSize},reserve:!!mark});
          if(float&&!mark)name(`float:actor:${a.id}`,float.text,p.x,p.y-v.th*3.3-nameSize-4,{size:tagSize,weight:800,color:float.color,priority:10,kind:'float'});
        }else if(tag)name(`float:actor:${a.id}`,tag.text,p.x,p.y-v.th*3.6,{size:tagSize,weight:800,color:tag.color,priority:float?10:30,kind:'float'});
      }
      for(const badge of aid)paintAid(c,badge.x,badge.y,badge.size);
      // Each squad's standard over its foremost man: its name, strength and morale (an amber
      // ring with a notch when shaken, a crimson ring split in two when broken).
      for(const q of w.squads??[]){
        const lead=squadLead(w,q);if(!lead)continue;const p=at(lead),hgt=v.th*2.6,top=p.y-hgt*1.55,mine=q.side!=='enemy';
        if(q.morale<=40&&!distant)moraleRing(p,q.broken);
        c.beginPath();c.moveTo(p.x+v.tw*.18,p.y-hgt*.2);c.lineTo(p.x+v.tw*.18,top);c.lineWidth=2;c.strokeStyle='#3b2f22';c.stroke();
        c.fillStyle=mine?'#7a2a1f':'#5b3a2c';c.fillRect(p.x+v.tw*.18,top,v.tw*.34,v.th*.55);if(chosen.has(q.id)){c.lineWidth=2;c.strokeStyle='#f3d48d';c.strokeRect(p.x+v.tw*.18,top,v.tw*.34,v.th*.55);}
        const bw=v.tw*.6;c.fillStyle='#0d1715cc';c.fillRect(p.x-bw/2,top-7,bw,4);c.fillStyle=mine?'#abc89a':'#db9e81';c.fillRect(p.x-bw/2,top-7,bw*clamp(q.strength/q.maxStrength,0,1),4);
        const low=q.morale<=40&&{text:'!',color:q.broken?'#ff8f8f':'#f1c27d'},float=floating.get(q.id)?.until>now&&floating.get(q.id),tag=float||low,tagSize=Math.max(12,v.th*.6);
        c.textAlign='center';
        if(mine||chosen.has(q.id)||distant){
          const size=Math.max(10,v.th*.38),sign=standardNumber(w,q),badge={role:q.role,mine,chosen:chosen.has(q.id),
            dx:(q.fx-q.fz)*v.tw,dy:(q.fx+q.fz)*v.th};
          const title=distant&&!chosen.has(q.id)&&!globalThis.document?.body?.classList?.contains('labels-full')?String(sign):sign+' '+q.name;
          name(`squad:${q.id}`,title,p.x,top-10,{badge,size,weight:650,priority:chosen.has(q.id)?85:mine?55:43,tag:low&&{...low,size:tagSize},reserve:!!low});
          if(float&&!low)name(`float:squad:${q.id}`,float.text,p.x,top-10-size-4,{size:tagSize,weight:800,color:float.color,priority:10,kind:'float'});
        }else if(tag)name(`float:squad:${q.id}`,tag.text,p.x,top-10-Math.max(12,v.th*.5),{size:tagSize,weight:800,color:tag.color,priority:float?10:30,kind:'float'});
      }
      // The keyboard's order marker, and where each selected squad is going (or whom it attacks).
      if(marker&&(chosen.size||zone)){const p=flat.screen(v,marker.x,marker.z);ellipse(p,v.tw*.34,'#f3d48d',{width:3});ellipse(p,v.tw*.07,null,{fill:'#f3d48d'});}
      for(const id of selection){
        const q=squadsById.get(id),lead=q&&squadLead(w,q);if(!lead)continue;const order=q.pending?.order??q.order;if(!order)continue;
        let to=null;if(order.kind==='advance'&&Number.isFinite(order.x))to={x:order.x,z:order.z};
        else if(order.kind==='attack'){const t=squadsById.get(order.targetId),man=t?squadLead(w,t):w.actors.find(a=>a.id===order.targetId&&a.alive);if(man)to={x:man.x,z:man.z};}
        if(to)line([at(lead),flat.screen(v,to.x,to.z)],order.kind==='attack'?'#ef8f74':'#f1dfa2',{dash:[6,5]});
      }
      for(let i=volleys.length-1;i>=0;i--){const k=(now-volleys[i].start)/700;if(k>=1){volleys.splice(i,1);continue;}
        const a=volleys[i].from,b=volleys[i].to,h=Math.sin(Math.PI*k)*v.th*2.2,q=flat.screen(v,lerp(a.x,b.x,k),lerp(a.z,b.z,k)),q0=flat.screen(v,lerp(a.x,b.x,Math.max(0,k-.1)),lerp(a.z,b.z,Math.max(0,k-.1)));
        for(let j=-1;j<=1;j++)line([{x:q0.x+j*v.tw*.12,y:q0.y-v.th*1.2-Math.sin(Math.PI*Math.max(0,k-.1))*v.th*2.2},{x:q.x+j*v.tw*.12,y:q.y-v.th*1.2-h}],'#f5e4bc',{width:1.5});}
      // A threat: the ground he could strike within the next round, hatched in red.
      if(threat){const p=flat.screen(v,threat.x,threat.z),rx=threat.radius*unit*.7;c.save();c.beginPath();c.ellipse(p.x,p.y,rx,rx/2,0,0,Math.PI*2);c.clip();
        c.strokeStyle='#e0503c99';c.lineWidth=1.5;for(let k=-rx*2;k<rx*2;k+=10){c.beginPath();c.moveTo(p.x+k-rx,p.y-rx);c.lineTo(p.x+k+rx,p.y+rx);c.stroke();}c.restore();
        ellipse(p,rx,'#e0503c',{width:2});}
      // Intentions (hold U while paused): arrows to where each enemy goes or whom he strikes.
      for(const it of shownIntentions??[]){const a=flat.screen(v,it.from.x,it.from.z),b=flat.screen(v,it.to.x,it.to.z),col=it.strike?'#ef8f74':'#f1c27d';
        line([{x:a.x,y:a.y-v.th},{x:b.x,y:b.y-v.th}],col,{width:2.5});const ang=Math.atan2(b.y-a.y,b.x-a.x),h=10;
        line([{x:b.x-Math.cos(ang-.5)*h,y:b.y-v.th-Math.sin(ang-.5)*h},{x:b.x,y:b.y-v.th},{x:b.x-Math.cos(ang+.5)*h,y:b.y-v.th-Math.sin(ang+.5)*h}],col,{width:2.5});}
      // His locked target, his ranges, and missiles in flight.
      const target=hero?.lock?w.actors.find(a=>a.id===hero.lock&&a.alive):null;if(target)ellipse(at(target),v.tw*.4,'#ef8f74',{width:3});
      if(ranges&&hero?.alive){ellipse(at(hero),1.85*unit,'#f1d38a88');ellipse(at(hero),25*unit,'#9fd3d088',{dash:[6,6]});}
      for(const m of w.projectiles){const k=clamp((r-m.start)/Math.max(1,m.arrive-m.start),0,1),x=lerp(m.fromX,m.toX,k),z=lerp(m.fromZ,m.toZ,k),q=flat.screen(v,x,z),
        b=flat.screen(v,lerp(m.fromX,m.toX,Math.max(0,k-.08)),lerp(m.fromZ,m.toZ,Math.max(0,k-.08)));line([{x:b.x,y:b.y-v.th*1.2},{x:q.x,y:q.y-v.th*1.2}],'#f5e4bc',{width:2});}
      // The names, placed together, over everything else. A pinned name out of sight waits at the edge in a chip with
      // the way it lies; a name moved from its place keeps a faint line to it.
      const avoid=presenter.labelSpace?.boxes()??[];
      flat.reservedBoxes=avoid;
      const placed=layoutStageLabels(names,{width:v.w,height:v.h,obstacles:heroBody?[...avoid,...faces,heroBody]:[...avoid,...faces]});
      // What was placed, for the browser checks (presentation only).
      flat.labelBoxes=[...placed.values()].filter(r=>r.visible).map(({id,x,y,width,height,reason})=>({id,x,y,width,height,reason}));
      for(const n of names){
        const r=placed.get(n.id);if(!r?.visible)continue;const cx=r.x+r.width/2,top=r.y+n.tagH;c.font=n.font;c.textAlign='center';
        // A passing number, or a mark over a figure with no name: just its text, where it found room.
        if(n.kind==='float'){
          c.fillStyle=paper;c.fillRect(r.x,r.y,r.width,r.height);c.fillStyle=n.color;c.fillText(n.text,cx,top+3+n.size*.8);continue;
        }
        if(r.reason==='edge'){c.fillStyle='#29281deb';c.fillRect(r.x,r.y,r.width,r.height);c.strokeStyle='#ac9659';c.lineWidth=1;c.strokeRect(r.x+.5,r.y+.5,r.width-1,r.height-1);
          c.fillStyle='#e8d7a6';c.fillText(`${EDGE_ARROWS[r.edge]} ${n.text}`,cx,r.y+r.height/2+n.size*.35);}
        else{
          if(Math.hypot(n.x-cx,n.y-9-(r.y+r.height))>15)line([{x:cx,y:r.y+r.height},{x:n.x,y:n.y-9}],'#f6efdb66',{width:1});
          const heroLabel=n.id==='actor:'+w.controlled,unit=n.id.startsWith('squad:');
          c.fillStyle=heroLabel||n.badge?.chosen?'#392e18':n.badge&&!n.badge.mine?'#55221b':unit?'#0e3332':paper;
          c.beginPath();
          if(c.roundRect)c.roundRect(r.x,r.y,r.width,r.height,4);else c.rect(r.x,r.y,r.width,r.height);
          c.fill();
          if(heroLabel||display.highContrast||unit){
            c.strokeStyle=heroLabel||n.badge?.chosen?'#f9cd70':n.badge&&!n.badge.mine?'#ffa38c':unit?'#88d9d8':'white';c.lineWidth=1;c.stroke();
          }
          if(n.badge){
            c.fillStyle=c.strokeStyle=n.badge.mine?'#aeebe5':'#ffc8b7';
            paintStandard(c,n.badge.role,r.x+4,top+3,n.size);
            paintFacing(c,r.x+r.width-n.size*.5-4,top+3+n.size*.5,n.badge.dx,n.badge.dy,n.size);
          }
          c.font=n.font;c.textAlign='center';c.fillStyle=n.color;c.fillText(n.text,cx,top+3+n.size*.8);
        }
        if(n.tag){c.font=`800 ${n.tag.size}px system-ui`;c.textAlign='center';c.fillStyle=n.tag.color;c.fillText(n.tag.text,cx,top-1);}
      }
      for(const [id,f]of floating)if(now>f.until)floating.delete(id);
    }
  };
  return presenter;
}
// A squad's foremost standing man (the lowest slot), where its standard stands.
function squadLead(w,q){
  let lead=null;for(const id of q.members){const m=actorById(w,id);if(m&&m.alive&&!m.down&&!(m.hidden&&m.side==='enemy')&&(!lead||m.slot<lead.slot))lead=m;}
  return lead;
}
// How far an enemy has noticed the party (the 3D view's quarter-filled circle).
function noticeMark(w,a){
  if(a.side!=='enemy'||!a.alive||a.practice||a.squadId)return null;const n=Math.max(0,...[w.heroId,...w.party].map(id=>a.ai?.notice?.[id]??0));
  if(n>=100&&a.ai?.state!=='engage')return {text:'!',color:'#ef8f74'};if(n>0&&n<100)return {text:['◔','◑','◕'][Math.min(2,Math.floor(n/34))],color:n>=50?'#f1c27d':'#e6dfc8'};
  return null;
}
