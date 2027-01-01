import {baseline,baselineMeta,parseDeviceData,MAX_IMPORT_BYTES} from './devices.js';
const $=s=>document.querySelector(s), id=new URLSearchParams(location.search).get('id'), panes=new Map();
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}), savedKey='zametno.aggregate-devices.v1';
const pluralRules=new Intl.PluralRules('ru');
const sizeCount=n=>n+' '+({one:'размер',few:'размера',many:'размеров',other:'размеров'})[pluralRules.select(n)];
const issueCount=n=>n+' '+({one:'замечание',few:'замечания',many:'замечаний',other:'замечания'})[pluralRules.select(n)];
let info,mode='all',scale=.65,stopped=false,active=null,sync=false,dataMode='baseline',imported=null,userZoom=false,showExtra=false;
const desktopPresets=[{id:'desktop',label:'Desktop',width:1440,height:900,engine:'chromium',touch:false,dpr:1,devices:['Desktop']},{id:'laptop',label:'Laptop',width:1280,height:800,engine:'chromium',touch:false,dpr:1,devices:['Laptop']},{id:'tablet',label:'Tablet',width:768,height:1024,engine:'webkit',touch:true,dpr:2,devices:['Tablet']}];
try{
 const raw=localStorage.getItem(savedKey);
 if(raw){const old=JSON.parse(raw);if(Array.isArray(old.rows)&&old.rows.length<=500)imported=old}
 else{
  // One previous catalog in this same local origin may use the earlier namespace.
  // Preserve the aggregate byte-for-byte; never delete it or choose between ambiguous keys.
  const candidates=Object.keys(localStorage).filter(key=>key.endsWith('.aggregate-devices.v1')&&key!==savedKey);
  if(candidates.length===1){const previous=localStorage.getItem(candidates[0]);const data=JSON.parse(previous);
   if(data&&typeof data.source==='string'&&Array.isArray(data.rows)&&data.rows.length>0&&data.rows.length<=500&&data.rows.every(row=>row&&Number.isInteger(row.width)&&Number.isInteger(row.height)&&['chromium','webkit'].includes(row.engine)&&Array.isArray(row.devices))){
    imported=data;localStorage.setItem(savedKey,previous);
   }
  }
 }
}catch{}
const status=(text,error=false)=>{$('#status').textContent=text;$('#status').classList.toggle('error',error)};
async function api(suffix='',body){const r=await fetch('/api/live/'+id+suffix,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(e.error||'Не удалось связаться с сервером')}return r.json()}
function visible(p){return mode==='all'||(mode==='mobile'&&p.cfg.touch)||(mode==='desktop'&&!p.cfg.touch)}
function size(p){p.el.style.setProperty('--pane-w',Math.round(p.cfg.width*scale)+'px');p.el.style.setProperty('--pane-h',Math.round(p.cfg.height*scale)+'px')}
function fit(){
 if(userZoom)return;
 const list=[...panes.values()].filter(visible);if(!list.length)return;
 const canvas=$('#panes'),style=getComputedStyle(canvas),gap=parseFloat(style.columnGap)||24;
 const available=canvas.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0);
 const vertical=canvas.clientHeight-(parseFloat(style.paddingTop)||0)-(parseFloat(style.paddingBottom)||0);
 const chrome=Math.max(...list.map(p=>p.el.querySelector('.tile-chrome').offsetHeight+32));
 // Only the presentation scale changes. In a narrow workspace, fit the first
 // visible screen and keep remaining screens horizontally reachable.
 const narrow=available<560,fitList=narrow?[list[0]]:list;scale=.25;
 for(let k=20;k>=5;k--){const candidate=k/20;
   const needed=fitList.reduce((n,p)=>n+(narrow?p.cfg.width*candidate:Math.max(parseFloat(getComputedStyle(p.el).getPropertyValue('--tile-min'))||288,p.cfg.width*candidate)),0)+gap*(fitList.length-1);
   if(needed<=available&&Math.max(...fitList.map(p=>p.cfg.height*candidate))<=vertical-chrome){scale=candidate;break}
 }
 $('#zoom').value=Math.round(scale*100);$('#zoom-value').textContent=Math.round(scale*100)+'%';for(const p of panes.values())size(p)
}
function currentData(){return dataMode==='custom'?imported?.rows||[]:baseline}
function updateCoverage(){const unique=new Set([...panes.values()].map(p=>p.cfg.width+'x'+p.cfg.height+'|'+p.cfg.engine));const rows=currentData();const matched=rows.filter(r=>unique.has(r.width+'x'+r.height+'|'+r.engine));const shares=matched.filter(r=>r.share!=null);const sum=shares.reduce((a,r)=>a+r.share,0);$('#coverage').textContent=shares.length?'Открыто: '+fmt.format(sum)+'% выборки':matched.length?'Открыто '+sizeCount(matched.length):'Выберите устройства';}
function update(p,c){p.cfg={...p.cfg,...c};const el=p.el;
 el.classList.toggle('ready',c.ready??p.cfg.ready);el.classList.toggle('failed',!!p.cfg.error);el.querySelector('.tile-title strong').textContent=p.cfg.label;el.querySelector('.tile-title strong').title=p.cfg.label+' · DPR '+Number(p.cfg.dpr??1).toFixed(2);el.querySelector('.resolution').textContent=p.cfg.width+' × '+p.cfg.height;el.querySelector('.tile-url').textContent=p.cfg.url||info.url;el.querySelector('.engine').value=p.cfg.engine;el.querySelector('.theme').setAttribute('aria-pressed',String(p.cfg.dark));el.querySelector('.theme use').setAttribute('href',p.cfg.dark?'#i-moon':'#i-sun');for(const k of ['width','height'])if(document.activeElement!==el.querySelector('.'+k))el.querySelector('.'+k).value=p.cfg[k];el.hidden=!visible(p);size(p);
 if(p.cfg.loading||p.cfg.error){el.querySelector('.screen-state').textContent=p.cfg.error||'Загрузка…';el.querySelector('.screen-state').hidden=false}
 updateCoverage()
}
function setActive(p){active=p.id;for(const x of panes.values())x.el.classList.toggle('active',x.id===active)}
const syncedTypes=new Set(['click','key','text','wheel','move']);
async function action(p,body){if(stopped||p.removed)return;try{const result=await api('/'+p.id,{...body,...(syncedTypes.has(body.type)?{sync}: {})});if(result.id)update(p,result);p.next=0;p.quiet=0;if(result.syncSummary){const s=result.syncSummary;for(const o of panes.values()){o.next=0;o.quiet=0}if(body.type!=='move')status('Синхронизация: '+s.matched+' из '+s.total+' экранов'+(s.skipped?' · не удалось повторить: '+s.skipped:''));}return result}catch(e){status(e.message,true)}}
function localCoords(p,e){const r=p.screen.getBoundingClientRect();return {x:Math.max(0,Math.min(p.cfg.width-1,Math.round((e.clientX-r.left)*p.cfg.width/r.width))),y:Math.max(0,Math.min(p.cfg.height-1,Math.round((e.clientY-r.top)*p.cfg.height/r.height)))}}
function enqueue(p,body){p.input=p.input.then(()=>action(p,body)).catch(()=>{});return p.input}
// Coalesce high-frequency motion; never enqueue hundreds of redundant pointer events.
function highFrequency(p,body){if(p.pendingMotion&&body.type==='wheel'&&p.pendingMotion.type==='wheel'){p.pendingMotion.dx+=body.dx;p.pendingMotion.dy+=body.dy;p.pendingMotion.x=body.x;p.pendingMotion.y=body.y}else p.pendingMotion=body;if(p.motionScheduled)return;p.motionScheduled=true;p.input=p.input.then(async()=>{let b=p.pendingMotion;p.pendingMotion=null;if(b)await action(p,b);p.motionScheduled=false;if(p.pendingMotion){const next=p.pendingMotion;p.pendingMotion=null;highFrequency(p,next)}}).catch(()=>{p.motionScheduled=false})}
function scroll(p,x,y,dx,dy){highFrequency(p,{type:'wheel',x,y,dx,dy})}
const observer=new IntersectionObserver(entries=>{for(const entry of entries){const p=panes.get(entry.target.dataset.pane);if(p){p.onScreen=entry.isIntersecting;if(p.onScreen){p.next=0;p.quiet=0}else if(p.controller)p.controller.abort()}}},{root:$('#panes'),rootMargin:'48px'});
function dispose(p){p.removed=true;observer.unobserve(p.screen);p.controller?.abort();if(p.url)URL.revokeObjectURL(p.url);p.img.removeAttribute('src');p.url=null;panes.delete(p.id);p.el.remove()}
function make(c){
 const el=$('#tile').content.firstElementChild.cloneNode(true),p={id:c.id,cfg:c,el,screen:el.querySelector('.screen'),img:el.querySelector('img'),url:null,etag:null,next:0,inflight:false,input:Promise.resolve(),removed:false,onScreen:false,quiet:0};panes.set(p.id,p);$('#panes').append(el);p.screen.dataset.pane=p.id;observer.observe(p.screen);
 el.querySelector('.remove').onclick=async()=>{if(await action(p,{type:'remove'})){dispose(p);fit();summary();renderCatalog()}};
 el.querySelector('.engine').onchange=e=>enqueue(p,{type:'configure',config:{engine:e.target.value}});
 el.querySelector('.theme').onclick=()=>enqueue(p,{type:'configure',config:{dark:!p.cfg.dark}});
 el.querySelector('.rotate').onclick=()=>enqueue(p,{type:'configure',config:{width:p.cfg.height,height:p.cfg.width}});
 el.querySelector('.reload').onclick=()=>enqueue(p,{type:'reload'});
 el.querySelector('.back').onclick=()=>enqueue(p,{type:'back'});
 el.querySelector('.size-controls').onsubmit=e=>{e.preventDefault();enqueue(p,{type:'configure',config:{width:+el.querySelector('.width').value,height:+el.querySelector('.height').value}})};
 el.querySelector('.inspect').onclick=async()=>{setActive(p);const r=await action(p,{type:'inspect'});if(r)inspect(p,r)};
 let down=null,hoverAt=0,wheelTimer,dx=0,dy=0,last;
 p.screen.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();setActive(p);p.screen.focus({preventScroll:true});p.screen.setPointerCapture(e.pointerId);down={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,dragged:false}});
 p.screen.addEventListener('pointermove',e=>{if(down){const moved=Math.hypot(e.clientX-down.x,e.clientY-down.y)>6;if(moved||down.dragged){down.dragged=true;const c=localCoords(p,e);scroll(p,c.x,c.y,(down.lastX-e.clientX)/scale,(down.lastY-e.clientY)/scale);down.lastX=e.clientX;down.lastY=e.clientY}}else if(!p.cfg.touch&&performance.now()-hoverAt>130){hoverAt=performance.now();highFrequency(p,{type:'move',...localCoords(p,e)})}});
 p.screen.addEventListener('pointerup',e=>{if(down&&!down.dragged)void enqueue(p,{type:'click',...localCoords(p,e)});down=null});
 p.screen.addEventListener('pointercancel',()=>{down=null});
 p.screen.addEventListener('wheel',e=>{e.preventDefault();last=localCoords(p,e);dx+=e.deltaX;dy+=e.deltaY;if(!wheelTimer)wheelTimer=setTimeout(()=>{scroll(p,last.x,last.y,dx/scale,dy/scale);dx=dy=0;wheelTimer=null},35)},{passive:false});
 p.screen.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&!['a','c','x','v'].includes(e.key.toLowerCase()))return;if(e.key==='v'&&(e.metaKey||e.ctrlKey))return;if(e.key==='Tab'&&e.altKey)return;e.preventDefault();let k=e.key;if(e.metaKey||e.ctrlKey)k='ControlOrMeta+'+k;else if(e.key==='Tab'&&e.shiftKey)k='Shift+Tab';enqueue(p,{type:'key',key:k})});
 p.screen.addEventListener('paste',e=>{e.preventDefault();enqueue(p,{type:'text',text:e.clipboardData.getData('text')})});
 update(p,c);return p
}
function inspect(p,r){const box=$('#findings');box.replaceChildren();const h=document.createElement('div');h.className='detail-title';h.textContent=p.cfg.width+' × '+p.cfg.height;box.append(h);const m=document.createElement('p');m.textContent=issueCount(r.issues.length)+' вёрстки · '+p.cfg.engine;box.append(m);
 for(const i of r.issues){const e=document.createElement('div');e.className='issue';const title=document.createElement('b');title.textContent=i.message;const code=document.createElement('code');code.textContent=i.selector;e.append(title,code);box.append(e)}if(!r.issues.length){const e=document.createElement('p');e.textContent='Замечаний вёрстки нет. Стиль и поведение интерфейса оцените вручную.';box.append(e)}$('#inspector').hidden=false;fit()}
