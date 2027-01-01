import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,cp,symlink,realpath,readdir,mkdir,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {browserCommands} from '../scripts/open-browser.mjs';
import {reportsDirectory} from '../scripts/state-paths.mjs';

const exec=promisify(execFile);
const cwd=dirname(dirname(fileURLToPath(import.meta.url)));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function listen(handler){
 const server=createServer(handler);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 return {server,port:server.address().port};
}
async function freePort(){
 const {server,port}=await listen(()=>{});
 await new Promise(resolve=>server.close(resolve));return port;
}
async function environment(port){
 const temp=await mkdtemp(join(tmpdir(),'zametno-session-'));
 return {temp,env:{...process.env,PORT:String(port),ZAMETNO_SESSION_DIR:join(temp,'session'),ZAMETNO_REPORTS_DIR:join(temp,'reports'),XDG_STATE_HOME:join(temp,'xdg'),ZAMETNO_NODE:process.execPath},url:'http://127.0.0.1:'+port+'/'};
}
async function call(root,env,action,...args){
 try{
  const {stdout}=await exec(process.execPath,[join(root,'scripts/session.mjs'),action,'--json',...args],{env,cwd:root,timeout:30000});
  return {code:0,...JSON.parse(stdout)};
 }catch(e){if(typeof e.stdout==='string'&&e.stdout.trim())return {code:e.code,...JSON.parse(e.stdout)};throw e}
}
async function wrapper(root,env,action,...args){
 const launcher=process.platform==='darwin'?(action==='start'?'Запустить.command':'Остановить.command'):action+'.sh';
 // Native Windows matrix invokes the real batch entrypoint from the
 // relocated app directory. Only fixed test commands/flags are passed.
 const command=process.platform==='win32'?join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe'):join(root,launcher);
 const flags=process.platform==='win32'?['/d','/s','/c',action+'.cmd','--json',...args]:['--json',...args];
 const {stdout}=await exec(command,flags,{env,cwd:root,timeout:30000});
 return JSON.parse(stdout);
}
async function cleanup(root,f){
 await call(root,f.env,'stop').catch(()=>{});
 await rm(f.temp,{recursive:true,force:true});
}
async function relocate(temp){
 const root=join(temp,'Пример приложения с пробелами');await mkdir(root);
 for(const entry of await readdir(cwd,{withFileTypes:true})){
  if((entry.isFile()&&/\.(?:mjs|json|command|sh|cmd)$/.test(entry.name))||['public','scripts'].includes(entry.name))
   await cp(join(cwd,entry.name),join(root,entry.name),{recursive:true});
 }
 await symlink(await realpath(join(cwd,'node_modules')),join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
 return root;
}
async function waitHttp(url){
 for(let i=0;i<60;i++){
  if(await fetch(url+'api/health',{signal:AbortSignal.timeout(600)}).then(r=>r.ok).catch(()=>false))return;
  await delay(120);
 }
 throw Error('Fixture server unavailable');
}
test('portable wrapper starts a detached loopback server from a path with spaces and Cyrillic; repeat, stop, restart and report persistence',{timeout:90000},async()=>{
 const f=await environment(await freePort()),root=await relocate(f.temp);
 try{
  const stopped=await call(root,f.env,'status');assert.equal(stopped.state,'stopped');assert.equal(stopped.code,1);
  const reportId='1234567890abcdef';
  delete f.env.ZAMETNO_REPORTS_DIR;
  const reports=join(f.env.ZAMETNO_SESSION_DIR,'reports');
  await mkdir(join(reports,reportId),{recursive:true});
  await writeFile(join(reports,reportId,'report.json'),JSON.stringify({id:reportId,status:'done',results:[{width:390,issues:[]}]}));
  const first=await wrapper(root,f.env,'start','--no-open');
  assert.equal(first.state,'running');assert.equal(first.managed,true);assert.equal(first.browserOpened,false);
  // The launcher process has exited but the service stays responsive.
  const health=await fetch(f.url+'api/health').then(r=>r.json());
  assert.equal(health.instance,first.instance);
  assert.equal(health.name,'zametno');
  assert.equal((await fetch(f.url+'api/current').then(r=>r.json())).id,reportId);
  assert.deepEqual(Object.keys(health).sort(),['instance','name','version']);
  const statePath=join(f.env.ZAMETNO_SESSION_DIR,first.instance,f.env.PORT,'session.json');
  const record=JSON.parse(await readFile(statePath,'utf8'));
  assert.match(record.token,/^[a-f0-9]{64}$/);
  if(process.platform==='win32'){const {assertWindowsPrivatePath}=await import('../scripts/windows-private-state.mjs');await assertWindowsPrivatePath(statePath)}
 else assert.equal((await stat(statePath)).mode&0o077,0);
  assert.ok(!JSON.stringify(first).includes(record.token));
  const headers={authorization:'Bearer '+record.token};
  assert.equal((await fetch(f.url+'api/session-control',{method:'POST'})).status,403);
  assert.equal((await fetch(f.url+'api/session-control',{method:'POST',headers:{authorization:'Bearer '+'0'.repeat(64)}})).status,403);
  assert.equal((await fetch(f.url+'api/session-control',{method:'POST',headers:{...headers,origin:f.url.slice(0,-1)}})).status,403);
  assert.equal((await fetch(f.url+'api/session-control',{method:'POST',headers:{...headers,'sec-fetch-site':'same-origin'}})).status,403);
  assert.equal((await call(root,f.env,'status')).managed,true);
  const again=await wrapper(root,f.env,'start','--no-open');assert.equal(again.instance,first.instance);assert.equal(again.managed,true);
  const halt=await wrapper(root,f.env,'stop');assert.equal(halt.state,'stopped');
  assert.equal((await call(root,f.env,'stop')).code,0);
  assert.equal((await call(root,f.env,'status')).state,'stopped');
  const restarted=await wrapper(root,f.env,'start','--no-open');assert.equal(restarted.managed,true);
  assert.equal((await fetch(f.url+'api/current').then(r=>r.json())).id,reportId);
  assert.equal((await fetch(f.url+'api/run/'+reportId).then(r=>r.json())).results[0].width,390);
  await assert.rejects(stat(join(root,'reports')),e=>e.code==='ENOENT');
  await assert.rejects(stat(join(root,'.session')),e=>e.code==='ENOENT');
  // A stale local ownership record cannot terminate a replacement listener.
  assert.equal((await call(root,f.env,'stop')).state,'stopped');
  const requests=[];
  const foreign=createServer((req,res)=>{requests.push({path:req.url,auth:req.headers.authorization});res.end(JSON.stringify({name:'zametno',version:'older',instance:'other'}))});
  foreign.listen(Number(f.env.PORT),'127.0.0.1');await once(foreign,'listening');
  try{
   assert.equal((await call(root,f.env,'stop')).state,'occupied');
   assert.ok(requests.length&&requests.every(r=>r.path==='/api/health'&&!r.auth));
  }finally{await new Promise(resolve=>foreign.close(resolve))}

 }finally{await cleanup(root,f)}
});
test('parallel cold launches converge to the same owned serving instance',{timeout:60000},async()=>{
 const f=await environment(await freePort());
 try{
  const outcomes=await Promise.all([call(cwd,f.env,'start','--no-open'),call(cwd,f.env,'start','--no-open')]);
  assert.ok(outcomes.every(x=>x.state==='running'&&x.managed===true),JSON.stringify(outcomes));
  assert.equal(outcomes[0].instance,outcomes[1].instance);
  assert.equal((await call(cwd,f.env,'stop')).state,'stopped');
 }finally{await cleanup(cwd,f)}
});
test('foreign occupied listener is never asked to stop or replaced',{timeout:20000},async()=>{
 const paths=[];
 const {server,port}=await listen((req,res)=>{paths.push(req.url);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({name:'zametno',version:'older',instance:'other'}))});
 const f=await environment(port);
 try{
  for(const action of ['start','status','stop']){
   const result=await call(cwd,f.env,action,...(action==='start'?['--no-open']:[]));
   assert.equal(result.state,'occupied');assert.equal(result.managed,false);assert.equal(result.code,1);
   assert.equal(result.otherVersion,'older');
  }
  assert.ok(paths.length>=3&&paths.every(p=>p==='/api/health'));
  assert.equal((await fetch(f.url+'api/health')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));await rm(f.temp,{recursive:true,force:true})}
});
test('manual matching server remains unmanaged and cannot be stopped through the launcher',{timeout:25000},async()=>{
 const f=await environment(await freePort());
 const parent=spawn(process.execPath,[join(cwd,'server.mjs')],{cwd,env:{...f.env,ZAMETNO_MANAGED_TOKEN:''},stdio:'ignore'});
 try{
  await waitHttp(f.url);
  assert.equal((await call(cwd,f.env,'start','--no-open')).managed,false);
  const result=await call(cwd,f.env,'stop');assert.equal(result.code,1);assert.equal(result.state,'occupied');assert.equal(result.managed,false);
  assert.equal((await fetch(f.url+'api/session-control',{method:'POST',headers:{authorization:'Bearer '+'0'.repeat(64)}})).status,403);
  assert.equal((await fetch(f.url+'api/health')).status,200);
 }finally{if(parent.exitCode===null&&parent.signalCode===null){parent.kill('SIGTERM');await once(parent,'exit')}await rm(f.temp,{recursive:true,force:true})}
});
test('invalid PORT and unsupported browser URLs fail without opening or starting anything',async()=>{
 for(const PORT of ['0','65536','0xD000','-1','abc']){
  const result=await call(cwd,{...process.env,PORT},'start','--no-open');
  assert.equal(result.code,1);assert.equal(result.state,'unavailable');
 }
 const url='http://127.0.0.1:53780/';
 assert.deepEqual(browserCommands(url,'darwin'),[['/usr/bin/open',[url]]]);
 assert.deepEqual(browserCommands(url,'win32',{SystemRoot:'C:\\Windows'}),[['C:\\Windows\\System32\\rundll32.exe',['C:\\Windows\\System32\\url.dll,FileProtocolHandler',url]]]);
 assert.deepEqual(browserCommands(url,'linux'),[['/usr/bin/xdg-open',[url]],['/usr/bin/gio',['open',url]]]);
 for(const value of ['file:///tmp/x','https://127.0.0.1/','http://user:pass@127.0.0.1:53780/','http://example.test/'])assert.throws(()=>browserCommands(value));
});

