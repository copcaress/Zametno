/**
 * Device viewport catalog and privacy-preserving import of aggregate data.
 * Sizes are CSS viewport pixels, not device-panel physical resolutions.
 * The baseline is the owner's supplied screenshot, not global market share.
 */
export const MAX_IMPORT_BYTES=512*1024;
export const MAX_IMPORT_ROWS=500;
const mobile=(width,height,label,share,engine,dpr,devices,shareText)=>({
  id:'mobile-'+width+'x'+height,width,height,label,share,
  shareText:shareText??(share===null?'—':share.toFixed(2)+'%'),
  engine,touch:true,dpr,devices
});
export const baseline=[
  mobile(360,800,'Galaxy / Xiaomi / Redmi',28.49,'chromium',3,['Galaxy S24','Galaxy S25','Galaxy A55','Galaxy A54','Xiaomi','Redmi']),
  mobile(390,844,'iPhone 12 / 13 / 14',14.94,'webkit',3,['iPhone 13','iPhone 12','iPhone 13 Pro','iPhone 14','iPhone 12 Pro']),
  mobile(393,852,'iPhone 14 Pro / 15',11.89,'webkit',3,['iPhone 15','iPhone 15 Pro','iPhone 14 Pro']),
  mobile(430,932,'iPhone 14 / 15 Pro Max',7.11,'webkit',3,['iPhone 15 Pro Max','iPhone 14 Pro Max','iPhone 15 Plus']),
  mobile(414,896,'iPhone 11 / XR',6.70,'webkit',2,['iPhone 11','iPhone XR','iPhone 11 Pro Max','iPhone XS Max']),
  mobile(428,926,'iPhone 12 / 13 Pro Max',3.28,'webkit',3,['iPhone 13 Pro Max','iPhone 12 Pro Max','iPhone 14 Plus']),
  mobile(375,812,'iPhone mini / X',3.16,'webkit',3,['iPhone 12 mini','iPhone 13 mini','iPhone 11 Pro','iPhone XS','iPhone X']),
  mobile(412,915,'Google Pixel 7 / 8 / 9',1.64,'chromium',2.625,['Pixel 7','Pixel 7 Pro','Pixel 8','Pixel 9','Pixel 6a','Pixel 8 Pro']),
  mobile(375,667,'iPhone SE / 7 / 8',0.96,'webkit',2,['iPhone SE (2nd/3rd gen)','iPhone 7','iPhone 8','iPhone 6s']),
  mobile(414,736,'iPhone 7 Plus / 8 Plus',0.29,'webkit',3,['iPhone 8 Plus','iPhone 7 Plus']),
  mobile(280,653,'Galaxy Z Fold (cover)',0.13,'chromium',3,['Galaxy Z Fold5','Galaxy Z Fold6']),
  mobile(412,869,'Google Pixel 4a / 5',0.08,'chromium',2.625,['Pixel 5','Pixel 4a','Pixel 4a 5G']),
  mobile(320,568,'iPhone SE (1st gen) / 5s',0.05,'webkit',2,['iPhone SE (1st gen)','iPhone 5s']),
  mobile(440,956,'iPhone 16 Pro Max',null,'webkit',3,['iPhone 16 Pro Max'],'<0.01%')
];
export const baselineMeta=Object.freeze({
  source:'Статистика из скриншота пользователя',
  totalUsers:13587,
  coveragePercent:78.72,
  coverageUpperBound:78.73,
  top10Percent:78.46,
  notes:'Доли выборки из 13 587 пользователей, не мировая статистика. В скриншоте показана только часть viewport. Размеры CSS; движок и DPR выбраны для приблизительной эмуляции, не измерены в выборке.'
});

