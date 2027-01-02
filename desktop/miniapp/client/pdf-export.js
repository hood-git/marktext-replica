/* MarkText A4 · shared WebView and desktop. Adapted from the v1.6.9 study printer. */
(function(){
'use strict';
const WIDTH = 794, HEIGHT = 1123, SCALE = 3.125;
const xml = new XMLSerializer();
const enc = new TextEncoder();
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const element = (tag, cls, text) => {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
};

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Byte offsets are counted after encoding. Stream complete pages to MediaStore
// on Android rather than crossing the JS bridge with one large base64 string.
// Overlay a searchable transcript at the measured text positions. PDF readers
// use ToUnicode for selection. The visible type remains rendered by the WebView.
async function textLayer({root:paper,pages,slices,landscape},signal) {
  const bounds = paper?.getBoundingClientRect()||{top:0,left:0};
  const codes = new Map();
  const range = document.createRange();
  const walker = paper&&document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
  const groups = pages.map(() => []);
  const hex = n => n.toString(16).padStart(2,'0');
  function add(str, box, page) {
    if (!str.length || !box.width || !box.height) return;
    const y = box.top - bounds.top;
    const mid = y + box.height / 2;
    let lo = 0, hi = slices?.length||0;
    while (lo+1 < hi) {
      const m = (lo+hi)>>1;
      if (slices[m].y <= mid) lo=m; else hi=m;
    }
    const slice = slices?slices[lo]:{page,left:0,top:0,y:0};
    const x = box.left - bounds.left;
    const chars = Array.from(str);
    const unit = box.width / chars.length;
    let last = -1, run = '', start = 0;
    function flush() {
      if (!run) return;
      const fixed = v => v.toFixed(3);
      const tx = ((slice.left ?? 32)+x+start*unit)*595.28/WIDTH;
      const ty = ((landscape?WIDTH:HEIGHT)-(slice.top ?? 30)-(y-slice.y)-box.height*.83)*841.89/HEIGHT;
      groups[slice.page ?? lo].push('/F'+last+' 1 Tf '+fixed(unit*595.28/WIDTH)+' 0 0 '+fixed(box.height*841.89/HEIGHT)+' '+fixed(tx)+' '+fixed(ty)+' Tm <'+run+'> Tj');
    }
    for (let i=0; i<chars.length; i++) {
      const c=chars[i];
      if (!codes.has(c)) codes.set(c,codes.size);
      const id=codes.get(c);
      const font=Math.floor(id/240);
      if (font !== last) { flush(); run=''; last=font; start=i; }
      run+=hex(id%240+1);
    }
    flush();
  }
  // Split wrapped text by visual line without measuring each character.
  function scan(node,start,end) {
    if (start>=end) return;
    range.setStart(node,start);
    range.setEnd(node,end);
    const rects=range.getClientRects();
    if (!rects.length) return;
    if (rects.length===1 || end-start<=1 || (end-start===2 && /[\uDC00-\uDFFF]/.test(node.data[start+1]))) {
      add(node.data.slice(start,end).replace(/[\r\n\t]/g,' '),rects[0]);
      return;
    }
    let mid=(start+end)>>1;
    if (/[\uDC00-\uDFFF]/.test(node.data[mid])) mid++;
    scan(node,start,mid);
    scan(node,mid,end);
  }
  let scanned=0;
  for(let node; walker&&(node=walker.nextNode());) {
    if (++scanned%700===0) {await pause();signal.throwIfAborted();}
    if ((!node.data.trim() && !node.parentElement.closest('pre')) || node.parentElement.closest('style,svg,[hidden]')) continue;
    scan(node,0,node.length);
  }
  function fonts(obj, first) {
    const chars=Array.from(codes.keys());
    const count=Math.ceil(chars.length/240);
    obj(Array.from({length:count},(_,i)=>'/F'+i+' '+(first+2+i*2)+' 0 R').join(' '));
    obj('',enc.encode('1000 0 d0'));
    for(let i=0;i<count;i++) {
      const subset=chars.slice(i*240,i*240+240);
      const names=subset.map((_,j)=>'/g'+(j+1));
      const procs=names.map(name=>name+' '+(first+1)+' 0 R').join(' ');
      obj('/Type /Font /Subtype /Type3 /FontBBox [0 -170 1000 830] /FontMatrix [0.001 0 0 0.001 0 0] /Resources << >> /CharProcs << '+procs+
        ' >> /Encoding << /Type /Encoding /Differences [1 '+names.join(' ')+'] >> /FirstChar 1 /LastChar '+subset.length+
        ' /Widths ['+'1000 '.repeat(subset.length)+'] /ToUnicode '+(first+3+i*2)+' 0 R');
      let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /MTText'+i+' def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n';
      for(let k=0;k<subset.length;k+=100) {
        const chunk=subset.slice(k,k+100);
        cmap+=chunk.length+' beginbfchar\n';
        chunk.forEach((c,j)=>{
          const utf16=c.split('').map(u=>u.charCodeAt(0).toString(16).padStart(4,'0')).join('');
          cmap+='<'+hex(k+j+1)+'> <'+utf16+'>\n';
        });
        cmap+='endbfchar\n';
      }
      obj('',enc.encode(cmap+'endcmap\nCMapName currentdict /CMap defineresource pop\nend end'));
    }
  }
  return { groups, fonts, add, landscape };
}

function fileWriter(name, bridge) {
  const parts = [];
  let length = 0, started = false;
  function send(action, data) {
    const result = JSON.parse(bridge.writeDocument(action, data));
    if (!result.ok) throw new Error(result.error || '无法写入下载文件');
    return result;
  }
  const pending=bridge?new Uint8Array(192*1024):null;
  let used=0;
  function flush(){
    if(!used)return;
    let raw='';
    for(let j=0;j<used;j+=8192)raw+=String.fromCharCode(...pending.subarray(j,Math.min(used,j+8192)));
    send('append',btoa(raw));used=0;
  }
  function write(chunk) {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    length += bytes.length;
    if (!bridge) { parts.push(bytes.length>65536 ? new Blob([bytes]) : bytes); return; }
    if (!started) { send('begin',name); started = true; }
    for(let offset=0;offset<bytes.length;){
      const n=Math.min(pending.length-used,bytes.length-offset);
      pending.set(bytes.subarray(offset,offset+n),used);
      used+=n;offset+=n;
      if(used===pending.length)flush();
    }
  }
  return {
    write, get length() { return length; },
    finish() {
      if (bridge) {
        flush();
        const result = send('finish',name);
        started = false;
        return '请选择 PDF 保存位置';
      }
      const a = element('a','');
      a.download = name;
      a.href = URL.createObjectURL(new Blob(parts,{type:'application/pdf'}));
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href), 60000);
      return '已发起 PDF 下载';
    },
    cancel() { parts.length=0; if (started) bridge.writeDocument('abort',''); },
  };
}

