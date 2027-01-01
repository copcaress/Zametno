import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {discover,parseListeners,probe,summarizeBoard,projectSlug} from '../scripts/project-discovery.mjs';
const exec=promisify(execFile);

async function fixture(t){
 const temp=await mkdtemp(join(tmpdir(),'zametno-project-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 return realpath(temp);
}
async function packageAt(dir,data){
 await mkdir(dir,{recursive:true});
 await writeFile(join(dir,'package.json'),JSON.stringify(data));
}

test('discovery only returns reviewed command candidates; a real canonical project is stable',async t=>{
 const temp=await fixture(t),cwd=join(temp,'Демо приложение'),src=join(cwd,'src');
 await mkdir(src,{recursive:true});
 await writeFile(join(cwd,'.git'),'gitdir: synthetic');
 await packageAt(cwd,{name:'@test/app',packageManager:'npm@10.9.4',scripts:{predev:'echo private-data > marker',dev:'DO_NOT_EXECUTE=secret node server.mjs',start:'node prod.mjs'}});
 const first=await discover({cwd:src,inspectListeners:false}),again=await discover({cwd,inspectListeners:false});
 assert.equal(first.status,'candidate');
 assert.equal(first.project,again.project);
 assert.equal(first.applications[0].cwd,cwd);
 assert.deepEqual(first.applications[0].commands.map(x=>x.argv),[['npm','run','dev'],['npm','run','start']]);
 assert.equal(first.applications[0].commands[0].reviewRequired,true);
 assert.equal(first.applications[0].commands[1].purpose,'confirm-development-only');
 assert.ok(!JSON.stringify(first).includes('DO_NOT_EXECUTE'));
 await assert.rejects(import('node:fs/promises').then(fs=>fs.stat(join(cwd,'marker'))),{code:'ENOENT'});
 const bin=resolve('scripts/project-discovery.mjs');
 const cli=JSON.parse((await exec(process.execPath,[bin,'discover','--cwd',cwd])).stdout);
 assert.equal(cli.project,first.project);assert.equal(cli.applications[0].commands[0].script,'dev');
 // The installed runtime is addressed through a stable symlink.
 const alias=join(temp,'helper.mjs');
 let linkedAlias=true;
 try{await symlink(bin,alias);}catch(e){
  if(process.platform!=='win32'||!['EPERM','EACCES'].includes(e.code))throw e;
  linkedAlias=false;t.diagnostic('Native file symlink not permitted on this Windows account');
 }
 if(linkedAlias){
  const linked=JSON.parse((await exec(process.execPath,[alias,'discover','--cwd',cwd])).stdout);
  assert.equal(linked.project,first.project);
 }
 assert.match(projectSlug('hidden-auth-token',cwd),/^project-[a-z]{8}$/);
 assert.match(projectSlug('toolongpublicnamewithoutbreak',cwd),/^project-[a-z]{8}$/);
 await assert.rejects(exec(process.execPath,[bin,'discover','--cwd',cwd,'--cwd',temp]));
});

test('workspace ambiguity, nested cwd, lockfile conflict and non-project paths are explicit',async t=>{
 const temp=await fixture(t),root=join(temp,'workspace'),a=join(root,'apps','a'),b=join(root,'apps','b'),outside=join(temp,'not-part-of-project');
 await packageAt(root,{name:'workspace',packageManager:'pnpm@9.0.0',workspaces:['apps/*','../not-part-of-project','invalid/**']});
 await writeFile(join(root,'.git'),'gitdir: synthetic');
 await packageAt(a,{name:'same',scripts:{dev:'vite'}});
 await packageAt(b,{name:'same',scripts:{dev:'next dev'}});
 await packageAt(outside,{name:'never-read-this',scripts:{dev:'not used'}});
 await symlink(outside,join(root,'apps','linked'),process.platform==='win32'?'junction':'dir');
 await mkdir(join(a,'src'),{recursive:true});
 await writeFile(join(b,'yarn.lock'),'fixture');
 const all=await discover({cwd:root,inspectListeners:false});
 assert.equal(all.status,'choose-application');
 assert.equal(all.workspaceCoverage,'partial');
 assert.equal(all.project,null);
 assert.equal(all.applications.length,2);
 assert.notEqual(all.applications[0].project,all.applications[1].project);
 assert.ok(!JSON.stringify(all).includes('never-read-this'));
 assert.equal(all.applications.find(x=>x.cwd===b).commands[0].argv,null);
 const nested=await discover({cwd:join(a,'src'),inspectListeners:false});
 assert.equal(nested.project,all.applications.find(x=>x.cwd===a).project);
 const empty=join(temp,'empty');await mkdir(empty);await writeFile(join(empty,'.git'),'gitdir: synthetic');
 assert.equal((await discover({cwd:empty,inspectListeners:false})).status,'manual-runbook');
});

test('listener format filters remote endpoints, malformed ports and duplicate-process candidates',()=>{
 assert.deepEqual(parseListeners('p3\nf1\nn127.0.0.1:8080\nn10.1.1.1:8888\np4\nn[::1]:4000\nn*:5000\nn*:99999\nn127.0.0.1:abc\n'),[
  {pid:3,port:8080,host:'127.0.0.1',wildcard:false},
  {pid:4,port:4000,host:'[::1]',wildcard:false},
  {pid:4,port:5000,host:'127.0.0.1',wildcard:true}
 ]);
});

test('loopback readiness probes exact route, no automatic GET or redirects, no secrets',async t=>{
 const requests=[];
 const server=createServer((req,res)=>{
  requests.push([req.method,req.url]);
  if(req.url==='/redirect'){res.writeHead(302,{Location:'/target'});}
  else if(req.url==='/unsupported'&&req.method==='HEAD'){res.writeHead(405);}
  else if(req.url==='/missing'){res.writeHead(404);}
  else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});}
  res.end();
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 assert.deepEqual((await probe(url+'/ready')).ready,true);
 assert.equal((await probe(url+'/redirect')).reason,'redirect-not-followed');
 assert.equal((await probe(url+'/unsupported')).reason,'method-not-supported');
 assert.equal((await probe(url+'/unsupported',{method:'GET'})).ready,true);
 assert.equal((await probe(url+'/missing')).ready,false);
 assert.equal((await probe(url.replace('127.0.0.1','localhost')+'/ready')).ready,true);
 for(const invalid of ['https://example.com','file:///tmp/test','http://user:pass@127.0.0.1/','http://127.0.0.1/route?token=x','http://127.0.0.1/#secret']){
  await assert.rejects(()=>probe(invalid),/explicit local HTTP/);
 }
 assert.deepEqual(requests,[['HEAD','/ready'],['HEAD','/redirect'],['HEAD','/unsupported'],['GET','/unsupported'],['HEAD','/missing'],['HEAD','/ready']]);
});

test('board tally distinguishes configured, stale, ready, errors, limited and sync exclusion',()=>{
 const id='1234567890abcdef',now=100000;
 const panes=[
  {id:1,width:360,height:800,state:'ready',measuredAt:now-10},
  {id:2,width:390,height:844,state:'ready',measuredAt:now-10,limited:true},
  {id:3,width:375,height:667,state:'ready',measuredAt:now-40000,excluded:true},
  {id:4,width:320,height:568,state:'error'},
  {id:5,width:430,height:932,state:'loading'},
  {id:6,width:768,height:1024,state:'ready'},
  {id:7,width:1440,height:900}
 ];
 const empty=summarizeBoard({id,connected:false,panes},id,now);
 assert.equal(empty.ready,0);assert.equal(empty.status,'unconfirmed');assert.equal(empty.total,7);
 const fresh=summarizeBoard({structuredContent:{id,connected:true,updated:now-50,panes}},id,now);
 assert.equal(fresh.ready,3);assert.equal(fresh.fullyMeasured,1);assert.equal(fresh.status,'partial');
 assert.deepEqual(fresh.panes[2].limits,['older-measurement','excluded-from-sync']);
 assert.deepEqual(fresh.panes[3].limits,['page-unavailable']);
 assert.deepEqual(fresh.panes[5].limits,['measurement-unavailable']);
 assert.equal(summarizeBoard({id,connected:true,updated:now-30100,panes},id,now).ready,0);
 assert.throws(()=>summarizeBoard({id:'aaaaaaaaaaaaaaaa',connected:true,panes},id,now),/match/);
});
