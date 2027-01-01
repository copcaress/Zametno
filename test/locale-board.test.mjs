import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
for(const engine of [chromium,webkit])test(engine.name()+' locale menu, UI bindings, safe persistent preferences and preserved project state',{timeout:45000},async t=>{
 const old=process.env.XDG_STATE_HOME,dir=await mkdtemp(join(tmpdir(),'zametno-locale-'));
 process.env.XDG_STATE_HOME=dir;
 t.after(async()=>{if(old===undefined)delete process.env.XDG_STATE_HOME;else process.env.XDG_STATE_HOME=old;await rm(dir,{recursive:true,force:true})});
 const fixture=createServer((_,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button{width:120px;height:20px}</style><button id="sample">Сохранить</button>')});
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const url='http://127.0.0.1:'+fixture.address().port;
 const board=await createBoard({project:'Выберите элемент',url,count:2});t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
 assert.equal(await page.locator('html').getAttribute('lang'),'ru');
 assert.match(await page.locator('#status').innerText(),/Готовы 2 из 2/);
 const menu=page.locator('#brandMenuToggle'),dropdown=page.locator('#brandMenuItems');
 // Keyboard navigation and Escape are owned by the menu, not the canvas.
 await menu.focus();await page.keyboard.press('ArrowDown');assert(await dropdown.isVisible());
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.locale),'ru');
 await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.dataset.locale),'en');
 await page.keyboard.press('Escape');assert.equal(await dropdown.isVisible(),false);assert(await menu.evaluate(el=>document.activeElement===el));
 // Add a manual note containing a word from the dictionary; it must never be translated.
 await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});await page.click('#queue');
 await page.fill('#defectNote','Сохранить');
 await page.evaluate(()=>{window.projectDocument=document.querySelector('iframe').contentDocument;window.menuEvents=0;window.addEventListener('zametno:restart-tour',()=>window.menuEvents++)});
 const choose=async lang=>{await menu.click();await page.locator('[data-locale="'+lang+'"]').click();await page.waitForFunction(l=>document.documentElement.lang===l,lang)};
 await choose('en');
 assert.equal(await page.locator('#defectNote').inputValue(),'Сохранить');
 assert.equal(await page.locator('#defectTitle').textContent(),'New defect');
 assert.equal(await page.locator('.project strong').textContent(),'Выберите элемент');
 assert.equal(await page.locator('#status').innerText(),'2 of 2 ready');
 assert.equal(await page.locator('#inspect').getAttribute('aria-label'),'Select element');
 assert.equal(await page.locator('#reload').getAttribute('data-tip'),'Refresh visible screens');
 assert(await page.evaluate(()=>window.projectDocument===document.querySelector('iframe').contentDocument));
 assert.equal(await page.frameLocator('iframe').first().locator('#sample').innerText(),'Сохранить');
 await page.click('#defectForm .primary');await page.click('#basket');
 assert.equal(await page.locator('#basketItems .defect-row-description').innerText(),'Сохранить');
 assert.equal(await page.locator('#approveDefects').innerText(),'Allow sharing');
 // A locale change does not grant data access.
 assert.equal(await page.locator('#copyDefects').isVisible(),false);
 await page.click('#approveDefects');
 const enPrompt=await page.locator('#chatRequest').inputValue();assert(enPrompt.startsWith('Review the selected Zametno defects.'));
 const enRecords=enPrompt.split('\n').slice(1);
 await page.locator('#basketDialog form button').click();
 await choose('ru');await page.click('#basket');
 const ruPrompt=await page.locator('#chatRequest').inputValue();assert(ruPrompt.startsWith('Разбери выбранные дефекты Zametno.'));
 assert.deepEqual(ruPrompt.split('\n').slice(1),enRecords);assert.equal(await page.locator('#basketItems .defect-row-description').innerText(),'Сохранить');
 await page.click('#revokeDefects');await page.locator('#basketDialog form button').click();
 await choose('en');await page.click('#sync');
 assert.equal(await page.locator('#consentTitle').innerText(),'Sync screens?');assert.equal(await page.locator('#mirrorForms').isChecked(),false);
 assert.match(await page.locator('#consent').innerText(),/Use test data/);await page.locator('#consent button[value=cancel]').click();
 // Static labels, selected diagnostic details and translated layout findings.
 await page.click('#issues');
 assert.match(await page.locator('#diagnosticsTitle').innerText(),/Layout findings/);
 const finding=page.locator('.finding-row').first();
 await finding.waitFor({state:'visible'});
 assert.match(await finding.innerText(),/Small tap target/);
 await finding.click();
 await page.locator('details[data-disclosure^=tech] summary').click();
 assert.match(await page.locator('details[data-disclosure^=tech] pre').textContent(),/Rule: tap-target/);
 assert.match(await page.locator('details[data-disclosure^=tech] pre').textContent(),/Check whether the element is easy to tap/);
 // English DOM includes no untranslated product-owned labels. Russian user
 // source data (title, defect note, language self-name) is intentionally exempt.
 const untranslated=await page.evaluate(()=>{
   const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT),issues=[];
   for(let node=walker.currentNode;node;node=walker.nextNode()){
     const el=node.nodeType===3?node.parentElement:node;
     if(el.closest('.project strong,[data-locale],.defect-row-description,#defectNote,pre,textarea'))continue;
     const values=node.nodeType===3?[node.data]:['aria-label','aria-description','title','placeholder','data-tip','label'].map(name=>node.getAttribute(name));
     for(const value of values)if(value&&/[А-Яа-яЁё]/.test(value))issues.push(value);
   }
   return issues;
 });
 assert.deepEqual(untranslated,[]);
 await menu.click();await page.click('#restartTour');assert.equal(await page.evaluate(()=>window.menuEvents),1);
 // Compact menu remains reachable at narrow desktop/mobile widths.
 for(const width of [390,320]){await page.setViewportSize({width,height:844});await menu.click();const box=await dropdown.boundingBox();assert(box&&box.x>=0&&box.x+box.width<=width);await page.keyboard.press('Escape')}
 const prefsURL=new URL('ui-preferences',board.dashboard);
 const get=async()=>JSON.parse(await readFile(join(dir,'zametno','ui-preferences','locale.json'),'utf8'));
 for(let i=0;i<30;i++){if(await get().catch(()=>null)==='en')break;await page.waitForTimeout(100)}
 assert.equal(await get(),'en');
 const send=async(body,origin=new URL(board.dashboard).origin)=>fetch(prefsURL,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await send({locale:'de'})).status,400);
 assert.equal((await send({locale:'ru',tourSeen:true})).status,400);
 assert.equal((await send({unknown:true})).status,400);
 assert.equal((await send({locale:'ru'},'http://127.0.0.1:12345')).status,403);
 assert.equal((await send({tourSeen:true})).status,200);
 const other=await createBoard({project:'Другой проект',url,count:1});t.after(()=>closeBoard(other.id));
 const config=await (await fetch(new URL('config',other.dashboard))).json();
 assert.deepEqual(config.uiPrefs,{locale:'en',tourSeen:true});
 const second=await browser.newPage();await second.goto(other.dashboard);assert.equal(await second.locator('html').getAttribute('lang'),'en');
 assert.deepEqual(errors,[]);
});
