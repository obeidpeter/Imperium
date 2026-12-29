import * as T from '../../vendor/three/three.module.js';
import {commandPauseIntel,computeFormationLine} from '../core/realtime/path-combat.js';
import {span} from '../core/realtime/navigation.js';
import {ITEMS} from '../data/items.js';

// Tactical Pause "Command Mode" presentation & 3D battlefield overlays:
// - Champion heavy-attack telegraph warning cones (crimson ground sector filling to contact)
// - Explorator Signal Smoke screens (translucent tactical fog disc + perimeter ring)
// - Tactical Pause queued routes & drag-to-orient formation line preview
// - High-contrast Command Pause HUD intel banner
// Pure presentation: reads world state only, never mutates simulation or RNG.

const TILE=2.5;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const worldPt=(world,p)=>({x:p.x-world.map.width*TILE/2,z:p.z-world.map.height*TILE/2});

export function commandPauseMarkup(intel,{paused=false}={}){
  if(!intel)return '';
  const danger=intel.telegraphs?.[0]??null;
  const bits=[];
  if(paused)bits.push('<strong class="rt-cmd-badge">COMMAND PAUSE</strong>');
  if(danger)bits.push(`<span class="rt-cmd-warn">⚠ ${esc(danger.name)} — brace or step clear</span>`);
  if(intel.riposteReady)bits.push('<span class="rt-cmd-riposte">⚔ Counter-riposte ready (+6 Attack, +2 dmg)</span>');
  if(paused&&intel.doctrine)bits.push(`<span class="rt-cmd-doc">Doctrine: ${esc(intel.doctrine)}</span>`);
  if(paused&&intel.routes?.length)bits.push(`<span class="rt-cmd-routes">${intel.routes.length} queued ${intel.routes.length===1?'route':'routes'}</span>`);
  // Keep combat readiness visible while running. A pause or a warning can
  // then use this same strip without pushing targets away from the pointer.
  if(intel.pathTech)bits.push(`<span class="rt-cmd-tech">${esc(intel.pathTech.name)}: ${intel.pathTechReady?'Ready':intel.pathTechReason==='RECOVERING'?'Recovering':'Unavailable'}</span>`);
  if(intel.reserveWeapon){const name=ITEMS[intel.reserveWeapon]?.name??intel.reserveWeapon;bits.push(`<span class="rt-cmd-swap">Reserve: ${esc(name)}</span>`);}
  return bits.length?`<div class="rt-cmd-strip">${bits.join('<span class="rt-cmd-sep" aria-hidden="true">·</span>')}</div>`:'';
}

