import {t,ltext,lattr,lvalue,forgetText,originalAttr} from './locale.mjs';
import {verification,picture} from './verify.mjs';
import {buttonFeedback} from './button-feedback.mjs';
// Both previews and MCP images are drawn exclusively from reviewed rectangles.
export function diagram(data,crop){
 const {fragment:f,profile:p}=data;
 const x=crop?Math.max(0,f.x-16):0,y=crop?Math.max(0,f.y-16):0;
 const width=crop?Math.min(p.width,f.x+f.width+16)-x:p.width;
 const height=crop?Math.min(p.height,f.y+f.height+16)-y:p.height;
 if(!(width>0&&height>0))throw Error('Outside viewport');
 const scale=Math.min(1,1000/width,1000/height);
 const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
 const boxes=[[0,0,w,h,'f6f8fa']];
 function draw(r,color){
  boxes.push([Math.max(0,Math.floor((r.x-x)*scale)),Math.max(0,Math.floor((r.y-y)*scale)),
   Math.min(w,Math.ceil((r.x+r.width-x)*scale)),Math.min(h,Math.ceil((r.y+r.height-y)*scale)),color]);
 }
 if(data.parents.length)draw(data.parents[0],'9cabbc');
 data.screen.forEach(r=>draw(r,'d6dee6'));
 draw(f,'007566');
 return {w,h,boxes};
}
const rect=el=>{
 const {x,y,width,height}=el.getBoundingClientRect();
 return {x,y,width,height};
};
const profile=({id,width,height})=>({id,width,height});
// Computed colors are limited to numeric RGB(A), never URLs or arbitrary CSS.
const safeColor=/^rgba?\(\s*\d{1,3}(?:\.\d+)?\s*,\s*\d{1,3}(?:\.\d+)?\s*,\s*\d{1,3}(?:\.\d+)?(?:\s*,\s*(?:0(?:\.\d+)?|1(?:\.0+)?))?\s*\)$/;
function appearance(el){
 const style=el.ownerDocument.defaultView.getComputedStyle(el),result={disabled:el.matches(':disabled')||el.getAttribute('aria-disabled')==='true'};
 for(const name of ['color','backgroundColor'])if(style[name].length<=80&&safeColor.test(style[name]))result[name]=style[name];
 const opacity=Number(style.opacity);
 if(Number.isFinite(opacity)&&opacity>=0&&opacity<=1)result.opacity=opacity;
 return result;
}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const token=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
const proof=async code=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))));

