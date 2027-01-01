import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:53894', sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('live workspace: actual WebKit/Chromium pages, interactive tile events, settings, viewport and teardown',{timeout:90000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-live-'));
 const p=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53894',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});let browser;
 const post=(path,b)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(async r=>{assert.ok(r.ok,await r.clone().text());return r.json()});
 try{
 for(let i=0;i<60;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
 const s=await post('/api/live',{url:origin+'/live-fixture.html',project:'Live test',panes:[{preset:'iphone'},{preset:'desktop'}]});
 assert.equal(s.panes.length,2);
 browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1440,height:950}});
 await page.goto(origin+'/live.html?id='+s.id);await page.locator('.live-tile .screen img:not([hidden])').first().waitFor({timeout:20000});await page.waitForFunction(()=>document.querySelectorAll('.screen img:not([hidden])').length===2,{},{timeout:20000});
 const first=s.panes[0],root='/api/live/'+s.id+'/'+first.id;
 const before=Buffer.from(await (await fetch(origin+root+'/frame')).arrayBuffer());
 // Actual click via visible live-screen UI at the known fixture button.
 const screen=page.locator('.live-tile .screen').first();const box=await screen.boundingBox();await screen.click({position:{x:55*box.width/390,y:110*box.height/844}});
 await sleep(500);
 const after=Buffer.from(await (await fetch(origin+root+'/frame')).arrayBuffer());assert.notDeepEqual(before,after);
 const inspect=await post(root,{type:'inspect'});assert.equal(inspect.viewport.width,390);assert.match(inspect.visibleText,/Clicked/);
 await page.locator('[data-mode=mobile]').click();assert.equal(await page.locator('.live-tile:visible').count(),1);
 await page.locator('[data-mode=desktop]').click();assert.equal(await page.locator('.live-tile:visible').count(),1);
 await page.locator('[data-mode=all]').click();
 const c=await post(root,{type:'configure',config:{width:430,height:900,dark:true,engine:'chromium'}});assert.equal(c.engine,'chromium');assert.equal(c.width,430);assert.equal(c.error,null);
 const changed=await post(root,{type:'inspect'});assert.equal(changed.viewport.width,430);
 await page.waitForTimeout(600);await page.screenshot({path:'/tmp/Zametno-live-verified.png'});
 const external=await fetch(origin+'/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:'https://example.com'})});assert.equal(external.status,400);
 await post('/api/live/'+s.id+'/workspace',{type:'close-workspace'});assert.equal((await fetch(origin+'/api/live/'+s.id)).status,400);
 }finally{if(browser)await browser.close();p.kill('SIGTERM');await once(p,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});
