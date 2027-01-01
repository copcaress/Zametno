export function auditDocument(window=globalThis){
  // Playwright passes a phase. Live board callers pass their iframe window.
  const phase=typeof window==='string'?window:null;
  if(phase)window=globalThis;
  const {document,CSS}=window,getComputedStyle=el=>window.getComputedStyle(el);
  const root=document.documentElement, vw=root.clientWidth, vh=window.innerHeight;
  const out=[], seen=new Set(), MAX=35;
  const box=r=>({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)});
  function ident(el){
    const parts=[];
    while(el&&el!==document.body){
      if(el.id){
        const id='#'+CSS.escape(el.id);
        if(document.querySelectorAll(id).length===1){parts.unshift(id);break}
      }
      let part=CSS.escape(el.localName);
      const classes=[...el.classList].filter(x=>x.length<64).slice(0,2);
      if(classes.length)part+='.'+classes.map(x=>CSS.escape(x)).join('.');
      const parent=el.parentElement;
      const siblings=parent?[...parent.children].filter(x=>x.localName===el.localName):[];
      if(siblings.length>1)part+=':nth-of-type('+(siblings.indexOf(el)+1)+')';
      parts.unshift(part);
      // Preserve short selectors only when they identify a single target.
      if(parts.length===4&&document.querySelectorAll(parts.join(' > ')).length===1)break;
      el=parent;
    }
    const selector=parts.join(' > ')||'body';
    return el===document.body&&parts.length&&document.querySelectorAll(selector).length!==1
      ? 'body > '+selector : selector;
  }
  const profile={width:vw,height:vh};
  const url=/^https?:$/.test(window.location.protocol)?window.location.origin:'about:blank';
  const checks={
    overflow:'Сравните ширину страницы и экрана. Проверьте, где элемент выходит за экран.',
    'text-clip':'Сравните границы текста и контейнера, который его обрезает.',
    occlusion:'Проверьте, перекрыт ли элемент в отмеченных точках.',
    'tap-target':'Проверьте, удобно ли нажимать на элемент. Минимальный размер для этой проверки — 24 CSS-пикселя.'
  };
  const add=(code,severity,el,message,r=el.getBoundingClientRect(),evidence)=>{const selector=ident(el),key=code+'|'+selector;if(seen.has(key)||out.length>=MAX)return;seen.add(key);out.push({code,severity,selector,message,box:box(r),evidence,profile,url,scroll:[window.scrollX,window.scrollY],step:checks[code]})};
  const styleCache=new WeakMap();const style=e=>{if(!styleCache.has(e))styleCache.set(e,getComputedStyle(e));return styleCache.get(e)};
  // Screen-reader copies are intentionally fully clipped, unlike a small visible label.
  const concealed=s=>s.clipPath==='inset(50%)'||s.clipPath==='inset(100%)'||
    (s.position==='absolute'&&/^rect\(0px,? 0px,? 0px,? 0px\)$/.test(s.clip));
  const visible=(el,r)=>{if(r.width<1||r.height<1||el.closest('[hidden],[inert],[aria-hidden="true"]'))return false;for(let n=el;n;n=n.parentElement){let s=style(n);if(concealed(s)||s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse'||+s.opacity===0)return false;}return true;};
  const clipped=(el,r)=>{for(let p=el.parentElement;p&&p!==root&&p!==document.body;p=p.parentElement){const s=style(p),pr=p.getBoundingClientRect();if(/^(hidden|clip|auto|scroll)$/.test(s.overflowX)&&(r.right>pr.right+2||r.left<pr.left-2))return true;}return false;};
  const all=[...document.querySelectorAll('body *')].slice(0,12000);
  const layout=[];
  if(phase){
    for(const el of all.slice(0,1200)){
      const r=el.getBoundingClientRect();
      if(r.bottom<=0||r.top>=vh||!visible(el,r))continue;
      const s=style(el);
      let lines=null;
      if(!el.childElementCount&&el.textContent.trim()&&s.writingMode==='horizontal-tb'){
        const range=document.createRange();
        range.selectNodeContents(el);
        lines=new Set([...range.getClientRects()].filter(q=>q.width&&q.height).map(q=>Math.round(q.top))).size;
      }
      layout.push({selector:ident(el),box:box(r),lines,padding:s.padding,margin:s.margin,
        gap:s.gap,textAlign:s.textAlign,alignItems:s.alignItems,justifyContent:s.justifyContent});
      if(layout.length===150)break;
    }
    if(phase==='start')return layout;
  }
  const sx=window.scrollX;
  const rootOverflow=Math.max(root.scrollWidth,document.body?.scrollWidth||0)-vw;
  if(rootOverflow>2){
    const bad=all.filter(el=>{const r=el.getBoundingClientRect();return visible(el,r)&&!clipped(el,r)&&(r.right+sx>vw+2||r.left+sx<-2)&&r.right+sx>0&&r.left+sx<vw+rootOverflow+3&&!['SCRIPT','STYLE','SVG','PATH'].includes(el.tagName.toUpperCase());});
    const badSet=new Set(bad);
    const top=bad.filter(el=>{for(let a=el.parentElement;a;a=a.parentElement)if(badSet.has(a))return false;return true}).slice(0,8);
    if(top.length)for(const el of top){const r=el.getBoundingClientRect();add('overflow','error',el,`Выходит за экран на ${Math.ceil(Math.max(r.right+sx-vw,-r.left-sx))} px`,r,{excess:rootOverflow,documentWidth:vw+rootOverflow,viewportWidth:vw})}
    else add('overflow','error',document.body,`Страница шире экрана на ${Math.ceil(rootOverflow)} px`,undefined,{excess:rootOverflow,documentWidth:vw+rootOverflow,viewportWidth:vw});
  }
  for(const el of all){
    const r=el.getBoundingClientRect();if(!visible(el,r))continue;const s=style(el);
    if((el.childElementCount===0||/^(hidden|clip)$/.test(s.overflowX)||/^(hidden|clip)$/.test(s.overflowY))&&el.textContent.trim().length>0&&!['SCRIPT','STYLE','INPUT','TEXTAREA'].includes(el.tagName.toUpperCase())&&r.bottom>0&&r.top<vh&&s.textOverflow!=='ellipsis'&&(!s.webkitLineClamp||s.webkitLineClamp==='none')){
      const overX=/^(hidden|clip)$/.test(s.overflowX)&&el.scrollWidth>el.clientWidth+3,overY=/^(hidden|clip)$/.test(s.overflowY)&&el.scrollHeight>el.clientHeight+3;
      if(overX||overY){
        const range=document.createRange(),walker=document.createTreeWalker(el,4);
        let text,fragment,remaining=100;
        while(remaining--&&(text=walker.nextNode())){
          if(!text.data.trim()||text.parentElement.closest('[aria-hidden=true]'))continue;
          const ts=style(text.parentElement);
          if(!visible(text.parentElement,text.parentElement.getBoundingClientRect())||ts.textOverflow==='ellipsis'||(ts.webkitLineClamp&&ts.webkitLineClamp!=='none'))continue;
          range.selectNodeContents(text);
          fragment=[...range.getClientRects()].find(q=>q.width&&q.height&&((overX&&(q.left<r.left-2||q.right>r.right+2))||(overY&&(q.top<r.top-2||q.bottom>r.bottom+2))));
          if(fragment)break;
        }
        if(fragment)add('text-clip','warning',el,'Текст выходит за границу контейнера',r,
          {fragment:box(fragment),client:[el.clientWidth,el.clientHeight],scroll:[el.scrollWidth,el.scrollHeight],overflow:[s.overflowX,s.overflowY]});
      }
    }
  }
  // Ignore coverage across an open layer boundary. Still inspect controls inside it.
  const modal='dialog:modal,[aria-modal=true]';
  const layers=new Set(document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[aria-modal=true]'));
  if(CSS.supports('selector(:popover-open)'))for(const el of document.querySelectorAll(':popover-open'))layers.add(el);
  for(const trigger of document.querySelectorAll('[aria-expanded=true][aria-controls]')){
    for(const id of trigger.getAttribute('aria-controls').split(/\s+/)){
      const target=document.getElementById(id);
      if(target)layers.add(target);
    }
  }
  const modals=[];
  for(const layer of layers){
    const r=layer.getBoundingClientRect();
    if(!visible(layer,r)||r.right<=0||r.bottom<=0||r.left>=vw||r.top>=vh)layers.delete(layer);
    else if(layer.matches(modal)){
      // An offscreen, covered or pointer-transparent modal must not mask unrelated defects.
      const x=(Math.max(0,r.left)+Math.min(vw,r.right))/2;
      const y=(Math.max(0,r.top)+Math.min(vh,r.bottom))/2;
      if(layer.contains(document.elementFromPoint(x,y)))modals.push(layer);
    }
  }
  function intentional(hit,control){
    for(let n=hit;n&&n!==document.body;n=n.parentElement){
      if(n.contains(control))break;
      if(layers.has(n))return true;
      if(!n.closest('[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]')&&
         /^(absolute|fixed)$/.test(style(n).position)&&
         /(?:^|[-_ ])(?:popup|popover|modal|dropdown|backdrop|drawer|lightbox)(?:$|[-_ ])/i.test(n.className+' '+n.id))return true;
    }
    return false;
  }
  const controls=[...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')];
  for(const el of controls){
    const r=el.getBoundingClientRect();if(!visible(el,r)||el.disabled||r.top<0||r.bottom>vh||r.left<0||r.right>vw)continue;
    if(modals.length&&!modals.some(layer=>layer.contains(el)))continue;
    if(vw<=600&&el.tagName!=='A'&&(r.width<24||r.height<24))add('tap-target','warning',el,`Малая область нажатия: ${Math.round(r.width)}×${Math.round(r.height)} px`,r,{width:r.width,height:r.height,minimum:24});
    const points=[[.5,.5],[.25,.25],[.75,.75]], hits=points.map(([x,y])=>document.elementFromPoint(r.left+r.width*x,r.top+r.height*y));
    if(hits.every(hit=>hit&&!el.contains(hit)&&!hit.contains(el))){
      const blocker=hits[0];
      if(intentional(blocker,el))continue;
      let fixed=false;for(let p=blocker;p;p=p.parentElement){if(['fixed','sticky','absolute'].includes(style(p).position)){fixed=true;break}}
      if(fixed&&hits.every(hit=>blocker===hit||blocker.contains(hit)))add('occlusion','warning',el,`Элемент перекрыт в трёх точках: ${ident(blocker)}`,r,
        {blocker:ident(blocker),blockerBox:box(blocker.getBoundingClientRect()),sampleFractions:points});
    }
  }
  const queries=new Set(), unreadable=[]; const inspected=new Set();
  const addRules=rules=>{for(const r of rules){if(r.media?.mediaText)queries.add(r.media.mediaText);if(r.styleSheet)sheet(r.styleSheet);try{if(r.cssRules)addRules(r.cssRules)}catch{}}};
  const sheet=s=>{if(!s||inspected.has(s))return;inspected.add(s);if(s.media?.mediaText)queries.add(s.media.mediaText);try{addRules(s.cssRules)}catch{if(s.href)unreadable.push(s.href)}};
  for(const s of document.styleSheets)sheet(s);
  return {...(phase?{layout}:{}),viewport:{width:vw,height:vh},documentWidth:Math.max(root.scrollWidth,document.body?.scrollWidth||0),issues:out,queries:[...queries],unreadable,inspectedElements:all.length,limited:all.length===12000||out.length===MAX};
}
