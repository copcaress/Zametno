import crypto from 'node:crypto';
import {engines,auditDocument} from './scanner.mjs';

export const devices={
  iphone:{label:'iPhone',width:390,height:844,engine:'webkit',touch:true,dpr:3},
  android:{label:'Android',width:412,height:915,engine:'chromium',touch:true,dpr:2.625},
  tablet:{label:'Tablet',width:768,height:1024,engine:'webkit',touch:true,dpr:2},
  desktop:{label:'Desktop',width:1440,height:900,engine:'chromium',touch:false,dpr:1},
  laptop:{label:'Laptop',width:1280,height:800,engine:'chromium',touch:false,dpr:1}
};
const random=()=>crypto.randomBytes(8).toString('hex');
const bounded=(n,min,max,def)=>Number.isFinite(+n)?Math.max(min,Math.min(max,Math.round(+n))):def;
export function localURL(s){const u=new URL(String(s));if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password)throw Error('Live workspace accepts only a local project URL.');return u.href}
function config(input={}){
  const preset=Object.hasOwn(devices,input.preset)?devices[input.preset]:devices.iphone;
  const width=bounded(input.width,240,2560,preset.width),height=bounded(input.height,320,2160,preset.height);
  const requestedDpr=Number.isFinite(+input.dpr)?Math.max(.5,Math.min(4,+input.dpr)):preset.dpr;
  // Bound device backing-store area at 8 megapixels; ordinary phone presets retain their DPR.
  const dpr=Math.min(requestedDpr,Math.sqrt(8000000/(width*height)));
  return {preset:Object.hasOwn(devices,input.preset)?input.preset:'iphone',label:typeof input.label==='string'&&input.label.trim()?input.label.trim().slice(0,60):preset.label,width,height,engine:['chromium','webkit'].includes(input.engine)?input.engine:preset.engine,touch:typeof input.touch==='boolean'?input.touch:preset.touch,dpr,dark:!!input.dark};
}
const sessions=new Map(), browserPromises=new Map(), MAX=4;let reserved=0;
async function engineBrowser(engine){
  if(!browserPromises.has(engine)){
    let pending;pending=engines[engine].launch({headless:true}).then(b=>{b.on('disconnected',()=>{if(browserPromises.get(engine)===pending)browserPromises.delete(engine)});return b}).catch(e=>{if(browserPromises.get(engine)===pending)browserPromises.delete(engine);throw e});
    browserPromises.set(engine,pending);
  }
  return browserPromises.get(engine)
}
async function retireUnused(){
  const closing=[];
  for(const [e,p] of browserPromises)if(![...sessions.values()].some(s=>[...s.panes.values()].some(x=>x.cfg.engine===e))){browserPromises.delete(e);closing.push(p.then(b=>b.close()).catch(()=>{}))}
  await Promise.all(closing)
}
function workspace(id){const s=sessions.get(id);if(!s||s.closed)throw Error('Сессия закрыта. Попросите агента открыть проект заново.');s.touched=Date.now();return s}
function pane(s,id){const p=s.panes.get(id);if(!p)throw Error('Экран не найден');return p}
function publicPane(p){return {id:p.id,...p.cfg,ready:!!p.page&&!p.error,loading:p.loading,error:p.error||null,url:p.page?.url()||p.url,revision:p.revision}}
function publicWorkspace(s){return {id:s.id,project:s.project,url:s.url,panes:[...s.panes.values()].map(publicPane),devices}}
async function makeContext(s,p){
 const browser=await engineBrowser(p.cfg.engine);
 const context=await browser.newContext({viewport:{width:p.cfg.width,height:p.cfg.height},deviceScaleFactor:p.cfg.dpr,hasTouch:p.cfg.touch,isMobile:p.cfg.touch,colorScheme:p.cfg.dark?'dark':'light',acceptDownloads:false});
 p.context=context;const page=await context.newPage();p.page=page;
 await context.route('**/*',async r=>{const req=r.request();if(req.isNavigationRequest()&&req.frame()===page.mainFrame()){try{const u=new URL(req.url());if(u.origin!==new URL(s.url).origin)return r.abort()}catch{return r.abort()}}return r.continue()});
 page.on('popup',pop=>void pop.close().catch(()=>{}));
 page.on('dialog',dialog=>void dialog.dismiss().catch(()=>{}));
 page.on('pageerror',e=>{p.errors.push(String(e.message).slice(0,200));if(p.errors.length>15)p.errors.shift()});
 try{await page.goto(p.url,{waitUntil:'domcontentloaded',timeout:12000});p.error=null}catch(e){p.error=String(e.message).split('\n')[0].slice(0,200)}
}
async function setUp(s,p){p.loading=true;p.error=null;try{await makeContext(s,p)}catch(e){p.error=String(e.message).split('\n')[0].slice(0,200)}finally{p.loading=false;p.revision++}}
function queue(p,fn){p.pending=(p.pending||0)+1;const x=p.queue.then(fn).finally(()=>{p.pending--});p.queue=x.catch(()=>{});return x}
function dirty(p,clear=false){p.lastFrame=0;if(clear)p.frame=null;p.revision++}
function serializeSync(s,fn){const x=(s.syncQueue||Promise.resolve()).then(fn);s.syncQueue=x.catch(()=>{});return x}

