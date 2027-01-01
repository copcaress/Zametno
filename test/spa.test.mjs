import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,boardState,closeBoard} from '../boards.mjs';

const fixture=`<!doctype html>
<style>button,input{padding:10px}body{margin:8px}dialog{min-width:120px}</style>
<div id="wizard" data-lab-step="start">
<button id="start" type="button">Start</button>
<section id="panel" hidden>
<button id="open" type="button">Edit</button>
<dialog id="other"><button>Close</button></dialog>
<dialog id="editor"><input id="amount"><button id="save">Close</button></dialog>
<button id="broken" aria-pressed="false">Broken</button>
<button id="noop">No change</button>
<button id="late">Late</button>
<form id="local"><button>Continue</button></form>
</section>
</div>
<script>
const q=s=>document.querySelector(s),step=v=>q('#wizard').dataset.labStep=v;
const slow=innerWidth!==360;
q('#start').onclick=()=>setTimeout(()=>{step('panel');q('#panel').hidden=false},slow?500:0);
q('#open').onclick=()=>{
 q('#open').dataset.calls=Number(q('#open').dataset.calls||0)+1;
 setTimeout(()=>q('#editor').showModal(),slow?350:0);
};
q('#save').onclick=()=>q('#editor').close();
q('#broken').onclick=e=>{if(!slow)e.target.setAttribute('aria-pressed','true')};
q('#local').onsubmit=e=>{e.preventDefault();step('done')};
q('#noop').onclick=()=>q('#noop').dataset.calls=Number(q('#noop').dataset.calls||0)+1;
q('#late').onclick=()=>step('late');
</script>`;
for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' orders delayed SPA interactions, verifies state, and cancels stale work',{timeout:90000},async()=>{
   const server=http.createServer((_,res)=>{res.setHeader('content-type','text/html');res.end(fixture)});
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const count=15;
   const b=await createBoard({url:'http://127.0.0.1:'+server.address().port,count});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     const errors=[];page.on('pageerror',e=>errors.push(e.message));
     page.setDefaultTimeout(6500);
     await page.goto(b.dashboard);
     await page.waitForFunction(n=>document.querySelectorAll('article.ready').length===n,count);
     await page.click('#sync');await page.click('#syncAdvanced summary');await page.check('#mirrorForms');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]');
     const first=page.frameLocator('iframe').first();
     const click=s=>first.locator(s).click();
     await click('#start');await click('#open');
     await first.locator('#amount').fill('123');
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#amount').value==='123'));
     await page.waitForTimeout(600);
     assert.equal(boardState(b.id).lastAction.verified,count-1);
     assert(!JSON.stringify(boardState(b.id).lastAction).includes('"123"'));
     await page.keyboard.press('Escape');
     await page.waitForFunction(()=>Array.from(frames).every(w=>!w.document.querySelector('#editor').open));
     await click('#open');
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#editor').open));
     assert(await page.evaluate(()=>Array.from(frames).every(w=>w.document.querySelector('#open').dataset.calls==='2')));
     await click('#save');
     await page.waitForFunction(()=>Array.from(frames).every(w=>!w.document.querySelector('#editor').open));
     await click('#local button');
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#wizard').dataset.labStep==='done'));
     await click('#broken');
     await page.waitForTimeout(3000);
     const state=boardState(b.id);
     assert.equal(state.lastAction.diverged,count-1);
     assert.equal(state.lastAction.verified,0);
     assert(state.lastAction.results.every(r=>r.state==='diverged'&&r.actual==='different'));
     const waitAction=async(seq,condition)=>{
       const until=Date.now()+6500;
       while(Date.now()<until){
         const a=boardState(b.id).lastAction;
         if(a?.seq>seq&&condition(a))return a;
         await page.waitForTimeout(40);
       }
       assert.fail('Missing mirror result after step '+seq);
     };
     const block=(disabled,index=14)=>page.evaluate(([disabled,index])=>{
       frames[index].document.querySelector('#open').disabled=disabled;
     },[disabled,index]);
     await block(true);
     await click('#open');
     const skipped=await waitAction(state.lastAction.seq,a=>a.skipped===1&&a.verified===13);
     const missed=skipped.results?.find(r=>r.id===boardState(b.id).panes[14].id);
     assert.equal(missed?.state,'skipped');
     assert.equal(missed.expected,'open');
     assert.equal(missed.actual,'closed');
     assert.match(missed.reason,/цели/);
     assert((await page.locator('#status').getAttribute('title')).includes('Не удалось найти нужный элемент'));
     await block(false);
     await click('#save');
     await waitAction(skipped.seq,a=>a.skipped===1);
     let seq=boardState(b.id).lastAction.seq;
     for(let i=0;i<10;i++){
       for(const action of ['open','input','save']){
         const delay=i===0&&action==='open';
         if(delay)await block(true,13);
         if(action==='input')await first.locator('#amount').fill(String(8000+i));
         else await click('#'+action);
         if(delay){
           await waitAction(seq,a=>a.pending===1&&a.results.some(r=>r.state==='waiting'));
           await block(false,13);
         }
         const result=await waitAction(seq,a=>a.verified===14&&a.kind===(action==='input'?'input':'click'));
         seq=result.seq;
         assert(result.results.every(r=>r.state==='verified'));
         assert(!JSON.stringify(result).includes(String(8000+i)));
         await page.waitForFunction(([action,i])=>Array.from(frames).every(w=>
           w.document.querySelector('#editor').open===(action!=='save')&&
           w.document.querySelector('#amount').value===String(action==='open'?(i?7999+i:123):8000+i)
         ),[action,i]);
       }
     }

     await page.frameLocator('iframe').nth(1).locator('#noop').click();
     const unknown=await waitAction(seq,a=>a.results?.every(r=>r.state==='unknown'));
     assert.equal(unknown.source,boardState(b.id).panes[1].id);
     assert.equal(unknown.verified,0);
     assert(await page.evaluate(()=>Array.from(frames).every(w=>w.document.querySelector('#noop').dataset.calls==='1')));
     await page.evaluate(()=>Array.from(frames).slice(1).forEach(w=>w.document.querySelector('#late').disabled=true));
     await click('#late');await page.click('#sync');
     await page.evaluate(()=>Array.from(frames).slice(1).forEach(w=>w.document.querySelector('#late').disabled=false));
     await page.waitForTimeout(250);
     assert(await page.evaluate(()=>Array.from(frames).slice(1).every(w=>w.document.querySelector('#wizard').dataset.labStep==='done')));
     assert.deepEqual(errors,[]);
   }finally{await browser.close();closeBoard(b.id);server.close()}
 });
}

