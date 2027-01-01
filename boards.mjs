import {scenarioStore} from './scenarios.mjs';
import http from 'node:http';
import https from 'node:https';
import {createHash,randomBytes} from 'node:crypto';
import {userStateDir} from './scripts/state-paths.mjs';
import {join} from 'node:path';
import {mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {localURL} from './live.mjs';
import {profiles} from './public/profiles.mjs';

import {agentAction} from './scenario-agent.mjs';
export const scenarioAction=(id,args)=>agentAction(get(id),args);
const boards=new Map();
const assets={'button-feedback.mjs':'text/javascript','button-feedback.css':'text/css','locale.mjs':'text/javascript','scenario-consent.mjs':'text/javascript','scenario-runner.mjs':'text/javascript','zametno.png':'image/png','favicon.png':'image/png','devices.js':'text/javascript','board.html':'text/html','ui.css':'text/css','board.css':'text/css','board.mjs':'text/javascript','tour.css':'text/css','tour.mjs':'text/javascript',
  'verify.mjs':'text/javascript','selection.mjs':'text/javascript','profiles.mjs':'text/javascript','audit.mjs':'text/javascript','mirror.mjs':'text/javascript'};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function send(res,status,value,type='application/json'){
 res.writeHead(status,{...headers,'Content-Type':type==='image/png'?type:type+'; charset=utf-8'});
 res.end(type==='application/json'?JSON.stringify(value):value);
}
function get(id){
 const b=boards.get(id);
 if(!b)throw Error('Стенд закрыт или истёк срок сессии');
 return b;
}
export function boardScenarios(id,permissions){
 const b=get(id);
 const store=scenarioStore({project:b.project,origin:b.target.origin},permissions);
 return {...store,enable(){
   // Explicit opt-in for this server only. Revalidate on each dashboard load.
   if(b.target.pathname.startsWith('//'))throw Error('Invalid scenario path');
   b.scenarioLoad=store.load;
 }};
}
function dashboardURL(b){return b.origin+b.prefix+'board.html'}
export function boardState(id){
 const b=get(id);
 // The browser board has its own ephemeral origin, not the control API port.
 // Recover the same server-owned link even before the browser connects.
 return {id,project:b.project,updated:b.updated,connected:!!b.updated&&Date.now()-b.heartbeat<30000,
   ...(b.state||{panes:b.panes,selected:null}),dashboard:dashboardURL(b)};
}
export function reveal(id,findingId){
 const b=get(id);
 if(!boardState(id).connected||!b.state.panes.some(p=>p.issues.some(f=>f.id===findingId)))throw Error('Находка устарела или стенд недоступен');
 b.command={findingId,seq:++b.seq};
 return {queued:true,...b.command};
}
// Ask the live tab to revalidate. Neither the preview nor the grant is stored in boardState.
export async function takeSelection(id,request={}){
 const b=get(id);
 const token=/^[a-f0-9]{32}$/;
 if(!request||typeof request!=='object'||Array.isArray(request)||
  Object.keys(request).some(k=>!['defectId','code'].includes(k))||
  ((request.defectId!==undefined||request.code!==undefined)&&
   !(typeof request.defectId==='string'&&token.test(request.defectId)&&typeof request.code==='string'&&token.test(request.code))))throw Error('Неверные параметры передачи');
 const selectionRequest=request.defectId?{defectId:request.defectId,proof:createHash("sha256").update(request.code).digest("hex")}:undefined;
 if(b.pending||!boardState(id).connected)throw Error('Стенд занят или недоступен');
 const data=await new Promise(resolve=>{
   const timer=setTimeout(()=>b.pending.finish(null),5000);
   b.pending={nonce:randomBytes(16).toString('hex'),selectionRequest,finish(value){
     clearTimeout(timer);delete b.pending;resolve(value);
   }};
 });
 if(!data)throw Error('Нет подтверждённого актуального выбора');
 return data;
}
export function closeBoard(id){
 get(id).task?.finish(null);
 get(id).pending?.finish(null);
 const b=get(id);
 boards.delete(id);
 b.server.close();
 for(const socket of b.sockets)socket.destroy();
}
export function closeBoards(){for(const id of boards.keys())closeBoard(id)}
setInterval(()=>{for(const b of boards.values())if(Date.now()-b.heartbeat>600000)closeBoard(b.id)},30000).unref();

function upstream(b,req){
 const target=b.target;
 const transport=target.protocol==='http:'?http:https;
 // Always connect to the configured project, never a host derived from the request path.
 const h={...req.headers,host:target.host};
 delete h.cookie;delete h.authorization;delete h['proxy-authorization'];delete h.referer;
 if(h.origin===b.origin)h.origin=target.origin;
 return transport.request(target.origin,{method:req.method,path:req.url,headers:h});
}
function allowed(b,req){
 return req.headers.host===b.host&&req.url.startsWith('/')&&!req.url.startsWith('//')&&
   (!req.headers.origin||req.headers.origin===b.origin)&&
   (!req.headers['sec-fetch-site']||['none','same-origin'].includes(req.headers['sec-fetch-site'])||
     (req.headers['sec-fetch-dest']==='document'&&req.url===b.prefix+'board.html'));
}
const digest=value=>createHash('sha256').update(value).digest('hex');
function preferences(b,kind="ignored"){
 return join(userStateDir(),kind,digest(JSON.stringify([b.target.origin,b.project])));
}
// Each UI preference is a tiny independent, global per-user record. No
// project details or consent capabilities enter this endpoint.
const uiPreferenceDir=()=>join(userStateDir(),'ui-preferences');
const validUIPreference=(key,value)=>key==='locale'?['ru','en'].includes(value):
 key==='tourSeen'?typeof value==='boolean':false;
async function uiPreferences(){
 const read=async(key,fallback)=>{
   try{const value=JSON.parse(await readFile(join(uiPreferenceDir(),key+'.json'),'utf8'));
     return validUIPreference(key,value)?value:fallback;
   }catch{return fallback}
 };
 return {locale:await read('locale','ru'),tourSeen:await read('tourSeen',false)};
}
async function setUIPreference(key,value){
 const dir=uiPreferenceDir();await mkdir(dir,{recursive:true,mode:0o700});
 const temp=join(dir,randomBytes(12).toString('hex'));
 await writeFile(temp,JSON.stringify(value),{mode:0o600});await rename(temp,join(dir,key+'.json'));
}
function dimensions(items){
 const valid=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 if(!Array.isArray(items)||!valid(items.length,1,24)||
   new Set(items.map(p=>p.id)).size!==items.length||
   items.some(p=>!valid(p.id,1,Number.MAX_SAFE_INTEGER-24)||!valid(p.width,240,2560)||!valid(p.height,320,2160)))
   throw Error('Invalid layout');
 return items.map(({id,width,height})=>({id,width,height}));
}
async function restored(b){
 try{
   const data=await readFile(join(preferences(b,'layouts'),'screens.json'),'utf8');
   return dimensions(JSON.parse(data)).map(p=>({...p,engine:'browser'}));
 }catch{return null}
}
async function ignored(b){
 const dir=preferences(b);
 const names=await readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e});
 const entries=await Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async name=>{
   try{return JSON.parse(await readFile(join(dir,name),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 }));
 return entries.filter(Boolean);
}
async function request(b,req,res){
 if(!allowed(b,req)||req.headers['service-worker'])return send(res,403,{error:'Local workspace only'});
 const url=new URL(req.url,b.origin);
 if(url.pathname.startsWith('/__zametno/')){
   if(!url.pathname.startsWith(b.prefix))return send(res,404,{});
   const file=url.pathname.slice(b.prefix.length);
   if(file==='ignore'&&req.method==='POST'&&req.headers.origin===b.origin){
     let body='';
     for await(const part of req){body+=part;if(body.length>16384)return send(res,413,{})}
     const {code,selector,hide}=JSON.parse(body);
     if(!['overflow','text-clip','tap-target','occlusion'].includes(code)||typeof selector!=='string'||!selector||typeof hide!=='boolean')return send(res,400,{});
     const entry=JSON.stringify([code,selector]),dir=preferences(b),path=join(dir,digest(entry));
     if(hide){
       await mkdir(dir,{recursive:true,mode:0o700});
       const temp=path+'.'+randomBytes(8).toString('hex');
       await writeFile(temp,entry,{mode:0o600});await rename(temp,path);
     }else await rm(path,{force:true});
     return send(res,200,await ignored(b));
   }
   if(file==='layout'&&req.method==='POST'&&req.headers.origin===b.origin){
     let body='';
     for await(const part of req){body+=part;if(body.length>4096)return send(res,413,{})}
     const screens=dimensions(JSON.parse(body)),dir=preferences(b,'layouts');
     await mkdir(dir,{recursive:true,mode:0o700});
     const temp=join(dir,randomBytes(12).toString('hex'));
     await writeFile(temp,JSON.stringify(screens),{mode:0o600});
     await rename(temp,join(dir,'screens.json'));
     return send(res,200,{ok:true});
   }
   if(file==='ui-preferences'){
     if(req.method!=='POST'||req.headers.origin!==b.origin||!req.headers['content-type']?.startsWith('application/json'))return send(res,403,{});
     let body='';
     for await(const part of req){body+=part;if(body.length>256)return send(res,413,{})}
     let change;try{change=JSON.parse(body)}catch{return send(res,400,{})}
     if(!change||typeof change!=='object'||Array.isArray(change)||Object.keys(change).length!==1)return send(res,400,{});
     const [key,value]=Object.entries(change)[0];
     if(!validUIPreference(key,value))return send(res,400,{});
     await setUIPreference(key,value);
     return send(res,200,{ok:true});
   }
   if(file==='config'){
     const saved=await restored(b);
     let scenarios=[];
     try{scenarios=(await b.scenarioLoad?.())?.scenarios||[]}
     catch{scenarios=null}
     if(b.agent){
       b.task?.finish(null);
       b.tab=randomBytes(16).toString('hex');
       scenarios=b.agent.set.scenarios;
     }
     return send(res,200,{tab:b.tab,revision:b.agent?.revision,scenarios,origin:b.target.origin,ignored:await ignored(b),project:b.project,path:b.target.pathname+b.target.search+b.target.hash,panes:saved||b.panes,restored:!!saved,uiPrefs:await uiPreferences()});
   }
   if(file==='selection'&&req.method==='POST'&&req.headers.origin===b.origin){
     let body='';
     for await(const part of req){body+=part;if(body.length>65536)return send(res,413,{})}
     const {nonce,data}=JSON.parse(body);
     if(!b.pending||nonce!==b.pending.nonce)return send(res,409,{});
     const expected=b.pending.selectionRequest;
     if(data&&((expected&&(data.defectId!==expected.defectId||typeof data.description!=='string'||!data.description.trim()))||(!expected&&(data.defectId!==undefined||data.description!==undefined)))){
      b.pending.finish(null);return send(res,409,{});
     }
     b.pending.finish(data);
     return send(res,200,{ok:true});
   }
   if(file==='scenario'&&req.method==='POST'&&req.headers.origin===b.origin){
     let body='';
     for await(const part of req){body+=part;if(body.length>8192)return send(res,413,{})}
     const {nonce,data,tab,claim}=JSON.parse(body);
     if(!b.task||tab!==b.tab||nonce!==b.task.command.nonce)return send(res,409,{});
     if(claim){
       if(Date.now()+1500>=b.task.expires||b.task.claimed||b.task.command.action!=='run')return send(res,409,{});
       b.task.claimed=true;
       return send(res,200,{ok:true});
     }
     if(data?.started&&!b.task.claimed)return send(res,409,{});
     b.task.finish(data);
     return send(res,200,{ok:true});
   }
   if(file==='heartbeat'){
     b.heartbeat=Date.now();
     return send(res,200,{...b.command,task:req.headers['x-scenario-tab']===b.tab?b.task?.command:undefined,nonce:b.pending?.nonce,selectionRequest:b.pending?.selectionRequest});
   }
   if(file==='state'&&req.method==='POST'&&req.headers.origin===b.origin){
     let size=0;const chunks=[];
     for await(const piece of req){
       size+=piece.length;if(size>1024*1024)return send(res,413,{});
       chunks.push(piece);
     }
     const data=JSON.parse(Buffer.concat(chunks).toString());
     if(!Array.isArray(data.panes)||!data.panes.length||data.panes.length>24||new Set(data.panes.map(p=>p.id)).size!==data.panes.length||
       data.panes.some(p=>!Number.isSafeInteger(p.id)||p.id<1||!Array.isArray(p.issues)||p.issues.length>35))return send(res,400,{});
     b.state={panes:data.panes,selected:data.selected,sync:!!data.sync,lastAction:data.lastAction,dpr:data.dpr};
     b.updated=b.heartbeat=Date.now();
     return send(res,200,{ok:true});
   }
   if(!Object.hasOwn(assets,file))return send(res,404,{});
   res.setHeader('X-Frame-Options','DENY');
   return send(res,200,await readFile(new URL('./public/'+file,import.meta.url)),assets[file]);
 }
 if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==b.origin)return send(res,403,{});
 const out=upstream(b,req);
 out.on('response',stream=>{
   const h={...stream.headers};
   delete h['set-cookie'];delete h['clear-site-data'];
   if(h.location){
     try{
       const dest=new URL(h.location,new URL(req.url,b.target));
       if(dest.origin===b.target.origin)h.location=dest.pathname+dest.search+dest.hash;
     }catch{}
   }
   res.writeHead(stream.statusCode,h);
   stream.on('error',()=>res.destroy()).pipe(res);
 });
 out.on('error',()=>{if(!res.headersSent)send(res,502,'<!doctype html><body data-lab-error>Сервер проекта недоступен</body>','text/html');else res.destroy()});
 res.on('close',()=>out.destroy());
 req.pipe(out);
}
export async function createBoard({url,project,count=15},resume){
 const target=new URL(localURL(url)),panes=profiles(count);
 if(boards.size>=8)throw Error('Закройте неиспользуемые стенды');
 if(resume&&(!/^[a-f0-9]{16}$/.test(resume.id)||!Number.isInteger(resume.port)||resume.port<1024||resume.port>65535))throw Error('Invalid board handoff');
 const id=resume?.id??randomBytes(8).toString('hex');
 const b={id,target,panes,project:String(project||target.host).slice(0,100),seq:0,sockets:new Set(),
   prefix:'/__zametno/'+id+'/',heartbeat:Date.now()};
 b.panes=await restored(b)||panes;
 const server=b.server=http.createServer((req,res)=>request(b,req,res).catch(()=>res.headersSent?res.destroy():send(res,400,{})));
 server.on('connection',s=>{b.sockets.add(s);s.on('close',()=>b.sockets.delete(s))});
 server.on('upgrade',(req,socket,head)=>{
   if(!allowed(b,req)||req.headers.origin!==b.origin)return socket.destroy();
   const out=upstream(b,req);
   out.on('error',()=>socket.destroy());
   out.on('response',r=>{r.resume();socket.destroy()});
   out.on('upgrade',(r,remote,rest)=>{
     socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(r.headers).filter(([k])=>k!=='set-cookie').map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');
     if(rest.length)socket.write(rest);
     if(head.length)remote.write(head);
     remote.on('error',()=>socket.destroy());
     socket.on('error',()=>remote.destroy());
     socket.on('close',()=>remote.destroy());
     remote.pipe(socket).pipe(remote);
   });
   out.end();
 });
 await new Promise((ok,fail)=>server.once('error',fail).listen(resume?.port??0,'127.0.0.1',ok));
 b.host='127.0.0.1:'+server.address().port;
 b.origin='http://'+b.host;
 boards.set(id,b);
 return {id,hostMode:'browser',project:b.project,panes:b.panes,dashboard:dashboardURL(b)};
}