// This function is serialized into the target page by Playwright. Keep it
// self-contained and use identities, not viewport coordinates, for matching.
function semanticProbe(arg){
 const interacted='button,a[href],input,textarea,select,summary,label,[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=textbox]';
 const elementArg=arg instanceof Element,mode=elementArg?'candidate':arg.mode;
 let el=elementArg?arg:mode==='keyboard'?document.activeElement:document.elementFromPoint(arg.x,arg.y);
 if(mode==='scroll'){
   while(el&&el!==document.body&&el!==document.documentElement){
     const c=getComputedStyle(el),vertical=el.scrollHeight>el.clientHeight+1&&/(auto|scroll|overlay)/.test(c.overflowY),horizontal=el.scrollWidth>el.clientWidth+1&&/(auto|scroll|overlay)/.test(c.overflowX);
     if((arg.dy&&vertical)||(arg.dx&&horizontal))break;el=el.parentElement;
   }
   if(!el||el===document.body||el===document.documentElement)return {document:true};
 }else if(!elementArg){
   el=el?.closest(interacted)||el?.closest('[data-testid],[data-test],[data-cy],[id]');
 }
 if(!el||el===document.body||el===document.documentElement)return null;
 if(el.tagName==='LABEL'&&el.control)el=el.control;
 if(el.tagName==='INPUT'&&el.type==='hidden')return null;
 const n=v=>String(v||'').trim().replace(/\s+/g,' ').slice(0,140);
 const attr=k=>n(el.getAttribute(k));
 const type=attr('type').toLowerCase(),tag=el.tagName.toLowerCase(),editable=el.isContentEditable||['input','textarea','select'].includes(tag);
 const implicit=tag==='button'||tag==='summary'?'button':tag==='a'?'link':tag==='textarea'?'textbox':tag==='select'?'combobox':tag==='input'?({checkbox:'checkbox',radio:'radio',range:'slider',button:'button',submit:'button',reset:'button',search:'searchbox',number:'spinbutton'}[type]||'textbox'):(el.isContentEditable?'textbox':'generic');
 const role=attr('role')||implicit;
 const label=n((el.labels?[...el.labels].map(x=>x.innerText).join(' '):''));
 const labelledBy=n(attr('aria-labelledby').split(' ').map(id=>document.getElementById(id)?.textContent||'').join(' '));
 const name=n(attr('aria-label')||labelledBy||label||attr('title')||attr('alt')||((role==='button'||role==='link'||role==='tab'||role==='menuitem'||role==='option')?(tag==='input'?el.value:el.innerText):'')||attr('placeholder'));
 const sensitive=editable&&(['password','email','tel','file','hidden'].includes(type)||/(password|passcode|secret|token|otp|one-time-code|credit|cc-|cvv|cvc|ssn|passport|phone|card.number|security.code|pin.code)/i.test([attr('autocomplete'),attr('name'),attr('id'),attr('aria-label'),label,attr('placeholder')].join(' ')));
 const anchor=el.closest('a[href]');let external=false;
 if(anchor){try{external=new URL(anchor.href,location.href).origin!==location.origin}catch{external=true}}
 const ids=['data-testid','data-test','data-cy','id'].map(k=>[k,attr(k)]).filter(x=>x[1]);
 const rect=el.getBoundingClientRect();
 return {ids,role,name,label,placeholder:attr('placeholder'),nameAttr:attr('name'),tag,type,sensitive,external,editable,disabled:!!el.disabled||attr('aria-disabled')==='true',visible:rect.width>0&&rect.height>0};
}
async function uniqueVisible(locator){
 const count=await locator.count();if(!count||count>15)return null;
 let found=null;for(let i=0;i<count;i++){const item=locator.nth(i);if(await item.isVisible()){if(found)return null;found=item}}return found
}
async function findMatch(page,signature){
 if(!signature||signature.sensitive||signature.external||signature.disabled)return null;
 const candidates=[];
 for(const [key,value] of signature.ids)candidates.push(page.locator('['+key+'='+JSON.stringify(value)+']'));
 if(signature.label)candidates.push(page.getByLabel(signature.label,{exact:true}));
 if(signature.role!=='generic'&&signature.name)candidates.push(page.getByRole(signature.role,{name:signature.name,exact:true}));
 if(signature.placeholder)candidates.push(page.getByPlaceholder(signature.placeholder,{exact:true}));
 if(signature.nameAttr)candidates.push(page.locator('[name='+JSON.stringify(signature.nameAttr)+']'));
 for(const candidate of candidates){
   try{
     const loc=await uniqueVisible(candidate);if(!loc)continue;
     const actual=await loc.evaluate(semanticProbe);
     if(!actual||actual.sensitive||actual.external||actual.disabled||!actual.visible)continue;
     // A stable ID may be reused by an app for different screens/states;
     // validate the role and, when available, the accessible label.
     if(actual.role!==signature.role||(signature.name&&actual.name&&actual.name!==signature.name)||
        (signature.editable!==actual.editable))continue;
     return loc;
   }catch{}
 }
 return null
}
async function sendKey(page,input){
 const k=String(input.key||'');if(k.length===1)await page.keyboard.insertText(k);else if(/^(Backspace|Delete|Enter|Escape|Tab|Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Shift\+Tab|ControlOrMeta\+[aAcCvVxX])$/.test(k))await page.keyboard.press(k)
}
async function scrollAt(p,x,y,input){
 const page=p.page,dx=bounded(input.dx,-3000,3000,0),dy=bounded(input.dy,-3000,3000,0);
 // WebKit's mobile emulation has no mouse wheel. Translate the host wheel
 // to the nearest actual scroll container instead of throwing.
 if(!(p.cfg.engine==='webkit'&&p.cfg.touch)){try{await page.mouse.move(x,y);await page.mouse.wheel(dx,dy);return}catch{}}
 await page.evaluate(({x,y,dx,dy})=>{
   let el=document.elementFromPoint(x,y);
   while(el&&el!==document.body&&el!==document.documentElement){
     const c=getComputedStyle(el),vertical=el.scrollHeight>el.clientHeight+1&&/(auto|scroll|overlay)/.test(c.overflowY),horizontal=el.scrollWidth>el.clientWidth+1&&/(auto|scroll|overlay)/.test(c.overflowX);
     if((dy&&vertical)||(dx&&horizontal)){el.scrollBy(dx,dy);return}el=el.parentElement;
   }
   window.scrollBy(dx,dy);
 },{x,y,dx,dy})
}
async function mirrorTo(s,p,input,signature,sourceURL){
 if(!p.page||p.loading||p.error||p.page.url()!==sourceURL)return 'different-page-or-not-ready';
 const page=p.page;
 if(input.type==='wheel'&&signature?.document){await page.evaluate(({dx,dy})=>window.scrollBy(dx,dy),{dx:bounded(input.dx,-3000,3000,0),dy:bounded(input.dy,-3000,3000,0)});dirty(p);return null}
 const loc=await findMatch(page,signature);if(!loc)return 'no-unique-safe-match';
 if(input.type==='click'){if(p.cfg.touch)await loc.tap({timeout:1600});else await loc.click({timeout:1600})}
 else if(input.type==='move'){if(p.cfg.touch)return 'no-hover-on-touch';await loc.hover({timeout:1200})}
 else if(input.type==='wheel'){const r=await loc.boundingBox();if(!r)return 'not-visible';await scrollAt(p,r.x+r.width/2,r.y+r.height/2,input)}
 else if(input.type==='key'||input.type==='text'){
   if(!signature.editable)return 'not-an-editable-field';
   if(!await loc.evaluate(el=>document.activeElement===el||el.contains(document.activeElement)))return 'field-not-focused';
   if(input.type==='text')await page.keyboard.insertText(String(input.text||'').slice(0,2000));else await sendKey(page,input);
 }
 dirty(p);return null
}
function addPane(s,input){
 if(reserved>=MAX)throw Error('Можно открыть до четырёх экранов. Уберите один экран или закройте другую доску.');
 const p={id:random(),cfg:config(input),url:s.url,context:null,page:null,loading:true,error:null,revision:0,queue:Promise.resolve(),pending:0,frame:null,lastFrame:0,errors:[]};
 reserved++;s.panes.set(p.id,p);void queue(p,()=>setUp(s,p));return p
}
async function closePane(s,p){if(p.closed)return;p.closed=true;s.panes.delete(p.id);try{await queue(p,async()=>{await p.context?.close().catch(()=>{});p.page=null;p.context=null;p.frame=null})}finally{reserved--}}
async function close(s){s.closed=true;sessions.delete(s.id);await Promise.all([...s.panes.values()].map(p=>closePane(s,p)));await retireUnused()}
export function createLive(input){
 const url=localURL(input.url),project=String(input.project||'Локальный проект').slice(0,100);
 // Reuse a still-open workspace for the same project, avoiding duplicate browser sessions.
 for(const s of sessions.values())if(s.url===url&&!s.closed){s.touched=Date.now();return publicWorkspace(s)}
 const requested=Array.isArray(input.panes)&&input.panes.length?input.panes.slice(0,MAX):[{preset:'android',label:'Galaxy / Xiaomi',width:360,height:800},{preset:'iphone',width:390,height:844},{preset:'desktop'}];
 const count=reserved;
 if(count+requested.length>MAX)throw Error('Закройте предыдущую доску, чтобы открыть новую. Можно открыть до четырёх экранов.');
 const s={id:random(),url,project,panes:new Map(),touched:Date.now(),closed:false,syncQueue:Promise.resolve()};sessions.set(s.id,s);
 for(const c of requested)addPane(s,c);
 return publicWorkspace(s)
}
export async function liveAction(id,pid,input){
 const s=workspace(id);
 if(input.type==='add')return publicPane(addPane(s,input.config));
 if(input.type==='close-workspace'){await close(s);return {ok:true}}
 const p=pane(s,pid);
 if(input.type==='remove'){await closePane(s,p);await retireUnused();return {ok:true}}
 const synchronize=input.sync===true&&['click','move','wheel','key','text'].includes(input.type);
 let signature=null,sourceURL=null;
 const source=()=>queue(p,async()=>{
  if(input.type==='configure'){
    const next=config({...p.cfg,...input.config});const rebuild=next.engine!==p.cfg.engine||next.touch!==p.cfg.touch||next.dpr!==p.cfg.dpr;
    p.url=p.page?.url()||p.url;p.cfg=next;p.frame=null;
    if(rebuild||!p.page||p.error){await p.context?.close().catch(()=>{});p.context=null;p.page=null;await setUp(s,p);await retireUnused()}else{await p.page.setViewportSize({width:next.width,height:next.height});await p.page.emulateMedia({colorScheme:next.dark?'dark':'light'});dirty(p,true)}
    return publicPane(p);
  }
  if(input.type==='reload'){if(p.page){try{await p.page.reload({waitUntil:'domcontentloaded',timeout:10000});p.error=null}catch(e){p.error=String(e.message).split('\n')[0].slice(0,200)}}else await setUp(s,p);dirty(p,true);return publicPane(p)}
  if(!p.page||p.error)throw Error(p.error||'Экран загружается');
  const page=p.page;
  const x=bounded(input.x,0,p.cfg.width-1,0),y=bounded(input.y,0,p.cfg.height-1,0);
  if(synchronize){
    sourceURL=page.url();
    const mode=input.type==='key'||input.type==='text'?'keyboard':input.type==='wheel'?'scroll':'pointer';
    try{signature=await page.evaluate(semanticProbe,{mode,x,y,dx:input.dx,dy:input.dy})}catch{}
  }
  switch(input.type){
    case 'click':if(p.cfg.touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);break;
    case 'move':if(!p.cfg.touch)await page.mouse.move(x,y);break;
    case 'wheel':await scrollAt(p,x,y,input);break;
    case 'key':await sendKey(page,input);break;
    case 'text':await page.keyboard.insertText(String(input.text||'').slice(0,2000));break;
    case 'back':await page.goBack({waitUntil:'domcontentloaded',timeout:8000}).catch(()=>{});break;
    case 'forward':await page.goForward({waitUntil:'domcontentloaded',timeout:8000}).catch(()=>{});break;
    case 'inspect':return {url:page.url(),...await page.evaluate(auditDocument),...await page.evaluate(()=>({title:document.title,scrollY:window.scrollY,visibleText:document.body.innerText.slice(0,2000)})),errors:p.errors};
    default:throw Error('Неизвестное действие');
  }
  dirty(p);return publicPane(p)
 });
 if(!synchronize)return source();
 // Serialize batches per session, but do not hold the source pane queue
 // while awaiting other panes; that can deadlock on concurrent actions.
 return serializeSync(s,async()=>{
   const result=await source(),targets=[...s.panes.values()].filter(q=>q.id!==pid);
   const outcomes=await Promise.all(targets.map(q=>queue(q,async()=>{
     try{return {id:q.id,reason:await mirrorTo(s,q,input,signature,sourceURL)}}catch{return {id:q.id,reason:'interaction-failed'}}
   })));
   const skipped=outcomes.filter(x=>x.reason);
   return {...result,syncSummary:{matched:outcomes.length-skipped.length,skipped:skipped.length,total:outcomes.length,details:skipped}};
 })
}
export function liveInfo(id){return publicWorkspace(workspace(id))}
export async function liveFrame(id,pid){
 const s=workspace(id),p=pane(s,pid);if(!p.page||p.error||p.loading)return null;
 if(p.frame&&Date.now()-p.lastFrame<120)return p.frame;
 if(p.capturing)return p.frame||p.capturing;
 // Interactive actions take precedence. No new screenshot task waits
 // behind them, and only the latest buffer is retained per pane.
 if(p.pending>0)return p.frame;
 p.capturing=queue(p,async()=>{
   if(!p.page||p.error||p.loading)return null;
   try{
     const data=await p.page.screenshot({type:'jpeg',quality:72,scale:'css',timeout:2500});
     const etag='"'+crypto.createHash('sha256').update(data).digest('hex').slice(0,32)+'"';
     if(p.frame?.etag!==etag)p.frame={data,etag};
     p.lastFrame=Date.now();return p.frame
   }catch{return p.frame}
 }).finally(()=>{p.capturing=null});
 return p.capturing
}
export async function closeAllLive(){await Promise.all([...sessions.values()].map(close));await Promise.all([...browserPromises.values()].map(async x=>{try{await (await x).close()}catch{}}))}
let cleaning=false;
setInterval(async()=>{if(cleaning)return;cleaning=true;try{for(const s of sessions.values())if(Date.now()-s.touched>10*60*1000)await close(s);await retireUnused()}finally{cleaning=false}},30000).unref();
