// Agent-side local discovery. No project instructions, lifecycle scripts, or config are executed.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {realpath,stat,lstat,readFile,readdir} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import http from 'node:http';
import https from 'node:https';

const exec=promisify(execFile);
const bounded=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const exists=async path=>lstat(path).then(()=>true).catch(e=>{if(e.code==='ENOENT'||e.code==='ENOTDIR')return false;throw e;});
const inside=(root,path)=>{const rest=relative(root,path);return rest===''||(!isAbsolute(rest)&&rest!=='..'&&!rest.startsWith('..'+sep));};
const files=['pnpm-lock.yaml','yarn.lock','package-lock.json','npm-shrinkwrap.json','bun.lock','bun.lockb'];
const managers={ 'pnpm-lock.yaml':'pnpm','yarn.lock':'yarn','package-lock.json':'npm','npm-shrinkwrap.json':'npm','bun.lock':'bun','bun.lockb':'bun'};
const scripts=['dev','start:dev','serve','start'];
const MAX_PACKAGES=64;

export function projectSlug(name,root){
  let base=String(name||basename(root)).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
  if(!/^[a-z]/.test(base))base='project-'+base;
  base=base.slice(0,37).replace(/-+$/,'')||'project';
  // Keep the generated label compatible with the project's strict public
  // scenario-key shape, without putting long identifiers or obvious
  // secret-bearing labels into board URLs or state files.
  if(/secret|token|password|passwd|api[- ]?key|bearer|private|credential|jwt|xox[baprs]-|cookie|session|auth|(?:^|[ -])sk-|gh[pousr]-|akia|\d{6}|[a-z0-9]{21}/i.test(base+'-'))base='project';
  const alphabet='abcdefghjkmnpqvw';
  const suffix=[...createHash('sha256').update(root).digest('hex').slice(0,8)].map(x=>alphabet[Number.parseInt(x,16)]).join('');
  return base+'-'+suffix;
}

async function manifest(root){
  const path=join(root,'package.json');
  try{
    // Do not follow symlinked manifests into another project or read unbounded files.
    const s=await lstat(path);
    if(!s.isFile()||s.size>256*1024)return null;
    const value=JSON.parse(await readFile(path,'utf8'));
    return value&&typeof value==='object'&&!Array.isArray(value)?value:null;
  }catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR'||e instanceof SyntaxError)return null;throw e;}
}

async function boundary(cwd){
  // Git checkout (including worktree) is the upper bound. Without Git, prefer
  // the closest package; never ascend to the home directory or filesystem root.
  let nearest=null,current=cwd;
  const home=await realpath(homedir()).catch(()=>homedir());
  for(let i=0;i<32&&current!==home&&dirname(current)!==current;i++){
    if(await exists(join(current,'.git')))return current;
    if(!nearest&&await manifest(current))nearest=current;
    current=dirname(current);
  }
  return nearest||cwd;
}