test('real stdio MCP invocation starts its portable service on an isolated configured port',{timeout:45000},async()=>{
 const f=await environment(await freePort());
 const env={...f.env,ZAMETNO_PORT:f.env.PORT};
 delete env.ZAMETNO_TEST_ORIGIN;
 const client=new Client({name:'portable-mcp-fixture',version:'1'});
 const transport=new StdioClientTransport({command:process.execPath,args:[join(cwd,'mcp.mjs')],cwd,env,stderr:'pipe'});
 try{
  assert.equal((await call(cwd,f.env,'status')).state,'stopped');
  await client.connect(transport);
  assert.equal(client.getServerVersion().name,'zametno');
  assert.ok((await client.listTools()).tools.some(t=>t.name==='open_live_workspace'));
  const r=await client.callTool({name:'open_live_workspace',arguments:{url:f.url+'live-fixture.html',open:false}},undefined,{timeout:35000});
  assert.equal(r.isError??false,false,r.content?.[0]?.text);
  const ws=JSON.parse(r.content[0].text);
  assert.equal(ws.panes.length,15);assert.equal(ws.opened,false);
  assert.equal((await call(cwd,f.env,'status')).managed,true);
  assert.ok((await fetch(ws.dashboard)).ok);
  assert.ok((await fetch(f.url+'api/boards/'+ws.id+'/close',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'})})).ok);
  await client.close();
  assert.equal((await call(cwd,f.env,'status')).managed,true);
 }finally{await client.close().catch(()=>{});await cleanup(cwd,f)}
});
test('existing source reports are preserved and explicit isolated report root wins',async()=>{
 const f=await environment(await freePort());
 try{
  const source=join(f.temp,'source');await mkdir(join(source,'reports'),{recursive:true});
  assert.equal(reportsDirectory(source,f.env),f.env.ZAMETNO_REPORTS_DIR);
  delete f.env.ZAMETNO_REPORTS_DIR;
  assert.equal(reportsDirectory(source,f.env),join(source,'reports'));
 }finally{await rm(f.temp,{recursive:true,force:true})}
});
