import {SOUND_FILES,VOICE_LINES,foleyFor,soundscapeFor,audioDirection} from './soundscape-data.js';
import {ENVIRONMENT_SOUND_KINDS,ENVIRONMENT_BUFFER_LIMIT,environmentSoundSamples,environmentSoundFrequency} from './environment-sound.js';
import {adaptiveScoreSamples} from './adaptive-score.js';
import {regionalMotifSamples} from './regional-audio.js';

const level=(value,fallback=.5)=>Number.isFinite(Number(value))?Math.min(1,Math.max(0,Number(value))):fallback;
const MAX_DECODED_BYTES=24*1024*1024,MAX_EFFECTS=8;
export const foleyGain=(id,peak)=>Number.isFinite(peak)&&peak>0?Math.min(40,(id==='foley-step'?.4:.8)/peak):0;
function foleyPlayback(buffer,id){
  let peak=0;for(let channel=0;channel<buffer.numberOfChannels;channel++){const samples=buffer.getChannelData(channel);for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));}
  const threshold=Math.min(.012,peak*.08);let first=buffer.length;
  for(let channel=0;channel<buffer.numberOfChannels;channel++){const samples=buffer.getChannelData(channel);for(let i=0;i<Math.min(samples.length,buffer.sampleRate*.55);i++)if(Math.abs(samples[i])>threshold){first=Math.min(first,i);break;}}
  return {normalization:foleyGain(id,peak),start:first<Math.min(buffer.length,buffer.sampleRate*.55)?Math.max(0,(first-128)/buffer.sampleRate):0};
}