for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' cancels stale jobs and recovers late fields once',async()=>{
   let writes=0;
   const server=http.createServer((req,res)=>{
     if(req.method==='POST'){writes++;res.end();return}
     res.setHeader('content-type','text/html');
     res.end(`<!doctype html><style>button,input{padding:12px}</style>
       <button id="act">Act</button><input id="field">
       <form id="write"><button>Submit</button></form>
       <script>
       window.calls=0;window.edits=0;
       act.onclick=()=>window.calls++;
       field.oninput=()=>window.edits++;
       document.querySelector('form').onsubmit=e=>{
         e.preventDefault();fetch('/save',{method:'POST'});
       };
       </script>`);
   });
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const b=await createBoard({url:'http://127.0.0.1:'+server.address().port,count:3});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     page.setDefaultTimeout(6000);
     await page.goto(b.dashboard);
     await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
     const enable=async()=>{await page.click('#sync');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]')};
     await enable();
     const first=page.frameLocator('iframe').first();
     const pending=async()=>{
       await page.evaluate(()=>frames[1].document.querySelector('#act').disabled=true);
       await first.locator('#act').click();
       await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('ожидаем: 1'));
     };
     const release=async()=>{
       await page.evaluate(()=>frames[1].document.querySelector('#act').disabled=false);
       await page.waitForTimeout(300);
       assert.equal(await page.evaluate(()=>frames[1].calls),0);
     };
     const reload=async i=>{
       await page.evaluate(i=>new Promise(resolve=>{
         const f=document.querySelectorAll('iframe')[i];
         f.addEventListener('load',()=>resolve(),{once:true});
         f.contentWindow.location.reload();
       }),i);
       await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
     };
     await pending();await reload(1);await release();
     await page.waitForFunction(()=>!document.querySelector('#status').textContent.includes('ожидаем:'));
     await pending();await reload(0);await release();
     await pending();await page.click('#sync');await enable();await release();

     await page.evaluate(()=>{frames[1].late=frames[1].document.querySelector('#field');frames[1].late.remove()});
     await first.locator('#field').fill('sample');
     await page.waitForTimeout(2100);
     await page.evaluate(()=>frames[1].document.body.append(frames[1].late));
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#field').value==='sample'));
     await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('подтверждено 2/2'));
     await page.evaluate(()=>{
       frames[1].late.remove();
       frames[2].late=frames[2].document.querySelector('#field');
       frames[2].late.remove();
     });
     await first.locator('#field').fill('next');
     await page.waitForTimeout(2100);
     await page.evaluate(()=>{
       frames[1].document.body.append(frames[1].late);
       frames[2].late.value='';
       frames[2].document.body.append(frames[2].late,frames[2].late.cloneNode());
     });
     await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('не совпадают: 2'));
     assert(await page.evaluate(()=>frames[1].late.value==='sample'&&frames[2].late.value===''));
     await first.locator('form button').click();
     await page.waitForTimeout(2100);
     assert.equal(writes,1);
     assert.deepEqual(await page.evaluate(()=>Array.from(frames,w=>w.edits)),[2,1,1]);
     const remove=async index=>{
       const {width,height}=boardState(b.id).panes[index];
       await page.getByLabel('Убрать '+width+' × '+height,{exact:true}).click();
     };
     await pending();
     await remove(1);
     await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('подтверждено 1/1')||
       document.querySelector('#status').textContent.includes('результат ещё не подтверждён'));
     await page.evaluate(()=>{frames[1].calls=0});
     await pending();
     await remove(0);
     await page.evaluate(()=>frames[0].document.querySelector('#act').disabled=false);
     await page.waitForTimeout(300);
     assert.equal(await page.evaluate(()=>frames[0].calls),0);
   }finally{await browser.close();closeBoard(b.id);server.close()}
 });
}

