import {readFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {instance,version} from '../identity.mjs';
import assert from 'node:assert/strict';
const manifest=homedir()+'/.codex/plugins/cache/zametno-local/zametno/'+version+'/.mcp.json';
const spec=JSON.parse(await readFile(manifest)).mcpServers.zametno;
const client=new Client({name:'zametno-check',version});
const testOrigin=process.env.ZAMETNO_TEST_ORIGIN;
try{
 await client.connect(new StdioClientTransport({...spec,cwd:tmpdir(),...(testOrigin?{env:{ZAMETNO_TEST_ORIGIN:testOrigin}}:{})}));
 assert.equal(client.getServerVersion().version,version);
 assert.equal(client.getServerVersion().name,'zametno');
 const {tools}=await client.listTools();
 console.log(client.getServerVersion(),tools.map(x=>x.name));
 const origin=testOrigin||'http://127.0.0.1:53780';

 const r=await client.callTool({name:'open_live_workspace',arguments:{url:origin+'/live-fixture.html',open:false}});
 assert(!r.isError,r.content[0].text);
 const ws=JSON.parse(r.content[0].text);
 console.log(ws);
 try{
   assert.equal(ws.panes.length,15);
   if(testOrigin){
     assert.match(new URL(ws.dashboard).pathname,/^\/__zametno\//);
     const {chromium,webkit}=await import('playwright');
     for(const engine of [chromium,webkit]){
       const browser=await engine.launch();
       try{
         const page=await browser.newPage({viewport:{width:1440,height:900}});
         await page.goto(ws.dashboard);
         await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15,undefined,{timeout:20000});
         assert.equal(await page.title(),'Zametno');
         console.log(engine.name()+': 15 live frames ready on the new route');
       }finally{await browser.close()}
     }
   }
 }finally{
   const closed=await fetch(origin+'/api/boards/'+ws.id+'/close',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'close-workspace'})});
   assert(closed.ok);
 }
 assert.equal((await (await fetch(origin+'/api/health')).json()).instance,instance);
}finally{await client.close()}
