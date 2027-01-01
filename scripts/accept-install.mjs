// PLATFORM-02: release archive lifecycle acceptance in a disposable HOME.
// This intentionally does not touch an actual Codex/Claude/Cursor registry.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile,lstat} from 'node:fs/promises';
import {arch,platform,tmpdir,homedir,release,version as osVersion} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs,promisify} from 'node:util';
import {chromium} from 'playwright';

// Official Node distribution, version + digest pinned separately from downloads.
// Keep in sync with the AGENT-01 bundle policy. Do not fetch a mutable checksum.
const pinnedVersion='22.24.0';
const pinned={
 'darwin-arm64':'3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b',
 'darwin-x64':'c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741',
 'linux-x64':'041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463'
};
const key=`${platform()}-${arch()}`;
const root=fileURLToPath(new URL('../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const opt=parseArgs({options:{archive:{type:'string'},download:{type:'boolean'},bundle:{type:'string'},sha256:{type:'string'},output:{type:'string'},'core-output':{type:'string'}},strict:true}).values;
const exec=promisify(execFile);
const report={schema:1,platform:platform(),arch:arch(),osRelease:release(),osVersion:osVersion(),hostNode:process.version,expectedRuntimeNode:`v${pinnedVersion}`,scope:'disposable HOME / no-codex runtime only',checks:[],status:'unverified'};
let sandbox,home,bundle,digest,env,didInstall=false;
const alias=()=>path.join(home,'.local','share','zametno');
const exists=async p=>{try{await lstat(p);return true}catch(e){if(e.code==='ENOENT')return false;throw e}};
const scrub=e=>String(e?.message||e).replaceAll(sandbox||'__unset__','<fixture>').replaceAll(homedir(),'<home>').slice(0,1000);
async function check(name,fn){const t=Date.now();try{await fn();report.checks.push({name,status:'pass',ms:Date.now()-t})}catch(e){report.checks.push({name,status:'fail',error:scrub(e),ms:Date.now()-t});throw e}}
async function run(command,args,cwd=root,timeout=300000){return (await exec(command,args,{cwd,env,timeout,windowsHide:true,maxBuffer:3*1024*1024})).stdout.trim()}
function browserPath(){const actual=chromium.executablePath().split(/[\\/]chromium-\d+[/\\]/)[0];return process.env.PLAYWRIGHT_BROWSERS_PATH&&process.env.PLAYWRIGHT_BROWSERS_PATH!=='0'?path.resolve(process.env.PLAYWRIGHT_BROWSERS_PATH):path.resolve(actual)}
async function install(){
 // Actual packaged bootstrap uses the bundled runtime, not the Node executable
 // that runs this harness. Existing PATH is only for system utilities.
 await run(path.join(bundle,'install.command'),['--sha256',digest,'--home',home,'--no-codex'],bundle);didInstall=true;
}
async function uninstall(){await run(process.execPath,[path.join(root,'scripts/installer.mjs'),'uninstall','--home',home,'--no-codex']);didInstall=false}
try{
 if(!pinned[key]){
  report.reason='No verified platform archive builder for this OS/architecture. Source lifecycle is tested separately; package support cannot be claimed.';
 }else{
  assert.equal(Boolean(opt.bundle),Boolean(opt.sha256),'--bundle and --sha256 must be supplied together');
  assert.equal([Boolean(opt.bundle),Boolean(opt.archive),Boolean(opt.download)].filter(Boolean).length,1,'Choose exactly one: --bundle/--sha256, --archive, or --download');
  sandbox=await realpath(await mkdtemp(path.join(tmpdir(),'zametno installation тест ')));home=path.join(sandbox,'home');
  const dirs={home,config:path.join(sandbox,'config'),state:path.join(sandbox,'state'),data:path.join(sandbox,'data'),tmp:path.join(sandbox,'tmp'),appdata:path.join(sandbox,'appdata'),localappdata:path.join(sandbox,'localappdata')};
  await Promise.all(Object.values(dirs).map(d=>mkdir(d,{recursive:true})));
  env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:dirs.config,XDG_STATE_HOME:dirs.state,XDG_DATA_HOME:dirs.data,APPDATA:dirs.appdata,LOCALAPPDATA:dirs.localappdata,TMPDIR:dirs.tmp,TMP:dirs.tmp,TEMP:dirs.tmp,PLAYWRIGHT_BROWSERS_PATH:browserPath()};
  // Do not write to the real user's package manager configuration/cache.
  env.npm_config_cache=path.join(dirs.tmp,'npm-cache');
  env.npm_config_userconfig=path.join(home,'.npmrc');
  delete env.ZAMETNO_TEST_ORIGIN;delete env.ZAMETNO_TEST_POLICIES;delete env.CODEX_HOME;
  const sentinel=path.join(home,'unrelated-settings.txt');await writeFile(sentinel,'keep');
  if(opt.bundle){bundle=path.resolve(opt.bundle);digest=opt.sha256;assert.match(digest,/^[a-f0-9]{64}$/)}else{
   let archive=opt.archive&&path.resolve(opt.archive);
   bundle=path.join(sandbox,'bundle');
   await check('official runtime archive SHA-256',async()=>{
    if(opt.download){const filename=`node-v${pinnedVersion}-${key}.tar.gz`;const response=await fetch(`https://nodejs.org/dist/v${pinnedVersion}/${filename}`,{redirect:'error',signal:AbortSignal.timeout(180000)});assert(response.ok,'Node download HTTP '+response.status);const bytes=Buffer.from(await response.arrayBuffer());assert(bytes.length<100*1024*1024,'Unexpected archive size');assert.equal(sha(bytes),pinned[key],'Pinned Node SHA-256 mismatch');archive=path.join(sandbox,filename);await writeFile(archive,bytes)}
    assert.equal(sha(await readFile(archive)),pinned[key],'Pinned Node archive SHA-256 mismatch');
   });
   await check('build portable verified bundle',async()=>{await run(process.execPath,[path.join(root,'scripts/build-bundle.mjs'),'--out',bundle,'--node-archive',archive,'--node-sha256',pinned[key]]);digest=sha(await readFile(path.join(bundle,'manifest.sha256')))});
  }
  await check('bundle checksum manifest integrity',async()=>{assert.equal(sha(await readFile(path.join(bundle,'manifest.sha256'))),digest);report.manifestSha256=digest});
  let firstRuntime,firstNode;
  await check('first install with packaged bootstrap',async()=>{assert(!await exists(alias()),'Isolation failed: runtime already present');await install();firstRuntime=await realpath(path.join(alias(),'runtime'));firstNode=await realpath(path.join(alias(),'node'));assert.equal(await run(path.join(alias(),'node'),['--version']),`v${pinnedVersion}`);assert(firstRuntime.startsWith(home+path.sep)&&firstNode.startsWith(home+path.sep),'Installed runtime escaped disposable HOME')});
  await check('installed runtime doctor',async()=>{await run(path.join(alias(),'node'),[path.join(alias(),'runtime','scripts','installer.mjs'),'doctor','--json','--home',home,'--no-codex'])});
  await check('reinstall uses same verified runtime aliases',async()=>{await install();assert.equal(await realpath(path.join(alias(),'runtime')),firstRuntime);assert.equal(await realpath(path.join(alias(),'node')),firstNode);assert.equal(await readFile(sentinel,'utf8'),'keep')});
  await check('installed runtime MCP + 15 live frames per engine and process lifecycle',async()=>{
   const core=path.join(sandbox,'core.json');
   await run(process.execPath,[path.join(root,'scripts','accept-platform.mjs'),'--runtime',path.join(alias(),'runtime'),'--node',path.join(alias(),'node'),'--output',core],root,420000);
   const data=JSON.parse(await readFile(core,'utf8'));assert.equal(data.status,'pass');assert.equal(data.runtimeNode,`v${pinnedVersion}`);report.runtimeCore=data;
   if(opt['core-output'])await writeFile(path.resolve(opt['core-output']),JSON.stringify(data,null,2)+'\n');
  });
  await check('uninstall preserves unrelated state',async()=>{await uninstall();assert(!await exists(path.join(alias(),'runtime')));assert(!await exists(path.join(alias(),'node')));assert.equal(await readFile(sentinel,'utf8'),'keep')});
  report.status='pass';
 }
}catch(e){report.status='fail';process.exitCode=1;console.error(scrub(e))}
finally{
 try{if(didInstall)await uninstall();if(sandbox)await rm(sandbox,{recursive:true,force:true,maxRetries:3,retryDelay:200})}catch(e){report.status='fail';process.exitCode=1;report.checks.push({name:'isolated cleanup',status:'fail',error:scrub(e)})}
 report.limitations=['No real Codex registry or AI client interaction','No physical device or native Safari verification','Same-version reinstall does not replace AGENT-01 interrupted-upgrade / rollback tests'];
 const result=JSON.stringify(report,null,2)+'\n';if(opt.output)await writeFile(path.resolve(opt.output),result);console.log(result.trim());
}