// Compress only the selectable text stream. Keep the original JPEG bytes,
// canvas resolution and every Unicode mapping intact on both platforms.
async function textStream(bytes) {
  if(bytes.length>2048 && typeof CompressionStream==='function'){
    try{
      const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
      const packed=new Uint8Array(await new Response(stream).arrayBuffer());
      if(packed.length<bytes.length)return ['/Filter /FlateDecode',packed];
    }catch{}
  }
  return ['',bytes];
}
function pdfWriter(file) {
  const offsets = [0];
  const { write } = file;
  let layer, fontId;
  function obj(body, data) {
    const n = offsets.length;
    offsets.push(file.length);
    write(n+' 0 obj\n<< '+body+(data ? ' /Length '+data.length : '')+' >>\n');
    if (data) { write('stream\n'); write(data); write('\nendstream\n'); }
    write('endobj\n');
  }
  return {
    start(count, index) {
      layer = index;
      fontId = 3 + count*3;
      write('%PDF-1.4\n%âãÏÓ\n');
      obj('/Type /Catalog /Pages 2 0 R');
      obj('/Type /Pages /Count '+count+' /Kids ['+Array.from({length:count},(_,i)=>(3+i*3)+' 0 R').join(' ')+']');
    },
    async page(bytes, canvas) {
      const n = offsets.length;
      const dims=layer.landscape?['841.89','595.28']:['595.28','841.89'];
      obj('/Type /Page /Parent 2 0 R /MediaBox [0 0 '+dims.join(' ')+'] /Resources << /Font '+fontId+' 0 R /XObject << /I '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R');
      obj('/Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',bytes);
      obj(...await textStream(enc.encode('q '+dims.join(' 0 0 ')+' 0 0 cm /I Do Q\nBT 3 Tr\n'+layer.groups[(n-3)/3].join('\n')+'\nET')));
    },
    finish() {
      layer.fonts(obj,fontId);
      const xref = file.length;
      write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join(''));
      write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
      return file.finish();
    },
  };
}


