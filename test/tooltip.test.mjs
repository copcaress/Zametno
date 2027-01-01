import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' toolbar tooltip delays once, retargets instantly and respects keyboard/touch',{timeout:30000},async t=>{
 const fixture=createServer((_,res)=>{
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><button>Fixture</button>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Tooltip fixture',url:'http://127.0.0.1:'+fixture.address().port,count:1});
 t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(7000);
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto(board.dashboard);await page.locator('#toolTip').waitFor({state:'attached'});
 await page.evaluate(()=>{
   const tip=document.querySelector('#toolTip');
   window.tipTrace=[];
   const record=()=>tipTrace.push({kind:'mutation',visible:tip.classList.contains('visible'),text:tip.textContent,instant:tip.hasAttribute('data-instant'),at:performance.now()});
   new MutationObserver(record).observe(tip,{attributes:true,childList:true,subtree:true});
   for(const button of document.querySelectorAll('header button'))button.addEventListener('pointerenter',()=>tipTrace.push({kind:'enter',id:button.id,at:performance.now()}),{capture:true});
 });
 const state=()=>page.evaluate(()=>{
   const tip=document.querySelector('#toolTip'),style=getComputedStyle(tip);
   return {visible:tip.classList.contains('visible'),instant:tip.hasAttribute('data-instant'),opacity:Number(style.opacity),visibility:style.visibility,
     duration:Math.max(...style.transitionDuration.split(',').map(s=>parseFloat(s)*(s.includes('ms')?1:1000))),text:tip.textContent,
     owner:document.querySelector('[aria-describedby~="toolTip"]')?.id,owners:document.querySelectorAll('[aria-describedby~="toolTip"]').length,
     native:document.querySelectorAll('header button[title]').length,hidden:tip.getAttribute('aria-hidden')};
 });
 const waitOpen=()=>page.waitForFunction(()=>document.querySelector('#toolTip').classList.contains('visible'));
 const waitClosed=()=>page.waitForFunction(()=>getComputedStyle(document.querySelector('#toolTip')).visibility==='hidden');
 const first=await page.locator('#reload').boundingBox(),next=await page.locator('#sync').boundingBox();
 assert.equal((await state()).native,0,'native title should not compete');
 await page.hover('#reload');await page.waitForTimeout(70);await page.mouse.move(4,300);await page.waitForTimeout(300);
 assert.equal((await state()).visible,false,'brief incidental hover must not leave a tooltip behind');
 await page.evaluate(()=>window.tipTrace=[]);
 // Preserve any additional descriptions when transferring ownership.
 await page.locator('#reload').evaluate(button=>button.setAttribute('aria-describedby','other-description'));
 await page.mouse.move(first.x+first.width/2,first.y+first.height/2);
 await waitOpen();
 const cold=await page.evaluate(()=>{
   const start=tipTrace.find(e=>e.kind==='enter'&&e.id==='reload');
   const open=tipTrace.find(e=>e.kind==='mutation'&&e.visible);return open.at-start.at;
 });
 assert(cold>=250,`cold delay ${cold}ms`);assert.equal((await state()).instant,false);
 assert.equal((await state()).duration,125);assert.equal((await state()).text,'Обновить видимые экраны');
 assert.equal(await page.locator('#reload').getAttribute('aria-describedby'),'other-description toolTip');
 // A real toolbar gap, not just teleporting to the next trigger.
 assert(next.x>first.x+first.width);
 await page.mouse.move((first.x+first.width+next.x)/2,first.y+first.height/2);
 await page.waitForTimeout(65);
 assert.equal((await state()).visible,true);
 await page.mouse.move(next.x+next.width/2,next.y+next.height/2);
 await page.waitForFunction(()=>document.querySelector('#toolTip').textContent.includes('Повторять действия'));
 const warm=await page.evaluate(()=>{
   const start=tipTrace.find(e=>e.kind==='enter'&&e.id==='sync');
   const open=tipTrace.find(e=>e.kind==='mutation'&&e.text.includes('Повторять действия'));return open.at-start.at;
 });
 assert(warm>=0&&warm<60,`warm retarget ${warm}ms`);
 assert.deepEqual(await state(),{visible:true,instant:true,opacity:1,visibility:'visible',duration:0,text:'Повторять действия на участвующих экранах, в том числе скрытых',owner:'sync',owners:1,native:0,hidden:'false'});
 assert.equal(await page.locator('#reload').getAttribute('aria-describedby'),'other-description');
 assert.equal(await page.locator('#toolTip').count(),1);
 // No invisible intermediate state on quick successive hovers.
 for(const id of ['#issues','#basket','#sync']){
   await page.hover(id);assert.equal((await state()).visible,true);assert.equal((await state()).instant,true);assert.equal((await state()).owner,id.slice(1));
 }
 assert.equal(await page.evaluate(()=>tipTrace.filter(e=>e.kind==='mutation'&&!e.visible).length),0);
 // A panel control is no longer a neighbouring canvas tool. It starts cold.
 await page.hover('#sidebar');await page.waitForTimeout(70);assert.equal((await state()).visible,false);
 await waitOpen();assert.equal((await state()).instant,false);assert.equal((await state()).owner,'sidebar');
 await page.mouse.move(4,300);await page.waitForFunction(()=>document.querySelector('#toolTip').getAttribute('aria-hidden')==='true');
 assert.equal((await state()).duration,125);await waitClosed();await page.waitForTimeout(160);
 assert.equal((await state()).owners,0);
 await page.hover('#reload');await waitOpen();assert.equal((await state()).instant,false,'fully closed group should cool down');
 await page.keyboard.press('Escape');assert.equal((await state()).visible,false);assert.equal((await state()).owners,0);
 await page.waitForTimeout(320);assert.equal((await state()).visible,false,'Escape must not reopen under a stationary pointer');
 // Keyboard focus is instant and does not inherit pointer timers.
 await page.keyboard.press('Tab');await page.locator('#pointer').focus();
 await page.waitForFunction(()=>document.querySelector('#pointer').getAttribute('aria-describedby')?.includes('toolTip'));
 assert.equal((await state()).instant,true);assert.equal((await state()).duration,0);
 await page.keyboard.press('Tab');
 // WebKit's native full keyboard access setting may skip button tab stops;
 // the focus event contract must hold independently of platform tab order.
 await page.locator('#inspect').focus();
 assert.equal((await state()).owner,'inspect');assert.equal((await state()).duration,0);
 await page.locator('#fit').focus();await waitClosed();assert.equal((await state()).owners,0);
 await page.hover('#pointer');await waitOpen();await page.mouse.down();assert.equal((await state()).visible,false);await page.mouse.up();
 await page.waitForTimeout(300);assert.equal((await state()).visible,false,'pointer focus must not reopen tooltip');
 // Clamp long tooltip at the right edge of a narrow viewport.
 await page.setViewportSize({width:320,height:740});await page.mouse.move(4,300);await page.waitForTimeout(200);await page.hover('#sidebar');await waitOpen();
 const bounds=await page.locator('#toolTip').boundingBox();assert(bounds.x>=3&&bounds.y>=3&&bounds.x+bounds.width<=317&&bounds.y+bounds.height<=737,JSON.stringify(bounds));
 await page.emulateMedia({reducedMotion:'reduce'});assert.equal((await state()).duration,0);
 await page.evaluate(()=>location.hash='tooltip-test');
 await page.waitForFunction(()=>!document.querySelector('#toolTip').classList.contains('visible'));
 assert.equal((await state()).owners,0,'navigation clears active ownership');
 const touch=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 await touch.goto(board.dashboard);await touch.locator('#toolTip').waitFor({state:'attached'});await touch.tap('#pointer');await touch.waitForTimeout(350);
 assert.equal(await touch.locator('#toolTip.visible').count(),0);assert.equal(await touch.locator('[aria-describedby~="toolTip"]').count(),0);
 assert.deepEqual(errors,[]);
 t.diagnostic(`cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(1)} ms; initial/close 125 ms CSS, warm 0 ms; gap, Escape, keyboard, touch and narrow viewport PASS`);
});