/** A gesture-unlocked, bounded local mixer. Audio never owns campaign state. */
export function createSoundscape({AudioContext:Context=globalThis.AudioContext??globalThis.webkitAudioContext,fetch:fetchFile=globalThis.fetch,document:page=globalThis.document,onCaption=()=>{},onUnavailable=()=>{},now=()=>globalThis.performance?.now()??Date.now()}={}){
  let context=null,master=null,disposed=false,unlocked=false,generation=0,powerGeneration=0,voice=null,voiceRequest=0,bytes=0,stamp=0,decodeTail=Promise.resolve();
  let settings={audio:false,audioVolume:.5,music:false,ambience:false,voices:false,soundtrackVolume:.45},scene={music:null,ambience:null},sceneKey=null,direction=audioDirection(null);
  const cache=new Map(),pending=new Map(),loops=new Map(),retiring=new Map(),effects=new Set(),live=new Set(),requests=new Set(),failures=new Map();
  const environmental=new Map();let enclosed=false,cueSequence=0;
  let adaptive=null,scoreBuffer=null,scoreBytes=0,scoreKey='',liveBattle=false,currentChapter=1,currentKind='field';
  const active=()=>!disposed&&!page?.hidden&&unlocked&&context?.state==='running';
  const enabled=()=>[settings.audio,settings.music,settings.ambience,settings.voices].some(Boolean);
  function gain(node,value,seconds=.3){const p=node.gain,t=context.currentTime;p.cancelScheduledValues(t);p.setValueAtTime(p.value,t);p.linearRampToValueAtTime(value,t+seconds);}
  function stopNode(entry,fade=0){if(!entry)return;const fading=fade&&active();try{if(fading){gain(entry.gain,0,fade);entry.source.stop(context.currentTime+fade+.02);}else entry.source.stop();}catch{}if(!fading)entry.cleanup();}
  function make(buffer,{id,volume=1,pan=0,loop=false,start=0,frequency,playbackRate=1}={}){
    const source=context.createBufferSource(),g=context.createGain(),p=context.createStereoPanner?.(),filter=loop||frequency?context.createBiquadFilter?.():null;
    source.buffer=buffer;source.loop=loop;if(source.playbackRate)source.playbackRate.value=playbackRate;g.gain.value=volume;source.connect(g);
    if(filter){filter.type='lowpass';filter.Q.value=.45;filter.frequency.value=frequency??12000;g.connect(filter);}
    const output=filter??g;
    if(p){p.pan.value=level((pan+1)/2)*2-1;output.connect(p);p.connect(master);}else output.connect(master);
    const entry={id,source,gain:g,pan:p,filter};let ended=false;entry.cleanup=()=>{if(ended)return;ended=true;source.disconnect();g.disconnect();filter?.disconnect();p?.disconnect();effects.delete(entry);live.delete(entry);for(const [key,item]of retiring)if(item===entry)retiring.delete(key);};
    source.onended=entry.cleanup;live.add(entry);try{source.start(0,start);return entry;}catch{entry.cleanup();return null;}
  }
  function evict(required){
    const protectedIds=new Set([...live].map(item=>item.id));
    for(const [id,item]of [...cache].sort((a,b)=>a[1].used-b[1].used)){
      if(bytes+scoreBytes+required<=MAX_DECODED_BYTES)break;if(protectedIds.has(id))continue;cache.delete(id);bytes-=item.bytes;
    }
    // A crossfade is optional. End an old tail before rejecting the incoming
    // scene when both decoded music recordings would exceed the PCM budget.
    for(const entry of [...retiring.values()]){
      if(bytes+scoreBytes+required<=MAX_DECODED_BYTES)break;stopNode(entry);
      const item=cache.get(entry.id);if(item&&![...live].some(node=>node.id===entry.id)){cache.delete(entry.id);bytes-=item.bytes;}
    }
  }
  async function buffer(id){
    if(cache.has(id)){const item=cache.get(id);item.used=++stamp;return item.buffer;}
    if(pending.has(id))return pending.get(id);
    if((failures.get(id)?.retryAt??0)>now())return null;
    if(!SOUND_FILES[id]||!context||disposed)return null;
    const controller=typeof AbortController==='function'?new AbortController():null;if(controller)requests.add(controller);
    const request=(async()=>{try{
      const response=await fetchFile(SOUND_FILES[id],controller?{signal:controller.signal}:undefined);if(!response.ok)throw new Error('Unavailable recording');
      const data=await response.arrayBuffer();if(data.byteLength>4*1024*1024)throw new Error('Recording too large');
      // Decode one recording at a time. Concurrent scene/voice requests share
      // pending work and cannot allocate a whole campaign of PCM simultaneously.
      const task=decodeTail.then(()=>disposed?null:context.decodeAudioData(data));decodeTail=task.catch(()=>null);
      const decoded=await task;if(!decoded)return null;const size=decoded.length*decoded.numberOfChannels*4;
      if(disposed)return null;if(!Number.isFinite(size)||size<=0||size>MAX_DECODED_BYTES)throw new Error('Decoded recording too large');evict(size);if(bytes+scoreBytes+size>MAX_DECODED_BYTES)return null;
      cache.set(id,{buffer:decoded,bytes:size,used:++stamp,...(id.startsWith('foley-')?foleyPlayback(decoded,id):{})});bytes+=size;failures.delete(id);return decoded;
    }catch{if(!disposed){const attempts=(failures.get(id)?.attempts??0)+1;failures.set(id,{attempts,retryAt:now()+Math.min(60000,1000*2**Math.min(6,attempts))});onUnavailable(id);}return null;}finally{pending.delete(id);if(controller)requests.delete(controller);}})();pending.set(id,request);return request;
  }
  const channelLevel=key=>level(settings[key+'Volume']??settings.soundtrackVolume,.45);
  const speechGain=()=>channelLevel('voice')*.95;
  const ambientGain=()=>channelLevel('ambience')*(voice?.48:1);
  function retuneBeds(seconds){
    for(const [channel,{entry}] of loops)mixLoop(channel,entry,seconds);
  }
  function musicVolume(){return settings.soundtrackVolume*.32*direction.musicGain*(voice?.35:1);}
  function parameter(param,value,seconds){if(!param)return;const t=context.currentTime;param.cancelScheduledValues(t);param.setValueAtTime(param.value,t);param.linearRampToValueAtTime(value,t+seconds);}
  function mixLoop(channel,entry,seconds=direction.transitionSeconds){
    const volume=channel==='music'?musicVolume():ambientGain()*.52*direction.ambienceGain*(enclosed?.62:1);
    const cutoff=channel==='music'?direction.musicHz:direction.ambienceHz*(enclosed?.48:1),pan=channel==='music'||enclosed?0:direction.ambiencePan,key=[volume,cutoff,pan].join('|');
    // Ordinary UI renders must not continuously restart an unfinished fade.
    if(entry.mixKey===key)return;entry.mixKey=key;
    gain(entry.gain,volume,seconds);parameter(entry.filter?.frequency,cutoff,seconds);parameter(entry.pan?.pan,pan,seconds);
  }
  function stopVoice(retune=true){voiceRequest++;if(voice)stopNode(voice);voice=null;onCaption(null);retuneBeds(.3);if(retune)syncAdaptive();}
  function stopEffects(){for(const item of [...effects])stopNode(item);effects.clear();}
  function stopAll(){generation++;powerGeneration++;stopVoice(false);for(const item of [...live])stopNode(item);adaptive=null;loops.clear();retiring.clear();effects.clear();}
  async function syncLoop(channel,id){
    const current=loops.get(channel),enabled=settings[channel]&&id&&active();
    if(current?.id===id&&enabled){mixLoop(channel,current.entry);return;}
    if(!enabled){stopNode(retiring.get(channel));retiring.delete(channel);if(current){stopNode(current.entry);loops.delete(channel);}return;}
    if(current){stopNode(retiring.get(channel));retiring.set(channel,current.entry);stopNode(current.entry,.45);loops.delete(channel);}
    if(!enabled)return;const token=generation,decoded=await buffer(id);
    if(!decoded||token!==generation||!active()||!settings[channel]||scene[channel]!==id||loops.has(channel))return;
    const entry=make(decoded,{id,volume:0,loop:true});if(!entry)return;loops.set(channel,{id,entry});mixLoop(channel,entry,.8);
  }
  function syncAdaptive(){
    const wanted=active()&&settings.music&&liveBattle&&['engaged','urgent'].includes(direction.mood);
    if(!wanted){if(adaptive){stopNode(adaptive);adaptive=null;}return;}
    const nextKey=`${currentChapter}:${currentKind}:${direction.mood}`;
    if(!scoreBuffer||scoreKey!==nextKey){
      const recipe=regionalMotifSamples(currentChapter,direction.mood,{kind:currentKind})??adaptiveScoreSamples(direction.mood);
      if(!recipe)return;
      const size=recipe.samples.byteLength;evict(size);if(bytes+size>MAX_DECODED_BYTES||!context.createBuffer)return;
      if(adaptive){stopNode(adaptive);adaptive=null;}
      scoreBuffer=context.createBuffer(1,recipe.samples.length,recipe.sampleRate);scoreBuffer.getChannelData(0).set(recipe.samples);scoreBytes=size;scoreKey=nextKey;
    }
    if(!adaptive)adaptive=make(scoreBuffer,{id:'adaptive-pulse',volume:0,loop:true,frequency:1400});
    if(adaptive){const volume=settings.soundtrackVolume*(direction.mood==='urgent'?.12:.055)*(voice?.25:1);
      if(adaptive.mixKey!==volume){adaptive.mixKey=volume;gain(adaptive.gain,volume,direction.transitionSeconds);}}
  }
  function sync(){if(!active())return;void syncLoop('music',scene.music);void syncLoop('ambience',scene.ambience);syncAdaptive();if(settings.audio)for(const id of ['foley-step','foley-shield','foley-impact'])void buffer(id);}
  function configure(next={}){
    if(disposed)return;
    const previous=settings;settings={...settings,...next,audioVolume:level(next.audioVolume??settings.audioVolume),soundtrackVolume:level(next.soundtrackVolume??settings.soundtrackVolume,.45)};
    if((!settings.voices||!speechGain())&&previous.voices)stopVoice();if(!settings.audio)for(const item of [...effects])if(!item.id.startsWith('environment-'))stopNode(item);
    if(!settings.ambience)for(const item of [...effects])if(item.id.startsWith('environment-'))stopNode(item);
    if(voice)gain(voice.gain,speechGain(),.1);
    if(!enabled()){stopAll();void context?.suspend().catch(()=>{});}else sync();
  }
  async function unlock(){
    if(disposed||!Context||page?.hidden||!enabled())return false;
    const token=powerGeneration;
    try{if(!context){context=new Context();master=context.createGain();master.gain.value=.8;const limiter=context.createDynamicsCompressor();limiter.threshold.value=-12;limiter.knee.value=15;limiter.ratio.value=8;master.connect(limiter);limiter.connect(context.destination);}
      await context.resume();if(disposed||page?.hidden||!enabled()||token!==powerGeneration){if(!disposed&&(page?.hidden||!enabled()))void context.suspend().catch(()=>{});return false;}unlocked=true;sync();return true;
    }catch{return false;}
  }
  function update(state,screen,world=null){
    if(disposed)return;liveBattle=world?.kind==='field'&&state?.phase==='encounter';
    currentChapter=state?.chapter??world?.chapter??1;currentKind=world?.kind??(state?.encounter?.kind==='contest'?'chamber':'field');
    direction=audioDirection(state,screen,world);
    const next=soundscapeFor(state,screen),key=[screen??'game',state?.chapter,state?.phase,state?.encounterIndex,state?.encounter?.id].join('|');
    if(direction.ambienceOverride)next.ambience=direction.ambienceOverride;
    if(key!==sceneKey){stopVoice();sceneKey=key;}if(next.music!==scene.music||next.ambience!==scene.ambience){generation++;scene=next;}sync();
  }
  // A missing output device can leave AudioContext.resume() pending forever.
  // Let the existing printed-line fallback take over, and never play the
  // timed-out line later if the user plugs in headphones. Decoding may
  // continue to populate the bounded cache for a deliberate second attempt.
  async function speak(id){
    if(!Object.hasOwn(VOICE_LINES,id)||!settings.voices||!speechGain())return false;stopVoice();const request=++voiceRequest;
    let timer;
    const ready=async()=>{
      if(!await unlock()||request!==voiceRequest||!active())return null;
      return buffer('voice-'+id);
    };
    let decoded;
    try{
      const limit=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),8000);});
      decoded=await Promise.race([ready(),limit]);
    }finally{clearTimeout(timer);}
    if(!decoded&&request===voiceRequest)voiceRequest++;
    if(!decoded||request!==voiceRequest||!settings.voices||!speechGain()||!active())return false;
    voice=make(decoded,{id:'voice-'+id,volume:speechGain()});if(!voice)return false;const spoken=voice;
    const cleanup=voice.source.onended;voice.source.onended=()=>{cleanup();if(voice===spoken){voice=null;onCaption(null);retuneBeds(.6);syncAdaptive();}};
    retuneBeds(.15);syncAdaptive();onCaption(VOICE_LINES[id]);return true;
  }
  function cue(kind,{intensity=.7,pan=0,surface,material}={}){
    if(!settings.audio||!active()||effects.size>=MAX_EFFECTS)return false;
    // The stage's procedural foley distinguishes paving, soil and water.
    if(kind==='footstep'&&surface||kind==='impact'&&material)return false;
    const id=foleyFor(kind),record=cache.get(id),decoded=record?.buffer;if(!decoded||!record.normalization)return false;record.used=++stamp;
    // Skip leading digital silence in a short recording; the impact remains on the visual contact frame.
    const entry=make(decoded,{id,volume:settings.audioVolume*level(intensity)*.65*record.normalization,pan,start:record.start,playbackRate:1+((cueSequence++%5)-2)*.018});if(!entry)return false;effects.add(entry);return true;
  }
  function setSpace(space={}){const next=space.enclosed===true;if(next===enclosed)return;enclosed=next;if(active()){const loop=loops.get('ambience');if(loop)mixLoop('ambience',loop.entry,.8);}}
  function environmentCue(kind,{intensity=.22,pan=0}={}){
    if(!settings.ambience||!active()||effects.size>=MAX_EFFECTS||!ENVIRONMENT_SOUND_KINDS.includes(kind)||!context.createBuffer)return false;
    // Regionally directed original foley, bounded separately from decoded
    // recordings. Muting/hiding uses the existing source cancellation path.
    if(!environmental.has(kind)){
      const recipe=environmentSoundSamples(kind);if(!recipe)return false;
      let used=[...environmental.values()].reduce((n,b)=>n+b.length*4,0);
      for(const [key,value]of environmental){if(used+recipe.samples.byteLength<=ENVIRONMENT_BUFFER_LIMIT)break;if([...live].some(node=>node.id==='environment-'+key))continue;environmental.delete(key);used-=value.length*4;}
      if(used+recipe.samples.byteLength>ENVIRONMENT_BUFFER_LIMIT)return false;
      let b;try{b=context.createBuffer(1,recipe.samples.length,recipe.sampleRate);b.getChannelData(0).set(recipe.samples);}catch{return false;}
      environmental.set(kind,b);
    }
    const entry=make(environmental.get(kind),{id:'environment-'+kind,volume:ambientGain()*level(intensity)*.45,pan,frequency:environmentSoundFrequency(kind)});
    if(!entry)return false;effects.add(entry);return true;
  }
  const visibility=()=>{if(page?.hidden){stopAll();void context?.suspend().catch(()=>{});}else if(unlocked)void unlock();};page?.addEventListener('visibilitychange',visibility);
  return {configure,unlock,update,speak,stopVoice,cue,setSpace,environmentCue,stopEffects,stop:stopAll,stats:()=>({decodedBytes:bytes,scoreBytes,adaptiveScore:Boolean(adaptive),synthesizedBytes:[...environmental.values()].reduce((n,b)=>n+b.length*4,0),cached:cache.size,pending:pending.size,effects:effects.size,loops:loops.size,fadingLoops:retiring.size,sources:live.size,environmentBuffers:environmental.size,enclosed,voice:Boolean(voice),unlocked,direction}),
    dispose(){if(disposed)return;stopAll();disposed=true;page?.removeEventListener('visibilitychange',visibility);for(const request of requests)request.abort();requests.clear();pending.clear();cache.clear();environmental.clear();failures.clear();scoreBuffer=null;scoreBytes=0;bytes=0;void context?.close().catch(()=>{});}};
}

let shared;
export function campaignSoundscape(){return shared??=createSoundscape({onCaption:line=>{const node=globalThis.document?.querySelector('#voice-caption');if(!node)return;node.hidden=!line;node.textContent=line?`${line.speaker}: ${line.text}`:'';}});}
