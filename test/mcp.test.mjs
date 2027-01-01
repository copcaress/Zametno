import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const origin='http://127.0.0.1:53893', sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('MCP protocol, tool discovery, responsive scan, screenshot, inspection, and comparison',{timeout:150000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-mcp-test-'));
 const p=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53893',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});
 const transport=new StdioClientTransport({command:process.execPath,args:[path.resolve('mcp.mjs')],env:{...process.env,ZAMETNO_TEST_ORIGIN:origin},stderr:'pipe'});
 const client=new Client({name:'zametno-test',version:'1.0'});
 async function tool(name,args){const r=await client.callTool({name,arguments:args},undefined,{timeout:90000});assert.equal(r.isError??false,false,r.content?.[0]?.text);return {data:JSON.parse(r.content[0].text),content:r.content}}
 try{
  for(let i=0;i<60;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
  await client.connect(transport);
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['audit_status','compare_reports','get_live_state','get_screenshot','inspect_viewport','open_live_workspace','prepare_scenarios','reveal_live_finding','run_scenario','scenario_status','start_responsive_audit','take_live_selection','take_signal_review','take_visual_review','test_interaction','visual_diff']);
  async function audit(url,options={}){const {data}=await tool('start_responsive_audit',{url,min:767,max:770,engine:'chromium',...options});for(let n=0;n<100;n++){await sleep(250);const {data:s}=await tool('audit_status',{id:data.id});if(s.status==='done')return s;if(s.status==='error')throw Error('Audit failed')}throw Error('Timeout')}
  let color='blue';
  const site=createServer((req,res)=>{
    res.setHeader('content-type','text/html');
    res.end(`<button id=SECRET style='height:16px;width:80px'>SECRET</button><div style="width:80px;height:80px;background:${color}"></div><input type=password value=SECRET>`);
  });
  site.listen(0,'127.0.0.1');await once(site,'listening');
  const ui=await chromium.launch();
  try{
    const page=await ui.newPage({viewport:{width:1440,height:960}});
    const url='http://127.0.0.1:'+site.address().port+'/SECRET';
    const before=await audit(url,{min:360,max:360});
    color='red';
    const after=await audit(url,{min:360,max:360});
    const diff=(await tool('compare_reports',{before:before.id,after:after.id})).data;
    const reviewURL=diff.visualReviewURLTemplate.replace('{width}','360');
    const response=await page.goto(reviewURL);
    assert.equal(response.headers()['x-frame-options'],'DENY');assert.match(response.headers()['content-security-policy'],/frame-ancestors 'none'/);
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    await page.locator('#preview').evaluate(el=>el.click());assert.equal(await page.locator('#results').isVisible(),false,'synthetic preview is ignored');
    await page.click('#preview');
    await page.locator('#results').waitFor();
    const preview=JSON.parse(await page.locator('#data').textContent());
    assert.equal(preview.total,1);
    assert.equal(await page.locator('.masked-pair canvas').count(),2);
    assert.doesNotMatch(JSON.stringify(preview),/SECRET|http|base64/);
    await mkdir('.lab-dev/cleanup-review',{recursive:true});await page.screenshot({path:'.lab-dev/cleanup-review/visual-review.png'});
    const take=code=>client.callTool({name:'take_visual_review',arguments:{code}});
    assert.ok((await take('0'.repeat(32))).isError);
    await page.click('#packet summary');
    await page.locator('#approve').evaluate(el=>el.click());assert.equal(await page.locator('#resultCode').isVisible(),false,'synthetic approve is ignored');
    await page.click('#approve');
    await page.locator('#resultCode').waitFor();const code=await page.locator('#code').inputValue();
    const packet=await take(code);
    assert.equal(packet.content.length,1);
    assert.deepEqual(JSON.parse(packet.content[0].text),preview);
    assert.ok((await take(code)).isError);
    for(const engine of ['chromium','webkit']){
      const completed=await audit(url,{min:360,max:370,engine});
      const reviewer=engine==='webkit'?await webkit.launch():null;
      const reviewPage=reviewer?await reviewer.newPage({viewport:{width:390,height:844}}):page;
      try{
        await reviewPage.goto(completed.reviewURL);
        assert.equal(await reviewPage.locator('#results').isVisible(),false);
        await reviewPage.click('#preview');
        await reviewPage.locator('#results').waitFor();
        const data=JSON.parse(await reviewPage.locator('#data').textContent());
        assert.equal(data.engine,engine);
        assert.doesNotMatch(JSON.stringify(data),/SECRET|http|base64|confirmed/);
        const group=data.groups.find(g=>g.rule==='tap-target');
        assert.equal(group.status,'hypothesis');
        assert.deepEqual(group.members.map(m=>m.width),[360,370]);
        for(const m of group.members){
          assert.equal(m.evidence.height,16);
          await reviewPage.getByRole('button',{name:m.width+' × '+m.height+' px',exact:true}).first().click();
          assert.match(await reviewPage.locator('.review-sample:not([hidden])').first().innerText(),/SECRET/);
          assert.equal(await reviewPage.locator('.review-sample:not([hidden]) .mark').count(),1);
          await reviewPage.locator('.review-sample:not([hidden]) img').first().evaluate(img=>img.decode());
        }
        assert.equal(await reviewPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await reviewPage.screenshot({path:'.lab-dev/cleanup-review/signal-review-'+engine+'.png'});
        const read=code=>client.callTool({name:'take_signal_review',arguments:{code}});
        assert.ok((await read('0'.repeat(32))).isError);
        await reviewPage.click('#packet summary');
        await reviewPage.locator('#approve').evaluate(el=>el.click());
        assert.equal(await reviewPage.locator('#resultCode').isVisible(),false);
        await reviewPage.click('#approve');
        await reviewPage.locator('#resultCode').waitFor();const key=await reviewPage.locator('#code').inputValue();
        assert.ok((await take(key)).isError);
        assert.deepEqual(JSON.parse((await read(key)).content[0].text),data);
        assert.ok((await read(key)).isError);
        console.log('AI-01',JSON.stringify(data));
      }finally{if(reviewer)await reviewer.close()}
    }
  }finally{await ui.close();site.close()}
  const before=await audit('fixture');
  assert.ok(before.issues.some(i=>i.code==='overflow'&&i.widths.includes(768)&&i.widths.includes(769)));
  const shot=await tool('get_screenshot',{id:before.id,width:768});assert.equal(shot.content[1].mimeType,'image/jpeg');assert.ok(shot.content[1].data.length>500);
  const el=await tool('inspect_viewport',{url:'fixture',width:768,selector:'.grid',accessibility:true,screenshot:true});
  assert.equal(el.data.viewport.width,768);assert.ok(el.data.element.rect.width>768);assert.ok(Array.isArray(el.data.accessibility.violations));assert.equal(el.content[1].type,'image');
  const safari=await tool('inspect_viewport',{url:'fixture',width:390,height:844,engine:'webkit',touch:true,dpr:2,accessibility:true});assert.equal(safari.data.engine,'webkit');assert.equal(safari.data.viewport.width,390);
  const after=await audit('clean');const diff=(await tool('compare_reports',{before:before.id,after:after.id})).data;
  assert.ok(diff.resolvedCount>0);assert.equal(diff.newCount,0);assert.ok(diff.comparedWidths.includes(768));
  const visual=await tool('visual_diff',{before:before.id,after:after.id,width:768});assert.ok(visual.data.changedPixels>0);assert.equal(visual.content[1].mimeType,'image/png');
  const same=await tool('visual_diff',{before:before.id,after:before.id,width:768});assert.equal(same.data.changedPixels,0);
  const journey=await tool('test_interaction',{url:'fixture',widths:[390,768],steps:[{action:'assert_visible',selector:'.grid'},{action:'scroll',y:300},{action:'assert_visible',selector:'.grid'}]});assert.ok(journey.data.viewports.every(v=>v.passed));
  const external=await client.callTool({name:'test_interaction',arguments:{url:'https://example.com',widths:[390],steps:[{action:'scroll'}]}});assert.equal(external.isError,true);
  const live=await tool('open_live_workspace',{url:origin+'/live-fixture.html',project:'Test',panes:[{preset:'iphone'}],open:false});assert.ok(live.data.dashboard.includes('/live.html?id='));
  const close=await fetch(origin+'/api/live/'+live.data.id+'/workspace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'})});assert.ok(close.ok);
  const board=(await tool('open_live_workspace',{url:'fixture',open:false})).data;
  assert.equal(board.panes.length,15);
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(board.dashboard);
    await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
    await sleep(600);
    const snapshot=await client.callTool({name:'get_live_state',arguments:{id:board.id}});
    const measured=snapshot.structuredContent.panes.find(p=>p.width===768);
    const issue=measured.issues.find(i=>i.code==='overflow');
    assert(issue.evidence.excess>0);
    await tool('reveal_live_finding',{id:board.id,findingId:issue.id});
    await page.waitForSelector('article.selected .mark:not([hidden])',{timeout:5000});
    await sleep(500);
    assert.equal((await tool('get_live_state',{id:board.id})).data.selected,issue.id);
  }finally{await browser.close()}
  const invalid=await client.callTool({name:'inspect_viewport',arguments:{url:'file:///etc/passwd',width:768}});assert.equal(invalid.isError,true);
 }finally{await client.close();p.kill('SIGTERM');await once(p,'exit').catch(()=>{});await rm(temp,{recursive:true,force:true})}
});