export function path(el){
 const parts=[];
 for(let n=el;n.parentElement;n=n.parentElement)
  parts.unshift(':nth-child('+(Array.prototype.indexOf.call(n.parentElement.children,n)+1)+')');
 return [':root',...parts].join(' > ');
}
function capture({p,el},panes,selectorFor,audit){
 const raw=selectorFor(el),selector=path(el),affected=[],guards=[],nodes=[];
 if(!el.isConnected||!panes.includes(p)||el.ownerDocument!==p.doc)throw Error();
 for(const pane of panes){
  const doc=pane.doc;
  if(!doc||doc!==pane.frame.contentDocument||pane.state!=='ready')throw Error();
  const matches=doc.querySelectorAll(raw),target=matches[0];
  if(matches.length>1||(pane===p&&target!==el))throw Error();
  nodes.push(doc,target);
  // Local comparison only. Never include these values in the transport object.
  guards.push([doc.URL,pane.generation,doc.defaultView.scrollX,doc.defaultView.scrollY,
   [...doc.querySelectorAll('input,textarea,select,option')].map(n=>[n.value,n.checked,n.selected])]);
  if(!target||!target.getClientRects().length)continue;
  const rules=[...new Set(audit(doc.defaultView).issues.filter(i=>doc.querySelector(i.selector)===target).map(i=>i.code))];
  affected.push({...profile(pane),box:rect(target),rules,appearance:appearance(target)});
 }
 const fragment=rect(el),parents=[],screen=[];
 if(!fragment.width||!fragment.height||p.doc.querySelector(selector)!==el)throw Error();
 for(let n=el.parentElement;n;n=n.parentElement)parents.push(rect(n));
 const s=p.doc.defaultView.getComputedStyle(el);
 const styles={...Object.fromEntries(['display','position','width','height','boxSizing','overflowX','overflowY','fontSize','lineHeight','padding','margin'].map(k=>[k,s[k]])),...appearance(el)};
 for(const n of Array.from(p.doc.querySelectorAll('body *')).slice(0,12000)){
  if(screen.length===180)break;
  const b=rect(n);
  if(b.width&&b.height&&b.width<p.width&&b.x<p.width&&b.y<p.height&&b.x+b.width>0&&b.y+b.height>0)screen.push(b);
 }
 const data={profile:profile(p),selector,fragment,parents,styles,affected,steps:[...p.steps],screen};
 return {data,nodes,signature:JSON.stringify([guards,raw,data])};
}
export function sharing(panes,current,selectorFor,audit,evidence=()=>undefined){
 const $=s=>document.querySelector(s),dialog=$('#package'),approve=$('#approve'),button=$('#share');
 let chosen,baseline,approved=false,expires=0,timer;
 const check=verification(panes,current,selectorFor,audit,path,diagram);
 check.bind(valid,()=>{
  revoke();
  if(dialog.open)dialog.close();
  forgetText($('#review'));$('#review').textContent='';$('#pictures').replaceChildren();
  if(baseline)delete baseline.data.verification;
 },()=>baseline.data);
 function valid(){
  if(!baseline||chosen!==current()||Date.now()>expires)return false;
  try{
   const next=capture(chosen,panes,selectorFor,audit);
   return JSON.stringify(evidence())===JSON.stringify(baseline.data.scenario)&&check.stable()&&next.signature===baseline.signature&&next.nodes.every((n,i)=>n===baseline.nodes[i]);
  }catch{return false}
 }
 function revoke(){
  approved=false;
  ltext(button,'Передать элемент');lattr(button,'title','Передать агенту только текущий элемент');lattr(button,'aria-label',originalAttr(button,'title'));
 }
 function reset(){
  forgetText($('#review'));$('#review').textContent='';$('#pictures').replaceChildren();
  clearTimeout(timer);revoke();baseline=null;
 }
 function stale(){
  reset();approve.disabled=true;
  ltext($('#review'),'Выбор устарел, неоднозначен или экран недоступен. Закрепите элемент заново.');
  $('#pictures').replaceChildren();
 }
 function pin(){
  clearFeedback(true);reset();chosen=current();check.pin();
  if(!chosen)return;
  expires=Date.now()+120000;
  timer=setTimeout(()=>dialog.open?stale():reset(),120000);
  try{
   const scenario=evidence();
   baseline=capture(chosen,panes,selectorFor,audit);
   if(scenario)baseline.data.scenario=scenario;
  }catch{baseline=null}
 }
 button.onclick=e=>{
  if(!e.isTrusted)return;
  if(approved)return revoke();
  dialog.showModal();
  try{
   if(!valid())return stale();
   const {data}=baseline;
   $('#pictures').replaceChildren();
   for(const crop of [false,true])$('#pictures').append(picture(data,crop,diagram));
   if(data.verification)$('#pictures').append(picture(data.verification.screenBefore,false,diagram));
   forgetText($('#review'));$('#review').textContent=JSON.stringify(data,null,2);
   approve.disabled=false;
  }catch{stale()}
 };
 approve.onclick=e=>{
  if(!e.isTrusted||!valid()||$('#review').textContent!==JSON.stringify(baseline.data,null,2))return stale();
  approved=true;dialog.close();
  ltext(button,'Отозвать доступ');lattr(button,'title','Отозвать доступ к текущему элементу');lattr(button,'aria-label',originalAttr(button,'title'));
 };
 const defects=[],selectedDefects=new Set();
 const editor=$('#defectDialog'),basket=$('#basketDialog'),note=$('#defectNote');
 const queue=$('#queue'),copy=$('#copyDefects'),copyLabel=copy.querySelector('span'),prompt=$('#chatRequest');
 const grantButton=$('#approveDefects'),grantRevoke=$('#revokeDefects');
 const feedback=$('#defectFeedback'),status=$('#basketStatus'),list=$('#basketItems');
 const queueSwap=buttonFeedback(queue,{labels:['Добавить дефект','Дефект сохранён'],ariaLabel:'Добавить дефект'});
 const copySwap=buttonFeedback(copy,{labels:['Скопировать запрос','Скопировано'],container:copyLabel,ariaLabel:'Скопировать запрос'});
 let draft,draftGuard,draftOwner,draftBaseline=false,feedbackTimer,feedbackFrame,copyTimer,copyGeneration=0;
 let grant=null,grantTimer,submitting=false;
 const boardId=new URL('.',location.href).pathname.split('/').filter(Boolean).at(-1);
 prompt.onfocus=e=>e.target.select();
 function setBasketStatus(message='',error=false,liveOnly=false){
  status.dataset.error=String(error);
  status.toggleAttribute('data-feedback-hidden',liveOnly&&!error);
  ltext(status,message);
 }
 function resetCopy(){
  copyGeneration++;clearTimeout(copyTimer);copySwap.set(0,{instant:true});
 }
 function revokeGrant(message=''){
  grant=null;clearTimeout(grantTimer);resetCopy();lvalue(prompt,'');$('#basketPrompt').hidden=true;
  if(message)setBasketStatus(message);
 }
 function grantActive(){return grant&&Date.now()<grant.expires&&grant.packets.size>0}
 function updatePrompt(){
  if(!grantActive()){lvalue(prompt,'');return}
  const request=[...grant.packets].map(([defectId,{code}])=>JSON.stringify({id:boardId,defectId,code})).join('\n');
  lvalue(prompt,'Разбери выбранные дефекты Zametno. Я разрешаю по одному чтению каждого указанного дефекта. Используй take_live_selection с точными параметрами ниже, не заменяй дефект текущим элементом. Если доступ истёк или ответ неясен, попроси разрешить передачу заново.\n'+request,'Review the selected Zametno defects. I allow one read per listed defect. Call take_live_selection with the exact parameters below; do not substitute the current element for a defect. If access expired or the response is unclear, ask me to allow sharing again.\n'+request);
 }
 function updateGrant(){
  const active=grantActive();
  grantButton.hidden=!!active;grantButton.disabled=!selectedDefects.size||submitting;
  grantRevoke.hidden=!active;grantRevoke.disabled=submitting;
  copy.disabled=!active||submitting;copy.hidden=!active;
  $('#basketPrompt').hidden=!active;
  ltext($('#basketInstruction'),active?'Вставьте запрос в чат агента. Доступ — 2 минуты.':'Одно чтение каждого дефекта · 2 минуты');
  if(!active)lvalue(prompt,'');
 }
 function clearFeedback(instant=true){
  clearTimeout(feedbackTimer);cancelAnimationFrame(feedbackFrame);queueSwap.set(0,{instant});
  ltext(feedback,'');
 }
 function confirmSaved(keyboard){
  clearFeedback(true);ltext(feedback,'Дефект сохранён');
  const reveal=()=>{
   queueSwap.set(1,{instant:keyboard});
   feedbackTimer=setTimeout(()=>clearFeedback(keyboard),2600);
  };
  if(keyboard||matchMedia('(prefers-reduced-motion: reduce)').matches)reveal();
  // Returning from the hidden composer needs one rendered initial frame before
  // the pointer-triggered transition. No width/height reads, no input delay.
  else feedbackFrame=requestAnimationFrame(()=>{feedbackFrame=requestAnimationFrame(reveal)});
 }
 function updateBadge(){
  const count=defects.filter(item=>item.status!=='sent').length;
  $('#defectCount').textContent=count;
  $('#basket').dataset.count=count;
  lattr($('#basket'),'aria-label','Дефекты · '+count);
 }
 function rowButton(text,variant='ghost'){
  const b=document.createElement('button');b.type='button';b.className='ui-button';
  b.dataset.variant=variant;b.dataset.size='sm';ltext(b,text);return b;
 }
 function focusBasketAction(){
  if(!basket.open)return;
  (grantActive()?copy:defects.length?grantButton:basket.querySelector('form button')).focus();
 }
 function renderBasket(message){
  updateBadge();
  const empty=!defects.length;
  $('#basketEmpty').hidden=!empty;$('#basketActions').hidden=empty;$('#basketLifetime').hidden=empty;
  if(empty)revokeGrant();
  if(message!==undefined)setBasketStatus(message);
  const focused=list.contains(document.activeElement);
  const active=grantActive();
  const rows=defects.map((item,index)=>{
   const row=document.createElement('li'),text=document.createElement('div'),meta=document.createElement('span'),description=document.createElement('span');
   const label=document.createElement('label'),checkbox=document.createElement('input'),content=document.createElement('span');
   row.className='defect-row';row.dataset.defectId=item.packet.defectId;text.className='defect-row-text';meta.className='defect-row-meta';description.className='defect-row-description';
   const measured=item.packet.affected.some(a=>a.rules.length>0);
   ltext(meta,item.packet.profile.width+' × '+item.packet.profile.height+' px'+(!measured?' · Добавлено вручную':'')+(item.status==='sent'?' · Передан':item.status==='unknown'?' · Передача не подтверждена':''));
   description.textContent=item.packet.description;
   label.className='defect-select';checkbox.type='checkbox';checkbox.checked=selectedDefects.has(item.packet.defectId);
   checkbox.disabled=!!active||submitting;lattr(checkbox,'aria-label','Выбрать дефект '+(index+1));
   checkbox.onchange=e=>{
    if(!e.isTrusted||active||submitting)return;
    if(checkbox.checked)selectedDefects.add(item.packet.defectId);else selectedDefects.delete(item.packet.defectId);
    updateGrant();
   };
   content.append(description,meta);label.append(checkbox,content);text.append(label);
   const detail=document.createElement('details'),summary=document.createElement('summary');
   detail.className='board-details defect-packet';ltext(summary,'Что получит агент');
   const pics=document.createElement('div');pics.className='defect-pictures';
   detail.ontoggle=()=>{
    if(!detail.open||pics.childElementCount)return;
    for(const crop of [false,true])pics.append(picture(item.packet,crop,diagram));
    if(item.packet.verification)pics.append(picture(item.packet.verification.screenBefore,false,diagram));
   };
   const pre=document.createElement('pre');pre.textContent=JSON.stringify(item.packet,null,2);detail.append(summary,pics,pre);text.append(detail);
   const remove=rowButton('Удалить');lattr(remove,'aria-label','Удалить дефект '+(index+1));
   remove.disabled=!!active||submitting;
   remove.onclick=e=>{
    if(!e.isTrusted||grantActive()||submitting)return;
    const confirm=document.createElement('div'),question=document.createElement('p'),actions=document.createElement('div');
    confirm.className='defect-remove-confirm';ltext(question,'Удалить этот дефект?');actions.className='defect-remove-actions';
    const cancel=rowButton('Отмена','outline'),yes=rowButton('Удалить','destructive');
    cancel.onclick=()=>{row.replaceChildren(text,remove);remove.focus()};
    yes.onclick=e=>{
     if(!e.isTrusted||grantActive()||submitting)return;
     const at=defects.indexOf(item);if(at<0)return;
     selectedDefects.delete(item.packet.defectId);defects.splice(at,1);renderBasket('Дефект удалён.');focusBasketAction();
    };
    actions.append(cancel,yes);confirm.append(question,text,actions);row.replaceChildren(confirm);cancel.focus();
   };
   row.append(text,remove);return row;
  });
  list.replaceChildren(...rows);updateGrant();
  if(focused)focusBasketAction();
 }
 $('#basket').onclick=()=>{
  resetCopy();if(!grantActive()&&grant)revokeGrant('Доступ истёк. Разрешите передачу заново.');
  renderBasket();basket.showModal();focusBasketAction();
 };
 basket.onclose=()=>{if(!basket.open)resetCopy()};
 grantButton.onclick=e=>{
  if(!e.isTrusted||!basket.open||grantActive()||submitting)return;
  const items=defects.filter(item=>selectedDefects.has(item.packet.defectId));
  if(!items.length)return;
  // Freeze precisely the reviewed packets. Raw element access is separate.
  revoke();const packets=new Map(items.map(item=>[item.packet.defectId,{code:token(),data:structuredClone(item.packet),item}]));
  grant={expires:Date.now()+120000,packets};
  updatePrompt();
  grantTimer=setTimeout(()=>{revokeGrant('Доступ истёк. Разрешите передачу заново.');renderBasket()},120000);
  setBasketStatus('Доступ разрешён. Скопируйте запрос и отправьте его агенту.',false,true);
  renderBasket();copy.focus();
 };
 grantRevoke.onclick=e=>{
  if(!e.isTrusted||submitting)return;
  revokeGrant('Доступ отозван.');renderBasket();focusBasketAction();
 };
 copy.onclick=async e=>{
  if(!e.isTrusted||!basket.open||!grantActive()||submitting)return;
  const generation=++copyGeneration,keyboard=!e.detail;
  clearTimeout(copyTimer);
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(prompt.value);
   if(generation!==copyGeneration||!basket.open||!grantActive())return;
   copySwap.set(1,{instant:keyboard});
   setBasketStatus('Запрос скопирован. Отправьте его агенту.',false,true);
   copyTimer=setTimeout(()=>{if(generation===copyGeneration)copySwap.set(0,{instant:keyboard})},2400);
  }catch{
   if(generation!==copyGeneration||!basket.open||!grantActive())return;
   copySwap.set(0,{instant:true});
   setBasketStatus('Не удалось скопировать. Скопируйте запрос вручную.',true);prompt.focus();prompt.select();
  }
 };
 const inspector=$('#inspection'),save=$('#defectForm .primary'),draftStatus=$('#defectDraftStatus');
 const isEditing=()=>!editor.hidden;
 function warnEditing(){if(isEditing())ltext(draftStatus,'Сохраните или отмените заметку перед сменой элемента.')}
 function staleDraft(){
  if(!isEditing())return;
  draft=null;save.disabled=true;$('#defectError').hidden=false;$('#defectConsent').hidden=true;
  ltext(draftStatus,'');
 }
 function cancelDraft(){
  if(!isEditing())return false;
  editor.hidden=true;inspector.classList.remove('composing');queue.setAttribute('aria-expanded','false');
  draft=draftGuard=draftOwner=null;draftBaseline=false;note.value='';note.setCustomValidity('');$('#defectPreview').textContent='';ltext(draftStatus,'');
  if(!queue.hidden)queue.focus();else $('#inspect').focus();
  return true;
 }
 function openComposer(e){
  if(!e.isTrusted||!current()||isEditing())return;
  clearFeedback();draft=draftGuard=null;draftBaseline=false;draftOwner=current();note.value='';note.setCustomValidity('');ltext(draftStatus,'');
  try{
   // A positional selector disambiguates repeated elements on the selected page.
   draftGuard=capture(draftOwner,[draftOwner.p],path,audit);
   draftBaseline=valid();draft=draftBaseline?structuredClone(baseline.data):draftGuard.data;
   // A saved record must be able to render the same masked diagrams as MCP.
   diagram(draft,false);diagram(draft,true);
   $('#defectPreview').textContent=JSON.stringify(draft,null,2);
  }catch{draft=null;$('#defectPreview').textContent=''}
  $('#defectContext').textContent=draftOwner.p.width+' × '+draftOwner.p.height+' px · '+draftOwner.el.localName;
  save.disabled=!draft;$('#defectDetails').open=false;$('#defectDetails').hidden=!draft;
  $('#defectError').hidden=!!draft;$('#defectConsent').hidden=!draft;
  inspector.classList.add('composing');editor.hidden=false;queue.setAttribute('aria-expanded','true');note.focus({preventScroll:true});
 }
 queue.onclick=openComposer;
 $('#cancelDefect').onclick=e=>{if(e.isTrusted)cancelDraft()};
 note.oninput=()=>{note.setCustomValidity('');ltext(draftStatus,'')};
 // Keyboard shortcut accepts only a trusted physical event.
 editor.addEventListener('keydown',e=>{
  if(e.isTrusted&&e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.repeat&&!e.isComposing&&!save.disabled){e.preventDefault();submitDraft(true)}
 });
 $('#defectForm').onsubmit=e=>e.preventDefault();
 save.onclick=e=>{e.preventDefault();if(e.isTrusted)submitDraft(!e.detail)};
 function submitDraft(keyboard){
  if(!isEditing()||!draft||save.disabled)return;
  try{
   const now=current();if(now!==draftOwner||(draftBaseline&&!valid()))throw Error();
   const guard=capture(now,[now.p],path,audit);
   if(guard.signature!==draftGuard.signature||guard.nodes.some((n,i)=>n!==draftGuard.nodes[i]))throw Error();
  }catch{staleDraft();note.focus({preventScroll:true});return}
  const description=note.value.trim();
  if(!description){note.setCustomValidity(t('Опишите, что нужно исправить.'));note.reportValidity();note.focus();return}
  const defectId=token();defects.push({packet:{...draft,defectId,description},status:"saved"});if(!grantActive())selectedDefects.add(defectId);cancelDraft();renderBasket();confirmSaved(keyboard);
 }
 return {pin,isEditing,warnEditing,staleDraft,cancelDraft,openComposer,async respond(nonce,request){
  let data=null,queued;
  if(request?.defectId&&request?.proof){
   const offered=grantActive()&&grant.packets.get(request.defectId);
   if(offered&&!submitting&&await proof(offered.code)===request.proof&&grantActive()&&grant.packets.get(request.defectId)===offered&&!submitting){
    queued=offered;data=offered.data;submitting=true;
    // Spend this one-use code before transport. On uncertain delivery retain
    // the local item for a fresh, explicit approval; never silently retry.
    grant.packets.delete(request.defectId);updateGrant();
   }
  }else if(request===undefined&&approved){
   if(valid()){data=baseline.data;revoke()}else reset();
  }
  let delivered=false;
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),5000);
  try{
   const reply=await fetch('selection',{method:'POST',signal:abort.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({nonce,data})});
   delivered=reply.ok;
  }catch{}finally{clearTimeout(timeout)}
  if(queued){
   submitting=false;queued.item.status=delivered?'sent':'unknown';
   selectedDefects.delete(queued.item.packet.defectId);
   if(!grantActive())revokeGrant();else {resetCopy();updatePrompt()}
   renderBasket(delivered?'Дефект передан агенту.':grantActive()?'Не удалось подтвердить передачу. Для повтора отзовите доступ, выберите запись и разрешите передачу заново.':'Не удалось подтвердить передачу. Выберите дефект и разрешите передачу заново.');
  }
 }};
}
