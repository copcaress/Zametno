import jpeg from 'jpeg-js';
import {randomBytes,createHmac,createHash} from 'node:crypto';

// Ephemeral equality only. Never put state, fingerprints or masks in report.json.
const key=randomBytes(32);
const tile=16;
const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex');
function inspect(){
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname)||!['http:','https:'].includes(location.protocol))return null;
 const masks=[],state=[location.href,scrollX,scrollY,document.readyState];
 const nodes=document.querySelectorAll('*');
 if(nodes.length>12000 || document.fonts.status!=='loaded'||document.readyState!=='complete')return null;
 for(const el of nodes){
   let kind;
   if(el.matches('input,textarea,select,[contenteditable],[data-private]'))kind='sensitive';
   else if(el.matches('iframe,canvas,video,object,embed')||el.shadowRoot)kind='unsupported';
   else if(el.matches('[data-vision-dynamic],time,[aria-live]')||el.getAnimations?.().length)kind='dynamic';
   else if(el.matches('[data-vision-adaptive]'))kind='adaptive';
   if(kind){
     const {left,top,right,bottom}=el.getBoundingClientRect();
     if(right>left&&bottom>top)masks.push({left,top,right,bottom,kind});
   }
   if(el.closest('[data-vision-dynamic],time,[aria-live]'))continue;
   state.push([el.localName,el.id,el.getAttribute('aria-expanded'),el.getAttribute('aria-selected'),
     el.open,el.checked,el.matches('input,textarea,select')?el.value:null,el.scrollLeft,el.scrollTop]);
   if(!el.matches('script,style,noscript'))for(const child of el.childNodes)
     if(child.nodeType===3)state.push(child.data.trim());
 }
 return {masks,state,scale:[devicePixelRatio,visualViewport?.scale,innerWidth,innerHeight,getComputedStyle(document.documentElement).zoom]};
}
function decode(bytes){return jpeg.decode(bytes,{useTArray:true,maxMemoryUsageInMB:256})}
function changes(a,b){
 const cols=Math.ceil(a.width/tile),counts=new Uint16Array(cols*Math.ceil(a.height/tile));
 for(let i=0;i<a.data.length;i+=4){
   if(Math.abs(a.data[i]-b.data[i])>40||Math.abs(a.data[i+1]-b.data[i+1])>40||Math.abs(a.data[i+2]-b.data[i+2])>40){
     const p=i/4;
     counts[Math.floor(p/a.width/tile)*cols+Math.floor(p%a.width/tile)]++;
   }
 }
 return counts;
}
export async function capture(page,width,height,profile){
 const snap=()=>page.screenshot({type:'jpeg',quality:76,animations:'disabled',caret:'hide',scale:'css',timeout:8000});
 const frames=[],masks=[];
 let state,limit;
 for(const delay of [0,107,173]){
   if(delay)await page.waitForTimeout(delay);
   const meta=await page.evaluate(inspect);
   if(!meta){limit='unsupported';break}
   const [dpr,scale,w,h,zoom]=meta.scale;
   if(dpr!==1||scale!==1||w!==width||h!==height||Number(zoom||1)!==1){limit='viewport';break}
   const digest=createHmac('sha256',key).update(JSON.stringify(meta.state)).digest('hex');
   if(state&&state!==digest){limit='state';break}
   state=digest;
   masks.push(...meta.masks);
   frames.push(await snap());
 }
 const screenshot=limit?await snap():frames.at(-1);
 if(limit)return {screenshot,vision:{limit}};
 const last=decode(screenshot);
 if(last.width!==width||last.height!==height)return {screenshot,vision:{limit:'viewport'}};
 const cols=Math.ceil(width/tile),rows=Math.ceil(height/tile);
 const excluded=new Array(cols*rows);
 for(const bytes of frames.slice(0,-1)){
   const diff=changes(last,decode(bytes));
   diff.forEach((n,i)=>{if(n>=4)excluded[i]='dynamic'});
 }
 for(const {left,top,right,bottom,kind} of masks){
   for(let y=Math.max(0,Math.floor(top/tile));y<Math.min(rows,Math.ceil(bottom/tile));y++)
     for(let x=Math.max(0,Math.floor(left/tile));x<Math.min(cols,Math.ceil(right/tile));x++)excluded[y*cols+x]=kind;
 }
 return {screenshot,vision:{width,height,profile,state,excluded,image:fingerprint(screenshot)}};
}

export function compareVision(a,b,localMask=[]){
 const x=a.vision,y=b.vision;
 if(!x||!y||x.limit||y.limit)return {limit:x?.limit||y?.limit||'unsupported'};
 const {width,height}=x;
 if(width!==y.width||height!==y.height||x.profile!==y.profile)return {limit:'viewport'};
 if(x.image!==fingerprint(a.screenshot)||y.image!==fingerprint(b.screenshot))return {limit:'unsupported'};
 if(x.state!==y.state)return {limit:'state'};
 const before=decode(a.screenshot),after=decode(b.screenshot);
 if([before,after].some(f=>f.width!==width||f.height!==height))return {limit:'viewport'};
 const counts=changes(before,after),cols=Math.ceil(width/tile);
 const excluded={dynamic:0,adaptive:0,sensitive:0,unsupported:0},pending=new Set(),regions=[];
 counts.forEach((n,i)=>{
   const kind=x.excluded[i]||y.excluded[i];
   if(kind){excluded[kind]++;localMask.push(i)}
   else if(n>=32)pending.add(i);
 });
 if(localMask.length===counts.length)return {limit:'masked'};
 // Four-connected components. Only coarse geometry crosses the review boundary.
 while(pending.size){
   const queue=[pending.values().next().value];
   pending.delete(queue[0]);
   let left=width,top=height,right=0,bottom=0,pixels=0;
   for(const i of queue){
     const col=i%cols,row=Math.floor(i/cols);
     left=Math.min(left,col*tile);top=Math.min(top,row*tile);
     right=Math.max(right,(col+1)*tile);bottom=Math.max(bottom,(row+1)*tile);
     pixels+=counts[i];
     for(const j of [i-cols,i+cols,col?i-1:-1,col+1<cols?i+1:-1])if(pending.delete(j))queue.push(j);
   }
   if(pixels<128)continue;
   const fragment=Array(8).fill(0);
   for(const i of queue){
     const u=((i%cols)*tile-left)*8/(right-left);
     const v=(Math.floor(i/cols)*tile-top)*8/(bottom-top);
     for(let row=Math.floor(v);row<Math.min(8,Math.ceil(v+tile*8/(bottom-top)));row++)
       for(let col=Math.floor(u);col<Math.min(8,Math.ceil(u+tile*8/(right-left)));col++)fragment[row]|=1<<col;
   }
   regions.push({fragment,x:left,y:top,w:Math.min(width,right)-left,h:Math.min(height,bottom)-top,pixels,reason:'stable-change-review'});
 }
 regions.sort((a,b)=>b.pixels-a.pixels);
 return {width,height,excluded,total:regions.length,regions:regions.slice(0,8)};
}
