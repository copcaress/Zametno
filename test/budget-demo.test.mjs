import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
for(const [i,engine] of [chromium,webkit].entries())test('bundled budget demo — '+engine.name(),{timeout:80000},async()=>{
 const temp=await mkdtemp(join(tmpdir(),'zametno-budget-demo-')),port=53962+i,origin='http://127.0.0.1:'+port;
 const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),XDG_STATE_HOME:temp,ZAMETNO_REPORTS_DIR:join(temp,'reports')},stdio:'ignore'});
 let browser;
 try{
  for(let n=0;n<80;n++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
  const demo=await fetch(origin+'/api/demo').then(r=>r.json());assert.notEqual(new URL(demo.url).origin,origin);
  for(const path of ['/sw.js','/native-startup.js','/android/latest.apk','/api/demo','/app/main.js.map','/manifest.json'])assert.equal((await fetch(new URL(path,demo.url))).status,404);
  assert.equal((await fetch(demo.url,{method:'POST'})).status,405);
  browser=await engine.launch();const context=await browser.newContext({viewport:{width:1600,height:1000},serviceWorkers:'block',reducedMotion:'reduce'});
  const external=[],errors=[];const allowed=new Set([origin]);await context.route(/^https?:\/\//,route=>{const url=new URL(route.request().url());if(url.hostname==='127.0.0.1')return route.continue();external.push(url.origin);return route.abort()});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.click('#demo');await page.waitForURL(/board\.html/);allowed.add(new URL(page.url()).origin);
  await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15&&[...document.querySelectorAll('iframe')].every(f=>f.contentDocument.querySelectorAll('[data-tx-id]').length>=4),{},{timeout:35000});
  await page.waitForFunction(()=>[...document.querySelectorAll('iframe')].every(f=>f.contentDocument.querySelector('.balance-today')?.textContent.replace(/\s/g,'').includes('1060₽')),{},{timeout:10000});
  const balances=await page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({width:f.contentWindow.innerWidth,text:f.contentDocument.querySelector('.balance-today')?.textContent,count:f.contentDocument.querySelectorAll('[data-tx-id]').length})));
  console.log('demo balances',engine.name(),balances);assert.equal(balances.length,15);assert.ok(balances.every(s=>s.count===4&&s.text.replace(/\s/g,'').includes('1060₽')));assert.ok(balances.some(s=>s.width>=1024));
  const frame=page.frameLocator('iframe').first();const amount=frame.locator('.amount-input-container');
  assert.equal(await amount.count(),1);
  // Real released app: open settings and navigate, then select a category.
  await page.click('[data-mode=phone]');
  // The balance can appear before the real app finishes wiring its entry controls.
  await frame.locator('.tag-button:enabled').waitFor({state:'visible'});
  await frame.locator('#amountInput').fill('25');
  await frame.locator('#sendButton.send-button--visible').waitFor({state:'visible'});
  await frame.locator('.tag-button').click();
  await frame.locator('#categoriesBottomSheet.show').waitFor();
  await frame.locator('#categoriesFlexContainer').getByText('Кафе и рестораны',{exact:false}).first().click();
  await frame.locator('#sendButton').click();
  await frame.locator('[data-tx-id]').nth(4).waitFor();
  await frame.locator('.balance-today').evaluate(el=>new Promise((resolve,reject)=>{let n=0;const timer=setInterval(()=>{if(el.textContent.replace(/\s/g,'').includes('1035₽')){clearInterval(timer);resolve()}else if(++n>80){clearInterval(timer);reject(Error(el.textContent))}},50)}));
  await frame.locator('.settings-button').click();
  await frame.locator('#settingsScreen[aria-hidden="false"]').waitFor();
  assert.equal(await frame.locator('#dataBackupButton').isVisible(),false);
  assert.equal(await frame.locator('#settingsAuthorLink').isVisible(),false);
  assert.equal(external.length,0);assert.equal(errors.length,0);
  assert.ok((await frame.locator('html').getAttribute('lang'))==='ru');
  await context.close();
 }finally{await browser?.close();proc.kill('SIGTERM');await once(proc,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});
