// Local only. The recorder takes numeric timings, scene ids and quality
// settings. It never keeps actors, commands, a player's name or a save.
import {TIER_FPS} from './performance-check.js';
export const SAMPLE_LIMITS=Object.freeze({visits:24,changes:64,frames:1200,steps:1200,moves:80,activity:192});
export const REPORT_KIND='imperium-play-performance';
// A command can borrow the next tick. Both presenters then draw the old
// position at alpha=0 until the clock has repaid that time. Conversely, a
// previous step may still be interpolating when the new order is issued.
export function movementSubmitted(start,actor,alpha){
  if(start.x===actor.x&&start.z===actor.z)return false;
  const x=actor.px??actor.x,z=actor.pz??actor.z;
  return x+(actor.x-x)*alpha!==start.x||z+(actor.z-z)*alpha!==start.z;
}
const round=x=>Number.isFinite(x)?Math.round(x*1000)/1000:null;
const bounded=(a,v,n)=>{a.push(v);if(a.length>n)a.shift();};
class Samples{
  constructor(size){
    this.data=new Float64Array(size);this.count=0;
  }
  add(n){
    if(Number.isFinite(n)&&n>=0)this.data[this.count++%this.data.length]=n;
  }
  report(){
    const list=this.data.slice(0,Math.min(this.count,this.data.length)).sort();
    const q=p=>round(list[Math.ceil(list.length*p)-1]);
    return {count:this.count,sampled:list.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)};
  }
}
const target=(n,limit)=>n===null?null:n<=limit;
export function assessPlay(row){
  const fps=TIER_FPS[row.tier]??60,frameLimit=1250/fps;
  // Idle camera work is measured separately by the diagnostic tour.
  const active=row.frame.count>=10&&row.step.count>=5&&!!(row.orders||row.contacts||row.movement.count);
  const frame=active?target(row.frame.p95,frameLimit):null;
  const step=active?target(row.step.p95,4):null;
  const input=row.movement.count?target(row.movement.p95,100):null;
  const stalls=row.longTasks===null||!active?null:target(row.longTasks.maxMs,100);
  const checks=[frame,step,input,stalls];
  return {active,fps,frameLimitMs:round(frameLimit),frame,step,input,stalls,
    meetsTarget:checks.includes(false)?false:checks.includes(null)?null:true};
}
function segment(identity,start){
  const samples={};
  for(const [k,size] of Object.entries({frame:'frames',render:'frames',hud:'frames',step:'steps',movement:'moves'})){
    samples[k]=new Samples(SAMPLE_LIMITS[size]);
  }
  return {identity,start,end:start,windows:[],samples,orders:0,contacts:0,discarded:0,paused:0,taskCount:0,maxTask:0,heap:null,
    activeMs:0,shadows:0,resources:{calls:0,triangles:0,geometries:0,textures:0}};
}
export function createPlayRecorder({build,Observer=globalThis.PerformanceObserver,clock=()=>performance.now(),
  usedHeap=()=>globalThis.performance?.memory?.usedJSHeapSize}={}){
  let visits=[],changes=[],current=null,priorFrame=null,observer=null,firstScene=null,firstField=null,firstCommand=null;
  let transitionAt=0,sequence=0,id=null,sampleAt=-Infinity,lastShadows=null,accepting=false;
  const inspectTasks=entries=>{
    for(const task of entries)for(let i=visits.length-1;i>=0;i--){
      const r=visits[i];
      if(r.start>task.startTime)continue;
      if(r.windows.some(([a,b])=>task.startTime>=a&&task.startTime<b)){
        r.taskCount++;r.maxTask=Math.max(r.maxTask,task.duration);
      }
      break;
    }
  };
  try{
    if(Observer?.supportedEntryTypes?.includes('longtask')){
      observer=new Observer(list=>inspectTasks(list.getEntries()));
      observer.observe({type:'longtask'});
    }
  }catch{observer=null;}
  function interrupt(){
    if(current&&accepting)current.windows.at(-1)[1]=clock();
    accepting=false;priorFrame=null;
  }
  function begin(scene,kind){
    interrupt();id={scene,kind};current=null;transitionAt=clock();sequence++;lastShadows=null;sampleAt=-Infinity;
  }
  function frame({tier,camera,view,width,height,active,cost,resources,controllable=true}){
    if(!id)return;
    const now=clock();
    if(!current||current.identity.camera!==camera||current.identity.tier!==tier||
       current.identity.width!==width||current.identity.height!==height||current.identity.view!==view){
      interrupt();
      const identity={...id,sequence,tier,camera,view,width,height};
      current=segment(identity,now);current.entryMs=round(now-transitionAt);
      bounded(visits,current,SAMPLE_LIMITS.visits);sampleAt=-Infinity;lastShadows=null;
    }
    const row=current;
    row.end=now;
    if(controllable){
      firstScene??=now;
      if(id.kind==='field')firstField??=now;
    }
    if(now>=sampleAt){
      const heap=usedHeap();
      if(Number.isFinite(heap))row.heap=Math.max(row.heap??0,heap);
      const stats=resources?.();
      if(stats){
        for(const k in row.resources)if(Number.isFinite(stats[k]))row.resources[k]=Math.max(row.resources[k],stats[k]);
        if(Number.isFinite(stats.shadows)){
          if(lastShadows!==null)row.shadows+=Math.max(0,stats.shadows-lastShadows);
          lastShadows=stats.shadows;
        }
      }
      sampleAt=now+1000;
    }
    if(!active){row.paused++;interrupt();return;}
    if(!accepting){
      bounded(row.windows,[now,now],SAMPLE_LIMITS.activity);accepting=true;
    }
    row.windows.at(-1)[1]=now;
    if(priorFrame!==null){
      row.samples.frame.add(now-priorFrame);row.activeMs+=now-priorFrame;
    }
    priorFrame=now;row.samples.render.add(cost);
  }
  function step(ms,events){
    if(!current||!accepting)return;
    current.samples.step.add(ms);
    for(const e of events??[])if(['hit','miss','block','exchange'].includes(e.kind))current.contacts++;
  }
  function order(){
    if(!current)return;
    if(id.kind==='field')firstCommand??=clock();
    current.orders++;
  }
  function movement(ms){
    if(accepting)current.samples.movement.add(ms);
  }
  function quality(from,to,reason){
    bounded(changes,{atMs:round(clock()),scene:id?.scene??null,from,to,reason},SAMPLE_LIMITS.changes);
  }
  function report(){
    if(observer)inspectTasks(observer.takeRecords?.()??[]);
    return {tool:REPORT_KIND,format:1,build:{...build},limits:SAMPLE_LIMITS,units:'ms',longTaskSupport:!!observer,
      fromNavigation:{sceneReady:round(firstScene),fieldReady:round(firstField),firstFieldOrder:round(firstCommand)},
      method:'From navigation includes player reading and menu time. Entry begins at field attachment. Active frame intervals end at draw submission. Movement ends at submission of the first changed interpolated position of the controlled actor. No GPU presentation feedback. Pauses, panels and hidden tabs excluded. Thresholds require active input or combat. Null means unmeasured.',
      changes:changes.map(c=>({...c})),visits:visits.map(r=>{
        const raw={...r.identity,entryMs:r.entryMs,durationMs:round(r.end-r.start),activeMs:round(r.activeMs),orders:r.orders,contacts:r.contacts,
          interruptedMoves:r.discarded,pausedFrames:r.paused,peakJSHeapBytes:r.heap,peakResources:{...r.resources},shadowUpdates:r.shadows,
          longTasks:observer?{count:r.taskCount,maxMs:round(r.maxTask)}:null};
        for(const [name,list] of Object.entries(r.samples))raw[name]=list.report();
        return {...raw,target:assessPlay(raw)};
      })};
  }
  return {begin,frame,order,step,interrupt,movement,quality,report,
    hud:cost=>{if(accepting)current.samples.hud.add(cost);},
    discard:()=>{if(current)current.discarded++;},
    end(){interrupt();id=null;current=null;},
    clear(){
      visits=[];changes=[];firstScene=null;firstField=null;firstCommand=null;sequence=0;
      if(id)begin(id.scene,id.kind);
    },
    dispose(){interrupt();observer?.disconnect();observer=null;}};
}