const cleanName=(value,max=120)=>String(value??'').replace(/[\u0000-\u001F\u007F]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const alias=value=>String(value??'').replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const aliases={
  viewport:['viewport','screen','screensize','screenresolution','resolution','dimensions','size','разрешение','размер','размерэкрана'],
  width:['width','w','viewportwidth','screenwidth','ширина'],
  height:['height','h','viewportheight','screenheight','высота'],
  share:['share','percentage','percent','pct','marketshare','userpercent','доля','процент','доляпользователей'],
  count:['count','users','usercount','visitors','visits','sessions','totalusers','пользователи','пользователей','количество','визиты'],
  label:['label','name','название','названиеустройства'],
  device:['device','devices','model','devicemodel','topdevices','devicename','devicecategory','модель','устройство','устройства'],
  engine:['engine','browser','browserengine','движок','браузер'],
  touch:['touch','mobile','istouch','ismobile','devicecategory'],
  dpr:['dpr','devicescalefactor','pixelratio','devicepixelratio']
};
const privateKeys=new Set(['userid','clientid','visitorid','sessionid','deviceid','email','emailaddress','ip','ipaddress','phonenumber','username','useragent','fingerprint','cookie','token','authorization','accountid','имяпользователя','телефон','почта']);
const pick=(map,key)=>{for(const k of aliases[key]){const v=map.get(k);if(v!==undefined&&v!==null&&String(v).trim()!=='') return v}return undefined};
const numeric=v=>{
  const normalized=String(v??'').trim().replace(/\s/g,'').replace(',','.');
  return normalized!==''&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)?Number(normalized):NaN
};
function dimensions(map){
  let w=numeric(pick(map,'width')),h=numeric(pick(map,'height'));
  if(!Number.isFinite(w)||!Number.isFinite(h)){
    const vp=pick(map,'viewport');
    if(vp&&typeof vp==='object'&&!Array.isArray(vp)){w=numeric(vp.width);h=numeric(vp.height)}
    else{const m=String(vp??'').trim().match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})(?:\s*px)?$/i);if(m){w=+m[1];h=+m[2]}}
  }
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<240||w>2560||h<320||h>2160)return null;
  return {width:w,height:h}
}
function getShare(value){
  if(value===undefined||value===null||value==='')return {value:null,upper:null};
  const raw=String(value).trim(); const less=raw.startsWith('<');const n=numeric(raw.replace(/^<\s*/,'').replace(/%$/,''));
  if(!Number.isFinite(n)||n<0||n>100||(less&&n<=0))throw Error('Доля должна быть числом от 0 до 100%');
  return less?{value:null,upper:n}:{value:n,upper:null};
}
function getCount(value){
  if(value===undefined||value===null||value==='')return null;
  const str=String(value).trim();
  const n=numeric(/^\d{1,3}(?:,\d{3})+$/.test(str)?str.replaceAll(',',''):value);
  if(!Number.isSafeInteger(n)||n<0)throw Error('Количество должно быть целым числом от 0');
  return n
}
const round=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const fmt=n=>n===null?'—':(n<.01&&n>0?'<0.01%':n.toFixed(2)+'%');
const unique=items=>[...new Set(items)];
function names(v){
  if(v===undefined)return [];
  return unique((Array.isArray(v)?v:String(v).split(/[,;|]/)).filter(x=>typeof x==='string'||typeof x==='number').map(x=>cleanName(x,80)).filter(Boolean)).slice(0,20)
}
function bool(v){
  if(v===undefined)return undefined;
  const s=String(v).trim().toLowerCase();
  if(['true','1','yes','mobile','tablet','phone','да','мобильный'].includes(s))return true;
  if(['false','0','no','desktop','laptop','нет','десктоп'].includes(s))return false;
  return undefined
}
function parseEngine(v,models,touch){
  const s=String(v??'').trim().toLowerCase();
  if(/webkit|safari|ios|iphone|ipad/.test(s))return 'webkit';
  if(/chrome|chromium|edge|android|blink|opera/.test(s))return 'chromium';
  if(v!==undefined)throw Error('Поддерживаются только Chromium и WebKit');
  return /iphone|ipad/i.test(models.join(' '))?'webkit':'chromium'
}
function recordsFromCSV(text){
  // Determine separator only from the header outside quoted text.
  const firstLine=text.split(/\r?\n/,1)[0];let quoted=false;const scores=new Map([[',',0],[';',0],['\t',0]]);
  for(let i=0;i<firstLine.length;i++){const c=firstLine[i];if(c==='"'){if(quoted&&firstLine[i+1]==='"'){i++;continue}quoted=!quoted}else if(!quoted&&scores.has(c))scores.set(c,scores.get(c)+1)}
  const delimiter=[...scores].sort((a,b)=>b[1]-a[1])[0][0];
  const lines=[];let row=[],cell='',inQuotes=false,afterQuote=false;
  const pushCell=()=>{row.push(cell);cell='';afterQuote=false};
  const pushRow=()=>{pushCell();if(row.some(x=>x.trim()!==''))lines.push(row);row=[];if(lines.length>MAX_IMPORT_ROWS+1)throw Error('В файле слишком много строк. Максимум — '+MAX_IMPORT_ROWS+' строками')};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(inQuotes){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{inQuotes=false;afterQuote=true}}else cell+=c;continue}
    if(c===delimiter){pushCell();continue}
    if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow();continue}
    if(c==='"'&&cell.trim()===''&&!afterQuote){cell='';inQuotes=true;continue}
    if(afterQuote){if(/\s/.test(c))continue;throw Error('Проверьте CSV: после закрывающей кавычки есть лишний текст.')}
    cell+=c
  }
  if(inQuotes)throw Error('Проверьте CSV: не закрыта кавычка.');
  if(cell!==''||row.length)pushRow();
  if(lines.length<2)throw Error('CSV должен содержать заголовки и хотя бы одну строку');
  const headers=lines.shift().map(alias);
  if(headers.some(h=>privateKeys.has(h)))throw Error('Загрузите агрегированные данные, без идентификаторов пользователей');
  if(new Set(headers).size!==headers.length||headers.some(h=>!h))throw Error('В CSV есть одинаковые или пустые названия столбцов. Исправьте их и загрузите файл снова.');
  return lines.map(cells=>cells.length===headers.length?Object.fromEntries(headers.map((h,i)=>[h,cells[i]])):null)
}
function recordsFromJSON(text){
  let body;try{body=JSON.parse(text)}catch{throw Error('Не удалось прочитать JSON. Проверьте формат файла.')};
  if(Array.isArray(body))return {records:body,totalUsers:null};
  if(!body||typeof body!=='object')throw Error('JSON должен содержать массив строк');
  const records=body.rows??body.data??body.results??body.devices??body.viewports;
  if(!Array.isArray(records))throw Error('JSON должен содержать массив rows или data');
  const totalUsers=getCount(body.totalUsers??body.total_users??body.total??body.sampleSize??body.meta?.totalUsers);
  return {records,totalUsers}
}
/**
 * Accept only aggregated local data. Unknown columns are discarded and raw
 * identifying columns are rejected. No network, file paths or persistent data.
 * CSV (comma/semicolon/tab) or JSON array / {rows,totalUsers}.
 * Duplicate rows are ignored; distinct categories of one viewport+engine
 * are combined. Each count is a count of the supplied aggregate, not a user ID.
 */