// A page contains only the rows intersecting its measured column slices.
// The native print route keeps SVG and text available to the browser as vectors.
function sheet(plan, index) {
  const layer=element('div','markdown-body mt-paper');
  layer.lang='zh-CN';
  layer.style.cssText=plan.style+';width:'+WIDTH+'px;height:'+HEIGHT+'px;position:relative;overflow:hidden';
  for (const s of plan.pages[index]) {
    const frame=element('div','');
    frame.style.cssText='position:absolute;overflow:hidden;left:'+s.left+'px;top:'+s.top+'px;width:'+s.width+'px;height:'+s.h+'px';
    for(const row of s.visible) {
      const copy=row.node.cloneNode(true);
      Object.assign(copy.style,{position:'absolute',width:'100%',top:(row.top-s.local)+'px',left:'0'});
      frame.append(copy);
    }
    layer.append(frame);
  }
  const num=element('div','',(index+1)+' / '+plan.pages.length);
  num.style.cssText='position:absolute;right:'+plan.margin+'px;bottom:'+Math.max(4,plan.margin/2-6)+'px;font:10px/12px Arial,sans-serif;color:#555';
  layer.append(num);
  return layer;
}
async function paint(canvas,plan,i,signal,add) {
  if(plan.paint)return plan.paint(canvas,i,signal,add);
  const page=sheet(plan,i);
  page.prepend(element('style','',plan.css));
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+canvas.width+'" height="'+canvas.height+
    '" viewBox="0 0 '+WIDTH+' '+HEIGHT+'" preserveAspectRatio="none"><foreignObject width="100%" height="100%">'+
      xml.serializeToString(page)+'</foreignObject></svg>';
  const img=new Image();
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  try {await img.decode();} catch {throw Error('第 '+(i+1)+' 页渲染失败，请检查图片大小及格式');}
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx) throw Error('无法分配页面画布');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0);
}
async function save(plan,name,signal,status) {
  const canvas=element('canvas','');
  const bridge=window.AndroidBridge;
  if(bridge && !bridge.writeDocument) throw Error('请安装带 PDF 保存功能的安卓包');
  const file=fileWriter(name,bridge);
  const writer=pdfWriter(file);
  const count=plan.pages.length;
  try {
    status('准备可搜索文字层…');
    await pause();
    const index=await textLayer(plan,signal);
    signal.throwIfAborted();
    writer.start(count,index);
    canvas.width=Math.round((plan.width||WIDTH)*SCALE);canvas.height=Math.round((plan.height||HEIGHT)*SCALE);
    for(let i=0;i<count;i++) {
      status('正在生成第 '+(i+1)+' / '+count+' 页');
      await pause();signal.throwIfAborted();
      await paint(canvas,plan,i,signal,index.add);
      signal.throwIfAborted();
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.96));
      if (!blob) throw Error('无法编码第 '+(i+1)+' 页');
      const bytes=new Uint8Array(await blob.arrayBuffer());
      signal.throwIfAborted();
      await writer.page(bytes,canvas);
      index.groups[i]=null;
    }
    signal.throwIfAborted();
    return writer.finish();
  } finally {
    canvas.width=canvas.height=0;
    file.cancel();
  }
}
async function print(plan,name,signal,status) {
  const host=element('div','mt-sheets');
  const sd=host.attachShadow({mode:'open'});
  sd.append(element('style','',plan.css+'\n.mt-paper{transform-origin:0 0;transform:scale(.9993)} .leaf{width:210mm;height:296.95mm;overflow:hidden;break-after:page}.leaf:last-child{break-after:auto}'));
  const title=document.title;
  const rules=element('style','', '@media print{@page{size:A4 portrait;margin:0}body>#app,body>*:not(.mt-sheets){display:none!important}.mt-sheets{display:block!important}body,html{margin:0!important;padding:0!important}}');
  host.style.display='none';
  document.body.append(host,rules);
  try {
    for(let i=0;i<plan.pages.length;i++){
      status('准备矢量打印 '+(i+1)+' / '+plan.pages.length);
      const leaf=element('div','leaf');
      leaf.append(sheet(plan,i));sd.append(leaf);
      if(i%4===0) await pause();
      signal.throwIfAborted();
    }
    await Promise.all([...sd.querySelectorAll('img')].map(img=>img.decode()));
    signal.throwIfAborted();
    document.title=name;
    window.print();
    return '请按 A4、实际大小打印';
  } finally {
    document.title=title;
    host.remove();rules.remove();
  }
}
async function copy(file,live,status){
  const writer=fileWriter(file.name,window.AndroidBridge);
  try{
    for(let pos=0;pos<file.size;pos+=524288){
      if(!live())throw Error('已取消');
      status('正在复制 PDF · '+Math.floor(100*pos/file.size)+'%');
      const chunk=await file.slice(pos,pos+524288).arrayBuffer();
      if(!live())throw Error('已取消');
      writer.write(new Uint8Array(chunk));
    }
    return writer.finish();
  }finally{writer.cancel();}
}
window.MTPdf={copy,WIDTH,HEIGHT,SCALE,element,pause,dataUrl,paint,save,print};
})();