async function workspacePaths(root,pkg){
  const globs=Array.isArray(pkg?.workspaces)?pkg.workspaces:pkg?.workspaces?.packages;
  if(!Array.isArray(globs))return {paths:[],partial:await exists(join(root,'pnpm-workspace.yaml'))};
  const paths=new Set();let partial=false;
  // Direct paths and single-level glob segments only. Never recurse dynamically,
  // follow a link outside the checkout, or read ignored dependencies.
  for(const raw of globs.slice(0,32)){
    if(typeof raw!=='string'||raw.length>240||isAbsolute(raw)||/[\\{}!?\[\]]/.test(raw)){partial=true;continue;}
    const bits=raw.replace(/^\.\//,'').split('/').filter(Boolean);
    if(!bits.length||bits.length>5||bits.some(x=>x==='.'||x==='..'||x==='node_modules'||x.startsWith('.')||x.includes('*')&&x!=='*')){partial=true;continue;}
    let level=[root];
    for(const bit of bits){
      const next=[];
      for(const here of level){
        if(next.length>=MAX_PACKAGES){partial=true;break;}
        const entries=bit==='*'?(await readdir(here,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT'||e.code==='ENOTDIR')return [];throw e;})).filter(e=>e.isDirectory()&&!e.name.startsWith('.')&&e.name!=='node_modules').map(e=>e.name).sort():[bit];
        for(const entry of entries){
          if(next.length>=MAX_PACKAGES){partial=true;break;}
          const requested=join(here,entry);
          const s=await lstat(requested).catch(e=>{if(e.code==='ENOENT'||e.code==='ENOTDIR')return null;throw e;});
          if(!s?.isDirectory()||s.isSymbolicLink())continue;
          const path=await realpath(requested);
          if(inside(root,path))next.push(path);
        }
      }
      level=next;
    }
    for(const dir of level){if(paths.size>=MAX_PACKAGES){partial=true;break;}paths.add(dir);}
  }
  if(globs.length>32)partial=true;
  return {paths:[...paths],partial};
}

async function managerFor(root,app,pkg,rootPkg){
  const declared=pkg.packageManager??rootPkg?.packageManager;
  const declaredName=typeof declared==='string'?declared.match(/^(npm|pnpm|yarn|bun)@[^\s]+$/)?.[1]:null;
  const present=[];
  for(const dir of new Set([app,root]))for(const f of files)if(await exists(join(dir,f)))present.push(managers[f]);
  const unique=[...new Set(present)];
  if(declared!==undefined&&!declaredName)return {manager:null,reason:'unrecognized-package-manager'};
  if(unique.length>1||declaredName&&unique.length===1&&declaredName!==unique[0])return {manager:null,reason:'conflicting-lockfiles-or-manager'};
  return {manager:declaredName||unique[0]||null,...(!declaredName&&!unique.length?{reason:'package-manager-not-declared'}:{})};
}

export async function discover({cwd,inspectListeners=true}){
  const start=await realpath(cwd);
  if(!(await stat(start)).isDirectory())throw Error('Project cwd must be a directory');
  const root=await boundary(start);
  const rootPkg=await manifest(root);
  const dirs=new Set([root]);
  // Include local package ancestors along the selected cwd, not siblings except
  // explicitly declared workspaces. Non-JS projects use the reviewed runbook.
  for(let here=start;inside(root,here);here=dirname(here)){
    if(await manifest(here))dirs.add(here);
    if(here===root)break;
  }
  const expanded=await workspacePaths(root,rootPkg);expanded.paths.forEach(p=>dirs.add(p));
  const apps=[];
  for(const dir of dirs){
    const pkg=await manifest(dir);
    if(!pkg)continue;
    const choices=scripts.filter(key=>typeof pkg.scripts?.[key]==='string'&&pkg.scripts[key].trim());
    if(!choices.length)continue;
    const pm=await managerFor(root,dir,pkg,rootPkg);
    const project=projectSlug(typeof pkg.name==='string'?pkg.name:basename(dir),dir);
    apps.push({project,cwd:dir,manifest:join(dir,'package.json'),...pm,
      commands:choices.map(key=>({script:key,cwd:dir,
         argv:pm.manager?[pm.manager,'run',key]:null,reviewRequired:true,
         ...(['serve','start'].includes(key)?{purpose:'confirm-development-only'}:{})})),
      selectedDirectory:inside(dir,start),running:[]});
  }
  let listenerStatus='not-requested';
  if(inspectListeners&&apps.length){
    const found=await localListeners(apps.map(a=>a.cwd));
    listenerStatus=found.status;
    for(const app of apps)app.running=found.listeners.filter(x=>x.cwd===app.cwd).map(({cwd:_,...x})=>x);
  }
  // Existing process is only a candidate, not a proof of app identity or permission.
  const nested=apps.filter(a=>a.selectedDirectory&&a.cwd!==root).sort((a,b)=>b.cwd.length-a.cwd.length);
  const selection=apps.length===1?apps[0]:nested[0]??null;
  return {status:!apps.length?'manual-runbook':selection?'candidate':'choose-application',
    cwd:start,root,project:selection?.project||null,applications:apps,listenerStatus,
    workspaceCoverage:expanded.partial?'partial':'declared-workspaces-only',
    limits:'Read-only candidates. No scripts executed, no routes probed, no production or credentials. Review package script and runbook before any start.'};
}

export function parseListeners(raw){
  const out=[];let pid=null;
  for(const line of raw.split(/\r?\n/)){
    if(/^p\d+$/.test(line))pid=Number(line.slice(1));
    if(!pid||!line.startsWith('n'))continue;
    const match=line.slice(1).match(/^(127\.0\.0\.1|\[::1\]|\*|0\.0\.0\.0|\[::\]):(\d+)$/);
    if(!match)continue;
    const port=Number(match[2]);if(!bounded(port,1,65535))continue;
    const host=['[::1]','[::]'].includes(match[1])?'[::1]':'127.0.0.1';
    out.push({pid,port,host,wildcard:!['127.0.0.1','[::1]'].includes(match[1])});
  }
  return out;
}

async function localListeners(roots){
  if(process.platform!=='darwin'||typeof process.getuid!=='function')return {status:'unsupported',listeners:[]};
  const options={timeout:3000,maxBuffer:256*1024,encoding:'utf8'};
  let raw;
  try{raw=(await exec('/usr/sbin/lsof',['-nP','-a','-u',String(process.getuid()),'-iTCP','-sTCP:LISTEN','-Fpn'],options)).stdout;}
  catch(e){if(e.code===1&&!e.stdout&&!e.stderr)return {status:'checked',listeners:[]};return {status:'unavailable',listeners:[]};}
  const parsed=parseListeners(raw),pids=[...new Set(parsed.map(p=>p.pid))],locations=new Map();
  // lsof's cwd field is checked against canonical known application directories.
  // Never emit another application's command, cwd, or any of its arguments.
  for(let i=0;i<Math.min(pids.length,128);i+=8){
    await Promise.all(pids.slice(i,Math.min(i+8,128)).map(async pid=>{
      try{
        const {stdout}=await exec('/usr/sbin/lsof',['-a','-u',String(process.getuid()),'-p',String(pid),'-d','cwd','-Fn'],options);
        const dir=stdout.split('\n').find(line=>line.startsWith('n'))?.slice(1);
        if(dir){const cwd=await realpath(dir);if(roots.includes(cwd))locations.set(pid,cwd);}
      }catch{}
    }));
  }
  const seen=new Set(),listeners=[];
  for(const item of parsed){
    const cwd=locations.get(item.pid),identity=item.pid+':'+item.host+':'+item.port;
    if(!cwd||seen.has(identity))continue;seen.add(identity);
    listeners.push({...item,cwd,url:'http://'+item.host+':'+item.port+'/'});
  }
  return {status:pids.length>128?'partial':'checked',listeners};
}

export async function probe(url,{timeoutMs=2500,method='HEAD'}={}){
  const target=new URL(url);
  if(!['http:','https:'].includes(target.protocol)||!['127.0.0.1','localhost','[::1]'].includes(target.hostname)||target.username||target.password||target.search||target.hash)
    throw Error('Probe requires an explicit local HTTP(S) route without credentials, query, or fragment');
  if(!bounded(timeoutMs,100,10000)||!['HEAD','GET'].includes(method))throw Error('Invalid probe parameters');
  const transport=target.protocol==='https:'?https:http;
  return new Promise(resolve=>{
    let done=false,request;const finish=data=>{if(done)return;done=true;clearTimeout(timer);request?.destroy();resolve(data);};
    const timer=setTimeout(()=>finish({status:'unreachable',ready:false,reason:'timeout'}),timeoutMs);
    request=transport.request(target,{method,agent:false,
       // Resolve localhost to loopback instead of consulting external DNS.
       ...(target.hostname==='localhost'?{lookup:(_,opts,cb)=>cb(null,opts.all?[{address:'127.0.0.1',family:4}]:'127.0.0.1',4)}:{})},res=>{
      const code=res.statusCode,ready=code>=200&&code<300;
      finish({status:ready?'responding':'not-ready',ready,httpStatus:code,
        reason:ready?'http-success':code>=300&&code<400?'redirect-not-followed':code===405||code===501?'method-not-supported':'http-error',
        contentType:typeof res.headers['content-type']==='string'?res.headers['content-type'].split(';')[0].slice(0,80):null,
        limits:'HTTP response only; verify this is the intended test application.'});
    });
    request.on('error',e=>finish({status:'unreachable',ready:false,reason:typeof e.code==='string'?e.code:'connection-error'}));
    request.end();
  });
}

export function summarizeBoard(data,id,now=Date.now()){
  // Consume the direct get_live_state structured payload, not a screenshot or
  // the proposed pane list returned by open_live_workspace.
  const state=data?.structuredContent??data;
  if(!/^[a-f0-9]{16}$/.test(id)||state?.id!==id||typeof state.connected!=='boolean'||!Array.isArray(state.panes)||state.panes.length<1||state.panes.length>24||new Set(state.panes.map(p=>p?.id)).size!==state.panes.length)
    throw Error('Board state does not match the live workspace');
  const fresh=value=>Number.isFinite(value)&&value<=now+2000&&now-value<30000;
  const connected=state.connected&&fresh(state.updated);
  const panes=state.panes.map(p=>{
    if(!bounded(p?.id,1,Number.MAX_SAFE_INTEGER)||!bounded(p.width,240,2560)||!bounded(p.height,320,2160))throw Error('Invalid pane dimensions');
    const status=['ready','loading','error'].includes(p.state)?p.state:'unknown';
    const measured=Number.isFinite(p.measuredAt)&&p.measuredAt>0&&p.measuredAt<=now+2000;
    const ready=connected&&status==='ready'&&measured;
    const limits=[];
    if(!connected)limits.push('board-disconnected-or-stale');
    if(status!=='ready')limits.push(status==='error'?'page-unavailable':'awaiting-page');
    else if(!measured)limits.push('measurement-unavailable');
    if(p.limited===true)limits.push('limited-coverage');
    if(measured&&!fresh(p.measuredAt))limits.push('older-measurement');
    if(p.excluded===true)limits.push('excluded-from-sync');
    return {id:p.id,width:p.width,height:p.height,status,ready,limits};
  });
  const ready=panes.filter(p=>p.ready).length;
  return {id,connected,total:panes.length,ready,fullyMeasured:panes.filter(p=>p.ready&&!p.limits.includes('limited-coverage')&&!p.limits.includes('older-measurement')).length,
     status:!connected?'unconfirmed':ready===panes.length?'ready':'partial',panes};
}

async function stdin(){
  let bytes=0,parts=[];for await(const chunk of process.stdin){bytes+=chunk.length;if(bytes>1024*1024)throw Error('Board payload too large');parts.push(chunk);}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
async function main(){
  const [action,...rest]=process.argv.slice(2);
  const opts={};
  if(rest.length%2)throw Error('Use flag/value pairs');
  const valid={discover:['--cwd'],probe:['--url','--timeout-ms','--method'],board:['--id']};
  if(!valid[action])throw Error('Usage: project-discovery.mjs discover --cwd PATH | probe --url LOCAL_URL | board --id BOARD_ID < state.json');
  for(let i=0;i<rest.length;i+=2){
    if(!valid[action].includes(rest[i])||Object.hasOwn(opts,rest[i]))throw Error('Unknown or repeated flag');
    opts[rest[i]]=rest[i+1];
  }
  let result;
  if(action==='discover')result=await discover({cwd:opts['--cwd']??process.cwd()});
  if(action==='probe')result=await probe(opts['--url'],{timeoutMs:opts['--timeout-ms']===undefined?2500:Number(opts['--timeout-ms']),method:opts['--method']??'HEAD'});
  if(action==='board')result=summarizeBoard(await stdin(),opts['--id']);
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(await realpath(resolve(process.argv[1])).catch(()=>resolve(process.argv[1]))).href===import.meta.url)main().catch(e=>{
  process.stderr.write('Zametno discovery: '+String(e.message).split('\n')[0].slice(0,300)+'\n');process.exitCode=1;
});
