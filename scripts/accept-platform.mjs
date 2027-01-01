// PLATFORM-02: isolated, real stdio + browser acceptance. Only synthetic loopback
// applications are used. No real client state or browser profile is accessed.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn,execFile} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {homedir,tmpdir,platform,arch,release,version as osVersion} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs,promisify} from 'node:util';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chromium,webkit} from 'playwright';
import {verifyBundle,binaryName} from './bundle-integrity.mjs';

const exec=promisify(execFile);
const checkout=fileURLToPath(new URL('../',import.meta.url));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hostBrowserPath=process.env.PLAYWRIGHT_BROWSERS_PATH;
// Use installed browser binaries, not the real user's browser profile. The
// executable path is computed before assigning the disposable HOME below.
const chromiumExe=chromium.executablePath();
const browserCache=path.resolve(chromiumExe.split(/[\\/]chromium-\d+[/\\]/)[0]);
const browserPath=hostBrowserPath==='0'?browserCache:hostBrowserPath?path.resolve(hostBrowserPath):browserCache;
const flags=parseArgs({options:{runtime:{type:'string',default:checkout},node:{type:'string',default:process.execPath},output:{type:'string'},bundle:{type:'string'},sha256:{type:'string'},'source-server':{type:'boolean',default:false}},strict:true});
const bundle=flags.values.bundle?path.resolve(flags.values.bundle):null;
assert.equal(Boolean(bundle),Boolean(flags.values.sha256),'--bundle and --sha256 must be supplied together');
if(bundle&&(flags.values['source-server']||process.argv.some(a=>/^--(?:runtime|node)(?:=|$)/.test(a))))throw Error('Use --bundle/--sha256 alone for package lifecycle acceptance');
const runtime=bundle?path.join(bundle,'app'):path.resolve(flags.values.runtime), node=bundle?path.join(bundle,binaryName):path.resolve(flags.values.node);
const pkg=JSON.parse(await readFile(path.join(runtime,'package.json'),'utf8'));
const report={schema:1,projectVersion:pkg.version,platform:platform(),arch:arch(),osRelease:release(),osVersion:osVersion(),hostNode:process.version,mode:bundle?'portable-bundle':flags.values['source-server']?'source-server':'portable-session',client:'MCP SDK stdio (not a desktop/AI client)',checks:[],engines:[{name:'chromium',status:'unverified'},{name:'webkit',status:'unverified'}]};
let sandbox, fixture, port, origin, child, started=false, env;
const bounded=async(fn,ms=30000)=>{let timer;try{return await Promise.race([fn(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Acceptance deadline exceeded')),ms);timer.unref?.()})])}finally{clearTimeout(timer)}};
async function check(name,fn){const t=Date.now();try{await fn();report.checks.push({name,status:'pass',ms:Date.now()-t})}catch(e){report.checks.push({name,status:'fail',ms:Date.now()-t,error:String(e?.message||e).replaceAll(sandbox||'__unset__','<fixture>').replaceAll(homedir(),'<home>').slice(0,800)});throw e}}
async function listen(handler,port=0){const s=createServer(handler);s.listen(port,'127.0.0.1');await once(s,'listening');return s}
async function closeServer(s){if(!s)return;const closed=once(s,'close');s.close();s.closeAllConnections?.();await closed}
async function freePort(){const s=await listen((_,res)=>res.end('fixture'));const value=s.address().port;await closeServer(s);return value}
const json=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(1500)});assert(r.ok,'HTTP '+r.status);return r.json()};
async function poll(fn,description,timeout=30000){const end=Date.now()+timeout;let last;while(Date.now()<end){try{const value=await fn();if(value)return value}catch(e){last=e}await sleep(250)}throw Error(description+(last?': '+last.message:''))}
async function run(args){const r=await exec(node,args,{cwd:runtime,env,timeout:60000,maxBuffer:1024*1024,windowsHide:true});return r.stdout.trim()}
const windowsRoot=process.env.SystemRoot||'C:\\Windows';
function restrictedWindowsEnvironment(){
 const isolated=Object.fromEntries(Object.entries(env).filter(([k])=>!['path','node_options','node_path','zametno_node'].includes(k.toLowerCase())));
 return {...isolated,PATH:path.join(windowsRoot,'System32')+';'+windowsRoot};
}
const session=async action=>{
 if(bundle&&platform()==='win32'&&(action==='start'||action==='stop')){
  // Execute the exact archive entry points, not a source launcher or host Node.
  // CWD is the extracted package; all shell arguments are fixed literals.
  const cmd=path.join(windowsRoot,'System32','cmd.exe');
  const args=['/d','/s','/c',action+'.cmd',...(action==='start'?['--no-open']:[]),'--json'];
  const r=await exec(cmd,args,{cwd:bundle,env:restrictedWindowsEnvironment(),timeout:60000,maxBuffer:1024*1024,windowsHide:true});
  return JSON.parse(r.stdout.trim());
 }
 return JSON.parse(await run([path.join(runtime,'scripts/session.mjs'),action,...(action==='start'?['--no-open']:[]),'--json']));
};
async function start(){
 if(flags.values['source-server']){
   child=spawn(node,[path.join(runtime,'server.mjs')],{cwd:runtime,env,stdio:'ignore',windowsHide:true});
   await once(child,'spawn');
 }else{
   started=true;const status=await session('start');assert.equal(status.state,'running');assert.equal(new URL(status.url).origin,origin);assert.equal(status.managed,true);
 }
 started=true;
 const info=await poll(()=>json(origin+'/api/health'),'Health not reachable');
 assert.equal(info.name,'zametno');assert.equal(info.version,pkg.version);assert.match(info.instance,/^[a-f0-9]{20}$/);
 return info;
}
async function stopped(){await poll(async()=>{try{await fetch(origin+'/api/health',{signal:AbortSignal.timeout(500)});return false}catch{return true}},'Server still listening',12000)}
async function stop(){
 if(flags.values['source-server']){
   if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');try{await bounded(()=>exited,6000)}catch{child.kill('SIGKILL');await bounded(()=>exited,6000)}}
 }else{const state=await session('stop');assert.equal(state.state,'stopped')}
 started=false;await stopped();
}
async function withClient(fn){
 const client=new Client({name:'zametno-platform-acceptance',version:'1.0.0'});
 const transport=new StdioClientTransport({command:node,args:[path.join(runtime,'mcp.mjs')],cwd:runtime,env:{...env,ZAMETNO_TEST_ORIGIN:origin},stderr:'pipe'});
 // Drain stderr, never print arbitrary child output in CI artifacts.
 transport.stderr?.resume();
 try{await bounded(()=>client.connect(transport));assert.equal(client.getServerVersion()?.name,'zametno');assert.equal(client.getServerVersion()?.version,pkg.version);return await fn(client)}finally{await bounded(()=>client.close(),10000)}
}
async function call(client,name,args){const reply=await client.callTool({name,arguments:args},undefined,{timeout:30000});assert.equal(reply.isError??false,false,`${name} failed: ${reply.content?.[0]?.text}`);return reply.structuredContent??JSON.parse(reply.content[0].text)}
async function board(client,app,expectedCount=15){
 const ws=await call(client,'open_live_workspace',{url:`http://127.0.0.1:${fixture.address().port}/${app}`,project:`Platform fixture ${app}`,count:expectedCount,open:false});
 assert.match(ws.id,/^[a-f0-9]{16}$/);assert.equal(ws.panes.length,expectedCount);assert.equal(ws.opened,false);assert.equal(ws.project,`Platform fixture ${app}`);assert.equal(new URL(ws.dashboard).hostname,'127.0.0.1');
 return ws;
}
async function closeBoard(ws){const r=await fetch(`${origin}/api/boards/${ws.id}/close`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'}),signal:AbortSignal.timeout(3000)});assert(r.ok);await poll(async()=>{try{await fetch(ws.dashboard,{signal:AbortSignal.timeout(500)});return false}catch{return true}},'Board listener still running',10000)}
async function ready(page,client,ws,count,app){
 await page.goto(ws.dashboard,{waitUntil:'domcontentloaded',timeout:20000});
 await page.waitForFunction(count=>document.querySelectorAll('article.ready').length===count,count,{timeout:35000});
 assert.equal(await page.title(),'Zametno');
 assert.equal(await page.locator('article iframe').count(),count);
 // Verify actual frame documents, not merely the planned count in MCP.
 assert.equal(await page.locator('article iframe').evaluateAll((frames,app)=>frames.filter(frame=>frame.contentDocument?.querySelector(`[data-fixture="${app}"]`)).length,app),count);
 const state=await poll(async()=>{const state=await call(client,'get_live_state',{id:ws.id});return state.connected&&state.panes.length===count&&state.panes.every(p=>p.state==='ready'&&p.measuredAt&&p.viewport?.width===p.width)?state:false},'Board readiness or measured viewport not reported',30000);
 return state;
}
try{
 sandbox=await realpath(await mkdtemp(path.join(tmpdir(),'zametno matrix тест ')));
 const dirs=Object.fromEntries(['home','state','data','appdata','localappdata','reports','session','tmp'].map(name=>[name,path.join(sandbox,name)]));
 await Promise.all(Object.values(dirs).map(d=>mkdir(d,{recursive:true})));
 port=await freePort();origin=`http://127.0.0.1:${port}`;
 env={...process.env,HOME:dirs.home,USERPROFILE:dirs.home,XDG_STATE_HOME:dirs.state,XDG_DATA_HOME:dirs.data,APPDATA:dirs.appdata,LOCALAPPDATA:dirs.localappdata,TMPDIR:dirs.tmp,TMP:dirs.tmp,TEMP:dirs.tmp,ZAMETNO_REPORTS_DIR:dirs.reports,ZAMETNO_SESSION_DIR:dirs.session,PLAYWRIGHT_BROWSERS_PATH:browserPath,PORT:String(port)};
 // Never inherit a scenario or test origin that could affect a real project.
 delete env.ZAMETNO_TEST_POLICIES;delete env.ZAMETNO_TEST_ORIGIN;delete env.ZAMETNO_MANAGED_TOKEN;
 fixture=await listen((req,res)=>{const a=req.url==='/a',b=req.url==='/b';if(!a&&!b){res.writeHead(404);res.end();return}res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0} .target{height:48px} ${a?'@media(max-width:480px){.target{width:600px}}':'.target{max-width:100%}'}</style><main data-fixture="${a?'a':'b'}"><div class="target">Fixture ${a?'A':'B'}</div></main>`)});
 if(bundle)await check('official package manifest and pinned runtime',async()=>{
   const metadata=await verifyBundle(bundle,flags.values.sha256);
   const pins=JSON.parse(await readFile(path.join(checkout,'scripts/node-runtime-pins.json'),'utf8'));
   const pinned=pins.archives[platform()+'-'+arch()];
   assert.equal(metadata.runtimeKind,'official');assert.equal(metadata.nodeVersion,pins.version);
   assert.deepEqual(metadata.runtimeArchive,{...pinned,source:pins.source});
   report.manifestSha256=flags.values.sha256;
   report.runtimeArchive=metadata.runtimeArchive;
   report.nativeEntryPoints=platform()==='win32'?['start.cmd','stop.cmd']:['bundled node','app/scripts/session.mjs'];
 });
 await check('runtime identity and standalone start',async()=>{report.runtimeNode=await run(['--version']);if(bundle)assert.equal(report.runtimeNode,'v'+JSON.parse(await readFile(path.join(bundle,'manifest.json'),'utf8')).nodeVersion);await start()});
 if(!flags.values['source-server'])await check('idempotent portable start and status',async()=>{const again=await session('start');assert.equal(again.state,'running');assert.equal(new URL(again.url).origin,origin);assert.equal(again.managed,true);const status=await session('status');assert.equal(status.state,'running');assert.equal(status.managed,true)});
 else report.checks.push({name:'portable session',status:'unverified',reason:'explicit --source-server baseline'});
 await check('real stdio MCP initialize, tools/list, reconnect',async()=>{let names;for(let i=0;i<2;i++)await withClient(async client=>{const listed=(await client.listTools()).tools.map(t=>t.name).sort();for(const key of ['open_live_workspace','get_live_state','inspect_viewport','take_live_selection','prepare_scenarios','run_scenario'])assert(listed.includes(key),`Missing ${key}`);if(names)assert.deepEqual(listed,names);names=listed});report.mcpToolCount=names.length});
 for(const engine of [chromium,webkit]){
  const row=report.engines.find(item=>item.name===engine.name());row.status='fail';
  await check(`${row.name}: 15 real live frames, measured defect, second-project isolation`,async()=>{
   let browser;
   try{
    browser=await engine.launch({headless:true,env});row.version=browser.version();
    const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
    await withClient(async client=>{
     // In package mode this browser is launched by the bundled MCP process
     // itself, exercising its Playwright dependencies rather than just the
     // acceptance harness's external browser.
     if(bundle){
      const inspected=await call(client,'inspect_viewport',{url:`http://127.0.0.1:${fixture.address().port}/a`,width:360,height:800,engine:row.name,selector:'.target'});
      assert.equal(inspected.engine,row.name);assert.equal(inspected.viewport.width,360);
      assert.equal(inspected.element.rect.width,600);assert(inspected.issues.some(f=>f.code==='overflow'));
      row.packagedViewportInspection='pass';
     }
     let a,b;
     try{
      a=await board(client,'a');const stateA=await ready(await ctx.newPage(),client,a,15,'a');assert(stateA.panes.some(p=>p.width<=480&&p.issues.some(f=>f.code==='overflow'&&f.evidence?.excess>0)),'Expected measured fixture overflow absent');
      b=await board(client,'b');assert.notEqual(a.id,b.id);assert.notEqual(new URL(a.dashboard).origin,new URL(b.dashboard).origin);const stateB=await ready(await ctx.newPage(),client,b,15,'b');assert(!stateB.panes.some(p=>p.issues.some(f=>f.code==='overflow')),'Unexpected overflow in clean project');
      const again=await call(client,'get_live_state',{id:a.id});assert(again.panes.some(p=>p.issues.some(f=>f.code==='overflow')),'Second project changed first project evidence');
     }finally{if(b)await closeBoard(b);if(a)await closeBoard(a)}
    });await ctx.close();row.status='pass';row.readyFramesPerProject=15;
   }finally{await browser?.close()}
  });
 }
 await check('stop, restart, stop and port release',async()=>{await stop();await start();await stop()});
 if(!flags.values['source-server'])await check('foreign listener is not stopped or replaced',async()=>{const other=await listen((_,res)=>res.end('unrelated fixture'),port);try{const status=await session('status').catch(()=>null);if(status)assert.equal(status.managed,false);await session('start').then(()=>{throw Error('Foreign listener replaced or accepted')},()=>{});await session('stop').catch(()=>{});assert.equal(await (await fetch(origin,{signal:AbortSignal.timeout(1500)})).text(),'unrelated fixture')}finally{await closeServer(other)}});
 if(bundle)await check('package remains unchanged after use',async()=>{await verifyBundle(bundle,flags.values.sha256)});
 report.status='pass';
}catch(e){report.status='fail';process.exitCode=1;console.error(String(e?.message||e).replaceAll(sandbox||'__unset__','<fixture>').replaceAll(homedir(),'<home>').slice(0,800))}
finally{
 const cleanup=async (name,fn)=>{try{await fn()}catch(e){report.status='fail';process.exitCode=1;report.checks.push({name,status:'fail',error:String(e?.message||e).replaceAll(sandbox||'__unset__','<fixture>').slice(0,500)})}};
 await cleanup('stop owned server',async()=>{if(started||child&&child.exitCode===null&&child.signalCode===null)await stop()});
 await cleanup('close fixture server',()=>closeServer(fixture));
 await cleanup('remove isolated files',async()=>{if(sandbox&&!started)await rm(sandbox,{recursive:true,force:true,maxRetries:3,retryDelay:200})});
 report.limitations=['Synthetic fixture; no real user project or real agent client registration','Headless Playwright browser engines are not native Safari or physical-device checks','Remote GUI browser access not exercised',...(bundle&&platform()==='win32'?['Windows portable archive only; not a native system installer or automatic client registration','Browser binaries are provisioned separately; no claim of offline headless browser setup']:[])];
 const result=JSON.stringify(report,null,2)+'\n';if(flags.values.output)await writeFile(path.resolve(flags.values.output),result);console.log(result.trim());
}
