import {capture} from './vision.mjs';
import { chromium, webkit } from 'playwright';

export const engines = { chromium, webkit };
export const presets = [320, 375, 390, 430, 768, 1024, 1440, 1920];
export const MAX_WIDTHS = 60;
export const heightFor = w => w <= 500 ? Math.max(568, Math.round(w * 2.12)) : w <= 900 ? 1024 : Math.max(768, Math.round(w * 0.625));
export function extractWidths(queries) {
  const widths = new Set();
  for (const query of queries) {
    // CSS width media features only; do not confuse height or device-width with viewport width.
    const patterns = [/(?<![\w-])(?:min-|max-)?width\s*(?::|[<>]=?|=)\s*(\d*\.?\d+)\s*(px|em|rem)\b/gi, /(\d*\.?\d+)\s*(px|em|rem)\s*[<>]=?\s*width\b/gi];
    // Run independently so chained range constraints share the width token.
    for (const re of patterns) for (const m of query.matchAll(re)) {
      const n = Number(m[1]) * (m[2].toLowerCase() === 'px' ? 1 : 16);
      if (n >= 240 && n <= 2560) widths.add(n);
    }
  }
  return [...widths].sort((a,b) => a-b);
}
export function planWidths({ breakpoints=[], custom=[], min=320, max=1920, auto=true, step=0 }={}) {
  const map = new Map();
  const add = (value, label) => {const w=Math.round(value); if(w<min||w>max)return; if(!map.has(w))map.set(w,new Set());map.get(w).add(label);};
  presets.forEach(w=>add(w,'preset'));
  custom.forEach(w=>add(w,'custom'));
  add(min,'range');add(max,'range');
  if(step>=16)for(let w=min;w<=max;w+=step)add(w,'sweep');
  if(auto) for(const b of breakpoints){
    const lo=Math.floor(b), hi=Math.ceil(b);
    [lo-1,lo,hi,hi+1].forEach(w=>add(w,`CSS ${b}px`));
  }
  const all=[...map].sort((a,b)=>a[0]-b[0]).map(([width,labels])=>({width,labels:[...labels]}));
  if(all.length<=MAX_WIDTHS) return {widths:all,truncated:0};
  const mandatory=all.filter(x=>x.labels.some(l=>l!=='sweep'&&!l.startsWith('CSS ')));
  const edges=all.filter(x=>x.labels.some(l=>l.startsWith('CSS '))&&!mandatory.includes(x));
  const remaining=[...edges,...all.filter(x=>!mandatory.includes(x)&&!edges.includes(x))];
  // Keep complete clusters of adjacent breakpoints where possible; still list untested widths.
  const selected=new Set(mandatory.slice(0,MAX_WIDTHS));
  const room=MAX_WIDTHS-selected.size;
  if(edges.length<=room){for(const x of edges)selected.add(x);const sweep=remaining.slice(edges.length),n=MAX_WIDTHS-selected.size;for(let i=0;i<n;i++)selected.add(sweep[Math.floor(i*sweep.length/Math.max(1,n))]);}
  else for(let i=0;i<room;i++)selected.add(edges[Math.floor(i*edges.length/Math.max(1,room))]);
  return {widths:[...selected].filter(Boolean).sort((a,b)=>a.width-b.width),truncated:all.length-selected.size};
}
import {auditDocument} from './public/audit.mjs';
export {auditDocument};
export async function scan(browser,url,width,height,{dark=false,reduced=true,settle=180}={}){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,colorScheme:dark?'dark':'light',reducedMotion:reduced?'reduce':'no-preference',acceptDownloads:false});
  try{
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>{if(errors.length<8)errors.push(String(e.message).slice(0,300))});
    const css=[]; const parsing=new Set();
    page.on('response',resp=>{if(resp.request().resourceType()==='stylesheet'){
      const p=resp.text().then(s=>{for(const m of s.matchAll(/@media\s*([^{}]+?)\s*\{/gi))if(css.length<500)css.push(m[1])}).catch(()=>{});parsing.add(p);p.finally(()=>parsing.delete(p));
    }});
    const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
    const loaded=await page.waitForLoadState('load',{timeout:3500}).then(()=>true,()=>false);
    const start=loaded?await page.evaluate(auditDocument,'start'):null;
    await Promise.race([page.evaluate(()=>document.fonts.ready).catch(()=>{}),new Promise(r=>setTimeout(r,1400))]);
    await page.waitForTimeout(settle); await Promise.race([Promise.all([...parsing]),new Promise(r=>setTimeout(r,500))]);
    const audit=await page.evaluate(auditDocument,'finish');
    const {screenshot,vision}=await capture(page,width,height,[browser.browserType().name(),dark,reduced].join('/'));
    return {...audit,start,queries:[...new Set([...audit.queries,...css])],title:await page.title(),url:page.url(),status:response?.status()??null,errors,screenshot,vision};
  }finally{await context.close()}
}

// Compare successful samples in width order, independent of worker completion.
export function compareLayouts(samples){
  const minima=new Map();
  let previous;
  for(const row of [...samples].sort((a,b)=>a.width-b.width)){
    if(row.failure)continue;
    for(const issue of row.issues){
      const key=JSON.stringify([row.url,issue.code,issue.selector]);
      if(!minima.has(key))minima.set(key,row.width);
      issue.minTestedWidth=minima.get(key);
    }
    const index=list=>new Map(list?.map(item=>[item.selector,item]));
    const initial=index(row.start);
    const adjacent=index(previous&&previous.url===row.url?previous.layout:null);
    row.observations=[];
    for(const current of row.layout){
      const {selector,box}=current;
      const start=initial.get(selector),before=adjacent.get(selector);
      if(start){
        const dx=box.x-start.box.x,dy=box.y-start.box.y;
        if(Math.max(Math.abs(dx),Math.abs(dy))>2)
          row.observations.push({selector,kind:'shift',dx,dy,from:start.box,to:box});
      }
      if(before){
        const changes=Object.keys(current).filter(k=>k!=='box'&&k!=='selector'&&before[k]!==current[k]);
        if(changes.length&&row.observations.length<20)row.observations.push({selector,kind:'composition',fromWidth:previous.width,
          fromHeight:previous.height,changes,from:before,to:current});
      }
      if(row.observations.length>=20)break;
    }
    previous=row;
  }
}
