// Seed this dedicated demo origin only; never export or import the user's storage.
// The read/write transaction serializes all fifteen startup iframes.
const now=new Date(),date=now.toLocaleDateString('sv-SE'),end=new Date(now);end.setDate(end.getDate()+29);
const ts=(h,m)=>new Date(now.getFullYear(),now.getMonth(),now.getDate(),h,m).getTime();
const tx=(id,amount,category,categoryColor,message,h,m,type='expense')=>({id:'tx:demo-'+id,kind:'tx',type,amount,date,timestamp:ts(h,m),status:'active',category,categoryColor,message});
const rows=[{id:'budget',amount:36000,timestamp:ts(8,0)},{id:'period',days:30,startDate:date,endDate:end.toLocaleDateString('sv-SE'),timestamp:ts(8,0)},{id:'lastLoginDate',value:date,timestamp:ts(8,0)},{id:'welcomeDate',value:date,timestamp:ts(8,0)},tx(1,180,'Кафе и рестораны','#D46A3A','Кофе',9,15),tx(2,340,'Продукты и супермаркеты','#39884F','Продукты',10,20),tx(3,120,'Транспорт','#6F85D8','Метро',11,5),tx(4,500,'','#2A2A2C','Подработка',12,25,'income')];
const db=await new Promise((ok,no)=>{const r=indexedDB.open('ZametnoDemoBudget_v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('userData',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
await new Promise((ok,no)=>{const t=db.transaction('userData','readwrite'),store=t.objectStore('userData'),check=store.get('budget');check.onsuccess=()=>{if(!check.result)for(const r of rows)store.put(r)};t.oncomplete=ok;t.onerror=()=>no(t.error)});
db.close();
await import('/app/main.js');