function summary(){status(panes.size+' / 4 экранов · '+(sync?'Синхронизация включена. Только тестовые данные.':'Экраны работают независимо'));updateCoverage()}
async function frame(p){
 if(stopped||p.removed||!p.onScreen||p.el.hidden||document.hidden||p.inflight)return;
 p.inflight=true;const controller=new AbortController();p.controller=controller;try{
 const r=await fetch('/api/live/'+id+'/'+p.id+'/frame',{headers:p.etag?{'If-None-Match':p.etag}:{},signal:controller.signal});
 if(r.status===304){p.quiet=Math.min(p.quiet+1,8)}else if(r.status===200){const blob=await r.blob();if(p.removed||controller.signal.aborted)return;const url=URL.createObjectURL(blob),old=p.url;p.url=url;p.etag=r.headers.get('etag');p.img.src=url;p.img.hidden=false;p.el.querySelector('.screen-state').hidden=true;p.el.classList.add('ready');p.quiet=0;try{await p.img.decode()}catch{}if(old)URL.revokeObjectURL(old)}else if(!r.ok)throw Error('Экран недоступен')
 }catch(e){if(!stopped&&!controller.signal.aborted)status(e.message,true)}finally{p.inflight=false;p.controller=null;p.next=performance.now()+(p.id===active?115:280)+Math.min(p.quiet*100,650)}
}
let lastInfo=0,timer;
async function loop(){if(stopped)return;if(document.hidden){timer=setTimeout(loop,1000);return}const now=performance.now();for(const p of panes.values())if(now>=p.next)void frame(p);if(now-lastInfo>2000){lastInfo=now;try{const current=await api();for(const c of current.panes){const p=panes.get(c.id);if(p)update(p,c)} }catch(e){status(e.message,true);if(e.message.includes('Сессия закрыта')){stopped=true;for(const p of [...panes.values()])dispose(p);return}}}timer=setTimeout(loop,80)}
document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const p of panes.values())p.controller?.abort();else for(const p of panes.values()){p.next=0;p.quiet=0}});
window.addEventListener('pagehide',()=>{clearTimeout(timer);for(const p of panes.values()){p.controller?.abort();if(p.url)URL.revokeObjectURL(p.url)}});
function setCatalog(open){$('#catalog').hidden=!open;$('#catalog-toggle').setAttribute('aria-expanded',String(open));if(open)renderCatalog();requestAnimationFrame(fit)}
function deviceRow(row){const btn=document.createElement('button');btn.className='device-row';btn.type='button';btn.disabled=panes.size>=4;btn.title=[row.label,...(row.devices||[])].join(' · ');btn.setAttribute('aria-label','Добавить '+row.width+' × '+row.height+' '+row.label);const detail=document.createElement('span');detail.className='device-detail';const size=document.createElement('strong');size.textContent=row.width+' × '+row.height;const label=document.createElement('span');label.className='device-label';label.textContent=row.label;detail.append(size,label);const meta=document.createElement('span');meta.className='share';meta.textContent=(row.shareText||'')+'  ';const plus=document.createElement('span');plus.className='tiny-add';plus.textContent='+';meta.append(plus);btn.append(detail,meta);if(row.share!=null){const bar=document.createElement('span');bar.className='share-track';const i=document.createElement('i');i.style.width=Math.max(1,Math.min(100,row.share))+'%';bar.append(i);btn.append(bar)}btn.onclick=()=>addDevice(row);return btn}
function section(label,rows){const heading=document.createElement('div');heading.className='device-section-label';heading.textContent=label;$('#device-list').append(heading,...rows.map(deviceRow))}
function renderCatalog(){$('#builtin-data').setAttribute('aria-pressed',String(dataMode==='baseline'));$('#custom-data').setAttribute('aria-pressed',String(dataMode==='custom'));const list=$('#device-list');list.replaceChildren();const rows=currentData();const meta=dataMode==='baseline'?baselineMeta:imported;
 $('#dataset-meta').textContent=meta?.totalUsers?fmt.format(meta.totalUsers)+' пользователей':dataMode==='custom'?'Ваш файл':'';
 if(dataMode==='baseline'){section('Топ-10 · '+fmt.format(baselineMeta.top10Percent)+'% выборки',rows.slice(0,10));if(showExtra)section('Другие размеры из выборки',rows.slice(10));const more=document.createElement('button');more.className='control full';more.textContent=showExtra?'Скрыть дополнительные размеры':'Ещё '+sizeCount(rows.length-10);more.onclick=()=>{showExtra=!showExtra;renderCatalog()};list.append(more);$('#dataset-note').textContent='Данные одной выборки, не мирового рынка. Размеры в CSS-пикселях. В списке не все размеры.'}
 else{if(rows.length)section('Импортированные размеры · '+rows.length,rows);else{const p=document.createElement('p');p.className='catalog-note';p.textContent='Загрузите файл со статистикой размеров экранов, без личных данных и идентификаторов пользователей.';list.append(p)}$('#dataset-note').textContent=imported?'Источник: '+(imported.source||'локальный файл')+'. Данные хранятся только в этом браузере.':'Поддерживаются width, height, share, count, device, engine.'}
 section('Компьютеры и планшеты',desktopPresets);updateCoverage();$('#add').disabled=panes.size>=4}
