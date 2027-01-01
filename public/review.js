const $=s=>document.querySelector(s),query=new URLSearchParams(location.search),kind=query.get('kind');
const validId=id=>typeof id==='string'&&/^[a-f0-9]{16}$/.test(id);
const validWidth=n=>Number.isInteger(n)&&n>=240&&n<=2560;
const args=kind==='signals'?{id:query.get('id')}:{before:query.get('before'),after:query.get('after'),width:Number(query.get('width'))};
const valid=kind==='signals'?validId(args.id):kind==='vision'&&validId(args.before)&&validId(args.after)&&args.before!==args.after&&validWidth(args.width);
const names={overflow:'Выход за экран','text-clip':'Обрезание текста','tap-target':'Малая область нажатия',occlusion:'Перекрытие элемента'};
const limits={masked:'Все области исключены. Сравнение невозможно.',viewport:'Разные размеры, масштаб или профиль.',state:'Состояние изменилось между замерами.',unsupported:'Нет стабильной пары. Нужны два завершённых запуска в одном сеансе сервера на localhost с одинаковой шириной.'};
const preview=$('#preview'),approve=$('#approve');let token=null,deadline=0,generation=0,displayed=null;
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node};
const button=label=>{const b=el('button','ui-button',label);b.type='button';b.dataset.variant='outline';b.dataset.size='sm';return b};
function status(message=''){const node=$('#status');node.hidden=!message;node.textContent=message}
async function api(url,body){
 const response=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const json=await response.json();if(!response.ok)throw Error(json.error||'Не удалось получить данные.');return json;
}
function reset(){
 token=null;deadline=0;displayed=null;$('#results').hidden=true;$('#evidence').replaceChildren();$('#consent').hidden=true;$('#data').textContent='';
 $('#packet').open=false;approve.hidden=false;approve.disabled=true;$('#resultCode').hidden=true;$('#code').value='';status();
}
function reportImage(id,width){
 if(!validId(id)||!validWidth(width))throw Error('Недоступный снимок.');
 return '/preview/'+id+'/'+width+'.jpg';
}
function clipBox(box,width,height){
 const percentage=(n,max)=>Math.max(0,Math.min(100,n/max*100));
 const left=percentage(box.x,width),top=percentage(box.y,height),right=percentage(box.x+box.w,width),bottom=percentage(box.y+box.h,height);
 return {left:left+'%',top:top+'%',width:Math.max(0,right-left)+'%',height:Math.max(0,bottom-top)+'%'};
}
async function signals(data,output){
 const report=await api('/api/run/'+args.id);
 for(const group of [...data.groups].sort((a,b)=>b.members.length-a.members.length)){
   const section=el('article');
   const title=el('h3','',names[group.rule]||group.rule);
   const actions=el('div','member-actions');
   const sample=el('div','review-sample');sample.hidden=true;
   section.append(title,el('p','ui-hint',group.cause),actions,sample);output.append(section);
   for(const member of group.members){
     const row=report.results.find(r=>r.width===member.width),issue=row?.issues?.[member.index];
     const btn=button(member.width+' × '+member.height+' px');
     btn.setAttribute('aria-pressed','false');btn.onclick=e=>{
       if(!e.isTrusted||!row||!issue)return;
       // The preview stays local; the consent packet is only the numerical allowlist.
       for(const other of actions.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===btn));
       sample.replaceChildren();sample.hidden=false;
       const shot=el('div','shot'),img=el('img'),mark=el('span','mark');
       img.alt='Снимок проверяемой страницы';img.src=reportImage(args.id,member.width);
       Object.assign(mark.style,clipBox(member.box,member.width,member.height));
       shot.append(img,mark);
       const details=el('p','ui-hint',issue.message+' · '+issue.selector);sample.append(details,shot);
     };
     actions.append(btn);
   }
 }
}
async function vision(data,mask,output){
 const {width,before,after}=args;
 const {dynamic,adaptive,sensitive,unsupported}=data.excluded;
 output.append(el('p','ui-hint','Устойчивые изменения: '+data.total+'. Исключено ячеек 16 px: динамика '+dynamic+', адаптация '+adaptive+', приватные '+sensitive+', неподдерживаемые '+unsupported+'.'));
 const images=await Promise.all([before,after].map(async id=>{const img=new Image();img.src=reportImage(id,width);await img.decode();return img}));
 for(const {x,y,w,h,pixels} of data.regions){
   const section=el('article'),pair=el('div','masked-pair');
   section.append(el('h3','',''+w+' × '+h+' CSS px'),el('p','ui-hint','x '+x+', y '+y+' · изменено '+pixels+' пикселей вне масок'),pair);
   for(const [index,img] of images.entries()){
     const c=el('canvas'),figure=el('figure');c.width=w;c.height=h;
     const ctx=c.getContext('2d'),cols=Math.ceil(width/16);
     ctx.drawImage(img,x,y,w,h,0,0,w,h);
     // No unmasked canvas is ever mounted in the DOM.
     ctx.fillStyle='#667085';
     for(const i of mask)ctx.fillRect((i%cols)*16-x,Math.floor(i/cols)*16-y,16,16);
     figure.append(c,el('figcaption','',index===0?'До':'После'));pair.append(figure);
   }
   output.append(section);
 }
}
if(!valid)status('Ссылка на подтверждение неполная или устарела. Запросите новую у агента.');
else{
 $('#title').textContent=kind==='signals'?'Похожие замечания':'Визуальное сравнение';
 $('#intro').textContent=kind==='signals'?'Возможные общие причины. Проверьте каждое замечание на снимке.':'Устойчивые визуальные изменения. Сравнение не подтверждает наличие дефекта.';
 $('#resultsTitle').textContent=kind==='signals'?'Группы замечаний':'Области изменений';
 $('#consentInfo').textContent=kind==='signals'?'Агент сможет прочитать измерения и группы замечаний, без снимков, адресов и текста страницы.':'Агент сможет прочитать числовые доказательства и схемы без снимков.';
 preview.hidden=false;preview.textContent=kind==='signals'?'Показать группы':'Показать сравнение';
 preview.onclick=async e=>{
   if(!e.isTrusted||preview.disabled)return;
   const epoch=++generation;
   reset();preview.disabled=true;
   try{
     const response=await api('/api/'+kind+'/preview',args);
     if(epoch!==generation)return;
     if(response.limit){status(limits[response.limit]||'Сравнение недоступно.');return}
     const data=response.data;
     if(kind==='signals')await signals(data,$('#evidence'));else await vision(data,response.mask,$('#evidence'));
     if(epoch!==generation)return;
     if(kind==='signals'&&!data.groups.length)$('#evidence').append(el('p','ui-hint','Замечаний нет.'));
     if(kind==='vision'&&!data.regions.length)$('#evidence').append(el('p','ui-hint','Устойчивых изменений нет.'));
     token=response.token;deadline=Date.now()+120000;displayed=JSON.stringify(data,null,2);
     $('#data').textContent=displayed;$('#results').hidden=false;$('#consent').hidden=false;
     approve.disabled=false;
   }catch(error){status(error.message)}
   finally{if(epoch===generation)preview.disabled=false}
 };
 approve.onclick=async e=>{
   if(!e.isTrusted||approve.disabled||!$('#packet').open||!token||!displayed||$('#data').textContent!==displayed||Date.now()>deadline){if(e.isTrusted)status('Обновите данные для подтверждения.');return}
   const epoch=generation;approve.disabled=true;preview.disabled=true;
   try{
     const {code}=await api('/api/'+kind+'/approve',{token});
     if(epoch!==generation)return;
     token=null;approve.hidden=true;$('#code').value=code;$('#codeInfo').textContent='Передайте код агенту для '+(kind==='signals'?'take_signal_review':'take_visual_review')+'. Код действует 2 минуты от проверки.';
     $('#resultCode').hidden=false;$('#code').focus();$('#code').select();
   }catch(error){status(error.message+' Повторите проверку.')}
   finally{if(epoch===generation)preview.disabled=false}
 };
}
