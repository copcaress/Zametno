import http from 'node:http';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';
const project=process.argv[2];
const server=http.createServer((_,res)=>{
 res.setHeader('content-type','text/html');
 res.end(`<!doctype html><style>body{min-height:3200px}button{width:200px;height:120px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}</style>
 <button id="advance">Next</button><output>0</output><main>${'<article><b>Zametno</b><p>Responsive layout</p></article>'.repeat(150)}</main>
 <script>let n=0;advance.onclick=()=>{document.querySelector('output').textContent=++n;document.body.style.background=n%2?'#f0f3ff':'white'}</script>`);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url=project||'http://127.0.0.1:'+server.address().port;
async function measure(count){
 const b=await createBoard({url,count});
 const browser=await chromium.launch();
 try{
   const cdp=await browser.newBrowserCDPSession();
   async function sample(){
     const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
     const rss=execFileSync('ps',['-o','rss=','-p',processInfo.map(p=>p.id).join(',')],{encoding:'utf8'});
     return {rssMiB:Math.round(rss.trim().split(/\s+/).reduce((sum,n)=>sum+Number(n),0)/1024),
       cpuSeconds:processInfo.reduce((sum,p)=>sum+p.cpuTime,0),at:performance.now()};
   }
   const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const start=performance.now();
   await page.goto(b.dashboard);
   await page.waitForFunction(n=>document.querySelectorAll('article.ready').length===n,count);
   const readyMs=Math.round(performance.now()-start);
   const dims=await page.evaluate(()=>Array.from(frames,w=>[w.innerWidth,w.innerHeight]));
   assert.deepEqual(dims,b.panes.map(p=>[p.width,p.height]));
   await page.click('#sync');await page.click('#enable');
   await page.waitForSelector('#sync[aria-pressed=true]');
   let navigationMs;
   if(project){
     await page.waitForFunction(()=>Array.from(frames).every(w=>!w.document.querySelector('dialog[open],.pending')));
     await page.waitForTimeout(3200);
     const t=performance.now();
     await page.frameLocator('iframe').first().locator('#startButton').click();
     await page.waitForFunction(()=>Array.from(frames).every(w=>w.location.pathname==='/period.html'&&w.document.querySelector('[data-days="7"]')));
     navigationMs=Math.round(performance.now()-t);
     await page.waitForTimeout(1200);
   }
   const iterations=project?30:200;
   const before=await sample();
   const times=[];
   for(let i=1;i<=iterations+5;i++){
     const selector=project?'[data-days="'+(i%2?7:14)+'"]':'#advance';
     const point=await page.evaluate(selector=>{
       const frame=document.querySelector('iframe'),w=frame.contentWindow;
       const r=w.document.querySelector(selector).getBoundingClientRect(),b=frame.getBoundingClientRect();
       const s=b.width/w.innerWidth;
       return [b.x+(r.left+r.width/2)*s,b.y+(r.top+r.height/2)*s];
     },selector);
     const t=performance.now();
     await page.mouse.click(...point);
     const hits=await page.evaluate(async({selector,i,real})=>{
       await new Promise(resolve=>requestAnimationFrame(resolve));
       return Array.from(frames).filter(w=>real?w.document.querySelector(selector)?.getAttribute('aria-pressed')==='true':+w.document.querySelector('output').value===i).length;
     },{selector,i,real:!!project});
     if(i>5)times.push(performance.now()-t);
     assert.equal(hits,count,'click '+i+' on '+count+' panes, matched '+hits);
     if(project)await page.waitForTimeout(100);
   }
   const after=await sample();
   times.sort((a,b)=>a-b);
   const q=n=>Number(times[Math.ceil(times.length*n)-1].toFixed(2));
   console.log(JSON.stringify({fixture:project?'copylich':'150 cards',count,readyMs,navigationMs,iterations,verified:count,errors:errors.length,
     clickToRafMs:{p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)},rssMiB:[before.rssMiB,after.rssMiB],
     cpuPct:Math.round((after.cpuSeconds-before.cpuSeconds)*100000/(after.at-before.at))}));
 }finally{await browser.close();closeBoard(b.id)}
}
try{for(const n of project?[15]:[10,12,15])await measure(n)}finally{server.close()}
