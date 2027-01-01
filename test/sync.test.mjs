import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import http from 'node:http';

const origin='http://127.0.0.1:53895', sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fixture=`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;min-height:1800px;font:16px sans-serif}
button,input{position:absolute;height:40px;width:180px;box-sizing:border-box}
#go{left:10px;top:20px}#entry{left:10px;top:100px}#secret{left:10px;top:180px}
#decoy{left:500px;top:20px}#result{position:absolute;top:270px;left:10px}
@media(min-width:700px){#go,#entry,#secret{left:500px}#decoy{left:10px}}
</style></head><body>
<button id="go" onclick="document.querySelector('#clicked').textContent='Clicked'">Start</button>
<button id="decoy" onclick="document.querySelector('#wrong').textContent='Wrong'">Decoy</button>
<input id="entry" aria-label="Project note" oninput="document.querySelector('#typed').textContent=this.value">
<input id="secret" type="password" aria-label="Secret" oninput="document.querySelector('#private').textContent='Secret entered'">
<div id="result"><p id="clicked">Ready</p><p id="wrong">Decoy untouched</p><p id="typed">Empty</p><p id="private">Private untouched</p></div>
</body></html>`;
test('live sync: semantic cross-engine clicks, focused inputs, opt-out, sensitive fields, scroll and ETag',{timeout:90000},async()=>{
 const temp=await mkdtemp(path.join(tmpdir(),'zametno-sync-'));
 const site=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(fixture)});
 await new Promise(resolve=>site.listen(0,'127.0.0.1',resolve));
 const p=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'53895',ZAMETNO_REPORTS_DIR:temp},stdio:'ignore'});
 const post=async(path,b)=>{const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});assert.ok(r.ok,await r.clone().text());return r.json()};
 const get=path=>fetch(origin+path).then(r=>r.json());
 try{
  for(let i=0;i<60;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await sleep(100)}
  const s=await post('/api/live',{url:'http://127.0.0.1:'+site.address().port,project:'Sync test',panes:[{preset:'iphone'},{preset:'desktop'}]});
  const base='/api/live/'+s.id,source=base+'/'+s.panes[0].id,target=base+'/'+s.panes[1].id;
  for(let i=0;i<60;i++){if((await get(base)).panes.every(x=>x.ready&&!x.loading))break;await sleep(100)}
  const frame=await fetch(origin+source+'/frame');assert.equal(frame.status,200);const tag=frame.headers.get('etag');assert.ok(tag);await frame.arrayBuffer();
  const cached=await fetch(origin+source+'/frame',{headers:{'If-None-Match':tag},cache:'no-store'});assert.equal(cached.status,304);
  assert.equal((await cached.arrayBuffer()).byteLength,0);
  // Mobile source button left; desktop decoy at the same coordinate, actual Start at x=500.
  const a=await post(source,{type:'click',x:50,y:40,sync:true});assert.deepEqual(a.syncSummary,{matched:1,skipped:0,total:1,details:[]});
  for(const path of [source,target]){const state=await post(path,{type:'inspect'});assert.match(state.visibleText,/Clicked/);assert.match(state.visibleText,/Decoy untouched/)}
  const focus=await post(source,{type:'click',x:50,y:120,sync:true});assert.equal(focus.syncSummary.matched,1);
  assert.equal((await post(source,{type:'text',text:'synced note',sync:true})).syncSummary.matched,1);
  for(const path of [source,target])assert.match((await post(path,{type:'inspect'})).visibleText,/synced note/);
  await post(source,{type:'key',key:'!',sync:false});
  assert.match((await post(source,{type:'inspect'})).visibleText,/synced note!/);
  assert.doesNotMatch((await post(target,{type:'inspect'})).visibleText,/synced note!/);
  const pw=await post(source,{type:'click',x:50,y:200,sync:true});assert.equal(pw.syncSummary.skipped,1);
  const typed=await post(source,{type:'text',text:'example',sync:true});assert.equal(typed.syncSummary.skipped,1);
  assert.match((await post(source,{type:'inspect'})).visibleText,/Secret entered/);
  assert.match((await post(target,{type:'inspect'})).visibleText,/Private untouched/);
  const scroll=await post(source,{type:'wheel',x:210,y:600,dx:0,dy:400,sync:true});assert.equal(scroll.syncSummary.matched,1);
  await sleep(350);assert.ok((await post(source,{type:'inspect'})).scrollY>0);assert.ok((await post(target,{type:'inspect'})).scrollY>0);
  const after=await fetch(origin+source+'/frame',{headers:{'If-None-Match':tag}});assert.equal(after.status,200);assert.notEqual(after.headers.get('etag'),tag);await after.arrayBuffer();
  const custom=await post(base+'/workspace',{type:'add',config:{preset:'android',label:'Test custom',width:393,height:852,dpr:3.25}});assert.equal(custom.label,'Test custom');assert.equal(custom.dpr,3.25);
  await post(base+'/workspace',{type:'close-workspace'});
 }finally{p.kill('SIGTERM');await once(p,'exit').catch(()=>{});await new Promise(r=>site.close(r));await rm(temp,{recursive:true,force:true})}
});
