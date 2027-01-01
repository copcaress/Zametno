import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,readdir} from 'node:fs/promises';
const root=fileURLToPath(new URL('./public/budget-demo/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'};
const routes=new Set();
async function list(dir,prefix=''){
 for(const item of await readdir(dir,{withFileTypes:true})){
  const rel=prefix+item.name,full=path.join(dir,item.name);
  if(item.isDirectory()&&!['licenses'].includes(item.name))await list(full,rel+'/');
  else if(item.isFile()&&Object.hasOwn(types,path.extname(rel)))routes.add('/'+rel);
 }
}
export async function startBudgetDemo(){
 await list(root);
 let origin;
 const server=http.createServer(async(req,res)=>{
  const reply=(status,data='',headers={})=>{res.writeHead(status,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(req.method==='HEAD'?undefined:data)};
  try{
   if(req.headers.host!==new URL(origin).host||req.headers['service-worker'])return reply(403);
   if(!['GET','HEAD'].includes(req.method))return reply(405);
   const p=decodeURIComponent(new URL(req.url,origin).pathname);
   if(!routes.has(p))return reply(404);
   const body=await readFile(path.join(root,p.slice(1)));
   // The app is the public client, but all networking is confined to its
   // isolated loopback origin. No worker, native startup, download or API route.
   return reply(200,body,{'Content-Type':types[path.extname(p)],'Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"});
  }catch{return reply(404)}
 });
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});
 origin='http://127.0.0.1:'+server.address().port;
 return {url:origin+'/main.html',close:()=>server.close()};
}
