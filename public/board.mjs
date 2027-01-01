import {initLocale,locale,t,ltext,lattr,loption,originalAttr,clearAttr} from './locale.mjs';
import {initTour} from './tour.mjs';
import {scenarioMenu} from './scenario-runner.mjs';
import {sharing,path} from './selection.mjs';
import {profiles,layout} from './profiles.mjs';
import {baseline} from './devices.js';
import {auditDocument} from './audit.mjs';
import {attachMirror,followSubmission,stopMirror,cancelMirror,changeMembership,prepareMirrorRecovery} from './mirror.mjs';
const $=s=>document.querySelector(s);
const config=await (await fetch('config')).json();
initLocale(config.uiPrefs?.locale);
const panes=config.panes;
let ignored=config.ignored;
const hiddenFinding=f=>ignored.some(([code,selector])=>code===f.code&&selector===f.selector);
async function toggleFinding(button,code,selector,hide){
 button.disabled=true;
 try{
   const response=await fetch('ignore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,selector,hide})});
   if(!response.ok)throw Error();
   ignored=await response.json();
   rendered=undefined;
   for(const pane of panes)schedule(pane);
   findings();
 }catch{button.disabled=false;ltext(button,'Не удалось сохранить. Повторить')}
}
let active=0,sync=false,focus=0,selected=null,lastAction=null,command=0,sending=false,dirty=false;
const scenarios=scenarioMenu(config,panes,connect,()=>{
 stopMirror(panes);lastAction=null;status();
},()=>inspecting);
const canvas=$('main'),aside=$('aside');
$('.project strong').textContent=config.project;
const surface=$('#canvas'),catalog=$('#catalog'),diagnostics=$('#diagnostics');
// Only pointer-triggered workspace changes need motion; shortcuts stay immediate.
let keyboardMotion=false;
document.addEventListener('keydown',()=>{keyboardMotion=true;document.body.classList.add('keyboard-motion');stopWorkspaceMotion()},true);
document.addEventListener('pointerdown',()=>{keyboardMotion=false;document.body.classList.remove('keyboard-motion')},true);
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const motionEase='cubic-bezier(.23,1,.32,1)';
const workspaceAnimations=new Map();
function stopWorkspaceMotion(){
 for(const a of workspaceAnimations.values())a.cancel();
 workspaceAnimations.clear();
 aside.classList.remove('panel-leaving');
}
function playWorkspaceMotion(element,keyframes,duration,done){
 const animation=element.animate(keyframes,{duration,easing:motionEase});
 workspaceAnimations.set(element,animation);
 animation.onfinish=()=>{
   if(workspaceAnimations.get(element)!==animation)return;
   workspaceAnimations.delete(element);done?.();
 };
}
reduceMotion.addEventListener('change',()=>{if(reduceMotion.matches)stopWorkspaceMotion()});
function workspaceMotion(change,enabled=true){
 const mini=$('#collapsedPanel'),dock=$('.board-tools');
 if(!enabled||keyboardMotion||reduceMotion.matches){stopWorkspaceMotion();change();return}
 const wasOpen=!aside.hidden,section=diagnostics.hidden?catalog:diagnostics;
 const wasLeaving=aside.classList.contains('panel-leaving');
 const previousOpacity=aside.hidden&&!wasLeaving?0:Number(getComputedStyle(aside).opacity);
 const previousPanelTransform=aside.hidden&&!wasLeaving?'none':getComputedStyle(aside).transform;
 const beforeDock=dock.getBoundingClientRect();
 const before=new Map(panes.filter(p=>p.tile&&!p.tile.inert&&!p.tile.classList.contains('off')).map(p=>[p,{tile:p.tile.getBoundingClientRect(),frame:p.frame.getBoundingClientRect(),handle:p.handle.getBoundingClientRect()}]));
 stopWorkspaceMotion();change();
 const isOpen=!aside.hidden,newSection=diagnostics.hidden?catalog:diagnostics;
 const afterDock=dock.getBoundingClientRect(),dx=beforeDock.x-afterDock.x,dy=beforeDock.y-afterDock.y;
 const drawer=matchMedia('(max-width:740px)').matches;
 const panelStart=drawer&&isOpen?(wasLeaving?previousPanelTransform:'translateY(12px)'):'none';
 if(wasOpen!==isOpen||wasLeaving){
   if(isOpen){
     playWorkspaceMotion(aside,[{opacity:previousOpacity,transform:panelStart},{opacity:1,transform:'none'}],180);
   }else{
     // The actual panel exits, but is already logically hidden, inert and has
     // no pointer events. Never clone controls or retain a second interactive rail.
     aside.classList.add('panel-leaving');
     const start=drawer?previousPanelTransform:'none';
     const end=drawer?'translateY(12px)':'none';
     playWorkspaceMotion(aside,[{opacity:previousOpacity,transform:start},{opacity:0,transform:end}],120,()=>aside.classList.remove('panel-leaving'));
     playWorkspaceMotion(mini,[{opacity:0},{opacity:1}],150);
   }
 }else if(isOpen&&section!==newSection){
   playWorkspaceMotion(newSection,[{opacity:.55},{opacity:1}],145);
 }
 if(Math.abs(dx)+Math.abs(dy)>1){
   // On a narrow viewport the dock must never travel over the drawer's controls.
   // Reposition its hit area immediately and animate only a short settling offset.
   const travel=drawer?Math.max(-4,Math.min(4,dy)):dy;
   playWorkspaceMotion(dock,[{translate:`${dx}px ${travel}px`},{translate:'0px 0px'}],180);
 }
 // FLIP keeps actual device CSS dimensions, viewport state and the camera
 // snapshot intact; only the composited presentation of a surviving tile moves.
 for(const p of panes){
   if(!p.tile||p.tile.inert||p.tile.classList.contains('off'))continue;
   const prior=before.get(p),old=prior?.tile,next=p.tile.getBoundingClientRect();
   if(!old){
     for(const el of [p.tile,p.handle])playWorkspaceMotion(el,[{opacity:.6},{opacity:1}],130);
     continue;
   }
   if(!next.width||!next.height||!old.width||!old.height)continue;
   const finalFrame=p.frame.getBoundingClientRect(),oldFrame=prior.frame;
   // Align the device viewport rather than the article's fixed 24px title bar;
   // title padding/rounding would otherwise detach the sibling resize handle.
   const frameReady=finalFrame.width&&finalFrame.height&&oldFrame.width&&oldFrame.height;
   const sx=frameReady?oldFrame.width/finalFrame.width:old.width/next.width;
   const sy=frameReady?oldFrame.height/finalFrame.height:old.height/next.height;
   const x=frameReady?oldFrame.x-next.x-(finalFrame.x-next.x)*sx:old.x-next.x;
   const y=frameReady?oldFrame.y-next.y-(finalFrame.y-next.y)*sy:old.y-next.y;
   if(Math.abs(x)+Math.abs(y)+Math.abs(sx-1)*100+Math.abs(sy-1)*100<1)continue;
   playWorkspaceMotion(p.tile,[{transformOrigin:'top left',transform:`translate(${x}px,${y}px) scale(${sx},${sy})`},{transformOrigin:'top left',transform:'none'}],180);
   // The resize control is a sibling, not inside the transformed tile. Start
   // from its own actual presentation rect so reversal cannot strand the bar.
   const handle=p.handle.getBoundingClientRect(),previous=prior.handle;
   if(handle.width&&handle.height&&previous.width&&previous.height){
     playWorkspaceMotion(p.handle,[{transformOrigin:'top left',transform:`translate(${previous.x-handle.x}px,${previous.y-handle.y}px) scaleY(${previous.height/handle.height})`},{transformOrigin:'top left',transform:'none'}],180);
   }
 }
}

const media=matchMedia('(max-width:980px)');
let mode='all',manual=null,scale=1,nextId=Math.max(...panes.map(p=>p.id))+1;
const type=p=>p.width<600?'phone':p.width<1100?'tablet':'web';
const groups=['phone','tablet','web'];
const rank=p=>baseline.findIndex(d=>d.width===p.width&&d.height===p.height);
const order=panes.slice();
if(!config.restored)order.sort((a,b)=>groups.indexOf(type(a))-groups.indexOf(type(b))||(rank(a)<0?99:rank(a))-(rank(b)<0?99:rank(b)));
const visible=()=>order.filter(p=>mode==='all'||mode===type(p));
const picked=new Set(),offsets=new Map();
const originalKey='zametno:original-widths:'+location.pathname;
let originalWidths={};
try{const saved=JSON.parse(sessionStorage.getItem(originalKey)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))originalWidths=saved}catch{}
function rememberOriginal(p){
 const saved=originalWidths[p.id];
 p.originalWidth=saved?.height===p.height&&Number.isInteger(saved.width)&&saved.width>=240&&saved.width<=2560?saved.width:p.width;
 originalWidths[p.id]={width:p.originalWidth,height:p.height};
 storeOriginals();
}
function storeOriginals(){try{sessionStorage.setItem(originalKey,JSON.stringify(originalWidths))}catch{}}

let comparing=false,restoreSide=false,gridView=null;
const undoStack=[];
function recordUndo(action){
 undoStack.push(action);
 if(undoStack.length>40)undoStack.shift();
}
function undoCanvas(){
 const action=undoStack.pop();
 if(action)action();
 return !!action;
}
function offsetsBefore(list){
 return list.map(p=>[p,offsets.has(p)?{...offsets.get(p)}:null]);
}
function restoreOffsets(before){
 for(const [p,delta] of before){
   if(!panes.includes(p))continue;
   if(delta)offsets.set(p,delta);else offsets.delete(p);
 }
 position();
}
function rememberGrid(){
 if(!focus&&!comparing)gridView={manual,x:offsetX,y:offsetY,sidebar:!aside.hidden};
}
function shiftPane(p,dx,dy){
 const prev=offsets.get(p)||{x:0,y:0};
 offsets.set(p,{x:prev.x+dx/scale,y:prev.y+dy/scale});
}
let saving=Promise.resolve(),saveVersion=0;
function saveLayout(){
 const body=JSON.stringify(order.map(({id,width,height})=>({id,width,height})));
 const label=$('#saved'),version=++saveVersion;
 ltext(label,'Сохраняем расположение…');label.dataset.state='pending';
 saving=saving.then(async()=>{
   const r=await fetch('layout',{method:'POST',body,keepalive:true});
   // Consume the response before queuing another write to release Chromium's keepalive quota.
   const ack=await r.json();
   if(!r.ok||ack.ok!==true)throw Error();
   if(version===saveVersion){ltext(label,'Расположение сохранено');label.dataset.state='saved';}
 }).catch(()=>{if(version===saveVersion){ltext(label,'Не удалось сохранить расположение');label.dataset.state='error';}});
}
// Keep protocol reasons stable. These descriptions belong only to the local UI.
let refreshSyncDialog=null;
const syncReasons={
 'Ожидает элемент':'Ждём ответ от экрана',
 'Состояние отличается':'Состояние экрана отличается',
 'Нет однозначной цели':'Не удалось найти нужный элемент',
 'Другой шаг':'На экране открыта другая страница',
 'Открыт другой слой':'На экране открыто другое окно',
 'Другой шаг формы':'На экране открыта другая форма',
 'Нет однозначной кнопки формы':'Не удалось найти кнопку формы',
 'Ввод устарел':'Пока экран загружался, содержимое поля изменилось',
 'Поле уже заполнено или недоступно':'Поле уже заполнено или недоступно',
 'Поле недоступно':'Поле недоступно',
 'Элемент перекрыт':'Нужный элемент перекрыт',
 'Документ изменён':'Страница изменилась во время действия',
 'Истекло время ожидания':'Экран не ответил вовремя',
 'Нет наблюдаемого изменения':'Не удалось проверить результат',
 'Не удалось перейти':'Не удалось открыть страницу',
 'Ввод не подтверждён':'Не удалось подтвердить ввод',
 'Ошибка взаимодействия':'Не удалось выполнить действие'
};
const syncDescription=reason=>syncReasons[reason]||'Не удалось повторить действие';
const syncProblem=p=>!!p&&!p.excluded&&(p.syncState==='skipped'||p.syncState==='diverged');
const syncBusy=p=>!!p&&(p.syncState==='waiting'||p.syncState==='checking'||!!p.queue?.length||!!p.recoveryPage);
function paneLabel(p){return p.excluded?'Только вручную':
 p.recoveryPage?'Открываем страницу…':syncProblem(p)?p.syncState==='diverged'?'Состояние экрана отличается':'Не удалось повторить действие':
 p.syncState==='waiting'?'Ждём ответ от экрана':p.syncState==='checking'?'Проверяем результат…':p.recoveryNote||p.label}
