import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,lstat,open,link,unlink} from 'node:fs/promises';
import {request} from 'node:http';
import {createConnection} from 'node:net';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {instance,version} from '../identity.mjs';
import {userStateDir} from './state-paths.mjs';
import {openBrowser} from './open-browser.mjs';
import {protectWindowsPrivateDirectory,assertWindowsPrivatePaths,assertWindowsPrivatePath} from './windows-private-state.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const host='127.0.0.1';
const port=Number(process.env.PORT||53780);
const url='http://'+host+':'+port+'/';
const base=resolve(process.env.ZAMETNO_SESSION_DIR||join(userStateDir(),'sessions'));
const directory=join(base,instance,String(port));
const recordPath=join(directory,'session.json');
const logPath=join(directory,'server.log');
const safeToken=/^[a-f0-9]{64}$/;
function validatePort(){
 if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22+ is required; use the complete release bundle.');
 if((process.env.PORT&&!/^\d{1,5}$/.test(process.env.PORT))||!Number.isInteger(port)||port<1024||port>65535)throw Error('PORT must be an integer from 1024 to 65535');
}
function privateFile(stat,kind){
 if(!(kind==='directory'?stat.isDirectory():stat.isFile()))throw Error('Session state is not a regular '+kind);
 if(process.getuid&&((stat.mode&0o077)!==0||stat.uid!==process.getuid()))throw Error('Session state is not private or belongs to another user');
}
async function readRecord(){
 let f;
 try{
  privateFile(await lstat(directory),'directory');
  privateFile(await lstat(recordPath),'file');
  await assertWindowsPrivatePaths([{path:directory,kind:'directory'},{path:recordPath,kind:'file'}]);
  f=await open(recordPath,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  const stat=await f.stat();
  privateFile(stat,'file');
  if(stat.size>1024)throw Error('Session record is too large');
  let data;try{data=JSON.parse(await f.readFile('utf8'))}catch{throw Error('Invalid session ownership record')}
  if(data.schema!==1||data.instance!==instance||data.port!==port||!safeToken.test(data.token))throw Error('Session record does not match this installation');
  return data;
 }catch(e){if(e.code==='ENOENT')return null;throw e}
 finally{await f?.close()}
}
async function createRecord(){
 const existing=await readRecord();
 if(existing)return existing;
 await mkdir(directory,{recursive:true,mode:0o700});
 privateFile(await lstat(directory),'directory');
 await protectWindowsPrivateDirectory(directory);
 const record={schema:1,instance,port,token:randomBytes(32).toString('hex')};
 const temp=join(directory,'session-'+randomBytes(8).toString('hex')+'.tmp');
 const handle=await open(temp,'wx',0o600);
 try{
  try{
   await assertWindowsPrivatePath(temp);
   await handle.writeFile(JSON.stringify(record));
   await handle.sync();
  }finally{await handle.close()}
  // Atomic create-if-absent: interrupted writes are never visible as ownership
  // records, and concurrent launches use the same capability. No PID signals.
  try{await link(temp,recordPath)}catch(e){if(e.code!=='EEXIST')throw e}
 }finally{await unlink(temp).catch(()=>{})}
 const current=await readRecord();
 if(!current)throw Error('Session state disappeared; retry');
 return current;
}
function jsonRequest(path,{method='GET',token}={}){
 return new Promise(resolve=>{
  let settled=false,after;
  const done=value=>{if(settled)return;settled=true;clearTimeout(after);resolve(value)};
  const req=request({host,port,path,method,agent:false,headers:{accept:'application/json',...(token?{authorization:'Bearer '+token}:{})}},res=>{
   let bytes=0;const chunks=[];
   res.on('data',chunk=>{bytes+=chunk.length;if(bytes>4096){done(null);res.destroy()}else chunks.push(chunk)});
   res.on('error',()=>done(null));
   res.on('end',()=>{if(res.statusCode!==200)return done(null);try{done(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{done(null)}});
  });
  req.on('error',()=>done(null));
  after=setTimeout(()=>{done(null);req.destroy()},1200);
  req.end();
 });
}
function tcpProbe(){
 return new Promise(resolve=>{
  let complete=false;
  const socket=createConnection({host,port});
  const timer=setTimeout(()=>done('unavailable'),800);
  function done(state){if(complete)return;complete=true;clearTimeout(timer);socket.destroy();resolve(state)}
  socket.once('connect',()=>done('occupied'));
  socket.once('error',e=>done(e.code==='ECONNREFUSED'?'stopped':'unavailable'));
 });
}
async function health(){
 const h=await jsonRequest('/api/health');
 if(h?.name==='zametno'&&h?.instance===instance&&h.version===version)return {state:'running',url,version,instance};
 const state=await tcpProbe();
 if(state==='occupied'&&h?.name==='zametno')return {state,url,managed:false,reason:'Another Zametno installation is listening. Stop it using its original launcher.',otherVersion:typeof h.version==='string'?h.version.slice(0,40):undefined};
 return {state,url,managed:false,...(state==='occupied'?{reason:'Port is already in use; no process was stopped.'}:state==='unavailable'?{reason:'Cannot establish whether the port is free.'}:{})};
}
async function ownedStatus(record){
 if(!record)return false;
 const s=await jsonRequest('/api/session-control',{token:record.token});
 return s?.owned===true&&s.instance===instance;
}
async function status(){
 const result=await health();
 if(result.state!=='running')return result;
 try{const record=await readRecord();return {...result,managed:await ownedStatus(record)}}catch{return {...result,managed:false,reason:'Session ownership record is unreadable; stop with the original launcher.'}}
}
async function spawnManaged(record){
 try{privateFile(await lstat(logPath),'file')}catch(e){if(e.code!=='ENOENT')throw e}
 const fd=await open(logPath,constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|(constants.O_NOFOLLOW||0),0o600);
 let child,spawnError;
 try{
  privateFile(await fd.stat(),'file');
  await assertWindowsPrivatePath(logPath);
  child=spawn(process.execPath,[join(root,'server.mjs')],{
   cwd:root,env:{...process.env,ZAMETNO_MANAGED_TOKEN:record.token},detached:true,windowsHide:true,stdio:['ignore',fd.fd,fd.fd]
  });
  // Wait for spawn/error so failures are surfaced and never become unhandled.
  await new Promise(resolve=>{child.once('spawn',resolve);child.once('error',e=>{spawnError=e;resolve()})});
  child.unref();
 }finally{await fd.close()}
 const until=Date.now()+15000;
 for(;Date.now()<until;){
  const found=await health();
  if(found.state==='running'){
   if(!await ownedStatus(record))return {...found,managed:false,reason:'An unmanaged matching server is already active. No process was stopped.'};
   return {...found,managed:true};
  }
  if(found.state==='occupied'&&(child.exitCode!==null||child.signalCode!==null))break;
  if(spawnError)break;
  await delay(180);
 }
 const found=await health();
 if(found.state==='occupied')return found;
 return {state:'unavailable',url,managed:false,reason:'Service did not become ready. See '+logPath};
}
async function start(noOpen){
 let found=await status();
 if(found.state==='stopped'){
  const record=await createRecord();
  // Another launch might have reached readiness during record creation.
  const second=await health();
  found=second.state==='stopped'?await spawnManaged(record):second.state==='running'?{...second,managed:await ownedStatus(record)}:second;
 }
 if(found.state==='running'){
  const browserOpened=noOpen?false:await openBrowser(url);
  return {...found,browserOpened,...(!noOpen&&!browserOpened?{browserHint:'Open the URL manually.'}:{})};
 }
 return found;
}
async function stop(){
 const found=await status();
 if(found.state==='stopped')return found;
 if(found.state!=='running')return found;
 const record=await readRecord().catch(()=>null);
 if(!found.managed||!record)return {state:'occupied',url,managed:false,reason:'This server is not owned by the launcher. Stop it from its original terminal or launcher.'};
 // Re-check the exact instance and capability on the actual shutdown request.
 // Never signal a stored PID or kill a listener merely because of its port.
 const response=await jsonRequest('/api/session-control',{method:'POST',token:record.token});
 if(response?.ok!==true||response.instance!==instance)return {state:'unavailable',url,managed:true,reason:'The owned server did not acknowledge shutdown. No force-stop attempted.'};
 const until=Date.now()+5000;
 while(Date.now()<until){
  const s=await tcpProbe();
  if(s==='stopped')return {state:'stopped',url,managed:true};
  await delay(180);
 }
 return {state:'unavailable',url,managed:false,reason:'Shutdown acknowledged, but the port did not become free. No other listener was stopped.'};
}
async function main(){
 const {positionals,values}=parseArgs({allowPositionals:true,options:{json:{type:'boolean'},'no-open':{type:'boolean'}}});
 const action=positionals[0];
 if(positionals.length!==1||!['start','stop','status'].includes(action))throw Error('Usage: session.mjs start [--no-open] [--json] | stop [--json] | status [--json]');
 validatePort();
 const result=await (action==='start'?start(values['no-open']):action==='stop'?stop():status());
 if(values.json)console.log(JSON.stringify(result));
 else if(result.state==='running')console.log('Zametno: '+result.url+(result.browserHint?' ('+result.browserHint+')':'')+(result.managed?'':' (running outside this launcher)'));
 else if(result.state==='stopped')console.log('Zametno stopped: '+result.url);
 else console.error(result.reason||('Zametno: '+result.state));
 if(action==='stop'?result.state!=='stopped':result.state!=='running')process.exitCode=1;
}
main().catch(e=>{
 // Do not include an ownership secret in diagnostics, even on corrupt state.
 const message=String(e.message||e).replace(/\b[a-f0-9]{64}\b/g,'[redacted]');
 if(process.argv.includes('--json'))console.log(JSON.stringify({state:'unavailable',url,managed:false,reason:message}));else console.error(message);
 process.exitCode=1;
});
