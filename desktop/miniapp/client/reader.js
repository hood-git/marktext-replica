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
  async function open(item,refresh) {
    if(current)return;
    const isPdf=item.kind==='pdf';
    const d=make('dialog','mt-reader');
    d.setAttribute('aria-label',item.name);
    d.innerHTML='<header><b></b><strong></strong><button data-r="find" aria-label="查找正文">查找</button><button data-r="close" aria-label="关闭阅读">×</button></header>'+
      '<form hidden><input type="search" placeholder="查找正文" aria-label="搜索文字"><span></span><button type="submit">下一个</button><button type="button" data-r="done">完成</button></form>'+
      '<div class="reader-view"></div><div class="reader-message" role="status"></div>'+
      '<footer><button data-r="prev" aria-label="上一页">‹</button><input type="number" min="1" aria-label="阅读页码" value="1"><span></span><button data-r="next" aria-label="下一页">›</button>'+
      '<button data-r="minus" aria-label="缩小">−</button><button data-r="fit">适宽</button><button data-r="plus" aria-label="放大">+</button></footer>';
    const $=s=>d.querySelector(s),act=k=>$('[data-r="'+k+'"]');
    $('header strong').textContent=item.name;$('header b').textContent=item.kind.toUpperCase();
    const wrap=$('.reader-view'),note=$('.reader-message'),nav=$('footer input'),form=$('form'),find=$('form input');
    const setStatus=text=>{note.textContent=text;};
    let page=1,zoom=1,seq=0,pdf,task,render,article,resizeTimer,searchId=0,query='',match=-1;
    let rendered=0,port=null,lastWidth=0;
    const textCache=new Map();
    const live=()=>current?.d===d;
    function dispose(){
      seq++;searchId++;clearTimeout(resizeTimer);ro.disconnect();
      render?.cancel();
      const shutdown=task?.destroy();
      if(shutdown)shutdown.catch(()=>{}).finally(()=>port?.terminate());else port?.terminate();
      const canvas=$('canvas');if(canvas)canvas.width=canvas.height=0;
      CSS.highlights?.delete('mt-match');
    }
    const ro=new ResizeObserver(()=>{
      if(!pdf || lastWidth===wrap.clientWidth)return;
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{if(lastWidth!==wrap.clientWidth)draw(false);},140);
    });
    current={d,dispose};
    document.body.append(d);
    d.showModal();d.oncancel=e=>{e.preventDefault();close();};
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
      nav.value=page;
      if(pdf){nav.max=pdf.numPages;$('footer span').textContent='/ '+pdf.numPages;}
    }
    function rotateText(layer,viewport){
      const rotation=viewport.rotation;
      if(rotation===90)layer.style.transform='rotate(90deg) translateY(-100%)';
      if(rotation===180)layer.style.transform='rotate(180deg) translate(-100%,-100%)';
      if(rotation===270)layer.style.transform='rotate(270deg) translateX(-100%)';
    }
    async function draw(reset=true) {
      if(!live())return;
      if(!pdf){
        if(article)article.style.fontSize=16*zoom+'px';
        navState();return;
      }
      const id=++seq;
      render?.cancel();navState();
      setStatus('正在读取第 '+page+' 页…');
      try{
        const n=page;
        const source=await pdf.getPage(n);
        if(id!==seq)return;
        const natural=source.getViewport({scale:1});
        lastWidth=wrap.clientWidth;
        const scale=Math.min(1100,Math.max(120,lastWidth-26))*zoom/natural.width;
        const vp=source.getViewport({scale});
        const density=Math.min(Math.max(1.5,devicePixelRatio),Math.sqrt(8500000/(vp.width*vp.height)),8000/Math.max(vp.width,vp.height));
        const sheet=make('div','reader-sheet'),canvas=make('canvas'),layer=make('div','reader-text');
        sheet.style.cssText='width:'+vp.width+'px;height:'+vp.height+'px;--scale-factor:'+scale;
        canvas.width=Math.max(1,Math.ceil(vp.width*density));canvas.height=Math.max(1,Math.ceil(vp.height*density));
        sheet.append(canvas,layer);
        render=source.render({viewport:vp,canvasContext:canvas.getContext('2d',{alpha:false}),transform:[density,0,0,density,0,0],annotationMode:pdfjsLib.AnnotationMode.ENABLE});
        await render.promise;
        if(id!==seq)return;
        const old=$('canvas');wrap.replaceChildren(sheet);
        if(old)old.width=old.height=0;
        if(reset)wrap.scrollTo(0,0);
        setStatus('');rendered=n;
        try{
          const content=await source.getTextContent();
          if(id!==seq)return;
          textCache.set(n,content.items.map(x=>x.str||'').join('').toLowerCase());
          const textLayer=new pdfjsLib.TextLayer({textContentSource:content,viewport:vp,container:layer});
          rotateText(layer,vp);
          await textLayer.render();
          if(id===seq&&query&&match>=0)mark(layer,match,query.length);
        }catch{if(id===seq)setStatus('本页可阅读，文字层无法载入');}
        source.cleanup();
      }catch(err){if(id===seq)setStatus('第 '+page+' 页无法渲染，请换页或检查文件');}
    }
    function mark(container,start,length){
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
          const rect=range.getBoundingClientRect(),box=wrap.getBoundingClientRect();
          wrap.scrollBy(rect.left-box.left-box.width*.35,rect.top-box.top-box.height*.35);
          return;
        }
        offset=end;
      }
    }
    async function search(){
      const key=find.value.trim().toLowerCase(),sid=++searchId;
      if(!key)return;
      CSS.highlights?.delete('mt-match');
      const start=query===key?match+1:0;
      query=key;
      const count=pdf?.numPages||1;
      for(let i=0;i<=count;i++){
        const n=(page-1+i)%count+1;
        if(!textCache.has(n)&&pdf){
          $('form span').textContent=n+'/'+count;
          const p=await pdf.getPage(n);
          const words=await p.getTextContent();
          if(sid!==searchId)return;
          textCache.set(n,words.items.map(x=>x.str||'').join('').toLowerCase());
          if(n!==rendered)p.cleanup();
        }
        if(!pdf&&!textCache.has(1))textCache.set(1,article.textContent.toLowerCase());
        const pos=textCache.get(n).indexOf(key,i===0?start:0);
        if(pos>=0){
          match=pos;page=n;
          $('form span').textContent=i===count?'已回绕':'已找到';
          if(pdf&&rendered!==n)await draw();
          else mark(pdf?$('.reader-text'):article,match,key.length);
          return;
        }
      }
      $('form span').textContent='未找到';
    }
    function go(n){
      if(!pdf)return;
      searchId++;match=-1;
      page=Math.min(pdf.numPages,Math.max(1,Math.floor(n)||1));void draw();
    }
    nav.onchange=()=>go(+nav.value);nav.onkeydown=e=>{if(e.key==='Enter')nav.blur();};
    act('prev').onclick=()=>go(page-1);act('next').onclick=()=>go(page+1);
    function scale(n){const next=Math.min(4,Math.max(.6,+n.toFixed(2)));if(next!==zoom){zoom=next;void draw(false);}}
    act('minus').onclick=()=>scale(zoom/1.25);act('plus').onclick=()=>scale(zoom*1.25);act('fit').onclick=()=>scale(1);
    act('find').onclick=()=>{form.hidden=false;find.focus();};
    act('done').onclick=()=>{searchId++;query='';match=-1;form.hidden=true;CSS.highlights?.delete('mt-match');};
    form.onsubmit=e=>{e.preventDefault();search().catch(()=>{$('form span').textContent='查找失败';});};
    d.onkeydown=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();act('find').click();}
      if(e.target.matches('input'))return;
      if(e.key==='ArrowLeft')go(page-1);if(e.key==='ArrowRight')go(page+1);
    };
    try {
      setStatus('正在打开文档…');
      const stored=item.file||await files.read(item.id);
      if(!stored)throw Error('未找到本机文档副本，请重新导入');
      const file=item.file||new File([stored],item.name);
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
      const drawing=draw();
      if(item.file&&live()){
        try{await files.storeFile(file,item.kind);refresh();}
        catch{await drawing;if(live())setStatus('已打开，但无法保存到文档库，请检查本机空间');}
      }
      await drawing;
    }catch(e){
      if(live())setStatus('打开失败 · '+(/[\u4e00-\u9fff]/.test(e.message)?e.message:'请确认文件格式正确、内容完整且未加密'));
    }
  }
  window.MTReader={open,rows,close,forget,active:()=>!!current};
})();