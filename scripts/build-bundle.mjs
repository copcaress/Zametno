import {spawnSync} from 'node:child_process';
import {copyFile,cp,lstat,mkdir,readFile,realpath,readdir,rename,rm,writeFile,chmod,mkdtemp} from 'node:fs/promises';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {binaryName,fileDigest,sealBundle,verifyBundle} from './bundle-integrity.mjs';
const source=fileURLToPath(new URL('../',import.meta.url));
const pins=JSON.parse(await readFile(join(source,'scripts/node-runtime-pins.json'),'utf8'));
const executable=(cmd,args,opts={})=>{
  const r=spawnSync(cmd,args,{timeout:240000,maxBuffer:160*1024*1024,...opts});
  if(r.error||r.status!==0)throw Error(`${cmd} failed: ${r.error?.message||String(r.stderr??'').trim().slice(-800)||r.status}`);
  return r.stdout;
};
const exists=path=>lstat(path).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e});
const wrapper=`#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
if [ "$#" -lt 2 ] || [ "$1" != '--sha256' ]; then echo 'Usage: install.command --sha256 <trusted manifest.sha256 digest> [installer options]' >&2; exit 2; fi
DIGEST=$2; shift 2
case "$DIGEST" in *[!0-9a-f]*|'') echo 'Invalid SHA-256' >&2; exit 2;; esac
[ "\${#DIGEST}" -eq 64 ] || exit 2
cd "$ROOT"
if command -v shasum >/dev/null 2>&1; then
  ACTUAL=$(shasum -a 256 manifest.sha256 | awk '{print $1}')
  [ "$ACTUAL" = "$DIGEST" ] || { echo 'Untrusted checksum manifest' >&2; exit 1; }
  shasum -a 256 -c manifest.sha256 >/dev/null
elif command -v sha256sum >/dev/null 2>&1; then
  ACTUAL=$(sha256sum manifest.sha256 | awk '{print $1}')
  [ "$ACTUAL" = "$DIGEST" ] || { echo 'Untrusted checksum manifest' >&2; exit 1; }
  sha256sum -c manifest.sha256 >/dev/null
else echo 'Missing SHA-256 verification utility' >&2; exit 1; fi
unset NODE_OPTIONS NODE_PATH
exec "$ROOT/node" "$ROOT/app/scripts/installer.mjs" install --bundle "$ROOT" --sha256 "$DIGEST" "$@"
`;
async function copySource(dest){
  await mkdir(dest,{recursive:true});
  for(const entry of await readdir(source,{withFileTypes:true})){
    if(entry.isFile()&&(/\.mjs$/.test(entry.name)||/\.(?:command|cmd|sh)$/.test(entry.name)||['package.json','package-lock.json','README.md','README.ru.md','LICENSE'].includes(entry.name)))await cp(join(source,entry.name),join(dest,entry.name));
    else if(entry.isDirectory()&&['plugin','public','scripts','docs'].includes(entry.name))await cp(join(source,entry.name),join(dest,entry.name),{recursive:true,filter:p=>!/(?:^|[\\/])(?:\.DS_Store|node_modules|\.lab-dev|\.env)(?:$|[\\/])/.test(relative(join(source,entry.name),p))});
  }
}
async function prepareRuntime(stage,options){
  const target=join(stage,binaryName);
  if(options.developmentRuntime){
    if(options.nodeArchive||options.nodeSha256)throw Error('Development runtime and official archive are mutually exclusive');
    const host=await realpath(process.execPath);
    // Homebrew and other system Node builds may depend on adjacent libraries.
    // A development bundle is deliberately local: preserve the actual working
    // runtime path instead of pretending its relocated executable is portable.
    if(process.platform==='win32')await copyFile(host,target);
    else{const quoted="'"+host.replaceAll("'","'\"'\"'")+"'";await writeFile(target,`#!/bin/sh\nexec ${quoted} "$@"\n`,{mode:0o755});}
    await chmod(target,0o755);
    return {nodeVersion:process.versions.node,runtimeKind:'development',runtimeArchive:null};
  }
  const pin=pins.archives[`${process.platform}-${process.arch}`];
  if(!pin)throw Error(`No pinned Node release for ${process.platform}/${process.arch}`);
  if(!options.nodeArchive||basename(options.nodeArchive)!==pin.name||options.nodeSha256!==pin.sha256)throw Error(`Provide official ${pin.name} and --node-sha256 ${pin.sha256} from ${pins.source}`);
  const archive=resolve(options.nodeArchive);
  if(await fileDigest(archive)!==pin.sha256)throw Error('Official Node archive checksum mismatch');
  const dirname=pin.name.replace(/\.(?:tar\.gz|zip)$/,'');
  const binary=process.platform==='win32'?`${dirname}/node.exe`:`${dirname}/bin/node`;
  // Extract exactly the expected members from the pinned archive, never its paths.
  await writeFile(target,executable('tar',['-xOf',archive,binary]));await chmod(target,0o755);
  await writeFile(join(stage,'NODE-LICENSE.txt'),executable('tar',['-xOf',archive,`${dirname}/LICENSE`]));
  const probe=JSON.parse(String(executable(target,['-p','JSON.stringify({version:process.versions.node,platform:process.platform,arch:process.arch})'],{env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}})));
  if(probe.version!==pins.version||probe.platform!==process.platform||probe.arch!==process.arch)throw Error('Pinned Node runtime does not match this host');
  return {nodeVersion:probe.version,runtimeKind:'official',runtimeArchive:{name:pin.name,sha256:pin.sha256,source:pins.source}};
}
export async function buildBundle(out,options={}){
  const dest=resolve(out);if(await exists(dest))throw Error('Bundle output already exists; choose a fresh directory');
  await mkdir(dirname(dest),{recursive:true});
  const stage=await mkdtemp(join(dirname(dest),'.zametno-bundle-'));
  try{
    const runtime=await prepareRuntime(stage,options), app=join(stage,'app');await copySource(app);
    if(options.depsDir){
      if(!options.developmentRuntime)throw Error('Existing dependencies are only allowed for explicitly non-portable development bundles');
      await cp(await realpath(options.depsDir),join(app,'node_modules'),{recursive:true,dereference:true,filter:p=>!/(?:^|[\\/])\.bin(?:$|[\\/])/.test(p)});
    }else{
      executable(process.platform==='win32'?'npm.cmd':'npm',['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund',...(options.offline?['--offline']:[])],{cwd:app,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:'',PATH:stage+(process.platform==='win32'?';':':')+(process.env.PATH??''),PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:'1'}});
    }
    await rm(join(app,'node_modules','.bin'),{recursive:true,force:true});
    if(process.platform!=='win32')await writeFile(join(stage,'install.command'),wrapper,{mode:0o755});
    const pkg=JSON.parse(await readFile(join(app,'package.json'),'utf8'));
    const meta={schema:1,name:'zametno',version:pkg.version,platform:process.platform,arch:process.arch,...runtime};
    const sha256=await sealBundle(stage,meta);await verifyBundle(stage,sha256);
    await rename(stage,dest);
    return {bundle:dest,sha256,...meta};
  }catch(error){await rm(stage,{recursive:true,force:true});throw error}
}
function cliArgs(argv){const out={};for(let i=0;i<argv.length;i++){
  const key=argv[i];if(['--development-runtime','--offline'].includes(key)){out[key.slice(2).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=true;continue}
  if(!['--out','--node-archive','--node-sha256','--deps-dir'].includes(key)||!argv[i+1]||argv[i+1].startsWith('--'))throw Error(`Unknown or missing argument ${key}`);
  out[key.slice(2).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=argv[++i];
}if(!out.out)throw Error('--out is required');return out}
if(process.argv[1]&&pathToFileURL(await realpath(resolve(process.argv[1])).catch(()=>resolve(process.argv[1]))).href===import.meta.url){try{const options=cliArgs(process.argv.slice(2));console.log(JSON.stringify(await buildBundle(options.out,options),null,2))}catch(e){console.error(e.message);process.exitCode=1}}