function status(){
 const ready=panes.filter(p=>p.state==='ready').length;
 const problems=panes.filter(syncProblem).length;
 const detail=lastAction?.singleSubmission?'форма отправлена с одного экрана':lastAction?.pending?'ожидаем: '+lastAction.pending:problems?'не совпадают: '+problems:
   lastAction?.observable?'подтверждено '+lastAction.verified+'/'+lastAction.results.length:
   lastAction?'результат ещё не подтверждён':'';
 const details=lastAction?.results?.filter(r=>r.state!=='verified').map(r=>{
   const pane=panes.find(p=>p.id===r.id);
   return (pane?pane.width+' × '+pane.height:'Экран '+r.id)+' · '+syncDescription(r.reason);
 });
 lattr($('#status'),'title',details?.join('\n')||'Состояние экранов');
 const state=$('#status'),statusText='Готовы '+ready+' из '+panes.length+(sync&&detail?' · '+detail:'');
 ltext(state,statusText);
 state.dataset.state=panes.some(p=>p.state==='error')?'error':sync&&problems?'warning':ready===panes.length?'ready':'pending';
 const scope=active?panes.filter(p=>p.id===active):visible();
 const issueCount=scope.reduce((n,p)=>n+p.issues.length,0);
 $('#issueCount').textContent=issueCount;
 $('#issues').dataset.count=issueCount;
 lattr($('#issues'),'aria-label','Замечания вёрстки · '+issueCount);
 lattr($('#issues'),'data-tip',active&&scope.length?'Экран '+scope[0].width+' × '+scope[0].height:'Видимые экраны');
 for(const p of panes){
   p.tile?.classList.toggle('skipped',syncProblem(p));
   p.row?.classList.toggle('skipped',syncProblem(p));
   if(p.row){
     const label=p.row.querySelector('.row-main span:last-of-type'),text=paneLabel(p);
     ltext(label,text);
     lattr(p.row,'title',syncProblem(p)?syncDescription(p.reason):text);
     const recover=p.row.querySelector('.sync-recover');
     const actionable=p.excluded||(sync&&syncProblem(p));
     recover.hidden=!actionable;
     const action=p.excluded?'Вернуть в синхронизацию':'Восстановить синхронизацию';
     ltext(recover,action);
     lattr(recover,'aria-label',action+' · '+p.width+' × '+p.height);
   }
 }
 if($('#paneSync').open)refreshSyncDialog?.();
}
function resizeGrid(list,w,h){
 const result=layout(w,h,list,0,manual);
 scale=result.scale;
 canvas.style.width=result.width+'px';canvas.style.height=result.height+'px';
 const byId=new Map(list.map(p=>[p.id,p]));
 for(const box of result.boxes){
   const p=byId.get(box.id);
   // Store manual displacement in canvas units. Keep the viewport and overlays together.
   const delta=!focus&&!comparing&&offsets.get(p);
   if(delta){
     box.x+=delta.x*scale;box.y+=delta.y*scale;
     box.bounds.x+=delta.x*scale;box.bounds.y+=delta.y*scale;
   }
   p.box=box;
   Object.assign(p.tile.style,{left:box.x+'px',top:box.y+'px',width:box.cw+'px',height:box.ch+'px'});
   Object.assign(p.frame.style,{left:box.bounds.x-box.x+'px',top:box.bounds.y-box.y+'px',transform:'scale('+scale+')'});
   Object.assign(p.shield.style,{left:p.frame.style.left,top:p.frame.style.top,transform:p.frame.style.transform,width:p.width+'px',height:p.height+'px'});
   Object.assign(p.handle.style,{left:box.bounds.x+box.bounds.width+'px',top:box.bounds.y+'px',height:box.bounds.height+'px'});
   mark(p);
 }
 refreshProbe();
}
function position(){
 const list=focus?panes.filter(p=>p.id===focus):comparing?[...picked]:visible();
 for(const p of panes){
   p.tile.classList.toggle('off',!list.includes(p));
   p.handle.hidden=p.tile.inert=!list.includes(p);
   p.tile.classList.toggle('picked',picked.has(p)||(!focus&&!comparing&&active===p.id));
   lattr(p.title,'aria-description','Экран '+p.id+'; Shift — мультивыбор, Enter — на весь холст');
   p.title.setAttribute('aria-pressed',String(picked.has(p)||(!focus&&!comparing&&active===p.id)));
   p.tile.classList.toggle('selected',focus===p.id);
   p.row?.classList.toggle('current',active===p.id||picked.has(p));
 }
 resizeGrid(list,surface.clientWidth,surface.clientHeight);
 const zoomControl=$('#zoom'),zoomPercent=Math.round(scale*100);
 zoomControl.value=zoomPercent;
 zoomControl.setAttribute('aria-valuetext',zoomPercent+'%');
 zoomControl.style.setProperty('--zoom-fill',((zoomPercent-Number(zoomControl.min))/(Number(zoomControl.max)-Number(zoomControl.min))*100)+'%');
 $('output[for=zoom]').textContent=zoomPercent+'%';
 $('#all').hidden=!(focus||comparing||picked.size||active||selected);
 ltext($('#all span'),focus||comparing?'Все экраны':'Снять выделение');
 lattr($('#all'),'data-tip',focus||comparing?'Вернуться на холст (Esc)':'Снять выделение (Esc)');
 $('#compare').hidden=!!focus||comparing||!picked.size;
 $('#compare').disabled=picked.size!==2;
 ltext($('#compare'),'Сравнить · '+picked.size);
 lattr($('#compare'),'data-tip','Выберите два экрана с Shift');
 const target=panes.find(p=>p.id===(focus||active));
 $('#resetSize').hidden=!target||target.width===target.originalWidth;
 if(target){
   ltext($('#resetSize'),'Вернуть '+target.originalWidth+' × '+target.height);
   lattr($('#resetSize'),'data-tip','Вернуть исходный размер экрана');
 }
}
let offsetX=0,offsetY=0;
function move(x,y){
 offsetX=x;offsetY=y;
 canvas.style.transform='translate('+x+'px,'+y+'px)';
}
function activate(id){
 if(active===id)return;
 active=id;
 for(const p of panes){
   p.tile.classList.toggle('current',p.id===active);
   p.tile.classList.toggle('picked',picked.has(p)||(!focus&&!comparing&&active===p.id));
   p.row?.classList.toggle('current',p.id===active||picked.has(p));
   p.title?.setAttribute('aria-pressed',String(picked.has(p)||(!focus&&!comparing&&active===p.id)));
   mark(p);
 }
 $('#all').hidden=!(focus||comparing||picked.size||active||selected);
 ltext($('#all span'),focus||comparing?'Все экраны':'Снять выделение');
 diagnostics.scrollTop=0;status();findings();publish();
}
function clearSelection(){
 if(transfer.isEditing()){transfer.warnEditing();return false}
 if(inspecting)inspectMode(false);
 selected=null;picked.clear();activate(0);
 for(const p of panes)mark(p);
 position();status();findings();publish();
 return true;
}
function resetView(id=0,current=id){
 if(id)rememberGrid();
 else{picked.clear();offsets.clear();restoreSide=false;gridView=null;selected=null}
 comparing=false;
 focus=id;manual=null;move(0,0);activate(current);position();status();findings();
}
function grid(){
 if(transfer.isEditing()){transfer.warnEditing();return}
 if(!focus&&!comparing){if(clearSelection())surface.focus({preventScroll:true});return}
 const previous=gridView;
 focus=0;comparing=false;gridView=null;
 if(previous)side(previous.sidebar);else if(restoreSide)side(true);
 restoreSide=false;manual=previous?.manual??null;
 move(previous?.x??0,previous?.y??0);
 clearSelection();
 surface.focus({preventScroll:true});
}
function expand(p){
 if(focus===p.id)return grid();
 if(transfer.isEditing()){transfer.warnEditing();return}
 rememberGrid();
 restoreSide=!aside.hidden;
 side(false);picked.clear();
 // resetView would record the now-hidden sidebar; preserve the real snapshot.
 focus=p.id;comparing=false;manual=null;move(0,0);activate(p.id);position();status();findings();
 p.title.focus({preventScroll:true});
}
$('#compare').onclick=()=>{
 if(picked.size!==2)return;
 rememberGrid();comparing=true;manual=null;move(0,0);
 restoreSide=media.matches&&!aside.hidden;
 if(media.matches)side(false);
 activate([...picked][0].id);position();$('#all').focus();
};
function zoom(value,x=surface.clientWidth/2,y=surface.clientHeight/2,pane){
 const next=Math.max(.05,Math.min(2,value));
 if(next===scale)return;
 // Grid gaps and title bars are fixed pixels. Anchor to the closest actual viewport.
 const px=x-offsetX,py=y-offsetY;
 if(!pane){
   let best=Infinity;
   for(const p of panes){
     if(p.tile.inert||!p.box)continue;
     const b=p.box.bounds;
     const d=Math.hypot(Math.max(0,b.x-px,px-b.x-b.width),Math.max(0,b.y-py,py-b.y-b.height));
     if(d<best){best=d;pane=p}
   }
 }
 if(!pane?.box)return;
 const u=(px-pane.box.bounds.x)/scale,v=(py-pane.box.bounds.y)/scale;
 manual=next;position();
 move(x-pane.box.bounds.x-u*scale,y-pane.box.bounds.y-v*scale);
}
function point(e,p){
 const b=surface.getBoundingClientRect(),r=p?.frame.getBoundingClientRect();
 return [(r?r.x+e.clientX*r.width/p.width:e.clientX)-b.x,(r?r.y+e.clientY*r.height/p.height:e.clientY)-b.y];
}
function gestures(target,p,signal){
 const options={capture:true,passive:false,signal};
 let gesture;
 target.addEventListener('wheel',e=>{
   if((p||e.target.closest?.('.probe'))&&!e.ctrlKey&&!e.metaKey)return;
   e.preventDefault();
   if(gesture)return;
   stopWorkspaceMotion();
   const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?surface.clientHeight:1);
   zoom(scale*Math.exp(-delta*.004),...point(e,p),p);
 },options);
 target.addEventListener('gesturestart',e=>{
   e.preventDefault();stopWorkspaceMotion();gesture={scale,point:point(e,p)};
 },options);
 target.addEventListener('gesturechange',e=>{
   if(!gesture)return;
   e.preventDefault();zoom(gesture.scale*e.scale,...gesture.point,p);
 },options);
 target.addEventListener('gestureend',()=>gesture=null,options);
}
gestures(surface);
let pan,space=false;
function cursor(instant=false){
 const tools=$('.mode-tools');
 if(instant){
   tools.classList.add('instant');
   requestAnimationFrame(()=>requestAnimationFrame(()=>tools.classList.remove('instant')));
 }
 surface.classList.toggle('space-pan',space);
 surface.classList.toggle('dragging',!!pan);
 // A temporary Space gesture isn't a tool change. The active tool, tooltip
 // and accessible pressed state remain stable until an actual tool selection.
 $('#inspect').setAttribute('aria-pressed',String(inspecting));
 $('#pointer').setAttribute('aria-pressed',String(!inspecting));
}
function releaseSpace(){
 if(!space)return;
 space=false;cursor(true);
}
function setMode(mode,instant=false){
 if(transfer.isEditing()){transfer.warnEditing();return}
 releaseSpace();
 if(inspecting&&mode!=='inspect')inspectMode(false);
 if(mode==='inspect'&&!inspecting)inspectMode(true);
 cursor(instant);
}
$('#pointer').onclick=()=>setMode('pointer');
function editable(target){
 return target?.isContentEditable||!!target?.closest?.('input,textarea,select,[contenteditable=true],[role=textbox],[role=combobox],[role=searchbox],[role=spinbutton]');
}
function escapeBoard(e){
 if(document.querySelector('dialog[open]'))return false;
 if(space){releaseSpace();return true}
 if(inspecting){
   if(!transfer.cancelDraft()){inspectMode(false);cursor(true)}
   return true;
 }
 if(focus||comparing){stopWorkspaceMotion();grid();return true}
 if(active||picked.size||selected){clearSelection();surface.focus({preventScroll:true});return true}
 return false;
}
function shortcuts(doc,signal){
 const embedded=doc!==document;
 doc.addEventListener('keydown',e=>{
   if(e.target.closest?.('#scenarios,#brandMenu,#boardTour'))return;
   if(e.isTrusted&&e.key==='Escape'&&!embedded&&escapeBoard(e)){
     e.preventDefault();e.stopImmediatePropagation();return;
   }
   if(e.isTrusted&&!embedded&&!e.isComposing&&!e.repeat&&!editable(e.target)&&!document.querySelector('dialog[open]')){
     const key=e.key.toLowerCase();
     if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&key==='z'&&undoCanvas()){
       e.preventDefault();e.stopImmediatePropagation();return;
     }
     if(!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&key==='v'){
       e.preventDefault();e.stopImmediatePropagation();setMode('pointer',true);return;
     }
   }
   if(e.code!=='Space'||!e.isTrusted||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
      editable(e.target)||document.querySelector('dialog[open]'))return;
   // Canvas titles act like selected objects; Space on them temporarily pans.
   // Native app/toolbar buttons and interactive controls retain their keyboard
   // semantics, including actual input of spaces. Shift+Space remains multi-select.
   const canvasTitle=!embedded&&e.target.matches?.('article>button');
   if(!canvasTitle&&e.target.closest?.('button,a,summary,[role=button],[role=checkbox],[role=switch],[role=radio],[role=slider],[role=option],[role=menuitem],dialog,[role=dialog]'))return;
   if(embedded&&doc.querySelector('dialog[open],[role=dialog][aria-modal=true]'))return;
   // If a blur released an earlier hold, a repeated event cannot re-arm it.
   if(e.repeat&&!space)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(!space){space=true;cursor(true)}
 },{capture:true,signal});
 // Let the embedded app handle Escape first. Never capture from an editable
 // element, control or open app dialog, or a mirrored/synthetic keyboard event.
 if(embedded)doc.addEventListener('keydown',e=>{
   if(!sync&&e.isTrusted&&e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&!editable(e.target)&&
      !e.target.closest?.('button,a,summary,[role=button],dialog')&&!doc.querySelector('dialog[open],[role=dialog][aria-modal=true]')&&
      escapeBoard(e))e.preventDefault();
 },{signal});
 doc.addEventListener('keyup',e=>{
   if(e.code==='Space'&&space){e.preventDefault();e.stopImmediatePropagation();releaseSpace()}
 },{capture:true,signal});
 doc.addEventListener('focusin',e=>{if(editable(e.target))releaseSpace()},{capture:true,signal});
 // Reloading a held iframe or tab focus loss must never strand a gesture.
 if(embedded)signal?.addEventListener('abort',releaseSpace,{once:true});
}
shortcuts(document);
surface.addEventListener('pointerdown',e=>{
 if(pan||e.button>1)return;
 stopWorkspaceMotion();
 e.preventDefault();
 const target=e.target.closest('button')||surface;
 const temporary=space||e.button===1;
 const pane=!focus&&!comparing&&!temporary&&panes.find(p=>p.title===target);
 target.setPointerCapture(e.pointerId);
 pan={id:e.pointerId,x:e.clientX,y:e.clientY,left:offsetX,top:offsetY,target,pane,temporary,moved:false,before:pane?offsetsBefore(picked.has(pane)?[...picked]:[pane]):null};
 cursor();
});
surface.addEventListener('pointermove',e=>{
 if(pan?.id!==e.pointerId)return;
 const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
 if(!pan.moved&&Math.hypot(dx,dy)<3)return;
 pan.moved=true;
 if(pan.pane){
   for(const p of picked.has(pan.pane)?picked:[pan.pane])shiftPane(p,dx,dy);
   pan.x=e.clientX;pan.y=e.clientY;position();return;
 }
 move(pan.left+dx,pan.top+dy);
});
function endPan(e){
 if(pan?.id!==e.pointerId)return;
 if(pan.moved&&pan.target!==surface){
   const prevent=e=>{e.preventDefault();e.stopPropagation()};
   for(const event of ['click','dblclick']){
     surface.addEventListener(event,prevent,true);
     setTimeout(()=>surface.removeEventListener(event,prevent,true),0);
   }
 }
 if(pan.moved&&pan.before&&e.type!=='pointercancel'){const before=pan.before;recordUndo(()=>restoreOffsets(before))}
 else if(pan.moved&&pan.before)restoreOffsets(pan.before);
 else if(!pan.moved&&pan.target===surface&&e.type==='pointerup'&&!pan.temporary&&!focus&&!comparing){
   if(clearSelection())surface.focus({preventScroll:true});
 }
 pan=null;cursor();
}
for(const name of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(name,endPan);
function cancelPan(){
 const previous=pan;pan=null;
 if(previous?.moved&&previous.before)restoreOffsets(previous.before);
 if(previous?.target.hasPointerCapture?.(previous.id))previous.target.releasePointerCapture(previous.id);
 space=false;cursor();
}
window.addEventListener('blur',cancelPan);
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelPan()});
$('#zoom').oninput=e=>zoom(e.target.value/100);
$('#plus').onclick=()=>zoom(scale+.1);
$('#minus').onclick=()=>zoom(scale-.1);
$('#fit').onclick=()=>{if(!focus&&!comparing)offsets.clear();manual=null;move(0,0);position()};
function side(open){
 const toggle=$('#sidebar'),mini=$('#collapsedPanel');
 const focused=document.activeElement===toggle;
 const slot=open?$(diagnostics.hidden?'#catalogPanelToggle':'#diagnosticsPanelToggle'):mini;
 aside.hidden=aside.inert=!open;mini.hidden=open;document.body.classList.toggle('wide',!open);
 if(toggle.parentElement!==slot){slot.append(toggle);if(focused)toggle.focus({preventScroll:true})}
 if(!open)$('#issues').setAttribute('aria-pressed','false');
 toggle.setAttribute('aria-pressed',String(open));toggle.setAttribute('aria-expanded',String(open));
 lattr(toggle,'data-tip',open?'Скрыть список экранов':'Показать список экранов');
}
function inspector(open){
 diagnostics.hidden=!open;catalog.hidden=open;side(true);
 $('#issues').setAttribute('aria-pressed',String(open));position();findings();
}
$('#sidebar').onclick=e=>workspaceMotion(()=>{if(!aside.hidden){side(false);position()}else inspector(false)},!!e.detail);
function showPane(id){const p=panes.find(p=>p.id===id);if(!p)return;if(id===focus)grid();else expand(p)}
function scrollPlan(source,target){
 const a=source?.frame.contentDocument,b=target.frame.contentDocument;
 if(!a||!b||a!==source.doc||b!==target.doc||a.URL!==b.URL)return null;
 const steps=[];
 function compare(from,to,label){
   if(!from||!to||from.localName!==to.localName||from.closest('[data-lab-sync=off]')||to.closest('[data-lab-sync=off]'))return;
   const ratios=(el)=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight];
   const [sx,sy]=ratios(from),[tx,ty]=ratios(to);
   const left=sx&&tx?from.scrollLeft/sx*tx:to.scrollLeft;
   const top=sy&&ty?from.scrollTop/sy*ty:to.scrollTop;
   const axes=[];
   if(Math.abs(left-to.scrollLeft)>1)axes.push('горизонтальная прокрутка до '+Math.round(left)+' px');
   if(Math.abs(top-to.scrollTop)>1)axes.push('вертикальная прокрутка до '+Math.round(top)+' px');
   if(axes.length)steps.push({to,from,left,top,label:label+' — '+axes.join(', ')});
 }
 compare(a.scrollingElement,b.scrollingElement,'Страница');
 for(const from of a.querySelectorAll('[id]')){
   if(from===a.scrollingElement||from.matches('input,textarea,select')||from.isContentEditable)continue;
   if(from.scrollWidth<=from.clientWidth&&from.scrollHeight<=from.clientHeight)continue;
   const selector='#'+CSS.escape(from.id);
   const nodes=b.querySelectorAll(selector);
   if(nodes.length===1&&a.querySelectorAll(selector).length===1)compare(from,nodes[0],selector);
 }
 return steps;
}
// An existing accessible page on a second local frame is the only permitted
// recovery destination. Never construct a new route or reuse query/hash input.
function pagePlan(source,target){
 try{
   if(!source||source===target||source.excluded||source.state!=='ready'||target.state!=='ready')return null;
   const a=source.doc,b=target.doc;
   if(!a||!b||a!==source.frame.contentDocument||b!==target.frame.contentDocument)return null;
   const from=new URL(a.location.href),to=new URL(b.location.href);
   if(from.origin!==location.origin||to.origin!==location.origin||from.username||from.password||
      from.search||from.hash||from.href===to.href||!from.pathname.startsWith('/')||
      from.pathname.startsWith('//')||from.pathname.startsWith('/__zametno/'))return null;
   return {source,from:a,to:b,href:from.href,targetHref:to.href};
 }catch{return null}
}
function openSyncSettings(target){
 const dialog=$('#paneSync'),select=$('#alignSource'),membership=$('#membership'),apply=$('#alignApply'),openPage=$('#alignPage');
 const sources=panes.filter(p=>p!==target&&!p.excluded);
 const preferred=sources.find(p=>p.id===target.recoverySource)||sources.find(p=>p.id===lastAction?.source)||sources.find(p=>p.id===active);
 ltext($('#syncTitle'),syncProblem(target)?'Восстановить синхронизацию':'Синхронизация экрана');
 ltext($('#syncTarget'),target.width+' × '+target.height+' · '+paneLabel(target));
 $('#syncReason').hidden=!syncProblem(target);
 ltext($('#syncReason'),syncDescription(target.reason)+'.');
 select.replaceChildren(loption('Выберите экран',''),...sources.map(p=>loption(p.width+' × '+p.height+' · экран '+p.id,p.id)));
 if(preferred)select.value=preferred.id;
 let preview,pagePreview;
 const source=()=>sources.find(p=>p.id===Number(select.value)&&panes.includes(p)&&!p.excluded);
 const plan=()=>scrollPlan(source(),target);
 const ready=p=>!!p&&p.state==='ready'&&p.doc&&p.doc===p.frame.contentDocument;
 const unsettled=()=>!ready(source())||!ready(target)||syncBusy(target)||syncBusy(source());
 const blocked=()=>scenarios.active||!sync||target.excluded||unsettled();
 let waitingForReadiness=false;
 function refresh(){
   ltext(membership,target.excluded?'Вернуть в синхронизацию':'Проверять этот экран вручную');
   membership.disabled=!!scenarios.active;
   const current=source();
   const reason=blocked();
   waitingForReadiness=!!current&&!!unsettled();
   preview=current?plan():null;
   pagePreview=pagePlan(current,target);
   apply.disabled=reason||!preview?.length;
   openPage.disabled=reason||!pagePreview;
   ltext($('#alignPreview'),!current?'Выберите экран для сравнения.':
     !sync?'Сначала включите синхронизацию в панели инструментов.':
     scenarios.active?'Дождитесь окончания сценария.':
     target.excluded?'Верните этот экран в синхронизацию, чтобы выровнять его.':
     syncBusy(target)||syncBusy(current)?'Дождитесь завершения текущего действия.':
     !ready(current)||!ready(target)?'Дождитесь загрузки обоих экранов.':
     preview===null?'Экраны должны быть на одной доступной странице.':
     preview.map(step=>step.label).join(' · ')||'Прокрутка уже совпадает.');
   ltext($('#pageHint'),pagePreview?'Откроется страница выбранного экрана. Несохранённые изменения могут пропасть.':
     !current?'Сначала выберите экран.':preview!==null?'Оба экрана уже на одной странице.':
     'Эта страница недоступна для безопасного перехода. Откройте её вручную.');
 }
 membership.onclick=e=>{
   if(!e.isTrusted||scenarios.active||!panes.includes(target))return;
   changeMembership(target,panes);target.recoveryNote=target.excluded?'':'Проверяйте следующие действия';lastAction=null;status();publish();
   if(target.excluded)dialog.close();else refresh();
 };
 select.onchange=refresh;
 apply.onclick=e=>{
   if(!e.isTrusted||blocked())return refresh();
   const current=plan();
   if(!current||!preview||current.length!==preview.length||current.some((s,i)=>['from','to','left','top'].some(k=>s[k]!==preview[i][k]))){refresh();return}
   for(const {to,left,top} of current){
     target.muted.set(to,{left,top});
     to.scrollTo({left,top,behavior:'instant'});
   }
   // Alignment only changes scroll; it is not proof of matching modal/form state.
   dialog.close();
 };
 openPage.onclick=e=>{
   if(!e.isTrusted||blocked())return refresh();
   const current=pagePlan(source(),target);
   if(!current||!pagePreview||['source','from','to','href','targetHref'].some(k=>current[k]!==pagePreview[k])){
     refresh();if(current)ltext($('#pageHint'),'Страница изменилась. Проверьте выбранный экран и повторите. Несохранённые изменения могут пропасть.');
     return;
   }
   prepareMirrorRecovery(target,panes);
   target.recoveryNote='';target.recoveryPage={href:current.href};
   if(lastAction?.source===target.id||lastAction?.results?.some(r=>r.id===target.id))lastAction=null;
   try{target.frame.contentWindow.location.assign(current.href)}
   catch{target.recoveryPage=null;target.reason='Не удалось перейти';target.syncState='skipped'}
   status();publish();dialog.close();
 };
 // Only update a preview that was unavailable while screens were settling.
 // Never silently retarget an action that was already shown for approval.
 refreshSyncDialog=()=>{if(waitingForReadiness&&!unsettled())refresh()};
 dialog.onclose=()=>{if(!dialog.open)refreshSyncDialog=null};
 refresh();dialog.showModal();
}
function renderList(){
 const list=visible();
 $('#total').textContent=list.length===panes.length?list.length:list.length+' / '+panes.length;
 $('#add').disabled=panes.length>=24;
 lattr($('#add'),'title',$('#add').disabled?'До 24 экранов. Уберите один, чтобы добавить новый':'Добавить экран');
 for(const b of document.querySelectorAll('nav button')){
   b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
   b.disabled=b.dataset.mode!=='all'&&!panes.some(p=>type(p)===b.dataset.mode);
   b.onclick=()=>{mode=b.dataset.mode;renderList();resetView();if(media.matches)side(false)};
 }
 const sections=list.map((p,i)=>i===0||type(p)!==type(list[i-1])?type(p):null).filter(Boolean);
 const groupRows=mode==='all'&&sections.length>1&&sections.length===new Set(sections).size;
 const rows=list.map((p,index)=>{
   const device=baseline.find(d=>d.width===p.width&&d.height===p.height);
   const row=p.row=document.createElement('div');
   row.className='row';
   row.innerHTML='<button class="ui-button row-main" data-variant="ghost"><span></span><span></span></button><button class="ui-button row-action sync-settings" data-variant="ghost" data-size="icon-sm"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16l-4-4M20 16H4l4 4"/></svg></button><button class="ui-button row-action remove-screen" data-variant="ghost" data-size="icon-sm"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg></button>';
   const [go,settings,remove]=row.querySelectorAll('button');
   const recover=document.createElement('button');
   recover.className='ui-button sync-recover';recover.dataset.variant='ghost';recover.dataset.size='sm';
   recover.type='button';recover.hidden=true;recover.onclick=()=>openSyncSettings(p);
   p.label=device?.label||({phone:'Телефон',tablet:'Планшет',web:'Веб'})[type(p)];
   go.querySelector('span').textContent=p.width+' × '+p.height;
   ltext(go.querySelector('span:last-of-type'),p.label);
   lattr(go,'title',p.label);
   lattr(go,'aria-description','Открыть экран '+p.id+' на весь холст');
   if(scenarios.active)go.append(p.result);
   go.onclick=e=>workspaceMotion(()=>showPane(p.id),!!e.detail);
   row.onmouseenter=()=>p.tile.classList.add('highlight');
   row.onmouseleave=()=>p.tile.classList.remove('highlight');
   lattr(settings,'title','Настроить синхронизацию · '+p.width+' × '+p.height);
   lattr(settings,'aria-label',originalAttr(settings,'title'));
   settings.onclick=()=>openSyncSettings(p);
   lattr(remove,'aria-label','Убрать '+p.width+' × '+p.height);
   for(const direction of [-1,1]){
     const arrow=document.createElement('button'),other=list[index+direction];
     arrow.className='ui-button row-action order';arrow.dataset.variant='ghost';arrow.dataset.size='icon-sm';
     arrow.innerHTML=direction<0?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>';
     lattr(arrow,'title','Переместить экран '+p.id+(direction<0?' выше':' ниже'));
     lattr(arrow,'aria-label',originalAttr(arrow,'title'));
     arrow.disabled=!other;
     arrow.onclick=()=>{
       const a=order.indexOf(p),b=order.indexOf(other);
       [order[a],order[b]]=[other,p];
       renderList();position();saveLayout();
       p.row.querySelector('button').focus();
     };
     settings.before(arrow);
   }
   remove.disabled=panes.length===1;
   remove.onclick=()=>{
     scenarios.revoke?.();scenarios.cancel(p);p.controller?.abort();cancelMirror(p);clearTimeout(p.timer);pending.delete(p);p.frame.onload=null;
     p.handle.remove();delete originalWidths[p.id];storeOriginals();order.splice(order.indexOf(p),1);saveLayout();p.tile.remove();panes.splice(panes.indexOf(p),1);scenarios.update();
     if(p.issues.some(f=>f.id===selected))selected=null;
     if(!visible().length)mode='all';
     lastAction=null;renderList();resetView();publish();
   };
   row.append(recover);
   if(groupRows&&(index===0||type(p)!==type(list[index-1]))){
     const heading=document.createElement('div');heading.className='device-group-label';ltext(heading,{phone:'Телефоны',tablet:'Планшеты',web:'Веб'}[type(p)]);
     return [heading,row];
   }
   return [row];
 });
 $('#devices').replaceChildren(...rows.flat());
 status();
}
const picker=$('#picker'),preset=$('#preset');
const extraSizes=[[800,1280],[810,1080],[820,1180],[1536,864],[1280,720],[2560,1600]];
const presets=[...baseline,...profiles().filter(p=>p.width>=600),...extraSizes.map(([width,height])=>({width,height}))];
for(const category of groups){
 const group=document.createElement('optgroup');
 lattr(group,'label',{phone:'Телефоны',tablet:'Планшеты',web:'Веб'}[category]);
 for(const d of presets.filter(p=>type(p)===category)){
   const size=d.width+' × '+d.height;
   group.append(new Option(d.label?size+' · '+d.label:size,d.width+'x'+d.height));
 }
 preset.append(group);
}
preset.onchange=()=>{if(preset.value)[$('#width').value,$('#height').value]=preset.value.split('x')};
for(const el of document.querySelectorAll('.sizes input'))el.oninput=()=>{preset.value=''};
$('#add').onclick=()=>picker.showModal();
$('#cancel').onclick=()=>picker.close();
$('#custom').onsubmit=e=>{
 e.preventDefault();if(panes.length>=24)return;
 const p={id:nextId++,width:$('#width').valueAsNumber,height:$('#height').valueAsNumber};
 const source=panes.find(x=>x.id===active)||visible().find(x=>x.doc);
 let path=config.path;
 try{if(source?.doc?.location.origin===location.origin)path=source.doc.location.pathname}catch{}
 if(mode!=='all'&&mode!==type(p))mode=type(p);
 order.push(p);saveLayout();panes.push(p);mount(p,path);lastAction=null;picker.close();renderList();resetView();publish();
};
function mark(p){
 p.mark.hidden=true;
 const f=p.issues.find(f=>f.id===selected);
 if(!f||!p.box||!p.doc)return;
 try{
   const els=p.doc.querySelectorAll(f.selector);
   if(els.length!==1)return;
   const r=els[0].getBoundingClientRect(),b=p.box;
   const x=Math.max(0,r.left),y=Math.max(0,r.top);
   Object.assign(p.mark.style,{left:b.bounds.x-b.x+x*b.scale+'px',top:b.bounds.y-b.y+y*b.scale+'px',
     width:Math.max(0,Math.min(p.width,r.right)-x)*b.scale+'px',height:Math.max(0,Math.min(p.height,r.bottom)-y)*b.scale+'px'});
   p.mark.hidden=false;
 }catch{}
}
function choose(p,f){
 if(transfer.isEditing()){transfer.warnEditing();return}
 if(!p.issues.includes(f))return;
 findingActionMessage=null;
 if(mode!=='all'&&mode!==type(p)){mode='all';renderList()}
 resetView(p.id);picked.clear();selected=f.id;inspector(true);if(media.matches){side(false);p.title.focus({preventScroll:true})}
 try{
   const els=p.doc.querySelectorAll(f.selector);
   if(els.length===1){
     const root=p.doc.scrollingElement,rect=els[0].getBoundingClientRect();
     if(rect.bottom<0||rect.top>=p.height){
       const top=Math.max(0,Math.min(root.scrollHeight-p.height,root.scrollTop+rect.top-40));
       p.muted.set(root,{top,left:root.scrollLeft});
       root.scrollTo({top,behavior:'instant'});
     }
   }
 }catch{}
 mark(p);publish();
}
let rendered,findingActionMessage=null;
const collapsedState=new Map(),findingTargets=new WeakMap();
const plural=(n,one,few,many)=>n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?few:many;
const issueLabel=n=>n+' '+plural(n,'замечание','замечания','замечаний');
const issueName=code=>({overflow:'Выход за экран','tap-target':'Малая область нажатия','text-clip':'Возможное обрезание текста',occlusion:'Возможное перекрытие элемента'}[code]||code);
function measurements(f){
 const e=f.evidence;
 const rect=r=>[r.x,r.y,r.w,r.h].join(', ');
 switch(f.code){
   case 'overflow':return 'Ширина страницы: '+e.documentWidth+' px · ширина экрана: '+e.viewportWidth+' px · разница: '+e.excess+' px';
   case 'tap-target':return 'Размер '+e.width+' × '+e.height+' px · проверяемый минимум '+e.minimum+' px';
   case 'text-clip':return 'Фрагмент (x, y, w, h) '+rect(e.fragment)+' px · контейнер '+e.client.join(' × ')+' px · содержимое '+e.scroll.join(' × ')+' px · overflow '+e.overflow.join(' / ');
   case 'occlusion':return 'Перекрывает '+e.blocker+' · прямоугольник '+rect(e.blockerBox)+' px · точки (доли ширины, высоты) '+e.sampleFractions.map(p=>p.join(', ')).join(' / ');
 }
}
function findingFact(f){
 const e=f.evidence;
 switch(f.code){
   case 'overflow':return 'За границей: '+(f.message.match(/(?:на |превышение )([\d.]+) px/)?.[1]??Math.round(e.excess))+' px';
   case 'tap-target':return Math.round(e.width)+' × '+Math.round(e.height)+' px при минимуме '+e.minimum+' px';
   case 'text-clip':return 'Текст: '+e.fragment.w+' × '+e.fragment.h+' px · контейнер: '+e.client.join(' × ')+' px';
   case 'occlusion':return 'Перекрытие в '+e.sampleFractions.length+' точках';
   default:return f.message;
 }
}
function findings(){
 if(aside.hidden||diagnostics.hidden)return;
 const list=$('#findings'),scope=visible(),current=scope.find(p=>p.id===active);
 const signature=JSON.stringify([focus,active,selected,ignored,scope.map(p=>[p.id,p.label,p.state,p.limited,p.generation,p.run,p.issues])]);
 if(signature===rendered)return;
 rendered=signature;
 const previousFocus=list.contains(document.activeElement)?document.activeElement.dataset.focusKey:null;
 const top=diagnostics.scrollTop;
 for(const d of list.querySelectorAll('details[data-disclosure]'))collapsedState.set(d.dataset.disclosure,d.open);
 // Only persist the fixed sections and the currently selected finding; never grow a history of removed issue IDs.
 for(const k of collapsedState.keys())if((k.startsWith('tech:')&&k!=='tech:'+selected)||
   (k.startsWith('type:')&&!panes.some(p=>k.startsWith('type:'+p.id+':'))))collapsedState.delete(k);
 list.replaceChildren();
 const checked=scope.filter(p=>p.state==='ready'),partial=checked.filter(p=>p.limited).length;
 const unavailable=scope.filter(p=>p.state==='error').length;
 const pending=scope.length-checked.length-unavailable;
 const total=scope.reduce((n,p)=>n+p.issues.length,0);
 const summary=$('#summary');
 const affected=scope.filter(p=>p.issues.length).length;
 const coverage='Проверено '+checked.length+' из '+scope.length+' экранов';
 const complete=!pending&&!partial&&!unavailable;
 const count=current?.issues.length??total;
 const overall=total?issueLabel(total)+(affected>1?' на '+affected+' '+plural(affected,'экране','экранах','экранах'):''):'0 замечаний вёрстки';
 const parts=[];
 if(current)parts.push(['summary-scope','Выбранный экран']);
 parts.push(['summary-count',count?issueLabel(count):'0 замечаний вёрстки']);
 if(current&&(total!==count||affected>1))parts.push(['summary-meta','На всех видимых экранах: '+overall]);
 if(!current&&affected>1)parts.push(['summary-meta','На '+affected+' '+plural(affected,'экране','экранах','экранах')]);
 parts.push(['summary-coverage',coverage]);
 if(!count)parts.push(['summary-meta','Автопроверка не оценивает стиль и поведение интерфейса.']);
 if(partial||unavailable||pending)parts.push(['summary-notice',[partial&&'Частично: '+partial,unavailable&&'Недоступно: '+unavailable,pending&&'Проверяем: '+pending].filter(Boolean).join(' · ')]);
 const summaryKey=JSON.stringify(parts);
 if(summary.dataset.content!==summaryKey){
   summary.dataset.content=summaryKey;summary.dataset.complete=String(complete);summary.dataset.count=String(count);
   summary.replaceChildren(...parts.map(([kind,value])=>{
     const node=document.createElement(kind==='summary-count'?'strong':'span');node.className=kind;ltext(node,value);return node;
   }));
 }
 function disclosure(parent,label,key){
   const details=document.createElement('details'),title=document.createElement('summary');
   details.dataset.disclosure=key;title.dataset.focusKey=key;const words=document.createElement('span');ltext(words,label);title.append(words);
   details.open=collapsedState.get(key)||false;details.append(title);parent.append(details);
   return details;
 }
 function stateLabel(p){return p.state==='error'?'Страница недоступна':p.state!=='ready'?'Проверяем…':
   (p.issues.length?issueLabel(p.issues.length):p.limited?'Замечаний в проверенной части нет':'Замечаний вёрстки нет')+(p.limited?' · проверено не всё':'')}
 function group(p,parent,{compact=false}={}){
   const block=document.createElement('section'),heading=document.createElement('h3'),note=document.createElement('p'),head=document.createElement('div');
   block.className='group'+(p===current?' primary':'');
   block.dataset.pane=p.id;
   head.className='finding-group-header';heading.textContent=p.width+' × '+p.height;
   head.append(heading);
   if(p.issues.length>1&&p!==current){const amount=document.createElement('span');amount.className='ui-badge';amount.dataset.variant='outline';amount.textContent=String(p.issues.length);lattr(amount,'aria-label',issueLabel(p.issues.length));head.append(amount)}
   const isClean=p.state==='ready'&&!p.issues.length&&!p.limited;
   if(compact)block.classList.add('finding-status');
   note.className='finding-group-note';ltext(note,p.label+(p.issues.length?(p.limited?' · проверено не всё':''):compact&&isClean?'':' · '+stateLabel(p)));
   block.append(head,note);parent.append(block);
   const byType=new Map();
   for(const f of p.issues){if(!byType.has(f.code))byType.set(f.code,[]);byType.get(f.code).push(f)}
   // Repeated symptoms are grouped only for navigation; every measured target remains selectable.
   for(const [code,items] of byType){
     const section=items.length>1?disclosure(block,issueName(code)+' · '+items.length,'type:'+p.id+':'+code):block;
     if(section!==block){section.className='finding-type';if(items.some(f=>f.id===selected))section.open=true}
     for(const f of items){
     const btn=document.createElement('button'),title=document.createElement('span'),fact=document.createElement('span');
     btn.className='ui-button finding-row';btn.dataset.variant='outline';btn.dataset.code=f.code;btn.dataset.selector=f.selector;
     btn.dataset.focusKey='finding:'+f.id;btn.dataset.verdict=f.verdict;
     title.className='finding-name';ltext(title,issueName(f.code));
     fact.className='finding-fact';ltext(fact,findingFact(f)+(p.issues.some(other=>other!==f&&other.code===f.code&&findingFact(other)===findingFact(f))?' · x '+f.box.x+', y '+f.box.y:''));
     btn.append(title,fact);
     btn.setAttribute('aria-pressed',String(selected===f.id));btn.onclick=()=>{const latest=p.issues.find(i=>i.id===f.id);if(latest)choose(p,latest)};
     section.append(btn);
     if(selected===f.id){
       const expanded=document.createElement('div'),hint=document.createElement('p'),ignore=document.createElement('button');
       expanded.className='finding-selected';ltext(hint,f.verdict==='measured'?'Подтверждено измерением.':'Возможно, это часть дизайна. Проверьте вручную.');
       expanded.append(hint);
       const create=document.createElement('button'),feedback=document.createElement('p');
       create.className='ui-button primary finding-action finding-create';create.dataset.focusKey='create:'+f.id;
       ltext(create,'Добавить дефект');feedback.className='finding-feedback';feedback.setAttribute('role','status');
       if(findingActionMessage?.id===f.id)ltext(feedback,findingActionMessage.text);
       create.onclick=e=>addFindingDefect(e,p,f,feedback);
       expanded.append(create,feedback);
       const details=disclosure(expanded,'Технические данные','tech:'+f.id),pre=document.createElement('pre');
       ltext(pre,[
         'Правило: '+f.code+' · '+f.verdict, 'ID: '+f.id,'Селектор: '+f.selector,
         f.message, 'Границы (x, y, ширина, высота): '+Object.values(f.box).join(', ')+' CSS px',
         measurements(f),f.url+' · '+f.profile.width+' × '+f.profile.height+' · прокрутка '+f.scroll.join(', '),
         'Выберите '+f.selector+'. '+f.step
       ].join('\n'));details.append(pre);
       ignore.className='ui-button finding-action';ignore.dataset.variant='ghost';ignore.dataset.focusKey='hide:'+f.id;ltext(ignore,'Скрыть в этом проекте');
       ignore.onclick=()=>toggleFinding(ignore,f.code,f.selector,true);
       expanded.append(ignore);section.append(expanded);
     }
     }
   }
 }
 if(current){
   group(current,list);
   if(!focus){
     const clear=document.createElement('button');
     clear.className='ui-button finding-action';clear.dataset.variant='ghost';clear.dataset.focusKey='clear';ltext(clear,'Снять выбор');clear.onclick=()=>clearSelection();
     list.firstChild.append(clear);
   }
 }
 const rest=scope.filter(p=>p!==current);
 const problematic=rest.filter(p=>p.issues.length);
 const other=rest.filter(p=>!p.issues.length);
 if(problematic.length){
   const parent=current?disclosure(list,'Другие экраны · '+issueLabel(problematic.reduce((n,p)=>n+p.issues.length,0)),'rest'):list;
   for(const p of problematic)group(p,parent);
 }else if(!current){
   if(!complete){
     const empty=document.createElement('p');empty.className='finding-empty';
     ltext(empty,pending?'Проверяем экраны…':partial||unavailable?'Замечаний в проверенной части нет.':'На проверенных экранах замечаний вёрстки нет.');
     list.append(empty);
   }
 }
 if(other.length){
   const allClean=other.every(p=>p.state==='ready'&&!p.limited);
   const section=disclosure(list,(allClean?'Без замечаний вёрстки':'Состояние экранов')+' · '+other.length,'statuses');
   for(const p of other)group(p,section,{compact:true});
 }
 if(ignored.length){
   const section=disclosure(list,'Скрытые замечания · '+ignored.length,'ignored');
   for(const [code,selector] of ignored){
     const restore=document.createElement('button');
     restore.className='ui-button finding-action finding-restore';restore.dataset.variant='outline';
     restore.dataset.focusKey='restore:'+code+':'+selector;ltext(restore,'Вернуть · '+code+' · '+selector);
     restore.onclick=()=>toggleFinding(restore,code,selector,false);section.append(restore);
   }
 }
 diagnostics.scrollTop=top;
 if(previousFocus){
   const next=Array.from(list.querySelectorAll('[data-focus-key]')).find(el=>el.dataset.focusKey===previousFocus&&el.getClientRects().length);
   (next||list.querySelector('.finding-row[aria-pressed="true"],details>summary,.finding-row'))?.focus({preventScroll:true});
 }
}
function report(kind,source,applied,info={}){
 const originPane=panes.find(p=>p.id===source);if(originPane)originPane.recoveryNote='';
 for(const r of info.results||[]){
   const pane=panes.find(p=>p.id===r.id);
   if(pane&&['skipped','diverged'].includes(r.state))pane.recoverySource=source;
   if(pane&&['verified','applied','unknown'].includes(r.state))pane.recoveryNote='';
 }
 lastAction={kind,source,applied,skipped:Math.max(0,(info.results?.length??panes.filter(p=>!p.excluded).length-1)-applied-(info.pending||0)),...info,at:Date.now()};
 status();publish();
}
function publish(){
 dirty=true;
 if(sending)return;
 sending=true;
 setTimeout(async()=>{
   dirty=false;
   const snapshot=panes.map(({id,width,height,state,reason,syncState,excluded=false,issues,limited,measuredAt,viewport,documentWidth,revision})=>
     ({id,active:id===active,width,height,state,reason,syncState,excluded,issues,limited,measuredAt,viewport,documentWidth,revision}));
   try{
     const r=await fetch('state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({panes:snapshot,selected,sync,lastAction,dpr:devicePixelRatio})});
     if(!r.ok)throw Error();
   }catch{ltext($('#status'),'Связь с Zametno потеряна');$('#status').dataset.state='error'}
   sending=false;if(dirty)publish();
 },180);
}
const pending=new Set();
let running=false;
function drain(){
 if(!pending.size){running=false;return}
 running=true;
 const p=pending.values().next().value;
 pending.delete(p);
 try{
   if(p.doc&&p.doc===p.frame.contentDocument){
     const result=auditDocument(p.doc.defaultView);
     const previous=p.issues;
     p.issues=result.issues.filter(f=>!hiddenFinding(f)).map(f=>{
       const old=previous.find(x=>x.code===f.code&&x.selector===f.selector);
       const issue={...f,id:old?.id||p.id+'-'+crypto.randomUUID().slice(0,8),
         url:config.origin,paneId:p.id,
         verdict:f.code==='overflow'?'measured':'suspected'};
       const candidates=p.doc.querySelectorAll(f.selector);
       if(candidates.length===1)findingTargets.set(issue,{doc:p.doc,run:p.run,generation:p.generation,el:candidates[0]});
       return issue;
     });
     if(previous.some(x=>x.id===selected)&&!p.issues.some(x=>x.id===selected))selected=null;
     p.viewport=result.viewport;p.documentWidth=result.documentWidth;p.limited=result.limited;
     p.measuredAt=Date.now();p.revision++;p.state='ready';paint(p);
   }
 }catch{
   if(p.issues.some(f=>f.id===selected))selected=null;
   p.issues=[];p.state='error';paint(p);
 }
 setTimeout(drain,12);
}
function schedule(p){
 if(!p.doc)return;
 clearTimeout(p.timer);
 p.since??=performance.now();
 p.timer=setTimeout(()=>{
   p.since=null;pending.add(p);
   if(!running)drain();
 },Math.max(0,Math.min(180,1200-(performance.now()-p.since))));
}
function paint(p){
 p.tile.classList.toggle('ready',p.state==='ready');
 p.tile.classList.toggle('error',p.state==='error');
 p.badge.textContent=p.issues.length||'';
 p.frame.hidden=p.state==='error';
 p.error.hidden=p.state!=='error';
 mark(p);status();findings();publish();
}
function connect(p){
 scenarios.revoke?.();
 scenarios.cancel(p);
 if(lastAction?.source===p.id)lastAction=null;
 p.controller?.abort();clearTimeout(p.timer);pending.delete(p);
 if(p.issues.some(f=>f.id===selected))selected=null;
 const recovered=p.recoveryPage; p.recoveryPage=null;
 p.issues=[];p.doc=null;p.state='loading';p.measuredAt=p.documentWidth=p.viewport=undefined;
 try{
   const doc=p.frame.contentDocument;
   if(!doc||!doc.body||doc.body.hasAttribute('data-lab-error')||doc.location.origin!==location.origin)throw Error();
   p.doc=doc;if(p.syncState!=='skipped')p.reason="";
   if(recovered){if(doc.location.href===recovered.href){p.recoveryNote='Проверьте состояние экрана'}else{p.reason='Не удалось перейти';p.syncState='skipped'}}
   followSubmission(p,panes,sync&&!scenarios.active&&!p.excluded,report);
   const controller=p.controller=new AbortController(),signal=controller.signal;
   gestures(doc,p,signal);shortcuts(doc,signal);
   doc.addEventListener('pointerdown',e=>{if(e.isTrusted){
     const wasGrid=!focus&&!comparing,changed=wasGrid&&(active!==p.id||picked.size||selected);
     if(wasGrid){picked.clear();selected=null}
     activate(p.id);
     if(changed){position();status();findings();publish()}
   }},{capture:true,signal});
   attachMirror(p,panes,()=>sync&&!scenarios.active&&!inspecting&&!p.excluded,report,signal,()=>$('#mirrorForms').checked);
   p.trace=[];p.run=(p.run||0)+1;p.steps=[];p.generation=0;
   for(const type of ['click','input','change','scroll','submit'])doc.addEventListener(type,e=>{
     const node=e.target===doc?doc.documentElement:e.target;
     const key=[type,path(node),node.localName,e.isTrusted];
     if(p.trace.length<=64&&(type!=='scroll'||String(p.trace.at(-1))!==String(key)))p.trace.push(key);
     p.generation++;
     if(type!=='scroll'||p.steps.at(-1)!==type)p.steps.push(type);
     if(p.steps.length>12)p.steps.shift();
   },{capture:true,passive:true,signal});
   const update=()=>{schedule(p);if(probe)refreshProbe()};
   const mutations=new MutationObserver(()=>{p.generation++;update()}),sizes=new ResizeObserver(update);
   mutations.observe(doc.body,{attributes:true,childList:true,subtree:true,characterData:true});
   sizes.observe(doc.body);sizes.observe(doc.documentElement);
   signal.addEventListener('abort',()=>{mutations.disconnect();sizes.disconnect()});
   for(const name of ['toggle','close','cancel','scroll','transitionend','animationend','load','input','click'])doc.addEventListener(name,update,{capture:true,passive:true,signal});
   doc.fonts?.ready.then(()=>{if(!signal.aborted)update()});
   schedule(p);
 }catch{p.state='error';if(recovered){p.reason='Не удалось перейти';p.syncState='skipped'}}
 paint(p);refreshProbe();
}
// The board owns the hit surface. No pointer event needs to enter the app.
const inspectButton=$('#inspect'),readout=$('#inspection');
let inspecting=false,probe=null,pinned=false,probeFrame=0;
const transfer=sharing(panes,()=>pinned?probe:null,selectorFor,auditDocument,scenarios.evidence);
function selectorFor(el){
 const parts=[];
 for(let node=el;node;node=node.parentElement){
   if(node.id){parts.unshift('#'+CSS.escape(node.id));break}
   const classes=Array.from(node.classList,c=>'.'+CSS.escape(c)).join('');
   parts.unshift(CSS.escape(node.localName)+classes);
   if(classes)break;
 }
 return parts.join(' > ');
}
function outline(p,el,kind){
 const r=el.getBoundingClientRect();
 const box=document.createElement('div');
 box.className='probe-'+kind;
 Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
 p.shield.append(box);
}
function showProbeContext(context){
 const actions=$('#probeActions'),pill=$('#probePinned'),meta=$('#probeContext'),help=$('#probeHelp'),details=$('#probeDetails');
 if(!context){
   ltext($('#probeTitle'),'Выберите элемент');actions.hidden=pill.hidden=meta.hidden=true;help.hidden=false;details.open=false;
   return;
 }
 const {el,p,r}=context;
 const names={a:'Ссылка',button:'Кнопка',input:'Поле ввода',textarea:'Поле ввода',select:'Список',img:'Изображение',svg:'Иконка',video:'Видео',p:'Абзац',h1:'Заголовок',h2:'Заголовок',h3:'Заголовок',label:'Подпись',nav:'Навигация',header:'Верхняя панель',footer:'Нижняя панель',form:'Форма'};
 const name=Object.hasOwn(names,el.localName)?names[el.localName]:'Элемент';
 const title=name+(name==='Элемент'?' · '+el.localName:'');
 const size=value=>Number(value.toFixed(1));
 const text='Экран '+p.width+' × '+p.height+' · Элемент '+size(r.width)+' × '+size(r.height)+' px';
 ltext($('#probeTitle'),title);
 ltext(meta,text);
 meta.hidden=false;actions.hidden=pill.hidden=!pinned;help.hidden=pinned;
 if(!pinned)details.open=false;
}
function refreshProbe(){
 if(!inspecting||probeFrame)return;
 probeFrame=requestAnimationFrame(()=>{
   probeFrame=0;
   if(!inspecting)return;
   for(const p of panes)p.shield.replaceChildren();
   if(!probe?.el.isConnected||!panes.includes(probe.p)||probe.p.frame.contentDocument!==probe.el.ownerDocument){
     probe=null;pinned=false;$('#queue').hidden=$('#share').hidden=true;transfer.pin();
     if(transfer.isEditing()){transfer.staleDraft();readout.classList.add("pinned")}else readout.classList.remove("pinned");
     ltext($('#probeText'),'Наведите на элемент и нажмите на него. Esc — выход');showProbeContext(null);
     return;
   }
   const {el,p}=probe,r=el.getBoundingClientRect(),s=p.frame.contentWindow.getComputedStyle(el);
   const selector=selectorFor(el),parent=el.parentElement;
   if(parent)outline(p,parent,'parent');
   outline(p,el,'target');
   const lines=[
     (pinned?'Закреплено · ':'')+'№'+p.id+' · '+p.width+' × '+p.height+' · '+selector,
     'Контейнер: '+(parent?selectorFor(parent):'—'),
     'CSS px · x '+r.x.toFixed(1)+' · y '+r.y.toFixed(1)+' · '+r.width.toFixed(1)+' × '+r.height.toFixed(1),
     'margin '+s.margin+' · padding '+s.padding,
     s.display+' · '+s.position+' · '+s.fontSize+' / '+s.lineHeight+' · '+s.color
   ];
   const sources=p.doc.querySelectorAll(selector);
   for(const other of panes){
     let state='экран недоступен';
     if(other.doc&&other.doc===other.frame.contentDocument){
       const matches=other===p?sources:other.doc.querySelectorAll(selector);
       if(matches.length>1)state='похожих элементов: '+matches.length;
       else if(!matches.length)state='элемент не найден';
       else if(other===p)continue;
       else if(sources.length!==1)state='на исходном экране несколько похожих элементов';
       else if(!matches[0].getClientRects().length)state='скрыто';
       else{
         state='элемент найден';
         outline(other,matches[0],'match');
       }
     }
     lines.push('№'+other.id+' · '+other.width+' × '+other.height+' · '+state);
   }
   readout.classList.toggle('pinned',pinned);showProbeContext({el,p,r});
   const details=lines.join('\n');
   ltext($('#probeText'),details);
   const bounds=p.frame.getBoundingClientRect();
   readout.classList.toggle('above',bounds.y+(r.y+r.height/2)*bounds.height/p.height>innerHeight/2);
 });
}
function addFindingDefect(e,p,f,feedback){
 if(!e.isTrusted)return;
 const fail=text=>{findingActionMessage={id:f.id,text};ltext(feedback,text)};
 if(transfer.isEditing()){transfer.warnEditing();fail('Сохраните или отмените описание дефекта.');return}
 const expected=findingTargets.get(f);
 const currentFinding=p.issues.find(i=>i.id===f.id);
 const latest=currentFinding&&findingTargets.get(currentFinding);
 try{
   if(active!==p.id||selected!==f.id||p.state!=='ready'||!expected||!latest||
      expected.doc!==p.doc||p.frame.contentDocument!==p.doc||expected.run!==p.run||latest.run!==p.run||
      expected.generation!==p.generation||latest.generation!==p.generation||expected.el!==latest.el||
      !expected.el.isConnected||expected.el.ownerDocument!==p.doc)throw Error();
   const matches=p.doc.querySelectorAll(f.selector);
   if(matches.length!==1||matches[0]!==expected.el||!expected.el.getClientRects().length||
      !auditDocument(p.doc.defaultView).issues.some(i=>i.code===f.code&&i.selector===f.selector))throw Error();
 }catch{
   fail('Замечание изменилось. Дождитесь проверки и выберите его снова.');
   return;
 }
 // Real diagnostics button event, same pin and capture path as picking from the canvas.
 // No synthetic clicks, implicit consent, automatic submission or sharing.
 findingActionMessage=null;ltext(feedback,'');inspectMode(true);probe={p,el:expected.el};pinned=true;$('#queue').hidden=$('#share').hidden=false;
 transfer.pin();refreshProbe();if(media.matches)side(false);transfer.openComposer(e);
}
function inspectMode(on){
 if(transfer.isEditing()){transfer.warnEditing();return}
 inspecting=on;pinned=false;probe=null;
 inspectButton.setAttribute('aria-pressed',String(on));
 readout.hidden=!on;$('#queue').hidden=$('#share').hidden=true;transfer.pin();
 surface.classList.toggle('inspecting',on);
 cursor()
 for(const p of panes){
   p.frame.inert=on;
   p.shield.replaceChildren();
 }
 refreshProbe();
}
inspectButton.onclick=()=>setMode(inspecting?'pointer':'inspect');
function mountShield(p){
 const shield=p.shield=document.createElement('div');
 shield.className='probe';
 p.frame.inert=inspecting;
 p.tile.append(shield);
 function hit(e){
   const b=shield.getBoundingClientRect();
   return b.width&&b.height?p.doc?.elementFromPoint((e.clientX-b.x)*p.width/b.width,(e.clientY-b.y)*p.height/b.height):null;
 }
 function pick(e,toggle){
   if(transfer.isEditing()){if(toggle)transfer.warnEditing();return}
   const el=hit(e);
   if(!el)return;
   pinned=toggle&&(!pinned||probe?.el!==el);
   probe={p,el};
   if(toggle){$('#probeDetails').open=false;$('#queue').hidden=$('#share').hidden=!pinned;transfer.pin()}
   refreshProbe();
 }
 shield.onpointermove=e=>{if(!pinned&&!e.buttons)pick(e,false)};
 shield.onpointerleave=()=>{if(!pinned){probe=null;refreshProbe()}};
 shield.onpointerdown=e=>{e.preventDefault();e.stopPropagation()};
 shield.onclick=e=>{e.stopPropagation();pick(e,true)};
 shield.onwheel=e=>{
   if(e.defaultPrevented)return;
   e.preventDefault();
   const unit=e.deltaMode===1?16:e.deltaMode===2?p.height:1;
   let node=hit(e);
   while(node&&node!==p.doc.scrollingElement){
     if(/auto|scroll/.test(p.doc.defaultView.getComputedStyle(node).overflowY)&&node.scrollHeight>node.clientHeight)break;
     node=node.parentElement;
   }
   node?.scrollBy(e.deltaX*unit,e.deltaY*unit);
   if(!pinned)pick(e,false);
 };
}

function mountResize(p,button){
 rememberOriginal(p);
 const handle=p.handle=document.createElement('div');
 handle.className='resize';handle.tabIndex=0;
 lattr(handle,'title','Ширина экрана '+p.id+' в CSS px · ← → · Shift ±10');
 handle.setAttribute('role','slider');
 lattr(handle,'aria-label',originalAttr(handle,'title'));
 handle.setAttribute('aria-valuemin','240');
 handle.setAttribute('aria-valuemax','2560');
 handle.setAttribute('aria-valuenow',p.width);
 canvas.append(handle);
 const label=document.createElement('span');
 label.className='resize-snap-label';label.hidden=true;handle.append(label);
 let drag,snapped=false;
 function showSnap(on){
   snapped=on;handle.classList.toggle('snap',on);label.hidden=!on;
   label.textContent=on?p.originalWidth+' px':'';
 }
 function resize(value,anchor){
   const width=Math.max(240,Math.min(2560,Math.round(value)));
   if(width===p.width)return;
   scenarios.revoke?.();
   scenarios.cancel(p);
   manual=scale;
   p.width=p.frame.width=width;
   p.frame.title=button.firstChild.data=width+' × '+p.height;
   handle.setAttribute('aria-valuenow',width);
   if(mode!=='all'&&mode!==type(p))mode='all';
   if(p.issues.some(f=>f.id===selected))selected=null;
   p.issues=[];p.viewport=p.measuredAt=p.documentWidth=undefined;
   position();
   // Packing can change rows. Keep the viewport origin fixed during drag.
   if(anchor)move(anchor.x-p.box.bounds.x,anchor.y-p.box.bounds.y);
   schedule(p);
 }
 function commit(){
   renderList();paint(p);saveLayout();
 }
 function recordSize(width){
   if(width!==p.width)recordUndo(()=>{if(panes.includes(p)){resize(width);commit()}});
 }
 p.restoreSize=()=>{
   if(p.width===p.originalWidth)return;
   const before=p.width;resize(p.originalWidth);recordSize(before);commit();
 };
 handle.onpointerdown=e=>{
   e.stopPropagation();
   if(e.button!==0||drag||!e.isPrimary)return;
   stopWorkspaceMotion();
   e.preventDefault();handle.focus({preventScroll:true});handle.setPointerCapture(e.pointerId);
   if(!focus&&!comparing){picked.clear();selected=null;activate(p.id);position()}
   drag={id:e.pointerId,start:e.clientX,width:p.width,scale,x:p.box.bounds.x+offsetX,y:p.box.bounds.y+offsetY};
   showSnap(false);
   surface.classList.add('resizing');
 };
 handle.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   const raw=drag.width+(e.clientX-drag.start)/drag.scale;
   const near=Math.abs(raw-p.originalWidth)*drag.scale<=(snapped?10:7);
   showSnap(near);resize(near?p.originalWidth:raw,drag);
 };
 handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=e=>{
   if(drag?.id!==e.pointerId)return;
   const before=drag.width,anchor=drag;
   const changed=p.width!==before;
   drag=null;surface.classList.remove('resizing');showSnap(false);
   if(changed){
     if(e.type==='pointercancel')resize(before,anchor);
     else{recordSize(before);commit()}
   }
 };
 handle.onkeydown=e=>{
   const step=e.shiftKey?10:1;
   const value={ArrowLeft:p.width-step,ArrowRight:p.width+step,ArrowUp:p.width+step,ArrowDown:p.width-step,Home:240,End:2560}[e.key];
   if(typeof value!=='number'||drag)return;
   e.preventDefault();if(!focus&&!comparing&&active!==p.id){picked.clear();activate(p.id);position()}
   const before=p.width;resize(value);recordSize(before);
   const edge=p.box.bounds.x+p.box.bounds.width+offsetX;
   const limit=surface.clientWidth-14;
   if(edge>limit||edge<4)move(offsetX+Math.min(limit,Math.max(4,edge))-edge,offsetY);
   commit();
 };
}
function mount(p,path){
 scenarios.revoke?.();
 Object.assign(p,{issues:[],revision:0,muted:new WeakMap(),state:'loading'});
 const tile=p.tile=document.createElement('article');
 tile.innerHTML='<button><b></b></button><small hidden>Не удалось открыть страницу. Возможно, сайт запрещает показ во фрейме</small><div class="mark" hidden></div>';
 scenarios.mount(p);
 p.error=tile.querySelector('small');ltext(p.error,p.error.textContent);p.mark=tile.querySelector('.mark');
 p.badge=tile.querySelector('b');
 const button=tile.querySelector('button');
 p.title=button;
 button.prepend(p.width+' × '+p.height);
 lattr(button,'title','Экран '+p.id+' · Shift + клик — мультивыбор · Двойной клик или Enter — на весь холст · Стрелки — переместить');
 button.setAttribute('aria-keyshortcuts','Enter Shift+Space');
 function select(multiple){
   if(focus||comparing)return;
   if(multiple){
     if(!picked.size&&active){const current=panes.find(x=>x.id===active);if(current)picked.add(current)}
     if(!picked.delete(p))picked.add(p);
   }else{picked.clear();picked.add(p)}
   selected=null;
   activate(picked.has(p)?p.id:([...picked].at(-1)?.id??0));position();publish();
 };
 button.onclick=e=>{if(e.detail<=1){select(e.shiftKey||e.ctrlKey||e.metaKey);button.focus({preventScroll:true})}};
 button.ondblclick=e=>{
   if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey)workspaceMotion(()=>expand(p));
 };
 button.onkeydown=e=>{
   if(e.code==='Space'&&e.shiftKey){e.preventDefault();if(!e.repeat)select(true);return}
   if(e.key==='Enter'){e.preventDefault();if(!e.repeat){stopWorkspaceMotion();expand(p)}return}
   const step={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];
   if(step&&!focus&&!comparing){
     e.preventDefault();
     const items=picked.has(p)?[...picked]:[p],before=offsetsBefore(items);
     for(const item of items)shiftPane(item,...step);
     recordUndo(()=>restoreOffsets(before));position();
   }
 };
 const frame=p.frame=document.createElement('iframe');
 frame.title=p.width+' × '+p.height;frame.width=p.width;frame.height=p.height;
 frame.referrerPolicy='no-referrer';
 frame.onload=()=>connect(p);
 frame.src=path;tile.append(frame);mountShield(p);canvas.append(tile);mountResize(p,button);
}
for(const p of panes)mount(p,config.path);
$('#all').onclick=e=>workspaceMotion(grid,!!e.detail);
$('#resetSize').onclick=()=>panes.find(p=>p.id===(focus||active))?.restoreSize();
$('#issues').onclick=e=>workspaceMotion(()=>inspector(aside.hidden||diagnostics.hidden),!!e.detail);
$('#close').onclick=e=>workspaceMotion(()=>inspector(false),!!e.detail);
$('#reload').onclick=()=>{for(const p of panes)if(!p.tile.classList.contains('off')){
 scenarios.cancel(p);
 try{p.frame.contentWindow.location.reload()}catch{p.frame.src=config.path}
}};
const dialog=$('#consent');
function toggle(value){stopMirror(panes);sync=value;lastAction=null;$('#sync').setAttribute('aria-pressed',String(sync));status();publish()}
$('#sync').onclick=()=>{if(sync)toggle(false);else{$('#mirrorForms').checked=false;$('#syncAdvanced').open=false;dialog.returnValue='';dialog.showModal()}};
dialog.onclose=()=>{if(dialog.returnValue==='yes')toggle(true)};
let surfaceFrame=0;
new ResizeObserver(()=>{if(!surfaceFrame)surfaceFrame=requestAnimationFrame(()=>{surfaceFrame=0;position()})}).observe(surface);
side(!media.matches);renderList();position();
async function heartbeat(){
 try{
   const cmd=await (await fetch('heartbeat',{headers:config.tab?{'X-Scenario-Tab':config.tab}:{}})).json();
   if(cmd.task)await scenarios.respond(cmd.task);
   if(cmd.nonce)await transfer.respond(cmd.nonce,cmd.selectionRequest);
   if(cmd.seq>command){
     command=cmd.seq;
     for(const p of panes){
       const f=p.issues.find(i=>i.id===cmd.findingId);
       if(f){choose(p,f);break}
     }
   }
 }catch{ltext($('#status'),'Доска отключена. Откройте её заново');$('#status').dataset.state='error'}
}
setInterval(heartbeat,1500);

