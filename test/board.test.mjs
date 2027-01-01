import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profiles,layout} from '../public/profiles.mjs';
import {localURL} from '../live.mjs';

test('iframe grid fits host and keeps CSS profiles unchanged in focus mode',()=>{
 for(const [w,h] of [[800,550],[1440,760],[1920,1080]]){
   for(let n=1;n<=15;n++){
     const panes=profiles(n);
     const {boxes}=layout(w,h,panes,0);
     assert.equal(boxes.length,n);
     for(const {id,bounds:b,scale,x,y,cw,ch} of boxes){
       assert(b.x>=x&&b.y>=y+24&&b.x+b.width<=x+cw&&b.y+b.height<=y+ch);
       assert(x>=0&&y>=0&&x+cw<=w&&y+ch<=h);
       assert(scale>0&&scale<=1);
       assert.equal(b.width,Math.ceil(panes[id-1].width*scale));
       assert.equal(b.height,Math.ceil(panes[id-1].height*scale));
       assert.equal(layout(w,h,panes,id).boxes.length,1);
     }
     assert.deepEqual(panes,profiles(n));
   }
 }
});
test('iframe launch rejects remote projects, credentials and invalid counts before spawning',()=>{
 for(const url of ['https://example.com','file:///etc/hosts','http://name:pw@localhost:3000'])
   assert.throws(()=>localURL(url));
 for(const count of [0,16,-1,1.3])assert.throws(()=>profiles(count));
});

