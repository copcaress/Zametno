import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' three coachmarks are contextual, skippable and never authorize actions',{timeout:45000},async t=>{
 const temp=await mkdtemp(join(tmpdir(),'zametno-tour-')),previous=process.env.XDG_STATE_HOME;
 process.env.XDG_STATE_HOME=temp;
 let release,requestStarted;
 const start=new Promise(resolve=>requestStarted=resolve),gate=new Promise(resolve=>release=resolve);
 const fixture=createServer(async(req,res)=>{
  if(req.url==='/fixture'){requestStarted();await gate}
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><h1>Fixture</h1><input id="entry"><button id="action" onclick="this.textContent=\'Clicked\'">Action</button>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');
 const url='http://127.0.0.1:'+fixture.address().port+'/fixture';
 const boards=[];
 let browser;
 try{
  const board=await createBoard({project:'Tour fixture',url,count:3});boards.push(board);
  browser=await engine.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5000);
  const failures=[],navigationAborts=[];
  let navigatingFrom=null;
  page.on('pageerror',err=>{
   // WebKit can report a canceled old-document state fetch as an access-
   // control error during a deliberate board navigation. Keep this explicit
   // and narrow; all other errors (including tour/iframe actions) still fail.
   if(navigatingFrom&&err.message.includes(navigatingFrom)&&err.message.endsWith('due to access control checks.'))navigationAborts.push(err.message);
   else failures.push(err.message);
  });
  const requests=[];page.on('request',req=>{if(req.method()==='POST')requests.push([new URL(req.url()).pathname,req.postData()])});
  await page.goto(board.dashboard,{waitUntil:'domcontentloaded'});
  await start;
  await page.locator('#boardTour').waitFor({state:'attached'});
  assert.equal(await page.locator('#boardTour').isVisible(),false,'wait until an actual screen is ready');
  release();
  await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
  const guide=page.locator('#boardTour');
  await guide.waitFor();
  assert.equal(await guide.getAttribute('role'),'region');
  assert.equal(await guide.getAttribute('aria-modal'),null);
  assert.equal(await guide.getAttribute('data-step'),'1');
  assert.equal(await guide.getAttribute('data-target'),'pointer');
  assert.equal(await guide.evaluate(el=>el.contains(document.activeElement)),false,'auto guide must not steal focus');
  const noOverlap=()=>page.evaluate(()=>{
   const c=document.querySelector('#boardTour').getBoundingClientRect(),surface=document.querySelector('#canvas').getBoundingClientRect();
   const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
   const frames=[...document.querySelectorAll('article:not(.off)')].map(a=>a.getBoundingClientRect()).filter(r=>overlap(r,surface)).map(r=>({
    left:Math.max(r.left,surface.left),right:Math.min(r.right,surface.right),top:Math.max(r.top,surface.top),bottom:Math.min(r.bottom,surface.bottom)
   }));
   return !overlap(c,document.querySelector('.board-tools').getBoundingClientRect())&&!frames.some(r=>overlap(c,r));
  });
  assert(await noOverlap(),'guide must not block live frames or the dock');
  await page.screenshot({path:'/tmp/zametno-tour-'+engine.name()+'-step1.png'});
  const first=page.frameLocator('iframe').first();
  await first.locator('#action').click();assert.equal(await first.locator('#action').innerText(),'Clicked');
  await first.locator('#entry').pressSequentially('a b c');assert.equal(await first.locator('#entry').inputValue(),'a b c');
  assert.equal(await page.locator('#sync').getAttribute('aria-pressed'),'false');
  // Existing real tooltip takes priority, and modal consent remains native.
  await page.hover('#pointer');await page.locator('#toolTip.visible').waitFor();
  await guide.waitFor({state:'hidden'});
  await page.mouse.move(3,60);await guide.waitFor();
  await page.click('#sync');await page.locator('#consent').waitFor();
  await guide.waitFor({state:'hidden'});await page.keyboard.press('Escape');
  await page.locator('#consent').waitFor({state:'hidden'});
  await page.locator('#canvas').focus();await page.mouse.move(3,60);await guide.waitFor();
  assert.equal(await page.locator('#sync').getAttribute('aria-pressed'),'false');
  if(await page.locator('#brandMenuToggle').count()){
   await page.click('#brandMenuToggle');await page.locator('#brandMenuItems').waitFor();
   await guide.waitFor({state:'hidden'});await page.keyboard.press('Escape');
   await page.locator('#brandMenuItems').waitFor({state:'hidden'});
   await page.locator('#canvas').focus();await page.mouse.move(3,60);await guide.waitFor();
   assert.equal(await guide.getAttribute('data-step'),'1','menu Escape must not finish tour');
  }
  await page.click('#tourNext');
  await page.waitForFunction(()=>document.querySelector('#boardTour').dataset.step==='2');
  assert.equal(await guide.getAttribute('data-target'),'inspect');
  assert(await noOverlap());
  await page.screenshot({path:'/tmp/zametno-tour-'+engine.name()+'-step2.png'});
  await page.click('#tourNext');
  await page.waitForFunction(()=>document.querySelector('#boardTour').dataset.step==='3');
  assert.equal(await guide.getAttribute('data-target'),'basket');
  assert.equal(await page.locator('#tourNext').innerText(),'Готово');assert(await noOverlap());
  await page.screenshot({path:'/tmp/zametno-tour-'+engine.name()+'-step3.png'});
  assert.equal(await page.locator('#basketDialog').evaluate(el=>el.open),false);
  assert.equal(requests.some(([path])=>/\/(selection|scenario)$/.test(path)),false);
  assert(requests.some(([path,body])=>path.endsWith('/ui-preferences')&&body===JSON.stringify({tourSeen:true})));
  await page.click('#tourBack');assert.equal(await guide.getAttribute('data-step'),'2');
  await page.evaluate(()=>{document.documentElement.lang='en';document.dispatchEvent(new Event('zametno:localechange'))});
  assert.equal(await page.locator('#tourTitle').innerText(),'Save a defect');assert.equal(await page.locator('#tourNext').innerText(),'Next');
  await page.locator('#tourNext').focus();await page.keyboard.press('Escape');
  await guide.waitFor({state:'hidden'});assert.equal(await page.locator('#inspect').evaluate(el=>el===document.activeElement),true);
  navigatingFrom=new URL('state',board.dashboard).pathname;
  await page.reload();await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
  navigatingFrom=null;
  assert.equal(await guide.isVisible(),false,'do not replay after reload');
  // The menu can restart the same guide in the current locale.
  await page.evaluate(()=>window.dispatchEvent(new Event('zametno:restart-tour')));
  await guide.waitFor();assert.equal(await guide.getAttribute('data-step'),'1');
  await page.click('#tourSkip');assert.equal(await guide.isVisible(),false);
  // Integration exposes this server-owned preference across ephemeral board ports.
  const config=await fetch(board.dashboard.replace('board.html','config')).then(r=>r.json());
  if(config.uiPrefs){
   assert.equal(config.uiPrefs.tourSeen,true);
   const other=await createBoard({project:'Another fixture',url,count:1});boards.push(other);
   navigatingFrom=new URL('state',board.dashboard).pathname;
   await page.goto(other.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===1);
   navigatingFrom=null;
   assert.equal(await guide.isVisible(),false,'a new board origin must inherit the seen bit');
  }else t.diagnostic('Shared ui-preferences endpoint not present on this isolated branch; same-board persistence tested.');
  const touch=await browser.newPage({viewport:{width:320,height:780},hasTouch:true,isMobile:true,reducedMotion:'reduce'});touch.setDefaultTimeout(5000);
  await touch.goto(board.dashboard);await touch.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
  await touch.evaluate(()=>window.dispatchEvent(new Event('zametno:restart-tour')));
  await touch.locator('#boardTour').waitFor();
  const bounds=await touch.locator('#boardTour').boundingBox();
  assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=320&&bounds.y+bounds.height<=780);
  assert(await touch.locator('#tourNext').evaluate(el=>el.getBoundingClientRect().height>=44));
  await touch.emulateMedia({reducedMotion:'reduce'});await touch.screenshot({path:'/tmp/zametno-tour-'+engine.name()+'-mobile.png'});
  await touch.tap('#tourNext');await touch.tap('#tourNext');await touch.tap('#tourNext');
  assert.equal(await touch.locator('#boardTour').isVisible(),false);
  assert.deepEqual(failures,[]);
  if(navigationAborts.length)t.diagnostic('WebKit canceled old board state request during intentional navigation: '+navigationAborts.length);
 }finally{
  release();if(browser)await browser.close();
  for(const board of boards)closeBoard(board.id);fixture.close();
  if(previous===undefined)delete process.env.XDG_STATE_HOME;else process.env.XDG_STATE_HOME=previous;
  await rm(temp,{recursive:true,force:true});
 }
});
