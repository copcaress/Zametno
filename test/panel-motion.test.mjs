import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' interruptible workspace transitions and native dialog',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><button id="action" onclick="this.textContent=\'Clicked\'">Action</button><input id="entry">');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Workspace motion fixture',url:'http://127.0.0.1:'+fixture.address().port,count:4});
 t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},hasTouch:mobile,isMobile:mobile});
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===4);
   const toggle=page.locator('#sidebar');
   const snapshot=()=>page.evaluate(()=>({open:!document.querySelector('aside').hidden,inert:document.querySelector('aside').inert,leaving:document.querySelector('aside').classList.contains('panel-leaving'),mini:!document.querySelector('#collapsedPanel').hidden,toggles:document.querySelectorAll('#sidebar').length,visible:document.querySelectorAll('article:not(.off)').length,frameWidths:[...document.querySelectorAll('iframe')].map(f=>f.width),running:document.getAnimations().filter(a=>a.playState==='running').length,focus:document.activeElement?.id}));
   const initial=(await snapshot()).frameWidths;
   const tap=async selector=>{
     const r=await page.locator(selector).first().boundingBox();assert(r);
     if(mobile)await page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
     else await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
   };
   const waitSettled=()=>page.waitForFunction(()=>!document.querySelector('aside').classList.contains('panel-leaving')&&!document.getAnimations().some(a=>a.playState==='running'));
   const desired=!(await snapshot()).open;
   for(let i=0;i<5;i++){
     await tap('#sidebar');
     const state=await snapshot(),open=i%2===0?desired:!desired;
     assert.equal(state.open,open);assert.equal(state.inert,!open);assert.equal(state.mini,!open);assert.equal(state.toggles,1);assert.deepEqual(state.frameWidths,initial);
     if(!open)assert.equal(await page.locator('aside').evaluate(e=>getComputedStyle(e).pointerEvents),'none');
   }
   await waitSettled();
   const after=await snapshot();assert.equal(after.leaving,false);assert.equal(after.running,0);
   if(!after.open){await tap('#sidebar');await waitSettled()}
   await tap('#issues');await waitSettled();assert(await page.locator('#diagnostics').isVisible());
   await tap('#close');await waitSettled();assert(await page.locator('#catalog').isVisible());
   await tap('.row-main');
   const handleDrift=await page.evaluate(async()=>{
     const tile=document.querySelector('article:not(.off)'),frame=tile.querySelector('iframe'),handle=document.querySelector('.resize:not([hidden])');
     let peak=0;
     for(let i=0;i<15;i++){
       const f=frame.getBoundingClientRect(),h=handle.getBoundingClientRect();
       peak=Math.max(peak,Math.abs(f.right-h.left),Math.abs(f.top-h.top),Math.abs(f.bottom-h.bottom));
       await new Promise(requestAnimationFrame);
     }
     return peak;
   });
   assert(handleDrift<3,`Resize handle detached from moving iframe by ${handleDrift.toFixed(2)}px`);
   await waitSettled();assert.equal((await snapshot()).visible,1);assert.equal((await snapshot()).open,false);
   const frame=page.frameLocator('article:not(.off) iframe');await frame.locator('#action').click();assert.equal(await frame.locator('#action').textContent(),'Clicked');
   await tap('#all');await waitSettled();assert.equal((await snapshot()).visible,4);assert.deepEqual((await snapshot()).frameWidths,initial);
   if(!(await snapshot()).open){await tap('#sidebar');await waitSettled()}
   await tap('#add');assert(await page.locator('#picker').evaluate(d=>d.open));
   const modalDuration=await page.locator('#picker').evaluate(d=>d.getAnimations().map(a=>a.effect.getTiming().duration));
   await waitSettled();
   await tap('#cancel');assert(!(await page.locator('#picker').evaluate(d=>d.open)));
   // Reopen while the outgoing paint may still exist: the backdrop cannot block the trigger.
   await tap('#add');assert(await page.locator('#picker').evaluate(d=>d.open));await waitSettled();await page.keyboard.press('Escape');assert(!(await page.locator('#picker').evaluate(d=>d.open)));assert.equal(await page.locator('#picker').evaluate(d=>d.getAnimations().length),0);
   await page.emulateMedia({reducedMotion:'reduce'});await tap('#sidebar');assert.equal((await snapshot()).leaving,false);assert.equal((await snapshot()).running,0);
   assert.deepEqual(errors,[]);
   console.log(engine.name(),mobile?'mobile':'desktop','rapid toggles, same iframe viewport widths, interactive app, modal, keyboard and reduced motion verified; native modal animation durations:',modalDuration,'peak handle drift',handleDrift.toFixed(2)+'px');
   await page.screenshot({path:`/tmp/zametno-panel-motion-${engine.name()}-${mobile?'mobile':'desktop'}.png`});
   await page.close();
 }
});
