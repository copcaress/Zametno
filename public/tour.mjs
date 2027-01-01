// Three contextual coachmarks, never a modal or an authorization action.
// The only durable bit is whether this introduction has been shown.
const steps={
 ru:[
  ['Проверяйте экраны','Нажимайте и печатайте. Зажмите пробел, чтобы двигать холст. При синхронизации действия повторяются.'],
  ['Отмечайте дефекты','Выберите элемент, нажмите «Добавить дефект» и опишите проблему.'],
  ['Передавайте агенту','Выберите сохранённые дефекты, разрешите доступ и скопируйте запрос в чат агента.']
 ],
 en:[
  ['Try the screens','Click and type. Hold Space and drag to pan. Sync repeats actions when enabled.'],
  ['Save a defect','Pick an element, choose Add defect, and describe what to fix.'],
  ['Share with your agent','Select saved defects, allow access, then copy the request into your agent’s chat.']
 ]
};
const labels={
 ru:{back:'Назад',next:'Далее',done:'Готово',skip:'Пропустить',progress:(n,total)=>n+' из '+total},
 en:{back:'Back',next:'Next',done:'Done',skip:'Skip',progress:(n,total)=>n+' of '+total}
};
const targets=['pointer','inspect','basket'];
const seenKey='zametno:tourSeen:v1';
const readSeen=()=>{try{return localStorage.getItem(seenKey)==='1'}catch{return false}};
const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
const clamp=(x,low,high)=>Math.max(low,Math.min(x,high));
function seen(){
 try{localStorage.setItem(seenKey,'1')}catch{}
 // Only a presentation preference; never touch an app or a permission.
 // keepalive allows the user's next board to inherit the preference.
 fetch('ui-preferences',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({tourSeen:true}),keepalive:true}).catch(()=>{});
}
function language(){return document.documentElement.lang.toLowerCase().startsWith('en')?'en':'ru'}

