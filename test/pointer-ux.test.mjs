import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
import {createBoard,closeBoard} from '../boards.mjs';

for(const engine of [chromium,webkit])test(engine.name()+' default cursor keeps live iframe clicks; Space is temporary; Shift selects',{timeout:45000},async t=>{
 const fixture=createServer((_,res)=>{
   res.setHeader('content-type','text/html');
   res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><h1>Test screen</h1><label>Input <input id="entry"></label><button id="action" onclick="document.querySelector(\'#count\').textContent=Number(document.querySelector(\'#count\').textContent)+1">Action</button><output id="count">0</output><div contenteditable="true" id="editable"></div>');
 });
 fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const board=await createBoard({project:'Pointer fixture',url:'http://127.0.0.1:'+fixture.address().port,count:3});
 t.after(()=>closeBoard(board.id));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto(board.dashboard);await page.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
 const surface=page.locator('#canvas'),frame=page.locator('iframe').first(),first=page.frameLocator('iframe').first(),action=first.locator('#action');
 const title=page.locator('article > button').first(),secondTitle=page.locator('article > button').nth(1);
 const count=()=>first.locator('#count').innerText();
 const nativePointer=()=>frame.evaluate(el=>!el.inert&&getComputedStyle(el).pointerEvents==='auto');
 const space=()=>surface.evaluate(el=>el.classList.contains('space-pan'));
 const picked=()=>page.locator('article.picked').count();
 assert(await nativePointer());assert.equal(await page.locator('#hand').count(),0);
 await action.click();assert.equal(await count(),'1');
 const input=first.locator('#entry');
 await input.click();await input.pressSequentially('a h v z');assert.equal(await input.inputValue(),'a h v z');
 assert(!(await space()));assert(await nativePointer());
 // Rapid native actions and typing must not leave the iframe inert or swallow a click.
 for(let i=0;i<3;i++){await input.press('Space');await action.click();assert(await nativePointer());await input.click()}
 assert.equal(await count(),'4');assert.equal(await input.inputValue(),'a h v z   ');
 // A native focused button still activates with Space; this is not a board shortcut.
 await action.focus();await action.press('Space');assert.equal(await count(),'5');assert(!(await space()));
 // Shift only affects selection on frame titles; it no longer covers the embedded app.
 await title.click();await page.keyboard.down('Shift');assert(await nativePointer());
 await secondTitle.click();assert.equal(await picked(),2);
 await page.keyboard.up('Shift');assert.equal(await picked(),2);
 await action.click({modifiers:['Shift']});assert.equal(await count(),'6');assert(await nativePointer());
 // Temporary pan initiated from a blank board; release the key while pointer is
 // still held, so dragging alone keeps capture until the gesture finishes.
 await surface.focus();await page.keyboard.down('Space');assert(await space());
 assert.equal(await page.locator('#pointer').getAttribute('aria-pressed'),'true');
 const before=await frame.boundingBox();
 const x=before.x+Math.min(50,before.width/3),y=before.y+Math.min(50,before.height/3);
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+57,y+39,{steps:4});
 await page.keyboard.up('Space');assert(!(await space()));
 assert.equal(await frame.evaluate(el=>getComputedStyle(el).pointerEvents),'none','active pointer capture preserves the drag');
 await page.mouse.up();
 const after=await frame.boundingBox();assert(Math.abs(after.x-before.x-57)<1&&Math.abs(after.y-before.y-39)<1);
 assert(await nativePointer());assert.equal(await count(),'6','pan never reaches embedded button');
 await action.click();assert.equal(await count(),'7');
 await page.click('#fit');
 // Space can also start over a non-control in the embedded document; releasing
 // it returns to the ordinary cursor. Input/contenteditable are excluded.
 await first.locator('h1').click();await page.keyboard.down('Space');assert(await space());await page.keyboard.up('Space');
 assert(!(await space()));assert(await nativePointer());
 const edit=first.locator('#editable');await edit.evaluate(el=>{el.textContent='edit';el.style.minHeight='28px'});
 await edit.click();await edit.press('End');await edit.press('Space');await edit.pressSequentially('text');
 assert.equal(await edit.innerText(),'edit text');assert(!(await space()));
 await action.click();assert.equal(await count(),'8');
 // The loss-of-focus cleanup handler is tested without switching the owner's app.
 await surface.focus();await page.keyboard.down('Space');assert(await space());
 await page.evaluate(()=>window.dispatchEvent(new Event('blur')));assert(!(await space()));await page.keyboard.up('Space');
 assert(await nativePointer());await action.click();assert.equal(await count(),'9');
 // Blank drag remains normal pan with no modifier, and never modifies a frame width.
 await page.click('#fit');const rect=await surface.boundingBox(),old=await frame.boundingBox();
 await page.mouse.move(rect.x+3,rect.y+4);await page.mouse.down();await page.mouse.move(rect.x+37,rect.y+28,{steps:4});await page.mouse.up();
 const moved=await frame.boundingBox();assert(Math.abs(moved.x-old.x-34)<1&&Math.abs(moved.y-old.y-24)<1);assert.equal(moved.width,old.width);
 // A title drag edits just the selected frame's position and remains undoable.
 await page.click('#fit');await title.click();
 const titleOld=await title.boundingBox(),peerOld=await secondTitle.boundingBox();
 await page.mouse.move(titleOld.x+8,titleOld.y+9);await page.mouse.down();
 await page.mouse.move(titleOld.x+36,titleOld.y+26,{steps:4});await page.mouse.up();
 const titleNew=await title.boundingBox();assert(Math.abs(titleNew.x-titleOld.x-28)<1&&Math.abs(titleNew.y-titleOld.y-17)<1);
 assert.deepEqual(await secondTitle.boundingBox(),peerOld);
 await page.keyboard.press('Control+z');assert.deepEqual(await title.boundingBox(),titleOld);
 await page.click('#inspect');assert.equal(await frame.evaluate(el=>el.inert),true);
 await page.click('#pointer');assert(await nativePointer());await action.click();assert.equal(await count(),'10');
 assert.deepEqual(errors,[]);
 // With only six tools, even 320px touch keeps full 44px targets.
 const touch=await browser.newPage({viewport:{width:320,height:780},hasTouch:true,isMobile:true});
 await touch.goto(board.dashboard);await touch.waitForFunction(()=>document.querySelectorAll('article.ready').length===3);
 const dock=await touch.locator('.board-tools').boundingBox();
 assert(dock.x>=0&&dock.x+dock.width<=320);
 assert.deepEqual(await touch.locator('.board-tools button').evaluateAll(buttons=>
  buttons.map(b=>Math.min(b.getBoundingClientRect().width,b.getBoundingClientRect().height)>=44)),[true,true,true,true,true,true]);
});
