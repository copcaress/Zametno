import {writeFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engines,scan} from '../scanner.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

for(const engine of ['chromium','webkit'])test('VISION-01 '+engine,async()=>{
 let covered=false,adaptive='blue',state='SECRET',zoom=1;
 const site=createServer((req,res)=>{
   res.setHeader('content-type','text/html');
   res.end(`<style>html{zoom:${zoom}}body{margin:0}button,div{width:80px;height:64px;border:0;background:blue;display:block}
   div{position:fixed;left:0;top:0;background:red;display:${covered?'block':'none'}}
   @media(max-width:370px){aside{background:${adaptive}}}aside{height:48px}</style>
   <button aria-label="Test"></button><div></div><aside data-vision-adaptive></aside><canvas width="100" height="32"></canvas>
   <input type=password value="${state}"><iframe srcdoc="SECRET"></iframe>
   <section style="height:40px"></section><script>let n=0;setInterval(()=>document.querySelector('section').style.background='hsl('+(n+=31)+' 100% 50%)',25)</script>`);
 });
 site.listen(0,'127.0.0.1');await once(site,'listening');
 const browser=await engines[engine].launch();
 try{
   const shot=(w=360)=>scan(browser,'http://127.0.0.1:'+site.address().port+'/SECRET',w,600,{engine});
   const a=await shot();
   assert.ok(a.vision);
   const {compareVision}=await import('../vision.mjs');
   const compare=b=>compareVision(a,b);
   adaptive='red';
   const adapted=await shot();
   const control=compare(adapted);
   assert.equal(control.regions.length,0);
   assert.ok(control.excluded.dynamic>0);
   covered=true;
   const after=await shot();
   assert.ok(!a.issues.some(i=>i.code==='occlusion'));
   assert.ok(after.issues.some(i=>i.code==='occlusion'));
   const diff=compare(after);
   console.log(engine,JSON.stringify({control,diff}));
   if(process.env.ZAMETNO_VISION_EXAMPLES==='1'){
     for(const [name,row] of Object.entries({before:a,adaptive:adapted,covered:after}))
       await writeFile('.lab-dev/vision01/'+engine+'-'+name+'.jpg',row.screenshot);
   }
   assert.equal(diff.regions.length,1);
   const {x,y,w,h}=diff.regions[0];
   assert.deepEqual([x,y,w,h],[0,0,80,64]);
   assert.equal(compare({...after,screenshot:a.screenshot}).limit,'unsupported');
   assert.ok(diff.excluded.adaptive && diff.excluded.unsupported && diff.excluded.sensitive);
   assert.doesNotMatch(JSON.stringify(diff),/SECRET|http|base64/);
   assert.equal(compare(await shot(390)).limit,'viewport');
   zoom=1.25;
   assert.equal(compare(await shot()).limit,'viewport');
   zoom=1;
   state='OTHER';
   assert.equal(compare(await shot()).limit,'state');
 }finally{await browser.close();site.close()}
});
