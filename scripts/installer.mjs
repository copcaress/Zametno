import {spawnSync} from 'node:child_process';
import {access,cp,lstat,mkdir,mkdtemp,open,readFile,readlink,realpath,readdir,rename,rm,symlink,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {binaryName,DIGEST,digest,fileDigest,verifyBundle} from './bundle-integrity.mjs';

const market='zametno-local', plugin='zametno@zametno-local';
const aliasNames=['current','node','runtime'];
const absent=e=>{if(e.code==='ENOENT')return null;throw e};
const exists=p=>lstat(p).catch(absent);
function same(a,b){return !!a&&!!b&&resolve(a)===resolve(b)}
function installError(message,action){return Object.assign(Error(message),{action})}
async function readJSON(file){const st=await exists(file);if(!st)return null;if(!st.isFile()||st.isSymbolicLink()||st.size>2_000_000)throw Error(`Expected regular installer file: ${basename(file)}`);return JSON.parse(await readFile(file,'utf8'))}
async function atomicJSON(file,value){
  if(value===null){const st=await exists(file);if(st){if(!st.isFile()||st.isSymbolicLink())throw Error('Refusing to remove non-file '+basename(file));await unlink(file)}return}
  const tmp=file+'.'+randomUUID()+'.tmp',f=await open(tmp,'wx',0o600);
  try{await f.writeFile(JSON.stringify(value,null,2)+'\n');await f.sync()}finally{await f.close()}
  try{await rename(tmp,file)}catch(e){await unlink(tmp).catch(()=>{});throw e}
}
async function linkTarget(path){const st=await exists(path);if(!st)return null;if(!st.isSymbolicLink())throw Error(`Refusing to modify non-symlink ${basename(path)}`);return readlink(path)}
async function replaceLink(path,target){
  const previous=await linkTarget(path);if(previous===target)return;if(target===null){await unlink(path);return}
  const tmp=path+'.'+randomUUID()+'.tmp';await symlink(target,tmp);
  try{await rename(tmp,path)}catch(e){await unlink(tmp).catch(()=>{});throw e}
}
async function links(env){return Object.fromEntries(await Promise.all(aliasNames.map(async key=>[key,await linkTarget(join(env.base,key))])))}
async function setLinks(env,next){for(const key of aliasNames)await replaceLink(join(env.base,key),next[key]??null)}
function selectedLinks(id){return {current:`versions/${id}`,node:`current/${binaryName}`,runtime:'current/app'}}
function location(options={}){
  const home=resolve(options.home??homedir()), base=join(home,'.local','share','zametno');
  const codexHome=resolve(options.home?join(home,'.codex'):(process.env.CODEX_HOME??join(home,'.codex')));
  const bundled='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
  const cli=options.codexCli??process.env.CODEX_CLI??'codex';
  const env={PATH:process.env.PATH??'/usr/bin:/bin',HOME:home,USERPROFILE:home,CODEX_HOME:codexHome,XDG_STATE_HOME:options.home?join(home,'.local','state'):(process.env.XDG_STATE_HOME??join(home,'.local','state')),XDG_CONFIG_HOME:options.home?join(home,'.config'):(process.env.XDG_CONFIG_HOME??join(home,'.config')),XDG_CACHE_HOME:options.home?join(home,'.cache'):(process.env.XDG_CACHE_HOME??join(home,'.cache')),LANG:process.env.LANG??'en_US.UTF-8'};
  for(const key of ['TMPDIR','TMP','TEMP','SystemRoot','WINDIR','COMSPEC','PLAYWRIGHT_BROWSERS_PATH','DISPLAY','WAYLAND_DISPLAY'])if(process.env[key])env[key]=process.env[key];
  return {home,base,codexHome,cli,bundled,env,state:join(base,'install-state.json'),journal:join(base,'transaction.json'),lock:join(base,'installer.lock'),versions:join(base,'versions'),marketPath:join(base,'runtime','plugin'),options};
}
async function prepareBase(env){
  await mkdir(env.base,{recursive:true,mode:0o700});
  const base=await lstat(env.base);if(!base.isDirectory()||base.isSymbolicLink())throw Error('Zametno installation root must be a real directory');
  await mkdir(env.versions,{recursive:true,mode:0o700});
  const versions=await lstat(env.versions);if(!versions.isDirectory()||versions.isSymbolicLink())throw Error('Version directory must be a real directory');
}
function run(cmd,args,env,{json=false,timeout=30000}={}){
  const r=spawnSync(cmd,args,{cwd:env.home,env:env.env,encoding:'utf8',timeout,maxBuffer:2_000_000,windowsHide:true});
  if(r.error||r.status!==0)throw installError(`${basename(cmd)} ${args.slice(0,3).join(' ')} failed: ${r.error?.message||String(r.stderr??'').trim().slice(-800)||r.status}`,'Check client availability and permissions, then retry. Existing installation has not been intentionally replaced.');
  if(!json)return r.stdout.trim();
  try{return JSON.parse(r.stdout)}catch{throw Error('Codex CLI returned an unexpected response')}
}
function chooseCLI(env){
  let cli=env.cli;
  const probe=spawnSync(cli,['--version'],{cwd:env.home,env:env.env,encoding:'utf8',timeout:15000});
  if(probe.error?.code==='ENOENT'&&!env.options.codexCli&&!process.env.CODEX_CLI&&process.platform==='darwin')cli=env.bundled;
  const version=run(cli,['--version'],env);
  if(!/codex/i.test(version))throw Error('Selected program is not the Codex CLI');
  env.cli=cli;return version;
}
async function inspectRegistry(env){
  const cliVersion=chooseCLI(env),result=run(env.cli,['plugin','marketplace','list','--json'],env,{json:true});
  if(!Array.isArray(result.marketplaces))throw Error('Unsupported Codex marketplace listing');
  const rows=result.marketplaces.filter(x=>x.name===market);if(rows.length>1)throw Error('Duplicate Zametno marketplaces');
  const m=rows[0];if(!m)return {cliVersion,marketplace:null,plugin:null};
  const source=m.marketplaceSource?.source;
  if(m.marketplaceSource?.sourceType!=='local'||typeof source!=='string')throw installError('A marketplace named zametno-local already exists with a different source','Remove the conflicting integration manually or choose its owner. No changes were made.');
  const list=run(env.cli,['plugin','list','--marketplace',market,'--json'],env,{json:true});
  if(!Array.isArray(list.installed)||list.installed.some(x=>x.pluginId!==plugin))throw Error('Marketplace includes unknown installed plugins; refusing to alter it');
  const p=list.installed.find(x=>x.pluginId===plugin);
  return {cliVersion,marketplace:resolve(source),plugin:p?{version:p.version,enabled:p.enabled===true}:null};
}
async function allowedPaths(env,extra=[]){
  const paths=[env.marketPath,...extra.filter(Boolean)];
  // Codex CLI versions can canonicalize symlinks. Allow only this installation's
  // exact version directories, never a lookalike path in another project.
  for(const entry of await readdir(env.versions,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e}))if(entry.isDirectory()&&DIGEST.test(entry.name))paths.push(join(env.versions,entry.name,'app','plugin'));
  return paths.map(p=>resolve(p));
}
async function assertOwnedRegistry(env,registry,extra=[]){if(registry.marketplace&&!(await allowedPaths(env,extra)).some(p=>same(p,registry.marketplace)))throw installError('Existing zametno-local belongs to a different source','Do not remove it automatically. For a known legacy install explicitly pass --adopt-legacy.');}
async function clearRegistry(env,extra=[]){
  const now=await inspectRegistry(env);await assertOwnedRegistry(env,now,extra);
  if(now.plugin)run(env.cli,['plugin','remove',plugin,'--json'],env,{json:true});
  if(now.marketplace)run(env.cli,['plugin','marketplace','remove',market,'--json'],env,{json:true});
}
async function configureRegistry(env,wanted,extra=[]){
  await clearRegistry(env,extra);
  if(wanted?.marketplace)run(env.cli,['plugin','marketplace','add',wanted.marketplace],env);
  if(wanted?.plugin){
    if(!wanted.plugin.enabled)throw Error('A disabled plugin must not be enabled without an explicit user action');
    run(env.cli,['plugin','add',plugin,'--json'],env,{json:true});
  }
  const got=await inspectRegistry(env);await assertOwnedRegistry(env,got,extra);
  if(Boolean(got.marketplace)!==Boolean(wanted?.marketplace)||Boolean(got.plugin)!==Boolean(wanted?.plugin)||(wanted?.plugin&&(!got.plugin.enabled||got.plugin.version!==wanted.plugin.version)))throw Error('Codex registration did not match the requested state');
  return got;
}
async function cacheMatches(env,version){
  const root=join(env.codexHome,'plugins','cache',market,'zametno',version), expected=join(env.marketPath,'plugins','zametno');
  async function visit(rel){for(const entry of await readdir(join(expected,rel),{withFileTypes:true})){
    const part=join(rel,entry.name);if(entry.isDirectory()){if(!await visit(part))return false}
    else if(!entry.isFile()||await fileDigest(join(root,part))!==await fileDigest(join(expected,part)))return false;
  }return true}
  return visit('').catch(()=>false);
}
function withOptionFlag(env){if(process.platform==='win32')throw installError('Shared runtime installation is not yet verified on Windows','Use the native Windows standalone packaging instructions; do not claim client integration until accepted.');}
async function acquire(env){
  const path=env.lock;try{await mkdir(path,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e;
    const info=await readJSON(join(path,'owner.json')).catch(()=>null),st=await lstat(path);
    if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unexpected lock path');
    let live=true;
    if(Number.isSafeInteger(info?.pid)&&info.pid>0){try{process.kill(info.pid,0)}catch(error){if(error.code==='ESRCH')live=false}}
    else if(Date.now()-st.mtimeMs>5*60_000)live=false;
    if(live)throw installError('An installer operation is already in progress','Wait for the other installer, then retry. Never stop another process to force installation.');
    await rm(path,{recursive:true});await mkdir(path,{mode:0o700});
  }
  await atomicJSON(join(path,'owner.json'),{pid:process.pid});
  return async()=>{await rm(path,{recursive:true,force:true})};
}
function validateState(state){
  if(!state)return null;
  if(state.schema!==1||!DIGEST.test(state.current)||!Array.isArray(state.versions)||state.versions.some(x=>!DIGEST.test(x))||!state.versions.includes(state.current)||typeof state.codex!=='boolean')throw Error('Invalid installer state; preserve it for repair');
  return state;
}
async function restore(env,journal){
  if(journal.schema!==1||!journal.links||!aliasNames.every(key=>journal.links[key]===null||typeof journal.links[key]==='string'))throw Error('Invalid interrupted installer transaction');
  validateState(journal.state);
  await setLinks(env,journal.links);
  if(journal.registry)await configureRegistry(env,journal.registry,journal.extra??[]);
  await atomicJSON(env.state,journal.state);await atomicJSON(env.journal,null);
}
async function locked(env,work){
  withOptionFlag(env);await prepareBase(env);const release=await acquire(env);
  try{
    const interrupted=await readJSON(env.journal);
    if(interrupted)await restore(env,interrupted);
    // Aborted staging directories never became active. The exclusive lock is held.
    for(const entry of await readdir(env.versions,{withFileTypes:true}))if(entry.isDirectory()&&/^\.stage-[a-zA-Z0-9]+$/.test(entry.name))await rm(join(env.versions,entry.name),{recursive:true});
    return await work();
  }finally{await release()}
}
async function oldLegacy(env,previous,state){
  if(state||!previous.runtime||!previous.node||previous.current)return [];
  const app=resolve(env.base,previous.runtime);try{
    const manifest=JSON.parse(await readFile(join(app,'package.json'),'utf8'));
    if(manifest.name==='zametno'&&await exists(join(app,'plugin','.agents','plugins','marketplace.json')))return [join(app,'plugin')];
  }catch{}
  return [];
}
async function runtimeCheck(env,versionDir,meta){
  const runtime=join(versionDir,binaryName);
  await access(runtime);const got=run(runtime,['-p','JSON.stringify({version:process.versions.node,platform:process.platform,arch:process.arch})'],env,{json:true});
  if(got.version!==meta.nodeVersion||got.platform!==meta.platform||got.arch!==meta.arch)throw Error('Bundled Node runtime does not match the manifest');
}
async function activeOld(env,state,next){
  if(!state||state.current===next)return false;
  const app=join(env.versions,state.current,'app');
  const pkg=JSON.parse(await readFile(join(app,'package.json'),'utf8'));
  const identity=digest(pathToFileURL(join(app,'identity.mjs')).href+pkg.version).slice(0,20);
  return fetch('http://127.0.0.1:53780/api/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.json()).then(r=>r.instance===identity).catch(()=>false);
}
async function otherClients(env){
  const dir=join(env.base,'client-registrations');const result=[];
  for(const name of ['claude','copilot','cursor'])for(const suffix of ['.json','.lock'])if(await exists(join(dir,name+suffix)))result.push(name);
  return [...new Set(result)];
}
export async function install(options){
  if(!options.bundle)throw Error('--bundle is required');const source=resolve(options.bundle), meta=await verifyBundle(source,options.sha256);
  if(meta.runtimeKind==='development'&&!options.allowDevelopment)throw installError('Development runtime is not a portable release','For an explicitly local development bundle pass --allow-development.');
  const env=location(options);
  return locked(env,async()=>{
    const state=validateState(await readJSON(env.state)), previous=await links(env), extra=options.adoptLegacy?await oldLegacy(env,previous,state):[];
    if(!state&&Object.values(previous).some(Boolean)&&!extra.length)throw installError('An existing runtime is not owned by this installer','Preserve it. Explicitly adopt a recognized legacy Zametno with --adopt-legacy.');
    if(state&&JSON.stringify(previous)!==JSON.stringify(selectedLinks(state.current)))throw Error('Managed runtime aliases were changed; refusing to overwrite them');
    if(options.noCodex&&state?.codex)throw Error('Codex is registered; omit --no-codex to update its runtime safely');
    if(!options.noCodex)await mkdir(env.codexHome,{recursive:true,mode:0o700});
    const registry=options.noCodex?null:await inspectRegistry(env);
    if(registry){await assertOwnedRegistry(env,registry,extra);if(registry.plugin&&!registry.plugin.enabled)throw Error('The previous Codex plugin is disabled; preserve its current user choice.');}
    if(await activeOld(env,state,options.sha256))throw installError('Previous Zametno runtime is still running','Stop the exact previous session after saving work, then retry. No running process was stopped.');
    const dest=join(env.versions,options.sha256);
    if(!await exists(dest)){
      const stage=await mkdtemp(join(env.versions,'.stage-'));
      try{await cp(source,stage,{recursive:true,force:true});await verifyBundle(stage,options.sha256);await runtimeCheck(env,stage,meta);await rename(stage,dest)}catch(e){await rm(stage,{recursive:true,force:true});throw e}
    }else{await verifyBundle(dest,options.sha256);await runtimeCheck(env,dest,meta)}
    const unchanged=state?.current===options.sha256&&(!registry||registry.plugin?.enabled&&registry.plugin.version===meta.version&&await cacheMatches(env,meta.version));
    if(unchanged)return {status:'already-installed',version:meta.version,sha256:options.sha256,base:env.base,runtime:join(env.base,'runtime'),node:join(env.base,'node'),codex:state.codex,restartClient:false};
    const journal={schema:1,links:previous,state,registry,extra};await atomicJSON(env.journal,journal);
    try{
      await setLinks(env,selectedLinks(options.sha256));
      if(registry){await configureRegistry(env,{marketplace:env.marketPath,plugin:{version:meta.version,enabled:true}},extra);if(!await cacheMatches(env,meta.version))throw Error('Installed plugin cache does not match the package');}
      const next={schema:1,current:options.sha256,versions:[...new Set([...(state?.versions??[]),options.sha256])],codex:!!registry};
      await atomicJSON(env.state,next);await atomicJSON(env.journal,null);
      return {status:state?'updated':'installed',version:meta.version,sha256:options.sha256,base:env.base,runtime:join(env.base,'runtime'),node:join(env.base,'node'),codex:next.codex,restartClient:next.codex,runtimeKind:meta.runtimeKind};
    }catch(error){try{await restore(env,journal)}catch(rollback){throw installError(`${error.message}; rollback needs attention: ${rollback.message}`,'Preserve the transaction journal and retry to recover; do not delete the previous runtime.')};if(!state?.versions.includes(options.sha256))await rm(dest,{recursive:true,force:true});throw installError(`${error.message}; previous installation restored`,'Fix the reported client issue and rerun the same verified installer.');}
  });
}
export async function uninstall(options={}){
  const env=location(options), dir=await exists(env.base);if(!dir)return {status:'not-installed'};
  return locked(env,async()=>{
    const state=validateState(await readJSON(env.state));if(!state)return {status:'not-installed'};
    const previous=await links(env);if(JSON.stringify(previous)!==JSON.stringify(selectedLinks(state.current)))throw Error('Managed aliases were changed; refusing to overwrite them');
    if(options.noCodex&&state.codex)throw Error('Codex is registered; omit --no-codex to unregister it first');
    const others=await otherClients(env);if(others.length&&!options.keepRuntime)throw installError(`Shared runtime in use by ${others.join(', ')}`,'Pass --keep-runtime to unregister only Codex, or uninstall the other integrations first.');
    if(!options.keepRuntime&&await activeOld(env,state,null))throw installError('Zametno runtime is still running','Save and stop its session before uninstalling.');
    const registry=state.codex?await inspectRegistry(env):null;
    if(registry){await assertOwnedRegistry(env,registry);if(registry.plugin&&!registry.plugin.enabled)throw Error('Disabled plugin state must be handled manually to preserve rollback.');}
    const journal={schema:1,links:previous,state,registry};await atomicJSON(env.journal,journal);
    try{
      if(registry)await configureRegistry(env,null);
      if(options.keepRuntime)await atomicJSON(env.state,{...state,codex:false});
      else{await setLinks(env,{current:null,node:null,runtime:null});await atomicJSON(env.state,null)}
      await atomicJSON(env.journal,null);
    }catch(error){try{await restore(env,journal)}catch(rollback){throw Error(`${error.message}; rollback failed: ${rollback.message}`)}throw error}
    const retained=[];
    if(!options.keepRuntime)for(const id of state.versions){const p=join(env.versions,id);try{await verifyBundle(p,id);await rm(p,{recursive:true})}catch{retained.push(id)}};
    return {status:options.keepRuntime?'codex-unregistered-runtime-retained':'uninstalled',retainedVersions:retained,restartClient:!!registry};
  });
}
export async function doctor(options={}){
  const env=location(options), checks=[];let state,meta,registered,nodeReady=false;
  const add=(name,status,detail,action)=>checks.push({name,status,detail,...(action?{action}:{})});
  const check=async (name,fn,action)=>{try{return await fn()}catch(error){add(name,'error',String(error.message).slice(0,500),action);return null}};
  state=await check('installation',async()=>{
    if(!await exists(env.base))throw Error('Not installed');
    if(await exists(env.journal))throw Error('Interrupted install journal present');
    const s=validateState(await readJSON(env.state));if(!s)throw Error('Not installed');
    if(JSON.stringify(await links(env))!==JSON.stringify(selectedLinks(s.current)))throw Error('Runtime aliases changed');
    meta=await verifyBundle(join(env.versions,s.current),s.current);add('installation','ok',`${meta.version} / ${meta.platform}-${meta.arch} / ${meta.runtimeKind}`);return s;
  },'Run the verified package installer again to repair or recover.');
  if(state)await check('node',async()=>{await runtimeCheck(env,join(env.versions,state.current),meta);nodeReady=true;add('node','ok',meta.nodeVersion)},'Obtain a package for this platform and architecture.');
  if(!options.noCodex&&state)registered=await check('codex',async()=>{
    const r=await inspectRegistry(env);await assertOwnedRegistry(env,r);
    if(!state.codex||!r.plugin?.enabled||r.plugin.version!==meta.version||!await cacheMatches(env,meta.version))throw Error('Codex plugin registration or cache does not match this installed runtime');
    add('codex','ok',r.cliVersion);return join(env.codexHome,'plugins','cache',market,'zametno',meta.version,'.mcp.json');
  },'Register from the verified installer, then reopen the client.');
  if(options.noCodex)add('codex','skipped','Runtime-only verification, Codex registration not requested');
  if(options.project)await check('project',async()=>{const p=await realpath(resolve(options.project));if(!(await lstat(p)).isDirectory())throw Error('Project is not a directory');await access(p);add('project','ok','Readable project directory; its dev server was not started')},'Open a readable project directory and approve its dev command separately.');
  else add('project','skipped','No project supplied');
  if(state&&nodeReady){
    const response=await check('probe',async()=>run(join(env.base,'node'),[join(env.base,'runtime','scripts','doctor-probe.mjs'),...(registered?['--registration',registered]:[])],env,{json:true,timeout:150000}),'Check local browser binaries, loopback and MCP process setup.');
    if(response?.checks&&Array.isArray(response.checks))checks.push(...response.checks);
    else if(response)add('probe','error','Doctor probe returned an invalid response','Reinstall the verified package and retry.');
  }
  const ok=!checks.some(c=>c.status==='error');return {status:ok?(checks.some(c=>c.status==='warning')?'ready-with-limits':'ready'):'not-ready',ok,version:meta?.version??null,base:env.base,runtime:state?join(env.base,'runtime'):null,node:state?join(env.base,'node'):null,checks};
}
export function parse(argv){const [command,...args]=argv;if(!['install','doctor','uninstall'].includes(command))throw Error('Usage: installer.mjs install|doctor|uninstall [options]');const out={};for(let i=0;i<args.length;i++){
  const arg=args[i];if(['--json','--no-codex','--keep-runtime','--adopt-legacy','--allow-development'].includes(arg)){out[arg.slice(2).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=true;continue}
  if(!['--bundle','--sha256','--home','--codex-cli','--project'].includes(arg)||!args[i+1]||args[i+1].startsWith('--'))throw Error(`Unknown or missing argument ${arg}`);
  out[arg.slice(2).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=args[++i];
}return {command,options:out}}
if(process.argv[1]&&pathToFileURL(await realpath(resolve(process.argv[1])).catch(()=>resolve(process.argv[1]))).href===import.meta.url){
  try{const {command,options}=parse(process.argv.slice(2)),result=await ({install,doctor,uninstall}[command])(options);if(command==='doctor'&&!options.json){console.log(`Zametno: ${result.status}`);for(const row of result.checks)console.log(`${row.status.toUpperCase()} ${row.name}: ${row.detail}${row.action?'\n  '+row.action:''}`)}else console.log(JSON.stringify(result,null,2));if(command==='doctor'&&!result.ok)process.exitCode=1;}
  catch(error){console.error(JSON.stringify({status:'error',message:error.message,...(error.action?{action:error.action}:{})},null,2));process.exitCode=1}
}
