import {randomBytes,createHash} from 'node:crypto';
import {mkdir,open,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {userStateDir} from './scripts/state-paths.mjs';
import {protectWindowsPrivateDirectory,assertWindowsPrivatePath} from './scripts/windows-private-state.mjs';
import {z} from 'zod';
import {localURL} from './live.mjs';

const limit=32768;
function check(ok){
 if(!ok)throw Error('Invalid scenario set');
}
const unsafe=/secret|token|password|passwd|api[- ]?key|bearer|private|credential|jwt|xox[baprs]-|cookie|session|auth|(?:^|[ -])sk-|gh[pousr]-|akia|парол|секрет|ключ|\d{6}|[a-z0-9]{21}/i;
const key=z.string().max(48).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/).refine(s=>!unsafe.test(s));
const name=z.string().max(60).regex(/^[a-zа-яё][a-zа-яё0-9]*(?:[ -][a-zа-яё0-9]+)*$/i).refine(s=>!unsafe.test(s));
const timeoutMs=z.int().min(100).max(5000);
const condition=z.strictObject({op:z.literal('visible'),target:key,timeoutMs});
const step=z.discriminatedUnion('op',[condition,z.strictObject({op:z.literal('open'),target:key,timeoutMs})]);
const scenario=z.strictObject({
 id:key,name,prepare:key.nullable(),initial:condition,
 steps:z.array(step).min(1).max(20),final:condition
});
const scope={version:z.literal(1),project:key,origin:z.string().max(128)};
const declaration=z.strictObject({...scope,scenarios:z.array(scenario).max(32)});
const keys=z.array(key).max(128);
const forbidden=/(?:^|-)(?:submit|delete|purchase|checkout|charge|transfer|send|destroy|confirm|buy|erase|remove|publish|pay|payment|request|fetch|navigate|eval|shell|script|execute|reset)(?:-|$)/;
const safeKeys=keys.refine(list=>list.every(k=>!forbidden.test(k)));
const policy=z.strictObject({...scope,fixtures:safeKeys,open:safeKeys,visible:keys});

// Only a trusted local caller supplies policy. It never comes from board HTTP data.
export function scenarioStore({project,origin},permissions){
 try{
   const rules=policy.parse(permissions);
   check(rules.project===project&&rules.origin===origin&&new URL(localURL(origin)).origin===origin);
   const id=createHash('sha256').update(JSON.stringify([origin,project])).digest('hex');
   const dir=join(userStateDir(),'scenarios',id);
   const file=join(dir,'set.json');
   function validate(raw){
     try{
       check(typeof raw==='string'&&Buffer.byteLength(raw)<=limit);
       // JSON.parse collapses duplicate keys. Count member separators outside strings.
       const members=s=>s.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length-1;
       const data=declaration.parse(JSON.parse(raw));
       check(members(raw)===members(JSON.stringify(data)));
       check(data.project===project&&data.origin===origin);
       const ids=new Set();
       for(const item of data.scenarios){
         check(!ids.has(item.id));
         ids.add(item.id);
         check(item.prepare===null||rules.fixtures.includes(item.prepare));
         let total=0;
         for(const action of [item.initial,...item.steps,item.final]){
           check(rules[action.op].includes(action.target));
           total+=action.timeoutMs;
         }
         check(total<=30000);
       }
       check(Buffer.byteLength(JSON.stringify(data))<=limit);
       return data;
     }catch{throw Error('Invalid scenario set')}
   }
   async function load(){
     let handle;
     try{
       try{handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)}
       catch(e){if(e.code==='ENOENT')return null;throw e}
       const stat=await handle.stat();
       check(stat.isFile()&&stat.size<=limit);
       await assertWindowsPrivatePath(file);
       const bytes=Buffer.alloc(limit+1);
       let n=0;
       while(n<=limit){
         const {bytesRead}=await handle.read(bytes,n,bytes.length-n,null);
         if(!bytesRead)break;
         n+=bytesRead;
       }
       check(n<=limit);
       return validate(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n)));
     }catch{throw Error('Scenario set unavailable')}
     finally{await handle?.close().catch(()=>{})}
   }
   async function save(raw){
     const data=validate(raw);
     const temp=join(dir,randomBytes(16).toString('hex'));
     let handle;
     try{
       await mkdir(dir,{recursive:true,mode:0o700});
       await protectWindowsPrivateDirectory(dir);
       handle=await open(temp,'wx',0o600);
       await assertWindowsPrivatePath(temp);
       await handle.writeFile(JSON.stringify(data));
       await handle.close();
       await rename(temp,file);
     }catch{
       if(handle){
         await handle.close().catch(()=>{});
         await unlink(temp).catch(()=>{});
       }
       throw Error('Scenario save failed');
     }
   }
   return {validate,load,save};
 }catch{throw Error('Invalid scenario policy')}
}