export function createTacticalPauseOverlay(stage,{world:getWorld}={}){
  const group=new T.Group();group.name='tactical-pause-overlay';stage.overlay.add(group);
  const ground=(w,x,z)=>{const p=worldPt(w,{x,z});return new T.Vector3(p.x,stage.surfaceHeight(p.x,p.z),p.z);};
  const makeLine=(color,capacity,opacity=.88)=>{
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(new Float32Array(3*capacity),3));
    const mesh=new T.LineSegments(geo,new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false,forceSinglePass:true}));
    mesh.frustumCulled=false;mesh.renderOrder=6;mesh.visible=false;group.add(mesh);return mesh;
  };
  const drawPairs=(mesh,w,pairs,lift=.12)=>{
    const attr=mesh.geometry.attributes.position;let n=0;
    for(const [a,b]of pairs){
      const steps=Math.max(1,Math.min(12,Math.ceil(span(b.x-a.x,b.z-a.z)/1.8)));
      for(let i=0;i<steps&&n+2<=attr.count;i++){
        const p=ground(w,a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps),q=ground(w,a.x+(b.x-a.x)*(i+1)/steps,a.z+(b.z-a.z)*(i+1)/steps);
        attr.setXYZ(n++,p.x,p.y+lift,p.z);attr.setXYZ(n++,q.x,q.y+lift,q.z);
      }
    }
    mesh.geometry.setDrawRange(0,n);attr.needsUpdate=true;mesh.visible=n>0;
  };
  const routeLines=makeLine('#9fd3d0',1800,.82);
  const telegraphLines=makeLine('#ff6b57',1200,.94);
  const smokeLines=makeLine('#b8cbd4',960,.62);
  const formationLines=makeLine('#f3d48d',480,.95);
  let formationDrag=null;

  function arcPairs(cx,cz,fx,fz,radius,cosArc){
    const pairs=[],half=Math.acos(Math.max(-1,Math.min(1,cosArc))),base=Math.atan2(fz,fx),segs=16;
    const tip=a=>({x:cx+Math.cos(a)*radius,z:cz+Math.sin(a)*radius});
    const p0=tip(base-half),p1=tip(base+half);
    pairs.push([{x:cx,z:cz},p0],[{x:cx,z:cz},p1]);
    for(let i=0;i<segs;i++){const a0=base-half+(2*half*i)/segs,a1=base-half+(2*half*(i+1))/segs;pairs.push([tip(a0),tip(a1)]);}
    return pairs;
  }
  function circlePairs(cx,cz,radius,segs=28){
    const pairs=[];
    for(let i=0;i<segs;i++){
      const a=(i/segs)*Math.PI*2,b=((i+1)/segs)*Math.PI*2;
      pairs.push([{x:cx+Math.cos(a)*radius,z:cz+Math.sin(a)*radius},{x:cx+Math.cos(b)*radius,z:cz+Math.sin(b)*radius}]);
    }
    return pairs;
  }

  return {
    setFormationDrag(next){formationDrag=next?{...next}:null;stage.wake?.();},
    update({paused=false}={}){
      const w=getWorld();if(!w||w.kind!=='field'){routeLines.visible=telegraphLines.visible=smokeLines.visible=formationLines.visible=false;return;}
      const intel=commandPauseIntel(w);
      // 1. Champion heavy-attack telegraph warning cones (always visible, paused or live).
      const tPairs=[];
      for(const t of intel?.telegraphs??[]){
        tPairs.push(...arcPairs(t.x,t.z,t.fx,t.fz,t.radius,t.arc));
        const pct=Math.max(.15,Math.min(1,1-(t.remainingTicks/24)));
        tPairs.push(...arcPairs(t.x,t.z,t.fx,t.fz,t.radius*pct,t.arc));
      }
      drawPairs(telegraphLines,w,tPairs,.14);

      // 2. Active Explorator Signal Smoke screens.
      const sPairs=[];
      for(const c of intel?.smokeClouds??[]){
        sPairs.push(...circlePairs(c.x,c.z,c.radius,28));
        sPairs.push(...circlePairs(c.x,c.z,c.radius*.55,16));
      }
      drawPairs(smokeLines,w,sPairs,.16);

      // 3. Tactical Pause queued routes & facing ticks.
      if(paused&&intel?.routes?.length){
        const rPairs=[];
        for(const r of intel.routes){
          let prev=r.from;
          for(const pt of r.points){rPairs.push([prev,pt]);prev=pt;}
          if(r.points.length){
            const end=r.points.at(-1),dx=end.x-r.from.x,dz=end.z-r.from.z,d=span(dx,dz);
            if(d>.4){const ux=dx/d,uz=dz/d,h=.65;rPairs.push([end,{x:end.x-ux*h-uz*h*.5,z:end.z-uz*h+ux*h*.5}],[end,{x:end.x-ux*h+uz*h*.5,z:end.z-uz*h-ux*h*.5}]);}
          }
        }
        drawPairs(routeLines,w,rPairs,.11);
      }else routeLines.visible=false;

      // 4. Drag-to-orient formation line preview.
      if(formationDrag?.start&&formationDrag?.end){
        const slots=computeFormationLine(formationDrag.start,formationDrag.end,formationDrag.count??1),fPairs=[];
        fPairs.push([formationDrag.start,formationDrag.end]);
        for(const s of slots){
          fPairs.push([{x:s.x,z:s.z},{x:s.x+s.fx*1.4,z:s.z+s.fz*1.4}]);
          fPairs.push(...circlePairs(s.x,s.z,.42,10));
        }
        drawPairs(formationLines,w,fPairs,.15);
      }else formationLines.visible=false;
    },
    dispose(){
      for(const m of [routeLines,telegraphLines,smokeLines,formationLines]){m.removeFromParent();m.geometry.dispose();m.material.dispose();}
      group.removeFromParent();
    }
  };
}