export function parseDeviceData(input,filename=''){
  if(typeof input!=='string')throw new Error('Выберите файл CSV или JSON');
  if(new TextEncoder().encode(input).length>MAX_IMPORT_BYTES)throw Error('Файл больше 512 КБ');
  const content=input.replace(/^\uFEFF/,'').trim();
  if(!content)throw Error('Файл пуст. Выберите другой.');
  const isJSON=/\.json$/i.test(filename)||/^[\[{]/.test(content);
  const loaded=isJSON?recordsFromJSON(content):{records:recordsFromCSV(content),totalUsers:null};
  if(!loaded.records.length)throw Error('В файле нет данных для загрузки');
  if(loaded.records.length>MAX_IMPORT_ROWS)throw Error('В файле слишком много строк. Максимум — '+MAX_IMPORT_ROWS+' строками');
  const groups=new Map(),seen=new Set();let invalidRows=0,duplicateRows=0;
  for(const record of loaded.records){
    if(!record||typeof record!=='object'||Array.isArray(record)){invalidRows++;continue}
    const map=new Map(Object.entries(record).map(([k,v])=>[alias(k),v]));
    if([...map.keys()].some(k=>privateKeys.has(k)))throw Error('Загрузите агрегированные данные, без идентификаторов пользователей');
    try{
      const dims=dimensions(map);if(!dims)throw Error('Укажите ширину и высоту экрана в CSS-пикселях');
      const models=names(pick(map,'device')),label=cleanName(pick(map,'label'))||models.slice(0,2).join(' / ')||dims.width+' × '+dims.height;
      const touch=bool(pick(map,'touch'))??(dims.width<=800);
      const engine=parseEngine(pick(map,'engine'),models.concat(label),touch);
      const dprValue=pick(map,'dpr');const dpr=dprValue===undefined?(touch?(engine==='webkit'?3:2.625):1):numeric(dprValue);
      if(!Number.isFinite(dpr)||dpr<.5||dpr>4)throw Error('Коэффициент плотности экрана (DPR) должен быть от 0,5 до 4');
      const share=getShare(pick(map,'share')),count=getCount(pick(map,'count'));
      const key=dims.width+'x'+dims.height+'-'+engine+'-'+(touch?'touch':'desktop')+'-'+dpr;
      const fingerprint=JSON.stringify([key,label,[...models].sort(),share,count]);if(seen.has(fingerprint)){duplicateRows++;continue}seen.add(fingerprint);
      let group=groups.get(key);
      if(!group){group={id:'import-'+key,width:dims.width,height:dims.height,label,engine,touch,dpr,devices:[],share:null,shareUpperBound:null,count:null,sharePartial:false,unknownShareCount:0,unknownShareCountPartial:false,countPartial:false};groups.set(key,group)}
      group.devices=unique(group.devices.concat(models.length?models:label)).slice(0,20);
      if(share.value!==null)group.share=round((group.share??0)+share.value);
      else if(share.upper!==null)group.shareUpperBound=round((group.shareUpperBound??0)+share.upper);
      else{group.sharePartial=true;if(count===null)group.unknownShareCountPartial=true;else group.unknownShareCount+=count}
      if(count!==null)group.count=(group.count??0)+count;else group.countPartial=true;
    }catch{invalidRows++}
  }
  if(!groups.size)throw Error('Не удалось прочитать размеры экранов. Укажите viewport или width и height в CSS-пикселях.');
  const rows=[...groups.values()];
  const allCounts=rows.every(r=>r.count!==null&&!r.countPartial);
  const sumCounts=rows.reduce((s,r)=>s+(r.count??0),0);
  const totalUsers=loaded.totalUsers??(allCounts&&sumCounts>0&&Number.isSafeInteger(sumCounts)?sumCounts:null);
  const denominator=loaded.totalUsers!==null?'declared':totalUsers!==null?'imported':null;
  if(loaded.totalUsers!==null&&sumCounts>loaded.totalUsers)throw Error('Сумма пользователей в строках превышает размер выборки');
  for(const r of rows){
    if(r.share===null&&r.shareUpperBound===null&&r.count!==null&&!r.countPartial&&totalUsers>0){r.share=round(r.count/totalUsers*100);r.sharePartial=false}
    else if(r.sharePartial&&!r.unknownShareCountPartial&&denominator==='declared'&&totalUsers>0){r.share=round((r.share??0)+r.unknownShareCount/totalUsers*100);r.sharePartial=false}
    if(r.share!==null){r.shareText=(r.sharePartial?'≥ ':'')+fmt(r.share);if(r.shareUpperBound!==null)r.shareText+=' + <'+fmt(r.shareUpperBound).replace(/^</,'')}
    else if(r.shareUpperBound!==null)r.shareText='<'+fmt(r.shareUpperBound).replace(/^</,'');
    else r.shareText='—';
    delete r.unknownShareCount;delete r.unknownShareCountPartial
  }
  const known=rows.filter(r=>r.share!==null),coveragePercent=known.length?round(known.reduce((s,r)=>s+r.share,0)):null;
  if(coveragePercent!==null&&coveragePercent>100.01)throw Error('Сумма долей превышает 100%. Проверьте, не пересекаются ли группы экранов.');
  rows.sort((a,b)=>(b.share??(b.shareUpperBound??-1))-(a.share??(a.shareUpperBound??-1))||a.width-b.width||a.height-b.height);
  return {rows,source:cleanName(String(filename||'Импорт').split(/[\\/]/).pop(),100),totalUsers,denominator,coveragePercent,invalidRows,duplicateRows,notes:denominator==='imported'?'Доли рассчитаны от суммы импортированных агрегированных строк, а не от всех пользователей.':'Размеры CSS; предполагается, что агрегированные категории не пересекаются.'}
}
