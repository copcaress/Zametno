import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
const before=process.env.ZAM_SPACING_BEFORE==='1',phase=before?'before':'after',short=process.env.ZAM_SPACING_SHORT==='1';
for(const engine of before?[chromium]:[chromium,webkit])test(engine.name()+` spacing and sync button ${phase}`,{timeout:60000},async t=>{
 const fixture=createServer((_,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#212521;color:white;font:16px sans-serif}button{width:120px;height:20px}@media(max-width:365px){.oversize{width:540px}}</style><button id="target">Synthetic button</button><div class="oversize">Synthetic preview</div>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Spacing fixture',url:'http://127.0.0.1:'+fixture.address().port,count:2});t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 for(const width of short?[320]:[1440,390,320]){
  const mobile=width<400,height=short?568:mobile?844:900,page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
  const snap=async(name)=>page.screenshot({path:`/tmp/zametno-spacing-${phase}-${engine.name()}-${width}${short?'x568':''}-${name}.png`});
  if(await page.locator('#boardTour').isVisible()){await snap('tour');await page.locator('#tourSkip').click()}
  await snap('overview');
  await page.click('#brandMenuToggle');await page.locator('#brandMenuItems').waitFor();await snap('menu');await page.keyboard.press('Escape');
  await page.click('#sync');await page.locator('#consent').waitFor();await page.locator('#syncAdvanced summary').click();await snap('consent');
  assert(await page.locator('#consent .ui-dialog-description').isVisible());assert(await page.locator('#syncAdvanced .caution').first().isVisible());
  await page.keyboard.press('Escape');await page.locator('#consent').waitFor({state:'hidden'});
  const sync=page.locator('#sync');const style=()=>sync.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopColor,color:getComputedStyle(el).color,outline:getComputedStyle(el).outlineStyle,pressed:el.getAttribute('aria-pressed')}));
  await page.locator('#canvas').focus();await page.mouse.move(2,2);
  const off=await style();
  if(!before){assert.equal(off.border,'rgba(0, 0, 0, 0)');assert.equal(off.bg,'rgba(0, 0, 0, 0)')}
  await sync.focus();await page.keyboard.press('Enter');await page.click('#enable');await page.waitForFunction(()=>document.querySelector('#sync').getAttribute('aria-pressed')==='true');
  const on=await style();if(!before){assert.equal(on.border,'rgba(0, 0, 0, 0)');assert.notEqual(on.bg,off.bg)}
  await sync.click();assert.equal((await style()).pressed,'false');
  await page.keyboard.press('Tab');await sync.focus();
  assert.equal(await sync.evaluate(el=>document.activeElement===el),true);assert.equal((await style()).outline,'solid');
  await page.click('#inspect');await page.locator('article .probe').first().click({position:{x:10,y:6}});
  await page.locator('#probeActions').waitFor({state:'visible'});await snap('inspector');
  const g=await page.evaluate(()=>{
   const r=s=>document.querySelector(s).getBoundingClientRect();const panel=r('#inspection'),heading=r('#probeHeading'),title=r('#probeTitle'),context=r('#probeContext'),queue=r('#queue'),secondary=r('.probe-secondary'),details=r('#probeDetails'),verify=r('#verify'),share=r('#share');
   return {outer:queue.left-panel.left,contextGap:context.top-title.bottom,headingGap:queue.top-heading.bottom,actionsGap:secondary.top-queue.bottom,secondaryGap:share.left-verify.right,disclosureGap:details.top-secondary.bottom,width:panel.width,height:panel.height,right:panel.right};
  });
  console.log(engine.name(),width,phase,g);
  if(!before){assert(g.headingGap>g.actionsGap);assert(g.disclosureGap>g.actionsGap);assert(g.outer>g.actionsGap);assert(g.contextGap<g.headingGap);assert(g.right<=width);assert(g.height<300)}
  await page.click('#verify');await page.locator('#comparison').waitFor();await page.waitForFunction(()=>!document.querySelector('#verify').disabled);await snap('comparison');if(mobile&&!before){
   const clear=async()=>{
    const [a,b,dock]=await Promise.all([page.locator('#inspection').boundingBox(),page.locator('#comparison').boundingBox(),page.locator('.board-tools').boundingBox()]);
    const overlap=(x,y)=>x.x<y.x+y.width&&x.x+x.width>y.x&&x.y<y.y+y.height&&x.y+x.height>y.y;
    assert(!overlap(a,b),'comparison does not intercept inspector');assert(!overlap(a,dock)&&!overlap(b,dock),'paired tool cards leave dock reachable');
    if(await page.locator('#collapsedPanel').isVisible()){const chip=await page.locator('#collapsedPanel').boundingBox();assert(!overlap(a,chip)&&!overlap(b,chip),'collapsed screen switcher remains reachable')}
   };
   await clear();await page.locator('#sidebar').tap();await clear();
   for(const selector of ['#queue','#verify','#share','#forget'])assert((await page.locator(selector).boundingBox()).height>=44,selector+' preserves touch size');
   if(short){await snap('comparison-drawer');await page.click('#forget');assert(!(await page.locator('#comparison').isVisible()));await page.locator('#sidebar').tap()}
   else{await page.locator('#sidebar').tap();await clear()}
  }if(!short)await page.click('#forget');
  await page.click('#share');await page.locator('#package').waitFor();await snap('package');await page.keyboard.press('Escape');
  await page.click('#queue');await page.locator('#defectNote').waitFor();await snap('composer');await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await page.click('#basket');await page.locator('#basketDialog').waitFor();await snap('basket');await page.keyboard.press('Escape');
  if(!await page.locator('aside').isVisible())await page.click('#sidebar');await snap('sidebar');
  await page.locator('.row .sync-settings').first().click();await page.locator('#paneSync').waitFor();await snap('recovery');await page.keyboard.press('Escape');
  await page.click('#add');await page.locator('#picker').waitFor();await snap('picker');await page.keyboard.press('Escape');
  await page.click('#issues');await page.locator('#diagnostics').waitFor();await snap('diagnostics');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);await page.close();
 }
});
