import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,boardState,closeBoard} from '../boards.mjs';

const fixture=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{min-height:1800px;margin:12px}button{height:44px}#rail{width:200px;overflow:auto}#rail div{width:900px;height:40px}</style>
<button id="go">Go</button><button id="broken" aria-pressed="false">Broken</button>
<input id="draft" aria-label="Draft"><div id="rail"><div></div></div>
<script>
window.calls=0;
go.onclick=()=>{calls++;fetch('/write',{method:'POST'})};
if(innerWidth!==360){const dupe=go.cloneNode(true);dupe.onclick=go.onclick;go.after(dupe)}
broken.onclick=()=>{if(innerWidth===360)broken.setAttribute('aria-pressed','true')};
</script>`;

for(const [name,engine] of Object.entries({chromium,webkit})){
 test(name+' explicit sync recovery does not replay an ambiguous action, form or stale navigation',{timeout:35000},async()=>{
   let writes=0;const loads=[];
   const server=http.createServer((req,res)=>{
     if(req.method==='POST')writes++;else loads.push(req.url);
     res.setHeader('content-type','text/html');res.end(fixture);
   });
   server.listen(0,'127.0.0.1');await once(server,'listening');
   const b=await createBoard({url:'http://127.0.0.1:'+server.address().port+'/one',project:'Sync recovery synthetic',count:2});
   const browser=await engine.launch();
   try{
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     page.setDefaultTimeout(7500);
     await page.goto(b.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
     await page.click('#sync');assert(!(await page.locator('#mirrorForms').isVisible()));assert(!(await page.locator('#mirrorForms').isChecked()));
     await page.click('#syncAdvanced summary');await page.check('#mirrorForms');await page.keyboard.press('Escape');
     await page.click('#sync');assert(!(await page.locator('#mirrorForms').isVisible()));assert(!(await page.locator('#mirrorForms').isChecked()));await page.click('#enable');
     const source=page.frameLocator('iframe').first(),target=page.frameLocator('iframe').last();
     await source.locator('#go').click();
     const recovery=page.locator('.sync-recover').last();
     await recovery.waitFor({state:'visible'});
     assert.equal(await recovery.innerText(),'Восстановить синхронизацию');
     assert.equal(await page.locator('#status').getAttribute('data-state'),'warning');
     assert.match(await page.locator('.row-main').last().innerText(),/Не удалось повторить действие/);
     for(let i=0;i<30&&boardState(b.id).panes[1].reason!=='Нет однозначной цели';i++)await page.waitForTimeout(100);
     assert.equal(boardState(b.id).panes[1].reason,'Нет однозначной цели');
     assert.equal(writes,1);
     await recovery.click();
     assert.equal(await page.locator('#alignSource').inputValue(),'1');
     assert.match(await page.locator('#syncReason').innerText(),/Не удалось найти нужный элемент/);
     assert(await page.locator('#alignPage').isDisabled());
     assert.match(await page.locator('#pageHint').innerText(),/уже на одной странице/);
     // A source scroll while the current target differs; apply only scroll.
     await page.evaluate(()=>{frames[0].document.querySelector('#rail').scrollLeft=220;frames[1].document.querySelector('#rail').scrollLeft=0});
     // Reset target after ordinary scroll was mirrored so recovery can be explicitly previewed.
     await page.waitForTimeout(120);
     await page.evaluate(()=>{frames[1].document.querySelector('#rail').scrollLeft=0});
     await page.selectOption('#alignSource','');await page.selectOption('#alignSource','1');
     await page.locator('#membership').click();
     assert.equal(await page.locator('#paneSync').evaluate(el=>el.open),false);
     assert.equal(await page.locator('#paneSync').evaluate(el=>getComputedStyle(el).pointerEvents),'none');
     await page.locator('#paneSync').waitFor({state:'hidden'});
     assert.match(await page.locator('.row-main').last().innerText(),/Только вручную/);
     assert.equal(await recovery.innerText(),'Вернуть в синхронизацию');
     // Independent screen changes are not sent back to other screens.
     await target.locator('#draft').fill('independent');
     await page.evaluate(()=>frames[1].document.querySelector('#rail').scrollLeft=0);
     await page.evaluate(()=>frames[0].document.querySelector('#rail').scrollLeft=220);
     assert.equal(await source.locator('#draft').inputValue(),'');
     await recovery.click();await page.click('#membership');
     await page.selectOption('#alignSource','1');
     assert.match(await page.locator('#alignPreview').innerText(),/горизонтал/i);
     await page.click('#alignApply');
     assert.equal(await target.locator('#rail').evaluate(el=>el.scrollLeft),220);
     assert.equal(await target.locator('#draft').inputValue(),'independent');
     assert.equal(writes,1);

     await source.locator('#broken').click();
     await recovery.waitFor({state:'visible'});
     assert.match(await page.locator('.row-main').last().innerText(),/Состояние экрана отличается/);
     const beforeNavigation=boardState(b.id).panes[0].measuredAt;
     await page.evaluate(()=>frames[0].location.assign('/two'));
     await page.waitForFunction(()=>frames[0].location.pathname==='/two'&&document.querySelectorAll('article.ready').length===2);
     await recovery.click();
     await page.selectOption('#alignSource','1');
     await page.waitForFunction(()=>!document.querySelector('#alignPage').disabled);
     assert(await page.locator('#alignPage').isEnabled());
     // UI readiness precedes the throttled state POST. Require a new measured
     // ready state from the real board server, not just the DOM's ready class.
     for(let i=0;i<60;i++){
       const current=boardState(b.id).panes[0];
       if(current.state==='ready'&&current.measuredAt>beforeNavigation)break;
       await page.waitForTimeout(100);
     }
     assert.equal(boardState(b.id).panes[0].state,'ready');
     assert(boardState(b.id).panes[0].measuredAt>beforeNavigation);
     assert.match(await page.locator('#pageHint').innerText(),/Несохранённые изменения могут пропасть/);
     const twoLoads=()=>loads.filter(path=>path==='/two').length;
     assert.equal(twoLoads(),1);
     // A changed, still-local destination needs a fresh explicit action.
     await page.evaluate(()=>frames[0].history.pushState({},'','/three'));
     await page.click('#alignPage');
     assert(await page.locator('#paneSync').isVisible());
     assert.match(await page.locator('#pageHint').innerText(),/Страница изменилась/);
     assert.equal(loads.filter(path=>path==='/three').length,0);
     assert.equal(await page.evaluate(()=>frames[1].location.pathname),'/one');
     // Query/hash routes are never used, even after an already-open preview.
     await page.evaluate(()=>frames[0].history.replaceState({},'','/two?fixture=secret'));
     await page.click('#alignPage');
     assert(await page.locator('#paneSync').isVisible());
     assert(await page.locator('#alignPage').isDisabled());
     assert.equal(twoLoads(),1);
     assert.equal(await page.evaluate(()=>frames[1].location.pathname),'/one');
     await page.evaluate(()=>frames[0].history.replaceState({},'','/two'));
     await page.selectOption('#alignSource','');await page.selectOption('#alignSource','1');
     await page.click('#alignPage');
     await page.waitForFunction(()=>frames[1].location.pathname==='/two'&&document.querySelectorAll('article.ready').length===2);
     assert.equal(twoLoads(),2);
     assert.equal(writes,1);
     assert(await page.locator('#sync').getAttribute('aria-pressed')==='true');
     assert(!(await page.locator('#mirrorForms').isChecked()));
     // Frame readiness can precede the status row's paint after navigation.
     await page.locator('.row-main').last().getByText(/Проверьте состояние экрана/).waitFor({state:'visible'});
     assert.match(await page.locator('.row-main').last().innerText(),/Проверьте состояние экрана/);
     assert(!JSON.stringify(boardState(b.id)).includes('fixture=secret'));
   }finally{await browser.close();closeBoard(b.id);server.close()}
 });
}
