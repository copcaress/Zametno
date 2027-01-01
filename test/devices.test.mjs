import test from 'node:test';
import assert from 'node:assert/strict';
import {baseline,baselineMeta,parseDeviceData,MAX_IMPORT_BYTES} from '../public/devices.js';

test('baseline preserves screenshot cohort, ordering, shares and approximation',()=>{
  assert.equal(baseline.length,14);
  assert.equal(baselineMeta.totalUsers,13587);
  assert.equal(baselineMeta.coveragePercent,78.72);
  assert.equal(baselineMeta.top10Percent,78.46);
  assert.equal(baseline[0].width,360);
  assert.equal(baseline[0].height,800);
  assert.equal(baseline[0].share,28.49);
  assert.equal(baseline[13].share,null);
  assert.equal(baseline[13].shareText,'<0.01%');
  assert.equal(new Set(baseline.map(r=>r.id)).size,14);
  assert.equal(Math.round(baseline.slice(0,10).reduce((sum,r)=>sum+r.share,0)*100)/100,78.46);
});
test('CSV supports quoted model lists and deduplicates exact rows',()=>{
  const data=parseDeviceData('viewport,users,device\r\n390x844,20,"iPhone 13, iPhone 14"\r\n360x800,80,Galaxy\r\n390x844,20,"iPhone 13, iPhone 14"','aggregate.csv');
  assert.equal(data.totalUsers,100);
  assert.equal(data.denominator,'imported');
  assert.equal(data.duplicateRows,1);
  assert.equal(data.rows[0].share,80);
  assert.deepEqual(data.rows[1].devices,['iPhone 13','iPhone 14']);
  assert.equal(data.rows[1].engine,'webkit');
});
test('semicolon CSV accepts decimal commas and less-than values',()=>{
  const data=parseDeviceData('width;height;share;top devices\n393;852;11,89%;iPhone 15\n440;956;<0,01%;iPhone 16 Pro Max','size.csv');
  assert.equal(data.rows[0].share,11.89);
  assert.equal(data.rows[1].shareText,'<0.01%');
  assert.equal(data.coveragePercent,11.89);
});
test('JSON combines aggregate categories and uses explicit denominator',()=>{
  const data=parseDeviceData(JSON.stringify({totalUsers:1000,rows:[
    {viewport:'360×800',count:200,model:'Galaxy'},
    {width:360,height:800,count:100,model:'Xiaomi'},
    {viewport:{width:390,height:844},users:80,device:'iPhone'},
    {width:1,height:1,count:20}
  ]}),'analytics.json');
  assert.equal(data.invalidRows,1);
  assert.equal(data.denominator,'declared');
  assert.equal(data.rows.length,2);
  assert.equal(data.rows[0].count,300);
  assert.equal(data.rows[0].share,30);
  assert.deepEqual(data.rows[0].devices,['Galaxy','Xiaomi']);
  assert.equal(data.coveragePercent,38);
});
test('JSON list permits manual unweighted viewport and explicit environment',()=>{
  const data=parseDeviceData(JSON.stringify([{width:1440,height:900,label:'My desktop',engine:'Chrome',dpr:1,touch:false}]),'custom.json');
  assert.equal(data.rows[0].share,null);
  assert.equal(data.rows[0].touch,false);
  assert.equal(data.rows[0].engine,'chromium');
  assert.equal(data.rows[0].label,'My desktop');
});
test('import rejects raw identities, malformed data, oversized files and overlapping shares',()=>{
  assert.throws(()=>parseDeviceData('viewport,user_id,users\n390x844,a,1','private.csv'),/агрегированные/);
  assert.throws(()=>parseDeviceData('[{"width":390,"height":844,"email":"x@example.com","count":1}]','private.json'),/агрегированные/);
  assert.throws(()=>parseDeviceData('['+' '.repeat(MAX_IMPORT_BYTES),'huge.json'),/512/);
  assert.throws(()=>parseDeviceData('viewport,share\n360x800,75\n390x844,55','overlap.csv'),/100%/);
  assert.throws(()=>parseDeviceData('viewport,share\n360x800,"5','bad.csv'),/кавычка/);
  assert.throws(()=>parseDeviceData('{"totalUsers":1,"rows":[{"viewport":"360x800","users":2}]}','bad.json'),/превышает/);
});
test('mixed share and count use declared cohort only; unknown share is marked',()=>{
  let data=parseDeviceData('{"totalUsers":1000,"rows":[{"viewport":"360x800","device":"Galaxy","share":10},{"viewport":"360x800","device":"Xiaomi","count":50}]}','aggregate.json');
  assert.equal(data.rows[0].share,15);
  data=parseDeviceData('viewport,share,count,device\n360x800,10,,Galaxy\n360x800,,50,Xiaomi','aggregate.csv');
  assert.equal(data.rows[0].shareText,'≥ 10.00%');
  data=parseDeviceData('viewport;users\n360x800;13,587','aggregate.csv');
  assert.equal(data.totalUsers,13587);
});
