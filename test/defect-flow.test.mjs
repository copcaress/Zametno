import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard,takeSelection} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' capture defects without interruption, review and copy the request',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button{width:120px;height:20px}</style><button id="SECRET" onclick="this.dataset.clicked=1">SECRET</button><input value="SECRET">');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Defects fixture',url:'http://127.0.0.1:'+fixture.address().port,count:2});
 t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 // Test the exact clipboard payload and both result states without altering the host clipboard.
 await page.addInitScript(()=>{
  window.copied=[];window.denyClipboard=false;
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){if(window.denyClipboard)throw Error('Denied');window.copied.push(value)}}});
 });
 await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 const editor=page.locator('#defectDialog'),basket=page.locator('#basketDialog'),count=page.locator('#defectCount'),rows=page.locator('.defect-row-description');
 const open=locator=>locator.evaluate(el=>el.tagName==='DIALOG'?el.open:!el.hidden);
 await page.click('#basket');
 assert.equal(await open(basket),true);assert.equal(await page.locator('#basketEmpty').isVisible(),true);assert.equal(await page.locator('#copyDefects').isVisible(),false);
 await page.keyboard.press('Escape');assert.equal(await open(basket),false);
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});
 await page.click('#queue');assert.equal(await open(editor),true);assert.equal(await page.locator('#defectNote').evaluate(el=>document.activeElement===el),true);
 assert.equal(await page.locator('#defectDetails').evaluate(el=>el.open),false);
 assert.ok(!(await page.locator('#defectPreview').textContent()).includes('SECRET'));
 await page.fill('#defectNote','Несохранённый дефект');
 await page.evaluate(()=>document.querySelector('#defectForm').requestSubmit());
 assert.equal(await count.textContent(),'0');
 await page.locator('article .probe').last().click({position:{x:10,y:6}});
 assert.equal(await page.locator('#defectNote').inputValue(),'Несохранённый дефект');
 await page.click('#inspect');assert.equal(await open(editor),true);
 assert.equal(await page.locator('#inspect').getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Escape');
 assert.equal(await open(editor),false);assert.equal(await count.textContent(),'0');
 for(const description of ['Первый дефект','Второй дефект','Удалить этот дефект']){
  await page.click('#queue');
  await page.fill('#defectNote','   ');await page.click('#defectForm .primary');assert.equal(await open(editor),true);
  await page.fill('#defectNote',description);
  if(description==='Первый дефект')await page.keyboard.press('Meta+Enter');else if(description==='Второй дефект')await page.keyboard.press('Control+Enter');else await page.click('#defectForm .primary');
  assert.equal(await open(editor),false);assert.equal(await open(basket),false);
  assert.equal(await page.locator('#queue').evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.locator('#defectFeedback').textContent(),'Дефект сохранён');
 }
 assert.equal(await count.textContent(),'3');assert.deepEqual(await page.evaluate(()=>window.copied),[]);
 await page.click('#basket');assert.equal(await open(basket),true);
 assert.deepEqual(await rows.allTextContents(),['Первый дефект','Второй дефект','Удалить этот дефект']);
 assert.ok((await page.locator('.defect-row-meta').first().textContent()).includes('360 × 800'));
 assert.equal(await page.locator('#basketPrompt').isVisible(),false);
 assert.equal(await page.locator('#copyDefects').isVisible(),false);
 // Saving and displaying a defect must not authorize it.
 const request=async args=>takeSelection(board.id,args);
 await assert.rejects(request({}),/Нет подтверждённого/);
 await page.locator('#approveDefects').evaluate(el=>el.click());
 assert.equal(await page.locator('#basketPrompt').isVisible(),false);
 // Exclude the third record, and grant exactly the other two.
 await page.locator('.defect-select input').last().uncheck();
 await page.click('#approveDefects');
 const firstPrompt=await page.locator('#chatRequest').inputValue();
 const args=firstPrompt.split('\n').slice(1).map(JSON.parse);
 assert.equal(args.length,2);
 assert.ok(args.every(a=>a.id===board.id&&/^[a-f0-9]{32}$/.test(a.defectId)&&/^[a-f0-9]{32}$/.test(a.code)));
 await page.click('#copyDefects');await page.waitForFunction(()=>document.querySelector('#copyDefects .button-feedback-labels').dataset.feedbackState==='1');
 assert.deepEqual(await page.evaluate(()=>window.copied),[firstPrompt]);
 await page.evaluate(()=>window.denyClipboard=true);await page.click('#copyDefects');
 await page.waitForFunction(()=>document.querySelector('#basketStatus').dataset.error==='true');
 assert.equal(await page.locator('#chatRequest').inputValue(),firstPrompt);
 assert.equal(await page.locator('#chatRequest').evaluate(el=>document.activeElement===el&&el.selectionStart===0&&el.selectionEnd===el.value.length),true);
 await page.click('#revokeDefects');
 assert.equal(await page.locator('#basketPrompt').isVisible(),false);
 await assert.rejects(request({defectId:args[0].defectId,code:args[0].code}),/Нет подтверждённого/);
 await page.locator('#basketItems li').last().getByRole('button',{name:'Удалить дефект 3'}).click();
 await page.locator('#basketItems li').last().getByRole('button',{name:'Отмена'}).click();assert.equal(await count.textContent(),'3');
 await page.locator('#basketItems li').last().getByRole('button',{name:'Удалить дефект 3'}).click();
 await page.locator('#basketItems li').last().getByRole('button',{name:'Удалить',exact:true}).click();
 assert.equal(await count.textContent(),'2');assert.deepEqual(await rows.allTextContents(),['Первый дефект','Второй дефект']);
 // The two native dialogs fit narrow viewports without horizontal overflow.
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  const box=await basket.boundingBox();assert(box.x>=0&&box.x+box.width<=width);
  assert(await basket.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
 await page.keyboard.press('Escape');assert.equal(await open(basket),false);
 await page.click('#queue');
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  const box=await editor.boundingBox();assert(box.x>=0&&box.x+box.width<=width);
  assert(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
 await page.keyboard.press('Escape');assert.equal(await open(editor),false);
 assert.equal(await page.locator('#inspect').getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Escape');assert.equal(await page.locator('#inspect').getAttribute('aria-pressed'),'false');
 await page.setViewportSize({width:1440,height:900});
 await page.frameLocator('iframe').first().locator('button').click();
 assert.equal(await page.frameLocator('iframe').first().locator('button').getAttribute('data-clicked'),'1');
 assert.equal(await page.frameLocator('iframe').last().locator('button').getAttribute('data-clicked'),null);
 await page.click('#sync');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]');
 await page.frameLocator('iframe').first().locator('button').click();
 await page.waitForFunction(()=>frames[1].document.querySelector('button').dataset.clicked==='1');
 await page.click('#sync');
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});
 await page.click('#queue');await page.fill('#defectNote','Сохранить только после проверки');
 await page.locator('article iframe').first().contentFrame().locator('button').evaluate(el=>el.remove());
 await page.waitForFunction(()=>!document.querySelector('#defectError').hidden);
 assert.equal(await page.locator('#defectNote').inputValue(),'Сохранить только после проверки');
 assert.equal(await page.locator('#defectForm .primary').isDisabled(),true);
 assert.equal(await count.textContent(),'2');
 await page.click('#cancelDefect');assert.equal(await open(editor),false);
 await page.reload();await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 assert.equal(await count.textContent(),'0','queued evidence remains in memory only');
 assert.deepEqual(errors,[]);
 await page.close();
 const touch=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 await touch.goto(board.dashboard);await touch.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 await touch.tap('#basket');assert.equal(await touch.locator('#basketDialog').evaluate(el=>el.open),true);
 await touch.locator('#basketDialog .defect-dialog-heading button').tap();
 await touch.tap('#inspect');await touch.locator('article .probe').first().tap({position:{x:10,y:6}});
 await touch.tap('#queue');
 for(const target of ['#cancelDefect','#defectForm .primary'])assert((await touch.locator(target).boundingBox()).height>=44);
 await touch.fill('#defectNote','Дефект с телефона');await touch.tap('#defectForm .primary');
 assert.equal(await touch.locator('#defectCount').textContent(),'1');assert.equal(await touch.locator('#basketDialog').evaluate(el=>el.open),false);
 await touch.close();
});

