// Build and verify a retained artifact from an exact, public git archive.
// This orchestrator resides outside the exported source; it is not shipped in the bundle.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile,rename,lstat} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
const opt=parseArgs({options:{source:{type:'string'},'source-sha':{type:'string'},'source-archive':{type:'string'},epoch:{type:'string'},out:{type:'string'},'node-archive':{type:'string'},offline:{type:'boolean'}},strict:true}).values;
const flags=['source','source-sha','source-archive','epoch','out'];
for(const key of flags)assert(opt[key],`--${key} is required`);
assert.match(opt['source-sha'],/^[a-f0-9]{40}$/);assert.match(opt.epoch,/^[0-9]+$/);
const source=resolve(opt.source),sourceTar=resolve(opt['source-archive']),out=resolve(opt.out),epoch=Number(opt.epoch);
assert(Number.isSafeInteger(epoch)&&epoch>0,'Invalid source date');
const pinData=JSON.parse(await readFile(join(source,'scripts/node-runtime-pins.json'),'utf8'));
const key=`${process.platform}-${process.arch}`,pin=pinData.archives[key],windows=process.platform==='win32';
assert(['darwin-arm64','darwin-x64','linux-x64','win32-x64'].includes(key),'Release builder requires an accepted native architecture');
assert.equal(process.version,`v${pinData.version}`,'Build must use the exact pinned Node version');
assert(pin&&/^[a-f0-9]{64}$/.test(pin.sha256));
const pkg=JSON.parse(await readFile(join(source,'package.json'),'utf8'));assert.equal(pkg.name,'zametno');
assert.equal(pkg.version,'0.9.0-rc.3','Unexpected source candidate version');
const bundleName=`Zametno-${pkg.version}-${windows?'Windows':process.platform==='darwin'?'macOS':'Linux'}-${process.arch}${windows?'-portable':''}`;
const python=windows?'python':'python3';
const script=fileURLToPath(new URL('./release-archive.py',import.meta.url));
const digest=async path=>{const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex')};
function execute(command,args,{cwd=source,timeout=420000,env=process.env}={}){
 const result=spawnSync(command,args,{cwd,timeout,env:{...env,NODE_OPTIONS:'',NODE_PATH:'',COPYFILE_DISABLE:'1'},stdio:'inherit'});
 if(result.error||result.status!==0)throw Error(`${command} failed: ${result.error?.message||result.status}`);
}
async function scan(dir,dependency=false){
 for(const ent of await readdir(dir,{withFileTypes:true})){
  const name=ent.name,dep=dependency||name==='node_modules';
  assert(!['.DS_Store','.lab-dev','.git','.env'].includes(name)&&!name.startsWith('._'),`Unexpected private/system file: ${name}`);
  assert(dep||!/roadmap/i.test(name),'Roadmap must not be included in a release');
  assert(ent.isFile()||ent.isDirectory(),`Unexpected link/special file: ${name}`);
  if(ent.isDirectory()&&!dep)await scan(join(dir,name),dep);
 }
}
if(await lstat(out).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e}))throw Error('Release output already exists; choose a fresh directory');
await mkdir(dirname(out),{recursive:true});
const work=await mkdtemp(join(dirname(out),'.zametno-release-candidate-'));
const output=join(work,'output');await mkdir(output);
try{
 // The source is extracted from git archive; node_modules was installed by the caller for acceptance only.
 await scan(source);
 execute(python,[script,'verify-source',sourceTar,source,opt['source-sha']]);
 let runtime=opt['node-archive']?resolve(opt['node-archive']):join(work,pin.name);
 if(!opt['node-archive']){
  const response=await fetch(`https://nodejs.org/dist/v${pinData.version}/${pin.name}`,{redirect:'error',signal:AbortSignal.timeout(180000)});
  assert(response.ok,`Official runtime archive HTTP ${response.status}`);
  const bytes=Buffer.from(await response.arrayBuffer());assert(bytes.length<100*1024*1024,'Unexpected Node archive size');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),pin.sha256,'Official runtime digest mismatch');await writeFile(runtime,bytes);
 }
 assert.equal(basename(runtime),pin.name);assert.equal(await digest(runtime),pin.sha256);
 const bundle=join(work,bundleName),archive=join(output,bundleName+(windows?'.zip':'.tar.gz'));
 execute(process.execPath,[join(source,'scripts/build-bundle.mjs'),'--out',bundle,'--node-archive',runtime,'--node-sha256',pin.sha256,...(opt.offline?['--offline']:[])]);
 const manifestSha256=await digest(join(bundle,'manifest.sha256'));
 const {verifyBundle}=await import(pathToFileURL(join(source,'scripts/bundle-integrity.mjs')).href);
 const meta=await verifyBundle(bundle,manifestSha256);assert.equal(meta.runtimeKind,'official');assert.equal(meta.version,pkg.version);assert.equal(meta.runtimeArchive.sha256,pin.sha256);
 // The metadata and every file of the exact archived payload are verified again after extraction.
 execute(python,[script,'pack',bundle,archive,String(epoch)]);
 const extracted=join(work,'extracted package тест');execute(python,[script,'unpack',archive,extracted,bundleName]);
 const unpacked=join(extracted,bundleName);await verifyBundle(unpacked,manifestSha256);
 let core;
 if(windows){
  execute(process.execPath,[join(source,'scripts/accept-platform.mjs'),'--bundle',unpacked,'--sha256',manifestSha256,'--output',join(output,'platform-portable.json')],{timeout:900000});
  core=JSON.parse(await readFile(join(output,'platform-portable.json'),'utf8'));
 }else{
  execute(process.execPath,[join(source,'scripts/accept-install.mjs'),'--bundle',unpacked,'--sha256',manifestSha256,'--output',join(output,'platform-install.json'),'--core-output',join(output,'platform-installed-core.json')],{timeout:900000});
  const installed=JSON.parse(await readFile(join(output,'platform-install.json'),'utf8'));
  assert.equal(installed.status,'pass');assert.equal(installed.manifestSha256,manifestSha256);
  core=JSON.parse(await readFile(join(output,'platform-installed-core.json'),'utf8'));
 }
 assert.equal(core.status,'pass');assert.equal(core.projectVersion,pkg.version);
 assert.equal(core.runtimeNode,`v${pinData.version}`);assert.deepEqual(core.engines.map(e=>e.name).sort(),['chromium','webkit']);assert(core.engines.every(e=>e.status==='pass'&&e.readyFramesPerProject===15));
 const archiveSha256=await digest(archive);
 const record={schema:1,sourceCommit:opt['source-sha'],sourceArchiveSha256:await digest(sourceTar),sourceDateEpoch:epoch,packageLockSha256:await digest(join(source,'package-lock.json')),projectVersion:pkg.version,platform:process.platform,arch:process.arch,runtime:meta.runtimeArchive,runtimeVersion:meta.nodeVersion,archive:basename(archive),archiveSha256,manifestPath:`${bundleName}/manifest.sha256`,manifestSha256,acceptance:'pass',scope:`official bundled Node; extracted ${windows?'portable Windows ZIP (no installer)':'installable POSIX tar.gz'}; synthetic disposable HOME; no real client registration or publication`};
 await writeFile(join(output,'SHA256SUMS'),`${archiveSha256}  ${basename(archive)}\n`);
 await writeFile(join(output,'MANIFEST-SHA256SUMS'),`${manifestSha256}  ${record.manifestPath}\n`);
 await writeFile(join(output,'release-provenance.json'),JSON.stringify(record,null,2)+'\n');
 await mkdir(dirname(out),{recursive:true});await rename(output,out);console.log(JSON.stringify(record,null,2));
}finally{await rm(work,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
