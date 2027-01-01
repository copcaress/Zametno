const profiles=panes=>panes.map(({id,width,height})=>({id,width,height}));
const reasonFor=(state,message)=>{
 if(state==='verified')return 'observed';
 if(state==='waiting')return 'pending';
 if(message.includes('Тайм-аут'))return 'timeout';
 if(message.includes('Нет цели'))return 'missing';
 if(/Несколько|неоднозначен/.test(message))return 'ambiguous';
 if(message.includes('запрещённая'))return 'unsafe';
 if(message.includes('документ'))return 'changed';
 return 'unavailable';
};
export function consent(config,panes,choose,current,observed){
 const dialog=document.createElement('dialog');
 const preview=document.createElement('pre'),approve=document.createElement('button'),
  cancel=document.createElement('button'),code=document.createElement('output');
 dialog.id='scenarioReview';dialog.className='ui-dialog';dialog.setAttribute('aria-labelledby','scenarioReviewTitle');
 const title=document.createElement('h2'),description=document.createElement('p'),actions=document.createElement('div');
 title.id='scenarioReviewTitle';title.className='ui-dialog-title';title.textContent='Разрешить агенту запустить сценарий?';
 description.className='ui-dialog-description';description.textContent='Запуск перезапустит все экраны и приостановит синхронизацию.';
 actions.className='ui-dialog-actions';approve.className='ui-button';cancel.className='ui-button';cancel.dataset.variant='outline';
 actions.append(approve,cancel);dialog.append(title,description,preview,code,actions);
 document.body.append(dialog);
 approve.textContent='Разрешить один запуск';
 cancel.textContent='Отменить';
 let grant,seen;
 const revoke=()=>{grant=null;code.textContent='';dialog.close()};
 dialog.oncancel=revoke;
 cancel.onclick=revoke;
 window.addEventListener('pagehide',revoke);
 function review(item){
  revoke();
  const docs=panes.map(p=>p.doc),runs=panes.map(p=>p.run);
  const describe=()=>JSON.stringify({project:config.project,origin:config.origin,version:1,
    revision:config.revision,scenario:item.id,panels:profiles(panes),scenarios:config.scenarios},null,2);
  const text=describe();
  const valid=()=>dialog.open&&preview.textContent===text&&describe()===text&&panes.every((p,i)=>
    p.doc&&p.doc===docs[i]&&p.run===runs[i]&&p.frame.contentDocument===p.doc&&
    p.doc.URL===new URL(config.path,location.origin).href&&p.frame.isConnected&&
    p.frame.contentWindow.innerWidth===p.width&&p.frame.contentWindow.innerHeight===p.height);
  preview.textContent=text;
  approve.hidden=false;
  approve.onclick=e=>{
   if(!e.isTrusted||!valid())return revoke();
   const key=crypto.randomUUID().replaceAll('-',''),expires=performance.now()+120000;
   grant={key,item,valid:()=>performance.now()<expires&&valid()};
   approve.hidden=true;
   code.textContent='Код для агента на 2 минуты · '+key;

   cancel.focus();
   setTimeout(()=>{if(grant?.key===key)revoke()},120000);
  };
  dialog.showModal();
 }
 async function respond(task){
  if(task.tab!==config.tab||task.revision!==config.revision||seen===task.nonce)return;
  seen=task.nonce;
  const post=payload=>fetch('scenario',{method:'POST',
    body:JSON.stringify({nonce:task.nonce,tab:config.tab,...payload})});
  let data=null;
  if(task.action==='run'){
   const ticket=grant;
   if(ticket&&ticket.key===task.code&&ticket.item.id===task.scenario&&ticket.valid()){
    // A delayed heartbeat must not run a timed-out or superseded request.
    const start=performance.now();
    const response=await post({claim:true});
    if(!response.ok||performance.now()-start>1500||grant!==ticket||!ticket.valid()){
     if(grant===ticket)revoke();
     return post({data:null});
    }
    revoke();
    choose(ticket.item);
    data={started:true,scenario:ticket.item.id};
   }else if(ticket?.key===task.code)revoke();
  }else if(current()){
   data={scenario:current().id,panes:profiles(panes).map((profile,i)=>{
    const p=panes[i],result=p.result;
    let state=result.dataset.state||'skipped',reason=reasonFor(state,result.textContent);
    if(state==='verified'&&!observed(p)){state='skipped';reason='changed'}
    return {...profile,state,reason,step:p.step||0};
   })};
  }
  await post({data});
 }
 return {review,respond,revoke};
}
