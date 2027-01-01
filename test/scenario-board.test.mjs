import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright';
import {boardScenarios,createBoard,closeBoard} from '../boards.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const fixture=`<!doctype html><meta charset=utf-8>
<button type=button data-lab-fixture=sample>Prepare</button>
<button type=button data-lab-key=manual>Manual</button>
<section hidden data-lab-key=ready>
<button type=button data-lab-key=summary>Summary</button>
<button type=button data-lab-key=access>Access</button>
</section>
<div hidden data-lab-key=report>Report</div>
<div hidden data-lab-key=preview>Preview</div>
<script>
const q=k=>document.querySelector('[data-lab-key='+k+']'),log=s=>parent.events.push([frameElement.title,s]);
const i=[...parent.document.querySelectorAll('iframe')].indexOf(frameElement),mode=parent.mode;
q('manual').onclick=()=>log('manual');
document.querySelector('[data-lab-fixture]').onclick=()=>{
 log('fixture');
 if(mode==='mixed'&&i===1)q('summary').remove();
 if(mode==='unsafe'){
   if(i===5)q('report').hidden=false;
   if(i===0)q('ready').append(q('summary').cloneNode(true));
   if(i===1)q('summary').type='submit';
   if(i===2)q('summary').setAttribute('form','missing');
   if(i===3)q('summary').style.opacity=0;
   if(i===4)q('ready').appendChild(document.createElement('form')).append(q('summary'));
 }
 setTimeout(()=>q('ready').hidden=false,mode==='pending'&&i!==0?1200:mode==='mixed'&&i===0?500:30);
};
q('summary').onclick=()=>{
 log('summary');
 if(mode==='mixed'&&i===2)return;
 setTimeout(()=>{q('report').hidden=false;q('preview').hidden=true},mode==='slow'?1200:80);
};
q('access').onclick=()=>{log('access');setTimeout(()=>q('preview').hidden=false,60)};
</script>`;
for(const engine of [chromium,webkit])test(engine.name()+' scenario board',async t=>{
 const old=process.env.XDG_STATE_HOME;
 const dir=process.env.XDG_STATE_HOME=await mkdtemp(join(tmpdir(),'scenario-ui-'));
 const app=createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(fixture)});
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+app.address().port,project='sample';
 const board=await createBoard({project,url:origin});
 t.after(async()=>{
   closeBoard(board.id);app.close();
   if(old===undefined)delete process.env.XDG_STATE_HOME;else process.env.XDG_STATE_HOME=old;
   await rm(dir,{recursive:true,force:true});
 });
 const scope={version:1,project,origin},open=['summary','access'],results=['report','preview'];
 const store=boardScenarios(board.id,{...scope,fixtures:['sample'],open,visible:['ready',...results]});
 const visible=target=>({op:'visible',target,timeoutMs:2000});
 await store.save(JSON.stringify({...scope,scenarios:open.map((id,i)=>({
   id,name:i?'Доступ':'Итоги',prepare:'sample',initial:visible('ready'),
   steps:[{op:'open',target:id,timeoutMs:750}],final:visible(results[i])
 }))}));
 store.enable();
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({reducedMotion:'reduce'});
 page.setDefaultTimeout(9000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(board.dashboard);
 const menu=page.locator('#scenarios summary');
 await menu.waitFor();
 for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:820});
   if(!await menu.isVisible())await page.click('#sidebar');
   await menu.press('Enter');
   assert(await page.evaluate(()=>[...document.querySelectorAll('#scenarios button,#sidebar')].every(el=>{
     const r=el.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth;
   })),String(width));
   await menu.press('ArrowDown');await page.keyboard.press('Escape');
   assert(await menu.evaluate(el=>document.activeElement===el&&!el.parentElement.open));
 }
 await page.click('#sync');await page.click('#enable');
 const choose=async(id,mode='')=>{
   await page.evaluate(m=>{window.mode=m;document.querySelector('#scenarios div').addEventListener('click',()=>window.events=[],{capture:true,once:true})},mode);
   await menu.click();await page.locator('#scenarios button[value="'+id+'"]').press('Enter');
 };
 const wait=async(n=15)=>page.waitForFunction(n=>document.querySelectorAll('.scenario-result[data-state=verified]').length===n,n);
 const calls=key=>page.evaluate(k=>events.filter(e=>e[1]===k).length,key);
 const started=()=>page.waitForFunction(()=>events.filter(e=>e[1]==='summary').length===15);
 await choose('summary');await wait();
 assert.equal(await calls('fixture'),15);assert.equal(await calls('summary'),15);
 t.diagnostic('15/15, 15 preparations, 15 opens, 320/390/1440 keyboard reduce');
 await choose('summary','mixed');await wait(13);
 await page.waitForFunction(()=>!document.querySelector('.scenario-result[data-state=waiting]'));
 const states=await page.locator('.scenario-result').allTextContents();
 assert(states.some(s=>s.includes('Элемент не найден'))&&states.some(s=>s.includes('вовремя')||s.includes('Не дождались')));
 assert.equal(await calls('summary'),14);
 const reasons=await page.locator('.scenario-result').evaluateAll(nodes=>nodes.map(el=>el.dataset.reason));
 assert(reasons.includes('missing')&&reasons.includes('timeout'));
 assert.equal(reasons.filter(reason=>reason==='observed').length,13);
 await choose('summary','unsafe');await wait(9);
 await page.waitForTimeout(900);assert.equal(await calls('summary'),9);
 await choose('summary','pending');
 await page.waitForFunction(()=>events.some(e=>e[1]==='summary'));
 await choose('access');await wait();await page.waitForTimeout(1400);
 assert.equal(await calls('summary'),0);
 await choose('summary','slow');await started();await choose('access');await wait();
 await page.waitForTimeout(1400);
 assert.equal(await calls('access'),15);
 assert(await page.evaluate(()=>[...document.querySelectorAll('iframe')].every(f=>f.contentDocument.querySelector('[data-lab-key=preview]').offsetWidth>0)));
 t.diagnostic('mixed 13/15, unsafe 9/15, late A → B 15/15');
 await choose('summary','slow');await started();
 await page.click('#reload');
 await page.waitForTimeout(1400);
 assert.equal(await page.locator('.scenario-result[data-state=skipped]').count(),15);
 await choose('summary','slow');await started();
 await page.locator('.row button:last-child').first().click();
 await wait(14);
 await choose('summary','pending');
 await page.waitForFunction(()=>events.some(e=>e[1]==='summary'));
 await choose('');
 await page.waitForFunction(()=>[...document.querySelectorAll('iframe')].every(f=>f.contentDocument?.querySelector('[data-lab-key=manual]')));
 await page.waitForTimeout(1400);
 assert.equal(await calls('summary'),0);
 await page.locator('article > button').first().press('Enter');
 await page.frameLocator('article:not(.off) iframe').first().locator('[data-lab-key=manual]').click();
 await page.waitForFunction(()=>events.filter(e=>e[1]==='manual').length===14);
 await page.waitForTimeout(300);
 assert.equal(await calls('manual'),14);
 assert.deepEqual(errors,[]);
 t.diagnostic('reload cancelled, remove 14/14, manual sync 14/14');
});
