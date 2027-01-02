/* MarkText A4 · shared WebView and desktop. Adapted from the v1.6.9 study printer. */
(function(){
'use strict';
const {WIDTH, HEIGHT, element, pause, dataUrl}=window.MTPdf;
const key = 'marktext.print.a4.v1';
const presets = {
  original: [12,100,1.6,10,16,4,5],
  compact: [8,70,1.3,3,10,5,5.5],
  study: [7.5,48,1.2,1.5,8,4,4.5],
  dense: [6.5,35,1.15,1,6,3,3.5],
};
const sliders = [
  ['font','正文字号',6,12,.5,' pt'], ['size','图宽占版心',20,100,1,'%'],
  ['line','行距',1.1,1.8,.05,' 倍'], ['space','段间距',0,10,.5,' pt'],
  ['margin','页边距',5,22,1,' mm'], ['gap','栏间距',2,12,.5,' mm'],
  ['label','图中文字目标',3,8,.5,' pt'],
];
const toggles = [['columns','双栏排版'],['smart','智能缩放与并排'],['crop','裁剪 SVG 白边']];
const modes = {original:'原版',compact:'紧凑',study:'学习',dense:'极致',custom:'自定义'};
function settings(mode, values={}) {
  const o={mode:Object.hasOwn(modes,mode)?mode:'study'};
  sliders.forEach(([name,,lo,hi,step],i)=>{
    const n=presets[o.mode]?.[i] ?? values[name];
    o[name]=Number.isFinite(n)?Math.min(hi,Math.max(lo,Number((Math.round(n/step)*step).toFixed(2)))):presets.study[i];
  });
  for(const [name] of toggles) o[name]=o.mode==='custom'?values[name]!==false:o.mode!=='original';
  return o;
}
function load() {
  try { const v=JSON.parse(localStorage.getItem(key)); return settings(v.mode,v); }
  catch { return settings('study'); }
}
const px = mm=>Math.round(mm*WIDTH/210);


// Inspect a small white-backed raster only to find exterior whitespace.
// The full SVG stays in the document and is clipped at final print resolution.
const measuredSVG=new Map();
let svgBytes=0;
function analyse(img) {
  const key=img.src;
  if(!/^data:image\/svg/i.test(key))return {svg:false,aspect:img.naturalWidth/img.naturalHeight||1,label:0,count:0,x:0,y:0,w:1,h:1};
  if(measuredSVG.has(key))return measuredSVG.get(key);
  const info=inspectSVG(img);
  if(key.length<250000){
    while(svgBytes+key.length>2500000||measuredSVG.size>=200){
      const old=measuredSVG.keys().next().value;svgBytes-=old.length;measuredSVG.delete(old);
    }
    measuredSVG.set(key,info);svgBytes+=key.length;
  }
  return info;
}
function inspectSVG(img) {
  const box=img.getBoundingClientRect();
  let aspect=img.naturalWidth/img.naturalHeight || box.width/box.height || 1;
  let label=0, count=0;
  try {
    const src=img.src.split(',');
    if (!/^data:image\/svg/i.test(src[0])) throw Error();
    const source=/;base64/i.test(src[0])?new TextDecoder().decode(Uint8Array.from(atob(src[1]),c=>c.charCodeAt(0))):decodeURIComponent(src.slice(1).join(','));
    const svg=new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
    const vb=svg.viewBox.baseVal;
    const w=vb.width||img.naturalWidth;
    if (vb.width && vb.height && !svg.hasAttribute('width')) aspect=vb.width/vb.height;
    const sizes=[];
    for (const text of svg.querySelectorAll('text,tspan')) {
      if (!text.textContent.trim()) continue;
      count++;
      const parent=text.closest('[font-size]')||svg;
      const value=text.style.fontSize||parent.getAttribute('font-size')||'14';
      const n=(parseFloat(value)||14)*(/pt$/i.test(value)?4/3:1);
      if (n>0) sizes.push(n);
    }
    sizes.sort((a,b)=>a-b);
    label=(sizes[Math.floor(sizes.length*.12)]||0)/w;
  } catch { /* Retain the decoded dimensions. */ }
  const result={svg:/^data:image\/svg/i.test(img.src),aspect,label,count,x:0,y:0,w:1,h:1};
  if(!result.svg) return result;
  const canvas=document.createElement('canvas');
  try {
    const w=canvas.width=Math.max(1,Math.round(1024*Math.min(1,aspect)));
    const h=canvas.height=Math.max(1,Math.min(1024,Math.round(w/aspect)));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h).data;
    let x0=w,x1=0,y0=h,y1=0;
    for(let y=0,i=0;y<h;y++) for(let x=0;x<w;x++,i+=4) {
      if(data[i]>252 && data[i+1]>252 && data[i+2]>252) continue;
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
    }
    if(x1>x0 && y1>y0) {
      result.x=Math.max(0,x0-5)/w;result.y=Math.max(0,y0-5)/h;
      result.w=Math.min(w,x1+6)/w-result.x;result.h=Math.min(h,y1+6)/h-result.y;
    }
  } catch { /* If pixel access fails, keep every edge. */ }
  canvas.width=canvas.height=0;
  return result;
}

function diagram(img,info,o,width,maxHeight) {
  const {x,y,w,h}=o.crop && info.svg?info:{x:0,y:0,w:1,h:1};
  const ratio=info.aspect*w/h;
  const wrapper=element('div','study-figure');
  const size=Math.min(width,maxHeight*ratio);
  wrapper.style.cssText='width:'+size+'px;height:'+size/ratio+'px';
  Object.assign(img.style,{position:'absolute',top:(-100*y/h)+'%',left:(-100*x/w)+'%',
    width:100/w+'%',height:100/h+'%',maxWidth:'none',maxHeight:'none',margin:'0',objectFit:'fill'});
  wrapper.append(img);
  return wrapper;
}



const css=MTMD.exportStyles+[
  '*{box-sizing:border-box;-webkit-text-size-adjust:none;text-size-adjust:none}',
  '.markdown-body.mt-paper{max-width:none;padding:0;margin:0;background:white;color:#151515;font:var(--pt)/var(--line) "Segoe UI","Microsoft YaHei","Noto Sans CJK SC",sans-serif;overflow-wrap:anywhere;word-break:normal;letter-spacing:normal;text-align:left}',
  '.mt-row{display:flow-root;padding-bottom:var(--space)}.mt-row>*:first-child{margin-top:0}.mt-row>*:last-child{margin-bottom:0}',
  '.mt-paper .mt-row p,.mt-paper .md-list,.mt-paper .md-quote,.mt-paper .md-code-wrap,.mt-paper .md-math-block,.mt-paper table,.mt-paper .md-hr{margin:0}',
  '.mt-paper .md-h{margin:0;padding:var(--before) 0 .14em;font-size:1.13em;line-height:1.28;color:#111}.mt-paper .md-h1{font-size:1.48em}.mt-paper .md-h2{font-size:1.28em;border-color:#aaa}',
  '.mt-paper .md-li{margin:0;gap:.3em;padding-left:min(45%,calc(var(--depth,0)*1.4em))}.mt-paper .md-li-text{min-width:0}.mt-paper .md-li-marker{min-width:1.3em;color:#333}',
  '.mt-paper .md-quote{border-left:2px solid #aaa;padding:0 .7em;color:#444}.mt-paper code.md-inline-code{font: .95em Consolas,monospace;padding:0 .15em}',
  '.mt-paper pre,.mt-paper .md-code{font:var(--code)/var(--line) Consolas,"Courier New",monospace;white-space:pre-wrap;overflow-wrap:anywhere;overflow:visible;tab-size:2}',
  '.mt-paper .md-code-wrap{background:#f5f6f7;border-radius:3px;overflow:visible}.mt-paper .md-code-head{font-size:.9em;line-height:1.25;color:#555;padding:.25em .6em 0}.mt-paper .md-pre{padding:.25em .6em .4em;overflow:visible}.tok-comment{color:#525961}.tok-string{color:#236734}',
  '.mt-paper table{font-size:.96em;line-height:var(--line);overflow-wrap:anywhere}.mt-paper th,.mt-paper td{padding:var(--cell);border:1px solid #aeb4b8}.mt-paper th{background:#f2f4f5}',
  '.mt-paper .md-math-block{font-size:1.18em;padding:.16em 0;overflow:visible;line-height:1.4;color:#111}.mt-paper .math-block-inner{padding:0 2px}.mt-paper .math-inline{display:inline-block;vertical-align:middle;line-height:1.22}',
  '.mt-paper .md-citation{display:inline-flex;gap:.3em;align-items:center;font-size:.93em;color:#345}.mt-paper .md-citation-icon{width:1em;height:1em}',
  '.mt-paper .mt-absent{color:#9a5011;background:#fff4df;overflow-wrap:anywhere}.mt-paper .md-image-wrap{max-width:100%;vertical-align:middle}.mt-paper img{max-width:100%;max-height:680px;object-fit:contain}.mt-paper .md-svg-caption{font-size:.83em;padding:.25em 0;color:#555}',
  '.study-figures{display:flex;align-items:center;justify-content:center;gap:8px}.study-figure{flex:none;position:relative;overflow:hidden}.art{flex:none;text-align:center}.art small{display:block;font-size:.86em;color:#555}',
  '.mt-paper .md-html p+p{margin-top:var(--space)}.mt-paper .md-html details{display:block}.mt-paper .md-html :is(h1,h2,h3,h4,h5,h6){margin:.2em 0}',
  '.mt-paper .orig .md-h1{font-size:2em}.mt-paper .orig .md-h2{font-size:1.55em}.mt-paper .orig .md-h3{font-size:1.28em}.mt-paper .orig .md-math-block{font-size:22px;padding:6px 0}.mt-paper .orig .md-li{margin:.28em 0}.mt-paper .orig .md-code-head{font-size:12px;padding:7px 16px 5px}.mt-paper .orig .md-pre{padding:6px 16px 16px}.mt-paper .orig .study-figure{outline:1px solid #eee}',
  '.study-proof-title{font:600 16px/1.4 sans-serif;display:flex;justify-content:space-between;align-items:center;height:55px}.study-rule{font:12px sans-serif;text-align:center;width:50mm;border-bottom:1px solid;padding:5px}',
  '.study-proof{border-top:1px solid #999;padding-top:8px}.study-proof>strong{font:600 13px/1.4 sans-serif}.study-samples{display:flex;justify-content:space-between;align-items:center;margin-top:8px}.study-samples pre{margin:.35em 0;background:#f5f5f5}.study-samples h3{font-size:1.15em;margin:0}.study-samples p{margin:.3em 0}'
].join('\n');

function typeStyle(o) {
  const orig=o.mode==='original';
  return '--pt:'+o.font+'pt;--line:'+o.line+';--space:'+(orig?'1.05em':o.space+'pt')+
    ';--before:'+(orig?'.55em':'.24em')+';--code:'+(orig?'14px':o.font+'pt')+';--cell:'+(orig?'8px 14px':'1px .38em');
}
function geometry(o) {
  const margin=px(o.margin),gap=px(o.gap),full=WIDTH-2*margin;
  return {margin,gap,full,col:o.columns?(full-gap)/2:full,bottom:HEIGHT-margin-4};
}
function attach(node) {
  const host=element('div','mt-measure');
  host.setAttribute('aria-hidden','true');
  host.style.cssText='position:fixed;top:0;left:-10000px;visibility:hidden;pointer-events:none;contain:layout style';
  const sd=host.attachShadow({mode:'open'});
  sd.append(element('style','',css),node);document.body.append(host);
  return host;
}
function chunks(base,meta,o,full,col) {
  const items=[];
  let group=null;
  function add(node,wide=false) {
    group=null;
    const row=element('div','mt-row'+(o.mode==='original'?' orig':''));
    row.append(node);
    items.push({node:row,wide:o.columns && wide,heading:node.matches('h1,h2,h3,h4,h5,h6')});
  }
  function art(img,caption) {
    const info=meta.get(img), ratio=info.aspect*(o.crop?info.w/info.h:1);
    const min=info.label ? o.label*4/3*(o.crop?info.w:1)/info.label:0;
    const target=full*o.size/100;
    const simple=info.svg && info.count<4 && ratio<2.3;
    const ideal=o.smart?Math.max(min,target*(simple ? .72 : 1),info.count>12 ? full*.7 : 0):target;
    const tallPhoto=o.smart && !info.svg && ratio<.85;
    const cap=(HEIGHT-2*px(o.margin))*(o.mode==='original' ? .91 : tallPhoto ? .30 : .78);
    let width=Math.min(full,ideal,ratio*cap);
    if(o.smart && min<=col && o.size<=50 && width<col*1.12) width=Math.min(col,width);
    if((o.mode==='original'||o.smart) && !info.svg) width=Math.min(width,img.naturalWidth || width);
    const fig=element('div','art');
    fig.style.width=width+'px';
    fig.append(diagram(img.cloneNode(),info,o,width,cap));
    if(caption) fig.append(element('small','',caption));
    const height=width/ratio;
    if(o.smart && group && Math.max(height/group.height,group.height/height)<2.6 && group.width+width+8<=full && group.line.childElementCount<4) {
      group.line.append(fig);group.width+=width+8;
      items.at(-1).wide=o.columns && group.width>col;
    } else {
      const line=element('div','study-figures');
      line.append(fig);add(line,width>col);
      group={width,height,line};
    }
  }
  for(const n of base.children) {
    const imgs=[...n.querySelectorAll('img')];
    if(n.matches('.md-svg-figure') && imgs.length===1) {
      const title=n.querySelector('.md-svg-title')?.textContent;
      art(imgs[0],title==='SVG 图示' && o.mode!=='original'?'':title);
    } else if(imgs.length && !n.textContent.trim() && !n.querySelector('table,.math-inline,.md-li')) {
      for(const img of imgs) art(img,'');
    } else {
      const copy=n.cloneNode(true);
      for(const img of copy.querySelectorAll('img')) {
        img.style.width=full*o.size/100+'px';img.style.height='auto';
      }
      const cells=n.querySelector('tr')?.cells.length||0;
      add(copy,cells>=5 || (cells>=3 && n.querySelector('tr').textContent.length*o.font>col));
    }
  }
  return items;
}
// Use the centres of text lines to find actual break opportunities. Keep a
// whole row, heading with its first line, or graphic together whenever possible.
function bands(section,capacity) {
  const origin=section.getBoundingClientRect().top, spans=[], range=document.createRange();
  function keep(rect,part=1) {
    if(rect.width && rect.height) {
      const mid=rect.top-origin+rect.height/2,d=rect.height*part/2;
      spans.push([mid-d,mid+d]);
    }
  }
  function visit(n) {
    if(n.nodeType===3) {
      if(!n.data.trim()) return;
      range.selectNodeContents(n);
      for(const rect of range.getClientRects()) keep(rect,.62);
    } else if(n.nodeType===1) {
      if(n.matches('img,.study-figures,.md-math-block,.math-inline,tr,hr,.md-h,.md-code-head,summary')) {
        const r=n.getBoundingClientRect();
        if(r.height<capacity-1) {keep(r);return;}
      }
      for(const child of n.childNodes) visit(child);
    }
  }
  visit(section);
  spans.sort((a,b)=>a[0]-b[0]);
  const blocks=[];
  for(const span of spans) {
    const prev=blocks.at(-1);
    if(prev && span[0]<prev[1]-.15) prev[1]=Math.max(prev[1],span[1]);
    else blocks.push(span);
  }
  for(const head of [...section.querySelectorAll('.md-h,.md-code-head,thead')].reverse()) {
    const r=head.getBoundingClientRect(),start=r.top-origin;
    let i=0,hi=blocks.length;
    while(i<hi){const mid=(i+hi)>>>1;if(blocks[mid][1]<=start+.1)i=mid+1;else hi=mid;}
    if(i===blocks.length)continue;
    let j=i+1;
    while(j<blocks.length && blocks[j][0]<r.bottom-origin-.1) j++;
    if(j<blocks.length && blocks[j][1]-blocks[i][0]<capacity-1) {
      blocks[i][1]=blocks[j][1];blocks.splice(i+1,j-i);
    }
  }
  return blocks;
}
function arrange(root,o) {
  const {margin,gap,full,col,bottom}=geometry(o);
  const pages=[[]],slices=[];
  const origin=root.getBoundingClientRect().top;
  let top=margin;
  function next(){if(pages.at(-1).length) pages.push([]);top=margin;}
  for(const section of root.children) {
    const wide=section.classList.contains('wide'),rect=section.getBoundingClientRect();
    const rows=Array.from(section.children,node=>{
      const box=node.getBoundingClientRect();
      return {node,top:box.top-rect.top,end:box.bottom-rect.top};
    });
    const spans=bands(section,bottom-margin);
    const total=rect.height;
    let index=0,rowIndex=0,y=0;
    function cut(limit) {
      const end=Math.min(total,y+limit);
      let i=index;
      while(i<spans.length && spans[i][1]<=end) i++;
      if(i===spans.length) return total;
      if(i===index) return y;
      const prev=spans[i-1][1],after=spans[i][0];
      return Math.min(end,prev+Math.min(5,(after-prev)/2));
    }
    function place(end,x) {
      while(rowIndex<rows.length && rows[rowIndex].end<=y)rowIndex++;
      const visible=[];
      for(let i=rowIndex;i<rows.length && rows[i].top<end;i++) visible.push(rows[i]);
      const s={page:pages.length-1,y:rect.top-origin+y,local:y,h:Math.min(end-y,bottom-top),top,left:x,width:wide?full:col,visible};
      pages.at(-1).push(s);slices.push(s);
      while(index<spans.length && spans[index][1]<=end+.001) index++;
      y=end;return s.h;
    }
    while(y<total-.001) {
      const capacity=bottom-top;
      if(capacity<8) {next();continue;}
      let end=cut(capacity);
      if(end<=y+.001) {
        if(top>margin) {next();continue;}
        // A large intentional gap (e.g. blank lines inside a code fence)
        // must not turn the next fragment into a half line.
        const start=spans[index]?.[0]||y;
        if(start>y+2){y=start-1;continue;}
        throw Error('存在超出纸张高度的内容，请减小字号或页边距');
      }
      if(!wide && total-y<=2*capacity && spans.length-index>=2) {
        // The closest safe boundary may be *after* the centre (a tall
        // figure straddling the midpoint). Compare both sides of the gap.
        const mid=(total+y)/2;
        let best=Math.abs(end-mid);
        for(let i=index+1;i<spans.length;i++) {
          const split=(spans[i-1][1]+spans[i][0])/2;
          if(split-y>capacity)break;
          if(total-split<=capacity && Math.abs(split-mid)<best) {
            best=Math.abs(split-mid);end=split;
          }
        }
      }
      let used=place(end,margin);
      if(!wide && y<total-.001) {
        end=cut(capacity);
        if(end>y+.01) used=Math.max(used,place(end,margin+col+gap));
      }
      top+=used;
      if(y<total-.001) next();
    }
  }
  return {pages,slices,margin};
}
function fit(root) {
  // Separate layout reads from writes to avoid reflow after every formula.
  const shrink=[];
  for(const n of root.querySelectorAll('.math-block-inner,.math-inline,table')) {
    let parent=n.parentElement;
    while(parent!==root && getComputedStyle(parent).display==='inline')parent=parent.parentElement;
    const available=parent.clientWidth;
    const needed=Math.max(n.scrollWidth,n.getBoundingClientRect().width);
    if(available && needed>available+.1)shrink.push({n,available,font:parseFloat(getComputedStyle(n).fontSize)*Math.max(1,available-6)/(needed+12)});
  }
  for(const item of shrink)item.n.style.fontSize=item.font+'px';
  for(const item of shrink)item.width=item.n.getBoundingClientRect().width;
  for(const {n,width,available} of shrink)if(width>available)n.style.zoom=String(Math.max(1,available-4)/(width+6));
}
function layout(base,meta,o) {
  const {full,col}=geometry(o);
  const root=element('div','markdown-body mt-paper');
  const style=typeStyle(o);
  root.lang='zh-CN';root.style.cssText=style+';width:'+full+'px';
  const items=chunks(base,meta,o,full,col);
  if(!items.length)throw Error('文档没有可打印内容');
  const host=attach(root);
  try {
    for(const item of items) {
      if(item.node.querySelector('.math-block-inner,.math-inline,table'))root.append(item.node);
    }
    for(const item of items) {
      if(o.columns && [...item.node.querySelectorAll('.math-block-inner,.math-inline,table')].some(n=>
        n.matches('table') ? n.scrollWidth>full+1 : n.getBoundingClientRect().width>col-1)) item.wide=true;
    }
    for(let i=items.length-2;i>=0;i--) if(items[i].heading)items[i].wide=items[i+1].wide;
    root.replaceChildren();
    let last,section;
    for(const item of items) {
      const wide=item.wide || !o.columns;
      if(!section || last!==wide) {
        section=element('div',wide?'wide':'column');last=wide;
        section.style.width=(wide?full:col)+'px';root.append(section);
      }
      section.append(item.node);
    }
    fit(root);
    return {root,host,style,css,o,...arrange(root,o)};
  } catch(e){host.remove();throw e;}
}
function calibration(base,metadata,o) {
  const root=element('div','markdown-body mt-paper');
  const {margin,full,bottom}=geometry(o);
  root.dataset.theme='light';
  const style=typeStyle(o);root.style.cssText=style+';width:'+full+'px';
  root.setAttribute('aria-hidden','true');
  let body,best=-1;
  for(const p of base.querySelectorAll('p,.md-quote,.md-li-text')){
    if(p.querySelector('img,.math-inline'))continue;
    const text=p.textContent,score=(/[一-龥]/.test(text)?1000000:0)+text.length;
    if(score>best){body=p;best=score;}
  }
  const sample=body?.textContent.trim().slice(0,105) || base.textContent.trim().slice(0,80);
  const math=base.querySelector('.md-math-block' ) || base.querySelector('.math-inline');
  const code=base.querySelector('pre code,pre');
  const table=base.querySelector('table');
  const art=[...metadata].sort((a,b)=>b[1].count-a[1].count)[0];
  const head=element('div','study-proof-title','A4 试打印　/　请按实际大小 100% 打印');
  head.append(element('div','study-rule','校准线 50 mm'));
  root.append(head);
  const height=Math.floor((bottom-margin-68)/3);
  for(const k of [-1,0,1]) {
    const font=Math.min(11.5,Math.max(6.5,o.font))+k*.5;
    const size=Math.min(100,Math.max(20,o.size+k*12));
    const row=element('div','study-proof');
    row.style.cssText=typeStyle({...o,mode:'custom',font})+';height:'+height+'px';
    const label=element('strong','', ['A  紧凑','B  标准','C  宽松'][k+1]+'　'+font+' pt');
    const text=element('div','markdown');
    text.style.width=art?'48%':'100%';
    text.append(element('h3','',(base.querySelector('.md-h')?.textContent||'正文样张').slice(0,24)),element('p','',sample));
    if(math) text.append(math.cloneNode(true));
    if(code) {
      const pre=element('pre','',code.textContent.split('\n').slice(0,2).map(s=>s.slice(0,42)).join('\n'));
      text.append(pre);
    }
    if(table) {
      const copy=table.cloneNode(false);
      for(const tr of [...table.rows].slice(0,3)) {
        const r=copy.insertRow();
        for(const c of [...tr.cells].slice(0,4)) r.append(element(c.localName,'',c.textContent.slice(0,9)));
      }
      text.append(copy);
    }
    const grid=element('div','study-samples');
    grid.append(text);
    if(art) {
      const [img,info]=art;
      const maxWidth=full*.61;
      const maxHeight=height-48;
      const ratio=info.aspect*(o.crop?info.w/info.h:1);
      const target=Math.min(full*o.size/100,maxWidth/1.23,maxHeight*ratio/1.23);
      const width=target*(1+k*.23);
      const fig=diagram(img.cloneNode(),info,o,width,maxHeight);
      text.style.width=Math.min(full*.48,full-width-14)+'px';
      grid.append(fig);
      label.append('　图宽 '+(parseFloat(fig.style.width)*210/WIDTH).toFixed(1)+' mm（版心 '+Math.round(width/full*100)+'%）');
    } else label.append('　建议图宽 '+size+'%');
    label.append('　行距 '+o.line+' 倍　段距 '+o.space+' pt');row.append(label,grid);root.append(row);
  }
  const host=attach(root);
  try {
    fit(root);
    for(const block of root.querySelectorAll('.study-samples .markdown')) {
      for(const length of [64,36,18]) {
        if(block.scrollHeight<=height-50) break;
        block.querySelector('p').textContent=sample.slice(0,length);
        const table=block.querySelector('table');
        if(table?.rows.length>1)table.deleteRow(-1);
        const pre=block.querySelector('pre');
        if(pre)pre.textContent=pre.textContent.slice(0,24);
      }
      if(block.scrollHeight>height-50) {
        const extra=block.querySelectorAll('table,pre,.md-math-block,.math-inline');
        const factor=Math.min(1,(height-50)/block.scrollHeight);
        for(const n of extra)n.style.zoom=String(factor*.8);
      }
      if(block.scrollHeight>height-44) throw Error('对照样本过高，请减小页边距或字号');
    }
    const slice={page:0,y:0,local:0,h:bottom-margin,top:margin,left:margin,width:full,visible:[]};
    for(const node of root.children) slice.visible.push({node,top:node.getBoundingClientRect().top-root.getBoundingClientRect().top});
    return {root,o,host,style,css,margin,pages:[[slice]],slices:[slice]};
  } catch(e) {host.remove();throw e;}
}



// File inputs expose no parent directory. Match only explicitly chosen files,
// keyed by document and relative path. Never resolve a path against /api.
const nameOf=path=>{
  try {path=decodeURIComponent(path);}catch{}
  return path.replace(/\\/g,'/').split(/[?#]/)[0].split('/').pop();
};
const local=path=>!/^data:|^https?:\/\//i.test(path);
async function remote(url,signal) {
  const image=new Image();
  image.crossOrigin='anonymous';image.referrerPolicy='no-referrer';
  const stop=()=>image.removeAttribute('src');
  const timer=setTimeout(stop,12000);
  signal.addEventListener('abort',stop);
  try {
    image.src=url;await image.decode();
    const cvs=document.createElement('canvas');
    const scale=Math.min(1,4000/Math.max(image.naturalWidth,image.naturalHeight));
    cvs.width=Math.round(image.naturalWidth*scale);cvs.height=Math.round(image.naturalHeight*scale);
    try {
      cvs.getContext('2d').drawImage(image,0,0,cvs.width,cvs.height);
      return cvs.toDataURL();
    } finally {cvs.width=cvs.height=0;}
  } finally {clearTimeout(timer);signal.removeEventListener('abort',stop);}
}
async function snapshot(id,markdown,signal,status,parsed) {
  const stored=await MTFiles.media(id);
  const template=document.createElement('template');
  const blocks=parsed||MTMD.parseMarkdown(markdown);
  const base=element('div',''),meta=new Map(),missing=new Set();
  for(let i=0;i<blocks.length;i+=150) {
    signal.throwIfAborted();
    template.innerHTML=MTMD.renderBlocks(blocks.slice(i,i+150),{readOnly:true});
    for(const node of template.content.querySelectorAll('button.task-box'))node.replaceWith(element('span','md-li-marker',node.classList.contains('is-checked')?'☑':'☐'));
    template.content.querySelectorAll('button,.empty-hint').forEach(n=>n.remove());
    template.content.querySelectorAll('details').forEach(n=>n.open=true);
    template.content.querySelectorAll('[id],a').forEach(n=>{n.removeAttribute('id');n.removeAttribute('href');});
    for(const img of template.content.querySelectorAll('img')) {
      img.dataset.ref=img.getAttribute('src')||'';
      img.removeAttribute('src');img.removeAttribute('loading');
    }
    base.append(template.content);
    if(i)await pause();
  }
  const images=[...base.querySelectorAll('img')];
  const cache=new Map();
  for(let i=0;i<images.length;i++){
    if(i%6===0){status('检查图片 '+(i+1)+' / '+images.length);await pause();}
    signal.throwIfAborted();
    const img=images[i],path=img.dataset.ref;
    delete img.dataset.ref;
    try {
      let src=stored.get(path)||cache.get(path);
      if(!src && !local(path)) src=/^data:/i.test(path)?path:await remote(path,signal);
      if(!src)throw Error();
      img.src=src;await img.decode();
      meta.set(img,analyse(img));cache.set(path,src);
    } catch {
      signal.throwIfAborted();
      missing.add(path);
      img.replaceWith(element('span','mt-absent','〔待补图片 · '+(nameOf(path)||img.alt||'图片').slice(0,80)+'〕'));
    }
  }
  return {base,meta,missing};
}

let active=null;
function menu(button,action,pdf=false) {
  if(active)return;
  const d=element('dialog','mt-export');
  d.setAttribute('aria-label','导出当前文档');
  d.innerHTML='<strong>导出当前文档</strong>'+
    '<button value="print-pdf">PDF 打印排版<small>.pdf</small></button>'+
    '<button value="save-as">Markdown<small>.md</small></button>'+
    '<button value="save-portable">含图 Markdown<small>.md</small></button>'+
    '<button value="export-html">HTML<small>.html</small></button>';
  if(pdf){
    d.querySelector('[value="save-portable"]').remove();
    d.querySelector('[value="save-as"]').firstChild.data='提取文字为 Markdown';
    d.querySelector('[value="export-html"]').firstChild.data='提取文字为 HTML';
    const original=element('button','','保存 PDF 原件');
    original.value='original-pdf';original.append(element('small','','.pdf'));
    d.querySelector('strong').after(original);
  }
  document.body.append(d);
  const rect=button.getBoundingClientRect();
  function close(){
    window.removeEventListener('resize',close);active=null;d.close();d.remove();
    button.setAttribute('aria-expanded','false');
  }
  active=close;button.setAttribute('aria-expanded','true');
  d.oncancel=e=>{e.preventDefault();close();};
  d.onclick=e=>{
    e.stopPropagation();
    const b=e.target.closest('button');
    if(b){close();action(b.value);}
    else if(e.target===d)close();
  };
  d.onkeydown=e=>{
    if(['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();const buttons=[...d.querySelectorAll('button')];
      buttons[(buttons.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus();
    }
  };
  d.showModal();
  d.style.left=Math.max(6,Math.min(innerWidth-6,rect.right)-d.offsetWidth)+'px';
  d.style.top=Math.max(4,Math.min(innerHeight-d.offsetHeight-6,rect.bottom+4))+'px';
  window.addEventListener('resize',close);
}


const controls=sliders.map(([name,label,min,max,step,unit])=>{
  const attrs=' name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" aria-label="'+label+'"';
  return '<div class="mt-field"><label for="mt-'+name+'">'+label+'</label><input type="range" id="mt-'+name+'"'+attrs+'><input type="number" inputmode="decimal"'+attrs+'><span>'+unit+'</span></div>';
}).join('')+toggles.map(([name,label])=>'<label class="mt-toggle">'+label+'<input type="checkbox" name="'+name+'"></label>').join('');
const markup=
  '<header><strong>PDF 打印排版</strong><small>A4 纵向</small><span></span><button data-do="close" aria-label="关闭">×</button></header>'+
  '<div class="mt-work"><section class="mt-preview"><div class="mt-view"><canvas aria-label="打印预览"></canvas></div>'+
  '<div class="mt-nav"><button data-do="prev" aria-label="上一页">‹</button><input type="number" min="1" aria-label="页码" value="1"><span>/ —</span><button data-do="next" aria-label="下一页">›</button><button data-do="zoom">放大</button></div></section>'+
  '<section class="mt-options"><div class="mt-modes">'+Object.entries(modes).map(([id,label])=>'<button data-mode="'+id+'">'+label+'</button>').join('')+'</div>'+
  '<div class="mt-count" aria-live="polite"></div>'+
  '<div class="mt-files" hidden><p></p><button data-do="attach">选择图片或 ZIP</button><input type="file" multiple accept="image/*,.zip,application/zip" hidden></div>'+
  '<div class="mt-tuning">'+controls+'</div><p class="mt-hint"></p>'+
  '<button data-do="native">矢量打印 / 另存为 PDF</button><button data-do="system">打开原有系统打印</button></section></div>'+
  '<footer><span role="status"></span><button data-do="save">保存为默认设置</button><button data-do="trial">试打印一页</button><button data-do="export">导出 PDF</button></footer>';


// Preserve each PDF page as a unit, including diagrams, tables and scans.
// The preview and writer use the same tile positions and PDF.js transforms.
const sheetPresets={original:[1,1,0,0],compact:[2,1,6,4],study:[2,2,6,4],dense:[3,3,5,3]};
const sheetLabels={original:'单页',compact:'2 合 1',study:'4 合 1',dense:'9 合 1',custom:'自定义'};
const sheetFields=[['cols','横向页数',1,4,1,' 页'],['rows','纵向页数',1,4,1,' 页'],['margin','页边距',0,22,1,' mm'],['gap','间距',0,12,1,' mm']];
function paperSettings(mode,values={}){
  const o={mode:Object.hasOwn(sheetLabels,mode)?mode:'study'};
  sheetFields.forEach(([name,,lo,hi],i)=>{
    const v=sheetPresets[o.mode]?.[i]??values[name]??sheetPresets.study[i];
    o[name]=Math.min(hi,Math.max(lo,Math.round(Number(v)||0)));
  });
  return o;
}
function paperPlan(pdf,o,only){
  const landscape=o.cols>o.rows;
  const width=landscape?HEIGHT:WIDTH,height=landscape?WIDTH:HEIGHT;
  const margin=px(o.margin),gap=px(o.gap),per=o.cols*o.rows;
  const w=(width-2*margin-(o.cols-1)*gap)/o.cols;
  const h=(height-2*margin-(o.rows-1)*gap)/o.rows;
  const pages=Array.from({length:only==null?Math.ceil(pdf.numPages/per):1},(_,i)=>only??i);
  async function paint(canvas,index,signal,add){
    const ctx=canvas.getContext('2d',{alpha:false});
    const density=canvas.width/width;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    for(let k=0;k<per;k++){
      signal.throwIfAborted();
      const n=pages[index]*per+k+1;
      if(n>pdf.numPages)break;
      const source=await pdf.getPage(n);
      signal.throwIfAborted();
      const vp=source.getViewport({scale:1});
      const scale=Math.min(w/vp.width,h/vp.height);
      const view=source.getViewport({scale});
      const x=margin+(k%o.cols)*(w+gap)+(w-view.width)/2;
      const y=margin+Math.floor(k/o.cols)*(h+gap)+(h-view.height)/2;
      const tile=element('canvas','');
      tile.width=Math.max(1,Math.round(view.width*density));tile.height=Math.max(1,Math.round(view.height*density));
      try{
        const task=source.render({canvasContext:tile.getContext('2d',{alpha:false}),viewport:view,transform:[density,0,0,density,0,0]});
        const cancel=()=>task.cancel();
        if(signal.aborted)cancel();
        signal.addEventListener('abort',cancel,{once:true});
        try{await task.promise;}finally{signal.removeEventListener('abort',cancel);}
        signal.throwIfAborted();
        ctx.drawImage(tile,x*density,y*density,view.width*density,view.height*density);
        if(add){
          const words=await source.getTextContent();
          for(const t of words.items){
            if(!t.str)continue;
            const m=pdfjsLib.Util.transform(view.transform,t.transform);
            const ht=Math.hypot(m[2],m[3]);
            add(t.str,{left:x+m[4],top:y+m[5]-ht*.83,width:t.width*scale,height:ht},index);
          }
        }
      }finally{tile.width=tile.height=0;source.cleanup();}
    }
  }
  return {pages,width,height,landscape,paint};
}
function pdfPrint(pdf,filename,start){
  let saved;
  try{saved=JSON.parse(localStorage.getItem('mt-pdf-layout'));}catch{}
  const defaults=paperSettings(saved?.mode,saved);
  return open(null,filename.replace(/\.pdf$/i,'')+'-打印',null,null,null,defaults,async value=>{
    localStorage.setItem('mt-pdf-layout',JSON.stringify(value));return true;
  },null,{pdf,start});
}

async function open(id,name,markdown,system,onpictures,defaults,saveDefaults,parsed,source) {
  if(active)return;
  const d=element('dialog','mt-print');d.setAttribute('aria-label','PDF 打印排版');
  d.innerHTML=markup;document.body.append(d);
  const $=sel=>d.querySelector(sel),act=k=>$('[data-do="'+k+'"]');
  const nav=$('.mt-nav input'),view=$('.mt-view'),count=$('.mt-count'),files=$('.mt-files input');
  const status=s=>{$('[role=status]').textContent=s;};
  const controller=new AbortController(),{signal}=controller;
  let o=defaults?settings(defaults.mode,defaults):load(),page=0,plan,original,base,meta,missing,job,timer,generation=0;
  const mobile=!!window.AndroidBridge;
  let previewJob;
  const options=source?paperSettings:settings;
  if(source){
    o=options(defaults.mode,defaults);
    page=Math.floor((source.start-1)/(o.cols*o.rows));
    for(const b of d.querySelectorAll('[data-mode]'))b.textContent=sheetLabels[b.dataset.mode];
    $('.mt-tuning').innerHTML=sheetFields.map(([name,label,min,max,step,unit])=>{
      const attrs=' name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" aria-label="'+label+'"';
      return '<div class="mt-field"><label for="mt-sheet-'+name+'">'+label+'</label><input id="mt-sheet-'+name+'" type="range"'+attrs+'><input type="number"'+attrs+'><span>'+unit+'</span></div>';
    }).join('');
  }
  $('header span').textContent=name+'.pdf';
  window.__mtPdfResult=msg=>{if(!signal.aborted)status(msg);};
  function update(skip){
    for(const b of d.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===o.mode));
    const fixed=o.mode==='original';
    $('.mt-tuning').hidden=fixed;
    act('system').hidden=mobile||!fixed;act('native').hidden=mobile;
    $('.mt-hint').textContent=fixed?'按原版字号与段距预览 A4 单栏。原有系统打印会使用浏览器自身的纸张和边距设置。':
      '图宽按整页版心计算。智能缩放会为小字放大图示，宽图可跨栏。试印时请按 100% 实际大小打印。';
    if(source){
      act('system').hidden=act('native').hidden=true;
      $('header small').textContent=o.cols>o.rows?'A4 横向':'A4 纵向';
      $('.mt-hint').textContent='每张纸放 '+(o.cols*o.rows)+' 页，按原顺序排列。试打印仅生成当前预览这一张。修改正文字号可返回阅读页，点铅笔创建文字副本。';
    }
    for(const field of d.querySelectorAll('input[name]')) {
      if(field===skip)continue;
      const k=field.name;
      if(field.type==='checkbox') field.checked=o[k];else field.value=o[k];
      field.disabled=!source&&(k==='gap'&&!o.columns||k==='label'&&!o.smart);
    }
  }
  function busy(wait) {
    const stop=wait||!plan||!!job;
    for(const k of ['trial','export','native','system'])act(k).disabled=stop||!!missing?.size;
    act('zoom').disabled=stop;
    act('save').disabled=!!job;
    nav.disabled=stop;act('prev').disabled=stop||!page;act('next').disabled=stop||page+1>=plan.pages.length;
  }
  function resize(){
    const WIDTH=plan?.width||MTPdf.WIDTH,HEIGHT=plan?.height||MTPdf.HEIGHT;
    const scale=view.classList.contains('zoom')?Math.max(1.45,view.clientWidth/WIDTH):Math.min((view.clientWidth-24)/WIDTH,(view.clientHeight-24)/HEIGHT);
    $('canvas').style.width=Math.max(1,WIDTH*scale)+'px';
  }
  const observer=new ResizeObserver(resize);
  observer.observe(view);
  function clearPlans(){
    plan?.host?.remove();original?.host?.remove();plan=original=null;
  }
  function close(){
    if(job){job.abort();status('正在取消…');return;}
    clearTimeout(timer);previewJob?.abort();controller.abort();observer.disconnect();generation++;
    clearPlans();$('canvas').width=$('canvas').height=0;d.close();d.remove();active=null;delete window.__mtPdfResult;
  }
  active=close;
  function error(e){if(!signal.aborted)status('生成失败 · '+(e?.message||'请检查文档与存储空间'));}
  async function preview(n,flow) {
    if(!original||signal.aborted||job||n!==generation)return;
    try{
      if(flow) {
        if(plan && plan!==original)plan.host?.remove();
        plan=null;
        plan=source?paperPlan(source.pdf,o):o.mode==='original'?original:layout(base,meta,o);
      }
      const total=plan.pages.length,orig=original.pages.length,diff=100*(1-total/orig);
      page=Math.max(0,Math.min(total-1,page));nav.value=page+1;nav.max=total;$('.mt-nav span').textContent='/ '+total;
      count.textContent='原版 '+orig+' 页 → 当前 '+total+' 页';
      count.append(element('strong','',(diff>=0?'节省 ':'增加 ')+Math.abs(diff).toFixed(1)+'%'));
      const canvas=element('canvas','');
      const scale=source?Math.min(2,Math.max(1,devicePixelRatio)):MTPdf.SCALE;
      canvas.width=Math.round((plan.width||WIDTH)*scale);canvas.height=Math.round((plan.height||HEIGHT)*scale);
      canvas.setAttribute('aria-label','打印预览');
      previewJob=new AbortController();
      await MTPdf.paint(canvas,plan,page,previewJob.signal);
      if(n!==generation||signal.aborted){canvas.width=canvas.height=0;return;}
      const old=$('canvas');old.replaceWith(canvas);old.width=old.height=0;resize();view.scrollTo(0,0);
      busy(false);status(missing.size?'缺图预览 · 补齐后可导出':'');
    }catch(e){if(n===generation)error(e);}
  }
  function queue(flow=true,delay=160){
    if(!original || job)return;
    previewJob?.abort();
    const n=++generation;
    clearTimeout(timer);busy(true);status('正在排版…');
    timer=setTimeout(()=>preview(n,flow),delay);
  }
  async function prepare(){
    if(source){busy(true);missing=new Set();original=paperPlan(source.pdf,paperSettings('original'));return preview(++generation,true);}
    clearTimeout(timer);generation++;clearPlans();busy(true);
    $('.mt-files').hidden=true;
    try{
      status('准备全文…');await pause();
      ({base,meta,missing}=await snapshot(id,markdown,signal,status,parsed));
      signal.throwIfAborted();
      if(missing.size) {
        $('.mt-files p').textContent='有 '+missing.size+' 个图片来源未能读取。请补选原图后导出，图片会随文档保存在本机。'+[...missing].map(p=>nameOf(p).slice(0,72)).join('、');
        $('.mt-files').hidden=false;
      }
      await document.fonts.ready;signal.throwIfAborted();
      original=layout(base,meta,settings('original'));
      await pause();signal.throwIfAborted();
      await preview(++generation,true);
    }catch(e){error(e);}
  }
  async function save(kind){
    if(job||!plan||act('export').disabled)return;
    job=new AbortController();
    const trial=kind==='trial';
    let out;
    $('.mt-work').inert=true;busy(true);act('close').textContent='取消';act('close').setAttribute('aria-label','取消导出');
    try{
      out=trial?(source?paperPlan(source.pdf,o,page):calibration(base,meta,o)):plan;
      const result=kind==='native'?await MTPdf.print(out,name,job.signal,status):
        await MTPdf.save(out,name+(trial?'-试打印':'')+'.pdf',job.signal,status);
      status(trial&&!mobile?'试印页已生成，请按 100% 打印':result);
    }catch(e){if(job.signal.aborted)status('已取消导出');else error(e);}
    finally {
      if(trial)out?.host?.remove();
      job=null;$('.mt-work').inert=false;act('close').textContent='×';act('close').setAttribute('aria-label','关闭');busy(false);
    }
  }
  files.onchange=async()=>{
    const list=Array.from(files.files);files.value='';
    if(!list.length)return;act('attach').disabled=true;
    try{
      const {added}=await MTFiles.bind(id,[...missing],await MTFiles.unpack(list));
      if(!added) throw Error('未匹配到图片，请核对文件名和路径');
      if(signal.aborted)return;
      onpictures();await prepare();
    }catch(e){error(e);}finally{act('attach').disabled=false;}
  };
  d.oncancel=e=>{e.preventDefault();close();};
  d.oninput=e=>{
    const f=e.target;
    if(!f.name||job)return;
    if(f.type==='number' && (f.value===''||f.valueAsNumber<+f.min||f.valueAsNumber>+f.max))return;
    const start=source?page*o.cols*o.rows:0;
    o=options('custom',{...o,[f.name]:f.type==='checkbox'?f.checked:Number(f.value)});
    if(source){page=Math.floor(start/(o.cols*o.rows));}
    update(f.type==='number'?f:null);queue();
  };
  d.addEventListener('focusout',e=>{if(e.target.name && e.target.type==='number')update();});
  nav.onchange=()=>{page=Math.floor(Number(nav.value)||1)-1;queue(false,0);};
  d.onkeydown=e=>{if(e.key==='Enter'&&e.target.type==='number')e.target.blur();};
  d.onclick=async e=>{
    e.stopPropagation();
    const b=e.target.closest('button');if(!b||b.disabled)return;
    const k=b.dataset.do;
    if(k==='close')return close();
    if(job)return;
    if(b.dataset.mode){
      const start=source?page*o.cols*o.rows:0;
      o=options(b.dataset.mode,o);
      if(source)page=Math.floor(start/(o.cols*o.rows));
      update();queue(true,0);return;
    }
    switch(k) {
      case 'save':
        try {
          const value={...o};
          act('save').disabled=true;
          const persisted=await saveDefaults(value);
          try {localStorage.setItem(key,JSON.stringify(value));} catch(e){if(!persisted)throw e;}
          status(persisted?'已保存为默认设置':'默认设置已保存到当前浏览器');
        } catch {status('设置保存失败，请检查本地存储空间');}
        finally {act('save').disabled=!!job;}
        break;
      case 'system':close();system();break;
      case 'native':case 'trial':case 'export':void save(k);break;
      case 'prev':case 'next':page+=k==='prev'?-1:1;queue(false,0);break;
      case 'zoom':b.textContent=view.classList.toggle('zoom')?'适应窗口':'放大';resize();break;
      case 'attach':files.click();break;
    }
  };
  d.showModal();update();await prepare();
}
window.MTPrint={open,menu,pdf:pdfPrint,active:()=>!!active,back(){if(!active)return false;active();return true;}};
})();