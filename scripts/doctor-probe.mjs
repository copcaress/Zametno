import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chromium,webkit} from 'playwright';
import {instance,version} from '../identity.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[]; const add=(name,status,detail,action)=>checks.push({name,status,detail,...(action?{action}:{})});
async function freePort(){const server=net.createServer();await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});const p=server.address().port;await new Promise(r=>server.close(r));return p}
const temp=await mkdtemp(join(tmpdir(),'zametno-doctor-'));
let child,client,board,origin,activeBrowser;
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{
  // Cancel only the isolated resources owned by this diagnostic process.
  if(child?.pid&&child.exitCode===null)child.kill('SIGTERM');
  void activeBrowser?.close().catch(()=>{});void client?.close().catch(()=>{});
  setTimeout(()=>process.exit(1),2000).unref();
});
try{
  const port=await freePort();origin=`http://127.0.0.1:${port}`;
  child=spawn(process.execPath,[join(root,'server.mjs')],{cwd:temp,env:{...process.env,PORT:String(port),ZAMETNO_REPORTS_DIR:join(temp,'reports'),ZAMETNO_SESSION_DIR:join(temp,'session'),ZAMETNO_TEST_POLICIES:''},stdio:['ignore','ignore','pipe']});
  let errors='',spawnError;child.stderr.on('data',x=>{errors=(errors+String(x)).slice(-600)});child.once('error',e=>spawnError=e);
  let health;
  for(let i=0;i<80;i++){
    if(spawnError||child.exitCode!==null)break;
    health=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.json()).catch(()=>null);
    if(health?.name==='zametno'&&health.version===version&&health.instance===instance)break;await sleep(100);
  }
  if(health?.instance!==instance)throw Error(`Isolated server did not start${spawnError?`: ${spawnError.message}`:errors?`: ${errors}`:''}`);
  add('server','ok','Isolated loopback server and exact version/instance identity verified');
  const index=process.argv.indexOf('--registration');
  const spec=index>=0?JSON.parse(await readFile(process.argv[index+1],'utf8')).mcpServers.zametno:{command:process.execPath,args:[join(root,'mcp.mjs')]};
  if(!spec?.command||!Array.isArray(spec.args))throw Error('Missing stdio MCP configuration');
  const transport=new StdioClientTransport({command:spec.command,args:spec.args,cwd:temp,env:{...process.env,ZAMETNO_TEST_ORIGIN:origin},stderr:'pipe'});
  let stdErr='';const received=transport.stderr;received?.on('data',x=>{stdErr=(stdErr+String(x)).slice(-500)});
  client=new Client({name:'zametno-doctor',version});await client.connect(transport,{timeout:10000});
  const tools=await client.listTools(undefined,{timeout:10000});
  if(client.getServerVersion()?.name!=='zametno'||client.getServerVersion()?.version!==version||!tools.tools.some(t=>t.name==='open_live_workspace'))throw Error(`MCP identity/tools mismatch${stdErr?`: ${stdErr}`:''}`);
  add('mcp','ok',`stdio initialize and tools/list succeeded (${tools.tools.length} tools)`);
  const result=await client.callTool({name:'open_live_workspace',arguments:{url:origin+'/live-fixture.html',open:false}},undefined,{timeout:10000});
  if(result.isError)throw Error('Unable to open the isolated live workspace');
  board=JSON.parse(result.content[0].text);
  const dashboard=new URL(board.dashboard);
  if(board.panes?.length!==15||dashboard.protocol!=='http:'||dashboard.hostname!=='127.0.0.1'||!dashboard.pathname.startsWith('/__zametno/')||dashboard.username||dashboard.password)throw Error('Live workspace did not return 15 configured loopback panels');
  add('live-board','ok','15 live panels configured from a disposable fixture');
  for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
    let browser;
    try{browser=await engine.launch({headless:true,timeout:10000});activeBrowser=browser}catch(e){add(name,'warning','Browser engine not available to the installed runtime',`After approval, run the installed Node with runtime/node_modules/playwright/cli.js install ${name}; the regular live board remains available.`);continue}
    try{
      const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(board.dashboard,{timeout:10000});
      await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15,undefined,{timeout:15000});
      add(name,'ok','15 actual iframe panels reached ready state');
    }catch(e){add(name,'error',String(e.message).slice(0,400),'Inspect the isolated live board and browser runtime; do not claim readiness until verified.');}
    finally{await browser.close().catch(()=>{});activeBrowser=null}
  }
}catch(e){add('probe','error',String(e.message).slice(0,500),'Check runtime, loopback and stdio MCP registration; retry doctor after fixing.');}
finally{
  if(board?.id&&origin)await fetch(`${origin}/api/boards/${board.id}/close`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'}),signal:AbortSignal.timeout(1500)}).catch(()=>{});
  if(client)await client.close().catch(()=>{});
  if(child&&child.exitCode===null&&child.pid){const exited=once(child,'exit').catch(()=>{});child.kill('SIGTERM');await Promise.race([exited,sleep(3000)]);if(child.exitCode===null)child.kill('SIGKILL');await Promise.race([exited,sleep(1000)])}
  await rm(temp,{recursive:true,force:true});
}
console.log(JSON.stringify({checks}));
