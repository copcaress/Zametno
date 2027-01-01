import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const bundled='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
let cli=process.env.CODEX_CLI||'codex';
if(!process.env.CODEX_CLI&&process.platform==='darwin'&&existsSync(bundled)){
  const probe=spawnSync(cli,['--version'],{stdio:'ignore'});
  if(probe.error?.code==='ENOENT')cli=bundled;
}
function run(command,args){
  const child=spawnSync(command,args,{cwd:root,stdio:'inherit'});
  if(child.error)throw child.error;
  if(child.status!==0)throw Error(command+' exited with '+child.status);
}
run(process.execPath,[resolve(root,'scripts/link-mcp.mjs')]);
run(cli,['plugin','marketplace','add',resolve(root,'plugin')]);
run(cli,['plugin','add','zametno@zametno-local']);
