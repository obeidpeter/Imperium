import test from 'node:test';
import assert from 'node:assert/strict';
import {Document} from './mini-dom.mjs';
import {setDisabled,setExpanded,setHidden,setPressed,setTitle,write} from '../src/ui/field-controls.js';
import {fieldRoster} from '../src/ui/field-roster.js';
import {fieldPanelKey,panelTabTarget} from '../src/ui/controller-navigation.js';

test('field panels wrap at the two ends and leave ordinary Tab navigation to the browser',()=>{
  const [first,middle,last,title]=[{}, {}, {}, {}],items=[first,middle,last];
  assert.equal(panelTabTarget(items,first,true),last);
  assert.equal(panelTabTarget(items,last,false),first);
  assert.equal(panelTabTarget(items,title,true),last);
  assert.equal(panelTabTarget(items,title,false),first);
  assert.equal(panelTabTarget([first],first,true),first);
  assert.equal(panelTabTarget([],title,false),null);
  for(const backward of [true,false]){
    assert.equal(panelTabTarget(items,middle,backward),null);
    assert.equal(panelTabTarget(items,backward?last:first,backward),null);
  }
});

test('field panels leave browser shortcuts, typing and already handled keys alone',()=>{
  const target={closest(){assert.fail('Should not try to redirect this key');}};
  for(const ignored of [{ctrlKey:true},{metaKey:true},{altKey:true},{defaultPrevented:true},{key:'a'},{key:'ArrowRight'}]){
    fieldPanelKey({target,key:'Tab',...ignored});
  }
});

test('reopening a long roster reveals the selected squad, then the controlled soldier if that squad falls',()=>{
  const doc=new Document(),root=doc.body;
  root.innerHTML='<footer class="rt-hud"><button id="toggle">Roster</button><div id="units">'+
    '<button class="controlled">Lucan</button><button class="selected">First squad</button>'+
    '<button data-close-roster>Close roster</button></div></footer>';
  const button=doc.getElementById('toggle'),dock=doc.getElementById('units');
  const roster=fieldRoster(root,{rosterButton:button,roster:dock});
  const selected=dock.querySelector('.selected'),hero=dock.querySelector('.controlled');
  let revealed=null;
  for(const b of dock.querySelectorAll('button'))b.scrollIntoView=options=>{
    assert.equal(options.block,'nearest');revealed=b;
  };
  const click=b=>b.dispatchEvent(new Event('click',{bubbles:true}));
  click(button);assert.equal(doc.activeElement,selected);assert.equal(revealed,selected);
  click(dock.querySelector('[data-close-roster]'));
  assert.equal(doc.activeElement,button);assert.equal(button.getAttribute('aria-expanded'),'false');
  selected.disabled=true;click(button);
  assert.equal(doc.activeElement,hero);assert.equal(revealed,hero);
  roster.dispose();
});

test('widening a roster releases the drawer and resizing never takes focus from another control',()=>{
  const doc=new Document(),root=doc.body;
  root.innerHTML='<footer class="rt-hud"><button id="toggle">Roster</button><div id="units">'+
    '<button class="controlled">Lucan</button><button data-close-roster>Close</button></div></footer><button id="other">Log</button>';
  const button=doc.getElementById('toggle'),dock=doc.getElementById('units'),bar=button.parentElement;
  const close=dock.querySelector('[data-close-roster]'),hero=dock.querySelector('.controlled'),other=doc.getElementById('other');
  let measure,detached=false,compact=true;
  doc.defaultView={ResizeObserver:class{
    constructor(fn){measure=fn;}
    observe(el){assert.equal(el,button);}
    disconnect(){detached=true;}
  }};
  button.getClientRects=close.getClientRects=()=>compact?[{}]:[];
  hero.getClientRects=()=>!compact||bar.hasAttribute('data-roster-open')?[{}]:[];
  bar.getClientRects=()=>[{}];
  const roster=fieldRoster(root,{rosterButton:button,roster:dock});
  const focus=el=>{el.focus();el.dispatchEvent(new Event('focusin',{bubbles:true}));};
  measure();button.dispatchEvent(new Event('click',{bubbles:true}));
  focus(close);compact=false;close.blur();measure();
  assert.equal(doc.activeElement,hero);assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.equal(bar.hasAttribute('data-roster-open'),false);
  focus(hero);compact=true;hero.blur();measure();assert.equal(doc.activeElement,button);
  focus(button);other.focus();compact=false;measure();assert.equal(doc.activeElement,other);
  roster.dispose();assert.ok(detached);
});

test('an unchanged combat readout keeps its text node and accessible state between refreshes',()=>{
  const doc=new Document(),button=doc.createElement('button'),label=doc.createElement('small');
  doc.body.append(button);button.append(label);button.focus();
  let writes=0;
  const set=button.setAttribute.bind(button);
  button.setAttribute=(name,value)=>{writes++;set(name,value);};
  const render=(text,on)=>{
    write(label,text);setTitle(button,text);
    setHidden(button,!on);setDisabled(button,!on);
    setPressed(button,on);setExpanded(button,on);
  };
  render('Advance',true);
  const text=label.firstChild;
  assert.ok(text);
  writes=0;
  for(let i=0;i<60;i++)render('Advance',true);
  assert.equal(label.firstChild,text);assert.equal(doc.activeElement,button);assert.equal(writes,0);
  render('Stand down',false);
  assert.equal(label.textContent,'Stand down');assert.notEqual(label.firstChild,text);
  assert.equal(button.title,'Stand down');assert.ok(button.disabled&&button.hidden);
  assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(button.getAttribute('aria-expanded'),'false');
  writes=0;render('Stand down',false);assert.equal(writes,0);
  render('Reform',true);assert.ok(!button.disabled&&!button.hidden);
  assert.equal(button.getAttribute('aria-pressed'),'true');assert.equal(button.getAttribute('aria-expanded'),'true');
  for(const f of [setHidden,setDisabled,setTitle,setExpanded,setPressed,write])assert.doesNotThrow(()=>f(null,true));
});
