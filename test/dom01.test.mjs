import {analyzeSignals} from '../signals.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {auditDocument} from '../public/audit.mjs';

// Each label names the rule and the element that a reviewer should inspect.
const cases=[];
function pair(name, rule, defect, control, selector='#target'){
  cases.push({name:name+' / defect', html:defect, labels:[[rule,selector]]},
    {name:name+' / intentional', html:control, labels:[]});
}
const wide=(width,child=440)=>`<div style="width:${width}"><div id="target" style="width:${child}px;height:40px;background:teal"></div></div>`;
pair('viewport','overflow',wide('100%'),wide('100%;overflow-x:auto'));
pair('local container','overflow',wide('180px',240),
  wide('180px;overflow-x:auto',240));
const label=extra=>`<div id="target" style="width:75px;overflow:hidden;white-space:nowrap;${extra}">Delivery instructions</div>`;
pair('single line','text-clip',label(''),label('text-overflow:ellipsis'));
const lines=extra=>`<div id="target" style="width:80px;height:20px;line-height:20px;overflow:hidden;${extra}">Delivery instructions for this address</div>`;
pair('multiple lines','text-clip',lines(''),lines('display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1'));
cases.push({name:'accessible hidden label',html:'<span style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">Delivery instructions</span>',labels:[]});
const button='<button id="target">Save</button>';
const cover='<div class="cover"></div>';
const modal=inside=>`<button>Background</button><dialog>${button}${inside}</dialog>`;
pair('modal','occlusion',modal(cover),modal(''));
const nav=top=>button+`<nav style="position:fixed;top:${top}px;width:140px;height:48px;background:white">Navigation</nav>`;
pair('fixed navigation','occlusion',nav(0),nav(60));
pair('covered button','occlusion',button+cover,button+cover.replace('class=', 'style="pointer-events:none" class='));
pair('small button','tap-target',button.replace('<button','<button style="height:16px"'),button);

for(const engine of [chromium,webkit])test(engine.name()+' DOM-01 labeled iframe corpus',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent('<iframe style="width:360px;height:480px"></iframe>');
  const frame=page.frames()[1];
  const rows=[];
  for(const sample of cases){
    await frame.setContent('<!doctype html><style>body{margin:0}button{width:100px;height:40px}.cover{position:absolute;inset:0;background:white}</style>'+sample.html);
    if(await frame.locator('dialog').count())await frame.locator('dialog').evaluate(el=>el.showModal());
    const measure=async(name,labels)=>{
      const result=await frame.evaluate(auditDocument);
      assert.equal(result.viewport.width,360);
      const packet=analyzeSignals({id:'0'.repeat(16),params:{engine:engine.name()},
        results:[{...result,...result.viewport,url:'local'}]});
      const grouped=packet.groups.flatMap(g=>g.members.map(m=>[g.rule,result.issues[m.index].selector]));
      rows.push({name,labels,grouped,actual:result.issues.map(i=>[i.code,i.selector])});
    };
    await measure(sample.name,sample.labels);
    if(await frame.locator('dialog').count()){
      await frame.locator('dialog').evaluate(el=>el.close());
      await measure(sample.name+' / closed',[]);
    }
  }
  assert.equal(rows.length,19);
  for(const field of ['actual','grouped']){
    let TP=0,FP=0,FN=0;
    for(const row of rows){
      const remaining=row.labels.map(x=>JSON.stringify(x));
      for(const pair of row[field]){
        const index=remaining.indexOf(JSON.stringify(pair));
        if(index<0)FP++;
        else {TP++;remaining.splice(index,1)}
      }
      FN+=remaining.length;
    }
    t.diagnostic(JSON.stringify({field,TP,FP,FN,precision:TP/(TP+FP),recall:TP/(TP+FN)}));
    assert.deepEqual([TP,FP,FN],[7,0,1]);
  }
  for(const row of rows)assert.deepEqual(row.grouped,row.actual,row.name);
  const regressions=[];
  for(const rule of ['overflow','text-clip','occlusion','tap-target']){
    let expected=0,missed=0,extra=0;
    for(const {name,labels,actual} of rows){
      const selectors=list=>list.filter(([code])=>code===rule).map(([,selector])=>selector);
      const wanted=selectors(labels),found=selectors(actual);
      expected+=wanted.length;
      for(const selector of wanted)if(!found.includes(selector)){missed++;
        if(!(name==='local container / defect'&&rule==='overflow'&&selector==='#target'))regressions.push([name,rule,selector,'FN']);
        t.diagnostic('FN '+name+' '+rule+' '+selector)}
      for(const selector of found)if(!wanted.includes(selector)){extra++;regressions.push([name,rule,selector,'FP']);t.diagnostic('FP '+name+' '+rule+' '+selector)}
    }
    t.diagnostic(`${rule}: expected=${expected} FN=${missed} FP=${extra} states=${rows.length}`);
  }
  assert.deepEqual(regressions,[]);
});

test('AI-01 preserves false alarms, separates rules, paths and redirects',()=>{
  const tap={code:'tap-target',selector:'#save',severity:'warning',box:{x:1,y:2,w:60,h:18},
    evidence:{width:60,height:18,minimum:24},status:'confirmed'};
  const wide={...tap,code:'overflow',severity:'error',evidence:{excess:40,documentWidth:400,viewportWidth:360}};
  const path={...tap,selector:'button:nth-of-type(2)'};
  const results=[360,390,420].map(width=>({width,height:600,url:width===420?'other':'local',
    issues:width===360?[tap,path,wide]:[tap,path]}));
  const {groups}=analyzeSignals({id:'0'.repeat(16),params:{engine:'webkit'},results});
  assert.deepEqual(groups.map(g=>g.members.length),[2,1,1,1,1,1]);
  assert.ok(groups.every(g=>g.status==='hypothesis'));
  assert.equal(groups[2].rule,'overflow');
  assert.equal(groups[2].members[0].severity,'error');
  assert.equal(groups[0].members[1].severity,'warning');
});

// Outside DOM-01. The temporary loading shield deliberately blocks clicks.
// The same geometry under a stray header is a defect. Intent is not observable.
for(const engine of [chromium,webkit])test(engine.name()+' AI-01 mixed intent',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent('<iframe height="500"></iframe>');
  const frame=page.frames()[1],results=[];
  for(const width of [360,390,640]){
    await page.locator('iframe').evaluate((el,w)=>el.width=w,width);
    await frame.setContent('<!doctype html><button id="save" style="height:16px;width:80px">Save</button>'+
      (width===640?'':'<div id="shield" style="position:fixed;inset:0;background:white">'+
      (width===360?'Navigation':'Loading')+'</div>'));
    const audit=await frame.evaluate(auditDocument);
    results.push({...audit,...audit.viewport,url:'local'});
  }
  const {groups}=analyzeSignals({id:'1'.repeat(16),params:{engine:engine.name()},results});
  assert.deepEqual(groups.map(g=>[g.rule,g.status,g.members.map(m=>m.width)]),[
    ['tap-target','hypothesis',[360,390]],['occlusion','hypothesis',[360,390]]]);
  assert.equal(groups[1].members[1].evidence.blockerBox.w,390);
});
