import {ltext} from './locale.mjs';
import {consent} from './scenario-consent.mjs';
const labels={waiting:'Проверяем',verified:'Подтверждено',skipped:'Не проверено',error:'Не удалось проверить'};
function visible(el){
 if(!el?.isConnected||!el.getClientRects().length)return false;
 const rect=el.getBoundingClientRect();
 if(!rect.width||!rect.height||el.closest('[hidden],[inert],[aria-hidden=true]'))return false;
 for(let node=el;node;node=node.parentElement){
   const style=node.ownerDocument.defaultView.getComputedStyle(node);
   if(style.visibility!=='visible'||style.display==='none'||style.contentVisibility==='hidden'||+style.opacity===0)return false;
 }
 return true;
}
function safe(button){
 return button instanceof button.ownerDocument.defaultView.HTMLButtonElement&&
   button.getAttribute('type')==='button'&&!button.form&&
   !button.closest('form,a,label,[form],[formaction],[disabled],:disabled,[aria-disabled=true],[popovertarget],[commandfor]')&&
   !button.isContentEditable&&button.ownerDocument.defaultView.getComputedStyle(button).pointerEvents!=='none';
}

export function scenarioMenu(config,panes,connect,stop,inspecting){
 const menu=document.querySelector('#scenarios'),summary=menu.querySelector('summary');
 const output=document.querySelector('#scenarioStatus'),buttons=menu.querySelector('div');
 const items=config.scenarios||[];
 let selected=null;
 const approval=config.revision?consent(config,panes,choose,()=>selected,observed):null;
 function observed(p){
   if(!selected||!p.scenario||p.result.dataset.state!=='verified'||p.frame.contentDocument!==p.doc||
      p.doc.URL!==new URL(config.path,location.origin).href)return false;
   const targets=p.doc.querySelectorAll('[data-lab-key="'+selected.final.target+'"]');
   return targets.length===1&&visible(targets[0]);
 }
 function evidence(){
   if(!selected||!config.revision)return;
   if(!panes.every(observed))throw Error('Incomplete scenario');
   return {id:selected.id,version:config.revision,initial:selected.initial.target,
     observed:selected.final.target,widths:panes.map(p=>p.width)};
 }
 function update(){
   if(!selected)return;
   const count=state=>panes.filter(p=>p.result?.dataset.state===state).length;
   ltext(output,selected.name+' · проверено '+count('verified')+'/'+panes.length+
     (count('waiting')?' · в процессе '+count('waiting'):'')+' · синхронизация приостановлена',
     selected.name+' · verified '+count('verified')+'/'+panes.length+
     (count('waiting')?' · in progress '+count('waiting'):'')+' · sync paused');
 }
 function show(p,state,message,reason=({waiting:'pending',verified:'observed'})[state]||'unavailable'){
   p.result.dataset.state=state;
   p.result.dataset.reason=reason;
   ltext(p.result,labels[state]+' · '+message);
   update();
 }
 function cancel(p){
   if(!p.scenario)return;
   clearTimeout(p.scenario.timer);
   p.scenario=null;p.frame.onload=()=>connect(p);
   show(p,'skipped','Шаг '+p.step+' · изменилась страница','changed');
 }
 function fresh(p){
   const old=p.frame,frame=old.cloneNode(false);
   old.onload=null;p.controller?.abort();clearTimeout(p.timer);
   p.doc=null;p.state='loading';p.frame=frame;
   frame.hidden=false;frame.inert=inspecting();frame.src=config.path;
   frame.onload=()=>connect(p);
   old.replaceWith(frame);
   return frame;
 }
 function start(p,item){
   const frame=fresh(p),job=p.scenario={};
   // Identity belongs to one generation of one pane. Retire the entire document on switch.
   const steps=[...(item.prepare?[{op:'prepare',target:item.prepare,timeoutMs:5000}]:[]),
     item.initial,...item.steps,item.final];
   let index=0,deadline,doc,opened=false;
   p.step=0;
   show(p,'waiting','Загружаем страницу');
   const current=()=>p.scenario===job&&frame.isConnected&&p.frame===frame;
   function finish(state,message,reason){
     clearTimeout(job.timer);
     show(p,state,'Шаг '+p.step+' · '+message,reason);
   }
   job.timer=setTimeout(()=>{
     if(current()){frame.onload=()=>connect(p);finish('error','Страница не загрузилась вовремя','timeout');p.scenario=null}
   },10000);
   frame.onload=()=>{
     if(!current())return;
     clearTimeout(job.timer);
     frame.onload=()=>connect(p);
     p.scenario=null;connect(p);p.scenario=job;
     doc=p.doc;
     if(!doc||doc.location.href!==new URL(config.path,location.origin).href)return finish('error','Открылась другая страница','changed');
     doc.defaultView.addEventListener('pagehide',()=>{if(current())cancel(p)},{once:true});
     next();
   };
   function next(){
     if(!current())return;
     const step=steps[index++];
     p.step=index;
     deadline=performance.now()+step.timeoutMs;
     show(p,'waiting','Шаг '+index+' · '+(step.op==='prepare'?'подготовка к тесту':step.target));
     poll(step);
   }
   function poll(step){
     if(!current())return;
     try{
       if(frame.contentDocument!==doc||doc.location.href!==new URL(config.path,location.origin).href)return cancel(p);
       const fixture=step.op==='prepare';
       const matches=doc.querySelectorAll('['+(fixture?'data-lab-fixture':'data-lab-key')+'="'+step.target+'"]');
       if(matches.length>1)return finish('skipped','Найдено несколько подходящих элементов','ambiguous');
       const el=matches[0],ready=visible(el);
       if(performance.now()>=deadline){
         if(!el&&step.op!=='visible')return finish('skipped','Элемент не найден','missing');
         return finish('error',el?'Элемент не появился вовремя':'Не дождались нужного состояния','timeout');
       }
       if(!ready){
         job.timer=setTimeout(()=>poll(step),40);
         return;
       }
       if(step===item.initial){
         // Local only. Compare the actual pre-action state even if the final DOM is identical.
         const snapshot=JSON.stringify([...doc.querySelectorAll('body,body *')].map(n=>[
           n.localName,[...n.attributes].filter(a=>a.name!=='style').map(a=>[a.name,a.value]),
           n.matches('script,style')?null:[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.data),
           n.value,n.checked,n.selected,visible(n)
         ]));
         job.initial=crypto.subtle.digest('SHA-256',new TextEncoder().encode(snapshot))
          .then(bytes=>[...new Uint8Array(bytes)],()=>null);
       }
       if(step.op!=='visible'){
         if(!fixture&&!opened){
           const previous=doc.querySelectorAll('[data-lab-key="'+item.final.target+'"]');
           if(previous.length>1||visible(previous[0]))return finish('skipped','Итог уже виден или найдено несколько подходящих элементов','ambiguous');
           opened=true;
         }
         if(!safe(el))return finish('skipped','Кнопка недоступна для сценария','unsafe');
         el.click();
       }
       if(!current())return;
       if(index===steps.length)return finish('verified',step.target);
       job.timer=setTimeout(next,0);
     }catch{if(current())finish('error','Не удалось продолжить проверку')}
   }
 }
 function choose(item){
   menu.open=false;summary.focus();
   selected=item;stop();
   document.querySelector('#sync').disabled=!!item;
   output.hidden=!item;
   for(const button of buttons.children)button.setAttribute('aria-pressed',String(button.value===(item?.id||'')));
   for(const p of panes){
     cancel(p);
     if(item)start(p,item);
     else{
       fresh(p);p.result.remove();ltext(p.result,'');delete p.result.dataset.state;delete p.result.dataset.reason;
     }
     if(item)p.row.querySelector('button').append(p.result);
   }
 }
 if(config.scenarios===null){
   output.hidden=false;ltext(output,'Сценарии недоступны. Проверьте настройки проекта и разрешения.');
 }
 menu.hidden=!items.length;
 for(const item of [null,...items]){
   const button=document.createElement('button');
   button.className='ui-button';button.dataset.variant='ghost';button.dataset.size='sm';
   if(item)button.textContent=item.name;else ltext(button,'Ручной режим');
   button.value=item?.id||'';
   button.setAttribute('aria-pressed',String(!item));
   button.onclick=e=>{
     if(item&&approval){if(e.isTrusted)approval.review(item);return}
     if(item||selected)choose(item);else{menu.open=false;summary.focus()}};
   buttons.append(button);
 }
 menu.onkeydown=e=>{
   if(e.key==='Escape'){menu.open=false;summary.focus()}
   if(['ArrowDown','ArrowUp'].includes(e.key)){
     e.preventDefault();menu.open=true;
     const list=[...buttons.children],i=list.indexOf(e.target);
     list[i<0?0:(i+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].focus();
   }
 };
 return {cancel,update,evidence,revoke:approval?.revoke,respond:approval?.respond,get active(){return !!selected},mount(p){
   if(!items.length)return;
   p.result=document.createElement('small');p.result.className='scenario-result';
   if(selected)show(p,'skipped','Новый экран. Запустите сценарий снова');
 }};
}