for(const engine of [chromium,webkit])test(engine.name()+' manual style-only defect and uncertain delivery, exact selected packet',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button{width:120px;height:60px;background:#a00;color:white;opacity:.7}@media(min-width:380px){button{background:#00a;opacity:.5}}</style><button disabled id="SECRET">SECRET</button><input value="SECRET">');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const b=await createBoard({project:'Style defect fixture',url:'http://127.0.0.1:'+fixture.address().port,count:2});t.after(()=>closeBoard(b.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:10}});
 await page.click('#queue');await page.fill('#defectNote','Неактивная кнопка отличается по цвету на соседних экранах');
 await page.click('#defectForm .primary');await page.click('#basket');
 const row=page.locator('.defect-row').first();
 await row.locator('summary').click();
 // Native details toggle is dispatched asynchronously; wait for its two pictures.
 await row.locator('canvas').nth(1).waitFor({state:'visible'});
 assert.equal(await row.locator('canvas').count(),2);
 const before=JSON.parse(await row.locator('pre').textContent());
 assert.equal(before.styles.disabled,true);
 assert.equal(before.styles.opacity,.7);
 assert.deepEqual(before.affected.map(a=>[a.rules,a.appearance.backgroundColor,a.appearance.opacity]),[[[],'rgb(170, 0, 0)',.7],[[],'rgb(0, 0, 170)',.5]]);
 assert.ok(!JSON.stringify(before).includes('SECRET'));
 await page.click('#approveDefects');
 const first=JSON.parse((await page.locator('#chatRequest').inputValue()).split('\n')[1]);
 assert.equal(first.defectId,before.defectId);
 const read=async ({defectId,code})=>takeSelection(b.id,{defectId,code});
 // Delivery may complete at the receiver even if the browser loses its ACK.
 let loseAck=true;
 await page.route('**/selection',async route=>{
  if(loseAck){loseAck=false;await route.fetch();await route.abort()}else await route.continue();
 });
 assert.deepEqual(await read(first),before);
 await page.waitForFunction(()=>document.querySelector('.defect-row-meta').textContent.includes('Передача не подтверждена'));
 await assert.rejects(read(first),/Нет подтверждённого/);
 assert.equal(await row.count(),1);
 await row.locator('input').check();
 await page.click('#approveDefects');const retry=JSON.parse((await page.locator('#chatRequest').inputValue()).split('\n')[1]);
 assert.equal(retry.defectId,first.defectId);assert.notEqual(retry.code,first.code);
 assert.deepEqual(await read(retry),before);
 await page.waitForFunction(()=>document.querySelector('.defect-row-meta').textContent.includes('Передан'));
 await row.locator('input').check();await page.click('#approveDefects');
 const expired=JSON.parse((await page.locator('#chatRequest').inputValue()).split('\n')[1]);
 await page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+120001});
 await assert.rejects(read(expired),/Нет подтверждённого/);
 await page.close();
});
