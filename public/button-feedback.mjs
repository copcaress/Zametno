import {ltext,lattr} from './locale.mjs';

// Both labels remain in one grid cell to reserve the widest/tallest text.
// Calls change only the requested visual state: never infer success from hover,
// focus, pending I/O, or the user's click. The action name is independent.
export function buttonFeedback(button,{labels,container=button,ariaLabel}){
 const grid=document.createElement('span');
 grid.className='button-feedback-labels';
 grid.setAttribute('aria-hidden','true');
 for(const [index,label] of labels.entries()){
  const layer=document.createElement('span');
  layer.className='button-feedback-layer';
  layer.dataset.feedbackLayer=String(index);
  ltext(layer,...(Array.isArray(label)?label:[label]));
  grid.append(layer);
 }
 container.replaceChildren(grid);
 if(ariaLabel)lattr(button,'aria-label',...(Array.isArray(ariaLabel)?ariaLabel:[ariaLabel]));
 let active=0;
 grid.dataset.feedbackState='0';
 grid.dataset.feedbackDirection='back';
 return {
  set(index,{instant=false}={}){
   if(index!==0&&index!==1)throw Error('Unknown button feedback state');
   if(index===active){
    if(instant)grid.setAttribute('data-feedback-instant','');
    return;
   }
   grid.toggleAttribute('data-feedback-instant',instant);
   grid.dataset.feedbackDirection=index===1?'forward':'back';
   active=index;grid.dataset.feedbackState=String(index);
  },
  get state(){return active},
 };
}
