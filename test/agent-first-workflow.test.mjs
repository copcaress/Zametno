import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {chromium,webkit} from 'playwright';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {discover,probe,summarizeBoard,projectSlug} from '../scripts/project-discovery.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function eventually(fn,{timeout=20000}={}){
 const until=Date.now()+timeout;
 do{const result=await fn();if(result)return result;await sleep(250);}while(Date.now()<until);
 throw Error('Timed out waiting for fixture state');
}
async function stop(proc){
 if(proc&&proc.exitCode===null&&proc.signalCode===null){
  const exit=once(proc,'exit');proc.kill();await exit;
 }
}
async function ephemeralPort(){
 const portSocket=createServer();
 portSocket.listen(0,'127.0.0.1');await once(portSocket,'listening');
 const port=portSocket.address().port;await new Promise(r=>portSocket.close(r));return port;
}

for(const engine of [chromium,webkit])test('agent-first workflow: actual local '+engine.name(),{timeout:150000},async t=>{
 const temp=await realpath(await mkdtemp(join(tmpdir(),'zametno-launch-')));
 const app=join(temp,'Демо приложение'),other=join(temp,'second-project');
 const css=join(app,'app.css');
 const env={...process.env,XDG_STATE_HOME:join(temp,'state'),ZAMETNO_REPORTS_DIR:join(temp,'reports')};
 delete env.ZAMETNO_TEST_ORIGIN;delete env.ZAMETNO_TEST_POLICIES;
 let fixture,server,browser,client;
 try{
  await mkdir(app,{recursive:true});await mkdir(other,{recursive:true});
  for(const name of [app,other]){
   await writeFile(join(name,'.git'),'gitdir: synthetic');
   await writeFile(join(name,'package.json'),JSON.stringify({name:'demo-app',packageManager:'npm@10.9.4',scripts:{dev:'node fixture.mjs'}}));
  }
  await writeFile(css,'button{width:120px;height:40px;vertical-align:top}@media(max-width:430px){button{height:20px}}');
  await writeFile(join(app,'fixture.mjs'),`
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const server=createServer(async(req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 if(req.url!=='/'){res.writeHead(404);res.end();return;}
 const css=await readFile(new URL('./app.css',import.meta.url),'utf8');
 res.setHeader('content-type','text/html');
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}'+css+'</style><button id="sample" type="button">Sample</button>');
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
`);
  const proposal=await discover({cwd:app,inspectListeners:false});
  assert.equal(proposal.status,'candidate');
  assert.deepEqual(proposal.applications[0].commands[0].argv,['npm','run','dev']);
  const otherApp=await discover({cwd:other,inspectListeners:false});
  assert.notEqual(proposal.project,otherApp.project);
  // Known disposable fixture: the test, not the discovery helper, explicitly
  // launches this reviewed local command; no package lifecycle or user app.
  fixture=spawn(process.execPath,['fixture.mjs'],{cwd:app,env,stdio:['ignore','pipe','inherit']});
  const [started]=await Promise.race([once(fixture.stdout,'data'),once(fixture,'exit')]);
  const url=String(started).trim();
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal((await probe(url)).ready,true);
  const discovered=await discover({cwd:app});
  assert.equal(discovered.project,proposal.project);
  if(process.platform==='darwin'&&discovered.listenerStatus==='checked'){
   assert(discovered.applications[0].running.some(p=>p.pid===fixture.pid&&p.url===url),'listener must belong to exact project process');
   const unrelated=await discover({cwd:other});
   assert(!unrelated.applications[0].running.some(p=>p.pid===fixture.pid));
  }else t.diagnostic('Native process list '+discovered.listenerStatus+'; no listener claim on this platform');
  const port=await ephemeralPort(),origin='http://127.0.0.1:'+port;
  server=spawn(process.execPath,[resolve('server.mjs')],{cwd:resolve('.'),env:{...env,PORT:String(port)},stdio:['ignore','pipe','inherit']});
  await eventually(async()=>server.exitCode===null&&(await fetch(origin+'/api/health').then(r=>r.ok).catch(()=>false)));
  client=new Client({name:'agent-first-acceptance',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('mcp.mjs')],env:{...env,ZAMETNO_TEST_ORIGIN:origin}}));
  const call=(name,args)=>client.callTool({name,arguments:args});
  const json=async(name,args)=>{
   const response=await call(name,args);assert(!response.isError,response.content[0]?.text);
   return response.structuredContent??JSON.parse(response.content[0].text);
  };
  const board=await json('open_live_workspace',{url,project:proposal.project,count:15,open:false});
  assert.match(board.id,/^[a-f0-9]{16}$/);
  assert.equal(board.panes.length,15);
  const unopened=await json('get_live_state',{id:board.id});
  assert.equal(summarizeBoard(unopened,board.id).status,'unconfirmed');
  assert.equal(unopened.dashboard,board.dashboard,'recover dashboard from status, not from main API');
  // No independently configured scenario policy; manual board must still open.
  const visible={op:'visible',target:'sample',timeoutMs:1000};
  const refused=await call('prepare_scenarios',{id:board.id,raw:JSON.stringify({version:1,project:proposal.project,origin:new URL(url).origin,scenarios:[{id:'sample',name:'Sample',prepare:null,initial:visible,steps:[visible],final:visible}]})});
  assert.equal(refused.isError,true);
  browser=await engine.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  await page.goto(unopened.dashboard);
  const snapshot=()=>json('get_live_state',{id:board.id});
  const allReady=async()=>{
   const state=await snapshot(),count=summarizeBoard(state,board.id);
   return count.ready===count.total&&count.total===15?state:null;
  };
  const before=await eventually(allReady);
  const known=summarizeBoard(before,board.id);
  assert.equal(known.ready,15);assert.equal(known.total,15);
  assert([360,375,390].every(w=>before.panes.find(p=>p.width===w)?.issues.some(i=>i.code==='tap-target')));
  assert(!before.panes.find(p=>p.width===1440).issues.some(i=>i.code==='tap-target'));
  const mobile=before.panes.find(p=>p.width===375),finding=mobile.issues.find(i=>i.code==='tap-target');
  await json('reveal_live_finding',{id:board.id,findingId:finding.id});
  await eventually(async()=>(await snapshot()).selected===finding.id);
  await page.click('#all');
  await page.click('#inspect');
  const pin=async()=>{
   await page.locator('article .probe').nth(mobile.id-1).click({position:{x:3,y:1}});
   await page.click('#verify');
   await page.waitForFunction(()=>!document.querySelector('#verify').disabled);
  };
  const target=page.frameLocator('article iframe').nth(mobile.id-1).locator('#sample');
  await pin();
  await page.click('#share');
  const take=()=>call('take_live_selection',{id:board.id});
  assert.equal((await take()).isError,true,'no grant before explicit consent');
  await page.click('#approve');
  const original=await take();assert(!original.isError,original.content[0]?.text);
  const evidence=JSON.parse(original.content[0].text);
  assert.equal(evidence.profile.width,mobile.width);assert.equal(evidence.fragment.height,20);
  assert.equal(await target.evaluate((el,selector)=>el.matches(selector),evidence.selector),true);
  assert.equal((await take()).isError,true,'consumed grant must not work twice');
  // Genuine fixture source edit, not an injected DOM or a fake fixture result.
  await writeFile(css,'button{width:120px;height:40px;vertical-align:top}');
  await page.click('#inspect');
  await page.evaluate(()=>{
   window.__verifyLoaded=new WeakSet();
   for(const frame of document.querySelectorAll('article iframe')){
    frame.addEventListener('load',()=>window.__verifyLoaded.add(frame),{once:true});
   }
  });
  const frames=page.frames().filter(f=>f.parentFrame());
  await Promise.all([...frames.map(f=>page.waitForEvent('framenavigated',{predicate:frame=>frame===f,timeout:20000})),page.click('#reload')]);
  await page.waitForFunction(()=>[...document.querySelectorAll('article iframe')].length===15&&
   [...document.querySelectorAll('article iframe')].every(frame=>
    window.__verifyLoaded.has(frame)&&frame.closest('article').classList.contains('ready')&&
    frame.contentDocument?.readyState==='complete'&&frame.contentDocument.fonts.status==='loaded'));
  await page.click('#inspect');await pin();
  assert.equal(await page.getAttribute('#verdict','data-status'),'fixed',await page.innerText('#verdict'));
  await page.click('#share');
  assert.equal((await take()).isError,true,'new comparison requires independent consent');
  await page.click('#approve');
  const verified=await take();assert(!verified.isError,verified.content[0]?.text);
  const result=JSON.parse(verified.content[0].text).verification;
  assert.equal(result.status,'fixed');
  assert([360,375,390].every(w=>result.after.some(p=>p.width===w&&p.box.height===40&&!p.rules.length&&!p.newRules.length)));
  assert.equal(result.after.length,15);
  t.diagnostic(engine.name()+': 15 ready; 360/375/390 px tap target 20 → 40 px; consent before and after');
  await page.click('#inspect');
  if(engine===chromium){
   // The ordinary UI stores one deletion. Reopen same project: saved layout wins.
   if(await page.locator('#close').isVisible())await page.click('#close');
   if(!await page.locator('#catalog').isVisible())await page.click('#sidebar');
   if(await page.locator('#all').isVisible())await page.click('#all');
   await page.click('[aria-label="Убрать 1366 × 768"]');
   await eventually(async()=>(await snapshot()).panes.length===14);
   await page.waitForSelector('#saved[data-state=saved]');
   const reopened=await json('open_live_workspace',{url,project:proposal.project,count:15,open:false});
   assert.equal(reopened.panes.length,14);
   const second=await json('open_live_workspace',{url,project:projectSlug('demo-app',other),count:15,open:false});
   assert.equal(second.panes.length,15,'layout cannot leak between distinct project folders sharing origin');
   const reopen=await browser.newPage();await reopen.goto(reopened.dashboard);
   await eventually(async()=>summarizeBoard(await json('get_live_state',{id:reopened.id}),reopened.id).ready===14);
   await reopen.close();
  }
  await page.close();
 }finally{
  await browser?.close().catch(()=>{});
  await client?.close().catch(()=>{});
  await stop(server);await stop(fixture);
  await rm(temp,{recursive:true,force:true});
 }
});
