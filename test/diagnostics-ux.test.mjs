import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,boardState,closeBoard} from '../boards.mjs';
import {mkdir} from 'node:fs/promises';

for(const engine of [chromium,webkit])test(engine.name()+' diagnostics workflow: scope, disclosure, focus, narrow drawer and partial checks',{timeout:45000}, async t=>{
 const server=http.createServer((req,res)=>{
   res.setHeader('content-type','text/html');
   if(req.url==='/blocked')res.setHeader('X-Frame-Options','DENY');
   res.end(`<!doctype html><style>body{margin:8px;font:14px sans-serif}#controls{display:none} @media(max-width:365px){#controls{display:block}button{width:20px;height:20px;padding:0}} @media(max-width:400px){#bad{white-space:nowrap;overflow:hidden;width:50px}}</style>
 <h1>Responsive review</h1><p id="bad">A longer line visibly clipped on smaller screens</p>
 <div id="controls">${Array.from({length:36},(_,i)=>'<button id="b'+i+'">'+(i+1)+'</button>').join('')}</div><p>End</p>`);
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const b=await createBoard({url:'http://127.0.0.1:'+server.address().port,count:3});
 t.after(()=>closeBoard(b.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(7500);
 await page.goto(b.dashboard);
 await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
 await page.click('#issues');
 await page.waitForFunction(()=>/Частично: 1/.test(document.querySelector('#summary').innerText));
 assert.match(await page.locator('#summary').innerText(),/Проверено 3 из 3 экранов/);
 const clips=page.locator('.finding-row[data-code="text-clip"]');
 assert.equal(await clips.count(),2);
 const status=page.locator('details[data-disclosure=statuses]');
 assert.equal(await status.count(),1);
 assert.equal(await status.evaluate(el=>el.open),false);
 assert.equal(await page.locator('#findings>.group').count(),2);
 const many=page.locator('.finding-type[data-disclosure$=":tap-target"]');assert.equal(await many.count(),1);
 assert.match(await many.locator('summary').innerText(),/Малая область нажатия · 34/);
 assert.equal(await many.evaluate(el=>el.open),false);assert.equal(await many.locator('.finding-row').count(),34);
 assert.equal(await page.locator('.finding-row').first().getAttribute('aria-pressed'),'false');
 assert.equal(await page.getByText('Технические данные',{exact:true}).count(),0);
 if(engine===chromium){await mkdir('.lab-dev/diagnostics-review',{recursive:true});await page.screenshot({path:'.lab-dev/diagnostics-review/after.png'})}
 await clips.first().focus();
 await page.keyboard.press('Enter');
 await page.waitForSelector('.mark:not([hidden])');
 await page.waitForFunction(()=>document.activeElement?.classList.contains('finding-row')&&document.activeElement.getAttribute('aria-pressed')==='true');
 const technical=page.locator('details[data-disclosure^="tech:"]');
 assert.equal(await technical.evaluate(el=>el.open),false);
 await technical.locator('summary').focus();
 await page.keyboard.press('Enter');
 assert.equal(await technical.evaluate(el=>el.open),true);
 assert.match(await technical.innerText(),/Селектор: #bad/);
 assert.match(await technical.innerText(),/Правило: text-clip/);
 if(engine===chromium)await page.screenshot({path:'.lab-dev/diagnostics-review/after-selected.png'});
 const other=page.locator('details[data-disclosure=rest]');
 await other.locator('summary').click();
 assert.equal(await other.evaluate(el=>el.open),true);
 await other.locator('.finding-row[data-code="text-clip"]').click();
 await page.waitForFunction(()=>document.querySelector('#findings>.primary')?.innerText.includes('390 × 844'));
 await page.waitForSelector('.mark:not([hidden])');
 assert.equal(await page.locator('.finding-row[aria-pressed=true]').count(),1);
 assert.equal(await page.locator('#issueCount').innerText(),'1');
 assert.equal(await page.locator('details[data-disclosure^="tech:"]').evaluate(el=>el.open),false);
 await page.getByRole('button',{name:'Скрыть в этом проекте'}).click();
 await page.waitForFunction(()=>!document.querySelector('.finding-row[data-code="text-clip"]'));
 await page.locator('details[data-disclosure=ignored] summary').click();
 await page.getByRole('button',{name:'Вернуть · text-clip · #bad'}).click();
 await page.waitForFunction(()=>document.querySelector('.finding-row[data-code="text-clip"]'));
 await page.evaluate(()=>document.querySelectorAll('iframe')[2].src='/blocked');
 await page.waitForFunction(()=>document.querySelector('article.error'));
 assert.match(await page.locator('#summary').innerText(),/Недоступно: 1/);
 for(const width of [390,320]){
   await page.setViewportSize({width,height:844});
   if(!await page.locator('#diagnostics').isVisible())await page.click('#issues');
   assert(await page.locator('#diagnostics').isVisible());
   assert(await page.locator('#findings').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert(await page.locator('#summary').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(engine===chromium)await page.screenshot({path:'.lab-dev/diagnostics-review/after-'+width+'.png'});
   const row=page.locator('#findings>.primary .finding-row').first();
   await row.click();
   assert.equal(await page.locator('aside').isVisible(),false);
   assert(await page.evaluate(()=>document.activeElement?.closest('article')));
 }
});

for(const engine of [chromium,webkit])test(engine.name()+' selected diagnosis becomes explicit defect with exact pin and stale checks',{timeout:45000}, async t=>{
 const fixture=http.createServer((_,res)=>{
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><style>body{margin:8px}button{width:80px;height:20px} #clipped{width:30px;white-space:nowrap;overflow:hidden}</style><button id="a">Private A</button><button id="b">Private B</button><p id="clipped">Private C long text</p><input value="private-value">');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const b=await createBoard({url:'http://127.0.0.1:'+fixture.address().port,count:2});t.after(()=>closeBoard(b.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(7500);
 await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 await page.click('#issues');
 const row=selector=>page.locator('.finding-row[data-selector="'+selector+'"]').first();
 const button=page.locator('.finding-create'),editor=page.locator('#defectDialog');
 const iframe=page.frameLocator('iframe').first();
 await page.locator('.finding-type[data-disclosure$=":tap-target"] summary').first().click();
 await row('#a').click();
 await button.evaluate(el=>el.click());
 assert.equal(await editor.isVisible(),false,'synthetic activation cannot pin, share, or draft');
 await button.click();
 assert.equal(await editor.isVisible(),true);
 assert.equal(await page.locator('#defectNote').evaluate(el=>el===document.activeElement),true);
 const preview=JSON.parse(await page.locator('#defectPreview').textContent());
 assert.equal(preview.profile.width,360);
 const exact=await iframe.locator(preview.selector).getAttribute('id');
 assert.equal(exact,'a');assert.ok(!JSON.stringify(preview).includes('Private')&&!JSON.stringify(preview).includes('private-value'));
 await page.fill('#defectNote','Первый подтверждённый дефект');
 await button.click();
 assert.equal(await page.locator('#defectNote').inputValue(),'Первый подтверждённый дефект');
 assert.equal(await page.locator('#defectCount').innerText(),'0');
 await page.click('#defectForm .primary');assert.equal(await page.locator('#defectCount').innerText(),'1');
 await row('#b').click();await button.click();
 assert.equal(await editor.isVisible(),true);
 assert.equal(await iframe.locator(JSON.parse(await page.locator('#defectPreview').textContent()).selector).getAttribute('id'),'b');
 await page.fill('#defectNote','Второй подтверждённый дефект');
 await page.click('#defectForm .primary');assert.equal(await page.locator('#defectCount').innerText(),'2');
 await row('#clipped').click();
 // The trusted pointerdown swaps the exact node before the button's trusted click.
 await button.evaluate(el=>el.addEventListener('pointerdown',()=>{
   const d=frames[0].document;const node=d.querySelector('#clipped');node.replaceWith(node.cloneNode(true));
 },{once:true}));
 await button.click();
 assert.equal(await editor.isVisible(),false,'replacement must not silently retarget the draft');
 assert.match(await page.locator('.finding-feedback').innerText(),/Замечание изменилось/);
 await page.waitForTimeout(300);
 await row('#clipped').click();
 await button.evaluate(el=>el.addEventListener('pointerdown',()=>{
   const d=frames[0].document;d.body.append(d.querySelector('#clipped').cloneNode(true));
 },{once:true}));
 await button.click();
 assert.equal(await editor.isVisible(),false,'ambiguous or stale selector cannot open a draft');
 assert.match(await page.locator('.finding-feedback').innerText(),/Замечание изменилось/);
 assert.equal(await page.locator('#defectCount').innerText(),'2');
 await page.click('#basket');assert.deepEqual(await page.locator('.defect-row-description').allTextContents(),['Первый подтверждённый дефект','Второй подтверждённый дефект']);
});
