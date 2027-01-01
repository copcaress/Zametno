import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' compact zoom and interruptible filter pill',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
   res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#242824;color:#fff;font:16px sans-serif}</style><h2>Preview</h2><p>Responsive device fixture</p>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Controls fixture',url:'http://127.0.0.1:'+fixture.address().port,count:8});
 t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:320,height:768}:{width:1440,height:900},hasTouch:mobile,isMobile:mobile});
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===8);
   const panel=page.locator('aside');if(!await panel.isVisible())await page.locator('#sidebar').click();
   await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running'));
   const zoom=page.locator('#zoom'),value=()=>zoom.evaluate(e=>Number(e.value));
   const expected=(n)=>`${n}%`;
   const verifyZoom=async()=>{
      const n=await value(),info=await zoom.evaluate(el=>({appearance:getComputedStyle(el).appearance,fill:parseFloat(el.style.getPropertyValue('--zoom-fill')),aria:el.getAttribute('aria-valuetext'),valueText:document.querySelector('output[for=zoom]').textContent}));
      assert.equal(info.appearance,'none');assert(Math.abs(info.fill-(n-5)/195*100)<.001);assert.equal(info.aria,expected(n));assert.equal(info.valueText,expected(n));return n;
   };
   const initial=await verifyZoom();await page.locator('#plus').click();assert.equal(await verifyZoom(),Math.min(200,initial+10));await page.locator('#minus').click();assert.equal(await verifyZoom(),initial);
   await zoom.focus();await zoom.press('ArrowRight');assert.equal(await verifyZoom(),initial+1);assert.equal(await zoom.evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
   await zoom.press('End');assert.equal(await verifyZoom(),200);await zoom.press('Home');assert.equal(await verifyZoom(),5);
   await page.locator('#fit').click();assert.equal(await verifyZoom(),initial);
   const sliderBox=await zoom.boundingBox();
   const sliderY=sliderBox.y+sliderBox.height/2;
   if(mobile)await page.touchscreen.tap(sliderBox.x+sliderBox.width*.8,sliderY);
   else{
     await page.mouse.move(sliderBox.x+sliderBox.width*.8,sliderY);await page.mouse.down();
     await page.mouse.move(sliderBox.x+sliderBox.width*.7,sliderY);await page.mouse.up();
   }
   assert((await verifyZoom())>100,'native range responds to pointer/touch');
   await page.locator('#fit').click();assert.equal(await verifyZoom(),initial);
   const widths=await page.evaluate(()=>({footer:document.querySelector('.board-footer').getBoundingClientRect().toJSON(),controls:[...document.querySelectorAll('#minus,#plus,#zoom,#fit')].map(e=>e.getBoundingClientRect().toJSON())}));
   for(const r of widths.controls){assert(r.left>=widths.footer.left&&r.right<=widths.footer.right&&r.width>0);if(mobile)assert(r.height>=44)}
   const pill=()=>page.evaluate(()=>{
      const nav=document.querySelector('#catalog nav'),r=nav.getBoundingClientRect(),s=getComputedStyle(nav,'::before'),b=nav.querySelector('[aria-pressed=true]'),br=b.getBoundingClientRect();
      const x=r.x+parseFloat(s.left)+new DOMMatrixReadOnly(s.transform).m41;
      return {mode:b.dataset.mode,count:nav.querySelectorAll('[aria-pressed=true]').length,x,expected:br.x,width:parseFloat(s.width),expectedWidth:br.width,duration:s.transitionDuration,visible:document.querySelectorAll('article:not(.off)').length};
   });
   const settled=async mode=>{
      await page.waitForFunction(mode=>{const nav=document.querySelector('#catalog nav'),s=getComputedStyle(nav,'::before'),b=nav.querySelector('[aria-pressed=true]');if(!b||b.dataset.mode!==mode||!nav.getBoundingClientRect().width)return false;const x=nav.getBoundingClientRect().x+parseFloat(s.left)+new DOMMatrixReadOnly(s.transform).m41;return Math.abs(x-b.getBoundingClientRect().x)<.75},mode);
      const p=await pill();assert.equal(p.count,1);assert(Math.abs(p.x-p.expected)<.75);assert(Math.abs(p.width-p.expectedWidth)<.75);return p;
   };
   await settled('all');
   if(!mobile){
     for(const mode of ['phone','tablet','web','phone']){
       const b=await page.locator(`[data-mode=${mode}]`).boundingBox();await page.mouse.click(b.x+b.width/2,b.y+b.height/2);
       assert.equal((await pill()).mode,mode,'selection updates synchronously during motion');
     }
     const final=await settled('phone');assert.equal(final.visible,6);assert.equal(final.duration,'0.17s');
     await page.locator('[data-mode=tablet]').focus();await page.keyboard.press('Enter');assert.equal((await pill()).duration,'0s');assert.equal((await settled('tablet')).visible,1);
     await page.setViewportSize({width:1100,height:800});assert.equal((await settled('tablet')).mode,'tablet');
     await page.emulateMedia({reducedMotion:'reduce'});await page.locator('[data-mode=web]').click();assert.equal((await settled('web')).duration,'0s');
   }else{
     await page.locator('[data-mode=phone]').tap();assert.equal(await panel.evaluate(e=>e.hidden),true);
     await page.locator('#sidebar').tap();assert.equal((await settled('phone')).visible,6);
     await page.locator('[data-mode=tablet]').tap();await page.locator('#sidebar').tap();assert.equal((await settled('tablet')).visible,1);
   }
   await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running'));
   await page.screenshot({path:`/tmp/zametno-controls-${engine.name()}-${mobile?'mobile':'desktop'}.png`});
   assert.deepEqual(errors,[]);await page.close();
 }
});
