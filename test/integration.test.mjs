import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {scan} from '../scanner.mjs';
const port=53891,origin=`http://127.0.0.1:${port}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('actual breakpoint render, detection, clean control, agent report and live launcher', {timeout:120000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-test-'));
 const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),ZAMETNO_REPORTS_DIR:temp},stdio:['ignore','pipe','pipe']});
 let browser;
 try {
  for(let i=0;i<50;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
  const launch=await fetch(origin+'/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:'demo',min:599,max:775})});
  assert.equal(launch.status,202);const {id}=await launch.json();
  let job;for(let i=0;i<160;i++){job=await fetch(origin+'/api/run/'+id).then(r=>r.json());if(job.status!=='running')break;await sleep(500)}
  assert.equal(job.status,'done');assert.ok(job.breakpoints.includes(768));assert.ok(job.breakpoints.includes(769));
  assert.equal((await fetch(origin+'/api/current').then(r=>r.json())).id,id);
  for(const w of [767,768,769,770])assert.ok(job.results.some(r=>r.width===w));
  for(const w of [768,769]){const r=job.results.find(r=>r.width===w);assert.equal(r.viewport.width,w);assert.ok(r.issues.some(i=>i.code==='overflow'&&i.selector.includes('grid')));assert.ok((await fetch(origin+r.image)).ok)}
  for(const w of [767,770])assert.ok(!job.results.find(r=>r.width===w).issues.some(i=>i.code==='overflow'));
  assert.ok((await fetch(origin+'/preview/'+id+'/report.json')).ok);
  assert.equal(job.results.filter(r=>r.issues.some(i=>i.code==='overflow')).length,2);
  assert.equal(job.results.find(r=>r.width===769).issues.find(i=>i.code==='overflow').minTestedWidth,768);
  assert.ok(job.results.find(r=>r.width===601).observations.some(o=>o.changes?.includes('padding')));
  for(const stale of ['/app.js','/style.css','/review','/review.html','/review?kind=signals&id=bad'])assert.equal((await fetch(origin+stale)).status,404);
  browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1440,height:960}});
  await page.goto(origin);assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await mkdir('.lab-dev/cleanup-review',{recursive:true});await page.screenshot({path:'.lab-dev/cleanup-review/launcher-chromium-1440.png'});
  assert.equal(await page.locator('#run,.results,.tile,#export').count(),0);
  assert.equal(await page.locator('a[href*="review"]').count(),0);
  await page.fill('#url','https://example.com');await page.click('#board');assert.match(await page.locator('#notice').innerText(),/локальный адрес/);
  await page.fill('#url',origin+'/demo.html');await page.click('#board');
  await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  assert.match(page.url(),/board\.html/);
  await page.screenshot({path:'.lab-dev/cleanup-review/board-chromium-1440.png'});
  const clean=await scan(browser,origin+'/demo.html?clean=1',768,1024);assert.ok(!clean.issues.some(i=>i.code==='overflow'));
  const w=await webkit.launch();try{
   const result=await scan(w,origin+'/demo.html',768,1024);assert.equal(result.viewport.width,768);assert.ok(result.issues.some(i=>i.code==='overflow'));
   const manual=await w.newPage({viewport:{width:390,height:844}});await manual.goto(origin);
   assert.equal(await manual.locator('html').getAttribute('data-theme'),'dark');
   await manual.screenshot({path:'.lab-dev/cleanup-review/launcher-webkit-390.png'});
   assert.equal(await manual.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await manual.fill('#url',origin+'/demo.html');await manual.click('#board');
   await manual.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
   assert.match(manual.url(),/board\.html/);await manual.screenshot({path:'.lab-dev/cleanup-review/board-webkit-390.png'});await manual.close();
  }finally{await w.close()}
  const tiny=await browser.newPage({viewport:{width:390,height:844}});await tiny.goto(origin);assert.equal(await tiny.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await tiny.close();await page.close();
 }finally{if(browser)await browser.close();server.kill('SIGTERM');await once(server,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});

test('last completed report is restored after a new server process starts', {timeout:15000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-restore-')); const id='1234567890abcdef'; const origin='http://127.0.0.1:53892';
 await mkdir(path.join(temp,id));await writeFile(path.join(temp,id,'report.json'),JSON.stringify({id,status:'done',results:[{width:768,issues:[]}]}));
 const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53892',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});
 try{let current;for(let i=0;i<60;i++){current=await fetch(origin+'/api/current').then(r=>r.json()).catch(()=>null);if(current)break;await sleep(100)}assert.equal(current?.id,id);const report=await fetch(origin+'/api/run/'+id).then(r=>r.json());assert.equal(report.results[0].width,768)}finally{proc.kill('SIGTERM');await once(proc,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});

for(const engine of [chromium,webkit])test('DOM-03 iframe '+engine.name(),async()=>{
 const browser=await engine.launch();
 try{
  const page=await browser.newPage();
  await page.setContent('<iframe width="499" height="500"></iframe>');
  const frame=page.frames()[1];
  await frame.setContent(`<!doctype html><style>
   body{margin:0} #title{width:240px;font:16px monospace}
   @media(min-width:500px){#title{width:90px;padding:12px;text-align:right}}
   @media(width:500px){#wide{width:530px}}
  </style><div id="stable">stable</div><div id="title">hello world</div><div id="wide">wide</div>`);
  const {auditDocument,compareLayouts}=await import('../scanner.mjs');
  const results=[];
  for(const width of [499,500,501]){
   await page.locator('iframe').evaluate((el,w)=>el.width=w,width);
   await frame.evaluate(()=>document.querySelector('#wide').style.marginTop='0');
   const start=await frame.evaluate(auditDocument,'start');
   if(width===500)await frame.evaluate(()=>document.querySelector('#wide').style.marginTop='30px');
   const row=await frame.evaluate(auditDocument,'finish');
   assert.equal(row.viewport.width,width);
   assert.equal(row.issues.some(i=>i.code==='overflow'&&i.selector==='#wide'),width===500);
   results.push({...row,width,height:500,start});
  }
  compareLayouts(results);
  assert.deepEqual(results[0].observations,[]);
  {
   const row=results[1];
   const changes=row.observations.find(i=>i.selector==='#title').changes;
   for(const key of ['lines','padding','textAlign'])assert.ok(changes.includes(key));
   assert.ok(!row.observations.some(i=>i.selector==='#stable'));
   assert.ok(!row.issues.some(i=>i.selector==='#title'));
  }
  assert.equal(results[1].observations.find(i=>i.selector==='#wide').dy,30);
  assert.ok(!results[2].observations.some(i=>i.selector==='#title'||i.kind==='shift'));
  assert.deepEqual(results[2].observations.find(i=>i.selector==='#wide').changes,['margin']);
  const html=`<!doctype html><div id="moving" style="width:100px">test</div><script>
    onload=()=>setTimeout(()=>document.querySelector('#moving').style.transform='translateX(32px)',150)
  </script>`;
  const sample=await scan(browser,'data:text/html,'+encodeURIComponent(html),500,500,{settle:350});
  compareLayouts([sample]);
  assert.equal(sample.observations.find(i=>i.selector==='#moving').dx,32);
  assert.deepEqual(sample.issues,[]);
 }finally{await browser.close()}
});
