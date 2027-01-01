const sizes=[[360,800],[390,844],[1440,900],[375,667],[393,852],[412,915],[430,932],[768,1024],[1024,768],[1280,800],[320,568],[1920,1080],[414,896],[375,812],[1366,768]];
export function profiles(count=15){
 if(!Number.isInteger(count)||count<1||count>15)throw Error('Choose 1–15 browser panes');
 return sizes.slice(0,count).map(([width,height],i)=>({id:i+1,width,height,engine:'browser'}));
}
export function layout(w,h,panes,focus,manual=null){
 const list=focus?panes.filter(p=>p.id===focus):panes;
 const gap=10,pad=14,bar=24,room=w-pad*2;
 // Keep the row membership stable as the user zooms.
 function pack(s){
   const rows=[];
   let row;
   for(const p of list){
     const width=Math.max(86,Math.ceil(p.width*s));
     if(!row||row.w+gap+width>room){row={w:0,h:0,items:[]};rows.push(row)}
     row.w+=width+(row.items.length?gap:0);
     row.h=Math.max(row.h,Math.ceil(p.height*s)+bar);
     row.items.push(p);
   }
   // Balance rows of phones without sacrificing the common fit scale.
   if(rows.length>1&&list.every(p=>p.width<600)){
     const perRow=Math.ceil(list.length/rows.length);
     const balanced=[];
     for(let i=0;i<list.length;i+=perRow){
       const items=list.slice(i,i+perRow);
       balanced.push({items,w:items.reduce((sum,p)=>sum+Math.max(86,Math.ceil(p.width*s))+gap,-gap),
         h:Math.max(...items.map(p=>Math.ceil(p.height*s)))+bar});
     }
     if(balanced.every(row=>row.w<=room)&&balanced.reduce((n,r)=>n+r.h+gap,0)<=h-pad*2+gap)return balanced;
   }
   return rows;
 }
 let fit=.05;
 for(let n=100;n>=5;n--){
   const rows=pack(n/100);
   if(rows.every(r=>r.w<=room)&&rows.reduce((v,r)=>v+r.h+gap,0)<=h-pad*2+gap){fit=n/100;break}
 }
 const scale=manual??fit;
 const rows=pack(fit);
 for(const row of rows){
   row.w=row.items.reduce((v,p)=>v+Math.max(86,Math.ceil(p.width*scale))+gap,-gap);
   row.h=Math.max(...row.items.map(p=>Math.ceil(p.height*scale)))+bar;
 }
 const cw=Math.max(w,...rows.map(row=>row.w+pad*2));
 const total=rows.reduce((v,row)=>v+row.h+gap,-gap);
 const ch=Math.max(h,total+pad*2);
 const boxes=[];
 let y=Math.max(pad,Math.floor((ch-total)/2));
 for(const row of rows){
   let x=Math.floor((cw-row.w)/2);
   for(const p of row.items){
     const sw=Math.ceil(p.width*scale),width=Math.max(86,sw);
     const height=Math.ceil(p.height*scale);
     boxes.push({id:p.id,x,y,scale,cw:width,ch:height+bar,bounds:{x:x+Math.floor((width-sw)/2),y:y+bar,width:sw,height}});
     x+=width+gap;
   }
   y+=row.h+gap;
 }
 return {boxes,width:cw,height:ch,scale};
}