export function initTour(prefs={},reflow=change=>change()){
 const surface=document.querySelector('#canvas'),dock=document.querySelector('.board-tools');
 if(!surface||!dock)return;
 const card=document.createElement('section');
 card.id='boardTour';card.className='ui-popover board-tour';card.hidden=true;
 card.setAttribute('role','region');card.setAttribute('aria-labelledby','tourTitle');
 card.innerHTML=`
 <div class="tour-top"><span id="tourProgress" class="ui-hint"></span><button type="button" class="ui-button" data-variant="ghost" data-size="sm" id="tourSkip"></button></div>
 <div class="tour-copy" aria-live="polite" aria-atomic="true"><h2 id="tourTitle"></h2><p id="tourBody"></p></div>
 <div class="tour-actions"><button type="button" class="ui-button" data-variant="ghost" data-size="sm" id="tourBack"></button><button type="button" class="ui-button primary" data-size="sm" id="tourNext"></button></div>`;
 dock.after(card);
 const $=s=>card.querySelector(s),skip=$('#tourSkip'),back=$('#tourBack'),next=$('#tourNext');
 let recorded=prefs?.tourSeen===true||readSeen(),active=!recorded,index=0,reserve=0,described=null,scheduled=0,started=false,appearance=null;
 const seenEvents=new WeakSet();
 function describe(target){
  if(described===target)return;
  for(const [el,add] of [[described,false],[target,true]]){
   if(!el)continue;
   const ids=new Set((el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
   if(add)ids.add('tourBody');else ids.delete('tourBody');
   if(ids.size)el.setAttribute('aria-describedby',[...ids].join(' '));else el.removeAttribute('aria-describedby');
  }
  described=target;
 }
 function render(){
  const lang=language(),text=labels[lang],copy=steps[lang][index];
  card.lang=lang;
  card.dataset.step=String(index+1);
  card.dataset.target=targets[index];
  $('#tourProgress').textContent=text.progress(index+1,targets.length);
  $('#tourTitle').textContent=copy[0];
  $('#tourBody').textContent=copy[1];
  skip.textContent=text.skip;back.textContent=text.back;
  back.disabled=index===0;back.style.visibility=index===0?'hidden':'';
  next.textContent=index===targets.length-1?text.done:text.next;
 }
 function hide(){
  appearance?.cancel();appearance=null;
  if(!card.hidden)card.hidden=true;describe(null);
 }
 function setReserve(value,animate=true){
  if(reserve===value)return;
  reserve=value;
  const apply=()=>{
   document.body.toggleAttribute('data-tour-reserved',value>0);
   if(value)document.body.style.setProperty('--tour-reserve',value+'px');
   else document.body.style.removeProperty('--tour-reserve');
  };
  if(animate)reflow(apply);else apply();
 }
 function blocked(){
  const tip=document.querySelector('#toolTip');
  // Standard tooltips, real dialogs and inspect/comparison surfaces own their
  // own context. Do not cover them, and do not reset the guide position.
  return document.hidden||document.querySelector('dialog[open],#brandMenuItems:not([hidden]),#scenarios[open]')||
   !document.querySelector('#inspection')?.hidden||!document.querySelector('#comparison')?.hidden||
   (tip&&getComputedStyle(tip).visibility==='visible')||
   surface.matches('.dragging,.resizing,.space-pan');
 }
 function place(){
  if(!active)return;
  const anchor=document.getElementById(targets[index]);
  if(!anchor||!anchor.getClientRects().length||!surface.querySelector('article.ready:not(.off)')||blocked()){
   hide();return;
  }
  const workspace=surface.getBoundingClientRect(),dockRect=dock.getBoundingClientRect(),rect=anchor.getBoundingClientRect();
  const available=workspace.height+reserve;
  const width=Math.min(300,Math.floor(workspace.width)-16);
  if(width<230||available<150){hide();setReserve(0);return}
  // Measure before painting the first time, or when locale/viewport changes.
  card.style.width=width+'px';
  card.style.visibility='hidden';card.hidden=false;
  const height=Math.ceil(card.offsetHeight),top=Math.floor(dockRect.top-10-height);
  const center=rect.left+rect.width/2,min=workspace.left+8,max=workspace.right-width-8;
  const preferred=clamp(center-width/2,min,max);
  const align=left=>clamp(left,min,max);
  const candidates=[preferred,align(center-24),align(center-width+24),
   align(center-width/3),align(center-width*2/3)];
  const occupied=[...surface.querySelectorAll('article:not(.off)')].map(el=>el.getBoundingClientRect())
   .filter(r=>r.width&&r.height&&intersects(r,workspace))
   .map(r=>({left:Math.max(r.left,workspace.left),right:Math.min(r.right,workspace.right),
    top:Math.max(r.top,workspace.top),bottom:Math.min(r.bottom,workspace.bottom)}));
  const open=candidates.find(left=>!occupied.some(r=>intersects({left:left-5,right:left+width+5,top:top-5,bottom:top+height+5},r)));
  // Most fitted boards leave a safe gap beside the dock. Only when that gap
  // is occupied, reserve the exact missing room without changing iframe CSS
  // widths. Keep that room stable for the rest of the tour; never shift the
  // board on each transient tooltip hide/show.
  const baselineBottom=workspace.bottom+reserve;
  const required=open===undefined?Math.max(reserve,Math.ceil(baselineBottom-top+6)):reserve;
  if(top<workspace.top+4||available-required<110){
   hide();setReserve(0);return;
  }
  if(required!==reserve)setReserve(required,started);
  const left=open??preferred;
  card.style.left=Math.round(left)+'px';card.style.top=top+'px';
  card.style.setProperty('--tour-anchor',clamp(center-left,12,width-12)+'px');
  card.style.visibility='visible';
  describe(anchor);
  if(!started){
   started=true;
   // A gentle first reveal is anchored to its control. No motion on keyboard,
   // reduced motion, or any of the temporary suspensions while exploring.
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.body.classList.contains('keyboard-motion')){
    appearance=card.animate([{opacity:0,transform:'scale(.98)'},{opacity:1,transform:'none'}],
     {duration:140,easing:'cubic-bezier(.2,.8,.2,1)'});
    appearance.onfinish=()=>{appearance=null};
   }
   // Mark only after a genuine visible first step. Reloads and new boards do
   // not repeat the tour; the product menu can restart it at any time.
   if(!recorded){recorded=true;seen()}
  }
 }
 function update(){
  if(!active||scheduled)return;
  scheduled=requestAnimationFrame(()=>{scheduled=0;place()});
 }
 const mutation=new MutationObserver(update),sizes=new ResizeObserver(update);
 function observe(){
  const canvas=surface.querySelector('main');
  if(canvas)mutation.observe(canvas,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  for(const el of [surface,document.body,document.querySelector('#inspection'),document.querySelector('#comparison'),document.querySelector('#toolTip'),document.querySelector('#brandMenuItems'),document.querySelector('#scenarios')]){
   if(el)mutation.observe(el,{attributes:true,attributeFilter:['class','hidden','aria-hidden','open']});
  }
  for(const dialog of document.querySelectorAll('dialog'))mutation.observe(dialog,{attributes:true,attributeFilter:['open']});
  sizes.observe(surface);sizes.observe(dock);
 }
 function disconnect(){
  mutation.disconnect();sizes.disconnect();
  if(scheduled){cancelAnimationFrame(scheduled);scheduled=0}
 }
 function finish(){
  const restore=card.contains(document.activeElement)?document.getElementById(targets[index]):null;
  active=false;disconnect();hide();setReserve(0);
  if(restore?.getClientRects().length)restore.focus({preventScroll:true});
 }
 function restart(e){
  if(seenEvents.has(e))return;seenEvents.add(e);
  active=true;index=0;started=false;
  render();observe();update();
 }
 function localize(){render();if(active)place()}
 back.onclick=()=>{if(index){index--;render();place()}};
 skip.onclick=finish;
 next.onclick=()=>{if(index===targets.length-1){finish();return}index++;render();place()};
 document.addEventListener('keydown',e=>{
  if(!active||card.hidden||e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open],#brandMenuItems:not([hidden]),#scenarios[open]')||
      e.target?.isContentEditable||e.target?.closest?.('input,textarea,select,[role=menu],#brandMenu,#scenarios'))return;
  // Only consume Escape inside the coachmark itself. Canvas selection and
  // other shortcuts keep their normal behavior while the guide is dismissed.
  if(card.contains(e.target)){e.preventDefault();e.stopPropagation()}
  finish();
 },{capture:true});
 document.addEventListener('visibilitychange',update);
 window.addEventListener('resize',update);
 document.querySelector('#toolTip')?.addEventListener('transitionend',update);
 // Panning can move tiles without changing their class; wait until it ends.
 surface.addEventListener('pointerup',update);
 surface.addEventListener('pointercancel',update);
 surface.addEventListener('wheel',update,{passive:true});
 for(const node of [window,document]){
  node.addEventListener('zametno:restart-tour',restart);
  node.addEventListener('zametno:localechange',localize);
 }
 new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 render();if(active){observe();update()}
}
