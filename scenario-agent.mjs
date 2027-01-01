import {createHash,randomBytes} from 'node:crypto';
import {scenarioStore} from './scenarios.mjs';
import {z} from 'zod';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const token=z.string().regex(/^[a-f0-9]{32}$/);
const request=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('prepare'),raw:z.string().max(32768)}),
 z.strictObject({action:z.literal('run'),revision:digest,scenario:z.string().max(48),code:token}),
 z.strictObject({action:z.literal('status'),revision:digest})
]);
const states=z.array(z.strictObject({
 id:z.int().positive(),width:z.int().positive(),height:z.int().positive(),
 state:z.enum(['waiting','verified','skipped','error']),
 reason:z.enum(['pending','observed','missing','ambiguous','unsafe','timeout','changed','unavailable']),
 step:z.int().min(0).max(23)
})).max(24);

export async function agentAction(b,input){
 try{
  const args=request.parse(input);
  if(args.action==='prepare'){
   // Immutable for this board. Never accept permissions from the declaration or transport.
   if(b.agent||b.scenarioLoad||b.target.pathname.startsWith('//'))throw Error();
   const matches=JSON.parse(process.env.ZAMETNO_TEST_POLICIES||'[]')
    .filter(p=>p.project===b.project&&p.origin===b.target.origin);
   if(matches.length!==1)throw Error();
   const set=scenarioStore({project:b.project,origin:b.target.origin},matches[0]).validate(args.raw);
   if(!set.scenarios.length)throw Error();
   const revision=createHash('sha256').update(JSON.stringify([b.target.href,matches[0],set])).digest('hex');
   b.agent={revision,set};
   return {revision,...set};
  }
  if(!b.agent||!b.tab||args.revision!==b.agent.revision||b.task||
    (args.action==='run'&&!b.agent.set.scenarios.some(s=>s.id===args.scenario)))throw Error();
  const reply=await new Promise(resolve=>{
   const timer=setTimeout(()=>finish(null),5500);
   function finish(data){clearTimeout(timer);delete b.task;resolve(data)}
   b.task={finish,expires:Date.now()+5500,command:{...args,nonce:randomBytes(16).toString('hex'),tab:b.tab}};
  });
  if(!reply||!b.agent.set.scenarios.some(s=>s.id===reply.scenario))throw Error();
  if(args.action==='run'){
   if(reply.scenario!==args.scenario||reply.started!==true)throw Error();
   return {started:true};
  }
  return {revision:args.revision,scenario:reply.scenario,panes:states.parse(reply.panes)};
 }catch{throw Error('Scenario unavailable or approval invalid')}
}
