// Reserve the *visible* controls, not the empty space between them. Browser
// geometry is sampled after a resize or disclosure, never per actor or tick.
const selectors=['.rt-support>details','.rt-camera-controls','.rt-notice','.rt-wayfinders button',
  '.rt-radial-host','.rt-formation-feedback','.rt-order-plan','.rt-command-list','.rt-order-review','.rt-talk'].join(',');
export function fieldLabelSpace(canvas,root){
  if(!root?.querySelectorAll||!globalThis.ResizeObserver)return null;
  const controls=[...root.querySelectorAll(selectors)];
  let cached=null;
  const clear=()=>{cached=null;};
  const observer=new ResizeObserver(clear);
  for(const el of [canvas,...controls])observer.observe(el);
  root.addEventListener('toggle',clear,true);
  return {
    boxes(){
      if(cached)return cached;
      const r=canvas.getBoundingClientRect();
      cached=controls.map(el=>el.getBoundingClientRect()).filter(b=>b.width&&b.height&&b.right>r.left&&b.left<r.right&&b.top<r.bottom&&b.bottom>r.top)
        .map(b=>({x:b.left-r.left,y:b.top-r.top,width:b.width,height:b.height}));
      return cached;
    },
    dispose(){observer.disconnect();root.removeEventListener('toggle',clear,true);}
  };
}
