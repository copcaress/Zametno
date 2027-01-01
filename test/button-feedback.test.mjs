import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

for(const engine of [chromium,webkit])test(engine.name()+' successful state swaps are stable, reversible and localized',{timeout:45000},async t=>{
 const old=process.env.XDG_STATE_HOME,dir=await mkdtemp(join(tmpdir(),'zametno-feedback-'));
 process.env.XDG_STATE_HOME=dir;
 t.after(async()=>{if(old===undefined)delete process.env.XDG_STATE_HOME;else process.env.XDG_STATE_HOME=old;await rm(dir,{recursive:true,force:true})});
 const fixture=createServer((_,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button{width:120px;height:20px;vertical-align:top}</style><button id="sample">Sample</button>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const b=await createBoard({project:'Feedback fixture',url:'http://127.0.0.1:'+fixture.address().port,count:2});t.after(()=>closeBoard(b.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'});page.setDefaultTimeout(7500);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.clipboardWrites=[];window.denyClipboard=false;
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(text){if(window.denyClipboard)throw Error('Denied');window.clipboardWrites.push(text)}}});
 });
 await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});
 const queue=page.locator('#queue'),copy=page.locator('#copyDefects'),verify=page.locator('#verify');
 const grid=button=>button.locator('.button-feedback-labels');
 const active=async(button,index)=>{await grid(button).locator('[data-feedback-layer="'+index+'"]').waitFor();await page.waitForFunction(({id,index})=>document.querySelector(id+' .button-feedback-labels').dataset.feedbackState===String(index),{id:'#'+await button.getAttribute('id'),index})};
 const current=async(button,index)=>grid(button).locator('[data-feedback-layer="'+index+'"]').textContent();
 const dims=button=>button.evaluate(el=>[el.offsetWidth,el.offsetHeight]);
 const motion=button=>grid(button).locator('[data-feedback-layer="1"]').evaluate(el=>{
  const c=getComputedStyle(el);return{duration:c.transitionDuration,transform:c.transform,blur:c.filter,opacity:Number(c.opacity)};
 });
 const exact=async(button,size)=>assert.deepEqual(await dims(button),size);
 const choose=async locale=>{
  await page.click('#brandMenuToggle');await page.locator('[data-locale="'+locale+'"]').click();
  await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
 };
 assert.equal(await queue.getAttribute('aria-label'),'Добавить дефект');
 assert.equal(await grid(queue).getAttribute('aria-hidden'),'true');
 // The inspector update and its first layout can land on the next frame.
 await queue.waitFor({state:'visible'});
 await page.waitForFunction(()=>{const el=document.querySelector('#queue');return el.offsetWidth>0&&el.offsetHeight>0});
 const queueSize=await dims(queue);
 await queue.hover();await queue.focus();await active(queue,0);
 await queue.click();await page.fill('#defectNote','');
 await page.click('#defectForm .primary');assert.equal(await page.locator('#defectCount').textContent(),'0');
 await page.fill('#defectNote','Один дефект');
 await page.evaluate(()=>{window.feedbackTransitions=[];document.querySelector('#queue').addEventListener('transitionrun',e=>{
  if(e.target.matches('[data-feedback-layer]'))window.feedbackTransitions.push(e.propertyName)
 })});
 await page.click('#defectForm .primary');await active(queue,1);
 assert.equal(await page.locator('#defectCount').textContent(),'1');
 assert.equal(await current(queue,1),'Дефект сохранён');
 assert.equal(await page.locator('#defectFeedback').textContent(),'Дефект сохранён');
 assert.equal(await page.locator('#defectFeedback').evaluate(el=>getComputedStyle(el).position),'absolute');
 assert.match((await motion(queue)).duration,/0\.22s/);
 await exact(queue,queueSize);
 await page.waitForFunction(()=>window.feedbackTransitions.includes('transform')&&window.feedbackTransitions.includes('opacity'));
 await page.evaluate(()=>document.querySelector('#defectForm').requestSubmit());assert.equal(await page.locator('#defectCount').textContent(),'1');
 await choose('en');assert.equal(await current(queue,1),'Defect saved');assert.equal(await queue.getAttribute('aria-label'),'Add defect');
 assert.equal(await grid(queue).locator('[data-feedback-layer]').count(),2);
 const englishQueueSize=await dims(queue);
 await active(queue,0);await exact(queue,englishQueueSize);assert.match((await motion(queue)).duration,/0\.16s/);
 await choose('ru');await queue.click();await page.fill('#defectNote','Клавиатура');await page.keyboard.press('Control+Enter');await active(queue,1);
 assert.equal(await grid(queue).evaluate(el=>el.hasAttribute('data-feedback-instant')),true);
 assert.equal(await page.locator('#defectCount').textContent(),'2');await exact(queue,queueSize);
 // A saved measurement permanently changes the real next action, not the result.
 const verifySize=await dims(verify);await verify.click();await page.waitForFunction(()=>!document.querySelector('#verify').disabled);
 await active(verify,1);assert.equal(await current(verify,1),'Сравнить замер');await exact(verify,verifySize);
 assert.match(await page.locator('#verdict').textContent(),/Замер сохранён/);
 // Clipboard success is never shown while permission is missing or after a failure.
 await page.click('#basket');assert.equal(await copy.isVisible(),false);
 await page.click('#approveDefects');assert.equal(await copy.isVisible(),true);await active(copy,0);
 const copySize=await dims(copy);
 await page.evaluate(()=>window.denyClipboard=true);await copy.click();
 await page.waitForFunction(()=>document.querySelector('#basketStatus').dataset.error==='true');
 await active(copy,0);assert.equal(await page.evaluate(()=>window.clipboardWrites.length),0);
 await page.evaluate(()=>window.denyClipboard=false);await copy.click();await active(copy,1);await exact(copy,copySize);
 assert.equal(await current(copy,1),'Скопировано');assert.equal(await copy.getAttribute('aria-label'),'Скопировать запрос');
 assert.equal(await page.locator('#basketStatus').evaluate(el=>getComputedStyle(el).position),'absolute');
 assert.equal(await page.evaluate(()=>window.clipboardWrites.length),1);
 // Repeat is a new write but an already-confirmed label stays visible; no
 // intermediate idle frame or false success on a failed repeat.
 await copy.click();await active(copy,1);assert.equal(await page.evaluate(()=>window.clipboardWrites.length),2);
 // A modal intentionally traps focus, so exercise its locale binding via the
 // same exported setter without closing it or mutating the approved IDs.
 const ids=(await page.locator('#chatRequest').inputValue()).split('\n').slice(1);
 await page.evaluate(async()=>{const {setLocale}=await import('./locale.mjs');setLocale('en',{persist:false})});
 assert.equal(await current(copy,1),'Copied');assert.equal(await copy.getAttribute('aria-label'),'Copy request');
 assert.deepEqual((await page.locator('#chatRequest').inputValue()).split('\n').slice(1),ids);
 await active(copy,0);
 await page.emulateMedia({reducedMotion:'reduce'});await copy.click();await active(copy,1);
 const reduced=await motion(copy);assert.equal(reduced.transform,'none');assert.equal(reduced.blur,'none');
 assert.equal(await page.locator('#copyDefects svg').count(),1);
 await page.click('#revokeDefects');assert.equal(await copy.isVisible(),false);
 await page.keyboard.press('Escape');
 assert.deepEqual(errors,[]);
 await page.close();
});
