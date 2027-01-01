// Existing source-checkout entry point. End users should instead launch a
// verified, versioned package's install.command (no system Node/npm required).
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {buildBundle} from './build-bundle.mjs';
import {install,parse} from './installer.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
let temp;
try{
  const {options}=parse(['install',...process.argv.slice(2)]);
  if(!options.bundle){
    console.error('Local development setup (not a portable release). To install an official bundle pass --bundle and its trusted --sha256.');
    temp=await mkdtemp(join(tmpdir(),'zametno-source-install-'));
    const bundle=await buildBundle(join(temp,'bundle'),{developmentRuntime:true,depsDir:join(root,'node_modules')});
    Object.assign(options,{bundle:bundle.bundle,sha256:bundle.sha256,allowDevelopment:true});
  }
  console.log(JSON.stringify(await install(options),null,2));
}catch(e){console.error(e.message);if(e.action)console.error(e.action);process.exitCode=1}
finally{if(temp)await rm(temp,{recursive:true,force:true})}
