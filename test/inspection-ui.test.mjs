import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
for(const engine of [chromium,webkit])test(engine.name()+' pinned inspector hierarchy, disclosures and keyboard',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button{width:120px;height:20px}</style><button id="test-button">Synthetic button</button>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Inspection fixture',url:'http://127.0.0.1:'+fixture.address().port,count:2});t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});
 await page.locator('#probeActions').waitFor({state:'visible'});
 assert.equal(await page.locator('#probeTitle').textContent(),'Кнопка');
 assert.match(await page.locator('#probeContext').textContent(),/Экран 360 × 800 · Элемент 120 × 20 px/);
 assert.equal(await page.locator('#probePinned').isVisible(),true);
 assert.equal(await page.locator('#probeText').isVisible(),false);assert.equal(await page.locator('#probeDetails').evaluate(el=>el.open),false);
 const panel=page.locator('#inspection');
 const compact=await panel.boundingBox();assert(compact.width<=348&&compact.height<260);
 const summary=page.locator('#probeDetails summary');
 await summary.focus();await page.keyboard.press('Space');assert.equal(await page.locator('#probeText').isVisible(),true);
 const raw=await page.locator('#probeText').textContent();for(const part of ['#test-button','Контейнер','CSS px','margin','padding','элемент найден'])assert(raw.includes(part),part);
 await page.keyboard.press('Enter');assert.equal(await page.locator('#probeText').isVisible(),false);
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});await page.waitForTimeout(100);
  const box=await panel.boundingBox();assert(box.x>=0&&box.x+box.width<=width&&box.height<300);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const id of ['#verify','#share']){const b=await page.locator(id).boundingBox();assert(b.x>=box.x&&b.x+b.width<=box.x+box.width&&b.y+b.height<=box.y+box.height)}
 }
 await page.click('#queue');assert.equal(await page.locator('#probeHeading').isVisible(),false);assert.equal(await page.locator('#probeActions').isVisible(),false);assert.equal(await page.locator('#defectNote').isVisible(),true);
 await page.keyboard.press('Escape');assert.equal(await page.locator('#queue').evaluate(el=>document.activeElement===el),true);
 assert.equal(await page.locator('#probeHeading').isVisible(),true);
 await page.keyboard.press('Escape');assert.equal(await panel.isVisible(),false);
 assert.deepEqual(errors,[]);
});
