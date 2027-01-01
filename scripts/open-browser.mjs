import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {win32} from 'node:path';
const run=promisify(execFile);

// The caller owns a local dashboard URL; no shell, arbitrary URL scheme, or
// project-provided command. A missing desktop opener is an ordinary fallback.
export function browserCommands(url,platform=process.platform,env=process.env){
 const parsed=new URL(url);
 if(parsed.protocol!=='http:'||parsed.hostname!=='127.0.0.1'||parsed.username||parsed.password)throw Error('Only local Zametno dashboard URLs can be opened');
 const safe=parsed.href;
 if(platform==='darwin')return [['/usr/bin/open',[safe]]];
 if(platform==='win32'){
  const system=win32.join(env.SystemRoot||'C:\\Windows','System32');
  if(!win32.isAbsolute(system))return [];
  return [[win32.join(system,'rundll32.exe'),[win32.join(system,'url.dll')+',FileProtocolHandler',safe]]];
 }
 if(platform==='linux')return [['/usr/bin/xdg-open',[safe]],['/usr/bin/gio',['open',safe]]];
 return [];
}
export async function openBrowser(url){
 for(const [command,args] of browserCommands(url)){
  try{await run(command,args,{windowsHide:true,timeout:5000,maxBuffer:16384});return true}catch{}
 }
 return false;
}
