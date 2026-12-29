import * as Game from '../core/game.js';
import {OATH} from '../data/campaign.js';
import {storyHeading,speakerCaption} from '../data/story-stages.js';
import {chapterScene,speakerPortrait} from './art.js';
import {esc,roman} from './view-helpers.js';
import {VINE_STICK,campfireCheckIn} from '../data/campfire-scenes.js';

// The story told in scenes: a chapter's opening, what a decision or a result brought, the oath and a chapter's close,
// one passage at a time over a painting of the place. The words are the rules' own (core/game.js storyLines, from
// data/story-stages.js); these are pure views of them. The page opens a scene when the chronicle reaches its stage and
// notes it as told when it ends (app.js offerStory, endStory), and the camp list keeps every word to read again.

// The chapters that strain a speaker, whose portrait shows it. Only the people themselves have one: a messenger
// speaks under his master's name, not with his face.
const STRAINED={Varro:[2,5,6,12],Lucan:[2],Crispus:[7,11,12],Severianus:[6,7,12],Aelia:[8,10],Paullus:[12],Sabinus:[3,8,12]};
export function storySpeaker(speaker,chapter){
  const [name,aside='']=speaker.split(' · '),strained=STRAINED[name];
  return {name,narrator:name==='Narrator',caption:aside?aside[0].toUpperCase()+aside.slice(1):speakerCaption(name,chapter),
    portrait:strained?speakerPortrait(name,strained.includes(chapter)?'intense':'neutral'):null};
}

// The scene of the stage the chronicle has reached. The roll and the province's record are the page's, not the story's.
export function currentStory(state,{live=false}={}){
  return {key:Game.storyStageKey(state),chapter:state.chapter,heading:storyHeading(state),lines:Game.storyLines(state,{live,records:false})};
}

// The oath and the acclamation have paintings of their own, which the page may stage in 3D (ceremony-controller.js);
// every other scene is set in the chapter's.
function sceneArt({heading,chapter}){
  if(heading.kind==='oath')return {src:'./assets/scenes/frontier-oath.webp',width:832,height:467,ceremony:'oath'};
  if(heading.kind==='acclamation')return {src:'./assets/scenes/accession.webp',width:768,height:431,ceremony:'accession'};
  return {src:chapterScene(chapter),width:768,height:430};
}
const AFTER_SCENE={closing:'To the appointment',acclamation:'See your reign'};

// The words and the buttons: the part of a scene that changes from passage to passage. The page patches it in place,
// so the painting stays, the button keeps the focus, and the live region reads each new passage.
export function storyPassage({chapter,heading,lines,index=0,replay=false}){
  const line=lines[index],who=storySpeaker(line.speaker,chapter),sworn=line.text===OATH;
  const recording=sworn?'oath':line.text===VINE_STICK?'instructor':null;
  const picture=sworn?'<img class="scene-seal" src="./assets/portraits/oath-seal.webp" width="256" height="256" alt="">'
    :who.portrait?`<img class="scene-portrait" src="${who.portrait}" width="336" height="336" alt="">`:'';
  const next=index<lines.length-1?'Continue':replay?'Close':AFTER_SCENE[heading.kind]??'To the camp';
  return `<div class="scene-speech" aria-live="polite" aria-atomic="true"><div class="scene-line${picture?' has-picture':''}${who.narrator?' is-narrated':''}${sworn?' is-oath':''}" data-key="passage-${index}">${picture}`+
    `<div class="scene-copy">${who.narrator?'':`<p class="scene-speaker"><strong>${esc(who.name)}</strong>${who.caption?` <span>${esc(who.caption)}</span>`:''}</p>`}`+
    `<p id="scene-words" class="scene-words">${sworn?`“${esc(line.text)}”`:esc(line.text)}</p></div></div></div>`+
    `<div class="scene-controls"><span class="scene-count"><span>Passage </span>${index+1} of ${lines.length}</span>${recording?`<button type="button" class="scene-speak" data-cmd="voice-briefing" data-id="${recording}">Hear ${sworn?'the oath':'the instructor'}</button>`:'<button type="button" class="scene-speak" data-cmd="scene-speak" title="Read this passage aloud">Read aloud</button>'}<button data-cmd="scene-back"${index?'':' disabled'}><span aria-hidden="true">←</span> Back</button>`+
    `<button class="scene-next" data-cmd="scene-next">${next} <span aria-hidden="true">→</span></button></div>`;
}

export function storyScene(story){
  const {chapter,heading,replay=false}=story,art=sceneArt(story),arrival=heading.kind==='arrival';
  return `<section class="story-scene" data-kind="${heading.kind}"><figure class="ceremony-scene scene-art"${art.ceremony?` data-ceremony="${art.ceremony}"`:''} aria-hidden="true">`+
    `<img src="${art.src}" width="${art.width}" height="${art.height}" alt=""></figure>`+
    `<header class="scene-head"><div><p class="eyebrow">Chapter ${roman(chapter)} of XII${arrival?'':` · ${esc(heading.note)}`}</p><h2 id="panel-title" tabindex="-1">${esc(heading.title)}</h2>`+
    `${arrival?`<p class="scene-place">${esc(heading.note)}</p>`:''}</div><button class="scene-skip" data-cmd="scene-skip">${replay?'Close':'Skip'} <kbd>Esc</kbd></button></header>`+
    `<div class="modal-body scene-passage">${storyPassage(story)}</div></section>`;
}

// The same passages in the camp list, to read again or to see again as a scene, with the records that follow them.
export function storyTranscript(state,{live=false}={}){
  const {title,note}=storyHeading(state),fire=campfireCheckIn(state);
  return `<section class="story-transcript" aria-labelledby="story-transcript-title"><p class="eyebrow">${esc(note)}</p><h3 id="story-transcript-title">${esc(title)}</h3>`+
    `<div class="story-transcript-actions"><button data-cmd="story-scene">See it as a scene <span aria-hidden="true">→</span></button>`+
    `${fire?`<button data-cmd="campfire-scene">By the watch-fire <span aria-hidden="true">→</span></button>`:''}</div>`+
    Game.storyLines(state,{live}).map(line=>{const who=storySpeaker(line.speaker,state.chapter);
      return `<p>${who.narrator?'':`<span class="story-voice">${esc(who.name)}</span> `}${esc(line.text)}</p>`;}).join('')+'</section>';
}
