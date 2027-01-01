import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {parseDeviceData} from '../public/devices.js';
const origin='http://127.0.0.1:53896', sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('live UI catalog, imported aggregates, semantic synchronization, visibility and cached frames',{timeout:120000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-live-ui-'));
 const p=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53896',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});let browser;
 const post=(path,b)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(async r=>{assert.ok(r.ok,await r.clone().text());return r.json()});
 try{
 for(let i=0;i<60;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
 const s=await post('/api/live',{url:origin+'/live-fixture.html',project:'UI test',panes:[{preset:'iphone'},{preset:'desktop'}]});
 browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1600,height:1000}});
 await page.addInitScript(()=>{const active=new Set();let peak=0;const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=create(blob);active.add(url);peak=Math.max(peak,active.size);return url};URL.revokeObjectURL=url=>{active.delete(url);return revoke(url)};window.__frameMemory=()=>({active:active.size,peak})});
 const originalCatalog=JSON.stringify(parseDeviceData('width,height,share,device,engine\n360,800,31.2,Galaxy S24,chromium','existing.csv'));
 await page.addInitScript(value=>localStorage.setItem('previous-catalog.aggregate-devices.v1',value),originalCatalog);
 const frames=[];page.on('response',r=>{if(r.url().endsWith('/frame'))frames.push({url:r.url(),status:r.status()})});
 await page.goto(origin+'/live.html?id='+s.id);await page.locator('.live-tile .screen img:not([hidden])').first().waitFor({timeout:20000});await page.waitForFunction(()=>document.querySelectorAll('.screen img:not([hidden])').length===2,{},{timeout:20000});
 assert.equal(await page.evaluate(()=>localStorage.getItem('zametno.aggregate-devices.v1')),originalCatalog);
 assert.equal(await page.evaluate(()=>localStorage.getItem('previous-catalog.aggregate-devices.v1')),originalCatalog);
 assert.match(await page.locator('#dataset-meta').textContent(),/13.587/);assert.match(await page.locator('#device-list').textContent(),/78,46/);assert.equal(await page.locator('.device-row').count(),13);
 await page.locator('#sync').click();assert.equal(await page.locator('#sync').getAttribute('aria-pressed'),'true');
 const screen=page.locator('.live-tile .screen').first();const box=await screen.boundingBox();await screen.click({position:{x:55*box.width/390,y:110*box.height/844}});
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('1 из 1'),{},{timeout:10000});
 for(const pane of s.panes){const r=await post('/api/live/'+s.id+'/'+pane.id,{type:'inspect'});assert.match(r.visibleText,/Clicked/)}
 await page.locator('#sync').click();assert.equal(await page.locator('#sync').getAttribute('aria-pressed'),'false');
 await page.locator('#import-file').setInputFiles({name:'metrics.csv',mimeType:'text/csv',buffer:Buffer.from('width,height,share,device,engine\n360,800,31.2,Galaxy S24,chromium\n393,852,25,iPhone 15,webkit')});
 await page.waitForFunction(()=>document.querySelector('#import-status').textContent.includes('Размеры из файла: 2'));
 assert.match(await page.locator('#device-list').textContent(),/31.20%/);
 await page.getByRole('button',{name:'Добавить 360 × 800 Galaxy S24',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.live-tile').length===3);
 const current=await fetch(origin+'/api/live/'+s.id).then(r=>r.json());assert.ok(current.panes.some(p=>p.width===360&&p.label==='Galaxy S24'));
 // With the mobile group active, the desktop tile must stop requesting frames.
 await page.locator('[data-mode=mobile]').click();await sleep(500);
 const desktopFrames=frames.filter(f=>f.url.includes(s.panes[1].id)).length;await sleep(1200);
 assert.equal(frames.filter(f=>f.url.includes(s.panes[1].id)).length,desktopFrames);
 assert.ok(frames.some(f=>f.status===304),'identical frames should avoid retransmission');
 const beforeReload=await page.evaluate(()=>window.__frameMemory());assert.ok(beforeReload.active>0&&beforeReload.active<=3);assert.ok(beforeReload.peak>0&&beforeReload.peak<=6);console.log('Live frame object URLs before reload:',beforeReload);await page.reload();await page.waitForFunction(()=>document.querySelector('#dataset-meta').textContent.includes('пользователей'));await page.locator('#custom-data').click();assert.match(await page.locator('#device-list').textContent(),/Galaxy S24/);
 await page.locator('#builtin-data').click();await page.locator('[data-mode=mobile]').click();await page.waitForTimeout(500);await page.screenshot({path:'/tmp/Zametno-05-mobile.png'});
 await page.setViewportSize({width:390,height:844});await page.reload();await page.waitForFunction(()=>document.querySelector('#project').textContent==='UI test');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('#catalog-toggle').click();assert.equal(await page.locator('#catalog').isVisible(),true);await page.screenshot({path:'/tmp/Zametno-05-narrow.png'});
 await page.locator('.screen img:not([hidden])').first().waitFor({timeout:20000});const memory=await page.evaluate(()=>window.__frameMemory());assert.ok(memory.active<=3);assert.ok(memory.peak<=6);await page.locator('#end').click();await page.waitForFunction(()=>window.__frameMemory().active===0);assert.equal((await fetch(origin+'/api/live/'+s.id)).status,400);console.log('Object URL bounds:',memory,'then 0 after close');
 console.log('Frame observations:',frames.length,'requests,',frames.filter(f=>f.status===304).length,'304, hidden desktop stayed at',desktopFrames,'requests');
 }finally{if(browser)await browser.close();p.kill('SIGTERM');await once(p,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});