const toolbar=$('header');
let toolbarFrame=0,toolbarHeight=0;
new ResizeObserver(()=>{
 if(toolbarFrame)return;
 toolbarFrame=requestAnimationFrame(()=>{
   toolbarFrame=0;const measured=toolbar.offsetHeight;
   if(measured!==toolbarHeight){toolbarHeight=measured;document.documentElement.style.setProperty('--bar',measured+'px')}
 });
}).observe(toolbar);
// A single tooltip for the whole toolbar. First hover is deliberate; once warm,
// crossing to a neighbouring tool is immediate, including across small gaps.
const tip=document.createElement('div');
tip.id='toolTip';tip.className='ui-tooltip';tip.setAttribute('role','tooltip');tip.setAttribute('aria-hidden','true');document.body.append(tip);
const TIP_DELAY=270,TIP_GRACE=150,TIP_EXIT=125;
let owner=null,pendingOwner=null,source=null,openTimer=0,closeTimer=0,coolTimer=0,warm=false,warmGroup=null,keyboardInput=true;
function describe(button,add){
 if(!button)return;
 const ids=new Set((button.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
 if(add)ids.add(tip.id);else ids.delete(tip.id);
 if(ids.size)button.setAttribute('aria-describedby',[...ids].join(' '));else button.removeAttribute('aria-describedby');
}
function caption(button){
 // Native title remains a fallback until the enhancement mounts. Never let a
 // delayed browser-native tooltip compete with the shared custom tooltip.
 if(button.title){if(!button.dataset.tip)lattr(button,'data-tip',originalAttr(button,'title'));clearAttr(button,'title')}
 return (button.dataset.tip||button.getAttribute('aria-label')||button.textContent).trim();
}
function placeTip(button){
 const rect=button.getBoundingClientRect(),width=tip.offsetWidth,height=tip.offsetHeight,gutter=4,gap=6;
 const left=Math.max(gutter,Math.min(innerWidth-width-gutter,rect.left+(rect.width-width)/2));
 const above=(button.closest('.board-tools')||rect.bottom+gap+height>innerHeight-gutter)&&rect.top-gap-height>=gutter;
 const top=Math.max(gutter,Math.min(innerHeight-height-gutter,above?rect.top-height-gap:rect.bottom+gap));
 tip.style.left=left+'px';tip.style.top=top+'px';
 const anchor=Math.max(0,Math.min(width,rect.left+rect.width/2-left));
 tip.style.setProperty('--tooltip-origin',anchor+'px '+(above?'bottom':'top'));
}
function clearOpen(){clearTimeout(openTimer);openTimer=0;pendingOwner=null}
function clearClose(){clearTimeout(closeTimer);closeTimer=0}
function clearCool(){clearTimeout(coolTimer);coolTimer=0}
function hideTip(immediate=false){
 clearOpen();clearClose();clearCool();
 const wasWarm=warm||tip.classList.contains('visible');
 describe(owner,false);owner=null;source=null;
 tip.toggleAttribute('data-instant',immediate);tip.classList.remove('visible');tip.setAttribute('aria-hidden','true');
 warm=!immediate&&wasWarm;
 if(!warm)warmGroup=null;
 if(warm){
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)warm=false;
   else coolTimer=setTimeout(()=>{warm=false;warmGroup=null;coolTimer=0},TIP_EXIT);
 }
}
function revealTip(button,instant,kind){
 clearOpen();clearClose();clearCool();
 const text=caption(button);
 if(!text||button.hidden||button.disabled||!button.getClientRects().length){hideTip(true);return}
 if(owner!==button)describe(owner,false);
 owner=button;source=kind;warm=true;warmGroup=tooltipGroup(button);
 tip.toggleAttribute('data-instant',instant);tip.textContent=text;placeTip(button);
 describe(button,true);tip.setAttribute('aria-hidden','false');tip.classList.add('visible');
}
const tooltipGroup=button=>button.id==='sidebar'?button:button.closest('.board-tools')||toolbar;
function showTip(button,kind){
 caption(button);clearOpen();clearClose();
 const group=tooltipGroup(button);
 if(kind==='focus'||(warm&&warmGroup===group)){revealTip(button,true,kind);return}
 if(warm&&warmGroup!==group)hideTip(true);
 pendingOwner=button;
 openTimer=setTimeout(()=>{if(pendingOwner===button)revealTip(button,false,kind)},TIP_DELAY);
}
function leaveTip(button,kind){
 if(pendingOwner===button)clearOpen();
 if(owner!==button||source!==kind)return;
 clearClose();closeTimer=setTimeout(()=>hideTip(false),TIP_GRACE);
}
for(const button of [...toolbar.querySelectorAll('button:not(.brand-menu button)'),$('#sidebar')]){
 caption(button);
 button.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')showTip(button,'hover')});
 button.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')leaveTip(button,'hover')});
 button.addEventListener('focus',()=>{if(keyboardInput&&button.matches(':focus-visible'))showTip(button,'focus')});
 button.addEventListener('blur',()=>leaveTip(button,'focus'));
}
// Going outside the toolbar fades immediately; only internal gaps get grace.
toolbar.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&(source==='hover'||pendingOwner)&&tooltipGroup(pendingOwner||owner)!==$('#sidebar'))hideTip(false)});
toolbar.addEventListener('focusout',e=>{if(!toolbar.contains(e.relatedTarget)&&source==='focus'&&owner?.id!=='sidebar')hideTip(false)});
toolbar.addEventListener('click',()=>hideTip(true),{capture:true});
document.addEventListener('pointerdown',()=>{keyboardInput=false;hideTip(true)},{capture:true});
document.addEventListener('keydown',e=>{keyboardInput=true;if(e.key==='Escape')hideTip(true)},{capture:true});
window.addEventListener('resize',()=>{if(owner)placeTip(owner)});
window.addEventListener('zametno:localechange',()=>hideTip(true));
window.addEventListener('blur',()=>hideTip(true));
window.addEventListener('pagehide',()=>hideTip(true));
window.addEventListener('popstate',()=>hideTip(true));
window.addEventListener('hashchange',()=>hideTip(true));
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideTip(true)});

initTour(config.uiPrefs,change=>workspaceMotion(()=>{change();position()}));
