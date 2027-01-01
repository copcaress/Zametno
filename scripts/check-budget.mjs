import {chromium,webkit} from 'playwright';
import {createBoard,boardState,closeBoard} from '../boards.mjs';
import assert from 'node:assert/strict';
const url=process.argv[2]||'http://127.0.0.1:53925/';
const s=await createBoard({url,project:'Копилыч'});
const b=await (process.argv[3]==='webkit'?webkit:chromium).launch();
const page=await b.newPage({viewport:{width:1440,height:820},deviceScaleFactor:2,reducedMotion:'reduce',serviceWorkers:'block'});
page.on('pageerror',e=>console.log(e.message.slice(0,100)));
const wait=async path=>{
 await page.waitForFunction(path=>Array.from(frames).length===15&&Array.from(frames).every(w=>w.location.pathname==='/'+path+'.html'),path,{timeout:10000});
 console.log(path,15);
 await page.waitForTimeout(600);
};
try{
 await page.goto(s.dashboard);
 await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===15);
 await page.click('#sync');await page.click('#enable');await page.waitForSelector('#sync[aria-pressed=true]');
 const f=page.frameLocator('iframe').first();
 const click=async selector=>f.locator(selector).click({timeout:12000});
 await click('#startButton');await wait('period');
 await click('[data-days="7"]');await page.waitForTimeout(350);await click('#nextButton');await wait('budget');
 await click('#chipsList button:first-child');await page.waitForTimeout(350);
 console.log('enabled',await page.evaluate(()=>Array.from(frames).filter(w=>w.document.querySelector('#confirmKey:enabled')).length));
 await click('#confirmKey');await wait('main');
 await page.waitForTimeout(1700);
 const state=boardState(s.id);
 console.log('lastAction',state.lastAction,'issues',state.panes.flatMap(p=>p.issues.map(i=>i.code+':'+i.selector)).slice(0,5));
 assert.equal(state.panes.flatMap(p=>p.issues).filter(i=>i.code==='text-clip'&&i.box.w===1).length,0);
 let verifiedSeq=0;
 const snapshot=async(label)=>{
   const deadline=Date.now()+6500;
   while(Date.now()<deadline){
     const result=boardState(s.id).lastAction;
     if(result?.seq>verifiedSeq&&result.verified===14){verifiedSeq=result.seq;break}
     await page.waitForTimeout(100);
   }
   await page.waitForTimeout(350);
   const stages=await page.evaluate(()=>Array.from(frames,w=>{
     const d=w.document;
     return [d.querySelector('#settingsScreen').getAttribute('aria-hidden'),d.querySelector('#settingsEditModal').className].join(' ');
   }).reduce((a,k)=>{a[k]=(a[k]||0)+1;return a},{}));
   const action=boardState(s.id).lastAction;
   console.log(label,stages,action);
   const expected=(label==='back'?'true':'false')+' settings-edit-modal'+(label==='editor'?' show':'');
   assert.equal(stages[expected],15);
   assert.equal(action.verified,14);
   assert(page.frames().slice(1).every(frame=>new URL(frame.url()).pathname==='/main.html'));
 };
 await click('.settings-button');await snapshot('settings');
 await click('#settingsBudgetButton');await snapshot('editor');
 await page.waitForTimeout(800);
 const covered=boardState(s.id).panes.flatMap(p=>p.issues.filter(i=>i.code==='occlusion'));
 assert.deepEqual(covered,[]);
 await click('.settings-edit-modal-close');await snapshot('close');
 await click('.settings-back');await snapshot('back');
 await page.click('[data-mode=phone]');
 await page.waitForTimeout(300);
 assert.equal(await page.locator('article:not(.off)').count(),9);
 await page.screenshot({path:'/tmp/lab-overview.png',scale:'css'});
}catch(e){
 console.log(page.frames().slice(1).map(w=>w.url().split('/').pop()),boardState(s.id).lastAction);
 throw e;
}finally{await b.close();closeBoard(s.id)}
