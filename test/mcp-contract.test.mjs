import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {copyFile,mkdtemp,mkdir,readFile,rm,symlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {LATEST_PROTOCOL_VERSION} from '@modelcontextprotocol/sdk/types.js';
import {instance,version} from '../identity.mjs';
import {planClient,registerClient,unregisterClient} from '../scripts/client-registration.mjs';
const root=resolve('.');
const expected=['audit_status','compare_reports','get_live_state','get_screenshot','inspect_viewport','open_live_workspace','prepare_scenarios','reveal_live_finding','run_scenario','scenario_status','start_responsive_audit','take_live_selection','take_signal_review','take_visual_review','test_interaction','visual_diff'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const json=(res,x)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(x));};
async function listen(handler){const s=createServer(handler);s.listen(0,'127.0.0.1');await once(s,'listening');return s;}
const origin=s=>'http://127.0.0.1:'+s.address().port;
async function stopChild(p){if(p.exitCode===null&&p.signalCode===null){const exited=once(p,'exit');p.kill();await exited;}}

// Raw protocol negotiation checks stdout as NDJSON, independently of SDK client
// parsing. Stdio protocol traffic must remain readable by non-Codex hosts.
test('stdio accepts current and older protocol negotiation, stdout contains only JSON-RPC messages', {timeout:20_000},async()=>{
  for(const requested of [LATEST_PROTOCOL_VERSION,'2024-11-05']){
    const p=spawn(process.execPath,[join(root,'mcp.mjs')],{cwd:root,stdio:['pipe','pipe','pipe']});
    const lines=createInterface({input:p.stdout,crlfDelay:Infinity});const messages=lines[Symbol.asyncIterator]();
    p.stderr.resume();
    async function send(msg){p.stdin.write(JSON.stringify(msg)+'\n');}
    async function next(){const {value,done}=await messages.next();assert.equal(done,false);const obj=JSON.parse(value);assert.equal(obj.jsonrpc,'2.0');return obj;}
    try{
      await send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:requested,capabilities:{},clientInfo:{name:'raw-host',version:'1'}}});
      const init=await next();assert.equal(init.id,1);assert.equal(init.result.protocolVersion,requested);assert.deepEqual(init.result.serverInfo,{name:'zametno',version});assert.match(init.result.instructions,/user-provided one-use code/);
      await send({jsonrpc:'2.0',method:'notifications/initialized'});
      await send({jsonrpc:'2.0',id:2,method:'tools/list'});
      const list=await next();assert.equal(list.id,2);assert.deepEqual(list.result.tools.map(x=>x.name).sort(),expected);
      assert.ok(list.result.tools.every(x=>x.inputSchema.type==='object'&&typeof x.description==='string'));
      assert.ok(list.result.tools.find(x=>x.name==='get_screenshot').description.includes('explicit permission'));
      await send({jsonrpc:'2.0',id:3,method:'ping'});assert.equal((await next()).id,3);
    }finally{lines.close();p.stdin.end();await stopChild(p);}
  }
});

// Connect through the exact user config launch command recorded by the
// registration adapter, rather than inventing a second MCP entry point.
async function connect(spec,env,host){
  const client=new Client({name:host,version:'1.0'}),transport=new StdioClientTransport({command:spec.command,args:spec.args,cwd:root,env,stderr:'pipe'});
  transport.stderr?.resume();await client.connect(transport, {timeout:10_000});return client;
}
async function call(client,name,args={},opts={}){return client.callTool({name,arguments:args},undefined,{timeout:10_000,...opts});}
const data=r=>{assert.equal(r.isError??false,false,r.content?.[0]?.text);return JSON.parse(r.content[0].text)};

