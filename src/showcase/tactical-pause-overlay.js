import * as T from '../../vendor/three/three.module.js';
import {tacticalShapes} from './tactical-geometry.js';
import {span} from '../core/realtime/navigation.js';
export {commandPauseMarkup} from '../ui/realtime-hud.js';

// Tactical Pause "Command Mode" presentation & 3D battlefield overlays:
// - Champion heavy-attack telegraph warning cones (crimson ground sector filling to contact)
// - Explorator Signal Smoke screens (translucent tactical fog disc + perimeter ring)
// - Tactical Pause queued routes & drag-to-orient formation line preview
// The command banner lives in realtime-hud.js so the 2D view can show it without Three.js.
// Pure presentation: reads world state only, never mutates simulation or RNG.

const TILE=2.5;
const worldPt=(world,p)=>({x:p.x-world.map.width*TILE/2,z:p.z-world.map.height*TILE/2});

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
