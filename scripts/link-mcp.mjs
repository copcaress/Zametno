import {mkdir,symlink,rename,lstat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

if(Number(process.versions.node.split('.')[0])<22) throw Error('Node >=22 required');
const dir=join(homedir(),'.local/share/zametno');
await mkdir(dir,{recursive:true,mode:0o700});
// Legacy source helper must not overwrite the transactional installer's aliases.
for(const marker of ['install-state.json','transaction.json','installer.lock']){
  const state=await lstat(join(dir,marker)).catch(e=>{if(e.code!=='ENOENT')throw e});
  if(state)throw Error('Use scripts/installer.mjs to update or recover a managed Zametno runtime.');
}
for(const [name,target] of [['runtime',fileURLToPath(new URL('../',import.meta.url))],['node',process.execPath]]){
  const file=join(dir,name);
  const old=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e});
  if(old&&!old.isSymbolicLink())throw Error('Refusing to overwrite '+file);
  const tmp=file+'.'+process.pid;
  await symlink(target,tmp);
  await rename(tmp,file);
}
