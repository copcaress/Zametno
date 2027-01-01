import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {lstat,mkdir,readFile,readdir,realpath,rename,rm,rmdir,writeFile} from 'node:fs/promises';

// Native personal configurations only. Never write into a coding project or
// overwrite an unrelated server / skill. CLI changes require explicit --apply.
const variants={
  claude:{config:'.claude.json',key:'mcpServers',skills:'.claude/skills',native:true},
  copilot:{config:'.copilot/mcp-config.json',key:'mcpServers',skills:'.copilot/skills'},
  cursor:{config:'.cursor/mcp.json',key:'mcpServers',skills:'.cursor/skills'},
};
const skillSlug=/^[a-z][a-z0-9-]{0,62}$/;
const own=(o,k)=>Object.hasOwn(o,k);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const nullableStat=async p=>lstat(p).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
const refuse=()=>{throw Error('Existing configuration or skill is not owned by Zametno; no unrelated data will be overwritten. Inspect the client settings.');};
function context({client,home=homedir(),runtimeDir,claudeCli='claude'}={}){
  if(!own(variants,client))throw Error('Use --client claude, copilot or cursor.');
  if(!isAbsolute(home))throw Error('--home must be an absolute path.');
  home=resolve(home);
  const variant=variants[client],shared=join(home,'.local','share','zametno');
  // The installed runtime is addressed through stable aliases; updates do not
  // make personal MCP configurations point at a removed version directory.
  const runtime=runtimeDir??join(shared,'runtime');
  const command=join(shared,process.platform==='win32'?'node.exe':'node');
  const entry={type:'stdio',command,args:[join(runtime,'mcp.mjs')]};
  const stateParent=join(shared,'client-registrations');
  return {client,home,shared,runtime,claudeCli,variant,entry,config:join(home,variant.config),skills:join(home,variant.skills),state:join(stateParent,client+'.json'),lock:join(stateParent,client+'.lock')};
}
async function verifyPath(c,path){
  const rel=relative(c.home,path);
  if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('Configuration path is outside the home directory.');
  let dir=c.home;
  for(const part of rel.split(sep)){
    dir=join(dir,part);const st=await nullableStat(dir);
    if(st?.isSymbolicLink())throw Error('Refusing to edit a symbolic link in client configuration. Use the client UI for this profile.');
    if(st&&dir!==path&&!st.isDirectory())throw Error('Client path is not a directory.');
    if(st&&dir===path&&!st.isFile()&&!st.isDirectory())throw Error('Unsupported client path.');
  }
}
async function readJson(c,path){
  await verifyPath(c,path);const st=await nullableStat(path);
  if(!st)return {exists:false,raw:null,data:{},mode:0o600};
  if(!st.isFile())throw Error('Configuration is not a regular file.');
  const raw=await readFile(path,'utf8');let data;
  try{data=JSON.parse(raw)}catch{throw Error('Configuration is not strict JSON; use the client UI instead (comments are not rewritten).');}
  if(!obj(data))throw Error('Configuration must be a JSON object; use the client UI.');
  return {exists:true,raw,data,mode:st.mode&0o777};
}
function servers(c,data){
  if(!own(data,c.variant.key))return {};
  if(!obj(data[c.variant.key]))throw Error('MCP server map is not an object.');
  return data[c.variant.key];
}
function entryOf(c,data){return servers(c,data).zametno;}
async function atomic(c,path,bytes,{expected,mode=0o600}={}){
  await verifyPath(c,path);await mkdir(dirname(path),{recursive:true,mode:0o700});
  const tmp=join(dirname(path),'.zametno-'+randomBytes(12).toString('hex'));
  try{
    await writeFile(tmp,bytes,{flag:'wx',mode});
    await verifyPath(c,path);
    if(expected!==undefined){const current=await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return null});if(current!==expected)throw Error('Configuration changed during registration. Close the client editor and retry.');}
    await rename(tmp,path);
  }finally{await rm(tmp,{force:true});}
}
async function writeJson(c,path,data,old){return atomic(c,path,JSON.stringify(data,null,2)+'\n',{expected:old.raw,mode:old.mode});}
function validOwner(c,owner){
  return obj(owner)&&owner.schema===1&&owner.client===c.client&&owner.config===c.config&&equivalentEntry(owner.entry,c.entry)&&Array.isArray(owner.skills)&&owner.skills.every(x=>obj(x)&&skillSlug.test(x.name)&&typeof x.digest==='string'&&/^[a-f0-9]{64}$/.test(x.digest));
}
function equivalentEntry(a,b){
  if(!obj(a)||!obj(b))return false;
  // Claude's native CLI may materialize an empty environment object. No other
  // fields or nonempty environment variables count as an owned configuration.
  const norm=x=>{const y={...x,type:x.type??'stdio'};if(obj(y.env)&&Object.keys(y.env).length===0)delete y.env;return y};
  return isDeepStrictEqual(norm(a),norm(b));
}
async function skillSources(c){
  const folder=join(c.runtime,'plugin','plugins','zametno','skills');
  const out=[];
  for(const dir of await readdir(folder,{withFileTypes:true})){
    if(!dir.isDirectory()||!skillSlug.test(dir.name))continue;
    const source=join(folder,dir.name,'SKILL.md');const st=await lstat(source);
    if(!st.isFile()||st.isSymbolicLink())throw Error('Invalid bundled skill.');
    const contents=await readFile(source,'utf8');
    // Canonical files are self-contained Markdown today; if a future skill
    // introduces assets, fail rather than install an incomplete instruction.
    const files=await readdir(join(folder,dir.name));if(files.length!==1||files[0]!=='SKILL.md')throw Error('Bundled skill includes unsupported extra files. Use the client manual install instructions.');
    out.push({name:dir.name,digest:sha(contents),contents});
  }
  if(!out.length)throw Error('No bundled Zametno skills. Verify the installed runtime.');
  return out.sort((a,b)=>a.name.localeCompare(b.name));
}
async function readSkills(c,items){
  const found=[];
  for(const name of new Set(items.map(x=>x.name))){
    const folder=join(c.skills,name),path=join(folder,'SKILL.md');
    await verifyPath(c,path);const dir=await nullableStat(folder);
    if(!dir){found.push({name,exists:false,path,folder});continue;}
    const list=await readdir(folder);if(list.length!==1||list[0]!=='SKILL.md'){found.push({name,exists:true,path,folder,digest:null});continue;}
    const st=await nullableStat(path);if(!st?.isFile())refuse();
    const raw=await readFile(path,'utf8');found.push({name,exists:true,path,folder,digest:sha(raw),raw,mode:st.mode&0o777});
  }
  return found;
}
function nativeArgs(c,action){return action==='install'?['mcp','add','--transport','stdio','--scope','user','zametno','--',c.entry.command,...c.entry.args]:['mcp','remove','--scope','user','zametno'];}
async function nativeClaude(c,action){
  // A custom Claude home can change the location written by the CLI. This
  // adapter targets the documented user scope in the supplied home only.
  if(process.env.CLAUDE_CONFIG_DIR)throw Object.assign(Error('Custom Claude profile: use the client command in that profile and install the skills manually.'),{notStarted:true});
  const child=spawnSync(c.claudeCli,nativeArgs(c,action),{cwd:c.home,env:{...process.env,HOME:c.home,USERPROFILE:c.home},encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:1024*1024,shell:false});
  if(child.error?.code==='ENOENT'||child.error?.code==='EACCES')throw Object.assign(Error('Claude Code CLI not found or not executable; install it or use the manual instructions.'),{notStarted:true});
  if(child.error||child.status!==0)throw Error('Claude Code registration did not finish. Verify the client settings before retrying.');
}
async function readOwner(c){
  const p=await readJson(c,c.state);
  if(p.exists&&!validOwner(c,p.data))throw Error('Unrecognized Zametno ownership record; verify manually.');
  return p;
}
export function planClient(options){
  const c=context(options);
  if(c.client==='copilot'&&process.env.COPILOT_HOME)throw Error('Custom Copilot profile: use the client UI and manual instructions.');
  return {client:c.client,scope:'user',config:c.config,entry:c.entry,skillsDirectory:c.skills,...(c.variant.native?{nativeCommand:[c.claudeCli,...nativeArgs(c,'install')]}:{}),applyRequired:true,notes:'Install the trusted shared runtime first. Client connection and approval are separate. No credentials or permissions are configured.'};
}
export async function inspectClient(options){
  const c=context(options),config=await readJson(c,c.config),owner=await readOwner(c),entry=entryOf(c,config.data),lock=await nullableStat(c.lock);
  let state='not_registered';
  if(lock)state='interrupted_registration';
  else if(owner.exists){const list=await readSkills(c,owner.data.skills);state=equivalentEntry(entry,owner.data.entry)&&list.every(x=>x.exists&&owner.data.skills.find(y=>y.name===x.name)?.digest===x.digest)?'registered':'changed';}
  else if(entry!==undefined)state='unowned';
  return {client:c.client,state,config:c.config,owned:owner.exists,connected:null,next:state==='registered'?'Restart/open the client and verify MCP tools and skill discovery.':state==='interrupted_registration'?'Inspect the interrupted operation; do not remove its lock until resolved.':'Use plan before install or review the client settings.'};
}
async function mutate(options,action){
  if(!options.apply)throw Error('No changes made. Run plan then repeat with --apply after the user approves this client.');
  const c=context(options);if(c.client==='copilot'&&process.env.COPILOT_HOME)throw Error('Custom Copilot profile: use the client UI and manual instructions.');if(options.runtimeDir&&action==='install')throw Error('Install requires the stable shared runtime, not a custom entry point.');
  await verifyPath(c,c.lock);await mkdir(dirname(c.lock),{recursive:true,mode:0o700});
  try{await mkdir(c.lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Registration already running or interrupted. Inspect the lock and client settings before retrying.');throw e;}
  let uncertain=false;const rollbacks=[];
  try{
    const config=await readJson(c,c.config),owner=await readOwner(c),oldEntry=entryOf(c,config.data),old=owner.exists?owner.data:null;
    if(old){if(!equivalentEntry(oldEntry,old.entry))refuse();}else if(oldEntry!==undefined)refuse();
    if(action==='uninstall'&&!old)return {client:c.client,state:'not_registered',runtimeRemoved:false};
    const wanted=action==='install'?await skillSources(c):[];
    if(action==='install'&&(!await nullableStat(c.entry.command)||!await nullableStat(c.entry.args[0])))throw Error('Shared runtime missing; install the verified bundle first.');
    const skills=await readSkills(c,[...(old?.skills??[]),...wanted]);
    for(const found of skills){const prior=old?.skills.find(x=>x.name===found.name);if(found.exists&&(!prior||prior.digest!==found.digest))refuse();if(prior&&!found.exists)refuse();}
    // Configuration changes, if needed. No overwrite of an existing same-name
    // entry regardless of whether the command happens to look identical.
    if(action==='uninstall'||!old){
      const target=action==='install'?c.entry:undefined;
      if(c.variant.native){
        uncertain=true;
        try{await nativeClaude(c,action)}catch(e){if(e.notStarted)uncertain=false;throw e;}
        const after=await readJson(c,c.config);
        if(target?!equivalentEntry(entryOf(c,after.data),target):entryOf(c,after.data)!==undefined)throw Error('Claude Code did not record the expected user-scoped change.');
        uncertain=false;
      }else{
        const data={...config.data,[c.variant.key]:{...servers(c,config.data)}};
        if(target)data[c.variant.key].zametno=target;else delete data[c.variant.key].zametno;
        await writeJson(c,c.config,data,config);
      }
      rollbacks.push(async()=>{
        const current=await readJson(c,c.config),entry=entryOf(c,current.data);
        if(target?!equivalentEntry(entry,target):entry!==undefined)throw Error('Configuration changed; manual recovery needed.');
        const data={...current.data,[c.variant.key]:{...servers(c,current.data)}};
        if(oldEntry===undefined)delete data[c.variant.key].zametno;else data[c.variant.key].zametno=oldEntry;
        await writeJson(c,c.config,data,current);
      });
    }
    for(const found of skills){
      const next=wanted.find(x=>x.name===found.name);
      if(next){if(next.digest===found.digest)continue;
        if(!found.exists){await verifyPath(c,found.folder);await mkdir(dirname(found.folder),{recursive:true,mode:0o700});await mkdir(found.folder,{mode:0o700});}
        try{await atomic(c,found.path,next.contents,{expected:found.raw??null,mode:found.mode??0o600});}
        catch(e){if(!found.exists)await rmdir(found.folder).catch(()=>{});throw e;}
        rollbacks.push(async()=>{if(sha(await readFile(found.path,'utf8'))!==next.digest)throw Error('Skill changed; manual recovery needed.');if(found.exists)await atomic(c,found.path,found.raw,{expected:next.contents,mode:found.mode});else{await rm(found.path);await rmdir(found.folder);}});
      }else if(found.exists){await rm(found.path);rollbacks.push(async()=>{await mkdir(found.folder,{recursive:true,mode:0o700});await atomic(c,found.path,found.raw,{expected:null,mode:found.mode});});await rmdir(found.folder);}
    }
    if(action==='install'){
      const data={schema:1,client:c.client,config:c.config,entry:old?.entry??c.entry,skills:wanted.map(({name,digest})=>({name,digest}))};await writeJson(c,c.state,data,owner);
    }else await rm(c.state);
    return {client:c.client,state:action==='install'?'registered':'not_registered',connected:null,runtimeRemoved:false,next:action==='install'?'Open a new client session; verify tools and approve its MCP trust prompt.':'Other client registrations and shared runtime were not removed.'};
  }catch(e){
    for(const undo of rollbacks.reverse())try{await undo()}catch{uncertain=true;}
    if(uncertain)throw Error('Registration may be partially changed. Lock retained. Inspect only this client before retrying. '+e.message);
    throw e;
  }finally{if(!uncertain)await rmdir(c.lock);}
}
export const registerClient=options=>mutate(options,'install');
export const unregisterClient=options=>mutate(options,'uninstall');

async function main(){
  const [action,...args]=process.argv.slice(2),opts={};
  for(let i=0;i<args.length;i++){
    if(args[i]==='--apply'){opts.apply=true;continue;}
    const key={'--client':'client','--home':'home','--claude-cli':'claudeCli'}[args[i]];
    if(!key||!args[i+1]||args[i+1].startsWith('--'))throw Error('Usage: client-registration.mjs plan|status|install|uninstall --client claude|copilot|cursor [--home PATH] [--claude-cli PATH] [--apply]');
    opts[key]=args[++i];
  }
  if(opts.client==='copilot'&&process.env.COPILOT_HOME)throw Error('Custom Copilot profile: use the client UI and manual instructions.');
  const fn={plan:planClient,status:inspectClient,install:registerClient,uninstall:unregisterClient}[action];
  if(!fn)throw Error('Use plan, status, install or uninstall.');
  console.log(JSON.stringify(await fn(opts),null,2));
}
if(process.argv[1]&&pathToFileURL(await realpath(resolve(process.argv[1])).catch(()=>resolve(process.argv[1]))).href===import.meta.url){try{await main()}catch(e){console.error(e.message);process.exitCode=1;}}
