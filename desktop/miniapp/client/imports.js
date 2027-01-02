/* Shared offline imports. Keep original Markdown portable and store media by document ID. */
(function(){
  'use strict';
  const MB=1024*1024, limit=128*MB;
  const scripts=new Map();
  function load(name) {
    if(!scripts.has(name)) scripts.set(name,new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='./vendor/'+name+'.js';
      script.onload=resolve;
      script.onerror=()=>{scripts.delete(name);reject(Error('缺少本地读取组件 '+name));};
      document.head.append(script);
    }));
    return scripts.get(name);
  }
  let server=false, database;
  async function dbRequest(method,key,value) {
    if(!database) database=new Promise((resolve,reject)=>{
      const req=indexedDB.open('marktext.files.v1',1);
      req.onupgradeneeded=()=>{
        req.result.createObjectStore('data');
        req.result.createObjectStore('index');
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(Error('无法打开本机文档存储'));
    });
    const db=await database;
    return new Promise((resolve,reject)=>{
      const write=method==='PUT'||method==='DELETE';
      const tx=db.transaction(['data','index'],write?'readwrite':'readonly');
      const files=tx.objectStore('data'),idx=tx.objectStore('index');
      let result;
      if(method==='PUT'){
        files.put(value.bytes,key);
        if(value.info.kind!=='media')idx.put(value.info,key);
      }else if(method==='DELETE'){files.delete(key);idx.delete(key);}
      else result=key?files.get(key):idx.getAll();
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(Error('保存失败，请检查本地可用空间'));
    });
  }
  async function request(method,id,info,blob) {
    if(blob?.size>limit)throw Error('单份文件或图片集合超过 128 MB');
    if(!server) return dbRequest(method,id,blob?{info,bytes:await blob.arrayBuffer()}:null);
    const res=await fetch('/api/reader'+(id?'/'+id:''),{method,cache:'no-store',
      headers:{'X-MT-Reader':'1'},body:blob?new Blob([JSON.stringify(info)+'\n',blob]):undefined});
    if(!res.ok)throw Error('无法访问本机文档存储（'+res.status+'）');
    if(method!=='GET'){await res.json();return;}
    if(res.status!==204) return id?res.arrayBuffer():(await res.json()).items;
  }
  const library=[];
  async function init(hasServer) {
    server=hasServer;
    const items=await request('GET');
    library.splice(0,library.length,...items.sort((a,b)=>b.date-a.date));
  }
  async function storeFile(file,kind) {
    const id='file-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    const info={id,kind,name:file.name.slice(0,255),size:file.size,date:Date.now()};
    await request('PUT',id,info,file);
    library.unshift(info);
    return info;
  }
  async function remove(id) {
    await request('DELETE',id);
    const index=library.findIndex(x=>x.id===id);
    if(index>=0)library.splice(index,1);
    if(id.startsWith('media-'))cache.delete(id.slice(6));
  }
  const extension=name=>String(name).split('.').pop().toLowerCase();
  const mimes={png:'png',jpeg:'jpeg',jpg:'jpeg',webp:'webp',gif:'gif',bmp:'bmp',svg:'svg+xml',avif:'avif'};
  function kind(name) {
    const ext=extension(name);
    if(Object.hasOwn(mimes,ext))return 'image';
    if(['md','txt','markdown','mdown','mkd'].includes(ext))return 'md';
    return ['pdf','docx','zip'].includes(ext)?ext:null;
  }
  function normalize(path) {
    const result=[];
    for(const part of path.replace(/\\/g,'/').split('/')){
      if(!part||part==='.')continue;
      if(part==='..'){result.pop();continue;}
      result.push(part.normalize('NFC'));
    }
    return result.join('/');
  }
  function source(path,base="") {
    let str=path.split(/[?#]/)[0];
    try{str=decodeURIComponent(str);}catch{}
    return normalize(base+'/'+str);
  }
  function refs(markdown) {
    const tpl=document.createElement('template');
    tpl.innerHTML=MTMD.renderBlocks(MTMD.parseMarkdown(markdown),{readOnly:true});
    return [...new Set([...tpl.content.querySelectorAll('img[src]')].map(n=>n.getAttribute('src'))
      .filter(s=>s && !/^(?:https?:|data:|#)/i.test(s)))];
  }
  async function zipData(file,docx=false) {
    if(file.size>limit)throw Error('压缩文件超过 128 MB');
    await load('zip');
    const archive=await JSZip.loadAsync(await file.arrayBuffer(),{createFolders:false});
    const entries=Object.values(archive.files);
    if(entries.length>5000)throw Error('压缩包条目过多');
    let sum=0;
    for(const item of entries){
      sum+=Number(item._data?.uncompressedSize||0);
      if(sum>256*MB)throw Error('解压内容超过 256 MB');
    }
    if(docx&&!archive.file('word/document.xml'))throw Error('未找到 Word 文档正文，请检查 DOCX 文件');
    return entries;
  }
  async function unpack(files) {
    const result=[];
    for(const file of files) {
      if(kind(file.name)!=='zip'){
        result.push({file,path:normalize(file.webkitRelativePath||file.name),kind:kind(file.name),group:null});
        continue;
      }
      const entries=await zipData(file);
      for(const item of entries) {
        const type=kind(item.name);
        if(item.dir||!type||type==='zip'||/(?:^|\/)(?:__MACOSX|\.{1,2}\/|\._)/.test(item.unsafeOriginalName||item.name))continue;
        const path=normalize(item.name),name=path.split('/').pop();
        // Keep image entries compressed until matched to a real reference.
        const entry={path,kind:type,group:file,read:async()=>new File([await item.async('uint8array')],name)};
        if(type!=='image') {
          if(item._data.uncompressedSize>(type==='md'?5*MB:limit))throw Error('压缩包内文件过大 · '+name);
          entry.file=await entry.read();
        }
        result.push(entry);
      }
    }
    return result;
  }
  const cache=new Map();
  async function media(id) {
    if(!cache.has(id)){
      if(cache.size>3)cache.delete(cache.keys().next().value);
      const pending=request('GET','media-'+id).then(bytes=>bytes?
        new Map(JSON.parse(new TextDecoder().decode(bytes))):new Map());
      cache.set(id,pending);
      pending.catch(()=>cache.delete(id));
    }
    return cache.get(id);
  }
  async function saveMedia(id,map) {
    const info={id:'media-'+id,name:'images',kind:'media'};
    await request('PUT',info.id,info,new Blob([JSON.stringify(Array.from(map))]));
    cache.set(id,Promise.resolve(map));
  }
  function candidates(ref,entries,base,all) {
    const path=source(ref);
    const rel=source(ref,base);
    const leaf=path.split('/').pop().toLowerCase();
    for(const test of [s=>s===rel,s=>s===path,s=>s.toLowerCase()===rel.toLowerCase(),s=>s.endsWith('/'+path)]){
      const matches=entries.filter(e=>test(e.path));
      if(matches.length)return matches;
    }
    if(all.filter(r=>source(r).split('/').pop().toLowerCase()===leaf).length>1)return [];
    return entries.filter(e=>e.path.split('/').pop().toLowerCase()===leaf);
  }
  async function bind(id,paths,entries,docEntry) {
    const map=new Map(await media(id));
    const base=docEntry?.path.split('/').slice(0,-1).join('/')||'';
    let images=entries.filter(e=>e.kind==='image');
    if(docEntry?.group)images=images.filter(e=>e.group===docEntry.group||!e.group);
    const data=new Map();
    let added=0;
    for(const ref of paths){
      const hits=candidates(ref,images,base,paths);
      if(hits.length!==1)continue;
      const hit=hits[0];
      if(!data.has(hit)){
        const f=hit.file||await hit.read();
        if(f.size>32*MB)throw Error('图片超过 32 MB · '+f.name);
        const url=await MTPdf.dataUrl(new Blob([f],{type:'image/'+mimes[extension(f.name)]}));
        const img=new Image();img.src=url;
        try {await img.decode();}catch{continue;}
        data.set(hit,url);
      }
      map.set(ref,data.get(hit));added++;
    }
    if(added)await saveMedia(id,map);
    return {added,missing:paths.filter(k=>!map.has(k))};
  }
  async function duplicate(from,to){
    const entries=await media(from);
    if(entries.size)await saveMedia(to,new Map(entries));
  }
  function fill(host,html,id,notify){
    if(!html.includes('<img')){host.innerHTML=html;return;}
    const tpl=document.createElement('template');tpl.innerHTML=html;
    const list=[];
    for(const img of tpl.content.querySelectorAll('img[src]')){
      const ref=img.getAttribute('src');
      if(/^data:/i.test(ref))continue;
      img.removeAttribute('src');
      list.push({img,ref});
    }
    host.replaceChildren(tpl.content);
    if(!list.length)return;
    media(id).then(map=>{
      const absent=[...new Set(list.filter(({ref})=>!map.has(ref)&&!/^https?:/i.test(ref)).map(x=>x.ref))];
      for(const {img,ref} of list){
        if(!host.contains(img))continue;
        if(map.has(ref)||/^https?:/i.test(ref)){img.src=map.get(ref)||ref;continue;}
        const label=document.createElement('button');
        label.className='mt-unlinked';label.type='button';
        label.textContent='补选图片 · '+(source(ref).split('/').pop()||img.alt);
        label.title='可多选原图或选择图片 ZIP';
        label.onclick=e=>{e.preventDefault();e.stopPropagation();choose(absent)};
        img._label=label;img.replaceWith(label);
      }
      if(!absent.length||!host.querySelector('.mt-unlinked'))return;
      const note=document.createElement('div');note.className='mt-image-note';
      const hint=document.createElement('span');
      hint.textContent='缺少 '+absent.length+' 张图片。可一次多选原图或 ZIP，补齐后保存在本机。';
      const btn=document.createElement('button');btn.textContent='补选图片';btn.type='button';
      btn.onclick=e=>{e.stopPropagation();choose(absent);};
      note.append(hint,btn);
      note.addEventListener('click',e=>e.stopPropagation());host.prepend(note);
      function choose(paths) {
        const input=document.createElement('input');
        input.type='file';input.multiple=true;input.accept='image/*,.zip,application/zip';
        input.onchange=async()=>{
          try{
            if(!input.files.length)return;
            const before=await media(id);
            const {added}=await bind(id,paths.filter(path=>!before.has(path)),await unpack(input.files));
            if(!added)throw Error('未匹配到图片，请核对文件名和路径');
            const stored=await media(id);
            for(const {img,ref} of list){
              const target=img._label;
              if(target?.isConnected && stored.has(ref)){img.src=stored.get(ref);target.replaceWith(img);}
            }
            const remaining=absent.filter(p=>!stored.has(p));
            if(!remaining.length)note.remove();
            else hint.textContent='还缺 '+remaining.length+' 张图片 · '+remaining.map(p=>source(p).split('/').pop()).join('、');
            notify('已保存 '+added+' 张图片');
          }catch(err){notify(err.message||'补图失败');}
        };
        input.click();
      }
    }).catch(()=>notify('无法读取本机图片库'));
  }
  window.MTFiles={init,library,storeFile,remove,load,zipData,media,bind,duplicate,fill,refs,unpack,
    read:id=>request('GET',id),limit};
})();