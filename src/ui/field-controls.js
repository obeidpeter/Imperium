// Refreshed every frame. Keep unchanged text nodes, accessible names
// and focus intact. Live announcements and event history stay separate.
export function write(el,text){
  if(el&&el.textContent!==text)el.textContent=text;
}
export function setHidden(el,hidden){
  if(el&&el.hidden!==hidden)el.hidden=hidden;
}
export function setDisabled(el,disabled){
  if(el&&el.disabled!==disabled)el.disabled=disabled;
}
export function setTitle(el,title){
  if(el&&el.title!==title)el.title=title;
}
function flag(el,name,on){
  const value=String(on);
  if(el&&el.getAttribute?.(name)!==value)el.setAttribute(name,value);
}
export const setPressed=(el,on)=>flag(el,'aria-pressed',on);
export const setExpanded=(el,on)=>flag(el,'aria-expanded',on);
