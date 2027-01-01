import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const visible=target=>({op:'visible',target,timeoutMs:1500});
const open=target=>({op:'open',target,timeoutMs:1200});
for(const engine of [chromium,webkit])test('scenario MCP '+engine.name(),{timeout:120000},async t=>{
 const temp=await mkdtemp(path.join(tmpdir(),'agent-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const css=path.join(temp,'app.css');
 await writeFile(css,'#result{height:20px}');
 let writes=0,variant='A';
 async function serve(html){
  const site=createServer(async(req,res)=>{
   if(req.method!=='GET'||!['/','/favicon.ico'].includes(req.url))writes++;
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><style>body{margin:0}button{vertical-align:top;width:120px;height:40px}'+await readFile(css,'utf8')+'</style>'+html());
  });
  site.listen(0,'127.0.0.1');await once(site,'listening');
  t.after(()=>site.close());
  return 'http://127.0.0.1:'+site.address().port;
 }
 const a=await serve(()=>`<main><button type="button" data-lab-fixture="sample" onclick="this.parentNode.hidden=true;detailsPane.hidden=false">Demo</button></main>
 <section id="detailsPane" hidden><form data-lab-key="details" method="post"><input value="${variant}"><input id="seats" type="number" value="2"><button>Submit</button></form>
 <button type="button" data-lab-key="next" onclick="detailsPane.hidden=true;optionsPane.hidden=false;document.querySelector('input').value='done';document.querySelector('input').setAttribute('value','done')">Next</button></section>
 <section id="optionsPane" hidden><button type="button" data-lab-key="review" onclick="optionsPane.hidden=true;total.textContent=seats.value;summaryPane.hidden=false">Review</button></section>
 <section hidden id="summaryPane" data-lab-key="summary"><button type="button" id="result" onclick="summaryPane.hidden=true;detailsPane.hidden=false">Edit</button>
 <h1>Summary</h1><p>Seats: <output id="total"></output></p></section>`);
 const b=await serve(()=>`<button type="button" data-lab-fixture="limited" onclick="this.hidden=true;window.access={remaining:0};locked.hidden=false">Guest</button>
 <button type="button" hidden id="locked" data-lab-key="locked" onclick="this.hidden=true;if(window.access.remaining===0)paywall.hidden=false;else book.hidden=false">Read</button>
 <article id="book" hidden>Sample chapter</article>
 <section hidden id="paywall" data-lab-key="plans"><button type="button" id="result" onclick="paywall.hidden=true;locked.hidden=false">Close</button>
 <h1>Reading limit reached</h1><p>Upgrade to continue reading</p><ul><li>Monthly</li><li>Annual</li></ul></section>`);
 const policies=[
  {version:1,project:'wizard',origin:a,fixtures:['sample'],open:['next','review'],visible:['details','review','summary']},
  {version:1,project:'library',origin:b,fixtures:['limited'],open:['locked'],visible:['locked','plans']}
 ];
 const reserve=createServer();
 reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
 const PORT=String(reserve.address().port);
 await new Promise(resolve=>reserve.close(resolve));
 const origin='http://127.0.0.1:'+PORT;
 const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT,ZAMETNO_REPORTS_DIR:temp,ZAMETNO_TEST_POLICIES:JSON.stringify(policies)}});
 t.after(async()=>{if(proc.exitCode===null){proc.kill();await once(proc,'exit')}});
 const [startup]=await Promise.race([once(proc.stdout,'data'),once(proc,'exit')]);
 assert.equal(String(startup).trim(),'Zametno: '+origin);
 assert.equal(proc.exitCode,null);
 const client=new Client({name:'scenario-test',version:'1'});
 await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('mcp.mjs')],env:{...process.env,ZAMETNO_TEST_ORIGIN:origin}}));
 t.after(()=>client.close());
 const browser=await engine.launch();t.after(()=>browser.close());
 async function call(name,args,deny=false){
  const r=await client.callTool({name,arguments:args});
  assert.equal(!!r.isError,deny,name+' '+(r.isError?r.content[0].text:'unexpected success'));
  if(!deny)return JSON.parse(r.content[0].text);
 }
 let other;
 for(const [i,{project,origin:url}] of policies.entries()){
  const {id,dashboard}=await call('open_live_workspace',{project,url,open:false});
  const scenario=i?'plans':'summary';
  const item={id:scenario,name:scenario,prepare:i?'limited':'sample',initial:visible(i?'locked':'details'),
    steps:i?[open('locked')]:[open('next'),visible('review'),open('review')],final:visible(scenario)};
  const raw=JSON.stringify({version:1,project,origin:url,scenarios:[item]});
  const prepare=async (raw,deny)=>call('prepare_scenarios',{id,raw},deny);
  await prepare(other||raw.replace('wizard','library'),true);
  await prepare(raw.replace('"open"','"fetch"'),true);
  const {revision}=await prepare(raw);other=raw;
  await prepare(raw,true);
  const page=await browser.newPage({reducedMotion:'reduce'});page.setDefaultTimeout(9000);
  page.on('pageerror',err=>console.log(err.message));
  await page.goto(dashboard);
  const ready=()=>page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
  await ready();
  const run=(code,deny=false,extra={})=>call('run_scenario',{id,revision,scenario,code,...extra},deny);
  const review=async()=>{
   if(!await page.locator('#scenarios').evaluate(e=>e.open))await page.click('#scenarios summary');
   await page.click('#scenarios button[value="'+scenario+'"]');
   const preview=JSON.parse(await page.innerText('#scenarioReview pre'));
   assert.equal(preview.panels.length,15);assert.equal(preview.revision,revision);
   assert.deepEqual(preview.scenarios,[item]);
   await page.click('#scenarioReview button:first-of-type');
   return (await page.innerText('#scenarioReview output')).match(/[a-f0-9]{32}$/)?.[0];
  };
  await run('0'.repeat(32),true);
  const revoked=await review();await page.keyboard.press('Escape');await run(revoked,true);
  await run(revoked,true,{revision:'0'.repeat(64)});
  if(!i){
   const expired=await review();
   await page.evaluate(()=>{const now=performance.now.bind(performance);performance.now=()=>now()+121000});
   await run(expired,true);
   await page.evaluate(()=>{delete performance.now});
   const stale=await review();
   await page.frames()[1].evaluate(()=>location.reload());
   await run(stale,true);await ready();
   const changed=await review();
   const slider=page.locator('[role=slider][aria-valuenow="360"]').first();
   await slider.dispatchEvent('keydown',{key:'ArrowRight'});
   await run(changed,true);
   await page.locator('[role=slider][aria-valuenow="361"]').first().dispatchEvent('keydown',{key:'ArrowLeft'});
   const tampered=await review();
   await page.evaluate(()=>document.querySelector('#scenarioReview pre').textContent='changed');
   await run(tampered,true);
   assert.equal(await page.locator('article iframe').first().contentFrame().locator('#result').isVisible(),false);
   console.log('denied expiry, document, resize, preview tampering');
  }
  const execute=async()=>{
   const code=await review();assert.ok(code);
   const races=await Promise.all([0,1].map(()=>client.callTool({name:'run_scenario',arguments:{id,revision,scenario,code}})));
   assert.equal(races.filter(r=>!r.isError).length,1);
   await page.waitForFunction(()=>document.querySelector('#scenarioStatus').textContent.includes('15/15'));
   await ready();
   const status=await call('scenario_status',{id,revision});
   assert.equal(status.panes.filter(p=>p.state==='verified'&&p.reason==='observed').length,15);
   const screens=await Promise.all(page.frames().slice(1).map(frame=>frame.locator('body').innerText()));
   assert.equal(screens.filter(text=>i?text.includes('Upgrade to continue reading')&&!text.includes('Sample chapter'):text.includes('Seats: 2')).length,15);
   await run(code,true);
   console.log(project,'15/15');
  };
  await execute();
  const take=deny=>call('take_live_selection',{id},deny);
  async function measure(){
   await page.click('#inspect');
   await page.locator('article .probe').nth(3).click({position:{x:3,y:1}});
   await page.click('#verify');
   await page.waitForFunction(()=>!document.querySelector('#verify').disabled);
  }
  async function share(){
   await page.click('#share');await page.click('#approve');
   const data=await take();
   assert.equal(data.scenario.id,scenario);
   assert.equal(data.scenario.initial,item.initial.target);
   assert.equal(data.scenario.version,revision);assert.equal(data.scenario.observed,scenario);
   assert.equal(data.scenario.widths.length,15);
   await page.click('#inspect');
   return data;
  }
  await measure();await take(true);
  const initial=await share();assert.equal(initial.profile.width,375);assert.equal(initial.fragment.height,20);assert.ok(initial.affected.some(r=>r.rules.includes("tap-target")));
  await writeFile(css,'#result{height:40px}');
  if(!i){
   variant='B';await execute();await measure();
   assert.equal(await page.getAttribute('#verdict','data-status'),'unverified');
   await page.click('#inspect');variant='A';
  }
  await execute();await measure();
  assert.equal(await page.getAttribute('#verdict','data-status'),'fixed');
  const {verification}=await share();
  assert.equal(verification.status,'fixed');
  assert.equal(verification.after.filter(r=>r.box.height===40).length,15);
  assert.ok([360,375,390].every(width=>verification.after.some(r=>r.width===width)));
  console.log(project,'fixed',verification.after.map(r=>r.width));
  await page.frames()[1].evaluate(key=>document.querySelector('[data-lab-key="'+key+'"]').hidden=true,scenario);
  const lost=await call('scenario_status',{id,revision});
  assert.equal(lost.panes.filter(p=>p.reason==='changed'&&p.state==='skipped').length,1);
  await page.close();await writeFile(css,'#result{height:20px}');
 }
 assert.equal(writes,0);
});