test('two installed-format clients use one real server; separate projects, errors, close/reconnect, no readiness before opening', {timeout:40_000},async t=>{
  const home=await mkdtemp(join(tmpdir(),'zametno-contract-'));
  const shared=join(home,'.local/share/zametno');await mkdir(shared,{recursive:true});
  await symlink(root,join(shared,'runtime'),process.platform==='win32'?'junction':'dir');if(process.platform==='win32')await copyFile(process.execPath,join(shared,'node.exe'));else await symlink(process.execPath,join(shared,'node'),'file');
  const portReservation=await listen((_,res)=>res.end());const port=portReservation.address().port;await new Promise(r=>portReservation.close(r));const url='http://127.0.0.1:'+port;
  const project=await listen((_,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width"><button style="height:40px">Test fixture</button>')});
  const env={...process.env,PORT:String(port),ZAMETNO_REPORTS_DIR:join(home,'reports'),XDG_STATE_HOME:join(home,'state'),ZAMETNO_TEST_ORIGIN:url,HOME:home,USERPROFILE:home};
  const server=spawn(process.execPath,[join(root,'server.mjs')],{cwd:root,env,stdio:'ignore'});let a,b,reconnected;
  try{
    for(let i=0;i<100;i++){if(await fetch(url+'/api/health').then(r=>r.json()).then(j=>j.instance===instance).catch(()=>false))break;await sleep(100)}
    assert.equal((await (await fetch(url+'/api/health')).json()).instance,instance);
    const specs=[];
    for(const client of ['copilot','cursor']){await registerClient({client,home,apply:true});specs.push(JSON.parse(await readFile(planClient({client,home}).config,'utf8')).mcpServers.zametno);}
    a=await connect(specs[0],env,'copilot-format');b=await connect(specs[1],env,'cursor-format');
    assert.deepEqual((await a.listTools()).tools.map(x=>x.name).sort(),expected);assert.deepEqual((await b.listTools()).tools.map(x=>x.name).sort(),expected);
    assert.equal(a.getServerVersion().version,version);assert.match(a.getInstructions(),/explicit user consent/);
    const openedOne=await call(a,'open_live_workspace',{url:origin(project),project:'one',count:15,open:false});const one=data(openedOne);
    const two=data(await call(b,'open_live_workspace',{url:origin(project),project:'two',count:4,open:false}));
    assert.equal(one.panes.length,15);assert.equal(two.panes.length,4);assert.notEqual(one.id,two.id);assert.notEqual(new URL(one.dashboard).origin,new URL(two.dashboard).origin);
    const status=await call(a,'get_live_state',{id:one.id});assert.equal(data(status).dashboard,one.dashboard,'recover exact dynamic board URL from status even before browser connects');assert.deepEqual(openedOne.structuredContent,one);assert.equal(Object.keys(one)[1],'dashboard');assert.notEqual(new URL(one.dashboard).origin,url,'board port is not control port');assert.deepEqual(status.structuredContent,data(status));assert.equal(data(status).connected,false);assert.equal(data(status).panes.filter(p=>p.state==='ready').length,0);
    assert.equal((await call(a,'get_live_state',{id:'f'.repeat(16)})).isError,true);
    assert.equal((await call(b,'get_live_state',{id:'not-a-valid-id'})).isError,true);
    assert.equal((await call(a,'take_live_selection',{id:one.id})).isError,true);
    await a.close();a=null;
    // Removing one integration doesn't terminate or alter the other.
    await unregisterClient({client:'copilot',home,apply:true});
    const other=data(await call(b,'get_live_state',{id:two.id}));assert.equal(other.id,two.id);assert.equal(other.dashboard,two.dashboard);assert.notEqual(other.dashboard,one.dashboard);
    reconnected=await connect(specs[1],env,'cursor-format-reconnected');const reopened=data(await call(reconnected,'get_live_state',{id:one.id,paneId:1}));assert.equal(reopened.id,one.id);assert.equal(reopened.dashboard,one.dashboard);assert.equal(reopened.panes.length,1);
    for(const id of [one.id,two.id])assert.ok((await fetch(url+'/api/boards/'+id+'/close',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'})})).ok);
  }finally{for(const client of [a,b,reconnected])await client?.close();await stopChild(server);await new Promise(r=>project.close(r));await rm(home,{recursive:true,force:true});}
});

test('real stdio client timeout is distinguishable from server error; reconnect re-reads status without replaying a mutation',{timeout:20_000},async()=>{
  let requests=0,slow=false;
  const server=await listen((req,res)=>{
    if(req.url==='/api/health')return json(res,{name:'zametno',instance,version});
    // Deliberately keep the response pending for the slow request. Do not rely
    // on a short sleep racing the transport timeout under concurrent QA load.
    if(req.url==='/api/current'){requests++;if(slow)return;return json(res,{id:null});}
    res.statusCode=404;json(res,{error:'unknown endpoint'});
  });
  const env={...process.env,ZAMETNO_TEST_ORIGIN:origin(server)},spec={command:process.execPath,args:[join(root,'mcp.mjs')]};let a,b;
  try{a=await connect(spec,env,'timeout-host');
    // Warm up the exact endpoint and validate the health handshake. Then
    // explicitly exercise an outstanding status request with a bounded timeout.
    assert.deepEqual(data(await call(a,'audit_status')),{status:'no reports'});assert.equal(requests,1);slow=true;
    await assert.rejects(call(a,'audit_status',{}, {timeout:2000}),/timed out|timeout/i);assert.equal(requests,2);await a.close();a=null;slow=false;
    b=await connect(spec,env,'reconnect-host');assert.deepEqual(data(await call(b,'audit_status')),{status:'no reports'});assert.equal(requests,3);
    const err=await call(b,'get_live_state',{id:'0'.repeat(16)});assert.equal(err.isError,true);assert.match(err.content[0].text,/unknown endpoint/);
  }finally{await a?.close();await b?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
