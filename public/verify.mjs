import {ltext,lattr,originalAttr} from './locale.mjs';
import {buttonFeedback} from './button-feedback.mjs';
// Local witnesses never enter the board state or the reviewed MCP object.
const requireState=ok=>{if(!ok)throw Error('Incomplete replay')};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function digest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))];
}
function measure(p,selector,audit,path,full=true){
 const d=p.doc,w=d.defaultView,targets=d.querySelectorAll(selector),el=targets[0];
 requireState(targets.length===1&&p.frame.contentDocument===d&&p.state==='ready'&&
  d.readyState==='complete'&&d.fonts.status==='loaded'&&p.trace.length<=64&&
  !['waiting','checking','skipped','diverged'].includes(p.syncState)&&!d.getAnimations().length);
 const a=audit(w),r=el.getBoundingClientRect();
 requireState(!a.limited&&a.viewport.width===p.width&&a.viewport.height===p.height&&
  r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.left<p.width&&r.top<p.height&&
  !el.closest('[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true]'));
 for(let n=el;n;n=n.parentElement){
  const s=w.getComputedStyle(n);
  requireState(s.visibility==='visible'&&+s.opacity>0&&s.contentVisibility!=='hidden');
 }
 const hits=[.25,.5,.75].map(t=>el.contains(d.elementFromPoint(r.left+r.width*t,r.top+r.height*t)));
 const issues=a.issues.map(i=>{
  const nodes=d.querySelectorAll(i.selector);
  requireState(nodes.length===1);
  return [i.code,path(nodes[0])];
 });
 const rules=issues.filter(([,key])=>key===path(el)).map(([code])=>code);
 const row={id:p.id,width:p.width,height:p.height,documentWidth:a.documentWidth,
  box:{x:r.x,y:r.y,width:r.width,height:r.height},client:[el.clientWidth,el.clientHeight],
  scroll:[el.scrollWidth,el.scrollHeight],hits,rules};
 if(!full)return {row,issues};
 const state=[...d.querySelectorAll('html,body,body *')].map(n=>{
  const s=w.getComputedStyle(n);
  return [n.localName,[...n.attributes].filter(x=>x.name!=='style').map(x=>[x.name,x.value]),
   n.matches('script,style')?null:[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.data),
   n.value,n.checked,n.selected,n.scrollLeft,n.scrollTop,n.matches(':modal'),
   !!n.getClientRects().length,s.visibility,+s.opacity>0];
 });
 const scenario=p.scenario;
 const witness=digest([d.URL,w.devicePixelRatio,p.excluded,document.querySelector('#sync').getAttribute('aria-pressed'),p.trace,path(el),state]);
 return {row,issues,run:p.run,witness:scenario?Promise.all([scenario.initial,witness]).then(values=>{
  requireState(values[0]);return values;
 }):witness};
}
export function picture(data,crop,diagram){
 const {w,h,boxes}=diagram(data,crop),canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');
 for(const [x,y,r,b,color] of boxes){ctx.fillStyle='#'+color;ctx.fillRect(x,y,r-x,b-y)}
 return canvas;
}
function compare(before,after){
 let unresolved=false,regression=false;
 for(const [i,b] of before.samples.entries()){
  const a=after.samples[i],r=a.row,f=r.box;
  requireState(a.run>b.run&&same(b.witness,a.witness)&&r.id===b.row.id&&
   r.width===b.row.width&&r.height===b.row.height);
  if(a.issues.some(issue=>!b.issues.some(old=>same(old,issue))))regression=true;
  if(r.documentWidth>Math.max(r.width+2,b.row.documentWidth))regression=true;
  if(!r.rules.includes('overflow'))requireState(f.x>=0&&f.y>=0&&f.x+f.width<=r.width&&f.y+f.height<=r.height);
  if(!r.rules.includes('occlusion')&&!r.rules.includes('overflow'))requireState(r.hits.every(Boolean));
  for(const code of b.row.rules){
   if(r.rules.includes(code)){unresolved=true;continue}
   if(code==='tap-target')requireState(f.width>=24&&f.height>=24);
   if(code==='overflow')requireState(r.documentWidth<=r.width+2&&f.x>=-2&&f.x+f.width<=r.width+2);
   if(code==='text-clip')requireState(r.client.every((v,j)=>v>0&&r.scroll[j]<=v+2));
   if(code==='occlusion')requireState(r.hits.every(Boolean));
  }
 }
 return regression?'regression':unresolved?'unresolved':'fixed';
}
export function verification(panes,current,selectorFor,audit,path,diagram){
 const $=s=>document.querySelector(s),button=$('#verify'),panel=$('#comparison'),summary=$('#verdict');
 const swap=buttonFeedback(button,{labels:['Сохранить замер','Сравнить замер']});
 let before,timer,reviewed,epoch=0;
 function show(status,message,en){
  panel.hidden=false;summary.dataset.status=status;ltext(summary,message,en);
 }
 function pin({fresh=false,keyboard=true}={}){
  reviewed=null;epoch++;button.hidden=!current();button.disabled=$('#share').disabled=false;
  swap.set(before?1:0,{instant:!fresh||keyboard});
  lattr(button,'title',before?'Сравнить с замером до исправления':'Сохранить замер до исправления');lattr(button,'aria-label',originalAttr(button,'title'));
  if(before){
   if(fresh)show('unverified','Замер сохранён. Обновите экраны, повторите шаги и выберите тот же элемент. Замер доступен 15 минут.','Measurement saved. Refresh the screens, repeat the steps and select the same element. The measurement is available for 15 minutes.');
   else show('unverified','Обновите экраны, повторите шаги и выберите тот же элемент. Замер доступен 15 минут.');
  }
 }
 function bind(valid,revoke,get){
  $('#forget').onclick=()=>{
   clearTimeout(timer);before=null;revoke();pin();panel.hidden=true;
   $('#pair').replaceChildren();$('#numbers').textContent='';
  };
  button.onclick=async e=>{
   if(!e.isTrusted)return;
   const ticket=++epoch;
   button.disabled=$('#share').disabled=true;reviewed=null;revoke();
   $('#pair').replaceChildren();$('#numbers').textContent='';
   if(before)$('#pair').append(picture(before.shot,false,diagram));
   show('unverified','Сравниваем экраны…');
   try{
    requireState(valid());
    const {p,el}=current(),data=get(),selector=selectorFor(el);
    const samples=panes.map(n=>measure(n,selector,audit,path));
    requireState(new Set(panes.map(n=>n.width)).size>=2);
    await Promise.all(samples.map(async s=>{s.witness=await s.witness}));
    await new Promise(resolve=>setTimeout(resolve,250));
    requireState(ticket===epoch&&valid());
    const controls=samples.map(({row,issues})=>({row,issues}));
    const stable=()=>same(controls,panes.map(n=>measure(n,selector,audit,path,false)));
    requireState(stable());
    const rows=samples.map(s=>s.row);
    const shot={profile:data.profile,fragment:data.fragment,parents:data.parents.slice(0,1),screen:data.screen};
    if(!before){
     requireState(rows.find(r=>r.id===p.id)?.rules.length);
     before={samples,rows,shot,scenario:data.scenario};
     timer=setTimeout($('#forget').onclick,900000);
     $('#pair').replaceChildren(picture(shot,false,diagram));
     $('#numbers').textContent=JSON.stringify(rows,null,2);
     pin({fresh:true,keyboard:!e.detail});return;
    }
    requireState(same(before.scenario,data.scenario));
    requireState(same(before.shot.profile,shot.profile)&&samples.length===before.samples.length);
    const status=compare(before,{samples});
    const after=rows.map((row,i)=>({...row,newRules:samples[i].issues
     .filter(issue=>!before.samples[i].issues.some(old=>same(old,issue))).map(([code])=>code)}));
    const diagramsDiffer=!same(diagram(before.shot,false),diagram(shot,false));
    const result={status,diagramsDiffer,before:before.rows,after,screenBefore:before.shot};
    $('#pair').replaceChildren(...[before.shot,shot].map(s=>picture(s,false,diagram)));
    $('#numbers').textContent=JSON.stringify({до:before.rows,после:after},null,2);
    show(status,({fixed:'Замечание устранено по замерам',unresolved:'Замечание осталось',regression:'Новые замечания'})[status]+' · '+rows.map(r=>r.width).join(', ')+' px. '+(diagramsDiffer?'Схемы отличаются.':'Схемы совпадают.')+' Для передачи измерений агенту откройте предпросмотр данных.');
    reviewed=stable;data.verification=result;
   }catch{
    if(ticket===epoch)show('unverified','Не удалось сравнить. Обновите экраны разных размеров, повторите шаги и выберите тот же элемент, для которого сохранили замер.');
   }finally{if(ticket===epoch)button.disabled=$('#share').disabled=false}
  };
 }
 return {pin,bind,stable:()=>!reviewed||reviewed()};
}
