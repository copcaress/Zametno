const interactive='button,a[href],input,textarea,select,summary,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=option],[role=combobox],[aria-expanded],[data-lab-key],[data-testid],[onclick]';
const keyAttrs=['data-lab-key','data-testid','data-test','data-cy','id'];
const sensitive=/password|passcode|secret|token|otp|one.time|credit|cc-|cvv|cvc|ssn|passport|phone|card|pin|email|address|login|user.?name/i;
const compact=v=>String(v||'').trim().replace(/\s+/g,' ').slice(0,160);
function safe(el){
 if(!el||el.disabled||el.closest('[inert],[aria-disabled=true],[data-lab-sync=off],[contenteditable=true]'))return false;
 if(el.matches('input,textarea,select')){
   if(!['text','search','number','range','checkbox','radio','textarea','select-one'].includes(el.type))return false;
   if(sensitive.test([el.name,el.id,el.autocomplete,el.placeholder,el.ariaLabel,el.labels?.[0]?.textContent].join(' ')))return false;
 }
 if(el.matches('a')&&(!/^https?:/.test(el.protocol)||el.origin!==location.origin||el.target||el.hasAttribute('download')))return false;
 if(el.form&&['submit','reset','image'].includes(el.type))return false;
 return true;
}
function nameOf(el){
 const labelled=el.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>el.ownerDocument.getElementById(id)?.textContent).join(' ');
 return compact(el.getAttribute('aria-label')||labelled||el.labels?.[0]?.textContent||el.placeholder||el.name||el.title||el.innerText);
}
const scopeSelector='dialog,[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tablist],[data-lab-scope]';
function key(el){
 const attr=keyAttrs.find(k=>el.getAttribute(k));
 return attr?'['+attr+'="'+CSS.escape(el.getAttribute(attr))+'"]':'';
}
function scopeOf(el){
 const region=el.parentElement?.closest(scopeSelector);
 if(!region)return '';
 return region.getAttribute('data-lab-scope')||key(region)||region.getAttribute('aria-labelledby')||region.getAttribute('aria-label')||region.getAttribute('role')||region.tagName;
}
function identity(el){
 return {tag:el.tagName,type:el.type,role:el.getAttribute('role'),key:key(el),scope:scopeOf(el),name:nameOf(el)};
}
function available(el){
 return !!el.getClientRects().length&&(!el.checkVisibility||el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
}
function match(doc,sig,scroll=false){
 const list=doc.querySelectorAll(sig.key||interactive);
 let found;
 for(const el of list){
   if(el.tagName!==sig.tag||!safe(el)||!available(el))continue;
   if(!scroll&&(el.type!==sig.type||el.getAttribute('role')!==sig.role||scopeOf(el)!==sig.scope||nameOf(el)!==sig.name))continue;
   if(found)return null;
   found=el;
 }
 return found;
}
function route(doc){return doc?.location.href}
function setField(el,value){
 const w=el.ownerDocument.defaultView;
 const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')?.set;
 if(!setter)return false;
 setter.call(el,value);
 el.dispatchEvent(new w.Event('input',{bubbles:true}));
 if(el.tagName==='SELECT')el.dispatchEvent(new w.Event('change',{bubbles:true}));
 return true;
}

// Keep signal values inside the board. Only statuses and counts go to MCP.
const landmarks='form[id],dialog,[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[popover],details,[data-lab-step],[id][aria-hidden],[role=tabpanel],[data-step],[aria-current=step]';
function signals(doc){
 const out=new Map();
 for(const el of doc.querySelectorAll(landmarks)){
   const id=key(el)||el.getAttribute('aria-labelledby')||el.getAttribute('aria-label')||
     (el.matches('details')?el.querySelector('summary')?.textContent:'')||
     (el.hasAttribute('data-lab-step')?'lab-step':'')||el.getAttribute('data-step')||
     (el.matches('dialog,[role=dialog],[role=menu]')?'anonymous':'');
   if(!id)continue;
   const name=el.tagName+'/'+(el.getAttribute('role')||'')+'/'+id;
   if(out.has(name)){out.set(name,null);continue}
   if(el.matches('details,dialog'))out.set(name,el.open);
   else if(el.hasAttribute('data-lab-step'))out.set(name,el.getAttribute('data-lab-step'));
   else if(el.getAttribute('aria-current')==='step')out.set(name,true);
   else if(el.hasAttribute('aria-hidden'))out.set(name,el.getAttribute('aria-hidden')!=='true');
   else{
     const r=el.getBoundingClientRect();
     out.set(name,available(el)&&r.bottom>0&&r.right>0&&r.top<doc.defaultView.innerHeight&&r.left<doc.defaultView.innerWidth);
   }
 }
 return out;
}
function controlState(el){
 if(!el?.isConnected)return null;
 if(el.matches('input,textarea,select'))return ['checkbox','radio'].includes(el.type)?el.checked:el.value;
 if(el.matches('summary'))return el.parentElement.open;
 const attrs=['aria-expanded','aria-pressed','aria-selected','aria-checked','data-state'];
 return attrs.some(k=>el.hasAttribute(k))?JSON.stringify(attrs.map(k=>el.getAttribute(k))):null;
}
function hit(doc,el){
 const r=el.getBoundingClientRect(),w=doc.defaultView;
 const x=(Math.max(0,r.left)+Math.min(w.innerWidth,r.right))/2;
 const y=(Math.max(0,r.top)+Math.min(w.innerHeight,r.bottom))/2;
 if(x<0||y<0||x>=w.innerWidth||y>=w.innerHeight)return false;
 return el.contains(doc.elementFromPoint(x,y));
}

let seq=0,latest=null;
export function cancelMirror(p){
 clearTimeout(p.retry);p.queue=[];p.follow=null;p.reason='';p.syncState='idle';
}
// Recovery is explicit and must invalidate stale queued work without changing
// which screens participate. Membership switches use exactly the same fence.
export function prepareMirrorRecovery(p,panes){
 p.membership=(p.membership||0)+1;
 if(latest?.source===p){
   clearTimeout(latest.timer);latest=null;
 }else if(latest?.panes.includes(p)){
   latest.panes=latest.panes.filter(peer=>peer!==p);
   if(latest.targets.delete(p))latest.applied--;
 }
 cancelPending(p,'Участие изменено');
 for(const peer of panes){
   if(peer.queue?.some(job=>job.source===p))cancelPending(peer,'Источник исключён');
 }
 cancelMirror(p);
}
export function changeMembership(p,panes){
 p.excluded=!p.excluded;
 prepareMirrorRecovery(p,panes);
}
export function stopMirror(panes){
 seq++;clearTimeout(latest?.timer);latest=null;
 for(const p of panes)cancelMirror(p);
}
function cancelPending(p,reason){
 clearTimeout(p.retry);
 for(const job of p.queue||[])job.finish(false,reason);
 p.queue=[];
}
const normalWait=1800,fieldWait=4000;
const unconfirmedEdit='Ввод не подтверждён';
function drain(p){
 clearTimeout(p.retry);
 while(p.queue?.length){
   const job=p.queue[0];
   let result;
   const current=job.current();
   if(!current||performance.now()>job.deadline){
     cancelPending(p,current?job.reason||'Истекло время ожидания':'Документ изменён');
     return;
   }
   try{result=job.tryApply(p)}catch{result='Ошибка взаимодействия'}
   if(result!==true&&result!=='Ошибка взаимодействия'&&result!==unconfirmedEdit&&performance.now()<job.deadline){
     job.reason=result;
     p.reason='Ожидает элемент';p.syncState='waiting';
     p.retry=setTimeout(()=>drain(p),60);
     return;
   }
   p.queue.shift();
   if(result===true)job.finish(true);
   else{
     job.finish(false,result);
     cancelPending(p,'Пропущен предыдущий шаг');
     return;
   }
 }
}
function queue(p,job){
 p.queue??=[];
 if(p.queue.length>=32){cancelPending(p,'Очередь переполнена');job.finish(false,'Очередь переполнена');return}
 if(job.field&&p.queue.at(-1)?.field===job.field){
   p.queue.pop().finish(false,'Ввод обновлён');
 }
 p.queue.push(job);
 if(p.queue.length===1)drain(p);
}

function check(batch){
 if(latest!==batch||!batch.enabled()||batch.source.doc!==batch.doc||!batch.el.ownerDocument.defaultView)return;
 const elapsed=performance.now()-batch.start;
 const expected=controlState(batch.el);
 const field=['input','change'].includes(batch.kind)||['checkbox','radio'].includes(batch.el.type);
 const verifyControl=expected!==null&&(field||expected!==batch.original);
 const after=batch.before?signals(batch.doc):new Map();
 const changed=[];
 for(const k of new Set([...after.keys(),...(batch.before?.keys()||[])])){
   const v=after.get(k)??false;
   if(v!==(batch.before?.get(k)??false))changed.push([k,v]);
 }
 const observable=verifyControl||changed.length>0;
 const results=[];
 let verified=0,diverged=0;
 const dialog=changed.find(([key])=>key.startsWith('DIALOG/'));
 const describe=v=>v===true?'open':v===false?'closed':'unknown';
 for(const other of batch.panes){
   if(other===batch.source)continue;
   const applied=batch.targets.has(other),to=batch.targets.get(other);
   let equal=false,actual='unknown';
   const wanted=dialog?describe(dialog[1]):observable?'match':'unknown';
   try{
     if(observable&&other.doc&&other.frame.contentDocument===other.doc&&route(other.doc)===route(batch.doc)){
       const peer=changed.length?signals(other.doc):null;
       equal=(!verifyControl||expected===controlState(to?.isConnected?to:match(other.doc,batch.sig)))&&
         changed.every(([k,v])=>(peer.get(k)??false)===v);
       actual=dialog?describe(peer.get(dialog[0])):equal?'match':'different';
     }
   }catch{}
   if(applied){
     other.reason='';
     if(equal){verified++;other.syncState='verified'}
     else if(observable&&elapsed>=2200){
       diverged++;other.reason='Состояние отличается';other.syncState='diverged';
     }else other.syncState=observable?'checking':'applied';
   }
   const state=applied&&!observable?'unknown':other.syncState;
   const reason=state==='unknown'?'Нет наблюдаемого изменения':other.reason||'';
   results.push({id:other.id,state,expected:wanted,actual,reason});
 }
 const summary={seq:batch.seq,verified,diverged,pending:batch.waiting,observable,results};
 const signature=JSON.stringify(summary);
 if(signature!==batch.last){
   batch.last=signature;
   batch.report(batch.kind,batch.source.id,batch.applied,summary);
 }
 if(batch.waiting||(elapsed<2200&&(elapsed<450||!observable||verified<batch.applied))){
   clearTimeout(batch.timer);
   batch.timer=setTimeout(()=>check(batch),elapsed<450?110:260);
 }else latest=null;
}
function begin(p,panes,kind,el,sig,enabled,report){
 clearTimeout(latest?.timer);
 for(const peer of panes){
   if(peer.queue?.some(job=>job.source!==p))cancelPending(peer,'Источник изменён');
 }
 p.reason='';p.syncState='source';
 const doc=p.doc;
 const batch=latest={seq:++seq,kind,el,doc,sig,source:p,panes,enabled,report,start:performance.now(),
   original:controlState(el),before:kind==='input'?null:signals(doc),waiting:panes.length-1,applied:0,targets:new Map()};
 batch.timer=setTimeout(()=>check(batch),65);
 return batch;
}

function localForm(form,allowed){
 return form.matches('form[id]')&&(allowed||form.dataset.labSync==='local')&&!form.hasAttribute('action')&&!form.target&&
   !form.closest('[data-lab-sync=off]')&&[...form.elements].every(el=>!el.matches('input,textarea,select')||safe(el));
}
export function attachMirror(p,panes,enabled,report,signal,allowForms=()=>false){
 const doc=p.doc;
 const edits=new WeakMap();
 signal.addEventListener('abort',()=>{
   if(latest?.source===p){clearTimeout(latest.timer);latest=null}
   for(const peer of panes){
     if(peer===p||peer.queue?.some(job=>job.source===p))cancelPending(peer,'Документ изменён');
   }
 },{once:true});
 function send(kind,el,submitter=null,prior=null){
   if(!enabled()||!safe(el))return;
   const root=el===doc.scrollingElement,scroll=kind==='scroll',escape=kind==='escape';
   const sig=root?{}:identity(el);
   if(!root&&!sig.key&&(!sig.name||scroll))return;
   const from=route(doc);
   const value=['input','change'].includes(kind)?el.value:null;
   const checked=el.checked;
   const recover=kind==='input'&&!!sig.key&&['text','number','search','textarea'].includes(el.type)&&
     doc.querySelectorAll(sig.key).length===1;
   const participants=panes.filter(peer=>!peer.excluded);
   const batch=scroll?null:begin(p,participants,kind,el,sig,enabled,report);
   if(prior)batch.before=prior;
   // A blur must not turn a skipped input into a fresh write.
   const edit=kind==='input'?{targets:new WeakMap(),recover}:kind==='change'?edits.get(el):null;
   if(kind==='input')edits.set(el,edit);
   if(kind==='change')edits.delete(el);
   for(const other of participants){
     if(p===other)continue;
     if(scroll){
       try{
         const d=other.doc;
         if(!d||other.queue?.length||route(d)!==from||other.frame.contentDocument!==d)continue;
         const to=root?d.scrollingElement:match(d,sig,true);
         if(!to)continue;
         const ratio=(n,total)=>total?n/total:0;
         const top=ratio(el.scrollTop,el.scrollHeight-el.clientHeight)*(to.scrollHeight-to.clientHeight);
         const left=ratio(el.scrollLeft,el.scrollWidth-el.clientWidth)*(to.scrollWidth-to.clientWidth);
         other.muted.set(to,{top,left});
         to.scrollTo({top,left,behavior:'instant'});
       }catch{}
       continue;
     }
     other.syncState='waiting';other.reason='Ожидает элемент';
     const targetDoc=other.doc;
     let to;
     queue(other,{
       source:p,
       current:()=>enabled()&&!signal.aborted&&p.frame.contentDocument===doc&&route(doc)===from&&
         !!targetDoc&&other.frame.contentDocument===targetDoc&&other.doc===targetDoc,
       field:kind==='input'?(sig.key||sig.scope+sig.name):null,
       deadline:batch.start+(edit?.recover?fieldWait:normalWait),
       tryApply(){
         const d=other.doc;
         if(!d||other.frame.contentDocument!==d||route(d)!==from)return 'Другой шаг';
         if(escape){
           const peer=signals(d);
           if([...batch.before].some(([k,v])=>v&&peer.get(k)!==v))return 'Открыт другой слой';
           const dialog=d.querySelector('dialog:modal');
           const target=d.activeElement||d.body;
           const event=new d.defaultView.KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true});
           if(target.dispatchEvent(event)&&dialog?.open){
             if(dialog.requestClose)dialog.requestClose();else dialog.close();
           }
           return true;
         }
         if(kind==='local-step'){
           to=d.getElementById(el.id);
           if(!to||!localForm(to,allowForms())||!available(to))return 'Другой шаг формы';
           const buttons=[...to.elements].filter(b=>b.type==='submit'&&!b.disabled);
           const matches=submitter?buttons.filter(b=>b.id===submitter.id&&nameOf(b)===nameOf(submitter)):[];
           if(submitter&&matches.length!==1)return 'Нет однозначной кнопки формы';
           // Synthetic submit has no browser navigation or native form submission.
           to.dispatchEvent(new d.defaultView.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:matches[0]||null}));
           return true;
         }
         if(kind==='change'&&edit&&!edit.targets.has(d))return unconfirmedEdit;
         to=match(d,sig);
         if(!to)return 'Нет однозначной цели';
         if(kind==='input'){
           // Extend the wait only for a unique, empty field. Never re-dispatch an applied edit.
           if(performance.now()-batch.start>=normalWait){
             if(!recover||!el.isConnected||!safe(el)||el.value!==value||d.querySelectorAll(sig.key).length!==1)return 'Ввод устарел';
             if(to.value===value)return true;
             if(to.value||to.readOnly)return 'Поле уже заполнено или недоступно';
           }
           return setField(to,value)||'Поле недоступно';
         }
         if(kind==='change'){
           if(edit&&(edit.targets.get(d)!==to||to.value!==value))return unconfirmedEdit;
           if(to.value!==value&&!setField(to,value))return 'Поле недоступно';
           to.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));
           return true;
         }
         if(!hit(d,to))return 'Элемент перекрыт';
         // Don't invert an already aligned toggle after a delayed render.
         if(el.isConnected&&batch.original!==null&&controlState(el)!==batch.original&&
           controlState(to)===controlState(el))return true;
         if(!['checkbox','radio'].includes(el.type)||checked!==to.checked)to.click();
         return true;
       },
       finish(ok,reason){
         batch.waiting--;
         if(ok){
           batch.applied++;batch.targets.set(other,to);
           if(kind==='input')edit.targets.set(targetDoc,to);
         }
         other.reason=reason||'';other.syncState=ok?'applied':'skipped';
         if(!batch.waiting&&batch===latest){
           clearTimeout(batch.timer);
           batch.timer=setTimeout(()=>check(batch),65);
         }
       }
     });
   }
 }
 const on=(name,fn)=>doc.addEventListener(name,fn,{capture:true,passive:true,signal});
 on('submit',e=>{
   const form=e.target;
   if(!enabled()||!e.isTrusted||form.hasAttribute('action')||form.target||
      form.closest('[data-lab-sync=off]')||[...form.elements].some(el=>el.matches('input,textarea,select')&&!safe(el)))return;
   if(localForm(form,allowForms())){
     // Only JS-handled steps. Never multiply a native form submission.
     const before=route(doc);
     const original=signals(doc);
     const gate=seq,membership=p.membership;
     const deadline=performance.now()+1700;
     function followLocal(){
       if(membership!==p.membership||!enabled()||signal.aborted||gate!==seq||!e.defaultPrevented||before!==route(doc))return;
       const next=signals(doc);
       const changed=!form.isConnected||!available(form)||
         [...next].some(([k,v])=>v!==null&&v!==(original.get(k)??false));
       if(form.dataset.labSync==='local'||changed){
         p.follow=null;
         send('local-step',form,e.submitter,original);
       }else if(performance.now()<deadline)setTimeout(followLocal,80);
     }
     setTimeout(followLocal,0);
   }
   const before=route(doc);
   const peers=panes.filter(other=>!other.excluded&&other!==p&&other.doc&&route(other.doc)===before)
     .map(other=>({other,doc:other.doc,membership:other.membership}));
   const ticket=p.follow={before,peers,expires:Date.now()+8000,event:e};
   const gate=seq;
   setTimeout(()=>{
     if(p.follow===ticket&&enabled()&&!signal.aborted&&gate===seq&&route(doc)===before){
       report('form',p.id,0,{singleSubmission:true});
     }
   },2000);
   setTimeout(()=>{if(p.follow===ticket)p.follow=null},8100);
 });
 on('click',e=>{
   if(!e.isTrusted||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
   const el=e.target.closest?.(interactive);
   if(el&&!el.matches('select,textarea,input:not([type=checkbox],[type=radio],[type=button])'))send('click',el);
 });
 on('keydown',e=>{
   if(e.isTrusted&&!e.repeat&&!e.isComposing&&e.key==='Escape'&&enabled()&&safe(e.target))send('escape',doc.scrollingElement);
 });
 on('input',e=>{
   if(e.isTrusted&&!e.isComposing&&e.target.matches('select,textarea,input:not([type=checkbox],[type=radio])'))send('input',e.target);
 });
 on('change',e=>{
   if(e.isTrusted&&e.target.matches('textarea,input:not([type=checkbox],[type=radio],[type=button])'))send('change',e.target);
 });
 on('compositionend',e=>{if(e.isTrusted&&e.target.matches('input,textarea'))send('input',e.target)});
 const scheduled=new Set();
 on('scroll',e=>{
   const el=e.target===doc?doc.scrollingElement:e.target;
   const old=p.muted.get(el);
   p.muted.delete(el);
   if(old&&Math.abs(old.top-el.scrollTop)<1.5&&Math.abs(old.left-el.scrollLeft)<1.5)return;
   if(!enabled()||scheduled.has(el))return;
   const membership=p.membership;
   scheduled.add(el);
   requestAnimationFrame(()=>{scheduled.delete(el);if(membership===p.membership&&!signal.aborted)send('scroll',el)});
 });
}
export function followSubmission(p,panes,enabled,report){
 const ticket=p.follow;
 p.follow=null;
 if(!enabled||!ticket||!ticket.event.defaultPrevented||ticket.expires<Date.now())return;
 const dest=new URL(p.doc.location.href);
 if(dest.origin!==location.origin||dest.search||dest.hash||dest.href===ticket.before||
    dest.pathname.startsWith(location.pathname.split('/').slice(0,2).join('/')+'/')||dest.pathname.startsWith('//'))return;
 let moved=0;
 for(const {other,doc,membership} of ticket.peers){
   if(other.excluded||membership!==other.membership||!panes.includes(other)||other.doc!==doc)continue;
   try{
     if(other.frame.contentDocument!==other.doc||other.doc.location.href!==ticket.before)continue;
     cancelMirror(other);
     other.frame.contentWindow.location.assign(dest.href);
     moved++;
   }catch{other.reason='Не удалось перейти';other.syncState='skipped'}
 }
 report('navigation',p.id,moved);
}