import {PNG} from 'pngjs';
for(const engine of [chromium,webkit])test('MCP-01 '+engine.name(),{timeout:60000},async ()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'share-'));
 const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53893',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});
 const client=new Client({name:'share-test',version:'1'});
 const browser=await engine.launch();
 try{
  for(let i=0;i<60&&!await fetch(origin).then(r=>r.ok).catch(()=>false);i++)await sleep(100);
  assert.equal(proc.exitCode,null);
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('mcp.mjs')],env:{...process.env,ZAMETNO_TEST_ORIGIN:origin}}));
  const call=(name,args)=>client.callTool({name,arguments:args});
  const board=JSON.parse((await call('open_live_workspace',{url:origin+'/SECRET?token=SECRET#SECRET',project:'SECRET',count:2,open:false})).content[0].text);
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/SECRET*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0}button{width:120px;height:20px;background:red}</style><main><button id="SECRET">SECRET</button><input value="SECRET"><canvas></canvas></main>`}));
  await page.goto(board.dashboard);
  await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===2);
  const frame=page.frameLocator('article iframe').first();
  await frame.locator('input').fill('SECRET-input');
  await sleep(600);
  const state=await call('get_live_state',{id:board.id});
  assert.ok(state.structuredContent.panes[0].issues.length);
  assert.equal(state.structuredContent.dashboard,board.dashboard);
  assert.ok(!JSON.stringify(state).includes('SECRET'),'sensitive state visible before consent');
  const read=()=>call('take_live_selection',{id:board.id});
  const denied=async()=>assert.equal((await read()).isError,true);
  await page.click('#inspect');
  const pin=()=>page.locator('article .probe').first().click({position:{x:10,y:6}});
  await pin();
  await page.click('#share');
  assert.ok(!(await page.innerText('#package')).includes('SECRET'));
  const preview=JSON.parse(await page.innerText('#review'));
  const images=await page.locator('#pictures canvas').evaluateAll(nodes=>nodes.map(c=>c.toDataURL().split(',')[1]));
  await denied();
  await page.click('#approve');
  const answer=await read();
  assert.ok(!answer.isError,answer.content[0].text);
  assert.ok(!JSON.stringify(answer).includes('SECRET'));
  const data=JSON.parse(answer.content[0].text);
  assert.deepEqual(data,preview);
  assert.equal(data.fragment.width,120);
  assert.equal(data.parents[0].width,360);
  assert.equal(data.styles.height,'20px');
  assert.deepEqual(data.affected.map(p=>p.width),[360,390]);
  assert.ok(data.steps.includes('input'));
  assert.equal(await frame.locator('button').evaluate((el,s)=>el.matches(s),data.selector),true);
  assert.equal(answer.content.length,3);
  for(const block of answer.content.slice(1)){
   const png=PNG.sync.read(Buffer.from(block.data,'base64'));
   const reviewed=PNG.sync.read(Buffer.from(images.shift(),'base64'));
   assert.ok(png.data.equals(reviewed.data),'preview pixels differ');
   const colors=new Set(new Uint32Array(png.data.buffer,png.data.byteOffset,png.data.length/4));
   assert.ok(colors.size>=2&&colors.size<=4);
  }
  await denied();
  for(const description of ['Первый дефект','Второй дефект']){
   await page.click('#queue');
   await page.fill('#defectNote',description);
   await page.click('#defectForm .primary');
   assert.equal(await page.locator('#basketDialog').evaluate(el=>el.open),false,'saving must not interrupt repeated capture');
   assert.equal(await page.locator('#defectDialog').evaluate(el=>el.hidden),true);
  }
  assert.equal(await page.locator('#defectCount').textContent(),'2');
  await page.click('#basket');
  assert.deepEqual(await page.locator('#basketItems .defect-row-description').allTextContents(),['Первый дефект','Второй дефект']);
  assert.ok(!(await page.innerText('#basketDialog')).includes('SECRET'));
  await denied(); // saving is not approval; raw mode cannot read the basket
  const reviewed=await page.locator('.defect-packet pre').allTextContents();
  await page.click('#approveDefects');
  const args=(await page.locator('#chatRequest').inputValue()).split('\n').slice(1).map(JSON.parse);
  assert.equal(args.length,2);assert.notEqual(args[0].defectId,args[1].defectId);
  await page.click('#basketDialog form button');
  // Simultaneous raw selection permission and a defect grant cannot substitute one another.
  await page.click('#share');await page.click('#approve');
  const wrong=await call('take_live_selection',{...args[0],code:'0'.repeat(32)});
  assert.equal(wrong.isError,true);
  for(const [index,description] of ['Первый дефект','Второй дефект'].entries()){
   const answer=await call('take_live_selection',args[index]);
   assert.ok(!answer.isError,answer.content[0].text);
   const item=JSON.parse(answer.content[0].text);
   assert.equal(item.description,description);
   assert.equal(item.defectId,args[index].defectId);
   assert.deepEqual(item,JSON.parse(reviewed[index]));
   assert.ok(!JSON.stringify(answer).includes('SECRET'));
   assert.equal(item.styles.backgroundColor,'rgb(255, 0, 0)');
   assert.equal(item.styles.disabled,false);
   await page.waitForFunction(count=>document.querySelector('#defectCount').textContent===String(count),1-index);
   assert.equal((await call('take_live_selection',args[index])).isError,true);
  }
  const raw=await read();assert.equal(raw.isError??false,false);
  assert.equal(JSON.parse(raw.content[0].text).description,undefined);
  await denied();
  await page.click('#basket');
  assert.equal(await page.locator('.defect-row-meta').filter({hasText:'Передан'}).count(),2);
  assert.equal(await page.locator('#approveDefects').isDisabled(),true);
  await page.locator('.defect-select input').first().check();
  await page.click('#approveDefects');
  const retry=JSON.parse((await page.locator('#chatRequest').inputValue()).split('\n')[1]);
  assert.equal(retry.defectId,args[0].defectId);assert.notEqual(retry.code,args[0].code);
  await page.click('#revokeDefects');
  await page.click('#basketDialog form button');
  await page.click('#inspect');
  await page.click('#inspect');await pin();
  await page.click('#share');
  await frame.locator('input').evaluate(el=>el.value='changed');
  await page.click('#approve');
  await page.waitForSelector('#approve:disabled');
  await denied();
  await page.keyboard.press('Escape');
  await pin();await pin();
  await page.click('#share');await page.click('#approve');
  await page.click('#share'); // revoke before consumption
  await denied();
  await page.click('#share');await page.click('#approve');
  await frame.locator('button').evaluate(el=>el.ownerDocument.defaultView.history.replaceState({},'','/SECRET?changed=1'));
  await denied();
  await pin();await pin();
  await page.click('#share');await page.click('#approve');
  await frame.locator('button').evaluate(el=>el.replaceWith(el.cloneNode(true)));
  await denied();
  await pin();
  await frame.locator('button').evaluate(el=>el.after(el.cloneNode(true)));
  await page.click('#share');
  assert.ok(await page.isDisabled('#approve'));
  await denied();
 }finally{
  await browser.close();await client.close();
  if(proc.exitCode===null){const exited=once(proc,'exit');proc.kill();await exited}
  await rm(temp,{recursive:true,force:true});
 }
});

for(const engine of [chromium,webkit])test('VERIFY-01 '+engine.name(),{timeout:60000},async ()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'share-'));
 const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53893',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});
 const client=new Client({name:'share-test',version:'1'});
 const browser=await engine.launch();
 try{
  for(let i=0;i<60&&!await fetch(origin).then(r=>r.ok).catch(()=>false);i++)await sleep(100);
  assert.equal(proc.exitCode,null);
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('mcp.mjs')],env:{...process.env,ZAMETNO_TEST_ORIGIN:origin}}));
  const call=(name,args)=>client.callTool({name,arguments:args});
  const board=JSON.parse((await call('open_live_workspace',{url:origin+'/SECRET?token=SECRET#SECRET',project:'SECRET',count:4,open:false})).content[0].text);
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const fixture=path.join(temp,'fixture.css');
  await writeFile(fixture,'');
  // Navigation can precede iframe load while an ordinary resource is pending.
  // Keep this synthetic resource slower than the former fixed 350 ms delay.
  await page.route('**/verify-delayed.svg',async route=>{
   await sleep(650);
   return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
  });
  await page.route('**/SECRET*',async route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0}button{width:120px;height:20px;vertical-align:top}${await readFile(fixture,'utf8')}</style><button id="SECRET">SECRET</button><button id="other" style="height:40px">B</button><img hidden src="/verify-delayed.svg">`}));
  await page.goto(board.dashboard);
  await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===4);
  const target=page.frameLocator('article iframe').nth(3).locator('#SECRET');
  const pin=async()=>{
   await page.click('#inspect');
   await page.locator('article .probe').nth(3).click({position:{x:10,y:6}});
  };
  const take=()=>call('take_live_selection',{id:board.id});
  await target.click();
  await pin();
  assert.equal(await page.locator('#verify').count(),1);
  await page.click('#verify');
  await page.waitForFunction(()=>!document.querySelector("#verify").disabled);
  await page.click('#share');
  const review=JSON.parse(await page.innerText('#review'));
  assert.equal((await take()).isError,true);
  await page.click('#approve');
  const original=await take();
  const evidence=JSON.parse(original.content[0].text);
  assert.deepEqual(evidence,review);
  assert.equal(evidence.profile.width,375);
  assert.deepEqual(evidence.steps,['click']);
  assert.deepEqual(evidence.affected.filter(r=>r.rules.includes('tap-target')).map(r=>r.width),[360,390,375]);
  assert.equal(evidence.fragment.height,20);
  assert.equal(evidence.styles.height,'20px');
  assert.equal(await target.evaluate((el,s)=>el.matches(s),evidence.selector),true);
  const height=evidence.screen[1].height;
  assert.equal(height,40);
  const patch=`${evidence.selector}{min-height:${height}px}`;
  console.log(engine.name(),JSON.stringify({evidence,patch}));
  assert.equal((await take()).isError,true);
  for(const [style,repeat,status] of [
   ['',true,'unresolved'],
   [patch,false,'unverified'],
   [patch,'other','unverified'],
   [patch+'@media(min-width:380px) and (max-width:400px){#other{height:18px!important}}',true,'regression'],
   [patch,true,'fixed']
  ]){
   await writeFile(fixture,style);
   await page.click('#inspect');
   // Capture each *new* iframe load before reload; old ready classes can still
   // be visible immediately after framenavigated. Then wait for the real board audit.
   await page.evaluate(()=>{
    window.__verifyLoaded=new WeakSet();
    for(const frame of document.querySelectorAll('article iframe')){
     frame.addEventListener('load',()=>window.__verifyLoaded.add(frame),{once:true});
    }
   });
   const frames=page.frames().filter(f=>f.parentFrame());
   await Promise.all([ ...frames.map(f=>page.waitForEvent('framenavigated',frame=>frame===f)),page.click('#reload') ]);
   await page.waitForFunction(()=>[...document.querySelectorAll('article iframe')].every(frame=>
    window.__verifyLoaded.has(frame)&&frame.closest('article').classList.contains('ready')&&
    frame.contentDocument?.readyState==='complete'&&frame.contentDocument.fonts.status==='loaded'),{},{timeout:10000});
   if(repeat==='other')await page.frameLocator('article iframe').nth(3).locator('#other').click();
   else if(repeat)await target.click();
   await pin();
   await page.click('#verify');
   await page.waitForFunction(()=>!document.querySelector("#verify").disabled);
   assert.equal(await page.getAttribute('#verdict','data-status'),status,await page.innerText('#verdict'));
   console.log(engine.name(),repeat,status);
   if(status==='regression'){
    await page.click('#share');
    const rows=JSON.parse(await page.innerText('#review')).verification.after;
    assert.deepEqual(rows.filter(r=>r.newRules.includes('tap-target')).map(r=>r.width),[390]);
    assert.equal(await page.frameLocator('article iframe').nth(1).locator('#other').evaluate(el=>el.offsetHeight),18);
    console.log(JSON.stringify(rows));
    await page.keyboard.press('Escape');
   }
   if(status==='fixed'){
    await page.click('#share');
    const preview=JSON.parse(await page.innerText('#review'));
    assert.equal(preview.verification.status,status);
    assert.equal(preview.verification.diagramsDiffer,true);
    assert.deepEqual(preview.verification.after.map(row=>row.box.height),[40,40,40,40]);
    assert.equal((await take()).isError,true);
    await page.click('#approve');
    const answer=await take();
    assert.ok(!JSON.stringify(answer).includes('SECRET'));
    assert.deepEqual(JSON.parse(answer.content[0].text),preview);
    assert.equal(answer.content.length,4);
    assert.deepEqual(answer.content[3],original.content[1]);
    assert.deepEqual(preview.verification.screenBefore.screen,evidence.screen);
    assert.deepEqual(preview.verification.before.map(r=>[r.width,r.box.height,r.rules]),evidence.affected.map(r=>[r.width,r.box.height,r.rules]));
    assert.ok(preview.verification.after.every(r=>!r.rules.length&&!r.newRules.length));
    console.log(JSON.stringify(preview.verification));
    assert.equal((await take()).isError,true);
    await page.click('#share');await page.click('#approve');
    await page.frameLocator('article iframe').nth(1).locator('#other').evaluate(el=>el.style.height='10px');
    assert.equal((await take()).isError,true);
    await target.evaluate(el=>el.after(el.cloneNode(true)));
    await page.click('#verify');
    assert.equal(await page.getAttribute('#verdict','data-status'),'unverified');
    assert.equal((await take()).isError,true);
   }
  }
 }finally{
  await browser.close();await client.close();
  if(proc.exitCode===null){const exited=once(proc,'exit');proc.kill();await exited}
  await rm(temp,{recursive:true,force:true});
 }
});
