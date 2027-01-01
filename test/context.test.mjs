import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
import {auditDocument} from '../public/audit.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' layer boundaries, selected diagnostics and pointer anchor',async t=>{
 const browser=await engine.launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(5000);
 await page.setContent(`<style>button{width:90px;height:40px}.cover{position:absolute;inset:0;background:white}</style>
 <button id="outside">Outside</button>
 <div class="cover" id="shade"></div>
 <div role="dialog" aria-modal="true" style="position:fixed;left:200px;top:200px">
 <button id="inside">Inside</button><div class="cover modal-banner"></div></div>`);
 const covered=async()=> (await page.evaluate(auditDocument)).issues.filter(f=>f.code==='occlusion').map(f=>f.selector);
 assert.deepEqual(await covered(),['#inside']);
 await page.locator('[role=dialog]').evaluate(el=>el.hidden=true);
 assert.deepEqual(await covered(),['#outside']);
 await page.locator('#shade').evaluate(el=>el.setAttribute('role','menu'));
 assert.deepEqual(await covered(),[]);
 await page.locator('#shade').evaluate(el=>{
   el.removeAttribute('role');el.setAttribute('popover','manual');
   el.style.cssText='margin:0;width:150px;height:60px';el.showPopover();
 });
 assert.deepEqual(await covered(),[]);
 await page.locator('#shade').evaluate(el=>el.hidePopover());
 assert.deepEqual(await covered(),[]);
 const server=http.createServer((req,res)=>{
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><style>@media(max-width:365px){div{width:540px}}</style><div>Example</div>');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>server.close());
 const board=await createBoard({url:'http://127.0.0.1:'+server.address().port,count:15});
 t.after(()=>closeBoard(board.id));
 await page.goto(board.dashboard);
 await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
 const label=page.locator('article button').nth(1);
 await label.click();await page.click('#issues');
 const primary=page.locator('#findings>.primary');
 assert.match(await primary.innerText(),/390 × 844/);
 assert.match(await primary.innerText(),/Замечаний вёрстки нет/);
 assert.equal(await page.innerText('#issues'),'Замечания · 0');
 assert(await page.locator('#findings details button').count()>0);
 await page.click('#all');
 const frame=page.locator('article:not(.off) iframe').first();
 const b=await frame.boundingBox();
 const x=Math.floor(b.x+12),y=Math.floor(b.y+15);
 await page.mouse.click(x,y);
 assert.match(await primary.innerText(),/360 × 800/);
 await page.mouse.move(x,y);
 const anchor=async()=>{
   const r=await frame.boundingBox();
   return [(x-r.x)/r.width*360,(y-r.y)/r.height*800];
 };
 const start=await anchor();
 let width=b.width;
 for(const dy of [-90,-90,-90,90,90,90]){
   await page.keyboard.down('Control');
   await page.mouse.wheel(0,dy);
   await page.keyboard.up('Control');
   await page.waitForFunction(w=>Math.abs(document.querySelector('iframe').getBoundingClientRect().width-w)>1,width);
   width=(await frame.boundingBox()).width;
   const a=await anchor();
   const drift=Math.hypot(a[0]-start[0],a[1]-start[1])*width/360;
   t.diagnostic('drift '+drift.toFixed(2)+'px');
   assert(drift<2);
 }
 await page.locator('#canvas').focus();await page.keyboard.down('Space');
 const before=await frame.boundingBox();
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+210,y+120,{steps:6});await page.mouse.up();
 const after=await frame.boundingBox();
 assert(Math.abs(after.x-before.x-210)<1&&Math.abs(after.y-before.y-120)<1);
 assert.equal(await page.evaluate(()=>getSelection().toString()+frames[0].getSelection().toString()),'');
 await page.keyboard.up('Space');await page.click('#fit');
 assert.match(await primary.innerText(),/360 × 800/);
 const other=await page.locator('iframe').nth(1).boundingBox();
 await page.mouse.click(other.x+15,other.y+20);
 assert.match(await primary.innerText(),/390 × 844/);
 await page.getByText('Снять выбор').click();
 assert.equal(await primary.count(),0);
 const rect=await label.boundingBox();
 await page.mouse.move(rect.x+4,rect.y+8);await page.mouse.down();await page.mouse.move(rect.x+70,rect.y+60,{steps:4});await page.mouse.up();
 assert.equal(await page.locator('article.off').count(),0);
});
