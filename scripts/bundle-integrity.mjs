import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

export const DIGEST=/^[a-f0-9]{64}$/;
export const SUMS='manifest.sha256';
export const METADATA='manifest.json';
export const binaryName=process.platform==='win32'?'node.exe':'node';
export function digest(data){return createHash('sha256').update(data).digest('hex')}
export async function fileDigest(file){
  const h=createHash('sha256');
  for await(const chunk of createReadStream(file))h.update(chunk);
  return h.digest('hex');
}
export function safeRelative(p){
  return !!p&&!p.startsWith('/')&&!p.includes('\\')&&!/[\x00-\x1f\x7f]/.test(p)&&p.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!part.includes(':'));
}
async function directoryFiles(root,rel=''){
  const result=[];
  for(const entry of await readdir(join(root,rel),{withFileTypes:true})){
    const key=rel?`${rel}/${entry.name}`:entry.name;
    if(!safeRelative(key))throw Error(`Unsafe bundle path: ${key}`);
    if(entry.isDirectory())result.push(...await directoryFiles(root,key));
    else if(entry.isFile())result.push(key);
    else throw Error(`Bundle must not contain links or special files: ${key}`);
  }
  return result;
}
export async function listFiles(dir){
  const root=await lstat(dir);if(!root.isDirectory()||root.isSymbolicLink())throw Error('Bundle must be a real directory');
  return (await directoryFiles(dir)).filter(p=>p!==SUMS).sort();
}
export async function sealBundle(dir,meta){
  await writeFile(join(dir,METADATA),JSON.stringify(meta,null,2)+'\n');
  const lines=[];
  for(const name of await listFiles(dir))lines.push(`${await fileDigest(join(dir,name))}  ${name}`);
  const sums=lines.join('\n')+'\n';
  await writeFile(join(dir,SUMS),sums);
  return digest(sums);
}
export async function verifyBundle(dir,expected,{platform=process.platform,arch=process.arch}={}){
  if(!DIGEST.test(expected??''))throw Error('A trusted --sha256 for manifest.sha256 is required');
  const root=resolve(dir), files=await listFiles(root);
  const sumInfo=await lstat(join(root,SUMS));if(!sumInfo.isFile()||sumInfo.isSymbolicLink()||sumInfo.size>2_000_000)throw Error('Invalid checksum manifest');
  const raw=await readFile(join(root,SUMS),'utf8');if(digest(raw)!==expected)throw Error('Checksum manifest does not match the trusted digest');
  const map=new Map();
  for(const line of raw.trimEnd().split('\n')){
    const m=/^([a-f0-9]{64})  (.+)$/.exec(line);if(!m||!safeRelative(m[2])||map.has(m[2])||m[2]===SUMS)throw Error('Invalid or duplicate checksum entry');
    map.set(m[2],m[1]);
  }
  if(files.length!==map.size||files.some(name=>!map.has(name)))throw Error('Bundle files differ from the checksum manifest');
  for(const name of files)if(await fileDigest(join(root,name))!==map.get(name))throw Error(`Bundle checksum mismatch: ${name}`);
  for(const key of [METADATA,platform==='win32'?'node.exe':'node','app/package.json','app/package-lock.json','app/mcp.mjs','app/server.mjs','app/scripts/installer.mjs','app/plugin/.agents/plugins/marketplace.json'])if(!map.has(key))throw Error(`Missing bundle member: ${key}`);
  const meta=JSON.parse(await readFile(join(root,METADATA),'utf8'));
  if(meta.schema!==1||meta.name!=='zametno'||!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(meta.version)||!/^\d+\.\d+\.\d+$/.test(meta.nodeVersion)||!['official','development'].includes(meta.runtimeKind))throw Error('Invalid bundle metadata');
  if(meta.runtimeKind==='official'&&platform==='win32'){for(const name of ['start.cmd','stop.cmd','WINDOWS-PORTABLE.txt','NODE-LICENSE.txt'])if(!map.has(name))throw Error('Missing Windows portable member: '+name)}
  if(meta.platform!==platform||meta.arch!==arch)throw Error(`Wrong architecture: bundle ${meta.platform}/${meta.arch}; host ${platform}/${arch}`);
  const pkg=JSON.parse(await readFile(join(root,'app/package.json'),'utf8'));
  const plugin=JSON.parse(await readFile(join(root,'app/plugin/plugins/zametno/.codex-plugin/plugin.json'),'utf8'));
  if(pkg.name!=='zametno'||pkg.version!==meta.version||plugin.name!=='zametno'||plugin.version!==meta.version)throw Error('Package/plugin version mismatch');
  return meta;
}
