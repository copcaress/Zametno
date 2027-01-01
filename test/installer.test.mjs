import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,readlink,rm,symlink,unlink,writeFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install,uninstall,doctor} from '../scripts/installer.mjs';
import {sealBundle,verifyBundle} from '../scripts/bundle-integrity.mjs';
const skip=process.platform==='win32'?'Shared runtime install not yet supported on Windows':false;
const fakeCli=`import {mkdir,readFile,writeFile,rm,cp,unlink} from 'node:fs/promises';
import {join} from 'node:path';
const args=process.argv.slice(2), dir=process.env.CODEX_HOME,file=join(dir,'fixture-registry.json');
await mkdir(dir,{recursive:true});let state=JSON.parse(await readFile(file,'utf8').catch(()=>'{"marketplace":null,"plugin":null}'));
const save=()=>writeFile(file,JSON.stringify(state));const output=x=>console.log(JSON.stringify(x));
if(args[0]==='--version'){console.log('codex-cli 0.180.0');process.exit()}
if(args[0]!=='plugin')process.exit(2);
const market='zametno-local',id='zametno@zametno-local';
if(args[1]==='marketplace'){
 const action=args[2];if(action==='list')output({marketplaces:state.marketplace?[{name:market,root:state.marketplace,marketplaceSource:{sourceType:'local',source:state.marketplace}}]:[]});
 else if(action==='add'){state.marketplace=args[3];await save();console.log('Added marketplace');}
 else if(action==='remove'){state.marketplace=null;await save();output({marketplaceName:market});}
 else process.exit(2);
}else if(args[1]==='list'){output({installed:state.plugin?[{pluginId:id,...state.plugin}]:[],available:[]})}
else if(args[1]==='add'){
 if(await unlink(join(process.env.HOME,'fail-once')).then(()=>true,()=>false)){console.error('Synthetic registration failure');process.exit(42)}
 const source=join(state.marketplace,'plugins','zametno'),meta=JSON.parse(await readFile(join(source,'.codex-plugin','plugin.json'),'utf8'));
 const cache=join(dir,'plugins','cache',market,'zametno',meta.version);await mkdir(cache,{recursive:true});await cp(source,cache,{recursive:true});state.plugin={version:meta.version,enabled:true};await save();output({pluginId:id,version:meta.version});
}else if(args[1]==='remove'){
 if(state.plugin)await rm(join(dir,'plugins','cache',market,'zametno',state.plugin.version),{recursive:true,force:true});state.plugin=null;await save();output({pluginId:id});
}else process.exit(2);
`;
async function dir(t){const root=await mkdtemp(join(tmpdir(),'zametno-install-test-'));t.after(()=>rm(root,{recursive:true,force:true}));return root}
async function put(root,rel,content,mode){const path=join(root,rel);await mkdir(join(path,'..'),{recursive:true});await writeFile(path,content,mode?{mode}:undefined)}
async function fixture(root,name,version='0.8.0',overrides={}){
 const bundle=join(root,name);await mkdir(bundle,{recursive:true});
 await put(bundle,'node',`#!/bin/sh\nexec "${process.execPath}" "$@"\n`,0o755);
 await put(bundle,'app/package.json',JSON.stringify({name:'zametno',version}));await put(bundle,'app/package-lock.json','{}');
 for(const name of ['app/mcp.mjs','app/server.mjs','app/scripts/installer.mjs'])await put(bundle,name,'// disposable fixture\n');
 await put(bundle,'app/plugin/.agents/plugins/marketplace.json',JSON.stringify({name:'zametno-local'}));
 await put(bundle,'app/plugin/plugins/zametno/.codex-plugin/plugin.json',JSON.stringify({name:'zametno',version}));
 await put(bundle,'app/plugin/plugins/zametno/.mcp.json','{}');
 await put(bundle,'app/plugin/plugins/zametno/skills/fixture/SKILL.md','# Synthetic skill\n');
 const sha256=await sealBundle(bundle,{schema:1,name:'zametno',version,platform:process.platform,arch:process.arch,nodeVersion:process.versions.node,runtimeKind:'development',...overrides});
 return {bundle,sha256,allowDevelopment:true};
}
async function mock(t){const root=await dir(t),home=join(root,'Папка с пробелами','home');await mkdir(home,{recursive:true});await put(root,'fake-codex.mjs',fakeCli);await put(root,'fake-codex',`#!/bin/sh\nexec "${process.execPath}" "${root}/fake-codex.mjs" "$@"\n`,0o755);return {root,home,codexCli:join(root,'fake-codex'),base:join(home,'.local','share','zametno'),registry:join(home,'.codex','fixture-registry.json')}}
const read=async file=>JSON.parse(await readFile(file,'utf8'));
const missing=async p=>{await assert.rejects(lstat(p),{code:'ENOENT'})};

