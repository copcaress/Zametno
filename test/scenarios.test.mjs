import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,stat,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {boardScenarios,createBoard,closeBoards} from '../boards.mjs';
import {scenarioStore} from '../scenarios.mjs';
import {assertWindowsPrivatePath} from '../scripts/windows-private-state.mjs';

test('closed scenario contract, two projects on one origin, restart and corruption',async t=>{
 const old=process.env.XDG_STATE_HOME;
 const state=process.env.XDG_STATE_HOME=await mkdtemp(join(tmpdir(),'scenario-'));
 let requests=0;
 const app=createServer((req,res)=>{requests++;res.end()});
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{
   closeBoards();app.close();
   if(old===undefined)delete process.env.XDG_STATE_HOME;else process.env.XDG_STATE_HOME=old;
   await rm(state,{recursive:true,force:true});
 });
 const origin='http://127.0.0.1:'+app.address().port;
 const sets=[];
 for(const [project,target,title] of [['budget','summary','Итоги'],['reader','paywall','Доступ']]){
   const scope={version:1,project,origin};
   const rules={...scope,fixtures:['sample-'+project],open:['show-'+target],visible:['ready',target]};
   const board=await createBoard({project,url:origin+'/'+project});
   const store=boardScenarios(board.id,rules);
   const initial={op:'visible',target:'ready',timeoutMs:1000};
   const item={id:'preview',name:title,prepare:rules.fixtures[0],initial,
     steps:[{op:'open',target:rules.open[0],timeoutMs:1000}],final:{...initial,target}};
   const data={...scope,scenarios:[item]};
   assert.equal(await store.load(),null);
   assert.throws(()=>boardScenarios(board.id,{...rules,project:'other'}));
   assert.throws(()=>boardScenarios(board.id,{...rules,open:['submit']}));
   const endpoint=new URL('scenarios',board.dashboard);
   for(const [method,source,status] of [['GET',endpoint.origin,404],['POST',endpoint.origin,404],['POST',origin,403]]){
     const result=await fetch(endpoint,{method,headers:{origin:source}});
     assert.equal(result.status,status);
     await result.text();
   }
   await store.save(JSON.stringify(data));
   sets.push({rules,data,store,item});
 }
 const [{rules,data,store,item},other]=sets;
 const dir=join(state,'zametno','scenarios');
 const files=async()=>Promise.all((await readdir(dir)).sort().map(async d=>{
   const file=join(dir,d,'set.json');
   if(process.platform==='win32')await assertWindowsPrivatePath(file);
   else assert.equal((await stat(file)).mode&0o777,0o600);
   return [file,await readFile(file,'utf8')];
 }));
 const before=await files();
 assert.equal(before.length,2);
 const step=item.steps[0];
 const invalid=[other.data,{...data,version:2},{...data,extra:true},{...data,origin:'https://example.invalid'},
   {...data,scenarios:[item,item]},{...data,scenarios:Array(33).fill(item)},
   ...[{prepare:'sample-reader'},{prepare:{js:'alert(1)'}},{initial:null},{final:{...item.final,target:'*'}},
     {id:'secret-canary'},{name:'Bearer SECRET'},{name:'sk-abcdef'},{steps:Array(21).fill(step)},
     {steps:Array(6).fill({...step,timeoutMs:5000})},
     ...['click','js','navigate','submit','pay','fetch','shell','fill','delete'].map(op=>({steps:[step,{...step,op}]})),
     ...[{timeoutMs:0},{timeoutMs:5001},{target:'show-paywall'},{target:'https://example.invalid'},
       {value:'SECRET'},{selector:'button'},{target:'submit'}].map(change=>({steps:[step,{...step,...change}]}))
   ].map(change=>({...data,scenarios:[{...item,...change}]}))];
 for(const raw of [JSON.stringify(data).replace('{','{"__proto__":{},'),...invalid.map(v=>JSON.stringify(v)),'SECRET',' '.repeat(32769),JSON.stringify(data).replace('{','{"version":9,')]){
   await assert.rejects(store.save(raw),{message:'Invalid scenario set'});
 }
 assert.deepEqual(await files(),before);
 assert.equal(await scenarioStore({...rules,origin:origin.replace('127.0.0.1','localhost')},
   {...rules,origin:origin.replace('127.0.0.1','localhost')}).load(),null);
 await assert.rejects(scenarioStore(rules,{...rules,fixtures:[]}).load());
 closeBoards();
 const script=`
   import {boardScenarios,createBoard,closeBoards} from './boards.mjs';
   const rules=JSON.parse(process.argv[1]);
   const board=await createBoard({project:rules.project,url:rules.origin});
   console.log(JSON.stringify(await boardScenarios(board.id,rules).load()));
   closeBoards();`;
 for(const entry of sets){
   const output=execFileSync(process.execPath,['--input-type=module','-e',script,JSON.stringify(entry.rules)],{encoding:'utf8'});
   assert.deepEqual(JSON.parse(output),entry.data);
 }
 const file=before.find(([,s])=>JSON.parse(s).project===rules.project)[0];
 for(const bad of [JSON.stringify(other.data),'SECRET','x'.repeat(32769)]){
   await writeFile(file,bad);
   await assert.rejects(store.load(),{message:'Scenario set unavailable'});
   assert.deepEqual(await other.store.load(),other.data);
 }
 assert.equal(requests,0);
 t.diagnostic('Rejected declarations: '+(invalid.length+4)+', upstream requests: '+requests);
});
