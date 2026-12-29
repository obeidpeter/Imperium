import * as T from '../../vendor/three/three.module.js';
import {tacticalShapes,countdown} from './tactical-geometry.js';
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
  const danger=intel.telegraphs?.[0]??null,smoke=intel.smokeClouds?.[0];
  const bits=[];
  if(paused)bits.push('<strong class="rt-cmd-badge">COMMAND PAUSE</strong>');
  if(danger)bits.push(`<span class="rt-cmd-warn">⚠ ${esc(danger.name)} · ${esc(danger.target)} · ${countdown(danger)} — brace or step clear</span>`);
  if(intel.volley)bits.push(`<span class="rt-cmd-warn">↗ ${esc(intel.volley.message)} See Mission details for cover or a feint.</span>`);
  if(smoke)bits.push(`<span class="rt-cmd-smoke">Signal smoke · ${countdown(smoke)}</span>`);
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
    if(!pairs.length){mesh.visible=false;return;}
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
  const formationLines=makeLine('#f3d48d',1900,.95);
  const blockedLines=makeLine('#ff654b',420,.98);
  let formationDrag=null;

  return {
    setFormationDrag(next){formationDrag=next?{...next}:null;stage.wake?.();},
    update({paused=false}={}){
      const w=getWorld();if(!w||w.kind!=='field'){routeLines.visible=telegraphLines.visible=smokeLines.visible=formationLines.visible=blockedLines.visible=false;return;}
      const shapes=tacticalShapes(w,{paused,formationDrag});
      drawPairs(telegraphLines,w,shapes.danger,.14);
      drawPairs(smokeLines,w,shapes.smoke,.16);
      drawPairs(routeLines,w,shapes.route,.11);
      drawPairs(formationLines,w,shapes.formation,.15);
      drawPairs(blockedLines,w,shapes.blocked,.18);
    },
    dispose(){
      for(const m of [routeLines,telegraphLines,smokeLines,formationLines,blockedLines]){m.removeFromParent();m.geometry.dispose();m.material.dispose();}
      group.removeFromParent();
    }
  };
}
