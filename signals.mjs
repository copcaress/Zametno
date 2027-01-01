import {z} from 'zod';

const number=z.number().finite();
const box=z.object({x:number,y:number,w:number,h:number});
const pair=z.tuple([number,number]);
const rules={
  overflow:['Минимальная ширина или смещение блока может выводить его за экран.',
    {excess:number,documentWidth:number,viewportWidth:number}],
  'text-clip':['Ограничение размера контейнера может обрезать строку. Проверьте, задумано ли сокращение.',
    {fragment:box,client:pair,scroll:pair}],
  occlusion:['Слой над элементом может перехватывать нажатия. Проверьте порядок слоёв и открытые окна.',
    {blockerBox:box,sampleFractions:z.array(pair).length(3)}],
  'tap-target':['Размер или внутренние отступы могут оставлять мало места для нажатия. Проверьте соседние цели.',
    {width:number,height:number,minimum:number}]
};

// Project measurements onto a numeric allowlist before preview and again at stdio.
const variants=Object.entries(rules).map(([rule,[cause,fields]])=>z.object({
  rule:z.literal(rule),cause:z.literal(cause),status:z.literal('hypothesis'),
  members:z.array(z.object({width:number,height:number,index:number.int().nonnegative(),
    severity:z.enum(['warning','error']),box,evidence:z.object(fields)})).min(1)
}));
export const signalPacket=z.object({
  id:z.string().regex(/^[a-f0-9]{16}$/),engine:z.enum(['chromium','webkit']),
  groups:z.array(z.discriminatedUnion('rule',variants))
});

export function analyzeSignals({id,params,results}){
  const groups=new Map();
  for(const {width,height,url,issues} of results){
    for(const [index,i] of issues.entries()){
      const {code,selector,severity,box,evidence}=i;
      // Only a simple unique id from auditDocument is a candidate across loads.
      // Positional paths and duplicate ids can silently refer to other elements.
      const stable=s=>/^#[a-zA-Z_][\w-]*$/.test(s);
      const blocker=code==='occlusion'?evidence.blocker:null;
      const key=url&&stable(selector)&&(!blocker||stable(blocker))
        ? JSON.stringify([url,code,selector,blocker]) : Symbol();
      if(!groups.has(key))groups.set(key,{rule:code,cause:rules[code][0],status:'hypothesis',members:[]});
      groups.get(key).members.push({width,height,index,severity,box,evidence});
    }
  }
  return signalPacket.parse({id,engine:params.engine,groups:[...groups.values()]});
}
