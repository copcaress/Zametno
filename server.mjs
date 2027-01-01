import {startBudgetDemo} from './budget-demo.mjs';
import {analyzeSignals} from './signals.mjs';
import {compareVision} from './vision.mjs';
import {scenarioAction,takeSelection,boardState,createBoard,closeBoards,closeBoard,reveal} from './boards.mjs';
import {instance,version} from './identity.mjs';
import {reportsDirectory} from './scripts/state-paths.mjs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {createLive,liveInfo,liveAction,liveFrame,closeAllLive} from './live.mjs';
import {engines,extractWidths,planWidths,heightFor,scan,compareLayouts,MAX_WIDTHS} from './scanner.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.PORT||53780), origin=`http://127.0.0.1:${port}`;
const reports=reportsDirectory(root);await fs.mkdir(reports,{recursive:true,mode:0o700});
const managedToken=/^[a-f0-9]{64}$/.test(process.env.ZAMETNO_MANAGED_TOKEN||'')?Buffer.from(process.env.ZAMETNO_MANAGED_TOKEN,'hex'):null;
// The capability is used only by the local launcher, never by browser code.
// Do not pass it on to browser or other child processes.
delete process.env.ZAMETNO_MANAGED_TOKEN;
const jobs=new Map();let active=null,closing=false;
// A completed report must remain available if the local service restarts.
async function latestReport(){
  const dirs=await fs.readdir(reports,{withFileTypes:true});const candidates=[];
  for(const d of dirs){if(!d.isDirectory()||!/^([a-f0-9]{16})$/.test(d.name))continue;try{const f=path.join(reports,d.name,'report.json');const stat=await fs.stat(f);candidates.push({id:d.name,mtime:stat.mtimeMs,f})}catch{}}
  candidates.sort((a,b)=>b.mtime-a.mtime);
  for(const c of candidates){try{const j=JSON.parse(await fs.readFile(c.f,'utf8'));if(j.id===c.id&&Array.isArray(j.results)&&['done','error','cancelled'].includes(j.status))return c.id}catch{}}
  return null;
}
const savedLatest=await latestReport();
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value))};
const parse=async (req,max=10000)=>{if(!req.headers['content-type']?.startsWith('application/json'))throw Error('Ожидается JSON');req.setEncoding('utf8');let b='';for await(const c of req){b+=c;if(b.length>max)throw Error('Слишком большой запрос')}return JSON.parse(b)};
const integer=(n,f,min,max)=>Number.isInteger(Number(n))&&Number(n)>=min&&Number(n)<=max?Number(n):f;
function parameters(input){let url=String(input.url??'').trim();if(url==='demo')url=origin+'/demo.html';if(url==='fixture')url=origin+'/layout-fixture.html';if(url==='clean')url=origin+'/layout-fixture.html?clean=1';if(!/^[a-z][a-z\d+.-]*:\/\//i.test(url))url=(/^(localhost|127\.0\.0\.1)(?=[:/]|$)/i.test(url)?'http://':'https://')+url;const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Введи HTTP(S) URL без логина и пароля');const min=integer(input.min,320,240,2560),max=integer(input.max,1920,240,2560);if(min>max)throw Error('Минимальная ширина больше максимальной');const custom=Array.isArray(input.custom)?input.custom.map(Number).filter(x=>Number.isInteger(x)&&x>=240&&x<=2560).slice(0,MAX_WIDTHS):[];const engine=Object.hasOwn(engines,input.engine)?input.engine:'chromium';const step=[0,32,64,128].includes(Number(input.step))?Number(input.step):0;const fixedHeight=integer(input.height,0,320,2160);return {url:u.href,min,max,custom,engine,step,fixedHeight,auto:input.auto!==false,dark:!!input.dark,reduced:input.reduced!==false};}
function publicJob(job){const {controller,...j}=job;return j}
async function execute(job){let browser,completion='done';try{
  browser=await engines[job.params.engine].launch({headless:true});const p=job.params;
  job.phase='Определяем CSS-брейкпоинты';
  const firstWidth=Math.min(p.max,Math.max(p.min,1440));
  let first=null;
  try{first=await scan(browser,p.url,firstWidth,(p.fixedHeight||heightFor(firstWidth)),p)}catch(e){if(!job.cancelled)job.discoveryWarning=String(e.message).slice(0,300)}
  if(job.cancelled)return;
  job.breakpoints=extractWidths(first?.queries??[]);job.unreadable=first?.unreadable??[];
  const planned=planWidths({...p,breakpoints:job.breakpoints});job.widths=planned.widths;job.truncated=planned.truncated;job.planned=job.widths.length;job.phase='Проверяем размеры';
  const samples=[];
  let next=0;
  async function worker(){while(!job.cancelled){const item=job.widths[next++];if(!item)return;const w=item.width,h=p.fixedHeight||heightFor(w);try{
      const r=first&&w===firstWidth?first:await scan(browser,p.url,w,h,p);
      const {screenshot,queries,start,layout,vision,...info}=r;const name=`${w}.jpg`;await fs.writeFile(path.join(reports,job.id,name),screenshot);
      const result={width:w,height:h,labels:item.labels,...info,image:`/preview/${job.id}/${name}`};
      metadata.set(result,vision);job.results.push(result);
      samples.push({...result,start,layout});
    }catch(e){job.results.push({width:w,height:h,labels:item.labels,issues:[],failure:String(e.message).slice(0,450)})}job.results.sort((a,b)=>a.width-b.width);}}
  await Promise.all([worker(),worker()]);
  compareLayouts(samples);
  for(const sample of samples)job.results.find(r=>r.width===sample.width).observations=sample.observations;
}catch(e){completion='error';job.error=String(e.message).slice(0,700)}finally{
  if(browser)await browser.close().catch(()=>{});
  if(job.cancelled)completion='cancelled';
  const phase=completion==='cancelled'?'Остановлено':completion==='error'?'Не удалось запустить':'Готово';
  const finished=new Date().toISOString(),dir=path.join(reports,job.id);
  // A terminal job is visible only after its report is atomically available.
  // Never publish a "done" reportURL while cleanup/persistence is still pending.
  job.phase='Сохраняем отчёт';
  try{
    await fs.writeFile(path.join(dir,'report.tmp'),JSON.stringify({...publicJob(job),status:completion,phase,finished},null,2));
    await fs.rename(path.join(dir,'report.tmp'),path.join(dir,'report.json'));
    Object.assign(job,{status:completion,phase,finished});
  }catch(e){
    job.status='error';job.phase='Не удалось сохранить отчёт';job.error=String(e.message).slice(0,700);job.finished=finished;
    await fs.rm(path.join(dir,'report.tmp'),{force:true}).catch(()=>{});
  }
  if(active===job.id)active=null;
}}
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.json':'application/json; charset=utf-8'};
async function file(res,p,extra={}){try{const data=await fs.readFile(p);res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra});res.end(data)}catch{json(res,404,{error:'Не найдено'})}}
const metadata=new WeakMap();
let review;
async function reviewAction(kind,action,body){
  if(action!=='preview'&&review?.kind!==kind)throw Error('Нужно новое разрешение');
  if(action==='take'){
    if(!review?.code||body.code!==review.code||review.expires<Date.now())throw Error('Нужно новое разрешение');
    const data=review.data;
    review=null;
    return data;
  }
  if(action==='approve'){
    if(!review?.data||review.code||body.token!==review.token||review.expires<Date.now())throw Error('Обновите сравнение');
    review.code=crypto.randomBytes(16).toString('hex');
    return {code:review.code};
  }
  const {before,after,width}=body;
  review=null;
  const token=crypto.randomBytes(16).toString('hex');
  const current={token,kind};
  review=current;
  if(kind==='signals'){
    const job=jobs.get(body.id);
    if(active||job?.status!=='done')throw Error('Дождитесь завершения проверки');
    current.data=analyzeSignals(job);
    current.expires=Date.now()+120000;
    return {token,data:current.data};
  }
  async function sample(id){
    const job=jobs.get(id),row=job?.results.find(r=>r.width===width);
    if(job?.status!=='done'||!metadata.has(row))return {};
    return {vision:metadata.get(row),screenshot:await fs.readFile(path.join(reports,id,width+'.jpg'))};
  }
  const mask=[];
  const data=compareVision(await sample(before),await sample(after),mask);
  if(review!==current||active)throw Error('Обновите сравнение');
  if(data.limit)return data;
  Object.assign(current,{data:{before,after,...data},expires:Date.now()+120000});
  return {token,mask,data:current.data};
}
const budgetDemo=await startBudgetDemo();
const server=http.createServer(async(req,res)=>{try{
  if(![new URL(origin).host,`localhost:${port}`].includes(req.headers.host))return json(res,403,{error:'Только localhost'});
  const u=new URL(req.url,origin),p=u.pathname;
  if(p==='/api/session-control'){
    // Unmanaged (foreground/legacy) servers cannot be stopped through HTTP.
    // Origin and Fetch Metadata are rejected even when same-origin; a browser
    // must not exercise this private launcher operation.
    const auth=req.headers.authorization;
    const value=typeof auth==='string'&&/^Bearer [a-f0-9]{64}$/.test(auth)?Buffer.from(auth.slice(7),'hex'):null;
    if(!managedToken||req.headers.origin!==undefined||req.headers['sec-fetch-site']!==undefined||!value||!crypto.timingSafeEqual(value,managedToken))return json(res,403,{error:'Недоступно'});
    if(req.method==='GET')return json(res,200,{owned:true,instance});
    if(req.method!=='POST')return json(res,405,{error:'Метод не поддерживается'});
    res.once('finish',shutdown);
    return json(res,200,{ok:true,instance});
  }
  if(req.method==='POST'){
    if(req.headers.origin&&![origin,`http://localhost:${port}`].includes(req.headers.origin))return json(res,403,{error:'Только локальный интерфейс'});
    const route=p.match(/^\/api\/(vision|signals)\/(preview|approve|take)$/);
    if(route){
      if(route[2]!=='take'&&req.headers.origin!==origin&&req.headers.origin!==`http://localhost:${port}`)return json(res,403,{error:'Только интерфейс'});
      return json(res,200,await reviewAction(route[1],route[2],await parse(req)));
    }
    if(p==='/api/demo-board'){await parse(req);return json(res,201,await createBoard({url:budgetDemo.url,project:'Я считаю · демо'}))}
    if(p==='/api/boards')return json(res,201,await createBoard(await parse(req)));
    const board=p.match(/^\/api\/boards\/([a-f0-9]{16})\/(close|reveal|selection|scenario)$/);
    if(board){
      if(board[2]==='scenario')return json(res,200,await scenarioAction(board[1],await parse(req,70000)));
      if(board[2]==='selection')return json(res,200,await takeSelection(board[1],await parse(req)));
      if(board[2]==='close'){closeBoard(board[1]);return json(res,200,{ok:true})}
      return json(res,200,reveal(board[1],(await parse(req)).findingId));
    }
    if(p==='/api/live')return json(res,201,createLive(await parse(req)));
    const action=p.match(/^\/api\/live\/([a-f0-9]{16})\/([a-f0-9]{16}|workspace)$/);if(action)return json(res,200,await liveAction(action[1],action[2],await parse(req)));
    if(p==='/api/run'){
      if(active)return json(res,409,{error:'Проверка уже запущена'});
      const params=parameters(await parse(req));const id=crypto.randomBytes(8).toString('hex');await fs.mkdir(path.join(reports,id));
      const job={id,params,status:'running',phase:'Запускаем браузер',created:new Date().toISOString(),results:[],widths:[],breakpoints:[],planned:0,cancelled:false};review=null;jobs.set(id,job);active=id;json(res,202,{id});void execute(job);return;
    }
    if(p==='/api/cancel'){const job=jobs.get(active);if(job)job.cancelled=true;return json(res,200,{ok:true})}
    return json(res,404,{error:'Не найдено'});
  }
  if(req.method!=='GET')return json(res,405,{error:'Метод не поддерживается'});
  if(p==='/api/demo')return json(res,200,{url:budgetDemo.url,project:'Я считаю · демо'});
  const board=p.match(/^\/api\/boards\/([a-f0-9]{16})$/);
  if(board)return json(res,200,boardState(board[1]));
  const live=p.match(/^\/api\/live\/([a-f0-9]{16})$/);if(live)return json(res,200,liveInfo(live[1]));
  const frame=p.match(/^\/api\/live\/([a-f0-9]{16})\/([a-f0-9]{16})\/frame$/);if(frame){const f=await liveFrame(frame[1],frame[2]);if(!f){res.writeHead(204,{'Cache-Control':'private, no-store'});return res.end()}const headers={'Content-Type':'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','ETag':f.etag};if(req.headers['if-none-match']?.split(',').map(x=>x.trim()).includes(f.etag)){res.writeHead(304,headers);return res.end()}res.writeHead(200,headers);return res.end(f.data)}
  if(p==='/api/health')return json(res,200,{name:'zametno',version,instance});
  if(p==='/api/current')return json(res,200,{id:active??[...jobs.keys()].at(-1)??savedLatest??null});
  const j=p.match(/^\/api\/run\/([a-f0-9]{16})$/);if(j){const job=jobs.get(j[1]);return job?json(res,200,publicJob(job)):file(res,path.join(reports,j[1],'report.json'))}
  const img=p.match(/^\/preview\/([a-f0-9]{16})\/(\d{3,4}\.jpg|report\.json)$/);if(img)return file(res,path.join(reports,img[1],img[2]));
  // The legacy static results page is no longer an entry point. Review is an
  // explicit, local, non-embeddable page for a specific audit request only.
  if(p==='/review'){
    const kind=u.searchParams.get('kind'),id=k=>/^[a-f0-9]{16}$/.test(u.searchParams.get(k)||'');
    const width=Number(u.searchParams.get('width'));
    if(!(kind==='signals'&&id('id')||kind==='vision'&&id('before')&&id('after')&&u.searchParams.get('before')!==u.searchParams.get('after')&&Number.isInteger(width)&&width>=240&&width<=2560))return json(res,404,{error:'Нужна ссылка на конкретную проверку'});
    return file(res,path.join(root,'public','review.html'),{'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
  }
  if(p==='/demo.html')return file(res,path.join(root,'public','layout-fixture.html'));
  if(['/', '/zametno.png','/favicon.png','/review.js','/review.css','/ui.css','/layout-fixture.html','/live.html','/live.js','/live.css','/live-fixture.html','/devices.js'].includes(p))return file(res,path.join(root,'public',p==='/'?'index.html':p.slice(1)));
  return json(res,404,{error:'Не найдено'});
}catch(e){return json(res,400,{error:String(e.message).slice(0,400)})}});
// Optional one-use handoff for a local upgrade. Keep the existing browser origin
// (and thus the project's IndexedDB) without accepting port or ID overrides via HTTP.
if(!process.env.PORT){
 const handoff=path.join(root,'.session','resume-board.json');
 try{
   const data=JSON.parse(await fs.readFile(handoff,'utf8'));
   await fs.unlink(handoff);
   if(data.expires>Date.now())await createBoard(data,data);
 }catch(e){if(e.code!=='ENOENT')console.warn('Board handoff:',e.message)}
}
server.listen(port,'127.0.0.1',()=>console.log('Zametno: '+origin));
function shutdown(){if(closing)return;closing=true;const j=jobs.get(active);if(j)j.cancelled=true;closeBoards();budgetDemo.close();void closeAllLive().finally(()=>server.close(()=>process.exit(0)));setTimeout(()=>process.exit(0),2000).unref()}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
