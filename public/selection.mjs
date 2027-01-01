import {verification,picture} from './verify.mjs';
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
  affected.push({...profile(pane),box:rect(target),rules});
 }
 const fragment=rect(el),parents=[],screen=[];
 if(!fragment.width||!fragment.height||p.doc.querySelector(selector)!==el)throw Error();
 for(let n=el.parentElement;n;n=n.parentElement)parents.push(rect(n));
 const s=p.doc.defaultView.getComputedStyle(el);
 const styles=Object.fromEntries(['display','position','width','height','boxSizing','overflowX','overflowY','fontSize','lineHeight','padding','margin'].map(k=>[k,s[k]]));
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
  $('#review').textContent='';$('#pictures').replaceChildren();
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
  button.textContent='Передать агенту';button.title='Передать агенту выбранный элемент';button.setAttribute('aria-label',button.title);
 }
 function reset(){
  $('#review').textContent='';$('#pictures').replaceChildren();
  clearTimeout(timer);revoke();baseline=null;
 }
 function stale(){
  reset();approve.disabled=true;
  $('#review').textContent='Выбор устарел, неоднозначен или экран недоступен. Закрепите элемент заново.';
  $('#pictures').replaceChildren();
 }
 function pin(){
  reset();chosen=current();check.pin();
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
   $('#review').textContent=JSON.stringify(data,null,2);
   approve.disabled=false;
  }catch{stale()}
 };
 approve.onclick=e=>{
  if(!e.isTrusted||!valid()||$('#review').textContent!==JSON.stringify(baseline.data,null,2))return stale();
  approved=true;dialog.close();
  button.textContent='Отменить доступ';button.title='Отменить доступ к выбранному элементу';button.setAttribute('aria-label',button.title);
 };
 const defects=[];
 const editor=$('#defectDialog'),basket=$('#basketDialog'),note=$('#defectNote');
 const queue=$('#queue'),copy=$('#copyDefects'),copyLabel=copy.querySelector('span'),prompt=$('#chatRequest');
 const feedback=$('#defectFeedback'),status=$('#basketStatus'),list=$('#basketItems');
 const copyText='Скопировать запрос для агента';
 let draft,draftGuard,draftOwner,draftBaseline=false,feedbackTimer,copyTimer,copyGeneration=0;
 const boardId=new URL('.',location.href).pathname.split('/').filter(Boolean).at(-1);
 prompt.value='Разбери сохранённые дефекты Zametno на доске '+boardId+'.';
 prompt.onfocus=e=>e.target.select();
 function setBasketStatus(message='',error=false){
  status.dataset.error=String(error);status.textContent=message;
 }
 function resetCopy(){
  copyGeneration++;clearTimeout(copyTimer);copyLabel.textContent=copyText;
  $('#basketPrompt').hidden=true;setBasketStatus();
 }
 function clearFeedback(){
  clearTimeout(feedbackTimer);feedback.textContent='';
 }
 function confirmSaved(){
  clearFeedback();feedback.textContent='Дефект сохранён';
  feedbackTimer=setTimeout(clearFeedback,2600);
 }
 function updateBadge(){
  $('#defectCount').textContent=defects.length;
  $('#basket').dataset.count=defects.length;
  $('#basket').setAttribute('aria-label','Дефекты · '+defects.length);
 }
 function rowButton(text,variant='ghost'){
  const b=document.createElement('button');b.type='button';b.className='ui-button';
  b.dataset.variant=variant;b.dataset.size='sm';b.textContent=text;return b;
 }
 function focusBasketAction(){
  if(basket.open)(defects.length?copy:basket.querySelector('form button')).focus();
 }
 function renderBasket(message){
  updateBadge();
  const empty=!defects.length;
  $('#basketEmpty').hidden=!empty;$('#basketActions').hidden=empty;$('#basketLifetime').hidden=empty;
  if(empty)resetCopy();
  if(message!==undefined)setBasketStatus(message);
  const focused=list.contains(document.activeElement);
  const rows=defects.map((item,index)=>{
   const row=document.createElement('li'),text=document.createElement('div'),meta=document.createElement('span'),description=document.createElement('span');
   row.className='defect-row';text.className='defect-row-text';meta.className='defect-row-meta';description.className='defect-row-description';
   meta.textContent=item.profile.width+' × '+item.profile.height+' px';
   description.textContent=item.description;text.append(description,meta);
   const remove=rowButton('Удалить');remove.setAttribute('aria-label','Удалить дефект '+(index+1));
   remove.onclick=()=>{
    const confirm=document.createElement('div'),question=document.createElement('p'),actions=document.createElement('div');
    confirm.className='defect-remove-confirm';question.textContent='Удалить этот дефект?';actions.className='defect-remove-actions';
    const cancel=rowButton('Отмена','outline'),yes=rowButton('Удалить','destructive');
    cancel.onclick=()=>{row.replaceChildren(text,remove);remove.focus()};
    yes.onclick=()=>{
     const at=defects.indexOf(item);if(at<0)return;
     defects.splice(at,1);renderBasket('Дефект удалён.');focusBasketAction();
    };
    actions.append(cancel,yes);confirm.append(question,text,actions);row.replaceChildren(confirm);cancel.focus();
   };
   row.append(text,remove);return row;
  });
  list.replaceChildren(...rows);
  if(focused)focusBasketAction();
 }
 $('#basket').onclick=()=>{
  resetCopy();renderBasket();basket.showModal();focusBasketAction();
 };
 basket.onclose=()=>{if(!basket.open)resetCopy()};
 copy.onclick=async e=>{
  if(!e.isTrusted||!basket.open||!defects.length)return;
  const generation=++copyGeneration;
  clearTimeout(copyTimer);
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(prompt.value);
   if(generation!==copyGeneration||!basket.open||!defects.length)return;
   $('#basketPrompt').hidden=true;copyLabel.textContent='Скопировано';
   setBasketStatus('Запрос скопирован.');
   copyTimer=setTimeout(()=>{if(generation===copyGeneration)copyLabel.textContent=copyText},2400);
  }catch{
   if(generation!==copyGeneration||!basket.open||!defects.length)return;
   copyLabel.textContent=copyText;$('#basketPrompt').hidden=false;
   setBasketStatus('Не удалось скопировать. Скопируйте запрос вручную.',true);prompt.focus();prompt.select();
  }
 };
 const inspector=$('#inspection'),save=$('#defectForm .primary'),draftStatus=$('#defectDraftStatus');
 const isEditing=()=>!editor.hidden;
 function warnEditing(){if(isEditing())draftStatus.textContent='Сохраните или отмените заметку перед сменой элемента.'}
 function staleDraft(){
  if(!isEditing())return;
  draft=null;save.disabled=true;$('#defectError').hidden=false;$('#defectConsent').hidden=true;
  draftStatus.textContent='';
 }
 function cancelDraft(){
  if(!isEditing())return false;
  editor.hidden=true;inspector.classList.remove('composing');queue.setAttribute('aria-expanded','false');
  draft=draftGuard=draftOwner=null;draftBaseline=false;note.value='';note.setCustomValidity('');$('#defectPreview').textContent='';draftStatus.textContent='';
  if(!queue.hidden)queue.focus();else $('#inspect').focus();
  return true;
 }
 function openComposer(e){
  if(!e.isTrusted||!current()||isEditing())return;
  clearFeedback();draft=draftGuard=null;draftBaseline=false;draftOwner=current();note.value='';note.setCustomValidity('');draftStatus.textContent='';
  try{
   // A positional selector disambiguates repeated elements on the selected page.
   draftGuard=capture(draftOwner,[draftOwner.p],path,audit);
   draftBaseline=valid();draft=draftBaseline?structuredClone(baseline.data):draftGuard.data;
   $('#defectPreview').textContent=JSON.stringify(draft,null,2);
  }catch{$('#defectPreview').textContent=''}
  $('#defectContext').textContent=draftOwner.p.width+' × '+draftOwner.p.height+' px · '+draftOwner.el.localName;
  save.disabled=!draft;$('#defectDetails').open=false;$('#defectDetails').hidden=!draft;
  $('#defectError').hidden=!!draft;$('#defectConsent').hidden=!draft;
  inspector.classList.add('composing');editor.hidden=false;queue.setAttribute('aria-expanded','true');note.focus({preventScroll:true});
 }
 queue.onclick=openComposer;
 $('#cancelDefect').onclick=e=>{if(e.isTrusted)cancelDraft()};
 note.oninput=()=>{note.setCustomValidity('');draftStatus.textContent=''};
 // Keyboard shortcut accepts only a trusted physical event.
 editor.addEventListener('keydown',e=>{
  if(e.isTrusted&&e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.repeat&&!e.isComposing&&!save.disabled){e.preventDefault();submitDraft()}
 });
 $('#defectForm').onsubmit=e=>e.preventDefault();
 save.onclick=e=>{e.preventDefault();if(e.isTrusted)submitDraft()};
 function submitDraft(){
  if(!isEditing()||!draft||save.disabled)return;
  try{
   const now=current();if(now!==draftOwner||(draftBaseline&&!valid()))throw Error();
   const guard=capture(now,[now.p],path,audit);
   if(guard.signature!==draftGuard.signature||guard.nodes.some((n,i)=>n!==draftGuard.nodes[i]))throw Error();
  }catch{staleDraft();note.focus({preventScroll:true});return}
  const description=note.value.trim();
  if(!description){note.setCustomValidity('Опишите, что нужно исправить.');note.reportValidity();note.focus();return}
  defects.push({...draft,description});cancelDraft();renderBasket();confirmSaved();
 }
 return {pin,isEditing,warnEditing,staleDraft,cancelDraft,openComposer,async respond(nonce){
  let data=null;
  const item=defects[0];
  if(approved){
   if(valid()){data=baseline.data;revoke()}else reset();
  }
  const queued=!data&&item;
  if(queued)data={...item,remainingDefects:defects.length-1};
  const reply=await fetch('selection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nonce,data})});
  if(queued&&reply.ok){
   const index=defects.indexOf(item);
   if(index>=0)defects.splice(index,1);
   renderBasket(defects.length?'Дефект прочитан агентом.':'Все дефекты прочитаны агентом.');
  }
 }};
}
