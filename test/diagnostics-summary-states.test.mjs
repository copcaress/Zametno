import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' polished diagnosis summary and disclosure states on 1440/390/320',{timeout:45000}, async t=>{
 const fixture=http.createServer((req,res)=>{
   res.setHeader('content-type','text/html');
   if(req.url==='/blocked')res.setHeader('X-Frame-Options','DENY');
   res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><h1>Проверочный экран</h1><p id="wide">Содержимое страницы</p>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const b=await createBoard({project:'Замечания — состояния',url:'http://127.0.0.1:'+fixture.address().port,count:3});t.after(()=>closeBoard(b.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
 await page.click('#issues');
 const summary=page.locator('#summary'),caption=summary.locator('.summary-count'),states=page.locator('details[data-disclosure=statuses]');
 assert.equal(await caption.innerText(),'0 замечаний вёрстки');assert.match(await summary.innerText(),/Проверено 3 из 3 экранов/);
 assert.match(await summary.innerText(),/Автопроверка не оценивает стиль и поведение интерфейса/);
 assert.equal(await states.locator('summary').innerText(),'Без замечаний вёрстки · 3');
 assert.equal(await states.evaluate(el=>el.open),false);
 await mkdir('.lab-dev/diagnostics-polish',{recursive:true});await page.screenshot({path:'.lab-dev/diagnostics-polish/zero-'+engine.name()+'.png'});
 const first=page.frameLocator('iframe').first();await first.locator('#wide').evaluate(el=>{el.style.width='500px'});
 await page.waitForFunction(()=>document.querySelector('.summary-count')?.textContent==='1 замечание');
 const row=page.locator('.finding-row');assert.equal(await row.count(),1);
 assert.match(await row.innerText(),/Выход за экран\nЗа границей: \d+ px/);
 assert.equal(await states.locator('summary').innerText(),'Без замечаний вёрстки · 2');
 await row.focus();await page.keyboard.press('Enter');await page.waitForSelector('.mark:not([hidden])');
 await page.waitForFunction(()=>document.activeElement?.classList.contains('finding-row'));
 assert.equal(await summary.locator('.summary-scope').innerText(),'Выбранный экран');
 assert.equal(await row.getAttribute('aria-pressed'),'true');
 for(const width of [390,320]){
   await page.setViewportSize({width,height:844});if(!await page.locator('#diagnostics').isVisible())await page.click('#issues');
   assert(await page.locator('#findings').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.screenshot({path:'.lab-dev/diagnostics-polish/selection-'+engine.name()+'-'+width+'.png'});
   assert(await page.locator('#diagnostics').evaluate(el=>{el.scrollTop=el.scrollHeight;const moved=el.scrollTop>0;el.scrollTop=0;return moved&&getComputedStyle(el).overflowY==='auto'}));

 }
 await page.setViewportSize({width:1440,height:900});
 await page.evaluate(()=>document.querySelectorAll('iframe')[2].src='/blocked');await page.waitForFunction(()=>document.querySelector('article.error'));
 assert.match(await summary.innerText(),/Недоступно: 1/);
 assert.match(await states.locator('summary').innerText(),/Состояние экранов/);
 await page.screenshot({path:'.lab-dev/diagnostics-polish/unavailable-'+engine.name()+'.png'});
});
