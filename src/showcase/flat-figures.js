// Cut-paper profiles. The same role marks are cut into friendly shields, the
// company card and the pennant. All measurements are in a 40-unit figure.
import {paintStandard} from '../ui/standards.js';
import {ITEMS} from '../data/realtime-rules.js';
import {BLOC_STYLE} from '../ui/bloc-style.js';

const ink='#211e1a',rim='#f7d78e',bronze='#b78541',iron='#87969b',linen='#e8dabc';
const factions={
  roman:['#8e2e24','#c15432','#283a42'],
  persian:['#2e455e','#37a194','#83563d'],
  palmyrene:['#1e5159','#d88e36','#633825'],
  gothic:['#534236','#bd8b4d','#3a4443'],
  goth:['#534236','#bd8b4d','#3a4443']
};
const point=(c,x,y,r,fill,ry=r)=>{
  c.beginPath();c.ellipse(x,y,r,ry,0,0,Math.PI*2);c.fillStyle=fill;c.fill();
};
function stroke(c,color,width,...points){
  c.beginPath();c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
  c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
function shape(c,fill,...p){
  c.beginPath();c.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.closePath();
  c.fillStyle=fill;c.fill();c.strokeStyle=ink;c.lineWidth=.85;c.stroke();
}
export function flatRole(a,q){
  if(a.civic)return 'civic';
  if(a.mounted||['heavy','cavalry'].includes(q?.role??a.role))return 'cavalry';
  if(a.escort||a.side==='neutral')return 'civilian';
  if(q?.role)return q.role;
  if(a.officer||a.role==='champion'||a.id==='hero')return 'commander';
  if(a.kit?.includes('bow'))return 'archer';
  return a.role==='companion'?'guard':a.role;
}
function horse(c,gait,dark,cloth){
  const coat=dark?'#7a4f39':'#bd885a';
  for(const end of [-1,1])for(const side of [-1,1]){
    const x=end*10+side*1.7,knee=x+end*1.8+gait*side,hoof=x+side*(1.9+gait*1.3);
    stroke(c,ink,3.4,x,-11,knee,-5,hoof,-1,hoof+2,-.7);
    stroke(c,side<0?'#59402d':coat,1.8,x,-11,knee,-5,hoof,-2);
  }
  shape(c,ink,-12,-17,-17,-14,-20,-4,-14,-10);
  shape(c,coat,-14,-14,-11,-18,8,-17,12,-25,16,-27,17,-30,18,-25,23,-21,22,-18,16,-20,13,-10,8,-8,-7,-9,-13,-10);
  stroke(c,ink,2,7,-17,11,-25,15,-27);
  stroke(c,'#d8b989',1,18,-25,17,-21,10,-18,3,-20);
  point(c,18,-23,.75,ink);shape(c,cloth,-8,-18,5,-18,4,-10,-8,-11);
  stroke(c,rim,1,-7,-12,3,-11);
}
export function paintAid(c,x,y,size){
  c.save();c.translate(x,y);c.scale(size/12,size/12);
  point(c,0,0,6.5,'#092627');point(c,0,0,5.5,'#c3fff0');point(c,0,0,4.7,'#164c48');
  // An ivory cross on a cool round field remains legible over cloth and water.
  stroke(c,'#fcf3cd',2.2,0,-3.3,0,3.3);stroke(c,'#fcf3cd',2.2,-3.3,0,3.3,0);c.restore();
}
function shield(c,role,cloth,round,press,detail){
  c.save();c.translate(-3.6+press,-18+press*.24);c.rotate(-.09-.1*press);
  if(round){
    point(c,0,0,9,ink,9.8);point(c,0,0,8.2,rim,9);point(c,0,0,7.4,cloth,8.3);
  }else{
    shape(c,bronze,-7,-9,-3,-10,4,-10,7,-9,7,8,3,10,-5,9,-7,8);
    c.fillStyle=cloth;c.fillRect(-5.7,-8.6,11.4,16.5);
    stroke(c,rim,.85,-5,-7,-5,6);
  }
  if(detail){c.strokeStyle=rim;paintStandard(c,role,-5.7,-6,11.5);}
  else stroke(c,rim,1.5,-4,-5,0,0,4,-5);
  point(c,0,0,2.3,ink);point(c,.3,-.3,1.65,iron);point(c,.75,-1,.64,'#f3fbf5');c.restore();
}
// Reuse the still ink layer on a single battlefield. The animated
// silhouettes and all rings, marks and feedback are drawn independently.
// Allow about 8 MiB of backing pixels, including high-density displays.
export function figureCache(create=()=>globalThis.document?.createElement?.('canvas'),budget=2_000_000){
  const images=new Map();
  let used=0;
  return {
    clear(){images.clear();used=0;},
    draw(c,key,scale,facing,p,paint,pixelRatio){
      if(!c.drawImage)return false;
      // Snap the source density up to avoid rerasterising at every zoom.
      const ratio=Math.max(1,Math.ceil(scale*(pixelRatio||c.getTransform?.()?.a||1)*1.25));
      const width=64*ratio,height=68*ratio,pixels=width*height;
      if(pixels>budget/8)return false;
      const id=ratio+'|'+key;
      let source=images.get(id);
      if(!source){
        source=create();
        if(!source)return false;
        source.width=width;source.height=height;
        const brush=source.getContext('2d');
        if(!brush)return false;
        brush.scale(ratio,ratio);
        paint(brush);
        while(used+pixels>budget){
          const [old,img]=images.entries().next().value;
          used-=img.width*img.height;images.delete(old);
        }
        used+=pixels;images.set(id,source);
      }
      if(facing===1)c.drawImage(source,p.x-32*scale,p.y-60*scale,64*scale,68*scale);
      else{
        c.save();c.translate(p.x,p.y);c.scale(facing*scale,scale);
        c.drawImage(source,-32,-60,64,68);c.restore();
      }
      return true;
    }
  };
}
export function paintFieldFigure(c,a,q,p,v,{tick=0,chapter=1,appearance=null,reduced=false,distant=false,response=null,cache=null,stride=null}={}){
  const role=flatRole(a,q),mounted=role==='cavalry',gown=role==='civic'||role==='civilian',hero=a.id==='hero';
  const tint=factions[a.faction]??factions.roman,hostile=a.side==='enemy',east=['persian','palmyrene'].includes(a.faction);
  const cloth=hero&&chapter>=11?'#6a345f':hero?['#a53324','#49695b','#906138','#415b6c'][appearance?.cloak??0]??'#a53324':tint[0];
  const accent=a.civic?BLOC_STYLE[a.civic.bloc]?.color??'#844437':hostile?'#e49a64':'#88dace';
  const kit=a.kit??[];
  const stature=a.squadId?(distant?.67:.78):mounted?1.07:1,scale=Math.max(.32,stature*v.th*2.59/40);
  const facing=response?.facing||((a.fx??1)-(a.fz??0)<0?-1:1);
  const moving=a.moving&&!reduced,step=stride??(moving?Math.sin((a.walked??0)*4.6)*2.25:0);
  const pose=a.action,brace=a.braceUntil>tick||q?.braced;
  const impact=!reduced&&tick>=a.lastHitTick&&a.lastHitTick>=0?Math.max(0,1-(tick-a.lastHitTick)/5):0;
  const strike=!reduced&&pose&&['attack','strike','swing'].includes(pose.kind)?Math.sin(Math.PI*Math.min(1,Math.max(0,(tick-pose.start)/Math.max(1,pose.end-pose.start)))):0;
  // Share step poses for distant ranks and small squad figures. In the
  // latter case the stride parameter rounds by at most 0.37 backing
  // pixels. Keep close-ups, individual movement and reactions continuous.
  const marching=moving&&!!a.squadId&&(distant||scale*(v.pixelRatio||1)<=1.45);
  if(cache&&!hero&&(!moving||marching)&&!impact&&!strike&&!response&&a.alive&&!a.down&&!a.carriedBy){
    const phase=marching?Math.round(step*2)/2:0;
    const key=[phase,role,a.faction,hostile,accent,a.civic?.role,!!(a.officer||a.role==='champion'),
      a.veteranId==='sabinus',chapter>=10,!!a.drawn,!!brace,distant,!!q,...kit].join('|');
    if(cache.draw(c,key,scale,facing,p,brush=>{
      paintFieldFigure(brush,{...a,fx:1,fz:0},q,{x:32,y:60},{th:40/(2.59*stature)},
        {tick,chapter,reduced:!marching,distant,stride:phase});
    },v.pixelRatio))return;
  }
  const bow=role==='archer'||kit.includes('bow'),tool=role==='engineer',spear=mounted||role==='infantry'||role==='guard'||kit.includes('spear');
  const helm=!!q&&role!=='archer'||kit.some(k=>/helm|galea/.test(k)),shields=kit.some(k=>ITEMS[k]?.shield);
  c.save();c.translate(p.x,p.y);c.scale(facing*scale,scale);c.lineJoin='round';c.lineCap='round';
  point(c,0,0,mounted?18:10,'#100e0c56',3.4);
  const skin=east?'#b97a52':'#d39667';
  if(!a.alive||a.down||a.carriedBy){
    const alive=a.alive,lift=alive?3+(reduced?0:Math.sin(tick*.14)*.55):0;
    stroke(c,ink,4,13,-1,4,-3,-2,-2);stroke(c,'#5d4534',2.3,12,-1,4,-3,-3,-2);
    shape(c,alive?cloth:'#57504a',-8,-7-lift,2,-5,5,-1,-8,-1);
    point(c,-10,-5.2-lift,4.3,ink);point(c,-9.4,-5.2-lift,3.2,alive?skin:'#987f67');
    if(alive)stroke(c,linen,2,-8,-6-lift,-1,-3,-7,0);
    else stroke(c,'#988560',1,-14,-2,11,-5);
    c.restore();return;
  }
  if(mounted)horse(c,step,hostile,cloth);
  const saddle=mounted?-6:0,foot=mounted?-8:0;
  c.translate(0,saddle);c.rotate(impact*-.11);
  if(!gown){
    for(const side of [-1,1]){
      const x=side*(3.2+step),ankle=foot-(moving?Math.max(0,side*step):0)-1;
      stroke(c,ink,4.6,side*2,-13,x,-7,x,ankle,x+2,ankle);
      stroke(c,side>0?'#ad8059':'#714a37',2.5,side*2,-12,x,-7,x,ankle-1.6);
    }
    if(hero||a.officer||a.role==='champion')shape(c,cloth,-4,-30,-8,-26,-11-step,-10,-3,-12);
  }
  c.translate(brace?1:0,(moving?Math.abs(step)*.33:0)+(brace?2:0)+impact);
  const senior=hero&&chapter>=4||a.officer||a.role==='champion',armour=kit.some(k=>/hamata|squamata|scale|mail/.test(k));
  shape(c,gown?linen:cloth,-6,-28,0,-31,6,-27,7,-17,8,gown?-2:-11,-7,gown?-2:-11,-5,-21);
  if(gown){
    shape(c,'#fcf0cf',-6,-28,5,-27,6,-22,-6,-14);
    stroke(c,accent,a.civic?.role==='magistrate'?3:2,5,-26,-5,-17,-5,-4);
    stroke(c,'#aa9373',1,3,-16,1,-4);
    if(response){
      const {weight:k,motion}=response,deny=motion==='dissent';
      const hand=deny?-4:9+k*5,y=-20-k*(motion==='speak'?16:9);
      stroke(c,ink,4.8,5,-25,7,-20,hand,y);stroke(c,linen,3,5,-25,7,-20,hand,y);
      point(c,hand,y,2.4,ink);point(c,hand,y,1.7,skin);
      if(motion==='assent')c.translate(k*1.1,k*2);else if(deny)c.translate(-k*2,0);
    }
  }else{
    shape(c,armour?iron:tint[2],-6,-27,6,-27,5,-17,-5,-17);
    stroke(c,armour?'#d4dde2':bronze,1.1,-5,-26,4,-25);
    stroke(c,bronze,2,-5,-16,5,-16);
    if(senior)stroke(c,rim,1.4,-5,-25,5,-19);
    if(!distant)for(let x=-4;x<=4;x+=2)stroke(c,'#dab473',.65,x,-15,x,-12);
  }
  // The light edge falls on cheek and brow so overlapping ranks keep their heads.
  point(c,0,-33,5.7,ink,6.25);point(c,.8,-32,4.45,skin,5.1);point(c,2,-33.4,2.8,'#f4c18d',2.6);
  point(c,3,-33,.72,ink);stroke(c,ink,.75,2,-30.5,4,-30.5);
  if(hero&&appearance?.beard||a.veteranId==='sabinus')stroke(c,chapter>=10?'#746454':ink,1.8,-2,-31,0,-28,3,-28);
  if(helm){
    shape(c,east?bronze:iron,-6,-34,-5,-38,0,east?-43:-40,4,-38,6,-34);
    stroke(c,rim,1.15,-5.3,-35,5.4,-35);stroke(c,iron,2.3,-3.6,-34,-3.1,-29);
    if(senior)shape(c,hero&&chapter>=11?'#784174':'#b73723',-8,-40,-9,-44,2,-45,7,-42,5,-39,0,-41);
  }else if(east)stroke(c,linen,3.6,-4,-36,1,-37.5,4,-36);
  else if(!(hero&&appearance?.hair===2))stroke(c,hero&&chapter>=11?'#927664':'#3e2d22',3,-4,-34,-1,-37,3,-36);
  if(!gown){
    const x=8+strike*5,base=brace?9:3;
    stroke(c,ink,4,4,-25,x,-20);stroke(c,skin,2.4,4,-25,x,-20);
    if(bow){
      stroke(c,ink,2,x,-32,x+6,-26,x+7,-19,x+5,-12,x,-8);
      stroke(c,rim,1.1,x,-32,x+6,-26,x+7,-19,x+5,-12,x,-8);
      stroke(c,linen,.75,x,-32,x-2,-20,x,-8);stroke(c,ink,1,x-4,-20,x+10,-20);
      shape(c,iron,x+9,-22,x+13,-20,x+9,-18);
    }else if(tool){
      stroke(c,ink,2.2,6,-11,11,-34);shape(c,iron,6,-35,15,-34,16,-30,11,-32,5,-31);
    }else if(spear){
      const top=base+8+strike*7,tip=brace?-29:-41;
      stroke(c,ink,2.1,6,-4,top,tip);stroke(c,'#cc9665',.9,6,-4,top,tip);
      shape(c,'#e2e8e9',top-1.8,tip,top+1,tip-6,top+2,tip+1);
    }else if(a.drawn){
      stroke(c,ink,3,x,-17,x+6,-32+strike*13);stroke(c,'#ecf4ed',1.65,x,-17,x+6,-32+strike*13);stroke(c,bronze,2,x-2,-20,x+3,-19);
    }
    if(shields&&!bow)shield(c,role,hostile&&a.faction!=='roman'?tint[2]:cloth,kit.includes('parma')||east,(brace?2:0)-impact*1.7,!distant);
  }
  c.restore();
}