async function addDevice(row){if(panes.size>=4){status('Можно открыть до 4 экранов. Уберите один, чтобы добавить новый.',true);return}try{const c=await api('/workspace',{type:'add',config:{preset:row.touch?(row.engine==='webkit'?'iphone':'android'):'desktop',label:row.label,width:row.width,height:row.height,engine:row.engine,touch:row.touch,dpr:row.dpr}});make(c);if(!visible(panes.get(c.id))){mode='all';document.querySelector('[data-mode=all]').click()}fit();summary();renderCatalog();if(window.innerWidth<=1050)setCatalog(false)}catch(e){status(e.message,true)}}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b))});for(const p of panes.values())p.el.hidden=!visible(p);userZoom=false;fit()});
$('#fit').onclick=()=>{userZoom=false;fit()};
$('#zoom').oninput=e=>{userZoom=true;scale=+e.target.value/100;$('#zoom-value').textContent=e.target.value+'%';for(const p of panes.values())size(p)};
$('#sync').onclick=()=>{sync=!sync;$('#sync').setAttribute('aria-pressed',String(sync));summary()};
$('#catalog-toggle').onclick=()=>{userZoom=false;setCatalog($('#catalog').hidden)};
$('#add').onclick=()=>setCatalog(true);
$('#close-catalog').onclick=()=>{userZoom=false;setCatalog(false)};
$('#builtin-data').onclick=()=>{dataMode='baseline';renderCatalog()};
$('#custom-data').onclick=()=>{dataMode='custom';renderCatalog()};
$('#import-button').onclick=()=>$('#import-file').click();
$('#import-file').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>MAX_IMPORT_BYTES)throw Error('Файл больше 512 КБ');const data=parseDeviceData(await file.text(),file.name);imported=data;try{localStorage.setItem(savedKey,JSON.stringify(data))}catch{}dataMode='custom';renderCatalog();$('#import-status').textContent='Размеры из файла: '+data.rows.length+(data.invalidRows?' · пропущено '+data.invalidRows:'');}catch(err){$('#import-status').textContent=err.message}finally{e.target.value=''}};
$('#template-link').href='data:text/csv;charset=utf-8,'+encodeURIComponent('width,height,share,device,engine\n390,844,24.5,iPhone 13,webkit\n360,800,31.2,Galaxy S24,chromium\n');
$('#reload-all').onclick=()=>Promise.all([...panes.values()].map(p=>enqueue(p,{type:'reload'})));
$('#close-inspector').onclick=()=>{$('#inspector').hidden=true;fit()};
$('#end').onclick=async()=>{try{await api('/workspace',{type:'close-workspace'});stopped=true;clearTimeout(timer);for(const p of [...panes.values()])dispose(p);const e=document.createElement('p');e.className='live-empty';e.textContent='Доска закрыта. Попросите агента открыть проект заново.';$('#panes').append(e);status('Все экраны закрыты')}catch(e){status(e.message,true)}};
new ResizeObserver(()=>fit()).observe($('#panes'));
try{if(!/^[a-f0-9]{16}$/.test(id))throw Error('Попросите агента открыть проект в Zametno.');info=await api();$('#project').textContent=info.project;$('#project-url').textContent=info.url;for(const c of info.panes)make(c);setCatalog(window.innerWidth>1050);renderCatalog();fit();summary();void loop()}catch(e){status(e.message,true);$('#project').textContent='Проект не открыт';$('#add').disabled=true}
