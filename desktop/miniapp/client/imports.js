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
  function refs(markdown, parsed) {
    if(!/!\[|<img\b/i.test(markdown))return [];
    const candidates=(parsed||MTMD.parseMarkdown(markdown)).filter(b=>
      b.type!=='code' && b.type!=='math' && /!\[|<img\b/i.test(b.raw));
    if(!candidates.length)return [];
    const tpl=document.createElement('template');
    tpl.innerHTML=MTMD.renderBlocks(candidates,{readOnly:true});
    return [...new Set([...tpl.content.querySelectorAll('img[src]')].map(n=>n.getAttribute('src'))
      .filter(s=>s && !/^(?:https?:|data:|#)/i.test(s)))];
  }
  async function zipData(file,docx=false,buffer) {
    if(file.size>limit)throw Error('压缩文件超过 128 MB');
    await load('zip');
    const archive=await JSZip.loadAsync(buffer||await file.arrayBuffer(),{createFolders:false});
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
        result.push({file,selection:files.indexOf(file),path:normalize(file.webkitRelativePath||file.name),kind:kind(file.name),group:null});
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
  // Keep at most the active large image set. Avoid retaining multiple
  // decoded strings for old illustrated documents after switching files.
  function trimMedia(id,map) {
    let bytes=0;
    for(const url of map.values())bytes+=url.length;
    if(bytes>8*MB && cache.has(id))for(const key of cache.keys())if(key!==id)cache.delete(key);
  }
  async function media(id) {
    if(!cache.has(id)){
      if(cache.size>=2)cache.delete(cache.keys().next().value);
      const pending=request('GET','media-'+id).then(bytes=>bytes?
        new Map(JSON.parse(new TextDecoder().decode(bytes))):new Map());
      cache.set(id,pending);
      pending.then(map=>trimMedia(id,map),()=>cache.delete(id));
    }
    return cache.get(id);
  }
  async function saveMedia(id,map) {
    const info={id:'media-'+id,name:'images',kind:'media'};
    await request('PUT',info.id,info,new Blob([JSON.stringify(Array.from(map))]));
    if(!cache.has(id)&&cache.size>=2)cache.delete(cache.keys().next().value);
    cache.set(id,Promise.resolve(map));trimMedia(id,map);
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
  // Only use exact relative paths when resolving from an authorized directory.
  // The filename-only fallback is reserved for explicitly selected images.
  const folderKey='markdown-picture-directory';
  const nativeFolders=typeof window.AndroidBridge?.pictureFolder==='function';
  const folderSupported=nativeFolders||(!window.AndroidBridge&&('showDirectoryPicker' in window||'webkitdirectory' in document.createElement('input')));
  const requests=new Map();
  let counter=0;
  window.__pictureResult=(key,index,chunk)=>{
    const pending=requests.get(key);
    if(!pending)return;
    if(index===-1){
      requests.delete(key);pending.finish(pending.urls);return;
    }
    if(index<0||index>=pending.paths.length)return;
    if(index!==pending.index){pending.data=[];pending.index=index;}
    if(chunk)pending.data.push(chunk);
    else {
      const {ref,path}=pending.paths[index];
      pending.urls.set(ref,'data:image/'+mimes[extension(path)]+';base64,'+pending.data.join(''));
      pending.data=[];
    }
  };
  function relativePath(ref){
    let path=ref.split(/[?#]/)[0];
    try{path=decodeURIComponent(path);}catch{}
    path=path.replace(/\\/g,'/');
    if(path.startsWith('/')||/[:\x00-\x1f]/.test(path)||kind(path)!=='image')return '';
    return path;
  }
  async function fromDirectory(paths,entry,ask) {
    const urls=new Map();
    if(nativeFolders){
      const key=++counter;
      return new Promise((finish,reject)=>{
        requests.set(key,{urls,finish,paths});
        try{window.AndroidBridge.pictureFolder(String(key),entry?.selection??-1,entry?.file.name||'',JSON.stringify(paths.map(p=>p.path)),ask);}
        catch(e){requests.delete(key);reject(e);}
      });
    }
    let dir;
    if(ask){
      if(!window.showDirectoryPicker)return urls;
      dir=await window.showDirectoryPicker({id:'markdown-pictures',mode:'read'});
    }else{
      if(!entry||!window.showDirectoryPicker)return urls;
      dir=await dbRequest('GET',folderKey);
      if(!dir||await dir.queryPermission({mode:'read'})!=='granted')return urls;
      // Browsers hide the parent path. Require a matching Markdown file
      // in this folder before using any cached directory permission.
      const md=await (await dir.getFileHandle(entry.file.name)).getFile();
      if(md.size!==entry.file.size||await md.text()!==await entry.file.text())return urls;
    }
    for(const {path,ref} of paths){
      const parts=path.split('/').filter(s=>s&&s!=='.');
      if(parts.includes('..')||parts.length>32)continue;
      try{
        let parent=dir;
        for(const part of parts.slice(0,-1))parent=await parent.getDirectoryHandle(part);
        const file=await (await parent.getFileHandle(parts[parts.length-1])).getFile();
        if(file.size<=32*MB)urls.set(ref,await MTPdf.dataUrl(new Blob([file],{type:'image/'+mimes[extension(path)]})));
      }catch{}
    }
    if(ask&&urls.size)await dbRequest('PUT',folderKey,{info:{kind:'media'},bytes:dir}).catch(()=>{});
    return urls;
  }
  async function autoImages(id,refs,entry,ask=false){
    const paths=refs.map(ref=>({ref,path:relativePath(ref)})).filter(x=>x.path);
    if(!paths.length||(!ask&&entry?.group)||!folderSupported)return 0;
    const found=await fromDirectory(paths,entry,ask);
    if(!found.size)return 0;
    const map=new Map(await media(id));
    let added=0;
    for(const [ref,url] of found){
      if(map.has(ref))continue;
      const image=new Image();image.src=url;
      try{await image.decode();}catch{continue;}
      map.set(ref,url);added++;
    }
    if(added)await saveMedia(id,map);
    return added;
  }

  // Only match a portable copy when all text outside image URLs is identical.
  // Omit code fences and math. Ambiguous syntax is left unchanged.
  function slots(text,allowed){
    const list=[];
    let cursor=0;
    for(const block of MTMD.parseMarkdown(text)){
      const pos=text.indexOf(block.raw,cursor);
      if(pos<0)return [];
      cursor=pos+block.raw.length;
      if(block.type==='code'||block.type==='math'||!block.raw.includes('!['))continue;
      const re=/!\[(?:\\[^\n]|[^\]\\\n])*\]\(\s*([^\s()]+)(?=\s*(?:\)|["']))/g;
      let match;
      while((match=re.exec(block.raw))){
        if(!allowed.has(match[1])||block.raw[match.index-1]==='\\')continue;
        const line=block.raw.slice(block.raw.lastIndexOf('\n',match.index)+1,match.index);
        if(line.includes(String.fromCharCode(96)))continue;
        const end=pos+re.lastIndex;
        list.push({ref:match[1],start:end-match[1].length,end});
      }
    }
    return list;
  }

  function pair(text,list,portable){
    if(!list.length||text.length>=portable.length||!portable.includes('data:image/'))return;
    let x=0,y=0;
    const found=new Map();
    for(const {ref,start,end} of list){
      if(!portable.startsWith(text.slice(x,start),y))return;
      y+=start-x;x=end;
      if(portable.startsWith(ref,y)){y+=ref.length;continue;}
      const re=/data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*/iy;
      re.lastIndex=y;
      const m=re.exec(portable);
      if(!m||!relativePath(ref)||(found.has(ref)&&found.get(ref)!==m[0]))return;
      y=re.lastIndex;found.set(ref,m[0]);
    }
    if(found.size&&text.slice(x).trimEnd()===portable.slice(y).trimEnd())return found;
  }
  async function storePairs(doc,paths,found){
    const map=new Map(await media(doc.id));
    let added=0;
    for(const [ref,url] of found){
      if(!url||map.has(ref))continue;
      const image=new Image();image.src=url;
      try{await image.decode();}catch{return;}
      map.set(ref,url);added++;
    }
    if(!added)return;
    await saveMedia(doc.id,map);
    return {doc,added,missing:paths.filter(p=>!map.has(p))};
  }
  async function repairExisting(text,library){
    const candidates=[];
    for(const doc of library){
      const old=doc.content;
      if(old.length>=text.length||!old.includes('![')||!text.startsWith(old.slice(0,old.indexOf('!['))))continue;
      const paths=refs(old);
      if(!paths.length)continue;
      const found=pair(old,slots(old,new Set(paths)),text);
      if(!found)continue;
      const current=await media(doc.id);
      if([...found].some(([k,v])=>current.has(k)&&current.get(k)!==v))return;
      if([...found.keys()].some(k=>!current.has(k)))candidates.push({doc,paths,found});
    }
    if(!candidates.length)return;
    // Duplicate text-only imports can all safely receive the same matches.
    if(candidates.some(c=>c.doc.content!==candidates[0].doc.content))return;
    let result;
    for(const {doc,paths,found} of candidates){
      const saved=await storePairs(doc,paths,found);
      if(!saved)return;
      if(!result)result=saved;
    }
    return result;
  }
  async function recoverPortable(doc,missing,library){
    const copies=library.filter(d=>d.id!==doc.id&&d.content.length>doc.content.length&&d.content.includes('data:image/'));
    if(!copies.length)return;
    const list=slots(doc.content,new Set(refs(doc.content))),found=new Map();
    for(const copy of copies){
      const urls=pair(doc.content,list,copy.content);
      if(!urls)continue;
      for(const [ref,url] of urls)if(missing.includes(ref)){
        found.set(ref,found.has(ref)&&found.get(ref)!==url?null:url);
      }
    }
    return storePairs(doc,missing,found);
  }

  async function portableMarkdown(doc){
    const text=doc.content,paths=refs(text);
    if(!paths.length)return text;
    const stored=await media(doc.id);
    if(paths.some(p=>!stored.has(p)))throw Error('仍有图片缺失，请先导入带图 ZIP 或含图文档');
    let result='',cursor=0;
    for(const {ref,start,end} of slots(text,new Set(paths))){
      result+=text.slice(cursor,start)+stored.get(ref);
      cursor=end;
      if(result.length>2000000)throw Error('含图文档超过 200 万字符');
    }
    result+=text.slice(cursor);
    if(result.length>2000000)throw Error('含图文档超过 200 万字符');
    if(refs(result).length)throw Error('有图片无法安全内嵌，请使用普通 Markdown 导出并保留配图');
    return result;
  }

  async function importImages(doc,paths,images,entry,library){
    const result=await bind(doc.id,paths,images,entry);
    if(!result.missing.length)return result;
    try{await autoImages(doc.id,result.missing,entry);}catch{/* revoked or inaccessible folder */}
    const map=new Map(await media(doc.id));
    let missing=paths.filter(path=>!map.has(path));
    // Recover repeated imports of the same substantial text. Never look up
    // fig1.png across unrelated documents or conflicting copies.
    if(missing.length && !entry.group && !images.length && doc.content.length>256){
      const stem=s=>s.replace(/\.[^.]+$/,'').replace(/(?: \d+| \(\d+\))$/,'');
      const copies=library.filter(d=>d.id!==doc.id && d.content===doc.content && stem(d.title)===stem(doc.title));
      const known=new Map();
      for(const copy of copies){
        const other=await media(copy.id);
        for(const ref of missing){
          const url=other.get(ref);
          if(url)known.set(ref,known.has(ref)&&known.get(ref)!==url?null:url);
        }
      }
      for(const [ref,url] of known)if(url)map.set(ref,url);
      if(paths.length-missing.length<map.size)await saveMedia(doc.id,map);
      missing=missing.filter(path=>!map.has(path));
    }
    if(missing.length&&!entry.group){
      const repaired=await recoverPortable(doc,missing,library);
      if(repaired)missing=repaired.missing;
    }
    return {added:paths.length-missing.length,missing};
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
        label.textContent='图片未载入 · '+(source(ref).split('/').pop()||img.alt);
        label.title='可多选原图或选择图片 ZIP';
        label.onclick=e=>{e.preventDefault();e.stopPropagation();choose(absent)};
        img._label=label;img.replaceWith(label);
      }
      if(!absent.length||!host.querySelector('.mt-unlinked'))return;
      const note=document.createElement('div');note.className='mt-image-note';
      const hint=document.createElement('span');
      const canLink=folderSupported&&absent.some(relativePath);
      hint.textContent='缺少 '+absent.length+' 张外部图片。可直接导入含图版 .md 或原始 ZIP。';
      const btn=document.createElement('button');btn.textContent=canLink?'关联文件夹':'补选图片';btn.type='button';
      note.append(hint,btn);
      btn.onclick=async e=>{
        e.stopPropagation();
        if(!canLink){choose(absent);return;}
        if(!nativeFolders&&!window.showDirectoryPicker){choose(absent,true);return;}
        btn.disabled=true;
        try{
          const added=await autoImages(id,absent,null,true);
          if(added)await restore(added);
          else hint.textContent='未读取到配图。请选择包含原 Markdown 和配图的文件夹。';
        }catch(err){
          if(err.name==='SecurityError'&&!nativeFolders)choose(absent,true);
          else if(err.name!=='AbortError')notify('无法读取该文件夹');
        }finally{btn.disabled=false;}
      };
      if(canLink){
        const manual=document.createElement('button');manual.type='button';manual.textContent='选图或 ZIP';
        manual.onclick=e=>{e.stopPropagation();choose(absent);};note.append(manual);
      }
      async function restore(added){
        const stored=await media(id);
        for(const {img,ref} of list){
          const target=img._label;
          if(target?.isConnected && stored.has(ref)){img.src=stored.get(ref);target.replaceWith(img);}
        }
        const remaining=absent.filter(p=>!stored.has(p));
        if(!remaining.length)note.remove();
        else hint.textContent='仍有 '+remaining.length+' 张图片未载入';
        notify('已保存 '+added+' 张图片');
      }
      note.addEventListener('click',e=>e.stopPropagation());host.prepend(note);
      function choose(paths,folder=false) {
        const input=document.createElement('input');
        input.type='file';input.multiple=true;
        if(folder)input.webkitdirectory=true;else input.accept='image/*,.zip,application/zip';
        input.onchange=async()=>{
          try{
            if(!input.files.length)return;
            const before=await media(id);
            const {added}=await bind(id,paths.filter(path=>!before.has(path)),await unpack([...input.files].filter(f=>!folder||kind(f.name)==='image')));
            if(!added)throw Error('未匹配到图片，请核对文件名和路径');
            await restore(added);
          }catch(err){notify(err.message||'补图失败');}
        };
        input.click();
      }
    }).catch(()=>notify('无法读取本机图片库'));
  }
  window.MTFiles={repairExisting,portableMarkdown,init,library,storeFile,remove,load,zipData,media,bind,importImages,duplicate,fill,refs,unpack,
    read:id=>request('GET',id),limit};
})();