test('installer validates checksum, architecture, development opt-in and links before touching accounts',{skip},async t=>{
 const root=await dir(t),home=join(root,'fresh-home'),a=await fixture(root,'a');
 await assert.rejects(install({...a,home,noCodex:true,sha256:'f'.repeat(64)}),/trusted digest/);await missing(home);
 await assert.rejects(install({...a,home,noCodex:true,allowDevelopment:false}),/Development runtime/);await missing(home);
 const wrong=await fixture(root,'wrong','0.8.0',{arch:'different'});await assert.rejects(install({...wrong,home,noCodex:true}),/Wrong architecture/);await missing(home);
 await writeFile(join(a.bundle,'app/server.mjs'),'tampered');await assert.rejects(install({...a,home,noCodex:true}),/checksum mismatch/);await missing(home);
 const linked=await fixture(root,'linked');await unlink(join(linked.bundle,'app/server.mjs'));await symlink(join(linked.bundle,'app/mcp.mjs'),join(linked.bundle,'app/server.mjs'));
 await assert.rejects(verifyBundle(linked.bundle,linked.sha256),/special files/);
});
test('runtime-only install is repeatable and independent of moved package, preserves unrelated data',{skip},async t=>{
 const root=await dir(t),home=join(root,'home'),a=await fixture(root,'Копия пакета'),base=join(home,'.local','share','zametno');
 assert.equal((await install({...a,home,noCodex:true})).status,'installed');
 assert.equal(await readlink(join(base,'current')),`versions/${a.sha256}`);
 assert.equal((await install({...a,home,noCodex:true})).status,'already-installed');
 await rm(a.bundle,{recursive:true});assert.equal(await readFile(join(base,'runtime','app-not-there'),'utf8').catch(e=>e.code),'ENOENT');
 await put(base,'user-note.txt','keep');
 const state=await read(join(base,'install-state.json'));assert.equal(state.codex,false);
 assert.equal((await uninstall({home,noCodex:true})).status,'uninstalled');await missing(join(base,'runtime'));await missing(join(base,'node'));await missing(join(base,'versions',a.sha256));assert.equal(await readFile(join(base,'user-note.txt'),'utf8'),'keep');
 assert.equal((await uninstall({home,noCodex:true})).status,'not-installed');
});
test('client failure rolls back aliases, version, native registry and old cache; successful update and removal',{skip},async t=>{
 const f=await mock(t),{home,base,codexCli,registry}=f,a=await fixture(f.root,'a'),b=await fixture(f.root,'b','0.8.1');
 await put(home,'.codex/unrelated.txt','preserve');
 assert.equal((await install({...a,home,codexCli})).status,'installed');assert.equal((await read(registry)).plugin.version,'0.8.0');
 assert.equal((await install({...a,home,codexCli})).status,'already-installed');
 await put(home,'fail-once','');
 await assert.rejects(install({...b,home,codexCli}),/previous installation restored/);
 assert.equal(await readlink(join(base,'current')),`versions/${a.sha256}`);assert.equal((await read(join(base,'install-state.json'))).current,a.sha256);assert.equal((await read(registry)).plugin.version,'0.8.0');await missing(join(base,'transaction.json'));await missing(join(base,'versions',b.sha256));
 assert.equal((await install({...b,home,codexCli})).status,'updated');assert.equal((await read(registry)).plugin.version,'0.8.1');
 assert.equal((await uninstall({home,codexCli})).status,'uninstalled');assert.equal((await read(registry)).marketplace,null);assert.equal((await read(registry)).plugin,null);
 assert.equal(await readFile(join(home,'.codex','unrelated.txt'),'utf8'),'preserve');await missing(join(base,'versions',a.sha256));await missing(join(base,'versions',b.sha256));
});
test('interrupted transaction is repaired before retrying and busy lock is not taken over',{skip},async t=>{
 const f=await mock(t),{home,base,codexCli,registry}=f,a=await fixture(f.root,'a');await install({...a,home,codexCli});
 const old=await read(join(base,'install-state.json')),before=await read(registry),links={current:`versions/${a.sha256}`,node:'current/node',runtime:'current/app'};
 await put(base,'transaction.json',JSON.stringify({schema:1,state:old,links,registry:before,extra:[]}));await unlink(join(base,'current'));await symlink(`versions/${'b'.repeat(64)}`,join(base,'current'));
 assert.equal((await install({...a,home,codexCli})).status,'already-installed');await missing(join(base,'transaction.json'));assert.equal(await readlink(join(base,'current')),links.current);
 await put(base,'installer.lock/owner.json',JSON.stringify({pid:process.pid}));await assert.rejects(install({...a,home,codexCli}),/already in progress/);
 assert.equal((await read(registry)).plugin.version,'0.8.0');
});
test('uninstall preserves other clients and unknown marketplace / legacy links require an explicit choice',{skip},async t=>{
 const f=await mock(t),{home,base,codexCli,registry}=f,a=await fixture(f.root,'a');await install({...a,home,codexCli});
 await put(base,'client-registrations/claude.lock','busy');await assert.rejects(uninstall({home,codexCli}),/Shared runtime in use/);assert.equal((await read(registry)).plugin.version,'0.8.0');
 assert.equal((await uninstall({home,codexCli,keepRuntime:true})).status,'codex-unregistered-runtime-retained');assert.equal((await read(registry)).plugin,null);assert.equal(await readlink(join(base,'current')),`versions/${a.sha256}`);
 await unlink(join(base,'client-registrations/claude.lock'));await uninstall({home,noCodex:true});
 await put(home,'.codex/fixture-registry.json',JSON.stringify({marketplace:join(f.root,'foreign'),plugin:null}));
 await assert.rejects(install({...a,home,codexCli}),/different source/);assert.equal((await read(registry)).marketplace,join(f.root,'foreign'));
 await put(base,'node','user-file');await assert.rejects(install({...a,home,noCodex:true}),/non-symlink/);assert.equal(await readFile(join(base,'node'),'utf8'),'user-file');
});
test('doctor gives a structured actionable error without creating a runtime',{skip},async t=>{
 const root=await dir(t),home=join(root,'not-installed');const result=await doctor({home,noCodex:true});assert.equal(result.ok,false);assert.equal(result.status,'not-ready');assert(result.checks.some(c=>c.name==='installation'&&c.status==='error'&&c.action));await missing(home);
});