for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' isolates one pane and previews scroll alignment',async()=>{
   const markup='<style>#rail{width:250px;overflow:auto}#rail div{width:800px;height:40px}</style><button id="calendar">Календарь</button><dialog id="dates"><input type="date"><button id="day" aria-selected="false">28</button></dialog><div id="rail"><div></div></div><script>calendar.onclick=()=>dates.showModal();day.onclick=()=>day.setAttribute("aria-selected","true")</script>';
   const server=http.createServer((_,res)=>res.end(markup));
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const b=await createBoard({url:'http://127.0.0.1:'+server.address().port,count:3});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     page.setDefaultTimeout(6500);
     await page.goto(b.dashboard);
     await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
     await page.click('#sync');await page.click('#enable');
     const settings=page.locator('.sync-settings').last();
     assert.equal(await settings.count(),1);
     await settings.click();await page.click('#membership');
     const isolated=page.frameLocator('iframe').last();
     await isolated.locator('#calendar').click();
     await isolated.locator('#day').click();
     await page.keyboard.press('Escape');
     assert(await page.evaluate(()=>!frames[0].document.querySelector('dialog').open));
     if(name==='chromium'){
       const cdp=await page.context().newCDPSession(page);
       const box=await page.frameLocator('iframe').first().locator('#rail').boundingBox();
       const y=box.y+box.height/2;
       const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y}]});
       await touch('touchStart',box.x+box.width*.9);
       for(const fraction of [.7,.5,.3,.1]){
         await touch('touchMove',box.x+box.width*fraction);
         await page.waitForTimeout(70);
       }
       await touch('touchEnd');
       await page.waitForFunction(()=>frames[1].document.querySelector('#rail').scrollLeft>0);
       assert.equal(await isolated.locator('#rail').evaluate(el=>el.scrollLeft),0);
     }
     await page.frameLocator('iframe').first().locator('#calendar').click();
     await page.waitForFunction(()=>frames[1].document.querySelector('dialog').open);
     await page.frameLocator('iframe').first().locator('#day').click();
     await page.waitForFunction(()=>frames[1].document.querySelector('#day').getAttribute('aria-selected')==='true');
     await page.evaluate(()=>frames[0].document.querySelector('#rail').scrollLeft=220);
     await page.waitForFunction(()=>frames[1].document.querySelector('#rail').scrollLeft===220);
     const state=()=>page.evaluate(()=>[frames[2].document.querySelector('dialog').open,frames[2].document.querySelector('#rail').scrollLeft]);
     assert.deepEqual(await state(),[false,0]);
     await settings.click();await page.click('#membership');
     assert.deepEqual(await state(),[false,0]);
     await page.selectOption('#alignSource','2');
     assert.match(await page.locator('#alignPreview').innerText(),/горизонтал/i);
     await page.click('#alignApply');
     assert.deepEqual(await state(),[false,220]);
     // The excluded screen rejoins future actions without replaying the old open.
     await page.frameLocator('iframe').first().locator('#day').press('Escape');
     await page.waitForFunction(()=>!frames[1].document.querySelector('dialog').open);
     // The returned pane was already closed. Wait for the unmatched Escape to settle.
     await page.waitForFunction(()=>document.querySelector('#status').title.includes('На экране открыто другое окно'));
     await page.frameLocator('iframe').first().locator('#calendar').click();
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('dialog').open));
     await isolated.locator('#day').evaluate(el=>{el.disabled=true;el.setAttribute('aria-selected','false')});
     await page.frameLocator('iframe').first().locator('#day').click();
     await settings.click();await page.click('#membership');
     await isolated.locator('#day').evaluate(el=>el.disabled=false);
     await settings.click();await page.click('#membership');
     await page.locator('#paneSync form button').click();
     await page.waitForTimeout(1900);
     assert.equal(await isolated.locator('#day').getAttribute('aria-selected'),'false');
   }finally{await browser.close();await closeBoard(b.id);server.close()}
 });
}