import http from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,boardState,reveal,closeBoard} from '../boards.mjs';
for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' live iframe diagnostics, sync, privacy, zoom and frame policy',{timeout:60000},async()=>{
   const server=http.createServer((req,res)=>{
     if(req.url==='/blocked')res.setHeader('X-Frame-Options','DENY');
     res.setHeader('Content-Type','text/html');
     res.end(`<!doctype html><style>body{min-height:3000px}button,input{height:40px}#bad{white-space:nowrap;overflow:hidden;width:42px}</style>
       <button id="open" onclick="document.querySelector('output').textContent='ok'">Open</button>
       <output></output><input id="example"><input type=password>
       <span id="sr" style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">accessible text</span><div id="bad"><span>This is clipped by its parent</span></div>
       <div style="width:520px">wide</div>
       <div style="position:relative;width:100px"><button>Covered</button><div style="position:absolute;inset:0;background:white"></div></div>
       <div style="height:80px;overflow:auto" id="inner"><div style="height:500px"></div></div>`);
   });
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const url='http://127.0.0.1:'+server.address().port;
   const b=await createBoard({url,count:name==='chromium'?15:3});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     page.setDefaultTimeout(7500);
     await page.goto(b.dashboard);await page.waitForFunction(n=>document.querySelectorAll('article.ready').length===n,b.panes.length);
     const first=page.frameLocator('iframe').first();
     await page.click('#sync');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]');
     await first.locator('#open').click();
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('output').textContent==='ok'));
     await first.locator('#example').fill('hello');
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#example').value==='hello'));
     await first.locator('[type=password]').fill('private');
     assert(await page.evaluate(()=>Array.from(frames).slice(1).every(w=>!w.document.querySelector('[type=password]').value)));
     await page.evaluate(()=>frames[0].document.querySelector('#inner').scrollTop=110);
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#inner').scrollTop===110));
     await page.evaluate(()=>frames[0].scrollTo(0,(frames[0].document.scrollingElement.scrollHeight-frames[0].innerHeight)/2));
     await page.waitForFunction(()=>Array.from(frames).every(w=>Math.abs(w.scrollY/(w.document.scrollingElement.scrollHeight-w.innerHeight)-.5)<.004));
     await page.evaluate(()=>frames[0].scrollTo(0,0));
     await page.waitForTimeout(1000);
     const state=boardState(b.id);
     assert(!JSON.stringify(state).includes('private'));
     const issues=state.panes[0].issues;
     for(const code of ['overflow','text-clip','occlusion'])assert(issues.some(i=>i.code===code),code+JSON.stringify(issues));
     for(const f of issues){
       assert.equal(f.url,url);
       assert.equal(f.paneId,state.panes[0].id);
       assert.deepEqual(f.profile,{width:b.panes[0].width,height:b.panes[0].height});
       assert(f.step&&f.evidence&&f.box.w>0&&f.box.h>0);
       assert.equal(await first.locator(f.selector).count(),1);
       if(f.code==='occlusion'){
         assert.equal(f.evidence.sampleFractions.length,3);
         assert(f.evidence.blockerBox.w>0);
       }
       if(f.code==='overflow')assert.equal(f.evidence.excess,f.evidence.documentWidth-f.profile.width);
     }
     assert(!issues.some(i=>i.selector==='#sr'));
     const id=issues.find(i=>i.code==='text-clip').id;
     reveal(b.id,id);
     await page.waitForSelector('.mark:not([hidden])');
     const clipped=issues.find(i=>i.id===id);
     assert.equal(clipped.url,url);
     assert.equal(clipped.paneId,state.panes[0].id);
     assert.equal(clipped.profile.width,360);
     assert(clipped.evidence.fragment.w>clipped.box.w);
     await page.getByText('Технические данные',{exact:true}).click();
     assert(await page.getByText('Выберите #bad.',{exact:false}).isVisible());
     await page.getByRole('button',{name:'Скрыть в этом проекте'}).click();
     await page.waitForSelector('.mark:not([hidden])',{state:'hidden'});
     await page.reload();
     await page.waitForSelector('article.ready');
     await page.click('#issues');
     await page.getByText('Игнорируются в проекте · 1',{exact:true}).click();
     assert.equal(await page.locator('#findings .finding-row[data-selector="#bad"]').count(),0);
     assert(await page.locator('#findings .finding-row').count()>0);
     await page.getByRole('button',{name:'Вернуть · text-clip · #bad'}).click();
     await page.locator('#findings .finding-row[data-selector="#bad"]').first().click();
     await page.waitForSelector('.mark:not([hidden])');
     await page.click('#sync');await page.click('#enable');
     assert.equal(await page.evaluate(()=>frames[0].innerWidth),360);
     await page.click('#all');
     await page.waitForFunction(()=>document.querySelectorAll('article.off').length===0);
     await page.click('#close');
     await page.click('[data-mode=phone]');
     assert.equal(await page.locator('article:not(.off)').count(),name==='chromium'?9:2);
     await first.locator('#example').fill('filtered');
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.document.querySelector('#example').value==='filtered'));
     await page.click('#plus');
     assert.equal(await page.evaluate(()=>frames[0].innerWidth),360);
     await page.click('#fit');
     await page.click('#add');
     await page.fill('#width','401');await page.fill('#height','845');
     await page.click('#custom .primary');
     await page.waitForSelector('article.ready iframe[width="401"]');
     await page.waitForTimeout(500);
     assert.equal(boardState(b.id).panes.at(-1).viewport.width,401);
     await page.click('[aria-label="Убрать 401 × 845"]');
     await page.click('[data-mode=all]');
     assert.equal(await first.locator('#example').inputValue(),'filtered');
     await page.evaluate(()=>document.querySelector('iframe').src='/blocked');
     await page.waitForSelector('article.error');
   }finally{await browser.close();closeBoard(b.id);server.close()}
 });
}

