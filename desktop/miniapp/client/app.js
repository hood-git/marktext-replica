/* MarkText replica — shared client application (desktop Mini App + Android WebView). */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var MTMD = window.MTMD;

  var STORAGE_KEY = 'marktext.replica.v1';
  var VIEW_KEY = 'marktext.replica.view.v1';
  var APP_VERSION = '1.3.0';
  var DEFAULT_SETTINGS = {
    theme: 'system',
    fontSize: 16,
    lineHeight: 1.6,
    fontFamily: 'Open Sans',
    editorWidth: 800,
    autoSave: true,
    sourceLineNumbers: true,
    tabSize: 2
  };

  var state = { docs: [], settings: Object.assign({}, DEFAULT_SETTINGS), activeId: null };
  var ui = {
    sidebarCollapsed: false,
    sidebarPanel: 'toc',
    menuOpen: false,
    menuCat: 'file',
    modal: null,
    mobileView: 'editor',
    mobilePreview: false,
    mobileDrawerOpen: false,
    sourceMode: false,
    focusMode: false,
    zoom: 1,
    editing: null,
    editingEl: null,
    currentBlock: 0,
    activeHeading: null,
    blocks: [],
    headings: [],
    stats: { words: 0, characters: 0, charactersWithSpaces: 0, paragraphs: 0 },
    find: { open: false, showReplace: false, query: '', replace: '', index: 0 },
    fileSearch: '',
    mobileLibSearch: '',
    saveState: 'saved',
    theme: 'light',
    update: { status: 'idle', currentVersion: '', latestVersion: '', notes: [], size: 0, error: '', percent: 0 },
    history: { past: [], future: [] }
  };

  var store = null;
  var overlayReturnFocus = null;
  var saveTimer = null;
  var editAutosaveTimer = null;
  var saveChain = Promise.resolve();
  var settingsQueue = Promise.resolve();
  var dirtyCounter = 0;
  var savedCounter = 0;
  var scrollRaf = 0;
  var pendingInitToast = '';

  /* ---------------- Icons ---------------- */

  var ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    min: '<path d="M5 12h14"/>',
    max: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    chevronsLeft: '<path d="M11 17l-5-5 5-5M18 17l-5-5 5-5"/>',
    chevronsRight: '<path d="M13 17l5-5-5-5M6 17l5-5-5-5"/>',
    outline: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1H6l-3 8z"/><path d="M3 18l3-8h15l-3 8z"/>',
    fileText: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 6.5"/>',
    bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
    italic: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
    strike: '<path d="M5 12h14M8 8.5c.5-2 2.4-3.5 4.8-3.5 2 0 3.5.8 4.2 2M7.5 16c.8 1.4 2.4 2.2 4.5 2.2 2.4 0 4-1.2 4.4-2.9"/>',
    code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-7 8"/>',
    quote: '<path d="M6 8h5v5H8v3H5v-6a2 2 0 0 1 1-2zM15 8h5v5h-3v3h-3v-6a2 2 0 0 1 1-2z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    listOrdered: '<path d="M10 6h10M10 12h10M10 18h10M4 5h1.5v4M4 9h3M4 14.5c0-1 2.8-1.2 2.8.2 0 1-2.8 1.6-2.8 3.3h3"/>',
    checkSquare: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 12.5l2.8 2.8L16.5 9"/>',
    heading: '<path d="M6 5v14M18 5v14M6 12h12"/>',
    table: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 10h18M3 15h18M9 5v14M15 5v14"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.7"/>',
    edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M13.5 6.5l3 3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.07-.4.1-.8.1-1.2z"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 0 2 2h13v-2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6v1"/>',
    redo: '<path d="M15 7l5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0-6 6v1"/>',
    save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
    edit3: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7 14h10"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    focus: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
    zoomIn: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    type: '<path d="M5 6V4h14v2M12 4v16M8 20h8"/>',
    fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2M14 12v4M12 14h4"/>'
  };

  function icon(name, extra) {
    var body = ICONS[name] || ICONS.file;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra ? ' class="' + extra + '"' : '') + '>' + body + '</svg>';
  }

  /* ---------------- Normalization & offline seed ---------------- */

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function normalizeSettings(input, base) {
    var out = Object.assign({}, DEFAULT_SETTINGS, base || {});
    var src = input && typeof input === 'object' ? input : {};
    if (['light', 'dark', 'system'].indexOf(src.theme) >= 0) out.theme = src.theme;
    if (Number.isFinite(src.fontSize)) out.fontSize = Math.min(24, Math.max(13, Math.round(src.fontSize)));
    if (Number.isFinite(src.lineHeight)) out.lineHeight = Math.min(2.2, Math.max(1.2, Math.round(src.lineHeight * 100) / 100));
    if (['Open Sans', 'system', 'serif'].indexOf(src.fontFamily) >= 0) out.fontFamily = src.fontFamily;
    if (Number.isFinite(src.editorWidth)) out.editorWidth = Math.min(1200, Math.max(560, Math.round(src.editorWidth)));
    if (typeof src.autoSave === 'boolean') out.autoSave = src.autoSave;
    if (typeof src.sourceLineNumbers === 'boolean') out.sourceLineNumbers = src.sourceLineNumbers;
    if (src.printDefaults && typeof src.printDefaults === 'object') out.printDefaults = src.printDefaults;
    if (Number.isFinite(src.tabSize)) out.tabSize = src.tabSize === 4 ? 4 : 2;
    return out;
  }

  function normalizeDoc(doc) {
    if (!doc || typeof doc !== 'object') return null;
    var id = typeof doc.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(doc.id) ? doc.id : null;
    if (!id) return null;
    var title = typeof doc.title === 'string' && doc.title.trim() ? doc.title.slice(0, 200) : '未命名.md';
    var folder = typeof doc.folder === 'string' && doc.folder.trim() ? doc.folder.slice(0, 120) : '我的文档';
    var content = typeof doc.content === 'string' ? doc.content.slice(0, 2000000) : '';
    var createdAt = Number.isFinite(doc.createdAt) ? doc.createdAt : Date.now();
    var updatedAt = Number.isFinite(doc.updatedAt) ? doc.updatedAt : createdAt;
    return { id: id, title: title, folder: folder, content: MTMD.normalizeMarkdown(content), createdAt: createdAt, updatedAt: updatedAt };
  }

  function normalizeLoadedState(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.docs)) return normalizeLoadedState(seedOfflineState());
    var docs = raw.docs.map(normalizeDoc).filter(Boolean).slice(0, 500);
    var seen = {};
    docs = docs.filter(function (d) { if (seen[d.id]) return false; seen[d.id] = true; return true; });
    var activeId = docs.some(function (d) { return d.id === raw.activeId; }) ? raw.activeId : (docs[0] ? docs[0].id : null);
    return { docs: docs, settings: normalizeSettings(raw.settings), activeId: activeId };
  }

  function seedOfflineState() {
    var now = Date.now();
    var welcome = [
      '# 欢迎使用 MarkText',
      '',
      '这是一个按原生 **MarkText 0.24** 的界面与工作方式复刻的本地 Markdown 编辑器。左侧大纲、实时排版编辑、源代码模式、文档库、明暗主题与导出，都放在同一个安静的工作区里。',
      '',
      '> 写作应当安静、直接。你只需专注于内容，排版交给编辑器。',
      '',
      '## 快速开始',
      '',
      '- 在正文任意位置单击即可编辑，按下 `Esc` 或点击空白处完成当前段落',
      '- 按 `Enter` 新建段落；在列表中按 `Enter` 会自动续写下一项',
      '- 按 `Ctrl+E` 在实时编辑与源代码模式之间切换，按 `Ctrl+F` 查找',
      '- 选中文本后可使用 **加粗**、*斜体* 或 `行内代码`',
      '',
      '## 任务清单',
      '',
      '- [x] 复刻 MarkText 的浅色界面与绿色强调色',
      '- [x] 左侧可折叠目录，点击标题跳转',
      '- [x] 文档库自动保存，离线也能继续写作',
      '- [ ] 写一篇属于你的 Markdown 文档',
      '',
      '## 代码块',
      '',
      '```javascript',
      '// 点击代码块即可编辑原始 Markdown',
      'function greet(name) {',
      '  return `你好，${name}！欢迎回到 MarkText。`;',
      '}',
      'console.log(greet(\'Markdown\'));',
      '```',
      '',
      '## 表格',
      '',
      '| 功能 | 入口 | 说明 |',
      '| --- | --- | --- |',
      '| 实时编辑 | 点击正文 | 所见即所得 |',
      '| 源代码模式 | 菜单 → 视图 | Ctrl + E |',
      '| 查找 / 替换 | 菜单 → 编辑 | Ctrl + F / Ctrl + H |',
      '',
      '## 数学公式',
      '',
      '行内公式：$E = mc^2$，欧拉恒等式 $e^{i\\pi} + 1 = 0$。',
      '',
      '$$',
      '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}',
      '$$',
      '',
      '---',
      '',
      '更多语法与快捷键可在菜单的「帮助」中查看。'
    ].join('\n');
    var math = [
      '# 数学公式测试',
      '',
      '行内公式：质能方程 $E = mc^2$，欧拉公式 $e^{i\\pi} + 1 = 0$，以及 $\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}$。',
      '',
      '块级公式：',
      '',
      '$$',
      '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}',
      '$$',
      '',
      '矩阵：',
      '',
      '$$',
      '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\begin{pmatrix} x \\\\ y \\end{pmatrix} = \\begin{pmatrix} ax + by \\\\ cx + dy \\end{pmatrix}',
      '$$',
      '',
      '分段函数：',
      '',
      '$$',
      'f(x) = \\begin{cases} x^2 & x \\ge 0 \\\\ -x & x < 0 \\end{cases}',
      '$$'
    ].join('\n');
    return {
      docs: [
        { id: 'doc_welcome', title: '欢迎使用 MarkText.md', folder: '我的文档', content: welcome, createdAt: now, updatedAt: now },
        { id: 'doc_math', title: '数学公式示例.md', folder: '我的文档', content: math, createdAt: now - 1000, updatedAt: now - 1000 }
      ],
      settings: Object.assign({}, DEFAULT_SETTINGS),
      activeId: 'doc_welcome'
    };
  }

  function makeId() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function hasAndroidBridge() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.exportFile === 'function');
  }

  function hasAndroidUpdateBridge() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.checkForUpdate === 'function');
  }

  function isMobileViewport() {
    return window.matchMedia('(max-width: 639px)').matches;
  }

  function activeDoc() {
    for (var i = 0; i < state.docs.length; i += 1) if (state.docs[i].id === state.activeId) return state.docs[i];
    return null;
  }

  /* ---------------- Stores ---------------- */

  function createStore() {
    if (hasAndroidBridge()) return createOfflineStore('android');
    if (location.protocol === 'http:' || location.protocol === 'https:') return createRemoteStore();
    return createOfflineStore('local');
  }

  function createRemoteStore() {
    async function api(method, path, body) {
      var options = { method: method, cache: 'no-store', headers: {} };
      if (body !== undefined) {
        options.headers['content-type'] = 'application/json';
        options.body = JSON.stringify(body);
      }
      var res = await fetch(path, options);
      if (!res.ok) {
        var code = 'http_' + res.status;
        try { var payload = await res.json(); if (payload && payload.error) code = payload.error; } catch (e) { /* ignore */ }
        throw new Error(code);
      }
      return res.json();
    }
    return {
      kind: 'remote',
      async load() { return api('GET', '/api/state'); },
      async createDoc(doc) { var r = await api('POST', '/api/docs', { doc: doc }); return r.doc; },
      async updateDoc(doc) { var r = await api('PUT', '/api/docs/' + encodeURIComponent(doc.id), { doc: { title: doc.title, folder: doc.folder, content: doc.content } }); return r.doc; },
      async deleteDoc(id) { var r = await api('DELETE', '/api/docs/' + encodeURIComponent(id)); return { activeId: r.activeId }; },
      async saveSettings(settings) { var r = await api('PUT', '/api/settings', { settings: settings }); return r.settings; },
      async setActive(id) { await api('PUT', '/api/active', { activeId: id }); },
      async commit() { /* already committed by the Node domain service */ }
    };
  }

  function createOfflineStore(kind) {
    var bridge = kind === 'android' ? window.AndroidBridge : null;
    // The bridge acknowledges a save only after the atomic file is committed.
    // Preserve one immutable view of each row while later typing continues.
    var prior=new Map(), tail=Promise.resolve(), sequence=0, ack=null;
    const incremental=bridge && typeof bridge.saveChanges==='function';
    if(incremental)window.__stateSaved=function(key,ok){
      if(ack && ack.key===key){
        const job=ack;ack=null;
        if(ok)job.resolve();else job.reject(Error('无法保存本机文档'));
      }
    };
    function persist(){
      if(!incremental){
        var payload=JSON.stringify({docs:state.docs,settings:state.settings,activeId:state.activeId});
        if(bridge)bridge.saveState(payload);
        else window.localStorage.setItem(STORAGE_KEY,payload);
        return;
      }
      const rows=state.docs.map(d=>({...d}));
      const activeId=state.activeId,settings={...state.settings};
      const run=tail.then(async()=>{
        const dirty=[],changes=[],next=new Map();
        for(const d of rows){
          const old=prior.get(d.id);
          if(!old||old.content!==d.content||old.updatedAt!==d.updatedAt||old.title!==d.title||
             old.folder!==d.folder||old.createdAt!==d.createdAt){
            dirty.push(d.id);changes.push(JSON.stringify(d));
          }
          next.set(d.id,d);
        }
        const key=++sequence;
        try {
          await new Promise((resolve,reject)=>{
            ack={key,resolve,reject};
            bridge.saveChanges(String(key),JSON.stringify({ids:[...next.keys()],dirty,settings,activeId}),changes.join('\n'));
          });
          prior=next;
        } catch(e) {ack=null;prior.clear();throw e;}
      });
      tail=run.catch(()=>{});
      return run;
    }

    return {
      kind: kind,
      async load() {
        var text = null;
        try {
          text = bridge ? bridge.loadState() : window.localStorage.getItem(STORAGE_KEY);
        } catch (err) {
          text = null;
        }
        if (!text) return seedOfflineState();
        try {
          var parsed = JSON.parse(text);
          if (!parsed || !Array.isArray(parsed.docs)) return seedOfflineState();
          return parsed;
        } catch (err) {
          return seedOfflineState();
        }
      },
      async createDoc(input) {
        var now = Date.now();
        return { id: 'doc_' + makeId(), title: input.title || '未命名.md', folder: input.folder || '我的文档', content: input.content || '', createdAt: now, updatedAt: now };
      },
      async updateDoc(doc) { return Object.assign({}, doc, { updatedAt: Date.now() }); },
      async deleteDoc(id) {
        var remaining = state.docs.filter(function (d) { return d.id !== id; });
        return { activeId: state.activeId === id ? (remaining[0] ? remaining[0].id : null) : state.activeId };
      },
      async saveSettings(next) { return normalizeSettings(next); },
      async setActive() { /* stored in the snapshot at commit */ },
      async commit() { return persist(); }
    };
  }

  /* ---------------- View state ---------------- */

  function saveViewState() {
    try {
      window.localStorage.setItem(VIEW_KEY, JSON.stringify({
        sidebarCollapsed: !!ui.sidebarCollapsed,
        sidebarPanel: ui.sidebarPanel === 'files' ? 'files' : 'toc',
        zoom: ui.zoom,
        mobileView: ['editor', 'library', 'settings'].indexOf(ui.mobileView) >= 0 ? ui.mobileView : 'editor'
      }));
    } catch (err) { /* storage may be unavailable */ }
  }

  function restoreViewState() {
    try {
      var text = window.localStorage.getItem(VIEW_KEY);
      if (!text) return null;
      var parsed = JSON.parse(text);
      return {
        sidebarCollapsed: !!parsed.sidebarCollapsed,
        sidebarPanel: parsed.sidebarPanel === 'files' ? 'files' : 'toc',
        zoom: Number.isFinite(parsed.zoom) ? Math.min(1.5, Math.max(0.8, parsed.zoom)) : 1,
        mobileView: ['editor', 'library', 'settings'].indexOf(parsed.mobileView) >= 0 ? parsed.mobileView : 'editor'
      };
    } catch (err) {
      return null;
    }
  }

  /* ---------------- Domain helpers ---------------- */

  async function createDocument(input) {
    var created = await store.createDoc({
      title: input.title || '未命名.md',
      folder: input.folder || '我的文档',
      content: MTMD.normalizeMarkdown(input.content || '')
    });
    var doc = normalizeDoc(created);
    state.docs.unshift(doc);
    state.activeId = doc.id;
    await store.commit();
    return doc;
  }

  async function updateDocument(id, patch) {
    var current = null;
    for (var i = 0; i < state.docs.length; i += 1) if (state.docs[i].id === id) current = state.docs[i];
    if (!current) return null;
    var merged = Object.assign({}, current, patch, { id: id });
    var beforeSave = current.content;
    var updated = await store.updateDoc(merged);
    // Do not replace a newer edit with an earlier server response.
    if (activeDoc() === current && current.content !== beforeSave) {updated.content=current.content;updated.updatedAt=current.updatedAt;}
    var doc = normalizeDoc(updated);
    if (current.content === doc.content && libraryInfo.has(current)) libraryInfo.set(doc, libraryInfo.get(current));
    for (var j = 0; j < state.docs.length; j += 1) {
      if (state.docs[j].id === id) { state.docs[j] = doc; break; }
    }
    await store.commit();
    return doc;
  }

  async function deleteDocument(id) {
    var res = await store.deleteDoc(id);
    void MTFiles.remove('media-'+id).catch(function(){showToast('未能清理关联图片');});
    state.docs = state.docs.filter(function (d) { return d.id !== id; });
    if (res && Object.prototype.hasOwnProperty.call(res, 'activeId')) state.activeId = res.activeId;
    if (state.activeId && !state.docs.some(function (d) { return d.id === state.activeId; })) state.activeId = state.docs[0] ? state.docs[0].id : null;
    await store.commit();
  }

  async function setActiveDocument(id) {
    await store.setActive(id);
    state.activeId = id;
    await store.commit();
  }

  async function persistSettings(next) {
    var saved = await store.saveSettings(next);
    var normalized = normalizeSettings(saved);
    await store.commit();
    return normalized;
  }

  /* ---------------- Dirty/save engine ---------------- */

  var parsedContent = null, parsedBlocks = null, cachedSource = null;
  var libraryInfo = new WeakMap();
  function parseActive(text) {
    if (parsedContent !== text) {
      parsedBlocks = MTMD.parseMarkdown(text);
      parsedContent = text;
    }
    return parsedBlocks;
  }
  function docInfo(doc, blocks) {
    var cached = libraryInfo.get(doc);
    if (!cached || cached.text !== doc.content) {
      blocks = blocks || MTMD.parseMarkdown(doc.content);
      cached = { text: doc.content, snippet: truncate(makeSnippet(doc.content, blocks), 96) };
      cached.stats = MTMD.countStats(doc.content, blocks, cached);
      libraryInfo.set(doc, cached);
    }
    return cached;
  }
  function refreshCache() {
    var doc = activeDoc();
    cachedSource = doc && doc.content;
    var blocks = doc ? parseActive(cachedSource) : [];
    if (blocks !== ui.blocks) ui.headings = MTMD.extractHeadings(blocks);
    ui.blocks = blocks;
    ui.stats = doc ? docInfo(doc, blocks).stats : { words: 0, characters: 0, charactersWithSpaces: 0, paragraphs: 0 };
    if (ui.activeHeading === null || !ui.headings.some(function (h) { return h.index === ui.activeHeading; })) {
      ui.activeHeading = ui.headings.length ? ui.headings[0].index : null;
    }
    if (ui.currentBlock >= ui.blocks.length) ui.currentBlock = Math.max(0, ui.blocks.length - 1);
  }

  function markDirty(schedule) {
    dirtyCounter += 1;
    ui.saveState = 'dirty';
    renderSaveIndicators();
    if (schedule !== false && state.settings.autoSave) scheduleSave();
  }

  function scheduleSave(delay) {
    if (!state.settings.autoSave) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      void saveCurrentDoc();
    }, typeof delay === 'number' ? delay : 450);
  }

  function composeMarkdownWithEditing() {
    if (!ui.editing || !ui.editingEl) {
      var d = activeDoc();
      return d ? MTMD.normalizeMarkdown(d.content) : '';
    }
    var raw = ui.editingEl.value.replace(/\r\n?/g, '\n');
    if (cachedSource === activeDoc()?.content && (ui.editing.isNew ? !raw.trim() : ui.blocks[ui.editing.index]?.raw === raw)) return cachedSource;
    var raws = ui.blocks.map(function (b) { return b.raw; });
    if (ui.editing.isNew) {
      if (raw.trim()) raws.splice(Math.min(ui.editing.index, raws.length), 0, raw);
    } else if (ui.editing.index < raws.length) {
      raws[ui.editing.index] = raw;
    } else {
      raws.push(raw);
    }
    return MTMD.serializeBlocks(raws.map(function (r) { return { raw: r }; }));
  }

  function syncEditingIntoDoc() {
    if (!ui.editing || !ui.editingEl) return;
    var doc = activeDoc();
    if (!doc) return;
    var md = composeMarkdownWithEditing();
    if (md === doc.content) return;
    doc.content = md;
    doc.updatedAt = Date.now();
    ui.stats = docInfo(doc, parseActive(md)).stats;
    dirtyCounter += 1;
    ui.saveState = 'dirty';
    renderTitlebar();
    renderSaveIndicators();
  }

  function saveCurrentDoc() {
    if (ui.editing) syncEditingIntoDoc();
    var task = saveChain.then(async function () {
      var doc = activeDoc();
      if (!doc) return true;
      var snapshot = { id: doc.id, title: doc.title, folder: doc.folder, content: doc.content };
      var rev = dirtyCounter;
      var sameDoc = activeDoc() && activeDoc().id === snapshot.id;
      if (sameDoc) { ui.saveState = 'saving'; renderSaveIndicators(); }
      try {
        await updateDocument(snapshot.id, snapshot);
        savedCounter = Math.max(savedCounter, rev);
        if (activeDoc() && activeDoc().id === snapshot.id) {
          ui.saveState = dirtyCounter > savedCounter ? 'dirty' : 'saved';
        }
        return true;
      } catch (err) {
        console.error('MarkText save failed', err);
        if (activeDoc() && activeDoc().id === snapshot.id) ui.saveState = 'error';
        renderSaveIndicators();
        showToast('保存失败，内容仍保留在编辑器中，请稍后重试');
        return false;
      } finally {
        renderSaveIndicators();
      }
    });
    saveChain = task.catch(function () { return false; });
    return task;
  }

  async function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    for (var guard = 0; guard < 5; guard += 1) {
      if (!activeDoc()) return true;
      if (ui.saveState === 'saving') await saveChain;
      if (!activeDoc()) return true;
      if (dirtyCounter <= savedCounter && ui.saveState !== 'error') return true;
      var ok = await saveCurrentDoc();
      if (!ok) return false;
      if (dirtyCounter <= savedCounter) return true;
    }
    return dirtyCounter <= savedCounter;
  }

  async function manualSave() {
    if (!activeDoc()) { showToast('没有打开的文档'); return; }
    if (ui.editing) syncEditingIntoDoc();
    clearTimeout(saveTimer);
    saveTimer = null;
    var ok = await saveCurrentDoc();
    if (ok) {
      if (dirtyCounter > savedCounter) {
        // Another edit landed while saving; keep saving until quiet.
        var again = await flushSave();
        if (again) showToast('已保存');
      } else {
        showToast('已保存');
      }
    }
  }

  function resetHistory() {
    ui.history = { past: [], future: [] };
  }

  function setDocMarkdown(md, options) {
    var opts = options || {};
    var doc = activeDoc();
    if (!doc) return false;
    var next = MTMD.normalizeMarkdown(md).replace(/^\n+|\n+$/g, '');
    if (next === doc.content) {
      if (opts.render !== false) { refreshCache(); renderAll(); }
      return false;
    }
    if (opts.history !== false) {
      ui.history.past.push({ docId: doc.id, content: doc.content });
      if (ui.history.past.length > 80) ui.history.past.shift();
      ui.history.future = [];
    }
    doc.content = next;
    doc.updatedAt = Date.now();
    refreshCache();
    markDirty(opts.schedule !== false);
    if (opts.render === false) {
      renderTitlebar();
      renderSidebar();
      renderMobile();
      renderFindBar();
    } else {
      renderAll();
    }
    return true;
  }

  /* ---------------- Formatting helpers ---------------- */

  function formatTime(ts) {
    if (!Number.isFinite(ts)) return '';
    var d = new Date(ts);
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.getFullYear() === now.getFullYear()) return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function formatLineHeight(v) {
    return String(Math.round(v * 10) / 10);
  }

  function editorFontStack(name) {
    if (name === 'system') return "'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', sans-serif";
    if (name === 'serif') return "Georgia, 'Noto Serif SC', 'Songti SC', 'SimSun', serif";
    return "'Open Sans', 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', sans-serif";
  }

  function splitExt(title) {
    var m = String(title || '').match(/^(.*?)(\.(?:md|markdown|mdown|mkd|txt))$/i);
    if (m) return { base: m[1] || '未命名', ext: m[2] };
    return { base: String(title || '未命名').replace(/[.]+$/g, '') || '未命名', ext: '.md' };
  }

  function sanitizeFileName(name) {
    return String(name || '未命名').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || '未命名';
  }

  function uniqueDocTitle(desired) {
    var title = String(desired || '未命名.md').trim() || '未命名.md';
    var exists = function (t) { return state.docs.some(function (d) { return d.title.toLowerCase() === t.toLowerCase(); }); };
    if (!exists(title)) return title;
    var parts = splitExt(title);
    for (var n = 2; n < 1000; n += 1) {
      var candidate = parts.base + ' ' + n + parts.ext;
      if (!exists(candidate)) return candidate;
    }
    return parts.base + ' ' + Date.now() + parts.ext;
  }

  function uniqueNewTitle() {
    var base = '未命名';
    var exists = function (t) { return state.docs.some(function (d) { return d.title.toLowerCase() === t.toLowerCase(); }); };
    if (!exists(base + '.md')) return base + '.md';
    for (var n = 2; n < 1000; n += 1) if (!exists(base + ' ' + n + '.md')) return base + ' ' + n + '.md';
    return base + ' ' + Date.now() + '.md';
  }

  function truncate(text, n) {
    return text.length > n ? text.slice(0, n - 1) + '…' : text;
  }

  function copyToClipboard(text) {
    if (window.AndroidBridge && typeof window.AndroidBridge.copyText === 'function') {
      try { window.AndroidBridge.copyText(String(text)); return Promise.resolve(true); } catch (err) { /* fall through */ }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(String(text)).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = String(text);
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }

  function saveFile(filename, content, mime) {
    if (window.AndroidBridge && typeof window.AndroidBridge.exportFile === 'function') {
      try { window.AndroidBridge.exportFile(filename, content, mime); } catch (err) { showToast('导出失败，请重试'); }
      return;
    }
    var blob = new Blob([content], { type: mime + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function openExternalUrl(url) {
    var safe = String(url || '').trim();
    if (!/^(https?:|mailto:|tel:)/i.test(safe)) {
      showToast('已阻止不安全的链接');
      return;
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.openExternal === 'function') {
      try { window.AndroidBridge.openExternal(safe); return; } catch (err) { /* fall through */ }
    }
    var win = window.open(safe, '_blank', 'noopener,noreferrer');
    if (!win) {
      var a = document.createElement('a');
      a.href = safe;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  /* ---------------- Shell ---------------- */

  function downloadButton() {
    return '<button type="button" class="icon-btn mt-download" aria-label="导出当前文档" aria-haspopup="dialog" aria-expanded="false" title="导出当前文档">' + icon('download') + '</button>';
  }

  function buildShell() {
    var app = $('#app');
    app.className = 'app';
    app.setAttribute('data-mobile-view', 'editor');
    app.innerHTML = [
      '<header class="titlebar" role="banner">',
      '  <div class="titlebar-left">',
      '    <button type="button" class="icon-btn hamburger-btn" id="btn-menu" aria-label="打开主菜单" aria-haspopup="dialog" aria-expanded="false" title="主菜单 (Ctrl+Shift+P)">' + icon('menu') + '</button>',
      '    <button type="button" class="word-count-btn" id="btn-stats" aria-label="文档统计" aria-haspopup="dialog" aria-expanded="false">字数 0</button>',
      '  </div>',
      '  <div class="breadcrumb" id="breadcrumb" aria-label="文档位置"></div>',
      '  <div class="titlebar-right">', downloadButton(),
      '    <button type="button" class="win-btn" id="btn-win-min" aria-label="收起侧边栏" title="收起侧边栏">' + icon('min') + '</button>',
      '    <button type="button" class="win-btn" id="btn-win-max" aria-label="切换全屏" title="切换全屏">' + icon('max') + '</button>',
      '    <button type="button" class="win-btn win-close" id="btn-win-close" aria-label="关闭当前文档" title="关闭当前文档">' + icon('close') + '</button>',
      '  </div>',
      '</header>',
      '<div class="workspace">',
      '  <button type="button" class="sidebar-collapsed-toggle" id="btn-expand-sidebar" aria-label="展开侧边栏">' + icon('chevronsRight') + '<span>目录</span></button>',
      '  <aside class="sidebar" id="sidebar" aria-label="大纲与文档库">',
      '    <div class="sidebar-head">',
      '      <button type="button" class="sidebar-toggle-btn" id="btn-collapse-sidebar" aria-label="收起侧边栏" title="收起侧边栏">' + icon('chevronsLeft') + '<span id="sidebar-toggle-label">目录</span></button>',
      '      <div class="sidebar-tools">',
      '        <button type="button" class="sidebar-tool is-active" id="btn-side-toc" aria-label="显示大纲" aria-pressed="true" title="大纲">' + icon('outline') + '</button>',
      '        <button type="button" class="sidebar-tool" id="btn-side-files" aria-label="显示文档库" aria-pressed="false" title="文档库">' + icon('folder') + '</button>',
      '      </div>',
      '    </div>',
      '    <div class="sidebar-body" id="sidebar-body"></div>',
      '  </aside>',
      '  <div class="sidebar-backdrop" id="sidebar-backdrop"></div>',
      '  <section class="main-column" id="main-column" aria-label="编辑器">',
      '    <header class="mobile-topbar" id="mobile-topbar">',
      '      <button type="button" class="icon-btn" id="btn-mobile-drawer" aria-label="打开大纲与文档库">' + icon('menu') + '</button>',
      '      <div class="mobile-title-wrap"><div class="mobile-title" id="mobile-title">MarkText</div><div class="mobile-sub" id="mobile-sub">已保存</div></div>',
      downloadButton(),
      '      <button type="button" class="icon-btn" id="btn-mobile-mode" aria-label="切换到预览" title="切换到预览">' + icon('eye') + '</button>',
      '      <button type="button" class="icon-btn" id="btn-mobile-more" aria-label="更多操作" title="更多操作">' + icon('more') + '</button>',
      '    </header>',
      '    <main class="editor-scroll" id="editor-scroll" tabindex="-1">',
      '      <article class="editor-doc" id="editor-doc" aria-label="Markdown 文档"></article>',
      '    </main>',
      '    <div class="find-bar" id="find-bar" role="search" aria-label="查找与替换" hidden>',
      '      <div class="find-row">',
      '        <input id="find-input" class="find-input" type="text" placeholder="查找" aria-label="查找内容" autocomplete="off" spellcheck="false">',
      '        <span class="find-count" id="find-count" aria-live="polite">0 / 0</span>',
      '        <button type="button" class="find-btn" id="find-prev" aria-label="上一个匹配" title="上一个 (Shift+Enter)">' + icon('arrowUp') + '</button>',
      '        <button type="button" class="find-btn" id="find-next" aria-label="下一个匹配" title="下一个 (Enter)">' + icon('arrowDown') + '</button>',
      '        <button type="button" class="find-btn" id="find-toggle-replace" aria-label="显示替换" title="替换">替换</button>',
      '        <button type="button" class="find-btn" id="find-close" aria-label="关闭查找" title="关闭 (Esc)">' + icon('x') + '</button>',
      '      </div>',
      '      <div class="find-row" id="find-replace-row" hidden>',
      '        <input id="replace-input" class="find-input" type="text" placeholder="替换为" aria-label="替换为" autocomplete="off" spellcheck="false">',
      '        <button type="button" class="find-btn" id="replace-one">替换</button>',
      '        <button type="button" class="find-btn" id="replace-all">全部替换</button>',
      '      </div>',
      '    </div>',
      '    <div class="mobile-toolbar" id="mobile-toolbar" role="toolbar" aria-label="格式工具栏">',
      '      <button type="button" class="mtool" data-action="heading2" aria-label="标题" title="标题">H2</button>',
      '      <button type="button" class="mtool" data-action="fmt-bold" aria-label="加粗" title="加粗">' + icon('bold') + '</button>',
      '      <button type="button" class="mtool" data-action="fmt-italic" aria-label="斜体" title="斜体">' + icon('italic') + '</button>',
      '      <button type="button" class="mtool" data-action="fmt-strike" aria-label="删除线" title="删除线">' + icon('strike') + '</button>',
      '      <span class="mtool-sep" aria-hidden="true"></span>',
      '      <button type="button" class="mtool" data-action="bullet-list" aria-label="无序列表" title="无序列表">' + icon('list') + '</button>',
      '      <button type="button" class="mtool" data-action="task-list" aria-label="任务列表" title="任务列表">' + icon('checkSquare') + '</button>',
      '      <button type="button" class="mtool" data-action="quote" aria-label="引用" title="引用">' + icon('quote') + '</button>',
      '      <button type="button" class="mtool" data-action="code-block" aria-label="代码块" title="代码块">' + icon('code') + '</button>',
      '      <button type="button" class="mtool" data-action="table" aria-label="表格" title="插入表格">' + icon('table') + '</button>',
      '      <button type="button" class="mtool" data-action="fmt-link" aria-label="链接" title="链接">' + icon('link') + '</button>',
      '    </div>',
      '    <nav class="mobile-nav" id="mobile-nav" aria-label="主导航">',
      '      <button type="button" class="mnav-btn" data-mnav="library" aria-label="文档库">' + icon('folder') + '<span>文档</span></button>',
      '      <button type="button" class="mnav-btn" data-mnav="editor" aria-label="编辑">' + icon('edit') + '<span>编辑</span></button>',
      '      <button type="button" class="mnav-btn" data-mnav="preview" aria-label="预览">' + icon('eye') + '<span>预览</span></button>',
      '      <button type="button" class="mnav-btn" data-mnav="settings" aria-label="设置">' + icon('settings') + '<span>设置</span></button>',
      '    </nav>',
      '  </section>',
      '  <section class="mobile-screen mobile-library" id="mobile-library" aria-label="文档库">',
      '    <div class="mobile-screen-head">',
      '      <div><h1 class="mobile-screen-title">MarkText</h1><div class="mobile-screen-sub" id="mobile-lib-count">文档库</div></div>',
      '      <div class="mobile-lib-actions">',
      '        <button type="button" class="btn btn-sm" data-action="open-file" aria-label="导入 Markdown、PDF、DOCX 或 ZIP 文件">' + icon('upload') + '<span>导入</span></button>',
      '        <button type="button" class="btn btn-primary btn-sm" data-action="new-doc">' + icon('plus') + '<span>新建</span></button>',
      '      </div>',
      '    </div>',
      '    <div class="mobile-lib-tools">',
      '      <div class="import-hint">支持 MD、PDF、DOCX 和 ZIP，自动载入配图</div><div class="mobile-lib-search">' + icon('search') + '<input id="mobile-lib-search" type="search" placeholder="搜索文档" aria-label="搜索文档" autocomplete="off"></div>',
      '    </div>',
      '    <div class="mobile-lib-list" id="mobile-lib-list"></div>',
      '  </section>',
      '  <section class="mobile-screen mobile-settings" id="mobile-settings" aria-label="设置">',
      '    <div class="mobile-screen-head">',
      '      <div><h1 class="mobile-screen-title">设置</h1><div class="mobile-screen-sub">外观与编辑器偏好</div></div>',
      '      <button type="button" class="btn btn-sm" data-mnav="editor">完成</button>',
      '    </div>',
      '    <div class="mset-body" id="mset-body"></div>',
      '  </section>',
      '</div>',
      '<div id="overlay-root"></div>',
      '<div id="popover-root"></div>',
      '<div class="toast-region" id="toast-region" role="status" aria-live="polite"></div>',
      '<div class="sr-only" id="sr-live" role="status" aria-live="polite"></div>',
      '<input type="file" id="file-input" accept=".md,.markdown,.mdown,.mkd,.txt,text/markdown,text/plain,.pdf,.docx,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip,image/*" multiple hidden>'
    ].join('\n');
  }

  function bindStaticEvents() {
    $('#btn-menu').addEventListener('click', function (e) {
      e.stopPropagation();
      if (ui.menuOpen) closeOverlays(); else openMenu('file');
    });
    $('#btn-stats').addEventListener('click', toggleStatsPopover);
    $('#btn-win-min').addEventListener('click', function () {
      ui.sidebarCollapsed = !ui.sidebarCollapsed;
      applySidebarState();
      saveViewState();
      showToast(ui.sidebarCollapsed ? '已收起侧边栏' : '已展开侧边栏');
    });
    $('#btn-win-max').addEventListener('click', toggleFullscreen);
    $('#btn-win-close').addEventListener('click', function () { void closeDoc(); });
    $('#btn-expand-sidebar').addEventListener('click', function () {
      ui.sidebarCollapsed = false;
      applySidebarState();
      saveViewState();
    });
    $('#btn-collapse-sidebar').addEventListener('click', function () {
      if (isMobileViewport()) { closeMobileDrawer(); return; }
      ui.sidebarCollapsed = true;
      applySidebarState();
      saveViewState();
    });
    $('#btn-side-toc').addEventListener('click', function () { setSidebarPanel('toc'); });
    $('#btn-side-files').addEventListener('click', function () { setSidebarPanel(ui.sidebarPanel === 'files' ? 'toc' : 'files'); });
    $('#sidebar-backdrop').addEventListener('click', closeMobileDrawer);
    $('#btn-mobile-drawer').addEventListener('click', openMobileDrawer);
    $('#btn-mobile-mode').addEventListener('click', toggleMobilePreview);
    $('#btn-mobile-more').addEventListener('click', function () { openModal({ type: 'more' }); });

    $$('#mobile-nav [data-mnav]').forEach(function (btn) {
      btn.addEventListener('click', function () { onMobileNav(btn.getAttribute('data-mnav')); });
    });
    $$('#mobile-settings [data-mnav]').forEach(function (btn) {
      btn.addEventListener('click', function () { onMobileNav(btn.getAttribute('data-mnav')); });
    });

    $('#file-input').addEventListener('change', handleFileImport);
    $('#editor-scroll').addEventListener('scroll', onEditorScroll, { passive: true });

    $('#find-input').addEventListener('input', function (e) { ui.find.query = e.target.value; ui.find.index = 0; updateFindCount(); });
    $('#find-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); findStep(e.shiftKey ? -1 : 1); }
    });
    $('#replace-input').addEventListener('input', function (e) { ui.find.replace = e.target.value; });
    $('#replace-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); replaceOne(); }
    });
    $('#find-prev').addEventListener('click', function () { findStep(-1); });
    $('#find-next').addEventListener('click', function () { findStep(1); });
    $('#find-close').addEventListener('click', closeFind);
    $('#find-toggle-replace').addEventListener('click', function () {
      ui.find.showReplace = !ui.find.showReplace;
      $('#find-replace-row').hidden = !ui.find.showReplace;
      if (ui.find.showReplace) { var r = $('#replace-input'); if (r) { r.focus(); r.select(); } }
    });
    $('#replace-one').addEventListener('click', replaceOne);
    $('#replace-all').addEventListener('click', replaceAll);

    $('#editor-doc').addEventListener('click', onEditorClick);
    $('#editor-doc').addEventListener('input', onEditorInput);
    $('#editor-doc').addEventListener('keydown', onEditorKeydown);
    $('#editor-doc').addEventListener('focusout', onEditorFocusOut);

    document.addEventListener('click', onDocumentClick);
    document.addEventListener('input', onDocumentInput);
    document.addEventListener('change', onDocumentChange);
    document.addEventListener('keydown', onGlobalKeydown);
    document.addEventListener('error', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('md-image') && t.parentElement) t.parentElement.classList.add('broken');
    }, true);

    window.addEventListener('resize', onWindowResize);
    var mqMobile = window.matchMedia('(max-width: 639px)');
    if (mqMobile.addEventListener) mqMobile.addEventListener('change', onWindowResize);
    var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
    if (mqDark.addEventListener) mqDark.addEventListener('change', function () { if (state.settings.theme === 'system') applySettings(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        saveViewState();
        if (state.settings.autoSave) { if (ui.editing) syncEditingIntoDoc(); void flushSave(); }
      }
    });
  }

  /* ---------------- Rendering: shell parts ---------------- */

  function applySettings() {
    var s = state.settings;
    var root = document.documentElement;
    root.style.setProperty('--editor-font-size', s.fontSize + 'px');
    root.style.setProperty('--editor-line-height', String(s.lineHeight));
    root.style.setProperty('--editor-width', s.editorWidth + 'px');
    root.style.setProperty('--editor-font', editorFontStack(s.fontFamily));
    root.style.setProperty('--editor-zoom', String(ui.zoom));
    var resolved = s.theme === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : s.theme;
    ui.theme = resolved;
    root.setAttribute('data-theme', resolved);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#1e1e1e' : '#ffffff');
    if (window.AndroidBridge && typeof window.AndroidBridge.setStatusBarColor === 'function') {
      try { window.AndroidBridge.setStatusBarColor(resolved === 'dark' ? '#1e1e1e' : '#ffffff', resolved !== 'dark'); } catch (err) { /* bridge optional */ }
    }
    var gutter = $('#source-gutter');
    if (gutter) gutter.classList.toggle('is-hidden', !s.sourceLineNumbers);
  }

  function applySidebarState() {
    var app = $('#app');
    if (!app) return;
    app.classList.toggle('sidebar-collapsed', !!ui.sidebarCollapsed);
    app.classList.toggle('focus-mode', !!ui.focusMode);
    app.classList.toggle('mobile-drawer-open', !!ui.mobileDrawerOpen);
    app.classList.toggle('mobile-preview', !!ui.mobilePreview);
    app.setAttribute('data-mobile-view', ui.mobileView);
    var label = ui.sidebarPanel === 'files' ? '文件' : '目录';
    var st = $('#sidebar-toggle-label');
    if (st) st.textContent = label;
    var ct = $('#sidebar-collapsed-toggle span');
    if (ct) ct.textContent = label;
    var tocBtn = $('#btn-side-toc');
    var filesBtn = $('#btn-side-files');
    if (tocBtn) {
      tocBtn.classList.toggle('is-active', ui.sidebarPanel === 'toc');
      tocBtn.setAttribute('aria-pressed', ui.sidebarPanel === 'toc' ? 'true' : 'false');
    }
    if (filesBtn) {
      filesBtn.classList.toggle('is-active', ui.sidebarPanel === 'files');
      filesBtn.setAttribute('aria-pressed', ui.sidebarPanel === 'files' ? 'true' : 'false');
    }
  }

  function renderAll() {
    refreshCache();
    applySidebarState();
    renderTitlebar();
    renderSidebar();
    renderEditor();
    renderMobile();
    renderFindBar();
  }

  function renderTitlebar() {
    var doc = activeDoc();
    var wc = $('#btn-stats');
    if (wc) {
      wc.textContent = '字数 ' + ui.stats.words;
      wc.title = '字数 ' + ui.stats.words + ' · 字符 ' + ui.stats.characters + ' · 段落 ' + ui.stats.paragraphs;
      wc.setAttribute('aria-label', '文档统计：字数 ' + ui.stats.words + '，字符 ' + ui.stats.characters + '，段落 ' + ui.stats.paragraphs);
    }
    var bc = $('#breadcrumb');
    if (bc) {
      if (!doc) {
        bc.innerHTML = '<span class="crumb">MarkText</span>';
        bc.removeAttribute('title');
      } else {
        var parts = String(doc.folder || '我的文档').split('/').filter(Boolean).concat([doc.title || '未命名.md']);
        bc.innerHTML = parts.map(function (p, idx) {
          return '<span class="crumb' + (idx === parts.length - 1 ? ' crumb-current' : '') + '">' + MTMD.escape(p) + '</span>';
        }).join('<span class="crumb-sep" aria-hidden="true">›</span>');
        bc.title = parts.join(' › ');
      }
    }
    document.title = doc ? (doc.title + ' - MarkText') : 'MarkText';
  }

  function renderSaveIndicators() {
    var sub = $('#mobile-sub');
    if (!sub) return;
    var doc = activeDoc();
    if (!doc) { sub.textContent = ''; return; }
    var labels = { saved: '已保存', dirty: '未保存', saving: '保存中…', error: '保存失败' };
    sub.textContent = '字数 ' + ui.stats.words + ' · ' + (labels[ui.saveState] || '已保存');
  }

  function tocHTML() {
    var doc = activeDoc();
    if (!doc) return '<div class="toc-empty">没有打开的文档。</div>';
    if (!ui.headings.length) return '<div class="toc-empty">当前文档还没有标题。<br>使用 <code># 标题</code> 创建后，会显示在这里。</div>';
    return '<nav aria-label="文档大纲">' + ui.headings.map(function (h) {
      var active = ui.activeHeading === h.index;
      return '<button type="button" class="toc-item' + (active ? ' is-active' : '') + '" style="--lvl:' + h.level + '" data-toc-index="' + h.index + '"' + (active ? ' aria-current="location"' : '') + '>' + MTMD.escape(h.text) + '</button>';
    }).join('') + '</nav>';
  }

  function filesPanelShellHTML() {
    return [
      '<div class="files-actions">',
      '  <button type="button" class="btn btn-primary btn-sm" data-action="new-doc">' + icon('plus') + '<span>新建</span></button>',
      '  <button type="button" class="btn btn-sm" data-action="open-file">' + icon('folderOpen') + '<span>打开</span></button>',
      '</div>',
      '<div class="side-search"><span class="side-search-icon">' + icon('search') + '</span><input id="file-search" type="search" placeholder="搜索文档" aria-label="搜索文档" value="' + MTMD.escape(ui.fileSearch) + '" autocomplete="off"></div>',
      '<div class="side-section-label">文档库 · ' + (state.docs.length + MTFiles.library.length) + ' 篇</div><div class="import-hint">MD / PDF / DOCX / ZIP<br>自动载入已授权目录中的配图</div>',
      '<div id="files-list"></div>'
    ].join('');
  }

  // The first library frame needs only filenames. Index the other documents in
  // idle slices instead of parsing the entire library in the input handler.
  let infoQueue=[], queuedDocs=new WeakSet(), indexTask=0, indexNeeded=false;
  const pendingInfo={snippet:'正在读取…',stats:{words:'…'},search:''};
  function indexSlice(deadline) {
    const start=performance.now();
    indexTask=0;
    if(ui.mobileView!=='library' && ui.sidebarPanel!=='files'){
      infoQueue=[]; queuedDocs=new WeakSet();return;
    }
    do {
      const doc=infoQueue.shift();
      if(!doc)break;
      queuedDocs.delete(doc);
      if(!state.docs.includes(doc))continue;
      const info=docInfo(doc);
      for(const button of $$('[data-open-doc="'+doc.id+'"]')) {
        const meta=button.querySelector('.file-meta,.mlib-meta');
        const snippet=button.querySelector('.mlib-snippet');
        if(meta)meta.textContent=(doc.folder||'我的文档')+' · '+info.stats.words+' 字 · '+formatTime(doc.updatedAt);
        if(snippet)snippet.textContent=info.snippet;
      }
    } while(infoQueue.length && performance.now()-start<7 && (!deadline||deadline.timeRemaining()>2));
    if(infoQueue.length)scheduleIndex();
    else if(indexNeeded){
      indexNeeded=false;
      if(ui.sidebarPanel==='files'&&ui.fileSearch)renderSidebarFilesList();
      if(ui.mobileView==='library'&&ui.mobileLibSearch)renderMobileLibraryList();
    }
  }
  function scheduleIndex(){
    if(indexTask)return;
    indexTask=window.requestIdleCallback?requestIdleCallback(indexSlice,{timeout:180}):setTimeout(indexSlice,16);
  }
  function listInfo(doc,searching=false) {
    const cached=libraryInfo.get(doc);
    if(cached && cached.text===doc.content)return cached;
    if(state.docs.length<=6 && doc.content.length<100000)return docInfo(doc);
    if(!queuedDocs.has(doc)){infoQueue.push(doc);queuedDocs.add(doc);scheduleIndex();}
    if(searching)indexNeeded=true;
    return pendingInfo;
  }


  function fileRowHTML(doc) {
    var active = doc.id === state.activeId;
    var words = listInfo(doc).stats.words;
    return '<div class="file-row' + (active ? ' is-active' : '') + '">' +
      '<button type="button" class="file-item' + (active ? ' is-active' : '') + '" data-open-doc="' + MTMD.escape(doc.id) + '"' + (active ? ' aria-current="true"' : '') + '>' +
      '<span class="file-icon">' + icon('fileText') + '</span>' +
      '<span class="file-main"><span class="file-name">' + MTMD.escape(doc.title) + '</span><span class="file-meta">' + MTMD.escape(doc.folder || '我的文档') + ' · ' + words + ' 字 · ' + MTMD.escape(formatTime(doc.updatedAt)) + '</span></span>' +
      '</button>' +
      '<button type="button" class="file-more" data-doc-menu="' + MTMD.escape(doc.id) + '" aria-label="管理 ' + MTMD.escape(doc.title) + '" title="文档操作">' + icon('more') + '</button>' +
      '</div>';
  }

  function filterDocs(query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return state.docs.slice();
    return state.docs.filter(function (d) {
      return d.title.toLowerCase().indexOf(q) >= 0 || String(d.folder || '').toLowerCase().indexOf(q) >= 0 || listInfo(d,true).search.indexOf(q) >= 0;
    });
  }

  function renderSidebarFilesList() {
    var wrap = $('#files-list');
    if (!wrap) return;
    var docs = filterDocs(ui.fileSearch);
    var refs = MTReader.rows(ui.fileSearch);
    if (!refs && !docs.length) {
      wrap.innerHTML = '<div class="files-empty">' + (ui.fileSearch.trim() ? (indexNeeded?'正在搜索…':'没有匹配的文档。') : '文档库为空，点击上方「新建」或「打开」开始。') + '</div>';
      return;
    }
    wrap.innerHTML = refs + docs.map(fileRowHTML).join('');
  }

  function renderSidebar() {
    applySidebarState();
    var body = $('#sidebar-body');
    if (!body) return;
    if (ui.sidebarPanel === 'files') {
      body.innerHTML = filesPanelShellHTML();
      renderSidebarFilesList();
    } else {
      body.innerHTML = tocHTML();
    }
  }

  function editorPlaceholderHTML() {
    return '<div class="doc-placeholder">' +
      '<h1>还没有打开的文档</h1>' +
      '<p>从文档库选择一篇继续写作，或者新建一篇空白 Markdown 文档。所有内容都会保存在本机文档库中。</p>' +
      '<div class="doc-placeholder-actions">' +
      '<button type="button" class="btn btn-primary" data-action="new-doc">' + icon('plus') + '<span>新建文档</span></button>' +
      '<button type="button" class="btn" data-action="open-file">' + icon('folderOpen') + '<span>打开 Markdown、PDF、DOCX 或 ZIP 文件</span></button>' +
      '</div></div>';
  }

  function editingShell(block, index) {
    var type = block ? block.type : 'paragraph';
    var raw = block ? block.raw : '';
    var cls = 'edit-shell edit-shell-' + type;
    if (type === 'heading') cls += ' edit-shell-heading edit-shell-h' + block.level;
    return '<div class="' + cls + '"><textarea class="block-edit" data-edit-index="' + index + '" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="编辑 Markdown 区块">' + MTMD.escape(raw) + '</textarea></div>';
  }

  // One root element per parsed block. Keep unedited DOM (including decoded
  // pictures, SVG and code) alive across editing, preview and settings changes.
  var mounted = null;
  function blockNode(html) {
    var template = document.createElement('template');
    template.innerHTML = html;
    return template.content.firstElementChild;
  }

  function updateReadMode(host) {
    if (mounted.preview === ui.mobilePreview) return;
    mounted.preview = ui.mobilePreview;
    host.querySelectorAll('.md-svg-edit').forEach(function (button) { button.hidden = ui.mobilePreview; });
    host.querySelectorAll('.task-box').forEach(function (button) { button.tabIndex = ui.mobilePreview ? -1 : 0; });
  }

  function patchEditor(host, doc, blocks, ed) {
    var view = mounted;
    if (!view || view.id !== doc.id || !blocks.length || blocks.length !== view.blocks.length) return false;
    if (ed && view.ed === ed && view.shell && view.shell.isConnected && view.blocks === blocks) return true;

    // If parsing changed the structure or the image references, rebuild once
    // so all lists, image bindings and indices are derived from the new text.
    var changes = [];
    if (view.blocks !== blocks) {
      for (var i = 0; i < blocks.length; i++) {
        var old = view.blocks[i], next = blocks[i];
        if (old.type === next.type && old.raw === next.raw) continue;
        if (changes.length >= 12 || /!\[|<img\b/i.test(old.raw) || /!\[|<img\b/i.test(next.raw)) return false;
        changes.push(i);
      }
    }
    if (view.ed) {
      if (!view.shell || view.shell.parentNode !== host) return false;
      if (view.ed.isNew) view.shell.remove();
      else {
        var saved = view.nodes[view.ed.index];
        if (!saved) return false;
        view.shell.replaceWith(saved);
      }
    }
    for (var index of changes) {
      var replacement = blockNode(MTMD.renderBlock(blocks[index], index, { readOnly: false }));
      if (!replacement || view.nodes[index].parentNode !== host) return false;
      view.nodes[index].replaceWith(replacement);
      view.nodes[index] = replacement;
    }
    view.blocks = blocks;
    view.ed = ed;
    view.shell = null;
    if (ed) {
      var node = view.nodes[ed.index];
      var shell = blockNode(editingShell(ed.isNew ? null : blocks[ed.index], ed.index));
      if (ed.isNew) host.insertBefore(shell, node || null);
      else if (node && node.parentNode === host) node.replaceWith(shell);
      else return false;
      view.shell = shell;
    }
    if (changes.length && ui.mobilePreview) view.preview = false;
    updateReadMode(host);
    return true;
  }

  function visibleBlock(index) {
    if (!mounted) return null;
    if (mounted.ed && !mounted.ed.isNew && mounted.ed.index === index) return mounted.shell;
    return mounted.nodes[index];
  }

  // The rendered blocks are in document order. Only measure log2(n) positions.
  function blockNear(top) {
    var lo = 0, hi = mounted.nodes.length;
    while (lo < hi) {
      var mid = (lo + hi) >>> 1;
      var node = visibleBlock(mid);
      if (node && node.getBoundingClientRect().top <= top) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }

  function renderEditor(force) {
    var doc = activeDoc();
    var host = $('#editor-doc');
    if (!host) return;
    var scroll = $('#editor-scroll');
    var keepScroll = scroll ? scroll.scrollTop : 0;
    if (!doc || ui.sourceMode || force) mounted = null;

    if (!doc) {
      host.className = 'editor-doc';
      host.innerHTML = editorPlaceholderHTML();
      return;
    }

    if (ui.sourceMode) {
      var md = MTMD.normalizeMarkdown(doc.content);
      var lineCount = md.split('\n').length;
      var numbers = [];
      for (var n = 1; n <= Math.max(lineCount, 1); n += 1) numbers.push(n);
      host.className = 'editor-doc source-mode';
      host.innerHTML = '<div class="source-badge"><span class="dot"></span><span>源代码模式</span><button type="button" class="find-btn" data-action="toggle-source">返回实时编辑</button></div>' +
        '<div class="source-wrap">' +
        '<pre class="source-gutter' + (state.settings.sourceLineNumbers ? '' : ' is-hidden') + '" id="source-gutter" aria-hidden="true">' + numbers.join('\n') + '</pre>' +
        '<textarea id="source-area" class="source-area" spellcheck="false" wrap="off" autocomplete="off" autocapitalize="off" aria-label="Markdown 源代码">' + MTMD.escape(md) + '</textarea>' +
        '</div>';
      var ta = $('#source-area');
      if (ta) resizeSourceArea(ta);
      if (scroll) scroll.scrollTop = keepScroll;
      return;
    }

    host.className = 'editor-doc' + (ui.mobilePreview ? ' is-preview' : '');
    var ed = ui.editing;
    var blocks = ui.blocks;
    if (patchEditor(host, doc, blocks, ed)) return;
    mounted = null;
    var html = '';
    for (var i = 0; i <= blocks.length; i += 1) {
      if (ed && ed.isNew && ed.index === i) html += editingShell(null, i);
      if (i < blocks.length) {
        if (ed && !ed.isNew && ed.index === i) html += editingShell(blocks[i], i);
        else html += MTMD.renderBlock(blocks[i], i, { readOnly: false });
      }
    }
    if (!blocks.length && !ed) {
      html = '<p class="md-p" data-block="0" data-empty-open="1"><span class="empty-hint">输入 Markdown，或点击这里开始写作…</span></p>';
    }
    MTFiles.fill(host, html, doc.id, showToast);
    if (blocks.length) {
      var nodes = Array.from(host.children);
      var shell = ed ? nodes[ed.index] : null;
      if (ed && ed.isNew) nodes.splice(ed.index, 1);
      else if (ed) nodes[ed.index] = null;
      if (nodes.length === blocks.length) {
        mounted = { id: doc.id, blocks: blocks, nodes: nodes, ed: ed, shell: shell, preview: false };
        updateReadMode(host);
      }
    }
    if (scroll) scroll.scrollTop = keepScroll;
  }

  function makeSnippet(content, parsed) {
    var blocks = parsed || MTMD.parseMarkdown(content);
    var snippet = '';
    for (var i = 0; i < blocks.length && !snippet; i += 1) {
      var b = blocks[i];
      if (b.type === 'paragraph' || b.type === 'blockquote') snippet = MTMD.plainInline(b.text);
      else if (b.type === 'list' && b.items.length) snippet = MTMD.plainInline(b.items[0].text);
      else if (b.type === 'heading' && blocks.length === 1) snippet = MTMD.plainInline(b.text);
    }
    snippet = snippet
      .replace(/\${1,2}[^$]*\${1,2}/g, ' ')
      .replace(/\\[a-zA-Z]+/g, ' ')
      .replace(/[{}^_]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return snippet || '空白文档';
  }

  function renderMobileLibraryList() {
    var list = $('#mobile-lib-list');
    if (!list) return;
    var count = $('#mobile-lib-count');
    if (count) count.textContent = (state.docs.length + MTFiles.library.length) + ' 篇 · 仅保存在本机';
    var docs = filterDocs(ui.mobileLibSearch);
    var refs = MTReader.rows(ui.mobileLibSearch);
    if (!refs && !docs.length) {
      list.innerHTML = '<div class="mobile-empty">' + (ui.mobileLibSearch.trim() ? (indexNeeded?'正在搜索…':'没有找到匹配的文档。') : '文档库还是空的。点击右上角「新建」开始写作，或「导入」打开已有的 Markdown、PDF、DOCX 或 ZIP 文件。') + '</div>';
      return;
    }
    list.innerHTML = refs + docs.map(function (doc) {
      var active = doc.id === state.activeId;
      var snippet = listInfo(doc).snippet;
      var words = listInfo(doc).stats.words;
      return '<div class="mlib-row">' +
        '<button type="button" class="mlib-card' + (active ? ' is-active' : '') + '" data-open-doc="' + MTMD.escape(doc.id) + '">' +
        '<span class="mlib-icon">' + icon('fileText') + '</span>' +
        '<span class="mlib-main"><span class="mlib-name">' + MTMD.escape(doc.title) + '</span><span class="mlib-snippet">' + MTMD.escape(truncate(snippet, 96)) + '</span><span class="mlib-meta">' + MTMD.escape(doc.folder || '我的文档') + ' · ' + words + ' 字 · ' + MTMD.escape(formatTime(doc.updatedAt)) + '</span></span>' +
        '</button>' +
        '<button type="button" class="mlib-more" data-doc-menu="' + MTMD.escape(doc.id) + '" aria-label="管理 ' + MTMD.escape(doc.title) + '">' + icon('more') + '</button>' +
        '</div>';
    }).join('');
  }

  function renderMobileSettings() {
    var body = $('#mset-body');
    if (!body) return;
    body.innerHTML = '<div class="mset-group">' + settingsControlsHTML() + '</div>' +
      '<div class="mset-note">所有设置会立即生效并保存到本机。主题切换会同时适配状态栏与系统明暗。</div>' +
      '<div class="mset-group"><button type="button" class="action-sheet-item" data-action="check-update">' + icon('download') + '<span>检查更新</span></button><div class="menu-sep"></div><button type="button" class="action-sheet-item" data-action="about">' + icon('info') + '<span>关于 MarkText</span></button></div>';
  }

  function renderMobile() {
    var doc = activeDoc();
    var title = $('#mobile-title');
    if (title) title.textContent = doc ? doc.title : 'MarkText';
    var modeBtn = $('#btn-mobile-mode');
    if (modeBtn) {
      var label = ui.mobilePreview ? '切换到编辑' : '切换到预览';
      modeBtn.innerHTML = icon(ui.mobilePreview ? 'edit' : 'eye');
      modeBtn.setAttribute('aria-label', label);
      modeBtn.title = label;
    }
    $$('#mobile-nav .mnav-btn').forEach(function (btn) {
      var key = btn.getAttribute('data-mnav');
      var active = false;
      if (key === 'library') active = ui.mobileView === 'library';
      else if (key === 'settings') active = ui.mobileView === 'settings';
      else if (key === 'editor') active = ui.mobileView === 'editor' && !ui.mobilePreview;
      else if (key === 'preview') active = ui.mobileView === 'editor' && ui.mobilePreview;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });
    if (ui.mobileView === 'library') renderMobileLibraryList();
    if (ui.mobileView === 'settings') renderMobileSettings();
    renderSaveIndicators();
  }

  function renderFindBar() {
    var bar = $('#find-bar');
    if (!bar) return;
    bar.hidden = !ui.find.open;
    if (!ui.find.open) return;
    $('#find-replace-row').hidden = !ui.find.showReplace;
    updateFindCount();
  }

  /* ---------------- Menu & overlays ---------------- */

  var MENU_CATS = [
    { key: 'file', label: '文件', icon: 'file' },
    { key: 'edit', label: '编辑', icon: 'edit' },
    { key: 'paragraph', label: '段落', icon: 'heading' },
    { key: 'format', label: '格式', icon: 'type' },
    { key: 'view', label: '视图', icon: 'eye' },
    { key: 'theme', label: '主题', icon: 'sun' },
    { key: 'help', label: '帮助', icon: 'info' }
  ];

  function cleanItem(item) {
    var out = Object.assign({}, item);
    if (typeof out.label === 'function') out.label = out.label();
    if (typeof out.checked === 'function') out.checked = out.checked();
    if (typeof out.disabled === 'function') out.disabled = out.disabled();
    return out;
  }

  function menuItemsFor(cat) {
    var hasDoc = !!activeDoc();
    var items;
    if (cat === 'file') {
      items = [
        { label: '新建文档', action: 'new-doc', kbd: 'Ctrl+N', icon: 'plus' },
        { label: '打开文件…', action: 'open-file', kbd: 'Ctrl+O', icon: 'folderOpen' },
        { sep: true },
        { label: '保存', action: 'save', kbd: 'Ctrl+S', icon: 'save', disabled: !hasDoc },
        { label: '另存为 Markdown…', action: 'save-as', icon: 'download', disabled: !hasDoc },
        { label: '导出为 HTML', action: 'export-html', icon: 'code', disabled: !hasDoc },
        { label: '打印 / 导出 PDF…', action: 'print-pdf', icon: 'printer', disabled: !hasDoc },
        { sep: true },
        { label: '重命名…', action: 'rename-doc', icon: 'edit3', disabled: !hasDoc },
        { label: '创建副本', action: 'duplicate-doc', icon: 'duplicate', disabled: !hasDoc },
        { label: '删除文档', action: 'delete-doc', icon: 'trash', danger: true, disabled: !hasDoc },
        { label: '关闭当前文档', action: 'close-doc', icon: 'x', disabled: !hasDoc },
        { sep: true },
        { label: '偏好设置…', action: 'preferences', kbd: 'Ctrl+,', icon: 'settings' }
      ];
    } else if (cat === 'edit') {
      items = [
        { label: '撤销', action: 'undo', kbd: 'Ctrl+Z', icon: 'undo', disabled: !hasDoc },
        { label: '重做', action: 'redo', kbd: 'Ctrl+Shift+Z', icon: 'redo', disabled: !hasDoc },
        { sep: true },
        { label: '查找', action: 'find', kbd: 'Ctrl+F', icon: 'search', disabled: !hasDoc },
        { label: '替换', action: 'replace', kbd: 'Ctrl+H', icon: 'edit3', disabled: !hasDoc },
        { sep: true },
        { label: '全选当前编辑框', action: 'select-all', kbd: 'Ctrl+A', icon: 'checkSquare' },
        { label: '复制当前文档 Markdown', action: 'copy-markdown', icon: 'copy', disabled: !hasDoc }
      ];
    } else if (cat === 'paragraph') {
      items = [
        { label: '正文', action: 'paragraph', icon: 'type', disabled: !hasDoc },
        { label: '标题 1', action: 'heading1', kbd: 'Ctrl+1', disabled: !hasDoc },
        { label: '标题 2', action: 'heading2', kbd: 'Ctrl+2', disabled: !hasDoc },
        { label: '标题 3', action: 'heading3', kbd: 'Ctrl+3', disabled: !hasDoc },
        { label: '标题 4', action: 'heading4', kbd: 'Ctrl+4', disabled: !hasDoc },
        { label: '标题 5', action: 'heading5', kbd: 'Ctrl+5', disabled: !hasDoc },
        { label: '标题 6', action: 'heading6', kbd: 'Ctrl+6', disabled: !hasDoc },
        { sep: true },
        { label: '无序列表', action: 'bullet-list', kbd: 'Ctrl+Shift+8', icon: 'list', disabled: !hasDoc },
        { label: '有序列表', action: 'ordered-list', kbd: 'Ctrl+Shift+7', icon: 'listOrdered', disabled: !hasDoc },
        { label: '任务列表', action: 'task-list', kbd: 'Ctrl+Shift+9', icon: 'checkSquare', disabled: !hasDoc },
        { label: '引用块', action: 'quote', kbd: 'Ctrl+Shift+Q', icon: 'quote', disabled: !hasDoc },
        { sep: true },
        { label: '代码围栏', action: 'code-block', kbd: 'Ctrl+Shift+C', icon: 'code', disabled: !hasDoc },
        { label: '数学块', action: 'math-block', icon: 'type', disabled: !hasDoc },
        { label: '表格', action: 'table', icon: 'table', disabled: !hasDoc },
        { label: '水平分割线', action: 'hr', icon: 'minus', disabled: !hasDoc }
      ];
    } else if (cat === 'format') {
      items = [
        { label: '加粗', action: 'fmt-bold', kbd: 'Ctrl+B', icon: 'bold', disabled: !hasDoc },
        { label: '斜体', action: 'fmt-italic', kbd: 'Ctrl+I', icon: 'italic', disabled: !hasDoc },
        { label: '删除线', action: 'fmt-strike', icon: 'strike', disabled: !hasDoc },
        { label: '行内代码', action: 'fmt-code', kbd: 'Ctrl+`', icon: 'code', disabled: !hasDoc },
        { sep: true },
        { label: '链接…', action: 'fmt-link', kbd: 'Ctrl+K', icon: 'link', disabled: !hasDoc },
        { label: '图片…', action: 'fmt-image', icon: 'image', disabled: !hasDoc },
        { sep: true },
        { label: '清除行内格式', action: 'fmt-clear', icon: 'x', disabled: !hasDoc }
      ];
    } else if (cat === 'view') {
      items = [
        { label: '源代码模式', action: 'toggle-source', kbd: 'Ctrl+E', icon: 'code', checked: function () { return ui.sourceMode; }, disabled: !hasDoc },
        { label: '显示侧边栏', action: 'toggle-sidebar', kbd: 'Ctrl+Shift+L', icon: 'sidebar', checked: function () { return !ui.sidebarCollapsed && !ui.focusMode; } },
        { label: '专注模式', action: 'toggle-focus', icon: 'focus', checked: function () { return ui.focusMode; } },
        { sep: true },
        { label: '放大', action: 'zoom-in', kbd: 'Ctrl+=', icon: 'zoomIn' },
        { label: '缩小', action: 'zoom-out', kbd: 'Ctrl+-', icon: 'zoomOut' },
        { label: '重置缩放', action: 'zoom-reset', kbd: 'Ctrl+0', icon: 'search' },
        { sep: true },
        { label: '切换全屏', action: 'toggle-fullscreen', kbd: 'F11', icon: 'fullscreen' }
      ];
    } else if (cat === 'theme') {
      items = [
        { label: '浅色', action: 'theme-light', icon: 'sun', checked: function () { return state.settings.theme === 'light'; } },
        { label: '深色', action: 'theme-dark', icon: 'moon', checked: function () { return state.settings.theme === 'dark'; } },
        { label: '跟随系统', action: 'theme-system', icon: 'monitor', checked: function () { return state.settings.theme === 'system'; } }
      ];
    } else {
      items = [
        { label: '键盘快捷键', action: 'shortcuts', icon: 'keyboard' },
        { label: 'Markdown 参考', action: 'markdown-ref', icon: 'book' },
        { sep: true },
        { label: '检查更新…', action: 'check-update', icon: 'download' },
        { label: '关于 MarkText', action: 'about', icon: 'info' }
      ];
    }
    return items.map(cleanItem);
  }

  function menuItemsHTML() {
    var items = menuItemsFor(ui.menuCat);
    var html = '';
    items.forEach(function (item) {
      if (item.sep) { html += '<div class="menu-sep" role="separator"></div>'; return; }
      var label = typeof item.label === 'function' ? item.label() : item.label;
      var checked = typeof item.checked === 'function' ? item.checked() : item.checked;
      var disabled = typeof item.disabled === 'function' ? item.disabled() : item.disabled;
      html += '<button type="button" class="menu-item' + (checked ? ' is-checked' : '') + (item.danger ? ' is-danger' : '') + '" role="menuitem" data-action="' + MTMD.escape(item.action) + '"' + (item.arg ? ' data-arg="' + MTMD.escape(item.arg) + '"' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="menu-item-icon">' + (item.icon ? icon(item.icon) : '') + '</span>' +
        '<span class="menu-item-label">' + MTMD.escape(label) + '</span>' +
        (item.kbd ? '<span class="menu-item-kbd">' + MTMD.escape(item.kbd) + '</span>' : '') +
        (checked ? '<span class="menu-item-check">' + icon('check') + '</span>' : '') +
        '</button>';
      if (ui.menuCat === 'file' && item.action === 'open-file' && state.docs.length) {
        var recent = state.docs.slice(0, 4);
        html += '<div class="menu-heading">最近使用</div><div class="recent-mini">' + recent.map(function (d) {
          return '<button type="button" class="recent-mini-item" data-open-doc="' + MTMD.escape(d.id) + '">' + icon('fileText') + '<span>' + MTMD.escape(d.title) + '</span></button>';
        }).join('') + '</div><div class="menu-sep" role="separator"></div>';
      }
    });
    return html;
  }

  function menuHTML() {
    var cats = MENU_CATS.map(function (c) {
      var active = c.key === ui.menuCat;
      return '<button type="button" class="menu-cat' + (active ? ' is-active' : '') + '" data-menu-cat="' + c.key + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + icon(c.icon) + '<span>' + MTMD.escape(c.label) + '</span></button>';
    }).join('');
    return '<div class="menu-overlay" data-overlay-backdrop="1">' +
      '<section class="menu-sheet" tabindex="-1" role="dialog" aria-modal="true" aria-label="MarkText 主菜单">' +
      '<div class="menu-main"><nav class="menu-cats" aria-label="菜单分类">' + cats + '</nav><div class="menu-items" id="menu-items" role="menu">' + menuItemsHTML() + '</div></div>' +
      '<div class="menu-foot"><span>MarkText 复刻版 · 本地自动保存</span><button type="button" class="menu-foot-close" data-modal-close>关闭 (Esc)</button></div>' +
      '</section></div>';
  }

  function renderMenuContent() {
    var root = $('#overlay-root');
    if (!root || !ui.menuOpen) return;
    $$('.menu-cat', root).forEach(function (btn) {
      var active = btn.getAttribute('data-menu-cat') === ui.menuCat;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var items = $('#menu-items', root);
    if (items) items.innerHTML = menuItemsHTML();
  }

  function segControl(setting, current, options, ariaLabel) {
    return '<div class="seg" role="group" aria-label="' + MTMD.escape(ariaLabel) + '">' + options.map(function (o) {
      var active = String(current) === String(o.value);
      return '<button type="button" data-setting="' + MTMD.escape(setting) + '" data-value="' + MTMD.escape(String(o.value)) + '" class="' + (active ? 'is-active' : '') + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + MTMD.escape(o.label) + '</button>';
    }).join('') + '</div>';
  }

  function stepperControl(setting, display, ariaLabel) {
    return '<div class="stepper" role="group" aria-label="' + MTMD.escape(ariaLabel) + '">' +
      '<button type="button" data-setting-step="' + MTMD.escape(setting) + '" data-delta="-1" aria-label="减小' + MTMD.escape(ariaLabel) + '">−</button>' +
      '<span data-setting-value="' + MTMD.escape(setting) + '">' + MTMD.escape(display) + '</span>' +
      '<button type="button" data-setting-step="' + MTMD.escape(setting) + '" data-delta="1" aria-label="增大' + MTMD.escape(ariaLabel) + '">+</button>' +
      '</div>';
  }

  function selectControl(setting, current, options, ariaLabel) {
    return '<select class="select-input" data-setting-select="' + MTMD.escape(setting) + '" aria-label="' + MTMD.escape(ariaLabel) + '">' + options.map(function (o) {
      return '<option value="' + MTMD.escape(String(o.value)) + '"' + (String(current) === String(o.value) ? ' selected' : '') + '>' + MTMD.escape(o.label) + '</option>';
    }).join('') + '</select>';
  }

  function switchControl(setting, checked, ariaLabel) {
    return '<button type="button" class="switch" role="switch" aria-checked="' + (checked ? 'true' : 'false') + '" aria-label="' + MTMD.escape(ariaLabel) + '" data-setting-switch="' + MTMD.escape(setting) + '"></button>';
  }

  function formRow(label, hint, controlHTML) {
    return '<div class="form-row"><div class="form-row-info"><div class="form-label">' + MTMD.escape(label) + '</div><div class="form-hint">' + MTMD.escape(hint) + '</div></div><div class="form-control">' + controlHTML + '</div></div>';
  }

  function settingsControlsHTML() {
    var s = state.settings;
    return [
      formRow('主题', '浅色、深色或跟随系统', segControl('theme', s.theme, [{ value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }, { value: 'system', label: '跟随系统' }], '主题')),
      formRow('编辑器字号', '正文与列表的基础字号', stepperControl('fontSize', s.fontSize + 'px', '字号')),
      formRow('行高', '正文行间距', stepperControl('lineHeight', formatLineHeight(s.lineHeight), '行高')),
      formRow('编辑器字体', '界面与正文使用的字体', selectControl('fontFamily', s.fontFamily, [{ value: 'Open Sans', label: 'Open Sans' }, { value: 'system', label: '系统无衬线' }, { value: 'serif', label: '衬线字体' }], '编辑器字体')),
      formRow('编辑器行宽', '正文内容区域的最大宽度', selectControl('editorWidth', s.editorWidth, [{ value: 680, label: '窄 · 680 px' }, { value: 800, label: '标准 · 800 px' }, { value: 900, label: '宽 · 900 px' }, { value: 1000, label: '超宽 · 1000 px' }], '编辑器行宽')),
      formRow('自动保存', '关闭后仅在 Ctrl+S 或切换文档时保存', switchControl('autoSave', s.autoSave, '自动保存')),
      formRow('Tab 缩进', 'Tab 键插入的空格数', segControl('tabSize', s.tabSize, [{ value: 2, label: '2 空格' }, { value: 4, label: '4 空格' }], 'Tab 缩进')),
      formRow('源代码行号', '在源代码模式显示行号', switchControl('sourceLineNumbers', s.sourceLineNumbers, '源代码行号'))
    ].join('');
  }

  function modalWrap(title, bodyHtml, footHtml, opts) {
    var options = opts || {};
    return '<div class="modal-overlay" data-overlay-backdrop="1">' +
      '<div class="modal' + (options.wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">' +
      '<div class="modal-head"><h2 class="modal-title" id="modal-title">' + MTMD.escape(title) + '</h2><button type="button" class="icon-btn" data-modal-close aria-label="关闭" title="关闭">' + icon('x') + '</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="modal-foot">' + footHtml + '</div>' : '') +
      '</div></div>';
  }

  function findDocById(id) {
    for (var i = 0; i < state.docs.length; i += 1) if (state.docs[i].id === id) return state.docs[i];
    return null;
  }

  function shortcutsHTML() {
    var rows = [
      ['新建文档', 'Ctrl + N'], ['打开 / 导入 Markdown、PDF、DOCX 或 ZIP 文件', 'Ctrl + O'], ['保存到文档库', 'Ctrl + S'],
      ['实时编辑 / 源代码模式', 'Ctrl + E'], ['查找', 'Ctrl + F'], ['替换', 'Ctrl + H'],
      ['主菜单', 'Ctrl + Shift + P'], ['显示 / 隐藏侧边栏', 'Ctrl + Shift + L'],
      ['标题 1 – 6', 'Ctrl + 1 … 6'], ['加粗 / 斜体 / 链接', 'Ctrl + B / I / K'],
      ['无序 / 有序 / 任务列表', 'Ctrl + Shift + 8 / 7 / 9'], ['引用块', 'Ctrl + Shift + Q'],
      ['代码围栏', 'Ctrl + Shift + C'], ['放大 / 缩小 / 重置缩放', 'Ctrl + = / - / 0'],
      ['完成当前区块编辑', 'Esc'], ['新建段落', 'Enter（编辑区块时）'], ['区块内换行', 'Shift + Enter']
    ];
    return '<table class="kbd-table"><tbody>' + rows.map(function (r) {
      return '<tr><td>' + MTMD.escape(r[0]) + '</td><td>' + MTMD.escape(r[1]) + '</td></tr>';
    }).join('') + '</tbody></table><p class="form-hint" style="margin-top:10px">在安卓端，可使用底部「编辑 / 预览」切换、格式工具栏与系统返回键。</p>';
  }

  function markdownRefHTML() {
    return [
      '<h3>标题</h3><p>行首输入 <code># 标题</code> 到 <code>###### 标题</code>，分别对应一到六级标题。</p>',
      '<h3>行内格式</h3><table class="md-ref-table"><thead><tr><th>效果</th><th>Markdown 写法</th></tr></thead><tbody>',
      '<tr><td><strong>加粗</strong></td><td><code>**文字**</code></td></tr>',
      '<tr><td><em>斜体</em></td><td><code>*文字*</code></td></tr>',
      '<tr><td><del>删除线</del></td><td><code>~~文字~~</code></td></tr>',
      '<tr><td><code>行内代码</code></td><td><code>`代码`</code></td></tr>',
      '<tr><td>链接与图片</td><td><code>[文字](https://…)</code> / <code>![说明](图片地址)</code></td></tr>',
      '<tr><td>数学公式</td><td><code>$E = mc^2$</code> 或 <code>$$ … $$</code></td></tr>',
      '</tbody></table>',
      '<h3>块级元素</h3>',
      '<ul><li>引用：行首加 <code>&gt; </code></li><li>无序列表：<code>- 项目</code>；有序列表：<code>1. 项目</code>；任务列表：<code>- [ ] 待办</code></li>',
      '<li>代码块：使用三个反引号包裹，可标注语言，例如 <code>```javascript</code></li>',
      '<li>表格：用竖线 <code>|</code> 分列，第二行使用 <code>---</code> 分隔表头</li>',
      '<li>分割线：单独一行 <code>---</code></li></ul>',
      '<p class="form-hint">单击任意区块即可查看并编辑它的 Markdown 原文；按 Esc 或点击空白处回到排版视图。</p>'
    ].join('');
  }

  /* ---------------- Update center (desktop Node + Android bridge) ---------------- */

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }

  function updateModalHTML() {
    var u = ui.update;
    var body = '';
    var foot = '';
    if (u.status === 'checking') {
      body = '<span class="update-spinner" aria-hidden="true"></span>' +
        '<p class="update-title">正在检查更新…</p>' +
        '<p class="form-hint">正在连接 GitHub 更新通道</p>';
      foot = '<button type="button" class="btn" data-modal-close>取消</button>';
    } else if (u.status === 'uptodate') {
      body = '<span class="update-icon">' + icon('check') + '</span>' +
        '<p class="update-title">当前已是最新版本</p>' +
        '<p class="form-hint">当前版本 ' + MTMD.escape(u.currentVersion || APP_VERSION) + '</p>';
      foot = '<button type="button" class="btn btn-primary" data-modal-close>好的</button>';
    } else if (u.status === 'available') {
      var notes = Array.isArray(u.notes) && u.notes.length
        ? '<ul class="update-notes">' + u.notes.map(function (note) { return '<li>' + MTMD.escape(note) + '</li>'; }).join('') + '</ul>'
        : '';
      body = '<span class="update-icon">' + icon('download') + '</span>' +
        '<p class="update-title">发现新版本 ' + MTMD.escape(u.latestVersion || '') + '</p>' +
        '<p class="form-hint">当前版本 ' + MTMD.escape(u.currentVersion || APP_VERSION) + (u.size ? ' · 更新包约 ' + formatBytes(u.size) : '') + '</p>' + notes;
      foot = '<button type="button" class="btn" data-modal-close>稍后</button>' +
        '<button type="button" class="btn btn-primary" data-update-action="install">下载并安装</button>';
    } else if (u.status === 'downloading') {
      var percent = Math.max(0, Math.min(100, Math.round(Number(u.percent) || 0)));
      body = '<p class="update-title">正在下载更新… ' + percent + '%</p>' +
        '<div class="update-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '" aria-label="更新包下载进度"><span style="width:' + percent + '%"></span></div>' +
        '<p class="form-hint">下载完成后会自动校验并调起系统安装程序。</p>';
      foot = '';
    } else if (u.status === 'installing') {
      body = '<span class="update-spinner" aria-hidden="true"></span>' +
        '<p class="update-title">正在下载并安装更新…</p>' +
        '<p class="form-hint">请保持网络连接，安装完成后界面会自动重新加载。</p>';
      foot = '';
    } else if (u.status === 'installed') {
      body = '<span class="update-icon">' + icon('check') + '</span>' +
        '<p class="update-title">更新已安装</p>' +
        '<p class="form-hint">正在重新加载新版界面…</p>';
      foot = '';
    } else if (u.status === 'launcher') {
      body = '<span class="update-icon">' + icon('check') + '</span>' +
        '<p class="update-title">更新包已下载并通过校验</p>' +
        '<p class="form-hint">已调起系统安装界面，请点击「安装」完成更新；安装完成后重新打开 MarkText 即可使用新版本。</p>';
      foot = '<button type="button" class="btn btn-primary" data-modal-close>知道了</button>';
    } else {
      body = '<span class="update-icon update-icon-error">' + icon('info') + '</span>' +
        '<p class="update-title">更新未完成</p>' +
        '<p class="form-hint update-error">' + MTMD.escape(u.error || '请稍后重试') + '</p>';
      foot = '<button type="button" class="btn" data-modal-close>关闭</button>' +
        '<button type="button" class="btn btn-primary" data-update-action="retry">重试</button>';
    }
    return modalWrap('检查更新', '<div class="update-box" role="status" aria-live="polite">' + body + '</div>', foot);
  }

  function setUpdateError(message) {
    ui.update = Object.assign({}, ui.update, { status: 'error', error: message || '请稍后重试' });
    if (ui.modal && ui.modal.type === 'update') renderOverlay();
  }

  async function desktopCheckUpdate() {
    try {
      var res = await fetch('/api/update/check', { cache: 'no-store' });
      var data = await res.json();
      if (!(ui.modal && ui.modal.type === 'update')) return;
      if (!data || !data.ok) {
        setUpdateError((data && data.message) || '无法连接更新服务器，请检查网络后重试');
        return;
      }
      ui.update = Object.assign({}, ui.update, {
        status: data.available ? 'available' : 'uptodate',
        currentVersion: data.currentVersion || APP_VERSION,
        latestVersion: data.latestVersion || data.currentVersion || APP_VERSION,
        notes: Array.isArray(data.notes) ? data.notes : [],
        size: Number(data.size) || 0,
        publishedAt: data.publishedAt || '',
        error: ''
      });
      renderOverlay();
      focusModal();
    } catch (err) {
      if (ui.modal && ui.modal.type === 'update') setUpdateError('无法连接更新服务器，请检查网络后重试');
    }
  }

  async function desktopInstallUpdate() {
    if (!(ui.modal && ui.modal.type === 'update')) return;
    var targetVersion = ui.update.latestVersion;
    ui.update = Object.assign({}, ui.update, { status: 'installing', error: '' });
    renderOverlay();
    try {
      var res = await fetch('/api/update/install', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version: targetVersion })
      });
      var data = await res.json();
      if (!(ui.modal && ui.modal.type === 'update')) return;
      if (data && data.ok) {
        ui.update = Object.assign({}, ui.update, { status: 'installed', latestVersion: data.version || targetVersion, error: '' });
        renderOverlay();
        showToast('更新已安装，正在重新加载界面');
        setTimeout(function () { window.location.reload(); }, 1100);
      } else {
        setUpdateError((data && data.message) || '更新安装失败，请稍后重试');
      }
    } catch (err) {
      if (ui.modal && ui.modal.type === 'update') setUpdateError('更新安装失败，请稍后重试');
    }
  }

  function androidCheckUpdate() {
    try {
      window.AndroidBridge.checkForUpdate();
    } catch (err) {
      setUpdateError('无法启动更新检查，请重试');
    }
  }

  function androidStartUpdate() {
    if (!(ui.modal && ui.modal.type === 'update')) return;
    ui.update = Object.assign({}, ui.update, { status: 'downloading', percent: 0, error: '' });
    renderOverlay();
    try {
      window.AndroidBridge.startUpdate();
    } catch (err) {
      setUpdateError('无法开始下载更新，请重试');
    }
  }

  function checkForUpdates() {
    ui.update = { status: 'checking', currentVersion: '', latestVersion: '', notes: [], size: 0, error: '', percent: 0 };
    openModal({ type: 'update' });
    if (hasAndroidUpdateBridge()) androidCheckUpdate();
    else void desktopCheckUpdate();
  }

  function handleUpdateAction(action) {
    if (action === 'retry') {
      ui.update = { status: 'checking', currentVersion: '', latestVersion: '', notes: [], size: 0, error: '', percent: 0 };
      renderOverlay();
      focusModal();
      if (hasAndroidUpdateBridge()) androidCheckUpdate();
      else void desktopCheckUpdate();
    } else if (action === 'install') {
      if (hasAndroidUpdateBridge()) androidStartUpdate();
      else void desktopInstallUpdate();
    }
  }

  function handleUpdateEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    var state = ev.state || ev.type || '';
    var next = Object.assign({}, ui.update, { error: '' });
    if (state === 'checking') next.status = 'checking';
    else if (state === 'available') {
      next.status = 'available';
      next.currentVersion = ev.currentVersion || next.currentVersion || '';
      next.latestVersion = ev.version || ev.latestVersion || '';
      next.notes = Array.isArray(ev.notes) ? ev.notes : (typeof ev.notes === 'string' && ev.notes ? ev.notes.split(/\r?\n/).filter(Boolean) : []);
      next.size = Number(ev.size) || 0;
    } else if (state === 'uptodate') {
      next.status = 'uptodate';
      next.currentVersion = ev.currentVersion || next.currentVersion || '';
      next.latestVersion = ev.latestVersion || next.currentVersion;
    } else if (state === 'downloading') {
      next.status = 'downloading';
      next.percent = Number(ev.percent) || 0;
    } else if (state === 'installing') next.status = 'installing';
    else if (state === 'launcher') next.status = 'launcher';
    else if (state === 'installed') next.status = 'installed';
    else if (state === 'error') {
      next.status = 'error';
      next.error = ev.message || '请稍后重试';
    } else return;
    ui.update = next;
    if (ui.modal && ui.modal.type === 'update') {
      renderOverlay();
      focusModal();
    } else if (next.status === 'available') {
      showToast('发现新版本 ' + next.latestVersion + '，请在「帮助 → 检查更新」中安装');
    } else if (next.status === 'launcher') {
      showToast('更新包已下载并通过校验，请在系统安装界面完成安装');
    }
  }

  function modalHTML(m) {
    if (m.type === 'update') return updateModalHTML();
    if (m.type === 'rename') {
      var doc = findDocById(m.docId);
      if (!doc) return '';
      return modalWrap('重命名文档',
        '<div class="modal-field"><label for="rename-input">文件名</label><input id="rename-input" class="text-input" type="text" value="' + MTMD.escape(doc.title) + '" autocomplete="off" spellcheck="false" maxlength="180"></div>' +
        '<p class="form-hint">文件名会显示在侧栏、面包屑与导出文件名中；未填写扩展名时会自动补全 .md。</p>',
        '<button type="button" class="btn" data-modal-close>取消</button><button type="button" class="btn btn-primary" data-modal-action="rename-confirm">确定</button>');
    }
    if (m.type === 'delete') {
      var del = findDocById(m.docId);
      if (!del) return '';
      return modalWrap('删除文档',
        '<p>确定删除「<strong>' + MTMD.escape(del.title) + '</strong>」吗？</p><p class="form-hint">文档会从本地文档库中移除，且无法撤销。</p>',
        '<button type="button" class="btn" data-modal-close>取消</button><button type="button" class="btn btn-danger" data-modal-action="delete-confirm">删除</button>');
    }
    if (m.type === 'settings') {
      return modalWrap('偏好设置',
        '<div class="settings-controls">' + settingsControlsHTML() + '</div>',
        '<button type="button" class="btn btn-primary" data-modal-close>完成</button>');
    }
    if (m.type === 'about') {
      return modalWrap('关于 MarkText',
        '<div class="about-logo">' + icon('fileText') + '</div>' +
        '<h3 class="about-name">MarkText 复刻版</h3>' +
        '<p class="about-ver">版本 ' + APP_VERSION + ' · 参考原生 MarkText 0.24.0</p>' +
        '<p>这是一个按原生 MarkText 的界面与交互方式复刻的本地 Markdown 编辑器，同一套代码同时运行在 MiniMax Code 电脑端（Mini App）和安卓端离线 APK 中。</p>' +
        '<p>支持实时排版编辑、源代码模式、左侧大纲、文档库、查找替换、明暗主题、数学公式与 SVG 图示排版，以及导出 HTML / PDF / Markdown；并通过 GitHub 更新通道检查、下载和安装新版本。文档只保存在你的设备上。</p>' +
        '<p class="form-hint">本项目与 MarkText 官方无关；界面与使用方式参考原生 MarkText，未包含任何自定义 SVG 扩展。</p>',
        '<button type="button" class="btn btn-primary" data-modal-close>好的</button>');
    }
    if (m.type === 'shortcuts') {
      return modalWrap('键盘快捷键', shortcutsHTML(), '<button type="button" class="btn btn-primary" data-modal-close>关闭</button>', { wide: true });
    }
    if (m.type === 'markdown') {
      return modalWrap('Markdown 参考', markdownRefHTML(), '<button type="button" class="btn btn-primary" data-modal-close>关闭</button>', { wide: true });
    }
    if (m.type === 'doc-actions') {
      var target = findDocById(m.docId);
      if (!target) return '';
      var active = target.id === state.activeId;
      var row = function (act, ic, label, danger) {
        return '<button type="button" class="action-sheet-item' + (danger ? ' is-danger' : '') + '" data-doc-action="' + act + '" data-doc-id="' + MTMD.escape(target.id) + '">' + icon(ic) + '<span>' + MTMD.escape(label) + '</span></button>';
      };
      return '<div class="modal-overlay" data-overlay-backdrop="1"><div class="modal" role="dialog" aria-modal="true" aria-label="文档操作" tabindex="-1">' +
        '<div class="modal-head"><h2 class="modal-title" id="modal-title">' + MTMD.escape(target.title) + '</h2><button type="button" class="icon-btn" data-modal-close aria-label="关闭">' + icon('x') + '</button></div>' +
        '<div class="modal-body" style="padding:8px">' +
        (active ? '' : row('open', 'folderOpen', '打开文档')) +
        row('rename', 'edit3', '重命名…') +
        row('save-as', 'download', '另存为 Markdown…') +
        row('export-html', 'code', '导出为 HTML') +
        row('delete', 'trash', '删除文档', true) +
        '</div></div></div>';
    }
    if (m.type === 'more') {
      var docNow = activeDoc();
      var item = function (act, ic, label, danger) {
        return '<button type="button" class="action-sheet-item' + (danger ? ' is-danger' : '') + '" data-action="' + act + '">' + icon(ic) + '<span>' + MTMD.escape(label) + '</span></button>';
      };
      return '<div class="modal-overlay" data-overlay-backdrop="1"><div class="modal" role="dialog" aria-modal="true" aria-label="更多操作" tabindex="-1">' +
        '<div class="modal-head"><h2 class="modal-title" id="modal-title">更多操作</h2><button type="button" class="icon-btn" data-modal-close aria-label="关闭">' + icon('x') + '</button></div>' +
        '<div class="modal-body" style="padding:8px">' +
        (docNow ? item('save-as', 'download', '另存为 Markdown…') + item('export-html', 'code', '导出为 HTML') + item('print-pdf', 'printer', '打印 / 导出 PDF…') + '<div class="menu-sep"></div>' : '') +
        item('replace', 'search', '查找与替换') +
        (docNow ? item('toggle-source', 'code', ui.sourceMode ? '退出源代码模式' : '源代码模式') : '') +
        (docNow ? item('rename-doc', 'edit3', '重命名…') : '') +
        (docNow ? item('delete-doc', 'trash', '删除文档', true) : '') +
        '<div class="menu-sep"></div>' +
        item('preferences', 'settings', '偏好设置…') +
        item('check-update', 'download', '检查更新…') +
        item('about', 'info', '关于 MarkText') +
        '</div></div></div>';
    }
    return '';
  }

  function renderOverlay() {
    var root = $('#overlay-root');
    if (!root) return;
    if (ui.menuOpen) root.innerHTML = menuHTML();
    else if (ui.modal) root.innerHTML = modalHTML(ui.modal);
    else root.innerHTML = '';
    var btn = $('#btn-menu');
    if (btn) btn.setAttribute('aria-expanded', ui.menuOpen ? 'true' : 'false');
  }

  function focusModal() {
    var root = $('#overlay-root');
    if (!root) return;
    if (ui.modal && ui.modal.type === 'rename') {
      var input = $('#rename-input');
      if (input) {
        input.focus();
        var dot = input.value.lastIndexOf('.');
        if (dot > 0) input.setSelectionRange(0, dot); else input.select();
        return;
      }
    }
    var modal = root.querySelector('.modal');
    if (modal) modal.focus({ preventScroll: true });
  }

  function openMenu(cat) {
    closePopover();
    if (!ui.menuOpen && !ui.modal) overlayReturnFocus = document.activeElement;
    ui.modal = null;
    ui.menuOpen = true;
    if (cat) ui.menuCat = cat;
    renderOverlay();
    requestAnimationFrame(function () {
      var el = $('#overlay-root .menu-cat.is-active') || $('#overlay-root .menu-sheet');
      if (el) el.focus({ preventScroll: true });
    });
  }

  function closeMenu() {
    ui.menuOpen = false;
    renderOverlay();
    restoreOverlayFocus();
  }

  function openModal(modal) {
    closePopover();
    if (!ui.menuOpen && !ui.modal) overlayReturnFocus = document.activeElement;
    ui.menuOpen = false;
    ui.modal = modal;
    renderOverlay();
    focusModal();
  }

  function closeModal() {
    ui.modal = null;
    if (ui.menuOpen) ui.menuOpen = false;
    renderOverlay();
    restoreOverlayFocus();
  }

  function closeOverlays() {
    var had = ui.menuOpen || ui.modal;
    ui.menuOpen = false;
    ui.modal = null;
    renderOverlay();
    if (had) restoreOverlayFocus();
  }

  function restoreOverlayFocus() {
    if (ui.menuOpen || ui.modal) return;
    var el = overlayReturnFocus;
    overlayReturnFocus = null;
    if (el && document.body.contains(el) && typeof el.focus === 'function') {
      try { el.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  function trapFocus(e, root) {
    var focusables = $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root).filter(function (el) { return el.offsetParent !== null; });
    if (!focusables.length) { e.preventDefault(); return; }
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  }

  /* ---------------- Stats popover ---------------- */

  function toggleStatsPopover(e) {
    e.stopPropagation();
    var holder = $('#popover-root');
    if (!holder) return;
    if (holder.innerHTML) { closePopover(); return; }
    var s = ui.stats;
    holder.innerHTML = '<div class="popover" role="dialog" aria-label="文档统计">' +
      '<div class="stat-row"><span>字数</span><strong>' + s.words + '</strong></div>' +
      '<div class="stat-row"><span>字符数</span><strong>' + s.characters + '</strong></div>' +
      '<div class="stat-row"><span>字符数（含空格）</span><strong>' + s.charactersWithSpaces + '</strong></div>' +
      '<div class="stat-row"><span>段落数</span><strong>' + s.paragraphs + '</strong></div>' +
      '</div>';
    var pop = $('.popover', holder);
    var btn = $('#btn-stats');
    var rect = btn.getBoundingClientRect();
    var w = pop.offsetWidth;
    var h = pop.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, Math.max(8, rect.left));
    var top = rect.bottom + 6;
    if (top + h > window.innerHeight - 8) top = rect.top - h - 6;
    pop.style.left = left + 'px';
    pop.style.top = Math.max(8, top) + 'px';
    btn.setAttribute('aria-expanded', 'true');
  }

  function closePopover() {
    var holder = $('#popover-root');
    if (holder) holder.innerHTML = '';
    var btn = $('#btn-stats');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  /* ---------------- Toast ---------------- */

  function showToast(message, ms) {
    var region = $('#toast-region');
    if (!region) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    region.appendChild(el);
    while (region.children.length > 3) region.removeChild(region.firstElementChild);
    requestAnimationFrame(function () { el.classList.add('is-show'); });
    var live = $('#sr-live');
    if (live) live.textContent = message;
    setTimeout(function () {
      el.classList.remove('is-show');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, typeof ms === 'number' ? ms : 2200);
  }

  /* ---------------- Settings ---------------- */

  function syncSettingsControls(root) {
    if (!root) return;
    var s = state.settings;
    $$('[data-setting]', root).forEach(function (btn) {
      var key = btn.getAttribute('data-setting');
      var active = String(s[key]) === btn.getAttribute('data-value');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $$('[data-setting-value]', root).forEach(function (el) {
      var key = el.getAttribute('data-setting-value');
      if (key === 'fontSize') el.textContent = s.fontSize + 'px';
      else if (key === 'lineHeight') el.textContent = formatLineHeight(s.lineHeight);
    });
    $$('[data-setting-select]', root).forEach(function (sel) {
      var key = sel.getAttribute('data-setting-select');
      sel.value = String(s[key]);
    });
    $$('[data-setting-switch]', root).forEach(function (btn) {
      var key = btn.getAttribute('data-setting-switch');
      btn.setAttribute('aria-checked', s[key] ? 'true' : 'false');
    });
  }

  function syncAllSettingsControls() {
    syncSettingsControls($('#overlay-root'));
    syncSettingsControls($('#mset-body'));
  }

  function updateSetting(key, value) {
    var prev = state.settings;
    var patch = {};
    patch[key] = value;
    var next = normalizeSettings(Object.assign({}, prev, patch));
    if (next[key] === prev[key]) { syncAllSettingsControls(); return; }
    state.settings = next;
    applySettings();
    syncAllSettingsControls();
    refreshAfterSettingChange(key, prev, next);
    settingsQueue = settingsQueue.then(async function () {
      try {
        var saved = await persistSettings(state.settings);
        if (state.settings === next) {
          state.settings = normalizeSettings(saved, next);
          applySettings();
          syncAllSettingsControls();
        }
      } catch (err) {
        console.error('settings save failed', err);
        if (state.settings === next) {
          state.settings = prev;
          applySettings();
          syncAllSettingsControls();
          showToast('设置保存失败，已恢复原设置');
        }
      }
    });
  }

  function refreshAfterSettingChange(key, prev, next) {
    if (key === 'autoSave' && next.autoSave && dirtyCounter > savedCounter) scheduleSave(100);
    if (key === 'sourceLineNumbers') {
      var gutter = $('#source-gutter');
      if (gutter) gutter.classList.toggle('is-hidden', !next.sourceLineNumbers);
    }
    if (key === 'theme') {
      // Menu checkmarks refresh if a menu is somehow open; modal/mobile controls already synced.
    }
  }

  function handleSettingStep(key, delta) {
    var current = Number(state.settings[key]) || 0;
    if (key === 'fontSize') updateSetting('fontSize', Math.round(current + delta));
    else if (key === 'lineHeight') updateSetting('lineHeight', Math.round((current + delta * 0.1) * 10) / 10);
  }

  /* ---------------- Editor interactions ---------------- */

  function autoResize(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, 22) + 'px';
  }

  function resizeSourceArea(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, 420) + 'px';
  }

  function updateSourceGutter(text) {
    var gutter = $('#source-gutter');
    if (!gutter) return;
    var count = Math.max(1, String(text).split('\n').length);
    if (gutter.dataset.count === String(count)) return;
    gutter.dataset.count = String(count);
    var lines = [];
    for (var i = 1; i <= count; i += 1) lines.push(i);
    gutter.textContent = lines.join('\n');
  }

  function editingTextarea() {
    return ui.editingEl && document.body.contains(ui.editingEl) ? ui.editingEl : $('#editor-doc .block-edit');
  }

  function sourceTextarea() {
    return ui.sourceMode ? $('#source-area') : null;
  }

  function startEditing(index, options) {
    var opts = options || {};
    if (!activeDoc() || ui.mobilePreview || ui.sourceMode) return false;
    if (ui.editing) {
      if (ui.editing.index === index && !ui.editing.isNew && opts.isNew !== true) {
        focusEditing(opts.caret, false);
        return true;
      }
      commitEditing();
    }
    ui.editing = { index: index, isNew: !!opts.isNew, caret: opts.caret === undefined ? 'end' : opts.caret };
    ui.editingEl = null;
    ui.currentBlock = Math.min(index, Math.max(0, ui.blocks.length - 1));
    renderEditor();
    var ta = mounted?.shell?.firstElementChild || $('#editor-doc .block-edit');
    if (!ta) { ui.editing = null; return false; }
    ui.editingEl = ta;
    if (ui.editing.caret && ui.editing.caret.start !== undefined) {
      autoResize(ta);
      ta.focus({ preventScroll: false });
      var s = Math.min(ui.editing.caret.start, ta.value.length);
      var e = Math.min(ui.editing.caret.end === undefined ? s : ui.editing.caret.end, ta.value.length);
      ta.setSelectionRange(s, Math.max(s, e));
    } else {
      focusEditing(ui.editing.caret, false);
    }
    return true;
  }

  function focusEditing(caret, preserveScroll) {
    var ta = editingTextarea();
    if (!ta) return;
    ui.editingEl = ta;
    autoResize(ta);
    if (caret !== 'skipFocus') {
      try { ta.focus({ preventScroll: !!preserveScroll }); } catch (err) { ta.focus(); }
    }
    if (caret === 'end' || caret === undefined) {
      var len = ta.value.length;
      ta.setSelectionRange(len, len);
    } else if (caret === 0) {
      ta.setSelectionRange(0, 0);
    } else if (caret && typeof caret === 'object' && caret.start !== undefined) {
      var s = Math.min(caret.start, ta.value.length);
      var e = Math.min(caret.end === undefined ? s : caret.end, ta.value.length);
      ta.setSelectionRange(s, Math.max(s, e));
    }
  }

  function commitEditing() {
    var ta = editingTextarea();
    if (!ui.editing || !ta) { ui.editing = null; ui.editingEl = null; return; }
    clearTimeout(editAutosaveTimer);
    var idx = ui.editing.index;
    var isNew = ui.editing.isNew;
    var raw = ta.value.replace(/\r\n?/g, '\n');
    if (activeDoc()?.content === cachedSource && (isNew ? !raw.trim() : ui.blocks[idx]?.raw === raw)) {
      cancelEditingShell();
      return;
    }
    var raws = ui.blocks.map(function (b) { return b.raw; });
    if (isNew) {
      if (raw.trim()) raws.splice(Math.min(idx, raws.length), 0, raw);
    } else if (idx < raws.length) {
      raws[idx] = raw;
    } else {
      raws.push(raw);
    }
    var md = MTMD.serializeBlocks(raws.map(function (r) { return { raw: r }; }));
    ui.editing = null;
    ui.editingEl = null;
    setDocMarkdown(md, { render: true, history: true });
  }

  function cancelEditingShell() {
    ui.editing = null;
    ui.editingEl = null;
    clearTimeout(editAutosaveTimer);
    renderEditor();
  }

  function onEditorInput(e) {
    var t = e.target;
    if (t && t.id === 'source-area') {
      onSourceInput(t);
      return;
    }
    if (t && t.classList && t.classList.contains('block-edit')) {
      autoResize(t);
      clearTimeout(editAutosaveTimer);
      editAutosaveTimer = setTimeout(function () {
        if (ui.editing && ui.editingEl === t) {
          syncEditingIntoDoc();
          if (state.settings.autoSave && dirtyCounter > savedCounter) scheduleSave(300);
        }
      }, 600);
    }
  }

  var sourceRefreshTimer;
  function onSourceInput(ta) {
    var doc = activeDoc();
    if (!doc) return;
    var val = ta.value.replace(/\r\n?/g, '\n');
    if (val !== doc.content) {
      doc.content = val;
      doc.updatedAt = Date.now();
      clearTimeout(sourceRefreshTimer);
      function refreshSource() {
        if (ta !== sourceTextarea() || activeDoc()?.content !== val) return;
        var oldSig = ui.headings.map(h => h.index + ':' + h.level + ':' + h.text).join('|');
        refreshCache();
        var newSig = ui.headings.map(h => h.index + ':' + h.level + ':' + h.text).join('|');
        renderTitlebar();
        if (oldSig !== newSig) renderSidebar();
        renderSaveIndicators();
        renderFindBar();
        updateSourceGutter(val);
        resizeSourceArea(ta);
      }
      if (val.length > 32000) sourceRefreshTimer = setTimeout(refreshSource, 140);
      else refreshSource();
      dirtyCounter += 1;
      ui.saveState = 'dirty';
      renderSaveIndicators();
      if (state.settings.autoSave) scheduleSave(450);
    }
  }

  function insertIntoControl(ta, before, after, placeholder) {
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selected = ta.value.slice(start, end);
    var inner = selected || placeholder || '';
    var inserted = before + inner + after;
    ta.setRangeText(inserted, start, end, 'end');
    var selStart = start + before.length;
    var selEnd = selStart + inner.length;
    ta.focus();
    ta.setSelectionRange(selStart, selEnd);
    return { inner: inner, selStart: selStart, selEnd: selEnd };
  }

  function onEditorKeydown(e) {
    var t = e.target;
    if (!t) return;

    if (t.id === 'source-area') {
      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        var spaces = ' '.repeat(state.settings.tabSize || 2);
        if (e.shiftKey) {
          var lineStart = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1;
          var removeCount = 0;
          while (removeCount < (state.settings.tabSize || 2) && t.value.charAt(lineStart + removeCount) === ' ') removeCount += 1;
          if (removeCount) {
            t.setSelectionRange(lineStart, lineStart + removeCount);
            t.setRangeText('', lineStart, lineStart + removeCount, 'end');
            onSourceInput(t);
          }
        } else {
          t.setRangeText(spaces, t.selectionStart, t.selectionEnd, 'end');
          onSourceInput(t);
        }
        return;
      }
      return;
    }

    if (!t.classList || !t.classList.contains('block-edit') || !ui.editing) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      commitEditing();
      return;
    }

    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      var step = state.settings.tabSize || 2;
      if (e.shiftKey) {
        var ls = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1;
        var n = 0;
        while (n < step && t.value.charAt(ls + n) === ' ') n += 1;
        if (n) { t.setSelectionRange(ls, ls + n); t.setRangeText('', ls, ls + n, 'end'); autoResize(t); scheduleEditingSync(t); }
      } else {
        t.setRangeText(' '.repeat(step), t.selectionStart, t.selectionEnd, 'end');
        autoResize(t);
        scheduleEditingSync(t);
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      var block = ui.editing.isNew ? null : ui.blocks[ui.editing.index];
      var type = ui.editing.isNew ? 'paragraph' : (block ? block.type : 'paragraph');
      if (type === 'code') return;
      e.preventDefault();
      e.stopPropagation();
      if (type === 'list') { handleListEnter(t); return; }
      var raw = t.value;
      if (!raw.trim()) { commitEditing(); return; }
      var idx = ui.editing.index;
      var isNew = ui.editing.isNew;
      var raws = ui.blocks.map(function (b) { return b.raw; });
      if (isNew) raws.splice(Math.min(idx, raws.length), 0, raw);
      else if (idx < raws.length) raws[idx] = raw;
      else raws.push(raw);
      var md = MTMD.serializeBlocks(raws.map(function (r) { return { raw: r }; }));
      var doc = activeDoc();
      if (!doc) return;
      if (md !== doc.content) {
        ui.history.past.push({ docId: doc.id, content: doc.content });
        if (ui.history.past.length > 80) ui.history.past.shift();
        ui.history.future = [];
        doc.content = md;
        doc.updatedAt = Date.now();
        refreshCache();
        markDirty();
      }
      ui.editing = { index: idx + 1, isNew: true, caret: 'end' };
      ui.editingEl = null;
      renderAll();
      focusEditing('end', false);
      return;
    }

    if (e.key === 'Backspace' && t.selectionStart === 0 && t.selectionEnd === 0) {
      if (ui.editing.isNew) {
        e.preventDefault();
        e.stopPropagation();
        cancelEditingShell();
        return;
      }
      if (ui.editing.index > 0) {
        if (t.value !== '') return;
        e.preventDefault();
        e.stopPropagation();
        var bIdx = ui.editing.index;
        var raws2 = ui.blocks.map(function (b) { return b.raw; });
        raws2.splice(bIdx, 1);
        var md2 = MTMD.serializeBlocks(raws2.map(function (r) { return { raw: r }; }));
        var doc2 = activeDoc();
        if (!doc2) return;
        ui.editing = null;
        ui.editingEl = null;
        setDocMarkdown(md2, { render: false, history: true });
        startEditing(bIdx - 1, { caret: 'end' });
      }
      return;
    }

    if (e.key === 'ArrowUp' && !ui.editing.isNew && ui.editing.index > 0 && t.selectionStart === 0 && t.selectionEnd === 0) {
      e.preventDefault();
      e.stopPropagation();
      var prev = ui.editing.index - 1;
      commitEditing();
      startEditing(prev, { caret: 'end' });
      return;
    }

    if (e.key === 'ArrowDown' && !ui.editing.isNew && ui.editing.index < ui.blocks.length - 1 && t.selectionStart === t.value.length && t.selectionEnd === t.value.length) {
      e.preventDefault();
      e.stopPropagation();
      var next = ui.editing.index + 1;
      commitEditing();
      startEditing(next, { caret: 0 });
      return;
    }
  }

  function scheduleEditingSync(t) {
    clearTimeout(editAutosaveTimer);
    editAutosaveTimer = setTimeout(function () {
      if (ui.editing && ui.editingEl === t) {
        syncEditingIntoDoc();
        if (state.settings.autoSave) scheduleSave(300);
      }
    }, 500);
  }

  function handleListEnter(ta) {
    var value = ta.value;
    var pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) {
      ta.setRangeText('\n', pos, ta.selectionEnd, 'end');
      autoResize(ta);
      scheduleEditingSync(ta);
      return;
    }
    var before = value.slice(0, pos);
    var after = value.slice(pos);
    var lineStart = before.lastIndexOf('\n') + 1;
    var curLine = before.slice(lineStart);
    var m = curLine.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (!m) {
      var indent = (curLine.match(/^\s*/) || [''])[0];
      ta.setRangeText('\n' + indent, pos, pos, 'end');
      autoResize(ta);
      scheduleEditingSync(ta);
      return;
    }
    var rest = m[3];
    if (rest.trim()) {
      var nextMarker;
      if (/^\d/.test(m[2])) {
        var delim = m[2].slice(-1);
        nextMarker = (parseInt(m[2], 10) + 1) + delim;
      } else {
        nextMarker = m[2];
      }
      var insert = '\n' + m[1] + nextMarker + ' ';
      ta.setRangeText(insert, pos, pos, 'end');
      autoResize(ta);
      scheduleEditingSync(ta);
      return;
    }
    // Empty list item: remove the marker line and exit this item.
    var lineEnd = value.indexOf('\n', pos);
    if (lineEnd < 0) lineEnd = value.length;
    var newValue = value.slice(0, lineStart) + value.slice(lineEnd + 1);
    ta.value = newValue;
    if (!newValue.trim()) {
      // The list only contained the empty item; convert to an empty paragraph.
      commitEditing();
      return;
    }
    var newPos = Math.min(lineStart, newValue.length);
    ta.focus();
    ta.setSelectionRange(newPos, newPos);
    autoResize(ta);
    scheduleEditingSync(ta);
  }

  function onEditorFocusOut(e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains('block-edit')) return;
    var captured = t;
    setTimeout(function () {
      if (ui.editing && ui.editingEl === captured && document.activeElement !== captured) {
        commitEditing();
      }
    }, 0);
  }

  function onEditorClick(e) {
    var t = e.target;
    if (!t || !activeDoc()) return;

    var svgEditBtn = t.closest('[data-edit-svg]');
    if (svgEditBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (ui.mobilePreview) return;
      var svgIdx = Number(svgEditBtn.getAttribute('data-edit-svg'));
      if (Number.isFinite(svgIdx)) startEditing(svgIdx, { caret: 'end' });
      return;
    }
    if (t.closest('.md-svg-figure')) {
      // Rendered SVG diagrams only open their source from the explicit "编辑源码" button.
      return;
    }

    var copyBtn = t.closest('[data-copy-block]');
    if (copyBtn) {
      e.preventDefault();
      e.stopPropagation();
      var ci = Number(copyBtn.getAttribute('data-copy-block'));
      var blk = ui.blocks[ci];
      if (blk && blk.type === 'code') {
        void copyToClipboard(blk.code).then(function (ok) {
          if (ok) {
            copyBtn.textContent = '已复制';
            showToast('已复制代码');
            setTimeout(function () { if (document.body.contains(copyBtn)) copyBtn.textContent = '复制'; }, 1500);
          } else showToast('复制失败');
        });
      }
      return;
    }

    var taskBtn = t.closest('[data-task-toggle]');
    if (taskBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (ui.mobilePreview) return;
      var listEl = taskBtn.closest('[data-block]');
      if (!listEl) return;
      var bIndex = Number(listEl.getAttribute('data-block'));
      var lineOffset = Number(taskBtn.getAttribute('data-task-toggle'));
      toggleTask(bIndex, lineOffset);
      return;
    }

    var link = t.closest('a.md-link, a[href]');
    if (link) {
      e.preventDefault();
      e.stopPropagation();
      var href = link.getAttribute('href') || '';
      if (href && href !== '#') openExternalUrl(href);
      return;
    }

    if (ui.editing) {
      // Click inside the active textarea is handled natively; clicking outside commits later via blur.
      if (t.classList && t.classList.contains('block-edit')) return;
    }

    if (ui.mobilePreview) return;

    var blockEl = t.closest('[data-block]');
    if (blockEl && !blockEl.hasAttribute('data-empty-open')) {
      var idx = Number(blockEl.getAttribute('data-block'));
      if (!Number.isFinite(idx)) return;
      startEditing(idx, { caret: 'end' });
      return;
    }
    var emptyEl = t.closest('[data-empty-open]');
    if (emptyEl) {
      startEditing(0, { isNew: true, caret: 0 });
      return;
    }
    if (t.id === 'editor-doc') {
      if (!ui.blocks.length) startEditing(0, { isNew: true, caret: 0 });
      else startEditing(ui.blocks.length, { isNew: true, caret: 0 });
    }
  }

  function toggleTask(blockIndex, lineOffset) {
    var b = ui.blocks[blockIndex];
    if (!b || b.type !== 'list') return;
    var newRaw = MTMD.toggleTaskRaw(b.raw, lineOffset);
    if (newRaw === b.raw) return;
    var raws = ui.blocks.map(function (x) { return x.raw; });
    raws[blockIndex] = newRaw;
    setDocMarkdown(MTMD.serializeBlocks(raws.map(function (r) { return { raw: r }; })), { render: true, history: true });
  }

  function scrollToBlock(index) {
    if (!activeDoc()) return;
    if (ui.mobileDrawerOpen) closeMobileDrawer();
    if (ui.sourceMode) {
      var ta = sourceTextarea();
      if (!ta) return;
      var offset = 0;
      for (var i = 0; i < index && i < ui.blocks.length; i += 1) offset += ui.blocks[i].raw.length + 2;
      var off = Math.min(offset, ta.value.length);
      ta.focus();
      ta.setSelectionRange(off, off);
      scrollSourceTo(ta, off);
      return;
    }
    if (ui.editing) commitEditing();
    ui.activeHeading = index;
    ui.currentBlock = Math.min(index, Math.max(0, ui.blocks.length - 1));
    var el = visibleBlock(index) || document.getElementById('block-' + index);
    var sc = $('#editor-scroll');
    if (el && sc) {
      var top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 24;
      sc.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    updateActiveTocHighlight();
  }

  function scrollSourceTo(ta, offset) {
    var sc = $('#editor-scroll');
    if (!sc) return;
    var line = ta.value.slice(0, offset).split('\n').length;
    var lh = parseFloat(window.getComputedStyle(ta).lineHeight) || 23.5;
    var top = ta.offsetTop + (line - 1) * lh - 120;
    sc.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  }

  function updateActiveTocHighlight() {
    var previous = $('#sidebar-body .toc-item.is-active');
    if (previous) { previous.classList.remove('is-active'); previous.removeAttribute('aria-current'); }
    var next = $('#sidebar-body [data-toc-index="' + ui.activeHeading + '"]');
    if (next) { next.classList.add('is-active'); next.setAttribute('aria-current', 'location'); }
  }

  function onEditorScroll() {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(function () {
      scrollRaf = 0;
      if (!mounted || ui.sourceMode || ui.mobilePreview || !activeDoc()) return;
      var top = $('#editor-scroll').getBoundingClientRect().top;
      if (ui.headings.length) {
        var index = blockNear(top + 90), lo = 0, hi = ui.headings.length;
        while (lo < hi) {
          var mid = (lo + hi) >>> 1;
          if (ui.headings[mid].index <= index) lo = mid + 1; else hi = mid;
        }
        var active = ui.headings[Math.max(0, lo - 1)].index;
        if (active !== ui.activeHeading) {ui.activeHeading = active; updateActiveTocHighlight();}
      }
      if (!ui.editing) ui.currentBlock = blockNear(top + 130);
    });
  }

  /* ---------------- Find & replace ---------------- */

  function findMatches() {
    var doc = activeDoc();
    if (!doc || !ui.find.query) return [];
    var text = MTMD.normalizeMarkdown(doc.content);
    var q = ui.find.query.toLowerCase();
    var hay = text.toLowerCase();
    var out = [];
    var from = 0;
    while (from <= hay.length) {
      var idx = hay.indexOf(q, from);
      if (idx < 0) break;
      out.push({ start: idx, end: idx + ui.find.query.length });
      from = idx + Math.max(1, q.length);
      if (out.length > 2000) break;
    }
    return out;
  }

  function updateFindCount() {
    if (!ui.find.open) return;
    var matches = findMatches();
    var total = matches.length;
    if (ui.find.index >= total) ui.find.index = total ? total - 1 : 0;
    if (ui.find.index < 0) ui.find.index = 0;
    var count = $('#find-count');
    if (count) count.textContent = total ? ((ui.find.index + 1) + ' / ' + total) : '0 / 0';
    ['#find-prev', '#find-next', '#replace-one', '#replace-all'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.disabled = total === 0;
    });
  }

  function openFind(showReplace) {
    if (!activeDoc()) { showToast('请先打开一篇文档'); return; }
    if (ui.mobileView !== 'editor') { ui.mobileView = 'editor'; applySidebarState(); }
    if (ui.mobilePreview) { ui.mobilePreview = false; applySidebarState(); renderEditor(); renderMobile(); }
    ui.find.open = true;
    ui.find.showReplace = !!showReplace;
    $('#find-replace-row').hidden = !ui.find.showReplace;
    $('#find-input').value = ui.find.query;
    $('#replace-input').value = ui.find.replace;
    renderFindBar();
    requestAnimationFrame(function () {
      var input = $('#find-input');
      if (input) { input.focus(); input.select(); }
    });
  }

  function closeFind() {
    ui.find.open = false;
    renderFindBar();
  }

  function findStep(dir) {
    if (!ui.find.open) return;
    var matches = findMatches();
    var total = matches.length;
    if (!total) { updateFindCount(); return; }
    ui.find.index = ((ui.find.index + dir) % total + total) % total;
    updateFindCount();
    jumpToMarkdownRange(matches[ui.find.index].start, matches[ui.find.index].end);
  }

  function jumpToMarkdownRange(start, end) {
    if (ui.editing) commitEditing();
    var doc = activeDoc();
    if (!doc) return;
    if (ui.sourceMode) {
      var ta = sourceTextarea();
      if (ta) {
        ta.focus();
        var s = Math.min(start, ta.value.length);
        var e = Math.min(end, ta.value.length);
        ta.setSelectionRange(s, e);
        scrollSourceTo(ta, s);
      }
      return;
    }
    var offset = 0;
    var target = -1;
    var localStart = 0;
    var localEnd = 0;
    for (var i = 0; i < ui.blocks.length; i += 1) {
      var len = ui.blocks[i].raw.length;
      if (start >= offset && start <= offset + len) {
        target = i;
        localStart = Math.max(0, start - offset);
        localEnd = Math.min(len, end - offset);
        break;
      }
      offset += len + 2;
    }
    if (target < 0) {
      for (var j = 0; j < ui.blocks.length; j += 1) {
        if (end <= ui.blocks[j].raw.length + 1) { target = j; localStart = 0; localEnd = Math.min(ui.blocks[j].raw.length, end); break; }
      }
    }
    if (target < 0) return;
    startEditing(target, { caret: { start: localStart, end: localEnd } });
    var el = document.querySelector('[data-edit-index="' + target + '"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  function replaceOne() {
    if (!ui.find.open) return;
    if (ui.editing) commitEditing();
    var doc = activeDoc();
    if (!doc) return;
    var matches = findMatches();
    if (!matches.length) { updateFindCount(); return; }
    var idx = Math.min(Math.max(0, ui.find.index), matches.length - 1);
    var m = matches[idx];
    var text = MTMD.normalizeMarkdown(doc.content);
    var next = text.slice(0, m.start) + ui.find.replace + text.slice(m.end);
    setDocMarkdown(next, { render: true, history: true });
    var after = findMatches();
    if (after.length) ui.find.index = Math.min(idx, after.length - 1); else ui.find.index = 0;
    renderFindBar();
    focusFindInput();
  }

  function replaceAll() {
    if (!ui.find.open) return;
    if (!ui.find.query) return;
    if (ui.editing) commitEditing();
    var doc = activeDoc();
    if (!doc) return;
    var text = MTMD.normalizeMarkdown(doc.content);
    var q = ui.find.query.toLowerCase();
    var hay = text.toLowerCase();
    var out = '';
    var count = 0;
    var from = 0;
    while (true) {
      var idx = hay.indexOf(q, from);
      if (idx < 0) { out += text.slice(from); break; }
      out += text.slice(from, idx) + ui.find.replace;
      from = idx + ui.find.query.length;
      count += 1;
      if (count > 5000) break;
    }
    if (!count) { showToast('没有可替换的内容'); return; }
    setDocMarkdown(out, { render: true, history: true });
    ui.find.index = 0;
    renderFindBar();
    focusFindInput();
    showToast('已替换 ' + count + ' 处');
  }

  function focusFindInput() {
    requestAnimationFrame(function () {
      var input = $('#find-input');
      if (input && ui.find.open) { input.focus(); input.select(); }
    });
  }

  /* ---------------- Block transforms ---------------- */

  function activeTextControl() {
    var ae = document.activeElement;
    if (ae && (ae.id === 'source-area' || (ae.classList && ae.classList.contains('block-edit')))) return ae;
    if (ui.sourceMode) return sourceTextarea();
    return editingTextarea();
  }

  function ensureBlockEditing() {
    if (!activeDoc() || ui.mobilePreview || ui.sourceMode) return false;
    if (editingTextarea() && ui.editing) return true;
    if (!ui.blocks.length) return startEditing(0, { isNew: true, caret: 'end' });
    var idx = Math.min(Math.max(0, ui.currentBlock), ui.blocks.length - 1);
    return startEditing(idx, { caret: 'end' });
  }

  function insertInline(before, after, placeholder) {
    if (!activeDoc()) { showToast('请先打开一篇文档'); return; }
    var source = sourceTextarea();
    if (source) {
      source.focus();
      insertIntoControl(source, before, after, placeholder);
      onSourceInput(source);
      return;
    }
    if (ui.mobilePreview) { showToast('预览模式下只读，切换回编辑后再使用格式'); return; }
    if (!ensureBlockEditing()) return;
    var ta = editingTextarea();
    if (!ta) return;
    ta.focus();
    insertIntoControl(ta, before, after, placeholder);
    autoResize(ta);
    scheduleEditingSync(ta);
  }

  function clearInlineFormat() {
    var source = sourceTextarea();
    var ta = source || editingTextarea();
    if (!ta) {
      if (!ensureBlockEditing()) return;
      ta = editingTextarea();
    }
    if (!ta) return;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    if (end === start) { start = 0; end = ta.value.length; }
    var segment = ta.value.slice(start, end)
      .replace(/\*\*\*(.*?)\*\*\*/g, '$1')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/==(.*?)==/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/`([^`]*)`/g, '$1');
    ta.setRangeText(segment, start, end, 'end');
    ta.focus();
    ta.setSelectionRange(start, start + segment.length);
    if (source) onSourceInput(source); else { autoResize(ta); scheduleEditingSync(ta); }
    showToast('已清除行内格式');
  }

  function stripLinePrefix(line) {
    var s = line;
    s = s.replace(/^\s{0,3}#{1,6}\s+/, '');
    s = s.replace(/^\s{0,3}>\s?/, '');
    s = s.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
    s = s.replace(/^\[[ xX]\]\s+/, '');
    return s;
  }

  function stripRawToText(raw) {
    return String(raw || '').split('\n').map(stripLinePrefix).join('\n').replace(/^\n+|\n+$/g, '');
  }

  function buildTransformedRaw(kind, level, raw, blockType) {
    var text = stripRawToText(raw);
    var lines = text.split('\n').filter(function (l) { return l.trim() !== ''; });
    if (kind === 'paragraph') return text;
    if (kind === 'heading') {
      var single = lines.join(' ').trim();
      return '#'.repeat(level) + (single ? ' ' + single : ' ');
    }
    if (kind === 'bullet-list') {
      if (!lines.length) return '- ';
      return lines.map(function (l) { return '- ' + l; }).join('\n');
    }
    if (kind === 'ordered-list') {
      if (!lines.length) return '1. ';
      return lines.map(function (l, i) { return (i + 1) + '. ' + l; }).join('\n');
    }
    if (kind === 'task-list') {
      if (!lines.length) return '- [ ] ';
      return lines.map(function (l) { return '- [ ] ' + l; }).join('\n');
    }
    if (kind === 'quote') {
      if (!lines.length) return '> ';
      return lines.map(function (l) { return '> ' + l; }).join('\n');
    }
    if (kind === 'code-block') {
      if (blockType === 'code') return raw;
      return '```\n' + text + '\n```';
    }
    if (kind === 'math-block') {
      if (blockType === 'math') return raw;
      return '$$\n' + text + '\n$$';
    }
    return raw;
  }

  function applyBlockTransform(kind, level, fromSource) {
    if (!activeDoc()) { showToast('请先打开一篇文档'); return; }
    if (ui.mobilePreview) { showToast('预览模式下只读，切换回编辑后再修改段落'); return; }
    var source = sourceTextarea();
    if (source) {
      applySourceLineTransform(source, kind, level);
      return;
    }
    if (!ensureBlockEditing()) return;
    var ta = editingTextarea();
    if (!ta || !ui.editing) return;
    var block = ui.editing.isNew ? null : ui.blocks[ui.editing.index];
    var type = ui.editing.isNew ? 'paragraph' : (block ? block.type : 'paragraph');
    var raw = ta.value;

    if (kind === 'table' || kind === 'hr') {
      var snippet = kind === 'table'
        ? '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |'
        : '---';
      if (!ui.editing.isNew && type === 'paragraph' && !raw.trim()) {
        ta.value = snippet;
        autoResize(ta);
        ta.focus();
        ta.setSelectionRange(0, 0);
        syncEditingIntoDoc();
        scheduleEditingSync(ta);
        return;
      }
      // Insert after the current block, leaving current content intact.
      var savedRaw = raw;
      var idx0 = ui.editing.index;
      var isNew0 = ui.editing.isNew;
      var raws0 = ui.blocks.map(function (b) { return b.raw; });
      if (isNew0) { if (savedRaw.trim()) raws0.splice(Math.min(idx0, raws0.length), 0, savedRaw); }
      else if (idx0 < raws0.length) raws0[idx0] = savedRaw;
      else raws0.push(savedRaw);
      var insertAt = isNew0 ? Math.min(idx0 + (savedRaw.trim() ? 1 : 0), raws0.length) : idx0 + 1;
      raws0.splice(insertAt, 0, snippet);
      var md0 = MTMD.serializeBlocks(raws0.map(function (r) { return { raw: r }; }));
      ui.editing = null;
      ui.editingEl = null;
      setDocMarkdown(md0, { render: true, history: true });
      // Move editing to the inserted block (its index in parsed blocks may differ, so locate by searching parsed raw).
      var parsed = parseActive(md0);
      var targetIdx = -1;
      for (var pIdx = 0; pIdx < parsed.length; pIdx += 1) if (parsed[pIdx].raw === snippet) targetIdx = pIdx;
      if (targetIdx >= 0) startEditing(targetIdx, { caret: 0 });
      return;
    }

    var newRaw = buildTransformedRaw(kind, level, raw, type);
    if (newRaw === raw) return;
    ta.value = newRaw;
    autoResize(ta);
    ta.focus();
    var caretPos = newRaw.length;
    if (kind === 'heading' || kind === 'bullet-list' || kind === 'ordered-list' || kind === 'task-list' || kind === 'quote') {
      // Place caret at end of the text (after the prefix/placeholder on an empty block).
      caretPos = newRaw.length;
    }
    ta.setSelectionRange(caretPos, caretPos);
    syncEditingIntoDoc();
    scheduleEditingSync(ta);
  }

  function applySourceLineTransform(ta, kind, level) {
    var value = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var lineStart = value.lastIndexOf('\n', start - 1) + 1;
    var lineEnd = value.indexOf('\n', end);
    if (lineEnd < 0) lineEnd = value.length;
    var segment = value.slice(lineStart, lineEnd);
    var lines = segment.split('\n');
    var transformed;
    if (kind === 'paragraph') {
      transformed = lines.map(stripLinePrefix).join('\n');
    } else if (kind === 'heading') {
      var single = lines.map(stripLinePrefix).join(' ').trim();
      transformed = '#'.repeat(level) + (single ? ' ' + single : ' ');
    } else if (kind === 'bullet-list') {
      transformed = lines.map(function (l) { return '- ' + stripLinePrefix(l); }).join('\n');
    } else if (kind === 'ordered-list') {
      transformed = lines.map(function (l, i) { return (i + 1) + '. ' + stripLinePrefix(l); }).join('\n');
    } else if (kind === 'task-list') {
      transformed = lines.map(function (l) { return '- [ ] ' + stripLinePrefix(l); }).join('\n');
    } else if (kind === 'quote') {
      transformed = lines.map(function (l) { return '> ' + stripLinePrefix(l); }).join('\n');
    } else if (kind === 'code-block') {
      transformed = '```\n' + segment + '\n```';
    } else if (kind === 'math-block') {
      transformed = '$$\n' + segment + '\n$$';
    } else if (kind === 'table') {
      transformed = segment + '\n\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |';
    } else if (kind === 'hr') {
      transformed = segment + '\n\n---';
    } else {
      transformed = segment;
    }
    if (transformed === segment) return;
    ta.setRangeText(transformed, lineStart, lineEnd, 'end');
    ta.focus();
    ta.setSelectionRange(lineStart, lineStart + transformed.length);
    onSourceInput(ta);
  }

  /* ---------------- Document operations ---------------- */

  function resetEditingFlags() {
    ui.editing = null;
    ui.editingEl = null;
    ui.sourceMode = false;
    ui.mobilePreview = false;
    ui.mobileView = 'editor';
    ui.mobileDrawerOpen = false;
    ui.find.open = false;
    ui.currentBlock = 0;
    ui.activeHeading = null;
    clearTimeout(editAutosaveTimer);
  }

  async function newDoc() {
    closePopover();
    if (ui.editing) commitEditing();
    var ok = await flushSave();
    if (!ok) { showToast('保存当前文档失败，已取消新建'); return; }
    var folder = activeDoc() ? activeDoc().folder : '我的文档';
    var created = null;
    try {
      created = await createDocument({ title: uniqueNewTitle(), folder: folder, content: '' });
    } catch (err) {
      console.error(err);
      showToast('新建文档失败，请稍后重试');
      return;
    }
    resetEditingFlags();
    resetHistory();
    dirtyCounter = 0;
    savedCounter = 0;
    ui.saveState = 'saved';
    refreshCache();
    ui.editing = { index: 0, isNew: true, caret: 0 };
    ui.editingEl = null;
    applySidebarState();
    renderAll();
    focusEditing(0, false);
    saveViewState();
  }

  async function openDoc(id) {
    if (!id) return;
    if (ui.mobileDrawerOpen) { ui.mobileDrawerOpen = false; applySidebarState(); }
    var target = findDocById(id);
    if (!target) return;
    if (id === state.activeId) {
      if (ui.mobileView !== 'editor') { ui.mobileView = 'editor'; applySidebarState(); renderMobile(); }
      if (ui.mobilePreview) { ui.mobilePreview = false; applySidebarState(); renderEditor(); renderMobile(); }
      return;
    }
    if (ui.editing) commitEditing();
    var ok = await flushSave();
    if (!ok) { showToast('保存当前文档失败，已取消切换'); return; }
    resetEditingFlags();
    resetHistory();
    dirtyCounter = 0;
    savedCounter = 0;
    ui.saveState = 'saved';
    try {
      await setActiveDocument(id);
    } catch (err) {
      console.error(err);
      showToast('打开文档失败，请稍后重试');
      return;
    }
    refreshCache();
    renderAll();
    var sc = $('#editor-scroll');
    if (sc) sc.scrollTop = 0;
    saveViewState();
  }

  async function closeDoc() {
    if (!activeDoc()) return;
    if (ui.editing) commitEditing();
    var ok = await flushSave();
    if (!ok) { showToast('保存失败，已取消关闭'); return; }
    resetEditingFlags();
    resetHistory();
    dirtyCounter = 0;
    savedCounter = 0;
    ui.saveState = 'saved';
    try { await setActiveDocument(null); } catch (err) { console.error(err); }
    refreshCache();
    renderAll();
    showToast('已关闭当前文档，内容已保存');
  }

  async function duplicateDoc() {
    var doc = activeDoc();
    if (!doc) { showToast('没有打开的文档'); return; }
    if (ui.editing) commitEditing();
    var ok = await flushSave();
    if (!ok) return;
    var parts = splitExt(doc.title);
    var copyTitle = uniqueDocTitle(parts.base + ' 副本' + parts.ext);
    try {
      var copy=await createDocument({ title: copyTitle, folder: doc.folder, content: doc.content });
      await MTFiles.duplicate(doc.id,copy.id).catch(function(){showToast('未能复制关联图片');});
    } catch (err) { console.error(err); showToast('创建副本失败'); return; }
    resetEditingFlags();
    resetHistory();
    dirtyCounter = 0;
    savedCounter = 0;
    ui.saveState = 'saved';
    refreshCache();
    ui.editing = { index: 0, isNew: true, caret: 0 };
    applySidebarState();
    renderAll();
    showToast('已创建副本「' + copyTitle + '」');
  }

  /* ---------------- Import & export ---------------- */

  function readFileText(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise(function (resolveRead, rejectRead) {
      var reader = new FileReader();
      reader.onload = function () { resolveRead(String(reader.result || '')); };
      reader.onerror = function () { rejectRead(reader.error || new Error('read_failed')); };
      reader.readAsText(file);
    });
  }

  function refreshLibrary() {
    renderSidebar();
    if (ui.mobileView === 'library') renderMobileLibraryList();
  }

  const readerHooks={icon,async useText(action,name,content,target,live){
    const base=sanitizeFileName(name.replace(/\.pdf$/i,''))+'-文字';
    if(action==='save-as')return saveFile(base+'.md',content,'text/markdown');
    if(action==='export-html')return saveFile(base+'.html',MTMD.renderHTMLDocument(base,content),'text/html');
    if(action!=='edit')return;
    if(ui.editing)commitEditing();
    if(!await flushSave())throw Error('当前编辑尚未保存，无法新建副本');
    if(!live())return;
    await createDocument({title:uniqueDocTitle(base+'.md'),folder:'导入',content});
    if(live())MTReader.close();
    resetEditingFlags();resetHistory();dirtyCounter=savedCounter=0;ui.saveState='saved';
    refreshCache();renderAll();saveViewState();
    const sc=$('#editor-scroll');
    const anchor=document.querySelectorAll('#editor-doc h1')[target-1];
    if(anchor)anchor.scrollIntoView({block:'start',behavior:'instant'});else sc.scrollTop=0;
    showToast('已创建可编辑的文字副本，图片和原排版保留在 PDF 中',4500);
  }};

  async function handleFileImport(e) {
    const files=Array.from(e.target.files||[]);
    e.target.value='';
    if(!files.length)return;
    if(ui.editing)commitEditing();
    if(!await flushSave()){showToast('保存当前文档失败，已取消导入');return;}
    let entries;
    try{entries=await MTFiles.unpack(files);}
    catch(err){showToast('无法打开压缩包，请检查文件是否完整、未加密 · '+err.message,6500);return;}
    const docs=entries.filter(x=>x.kind&&x.kind!=='image');
    const images=entries.filter(x=>x.kind==='image');
    if(!docs.length){
      if(!images.length){showToast('请使用 Markdown、PDF、DOCX 或包含这些文件的 ZIP');return;}
      const doc=activeDoc();
      if(!doc){showToast('请先打开需要图片的 Markdown 文档');return;}
      try{
        const paths=MTFiles.refs(doc.content);
        const map=await MTFiles.media(doc.id);
        const pending=paths.filter(path=>!map.has(path));
        const result=await MTFiles.bind(doc.id,pending,images);
        if(!result.added){showToast('未找到与当前文档缺图名称匹配的文件');return;}
        mounted=null;resetEditingFlags();renderAll();
        showToast('已为「'+doc.title+'」补齐 '+result.added+' 张图片');
      }catch(err){showToast('图片保存失败 · '+err.message);}
      return;
    }
    if(docs.length>20){showToast('一次最多导入 20 篇文档，配图不计入数量');return;}
    let imported=0,lastName='',missing=0,attached=0,reader=null;
    const problems=[];
    for(const entry of docs) {
      const file=entry.file;
      try{
        if(entry.kind!=='md'){
          if(file.size>MTFiles.limit)throw Error('超过 128 MB');
          const header=await file.slice(0,1024).text();
          if(entry.kind==='pdf'?!header.includes('%PDF-'):!header.startsWith('PK'))throw Error('文件格式不匹配');
          if(entry.group && docs.some(d=>d.group===entry.group && d.kind==='md')){
            await MTFiles.storeFile(file,entry.kind);
            continue;
          }
          if(reader)await MTFiles.storeFile(reader.file,reader.kind);
          reader={file,kind:entry.kind,name:file.name};
          continue;
        }
        if(file.size>5*1024*1024)throw Error('超过 5 MB');
        const text=(await readFileText(file)).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
        if(text.includes('\u0000'))throw Error('请选择 UTF-8 文本文件');
        if(text.length>2000000)throw Error('超出当前编辑器的 200 万字符上限');
        if(files.length===1&&!entry.group&&text.includes('data:image/')){
          const fixed=await MTFiles.repairExisting(text,state.docs);
          if(fixed){
            await setActiveDocument(fixed.doc.id);
            imported++;lastName=fixed.doc.title;attached+=fixed.added;missing+=fixed.missing.length;
            continue;
          }
        }
        const parts=splitExt(file.name||'导入文档.md');
        const title=uniqueDocTitle(parts.base+parts.ext);
        const refs=MTFiles.refs(text,parseActive(text));
        if(entry.group&&refs.length){
          const match=state.docs.find(d=>d.content===text&&d.title===file.name);
          if(match){
            const current=await MTFiles.media(match.id);
            const pending=refs.filter(ref=>!current.has(ref));
            if(pending.length){
              const fixed=await MTFiles.bind(match.id,pending,images,entry);
              if(fixed.added){
                await setActiveDocument(match.id);
                imported++;lastName=match.title;attached+=fixed.added;missing+=fixed.missing.length;
                continue;
              }
            }
          }
        }
        const doc=await createDocument({title,folder:'导入',content:text});
        imported++;lastName=title;
        if(refs.length){
          const result=await MTFiles.importImages(doc,refs,images,entry,state.docs);
          attached+=result.added;
          missing+=result.missing.length;
        }
      }catch(err){problems.push('「'+file.name+'」'+err.message);}
    }
    if(imported) {
      // Media can change while both the document ID and text stay identical.
      if(attached)mounted=null;
      resetEditingFlags();resetHistory();dirtyCounter=savedCounter=0;ui.saveState='saved';
      ui.mobileView='editor';refreshCache();renderAll();$('#editor-scroll').scrollTop=0;saveViewState();
      showToast((imported>1?'已导入 '+imported+' 篇文档':'已导入「'+lastName+'」')+
        (attached?' · 已载入 '+attached+' 张图片':'')+(missing?' · '+missing+' 张图片路径无法访问':''),3500);
    }
    if(problems.length)showToast(problems.join('，'),6500);
    if(reader){refreshLibrary();await MTReader.open(reader,refreshLibrary,readerHooks);}
  }



  async function exportMarkdown(target, portable) {
    var targetDoc = target || activeDoc();
    if (!targetDoc) { showToast('没有可导出的文档'); return; }
    var isActive = targetDoc.id === state.activeId;
    if (isActive) {
      if (ui.editing) commitEditing();
      await flushSave();
    }
    var doc = findDocById(targetDoc.id) || targetDoc;
    var base = sanitizeFileName(splitExt(doc.title).base);
    var filename = base + '.md';
    var content=doc.content;
    if(portable){
      try {content=await MTFiles.portableMarkdown(doc);}
      catch(err){showToast(err.message,5000);return;}
      filename=base+'-含图版.md';
    }
    saveFile(filename, content.endsWith('\n')||portable ? content : content + '\n', 'text/markdown');
    showToast(hasAndroidBridge() ? '请选择保存位置…' : ('已导出 ' + filename));
  }

  async function exportHtml(target) {
    var targetDoc = target || activeDoc();
    if (!targetDoc) { showToast('没有可导出的文档'); return; }
    var isActive = targetDoc.id === state.activeId;
    if (isActive) {
      if (ui.editing) commitEditing();
      await flushSave();
    }
    var doc = findDocById(targetDoc.id) || targetDoc;
    var base = sanitizeFileName(splitExt(doc.title).base);
    var filename = base + '.html';
    var html = MTMD.renderHTMLDocument(doc.title, doc.content);
    saveFile(filename, html, 'text/html');
    showToast(hasAndroidBridge() ? '请选择保存位置…' : ('已导出 ' + filename));
  }

  /* ---------------- Modals & actions ---------------- */

  function openRenameModal(docId) {
    var doc = findDocById(docId || state.activeId);
    if (!doc) { showToast('没有打开的文档'); return; }
    openModal({ type: 'rename', docId: doc.id });
  }

  async function confirmRename() {
    if (!ui.modal || ui.modal.type !== 'rename') return;
    var input = $('#rename-input');
    if (!input) return;
    var value = input.value.trim();
    if (!value) { showToast('文件名不能为空'); input.focus(); return; }
    value = value.replace(/[\\/:*?"<>|]/g, '_').slice(0, 180);
    if (!/\.(md|markdown|mdown|mkd)$/i.test(value)) value += '.md';
    var doc = findDocById(ui.modal.docId);
    if (!doc) { closeModal(); return; }
    if (value !== doc.title && state.docs.some(function (d) { return d.id !== doc.id && d.title.toLowerCase() === value.toLowerCase(); })) {
      showToast('已存在同名文档，请换一个名称');
      input.focus();
      return;
    }
    if (value === doc.title) { closeModal(); return; }
    try {
      await updateDocument(doc.id, { title: value });
    } catch (err) {
      console.error(err);
      showToast('重命名失败，请稍后重试');
      return;
    }
    closeModal();
    refreshCache();
    renderAll();
    showToast('已重命名为「' + value + '」');
  }

  async function confirmDelete() {
    if (!ui.modal || ui.modal.type !== 'delete') return;
    var id = ui.modal.docId;
    var doc = findDocById(id);
    if (!doc) { closeModal(); return; }
    var wasActive = state.activeId === id;
    closeModal();
    try {
      await deleteDocument(id);
    } catch (err) {
      console.error(err);
      showToast('删除失败，请稍后重试');
      return;
    }
    if (wasActive) {
      resetEditingFlags();
      resetHistory();
      dirtyCounter = 0;
      savedCounter = 0;
      ui.saveState = 'saved';
    }
    refreshCache();
    renderAll();
    showToast('已删除「' + doc.title + '」');
  }

  function openSettingsModal() {
    openModal({ type: 'settings' });
  }

  function openInfoModal(kind) {
    openModal({ type: kind });
  }

  function handleDocAction(action, docId) {
    var doc = findDocById(docId);
    if (action === 'open') { closeOverlays(); void openDoc(docId); return; }
    if (!doc) return;
    if (action === 'rename') { openModal({ type: 'rename', docId: docId }); }
    else if (action === 'delete') { openModal({ type: 'delete', docId: docId }); }
    else if (action === 'save-as') { closeOverlays(); void exportMarkdown(doc); }
    else if (action === 'export-html') { closeOverlays(); void exportHtml(doc); }
  }

  function handleModalAction(action) {
    if (action === 'rename-confirm') void confirmRename();
    else if (action === 'delete-confirm') void confirmDelete();
  }

  /* ---------------- Actions ---------------- */

  function toggleSourceMode() {
    if (!activeDoc()) return;
    if (ui.editing) commitEditing();
    ui.sourceMode = !ui.sourceMode;
    ui.mobilePreview = false;
    if (ui.find.open) ui.find.index = 0;
    refreshCache();
    renderAll();
    var sc = $('#editor-scroll');
    if (sc) sc.scrollTop = 0;
    if (ui.sourceMode) {
      var ta = sourceTextarea();
      if (ta) { ta.focus(); ta.setSelectionRange(0, 0); }
    }
  }

  function toggleSidebar() {
    if (isMobileViewport()) {
      if (ui.mobileDrawerOpen) closeMobileDrawer(); else openMobileDrawer();
      return;
    }
    ui.sidebarCollapsed = !ui.sidebarCollapsed;
    applySidebarState();
    saveViewState();
  }

  function setSidebarPanel(panel) {
    ui.sidebarPanel = panel === 'files' ? 'files' : 'toc';
    renderSidebar();
    saveViewState();
  }

  function toggleFocusMode() {
    ui.focusMode = !ui.focusMode;
    applySidebarState();
    showToast(ui.focusMode ? '已进入专注模式' : '已退出专注模式');
    saveViewState();
  }

  function setZoom(next) {
    var z = Math.min(1.5, Math.max(0.8, Math.round(next * 10) / 10));
    if (z === ui.zoom) return;
    ui.zoom = z;
    applySettings();
    saveViewState();
    showToast('缩放 ' + Math.round(z * 100) + '%');
  }

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () { showToast('当前窗口不支持全屏'); });
      } else {
        showToast('当前窗口不支持全屏');
      }
    } catch (err) {
      showToast('当前窗口不支持全屏');
    }
  }

  function openMobileDrawer() {
    ui.mobileDrawerOpen = true;
    applySidebarState();
  }

  function closeMobileDrawer() {
    ui.mobileDrawerOpen = false;
    applySidebarState();
  }

  function onMobileNav(key) {
    if (ui.editing) commitEditing();
    if (key === 'library') {
      ui.mobileView = 'library';
      ui.mobileDrawerOpen = false;
      ui.mobilePreview = false;
    } else if (key === 'settings') {
      ui.mobileView = 'settings';
      ui.mobileDrawerOpen = false;
    } else if (key === 'preview') {
      ui.mobileView = 'editor';
      ui.mobileDrawerOpen = false;
      if (ui.editing) commitEditing();
      ui.mobilePreview = true;
    } else if (key === 'editor') {
      ui.mobileView = 'editor';
      ui.mobileDrawerOpen = false;
      ui.mobilePreview = false;
    }
    applySidebarState();
    refreshCache();
    renderEditor();
    renderMobile();
    saveViewState();
  }

  function toggleMobilePreview() {
    if (!activeDoc()) { showToast('请先打开一篇文档'); return; }
    if (ui.mobileView !== 'editor') { ui.mobileView = 'editor'; }
    if (ui.editing) commitEditing();
    ui.mobilePreview = !ui.mobilePreview;
    applySidebarState();
    renderEditor();
    renderMobile();
  }

  function selectAllContent() {
    var control = activeTextControl();
    if (control) { control.focus(); control.select(); return; }
    showToast('点击正文区块进入编辑后，可全选该区块内容');
  }

  function undoContent() {
    var ae = document.activeElement;
    if (ae && (ae.id === 'source-area' || (ae.classList && ae.classList.contains('block-edit')))) {
      try { document.execCommand('undo'); } catch (err) { /* ignore */ }
      if (ae.id === 'source-area') onSourceInput(ae);
      return;
    }
    var doc = activeDoc();
    if (!doc) return;
    var entry = null;
    while (ui.history.past.length) {
      var top = ui.history.past.pop();
      if (top.docId === doc.id) { entry = top; break; }
    }
    if (!entry) { showToast('没有可撤销的操作'); return; }
    ui.history.future.push({ docId: doc.id, content: doc.content });
    doc.content = MTMD.normalizeMarkdown(entry.content);
    doc.updatedAt = Date.now();
    refreshCache();
    markDirty();
    renderAll();
  }

  function redoContent() {
    var ae = document.activeElement;
    if (ae && (ae.id === 'source-area' || (ae.classList && ae.classList.contains('block-edit')))) {
      try { document.execCommand('redo'); } catch (err) { /* ignore */ }
      if (ae.id === 'source-area') onSourceInput(ae);
      return;
    }
    var doc = activeDoc();
    if (!doc) return;
    var entry = null;
    while (ui.history.future.length) {
      var top = ui.history.future.pop();
      if (top.docId === doc.id) { entry = top; break; }
    }
    if (!entry) { showToast('没有可重做的操作'); return; }
    ui.history.past.push({ docId: doc.id, content: doc.content });
    doc.content = MTMD.normalizeMarkdown(entry.content);
    doc.updatedAt = Date.now();
    refreshCache();
    markDirty();
    renderAll();
  }

  function savePrintDefaults(value) {
    var previous = state.settings;
    var next = Object.assign({}, previous, { printDefaults: value });
    state.settings = next;
    var task = settingsQueue.then(async function () {
      try {
        var saved = await persistSettings(next);
        return !!saved.printDefaults;
      } catch (error) {
        if (state.settings === next) state.settings = previous;
        throw error;
      }
    });
    settingsQueue = task.catch(function () {});
    return task;
  }

  function applyAction(action, arg) {
    var doc = activeDoc();
    switch (action) {
      case 'new-doc': void newDoc(); break;
      case 'open-file': { var fi = $('#file-input'); if (fi) fi.click(); break; }
      case 'save': void manualSave(); break;
      case 'save-as': void exportMarkdown(doc); break;
      case 'save-portable': void exportMarkdown(doc,true); break;
      case 'export-html': void exportHtml(doc); break;
      case 'print-pdf':
        if (!doc) return showToast('没有可导出的文档');
        closeOverlays();
        window.MTPrint.open(doc.id, sanitizeFileName(splitExt(doc.title).base),
          composeMarkdownWithEditing(), function () { applyAction('system-print'); },
          function () { if (activeDoc() === doc && !ui.editing && !ui.sourceMode) renderEditor(true); },
          state.settings.printDefaults, savePrintDefaults, !ui.editing && cachedSource===doc.content ? ui.blocks : null);
        break;
      case 'system-print':
        if (ui.editing) commitEditing();
        closeOverlays();
        setTimeout(function () { try { window.print(); } catch (err) { showToast('当前环境不支持打印'); } }, 160);
        break;
      case 'rename-doc': openRenameModal(doc ? doc.id : null); break;
      case 'duplicate-doc': void duplicateDoc(); break;
      case 'delete-doc': if (doc) openModal({ type: 'delete', docId: doc.id }); break;
      case 'close-doc': void closeDoc(); break;
      case 'preferences': openSettingsModal(); break;
      case 'undo': undoContent(); break;
      case 'redo': redoContent(); break;
      case 'find': openFind(false); break;
      case 'replace': openFind(true); break;
      case 'select-all': selectAllContent(); break;
      case 'copy-markdown':
        if (!doc) { showToast('没有打开的文档'); break; }
        if (ui.editing) commitEditing();
        void copyToClipboard(doc.content).then(function (ok) { showToast(ok ? '已复制当前文档 Markdown' : '复制失败'); });
        break;
      case 'paragraph': applyBlockTransform('paragraph', 0); break;
      case 'heading1': case 'heading2': case 'heading3': case 'heading4': case 'heading5': case 'heading6':
        applyBlockTransform('heading', Number(action.slice(-1))); break;
      case 'bullet-list': applyBlockTransform('bullet-list', 0); break;
      case 'ordered-list': applyBlockTransform('ordered-list', 0); break;
      case 'task-list': applyBlockTransform('task-list', 0); break;
      case 'quote': applyBlockTransform('quote', 0); break;
      case 'code-block': applyBlockTransform('code-block', 0); break;
      case 'math-block': applyBlockTransform('math-block', 0); break;
      case 'table': applyBlockTransform('table', 0); break;
      case 'hr': applyBlockTransform('hr', 0); break;
      case 'fmt-bold': insertInline('**', '**', '粗体文字'); break;
      case 'fmt-italic': insertInline('*', '*', '斜体文字'); break;
      case 'fmt-strike': insertInline('~~', '~~', '删除线文字'); break;
      case 'fmt-code': insertInline('`', '`', '代码'); break;
      case 'fmt-link': insertInline('[', '](https://)', '链接文字'); break;
      case 'fmt-image': insertInline('![', '](https://)', '图片描述'); break;
      case 'fmt-clear': clearInlineFormat(); break;
      case 'toggle-source': toggleSourceMode(); break;
      case 'toggle-sidebar': toggleSidebar(); break;
      case 'toggle-focus': toggleFocusMode(); break;
      case 'zoom-in': setZoom(ui.zoom + 0.1); break;
      case 'zoom-out': setZoom(ui.zoom - 0.1); break;
      case 'zoom-reset': setZoom(1); break;
      case 'toggle-fullscreen': toggleFullscreen(); break;
      case 'theme-light': updateSetting('theme', 'light'); break;
      case 'theme-dark': updateSetting('theme', 'dark'); break;
      case 'theme-system': updateSetting('theme', 'system'); break;
      case 'shortcuts': openInfoModal('shortcuts'); break;
      case 'markdown-ref': openInfoModal('markdown'); break;
      case 'check-update': checkForUpdates(); break;
      case 'about': openInfoModal('about'); break;
      default:
        console.warn('Unknown action', action);
    }
  }

  /* ---------------- Event delegation ---------------- */

  function onDocumentClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var reference=t.closest('[data-reference],[data-forget]');
    if(reference){
      e.preventDefault();
      if(reference.dataset.forget) MTReader.forget(reference.dataset.forget,refreshLibrary);
      else {
        var item=MTFiles.library.find(x=>x.id===reference.dataset.reference);
        if(item) void MTReader.open(item,refreshLibrary,readerHooks);
      }
      return;
    }

    if (!t.closest('#popover-root') && !t.closest('#btn-stats')) closePopover();

    var download = t.closest('.mt-download');
    if (download) {
      if (!activeDoc()) return showToast('没有可导出的文档');
      closeOverlays();
      window.MTPrint.menu(download, applyAction);
      return;
    }
    var backdrop = t.closest('[data-overlay-backdrop]');
    if (backdrop && t === backdrop) { e.preventDefault(); closeOverlays(); return; }

    var modalClose = t.closest('[data-modal-close]');
    if (modalClose) { e.preventDefault(); closeOverlays(); return; }

    var menuCat = t.closest('[data-menu-cat]');
    if (menuCat) { e.preventDefault(); ui.menuCat = menuCat.getAttribute('data-menu-cat'); renderMenuContent(); return; }

    var updateBtn = t.closest('[data-update-action]');
    if (updateBtn) { e.preventDefault(); handleUpdateAction(updateBtn.getAttribute('data-update-action')); return; }

    var modalAction = t.closest('[data-modal-action]');
    if (modalAction) { e.preventDefault(); handleModalAction(modalAction.getAttribute('data-modal-action')); return; }

    var docAction = t.closest('[data-doc-action]');
    if (docAction) { e.preventDefault(); handleDocAction(docAction.getAttribute('data-doc-action'), docAction.getAttribute('data-doc-id')); return; }

    var docMenu = t.closest('[data-doc-menu]');
    if (docMenu) { e.preventDefault(); e.stopPropagation(); openModal({ type: 'doc-actions', docId: docMenu.getAttribute('data-doc-menu') }); return; }

    var openDocBtn = t.closest('[data-open-doc]');
    if (openDocBtn) { e.preventDefault(); closeOverlays(); void openDoc(openDocBtn.getAttribute('data-open-doc')); return; }

    var tocBtn = t.closest('[data-toc-index]');
    if (tocBtn) { e.preventDefault(); scrollToBlock(Number(tocBtn.getAttribute('data-toc-index'))); return; }

    var actionEl = t.closest('[data-action]');
    if (actionEl) {
      e.preventDefault();
      var action = actionEl.getAttribute('data-action');
      var arg = actionEl.getAttribute('data-arg');
      if (actionEl.closest('.menu-sheet') || actionEl.closest('.modal-overlay')) closeOverlays();
      applyAction(action, arg);
      return;
    }

    var stepBtn = t.closest('[data-setting-step]');
    if (stepBtn) {
      e.preventDefault();
      handleSettingStep(stepBtn.getAttribute('data-setting-step'), Number(stepBtn.getAttribute('data-delta')));
      return;
    }

    var setBtn = t.closest('[data-setting]');
    if (setBtn) {
      e.preventDefault();
      updateSetting(setBtn.getAttribute('data-setting'), setBtn.getAttribute('data-value'));
      return;
    }

    var switchBtn = t.closest('[data-setting-switch]');
    if (switchBtn) {
      e.preventDefault();
      var key = switchBtn.getAttribute('data-setting-switch');
      updateSetting(key, !state.settings[key]);
      return;
    }
  }

  function onDocumentInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'file-search') { ui.fileSearch = t.value; renderSidebarFilesList(); }
    else if (t.id === 'mobile-lib-search') { ui.mobileLibSearch = t.value; renderMobileLibraryList(); }
  }

  function onDocumentChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.matches && t.matches('[data-setting-select]')) {
      var key = t.getAttribute('data-setting-select');
      var value = key === 'editorWidth' ? Number(t.value) : t.value;
      updateSetting(key, value);
    }
  }

  function onGlobalKeydown(e) {
    if (MTReader.active() || window.MTPrint.active()) return;
    var key = e.key;
    var mod = e.ctrlKey || e.metaKey;

    if (ui.modal && ui.modal.type === 'rename' && key === 'Enter' && document.activeElement && document.activeElement.id === 'rename-input') {
      e.preventDefault();
      void confirmRename();
      return;
    }
    if (ui.modal && ui.modal.type === 'delete' && key === 'Enter' && (!document.activeElement || document.activeElement.tagName !== 'BUTTON')) {
      e.preventDefault();
      void confirmDelete();
      return;
    }

    if (key === 'Escape') {
      if (ui.menuOpen || ui.modal) { e.preventDefault(); closeOverlays(); return; }
      var pop = $('#popover-root');
      if (pop && pop.innerHTML) { e.preventDefault(); closePopover(); return; }
      if (ui.find.open) { e.preventDefault(); closeFind(); return; }
      if (ui.mobileDrawerOpen) { e.preventDefault(); closeMobileDrawer(); return; }
      if (ui.editing) { e.preventDefault(); commitEditing(); return; }
      if (ui.mobilePreview) { e.preventDefault(); toggleMobilePreview(); return; }
      return;
    }

    if (ui.menuOpen || ui.modal) {
      if (key === 'Tab') trapFocus(e, $('#overlay-root'));
      return;
    }

    if (mod && !e.altKey && (key === 's' || key === 'S')) { e.preventDefault(); void manualSave(); return; }
    if (mod && !e.altKey && !e.shiftKey && (key === 'n' || key === 'N')) { e.preventDefault(); void newDoc(); return; }
    if (mod && !e.altKey && !e.shiftKey && (key === 'o' || key === 'O')) { e.preventDefault(); var fi = $('#file-input'); if (fi) fi.click(); return; }
    if (mod && !e.altKey && !e.shiftKey && (key === 'e' || key === 'E')) { e.preventDefault(); toggleSourceMode(); return; }
    if (mod && !e.altKey && !e.shiftKey && (key === 'f' || key === 'F')) { e.preventDefault(); openFind(false); return; }
    if (mod && !e.altKey && (key === 'h' || key === 'H')) { e.preventDefault(); openFind(true); return; }
    if (mod && !e.altKey && !e.shiftKey && key === ',') { e.preventDefault(); openSettingsModal(); return; }
    if (mod && e.shiftKey && (e.code === 'KeyP' || key === 'P' || key === 'p')) { e.preventDefault(); if (ui.menuOpen) closeOverlays(); else openMenu('file'); return; }
    if (mod && e.shiftKey && (e.code === 'KeyL' || key === 'L' || key === 'l')) { e.preventDefault(); toggleSidebar(); return; }

    if (mod && !e.altKey && e.shiftKey && /^Digit[1-6]$/.test(e.code || '')) {
      e.preventDefault();
      applyAction('heading' + e.code.slice(-1));
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && /^Digit[1-6]$/.test(e.code || '')) {
      e.preventDefault();
      applyAction('heading' + e.code.slice(-1));
      return;
    }
    if (mod && e.shiftKey) {
      if (e.code === 'Digit8') { e.preventDefault(); applyAction('bullet-list'); return; }
      if (e.code === 'Digit7') { e.preventDefault(); applyAction('ordered-list'); return; }
      if (e.code === 'Digit9') { e.preventDefault(); applyAction('task-list'); return; }
      if (e.code === 'KeyQ') { e.preventDefault(); applyAction('quote'); return; }
      if (e.code === 'KeyC') { e.preventDefault(); applyAction('code-block'); return; }
      if (e.code === 'KeyZ') { e.preventDefault(); redoContent(); return; }
    }
    if (mod && !e.altKey && !e.shiftKey) {
      if (e.code === 'KeyB') { e.preventDefault(); applyAction('fmt-bold'); return; }
      if (e.code === 'KeyI') { e.preventDefault(); applyAction('fmt-italic'); return; }
      if (e.code === 'KeyK') { e.preventDefault(); applyAction('fmt-link'); return; }
      if (e.code === 'Backquote') { e.preventDefault(); applyAction('fmt-code'); return; }
      if (e.code === 'Equal' || e.code === 'NumpadAdd' || key === '+') { e.preventDefault(); setZoom(ui.zoom + 0.1); return; }
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); setZoom(ui.zoom - 0.1); return; }
      if (e.code === 'Digit0' || e.code === 'Numpad0') { e.preventDefault(); setZoom(1); return; }
      if (e.code === 'KeyZ') { return; /* native undo in text fields; handled by browser */ }
    }
    if (key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  }

  var viewportWidth = window.innerWidth;
  function onWindowResize() {
    if (window.innerWidth === viewportWidth) return;
    viewportWidth = window.innerWidth;
    if (!isMobileViewport() && ui.mobileDrawerOpen) {
      ui.mobileDrawerOpen = false;
      applySidebarState();
    }
    applySidebarState();
    renderMobile();
  }

  /* ---------------- Android bridge hooks ---------------- */

  window.__onUpdateEvent = function (payload) {
    try {
      var ev = typeof payload === 'string' ? JSON.parse(payload) : payload;
      handleUpdateEvent(ev);
    } catch (err) {
      setUpdateError('更新状态解析失败，请重试');
    }
  };

  window.__androidBack = function () {
    if (window.MTPrint.back() || MTReader.back()) return true;
    if (ui.menuOpen || ui.modal) { closeOverlays(); return true; }
    var pop = $('#popover-root');
    if (pop && pop.innerHTML) { closePopover(); return true; }
    if (ui.find.open) { closeFind(); return true; }
    if (ui.mobileDrawerOpen) { closeMobileDrawer(); return true; }
    if (ui.editing) { commitEditing(); return true; }
    if (!isMobileViewport()) return false;
    if (ui.mobileView === 'settings') {
      onMobileNav('editor');
      return true;
    }
    if (ui.mobileView === 'library') return false;
    if (ui.mobilePreview) { ui.mobilePreview = false; applySidebarState(); renderEditor(); renderMobile(); return true; }
    if (activeDoc()) { onMobileNav('library'); return true; }
    return false;
  };

  window.__onAppPause = function () {
    saveViewState();
    if (state.settings.autoSave) {
      try { if (ui.editing) syncEditingIntoDoc(); } catch (err) { /* ignore */ }
      if (dirtyCounter <= savedCounter && ui.saveState !== 'error') return;
      try { if (store && store.kind!=='remote' && !window.AndroidBridge?.saveChanges) void store.commit().catch(()=>{}); } catch (err) { /* best effort before pause */ }
      void flushSave();
    }
  };

  /* ---------------- Init ---------------- */

  async function init() {
    try {
      store = createStore();
      var loaded;
      try {
        loaded = await store.load();
      } catch (loadErr) {
        console.error('MarkText store load failed', loadErr);
        if (store.kind === 'remote') {
          store = createOfflineStore('local');
          loaded = await store.load();
          pendingInitToast = '未连接本地服务，已切换为浏览器本地保存';
        } else {
          throw loadErr;
        }
      }
      try { await MTFiles.init(store.kind==='remote' && !!loaded.readerStorage); }
      catch { pendingInitToast='无法载入本机图片和只读文档库'; }
      var normalized = normalizeLoadedState(loaded);
      state.docs = normalized.docs;
      state.settings = normalized.settings;
      state.activeId = normalized.activeId;
      var restored = restoreViewState();
      if (restored) Object.assign(ui, restored);
      resetHistory();
      buildShell();
      bindStaticEvents();
      applySettings();
      refreshCache();
      renderAll();
      if (pendingInitToast) showToast(pendingInitToast, 3200);
    } catch (err) {
      console.error('MarkText init failed', err);
      var app = $('#app');
      if (app) {
        app.innerHTML = '<div class="boot-screen" role="alert"><div>无法载入 MarkText 文档库，请重新加载后再试。</div><button type="button" class="btn" id="boot-retry">重新加载</button></div>';
        var retry = $('#boot-retry');
        if (retry) retry.addEventListener('click', function () { location.reload(); });
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else void init();
})();
