/* Offline reference reader. A separate modal preserves the editor and its selection. */
(function(){
  'use strict';
  const files=window.MTFiles;
  const make=(name,cls='',text='')=>{
    const node=document.createElement(name);
    node.className=cls;node.textContent=text;return node;
  };
  let current;
  function bytes(name) {
    const raw=window.MTFontData[name];
    if(typeof raw!=='string')throw Error('未找到 PDF 字体资源');
    return Uint8Array.from(atob(raw),ch=>ch.charCodeAt(0));
  }
  class CMaps {async fetch({name}) {await files.load('pdf-data');return {cMapData:bytes(name+'.bcmap'),isCompressed:true};}}
  class Fonts {async fetch({filename}) {await files.load('pdf-data');return bytes(filename);}}
  async function pdfLibraries(){
    // CMaps and legacy fonts are requested by PDF.js only when a page needs one.
    await Promise.all([files.load('pdf'),files.load('pdf.worker')]);
    if (window.pdfjsWorker) return null;
    let port,url;
    try{
      const source='('+window.MTPdfWorkerFactory.toString()+')();';
      url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      port=new Worker(url);
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('worker timeout')),5500);
        port.onmessage=e=>{
          if(e.data?.action!=='ready')return;
          port.onmessage=port.onerror=null;clearTimeout(timer);resolve();
        };
        port.onerror=e=>{e.preventDefault();clearTimeout(timer);reject(Error('worker failed'));};
      });
      return port;
    }catch{
      port?.terminate();
      window.pdfjsWorker=window.MTPdfWorkerFactory();
      return null;
    }finally{if(url)URL.revokeObjectURL(url);}
  }

  // Convert only ordinary document structure. No imported styles, scripts,
  // frames, external image URLs, or event attributes enter the application.
  async function word(file) {
    const [buffer]=await Promise.all([file.arrayBuffer(),files.load('word'),files.load('zip')]);
    await files.zipData(file,true,buffer);
    const result=await mammoth.convertToHtml({arrayBuffer:buffer},{
      externalFileAccess:false,includeEmbeddedStyleMap:false,ignoreEmptyParagraphs:false,
      styleMap:['p[style-name=\'标题\'] => h1:fresh','p[style-name=\'标题 1\'] => h1:fresh','p[style-name=\'标题 2\'] => h2:fresh','p[style-name=\'标题 3\'] => h3:fresh']
    });
    const template=document.createElement('template');template.innerHTML=result.value;
    const article=make('article','reader-word');
    const allowed=new Set('p h1 h2 h3 h4 h5 h6 strong b em i u s del sub sup table thead tbody tr th td ol ul li pre code br blockquote hr span img'.split(' '));
    function append(parent,src) {
      if(src.nodeType===3){parent.append(document.createTextNode(src.data));return;}
      if(src.nodeType!==1)return;
      const tag=src.localName;
      if(!allowed.has(tag)){
        if(!['style','script','object','iframe','embed','svg','math'].includes(tag))for(const child of src.childNodes)append(parent,child);
        return;
      }
      const n=make(tag);
      if(tag==='img'){
        const data=src.getAttribute('src')||'';
        if(!/^data:image\/(?:png|jpe?g|webp|gif|bmp|svg\+xml);base64,/i.test(data)){
          parent.append(make('span','reader-warning','〔无法预览此图片格式〕'));return;
        }
        n.alt=src.getAttribute('alt')||'文档图片';n.src=data;
        n.onerror=()=>n.replaceWith(make('span','reader-warning','〔图片读取失败〕'));
      }
      if(tag==='th'||tag==='td')for(const key of ['colspan','rowspan'])if(src.hasAttribute(key))n.setAttribute(key,String(Math.min(128,parseInt(src.getAttribute(key),10)||1)));
      if(tag==='table'){
        const holder=make('div','reader-table');holder.append(n);parent.append(holder);
      }else parent.append(n);
      for(const child of src.childNodes)append(n,child);
    }
    for(const n of template.content.childNodes)append(article,n);
    if(!article.textContent.trim()&&!article.querySelector('img'))throw Error('没有可显示的 Word 正文，请检查文档是否加密或仅含特殊对象');
    if(result.messages.some(m=>m.type==='error'||/ignored|not supported/i.test(m.message))){
      article.prepend(make('aside','reader-warning','个别 Word 对象可能未显示，请用原文件核对。'));
    }
    return article;
  }
  function rows(filter=''){
    const term=filter.trim().toLowerCase();
    return files.library.filter(f=>f.name.toLowerCase().includes(term)).map(f=>
      '<div class="reader-item"><button data-reference="'+MTMD.escape(f.id)+'"><b>'+f.kind.toUpperCase()+'</b><span>'+MTMD.escape(f.name)+'</span></button>'+
      '<button data-forget="'+MTMD.escape(f.id)+'" aria-label="移出文档库" title="移出文档库">×</button></div>').join('');
  }
  function close(){
    if(!current)return false;
    const now=current;
    current=null;
    now.dispose();
    now.d.close();now.d.remove();
    return true;
  }
  function forget(id,refresh) {
    if(current)return;
    const f=files.library.find(x=>x.id===id);if(!f)return;
    const d=make('dialog','reader-confirm');
    current={d,dispose(){}};
    const cancel=make('button','','取消'),ok=make('button','','移出文档库');
    cancel.onclick=close;
    ok.onclick=async()=>{
      try{await files.remove(id);close();refresh();}
      catch{ok.textContent='操作失败，重试';}
    };
    d.oncancel=e=>{e.preventDefault();close();};
    d.append(make('h3','','移出「'+f.name+'」？'),make('p','','仅移除应用内的副本，原文件不受影响。'),cancel,ok);
    document.body.append(d);d.showModal();
  }
  async function open(item,refresh,hooks) {
    if(current)return;
    const isPdf=item.kind==='pdf';
    const d=make('dialog','mt-reader');
    d.setAttribute('aria-label',item.name);
    d.innerHTML='<header><b></b><strong></strong><button data-r="find" aria-label="查找正文">查找</button><button data-r="close" aria-label="关闭阅读">×</button></header>'+
      '<form hidden><input type="search" placeholder="查找正文" aria-label="搜索文字"><span></span><button type="button" data-r="previous" aria-label="上一个结果">↑</button><button type="submit" aria-label="下一个结果">↓</button><button type="button" data-r="done">完成</button></form>'+
      '<div class="reader-body"><nav class="reader-outline" aria-label="文档目录" hidden></nav><div class="reader-view" tabindex="0"></div></div><div class="reader-message" role="status"></div>'+
      '<footer><button data-r="prev" aria-label="上一页">‹</button><input type="number" min="1" aria-label="阅读页码" value="1"><span></span><button data-r="next" aria-label="下一页">›</button>'+
      '<button data-r="minus" aria-label="缩小">−</button><button data-r="fit">适宽</button><button data-r="plus" aria-label="放大">+</button></footer>';
    const $=s=>d.querySelector(s),act=k=>$('[data-r="'+k+'"]');
    $('header strong').textContent=item.name;$('header b').textContent=item.kind.toUpperCase();
    const wrap=$('.reader-view'),note=$('.reader-message'),nav=$('footer input'),form=$('form'),find=$('form input');
    const setStatus=text=>{note.textContent=text;};
    let page=1,zoom=1,pdf,task,originalFile,article,resizeTimer,searchId=0,query='',match=-1;
    let port=null,lastWidth=0;
    const textCache=new Map();
    const live=()=>current?.d===d;
    function dispose(){
      remember();cancelAnimationFrame(frame);clearTimeout(positionTimer);searchId++;clearTimeout(resizeTimer);ro.disconnect();
      for(const n of active.keys())release(n);
      if(isPdf)delete window.__mtPdfResult;
      const shutdown=task?.destroy();
      if(shutdown)shutdown.catch(()=>{}).finally(()=>port?.terminate());else port?.terminate();

      CSS.highlights?.delete('mt-match');
    }
    const ro=new ResizeObserver(()=>{
      if(!live()||!pdf||!sheets.length)return;
      schedule();if(lastWidth===wrap.clientWidth)return;
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{if(live()&&lastWidth!==wrap.clientWidth)resizePages();},140);
    });
    current={d,dispose,back(){
      if(!outline.hidden){outline.hidden=true;act('outline').setAttribute('aria-expanded','false');return true;}
      if(!form.hidden){act('done').click();return true;}
      return close();
    }};
    document.body.append(d);
    d.showModal();d.oncancel=e=>{e.preventDefault();current?.back();};
    d.onclick=e=>e.stopPropagation();
    act('close').onclick=close;
    for(const button of d.querySelectorAll('footer button,footer input,[data-r=find]'))button.disabled=true;
    if(!isPdf) {
      for(const n of [act('prev'),nav,act('next')])n.hidden=true;
      $('footer span').textContent='Word · 只读';act('fit').textContent='重置';
    }
    function navState(){
      if(!live())return;
      act('prev').disabled=page<=1;act('next').disabled=!pdf||page>=pdf.numPages;
      act('minus').disabled=zoom<=.6;act('plus').disabled=zoom>=4;
      if(document.activeElement!==nav)nav.value=page;
      if(pdf){nav.max=pdf.numPages;$('footer span').textContent='/ '+pdf.numPages;}
    }
    function rotateText(layer,viewport){
      const rotation=viewport.rotation;
      if(rotation===90)layer.style.transform='rotate(90deg) translateY(-100%)';
      if(rotation===180)layer.style.transform='rotate(180deg) translate(-100%,-100%)';
      if(rotation===270)layer.style.transform='rotate(270deg) translateX(-100%)';
    }
    // Keep page geometry in the scroll container. Only nearby sheets own
    // canvases, selectable text, annotation hit targets and render tasks.
    const sheets=[],active=new Map(),sizes=new Map();
    let frame=0,positionTimer=0,loading=0,matchPage=0,pendingMark=false;
    let positionKey='',outlineLoaded=false,working=false;
    const outline=$('.reader-outline');
    function release(n){
      const job=active.get(n);
      if(!job)return;
      active.delete(n);job.render?.cancel();job.text?.cancel();
      if(job.canvas)job.canvas.width=job.canvas.height=0;
      job.node.replaceChildren();job.node.removeAttribute('data-loaded');
    }
    function at(y){
      let lo=0,hi=sheets.length;
      while(lo+1<hi){
        const mid=(lo+hi)>>1;
        if(sheets[mid].offsetTop<=y)lo=mid;else hi=mid;
      }
      return lo+1;
    }
    function position(){
      const n=at(wrap.scrollTop+13),el=sheets[n-1];
      return [n,(wrap.scrollTop+12-el.offsetTop)/el.offsetHeight];
    }
    function remember(){
      if(!positionKey||!sheets.length)return;
      try{localStorage.setItem(positionKey,JSON.stringify(position()));}catch{}
    }
    function place(n,fraction=0){
      const el=sheets[n-1];
      wrap.scrollTop=el.offsetTop-12+fraction*el.offsetHeight;
    }
    function resizePages(){
      const anchor=sheets.length?position():[1,0];
      const ratio=(wrap.scrollLeft+wrap.clientWidth/2)/Math.max(1,wrap.scrollWidth);
      lastWidth=wrap.clientWidth;
      const width=Math.min(1100,Math.max(120,lastWidth-26))*zoom;
      for(const n of active.keys())release(n);
      wrap.style.setProperty('--paper-width',width+'px');
      if(sheets.length){
        place(...anchor);
        wrap.scrollLeft=ratio*wrap.scrollWidth-wrap.clientWidth/2;
        schedule();
      }
    }
    function schedule(){
      if(!frame&&live()&&sheets.length)frame=requestAnimationFrame(paintVisible);
    }
    function paintVisible(){
      frame=0;
      if(!live())return;
      const top=wrap.scrollTop,h=wrap.clientHeight;
      const first=at(top+12),last=at(top+h-1);
      const n=top<=1?1:top+h>=wrap.scrollHeight-2?pdf.numPages:at(top+Math.min(h*.38,sheets[first-1].offsetHeight*.55));
      if(n!==page){page=n;navState();}
      const lo=Math.max(1,first-1),hi=Math.min(pdf.numPages,last+1);
      for(const k of active.keys())if(k<lo||k>hi)release(k);
      const needed=[];
      for(let k=lo;k<=hi;k++)if(!active.has(k))needed.push(k);
      needed.sort((a,b)=>Math.abs(a-page)-Math.abs(b-page));
      for(const k of needed){
        if(loading>=2)break;
        const job={node:sheets[k-1]};
        active.set(k,job);loading++;
        renderSheet(k,job).finally(()=>{loading--;schedule();});
      }
    }
    async function destination(dest){
      const destArray=typeof dest==='string'?await pdf.getDestination(dest):dest;
      if(!destArray)return;
      const index=Number.isInteger(destArray[0])?destArray[0]:await pdf.getPageIndex(destArray[0]);
      if(!live()||!sheets[index])return;
      const y=destArray[1]?.name==='XYZ'?destArray[3]:destArray[1]?.name==='FitH'?destArray[2]:null;
      if(!Number.isFinite(y)){go(index+1);return;}
      const p=await pdf.getPage(index+1);
      const vp=p.getViewport({scale:1});
      if(live())go(index+1,Math.max(0,vp.convertToViewportPoint(0,y)[1]/vp.height-.04));
    }
    function linkTo(el,dest){
      el.onclick=()=>destination(dest).catch(()=>{if(live())setStatus('无法跳转到该位置');});
    }
    async function contents(){
      outline.hidden=!outline.hidden;
      act('outline').setAttribute('aria-expanded',String(!outline.hidden));
      if(outline.hidden||outlineLoaded)return;
      outlineLoaded=true;
      const items=await pdf.getOutline().catch(()=>null);
      if(!live())return;
      function add(rows,depth){
        for(const row of rows){
          const b=make('button','',row.title||'未命名章节');
          b.style.paddingLeft=14+Math.min(depth,6)*14+'px';
          if(row.dest)linkTo(b,row.dest);else b.disabled=true;
          outline.append(b);
          if(row.items?.length)add(row.items,depth+1);
        }
      }
      if(items?.length)add(items,0);
      else{
        for(let n=1;n<=pdf.numPages;n++){
          const b=make('button','','第 '+n+' 页');b.onclick=()=>go(n);outline.append(b);
        }
      }
    }
    async function renderSheet(n,job){
      const valid=()=>live()&&active.get(n)===job;
      let source;
      try{
        source=await pdf.getPage(n);
        if(!valid())return;
        const natural=source.getViewport({scale:1});
        const ratio=natural.width/natural.height;
        if(sizes.get(n)!==ratio){
          const anchor=position();
          sizes.set(n,ratio);
          job.node.style.aspectRatio=String(ratio);
          if(n<=anchor[0])place(...anchor);
        }
        const scale=job.node.getBoundingClientRect().width/natural.width;
        const vp=source.getViewport({scale});
        const density=Math.min(Math.max(1.5,devicePixelRatio),Math.sqrt(4500000/(vp.width*vp.height)),8000/Math.max(vp.width,vp.height));
        const canvas=job.canvas=make('canvas'),layer=make('div','reader-text');
        job.node.style.setProperty('--scale-factor',scale);
        canvas.width=Math.max(1,Math.ceil(vp.width*density));canvas.height=Math.max(1,Math.ceil(vp.height*density));
        job.render=source.render({viewport:vp,canvasContext:canvas.getContext('2d',{alpha:false}),transform:[density,0,0,density,0,0],annotationMode:pdfjsLib.AnnotationMode.ENABLE});
        await job.render.promise;
        if(!valid())return;
        job.node.append(canvas,layer);job.node.dataset.loaded='true';
        if(note.textContent==='正在打开文档…')setStatus('');
        const content=await source.getTextContent();
        if(!valid())return;
        textCache.set(n,content.items.map(x=>x.str||'').join('').toLowerCase());
        job.text=new pdfjsLib.TextLayer({textContentSource:content,viewport:vp,container:layer});
        rotateText(layer,vp);
        await job.text.render();
        if(!valid())return;
        job.layer=layer;
        if(query&&matchPage===n&&match>=0){
          mark(layer,match,query.length,pendingMark);pendingMark=false;
        }
        const notes=await source.getAnnotations({intent:'display'}).catch(()=>[]);
        if(!valid())return;
        for(const a of notes){
          if(a.subtype!=='Link'||!a.dest||!a.rect)continue;
          const [x,y,right,bottom]=vp.convertToViewportRectangle(a.rect);
          const b=make('button','reader-link');
          b.setAttribute('aria-label',a.titleObj?.str||'跳转到文档内链接');
          b.style.cssText='left:'+Math.min(x,right)+'px;top:'+Math.min(y,bottom)+'px;width:'+Math.abs(right-x)+'px;height:'+Math.abs(bottom-y)+'px';
          linkTo(b,a.dest);job.node.append(b);
        }
      }catch(err){
        if(!valid())return;
        if(job.node.dataset.loaded){if(n===page)setStatus('本页文字层无法载入');}
        else{
          const retry=make('button','reader-retry','第 '+n+' 页加载失败，点击重试');
          retry.onclick=()=>{release(n);schedule();};
          job.node.append(retry);
        }
      }finally{source?.cleanup();}
    }
    async function draw(){
      if(!pdf){if(article)article.style.fontSize=16*zoom+'px';navState();return;}
      if(sheets.length){resizePages();navState();return;}
      const first=await pdf.getPage(1);
      if(!live())return;
      const vp=first.getViewport({scale:1});
      positionKey='mt-pdf-position-'+pdf.fingerprints[0];
      wrap.classList.add('reader-pages');
      wrap.style.setProperty('--paper-ratio',vp.width/vp.height);
      resizePages();
      const fragment=document.createDocumentFragment();
      for(let n=1;n<=pdf.numPages;n++){
        const el=make('section','reader-sheet');
        el.dataset.page=n;el.setAttribute('aria-label','第 '+n+' 页');
        sheets.push(el);fragment.append(el);
      }
      wrap.replaceChildren(fragment);
      try{
        const [n,f]=JSON.parse(localStorage.getItem(positionKey)||'[1,0]');
        if(sheets[n-1]&&Number.isFinite(f)){page=n;place(n,f);}
      }catch{}
      wrap.onscroll=()=>{schedule();clearTimeout(positionTimer);positionTimer=setTimeout(remember,400);};
      navState();schedule();
    }

    function controls(){
      if(!isPdf)return;
      const head=$('header');
      $('header b').remove();
      for(const [key,label,symbol] of [
        ['outline','文档目录','outline'],['edit','编辑文字副本','edit'],['download','导出当前文档','download'],['find','查找正文','search']
      ]){
        const btn=act(key)||make('button');
        btn.dataset.r=key;btn.title=label;btn.setAttribute('aria-label',label);btn.innerHTML=hooks.icon(symbol);
        if(key==='outline')head.prepend(btn);else head.insertBefore(btn,act('close'));
        btn.disabled=true;
      }
      act('outline').onclick=contents;
      act('outline').setAttribute('aria-expanded','false');
      act('edit').onclick=()=>convert('edit');
      act('download').setAttribute('aria-haspopup','dialog');
      act('download').onclick=()=>MTPrint.menu(act('download'),action=>{
        if(action==='print-pdf')MTPrint.pdf(pdf,item.name,page);
        else convert(action);
      },true);
      outline.onclick=e=>{if(e.target.closest('button')){outline.hidden=true;act('outline').setAttribute('aria-expanded','false');}};
      wrap.addEventListener('pointerdown',()=>{outline.hidden=true;act('outline').setAttribute('aria-expanded','false');},{passive:true});
    }
    function textPage(content,n){
      const lines=[];
      let line='',y=null,size=0;
      function flush(){
        const s=line.trim();
        if(s){
          // Literal PDF text must not create active Markdown links or inline HTML.
          const safe=s.replace(/([\\*_\x60$~\[\]<>|])/g,'\\$1').replace(/^([#+-]|\d+[.)])(?=\s)/,'\\$1');
          lines.push((size>=20&&s.length<90?'## ':'')+safe);
        }
        line='';size=0;
      }
      for(const t of content.items){
        if(typeof t.str!=='string')continue;
        if(y!==null&&Math.abs(y-t.transform[5])>Math.max(3,t.height*.55))flush();
        line+=t.str;size=Math.max(size,t.height);y=t.transform[5];
        if(t.hasEOL)flush();
      }
      flush();
      if(!lines.length)return '';
      return '# 第 '+n+' 页\n\n'+lines.join('\n\n');
    }
    async function convert(action){
      if(working||!pdf)return;
      working=true;
      for(const key of ['download','edit','find'])act(key).disabled=true;
      try{
        if(action==='original-pdf'){
          window.__mtPdfResult=msg=>{if(live())setStatus(msg);};
          setStatus(await MTPdf.copy(originalFile,live,setStatus));return;
        }
        const pages=[];
        let length=0;
        for(let i=1;i<=pdf.numPages;i++){
          if(!live())return;
          setStatus('正在提取文字 '+i+' / '+pdf.numPages+' · 图片和复杂版式请查看原件');
          const source=await pdf.getPage(i);
          const text=textPage(await source.getTextContent(),i);
          if(!active.has(i))source.cleanup();
          if(!live())return;
          pages.push(text||null);length+=text.length+2;
          if(length>2000000)throw Error('文字超过编辑器容量，请保留 PDF 原件');
          if(i%5===0)await MTPdf.pause();
        }
        if(!pages.some(Boolean))throw Error('这份 PDF 没有可提取的文字，可直接打印或保存原件');
        const content=pages.map((text,i)=>text||'# 第 '+(i+1)+' 页\n\n〔此页没有文字层，请查看 PDF 原件〕').join('\n\n');
        const target=page;
        await hooks.useText(action,item.name,content,target,live);
        if(action!=='edit')setStatus('已导出文字副本，插图及原排版保留在 PDF 中');
      }catch(e){if(live())setStatus(e.message||'处理 PDF 失败');}
      finally{
        working=false;
        if(live())for(const key of ['download','edit','find'])act(key).disabled=false;
      }
    }
    controls();

    function mark(container,start,length,reveal=true){
      const walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT);
      const range=document.createRange();
      let offset=0,started=false;
      for(let node;node=walker.nextNode();){
        const end=offset+node.length;
        if(!started&&end>start){range.setStart(node,start-offset);started=true;}
        if(started&&end>=start+length){
          range.setEnd(node,start+length-offset);
          if(CSS.highlights)CSS.highlights.set('mt-match',new Highlight(range));
          else {getSelection().removeAllRanges();getSelection().addRange(range);}
          if(!reveal)return;
          const rect=range.getBoundingClientRect(),box=wrap.getBoundingClientRect();
          wrap.scrollBy(rect.left-box.left-box.width*.35,rect.top-box.top-box.height*.35);
          return;
        }
        offset=end;
      }
    }
    async function search(reverse=false){
      const key=find.value.trim().toLowerCase(),sid=++searchId;
      if(!key)return;
      CSS.highlights?.delete('mt-match');
      const from=page,count=pdf?.numPages||1;
      const again=query===key&&from===matchPage&&match>=0;
      const old=match;
      query=key;match=-1;pendingMark=false;
      for(let i=0;i<count+(again?1:0);i++){
        const n=(from-1+(reverse?-i:i)+count)%count+1;
        if(!textCache.has(n)&&pdf){
          $('form span').textContent=n+'/'+count;
          const p=await pdf.getPage(n);
          const words=await p.getTextContent();
          if(sid!==searchId)return;
          textCache.set(n,words.items.map(x=>x.str||'').join('').toLowerCase());
          if(!active.has(n))p.cleanup();
        }
        if(!pdf&&!textCache.has(1))textCache.set(1,article.textContent.toLowerCase());
        const text=textCache.get(n);
        const pos=reverse?(again&&!i&&!old?-1:text.lastIndexOf(key,again&&!i?old-1:text.length)):
          text.indexOf(key,again&&!i?old+1:0);
        if(pos>=0){
          match=pos;matchPage=n;
          $('form span').textContent=i===count?'已回绕':'已找到';
          if(!pdf){mark(article,pos,key.length);return;}
          const layer=active.get(n)?.layer;
          if(layer){pendingMark=false;mark(layer,pos,key.length);}
          else {pendingMark=true;place(n);schedule();}
          return;
        }
      }
      $('form span').textContent='未找到';
    }
    function go(n,fraction=0){
      if(!pdf||!sheets.length)return;
      searchId++;match=-1;pendingMark=false;CSS.highlights?.delete('mt-match');
      page=Math.min(pdf.numPages,Math.max(1,Math.floor(n)||1));
      nav.value=page;place(page,fraction);navState();schedule();
    }
    nav.onchange=()=>go(+nav.value);nav.onblur=()=>{nav.value=page;};nav.onkeydown=e=>{if(e.key==='Enter')nav.blur();};
    act('prev').onclick=()=>go(page-1);act('next').onclick=()=>go(page+1);
    function scale(n){const next=Math.min(4,Math.max(.6,+n.toFixed(2)));if(next!==zoom){zoom=next;void draw(false);}}
    act('minus').onclick=()=>scale(zoom/1.25);act('plus').onclick=()=>scale(zoom*1.25);act('fit').onclick=()=>scale(1);
    act('find').onclick=()=>{outline.hidden=true;act('outline')?.setAttribute('aria-expanded','false');form.hidden=false;find.focus();};
    act('done').onclick=()=>{searchId++;query='';match=-1;form.hidden=true;CSS.highlights?.delete('mt-match');};
    act('previous').onclick=()=>search(true).catch(()=>{$('form span').textContent='查找失败';});
    find.onkeydown=e=>{if(e.shiftKey&&e.key==='Enter'){e.preventDefault();act('previous').click();}};
    form.onsubmit=e=>{e.preventDefault();search().catch(()=>{$('form span').textContent='查找失败';});};
    d.onkeydown=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();act('find').click();}
      if(e.target.matches('input'))return;
      if(e.key==='PageDown'||e.key==='PageUp'){e.preventDefault();wrap.scrollBy(0,(e.key==='PageDown'?1:-1)*wrap.clientHeight*.9);}
      if(e.key==='Home'||e.key==='End'){e.preventDefault();go(e.key==='Home'?1:pdf?.numPages);}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='p'&&isPdf){e.preventDefault();if(pdf)MTPrint.pdf(pdf,item.name,page);}
      if(e.key==='ArrowLeft')go(page-1);if(e.key==='ArrowRight')go(page+1);
    };
    try {
      setStatus('正在打开文档…');
      const stored=item.file||await files.read(item.id);
      if(!stored)throw Error('未找到本机文档副本，请重新导入');
      const file=item.file||new File([stored],item.name);
      originalFile=file;
      if(file.size>files.limit)throw Error('文件超过 128 MB');
      if(isPdf){
        const [worker,data]=await Promise.all([pdfLibraries(),file.arrayBuffer()]);
        port=worker;
        if(!live()){port?.terminate();return;}
        pdfjsLib.GlobalWorkerOptions.workerPort=port;
        try {
          task=pdfjsLib.getDocument({data,isEvalSupported:false,enableXfa:false,useWorkerFetch:false,
            CMapReaderFactory:CMaps,StandardFontDataFactory:Fonts,useSystemFonts:true});
        }finally{pdfjsLib.GlobalWorkerOptions.workerPort=null;}
        task.onPassword=(submit,reason)=>{
          if(!live())return;
          setStatus(reason===2?'密码错误，请重试':'此 PDF 需要密码');
          const password=make('input');password.type='password';password.placeholder='输入文档密码';
          const unlock=make('button','','打开 PDF');unlock.onclick=()=>{submit(password.value);wrap.replaceChildren();};
          password.onkeydown=e=>{if(e.key==='Enter')unlock.click();};wrap.replaceChildren(password,unlock);password.focus();
        };
        pdf=await task.promise;
        if(!live())return;
        lastWidth=wrap.clientWidth;ro.observe(wrap);
      }else{
        article=await word(file);
        if(!live())return;
        wrap.append(article);setStatus('');
      }
      for(const button of d.querySelectorAll('footer button,footer input,[data-r=find]'))button.disabled=false;
      const drawing=draw().catch(err=>{if(live())setStatus('无法显示文档 · '+err.message);});
      if(item.file&&live()){
        try{await files.storeFile(file,item.kind);refresh();}
        catch{await drawing;if(live())setStatus('已打开，但无法保存到文档库，请检查本机空间');}
      }
      await drawing;
      if(live()&&isPdf)for(const k of ["outline","edit","download"])act(k).disabled=false;
    }catch(e){
      if(live())setStatus('打开失败 · '+(/[\u4e00-\u9fff]/.test(e.message)?e.message:'请确认文件格式正确、内容完整且未加密'));
    }
  }
  window.MTReader={open,rows,close,back:()=>current?.back?.()||close(),forget,active:()=>!!current};
})();