for(const reload of [false,true])test('JS form writes once and follows navigation '+(reload?'except on replaced documents':'on all peers'),{timeout:20000},async()=>{
 let finishWrite;
 const writing=new Promise(resolve=>{finishWrite=resolve});
 let writes=0;
 const server=http.createServer((req,res)=>{
   res.setHeader('content-type','text/html');
   if(req.method==='POST'){
     if(++writes===1)finishWrite(()=>res.end('ok'));else res.end('duplicate');
     return;
   }
   if(req.url==='/done'){res.end('<p>Done</p>');return}
   res.end(`<!doctype html><form id="budget"><button type="submit" id="start">Start</button></form>
   <script>budget.addEventListener('submit',async e=>{e.preventDefault();await fetch('/save',{method:'POST'});location.assign('/done')})</script>`);
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const b=await createBoard({url,count:4});
 const browser=await chromium.launch();
 try{
   const page=await browser.newPage();
   page.setDefaultTimeout(7500);
   await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===4);
   await page.click('#sync');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]');
   await page.frameLocator('iframe').first().locator('#start').click();
   const respond=await writing;
   if(reload)await page.evaluate(()=>new Promise(resolve=>{
     document.querySelectorAll('iframe')[1].addEventListener('load',()=>resolve(),{once:true});
     frames[1].location.reload();
   }));
   respond();
   await page.waitForFunction(()=>frames[3].location.pathname==='/done');
   await page.waitForFunction(()=>frames[0].location.pathname==='/done'&&frames[2].location.pathname==='/done');
   if(!reload)await page.waitForFunction(()=>frames[1].location.pathname==='/done');
   else{
     await page.waitForTimeout(300);
     assert.equal(await page.evaluate(()=>frames[1].location.pathname),'/');
   }
   assert.equal(writes,1);
 }finally{await browser.close();closeBoard(b.id);server.close()}
});

for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' DOM-02 isolates repeated elements, rules and projects',async()=>{
   const server=http.createServer((req,res)=>{
     res.setHeader('content-type','text/html');
     res.end('<!doctype html><style>button{width:20px;height:20px;padding:0;white-space:nowrap;overflow:hidden}</style>'+
       '<section><div><div><div><button id="same">Long label</button></div></div></div></section>'.repeat(2));
   });
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const origin='http://127.0.0.1:'+server.address().port;
   const url=origin+'/sensitive?token=secret#private';
   const b=await createBoard({url,count:1,project:'A'});
   const other=await createBoard({url,count:1,project:'B'});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage();
     page.setDefaultTimeout(5000);
     await page.goto(b.dashboard);
     await page.waitForSelector('article.ready');
     await page.click('#issues');
     const taps=page.locator('#findings .finding-row[data-code="tap-target"]');
     await page.locator('.finding-type[data-disclosure$=":tap-target"] summary').click();
     await taps.first().waitFor();
     assert.equal(await taps.count(),2);
     await taps.first().click();
     await page.waitForSelector('.mark:not([hidden])');
     assert(await page.getByText('Возможно, это часть дизайна. Проверьте вручную.').isVisible());
     await page.getByText('Технические данные',{exact:true}).click();
     assert(await page.getByText(origin,{exact:false}).first().isVisible());
     assert(!/sensitive|secret|private/.test(await page.locator('#findings').innerText()));
     await page.getByRole('button',{name:'Скрыть в этом проекте'}).click();
     await taps.nth(1).waitFor({state:'detached'});
     assert.equal(await taps.count(),1);
     assert.equal(await page.locator('#findings .finding-row[data-code="text-clip"]').count(),2);
     await page.goto(other.dashboard);
     await page.waitForSelector('article.ready');
     await page.click('#issues');
     await page.locator('.finding-type[data-disclosure$=":tap-target"] summary').click();
     await taps.nth(1).waitFor();
     await taps.first().click();
     await page.waitForSelector('.mark:not([hidden])');
     await page.frameLocator('iframe').locator('button').first().evaluate(el=>el.style.cssText='width:120px;height:40px');
     await page.waitForSelector('.mark:not([hidden])',{state:'hidden'});
     assert.equal(await taps.count(),1);
   }finally{await browser.close();closeBoard(b.id);closeBoard(other.id);server.close()}
 });
}
