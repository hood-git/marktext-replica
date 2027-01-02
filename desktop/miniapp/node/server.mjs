import { createServer } from 'node:http';
import { open, readdir, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const MAX_DOC_CHARS = 2_000_000;
const MAX_DOCS = 500;
const DEFAULT_UPDATE_MANIFEST_URL = 'https://raw.githubusercontent.com/hood-git/marktext-replica/main/updates/latest.json';
const UPDATE_MANIFEST_LIMIT = 256 * 1024;
const UPDATE_PART_LIMIT = 4 * 1024 * 1024;
const UPDATE_MAX_TOTAL = 32 * 1024 * 1024;
const DESKTOP_BUNDLE_LIMIT = 6 * 1024 * 1024;

const DEFAULT_SETTINGS = {
  theme: 'system',
  fontSize: 16,
  lineHeight: 1.6,
  fontFamily: 'Open Sans',
  editorWidth: 800,
  autoSave: true,
  sourceLineNumbers: true,
  tabSize: 2
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

const WELCOME_MD = `# 欢迎使用 MarkText

这是一个按原生 **MarkText 0.24** 的界面与工作方式复刻的本地 Markdown 编辑器：左侧大纲、实时排版编辑、源代码模式、文档库、明暗主题与导出，都放在同一个安静的工作区里。

> 写作应当安静、直接。你只需专注于内容，排版交给编辑器。

## 快速开始

- 在正文任意位置单击即可编辑，按下 \`Esc\` 或点击空白处完成当前段落
- 按 \`Enter\` 新建段落；在列表中按 \`Enter\` 会自动续写下一项
- 按 \`Ctrl+E\` 在实时编辑与源代码模式之间切换
- 按 \`Ctrl+F\` 查找，按 \`Ctrl+H\` 替换；选中文本后可使用 **加粗**、*斜体* 或 \`行内代码\`

## 任务清单

- [x] 复刻 MarkText 的浅色界面与绿色强调色
- [x] 左侧可折叠目录，点击标题跳转
- [x] 文档库自动保存，刷新或重启后仍在
- [ ] 写一篇属于你的 Markdown 文档

## 代码块

\`\`\`javascript
// 点击代码块即可编辑原始 Markdown
function greet(name) {
  return \`你好，\${name}！欢迎回到 MarkText。\`;
}
console.log(greet('Markdown'));
\`\`\`

## 表格

| 功能 | 入口 | 快捷键 |
| --- | --- | --- |
| 源代码模式 | 菜单 → 视图 | Ctrl + E |
| 查找 / 替换 | 菜单 → 编辑 | Ctrl + F / Ctrl + H |
| 新建文档 | 菜单 → 文件 | Ctrl + N |
| 导出 HTML | 菜单 → 文件 | — |

## 数学公式

行内公式：$E = mc^2$，欧拉恒等式 $e^{i\\pi} + 1 = 0$。

块级公式：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

---

更多语法与快捷键可在左上角菜单的「帮助」中查看。`;

const MATH_MD = `# 数学公式测试

行内公式：质能方程 $E = mc^2$，欧拉公式 $e^{i\\pi} + 1 = 0$，以及 $\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}$。

块级公式：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

矩阵：

$$
\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\begin{pmatrix} x \\\\ y \\end{pmatrix} = \\begin{pmatrix} ax + by \\\\ cx + dy \\end{pmatrix}
$$

对齐公式：

$$
\\begin{aligned} (a + b)^2 &= a^2 + 2ab + b^2 \\\\ (a - b)^2 &= a^2 - 2ab + b^2 \\end{aligned}
$$

分段函数：

$$
f(x) = \\begin{cases} x^2 & x \\ge 0 \\\\ -x & x < 0 \\end{cases}
$$`;

const SYNTAX_MD = `# Markdown 语法速查

## 标题与段落

使用 \`#\` 到 \`######\` 表示一到六级标题。普通段落直接输入文字；两个段落之间保留一个空行。

## 行内格式

- **加粗**：\`**文字**\`
- *斜体*：\`*文字*\`
- ~~删除线~~：\`~~文字~~\`
- \`行内代码\`：用反引号包裹
- [链接](https://github.com/marktext/marktext)：\`[文字](地址)\`

## 引用与列表

> 引用块以 \`>\` 开头，适合摘录与提示。

1. 有序列表以 \`1.\` 开头
2. 在列表中按 Enter 会自动续写编号
3. 按 Tab 可以缩进

- 无序列表以 \`-\` 开头
  - 缩进两格即可得到下一级
- 任务列表写作 \`- [ ] 待办\` 或 \`- [x] 已完成\`

## 代码、表格与分割线

\`\`\`bash
# 三个反引号包裹代码块，可标注语言
echo "Hello, MarkText"
\`\`\`

| 语法 | 写法 |
| --- | --- |
| 表格 | 用竖线 \`|\` 分隔单元格 |
| 分割线 | 单独一行 \`---\` |

---

在左上角菜单「格式」与「段落」中，可以直接使用这些语法对应的命令。`;

function seedState() {
  const now = Date.now();
  return {
    docs: [
      {
        id: 'doc_welcome',
        title: '欢迎使用 MarkText.md',
        folder: '我的文档',
        content: WELCOME_MD,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'doc_math',
        title: '数学公式示例.md',
        folder: '我的文档',
        content: MATH_MD,
        createdAt: now - 1000,
        updatedAt: now - 1000
      },
      {
        id: 'doc_syntax',
        title: 'Markdown 语法速查.md',
        folder: '我的文档',
        content: SYNTAX_MD,
        createdAt: now - 2000,
        updatedAt: now - 2000
      }
    ],
    settings: { ...DEFAULT_SETTINGS },
    activeId: 'doc_welcome'
  };
}

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  return value.length > max ? value.slice(0, max) : value;
}

function normalizeSettings(input, base = DEFAULT_SETTINGS) {
  const out = { ...base };
  if (!input || typeof input !== 'object') return out;
  if (['light', 'dark', 'system'].includes(input.theme)) out.theme = input.theme;
  if (Number.isFinite(input.fontSize)) out.fontSize = Math.min(24, Math.max(13, Math.round(input.fontSize)));
  if (Number.isFinite(input.lineHeight)) out.lineHeight = Math.min(2.2, Math.max(1.2, Math.round(input.lineHeight * 100) / 100));
  if (['Open Sans', 'system', 'serif'].includes(input.fontFamily)) out.fontFamily = input.fontFamily;
  if (Number.isFinite(input.editorWidth)) out.editorWidth = Math.min(1200, Math.max(560, Math.round(input.editorWidth)));
  if (typeof input.autoSave === 'boolean') out.autoSave = input.autoSave;
  if (typeof input.sourceLineNumbers === 'boolean') out.sourceLineNumbers = input.sourceLineNumbers;
  // Keep the paper preset across Mini App restarts even if the loopback
  // port (and hence the browser storage origin) changes.
  const print = input.printDefaults;
  if (print && ['original', 'compact', 'study', 'dense', 'custom'].includes(print.mode)) {
    const saved = { mode: print.mode };
    for (const key of ['font', 'size', 'line', 'space', 'margin', 'gap', 'label']) {
      if (Number.isFinite(print[key])) saved[key] = print[key];
    }
    for (const key of ['smart', 'crop', 'columns']) {
      if (typeof print[key] === 'boolean') saved[key] = print[key];
    }
    out.printDefaults = saved;
  }
  if (Number.isFinite(input.tabSize)) out.tabSize = input.tabSize === 4 ? 4 : 2;
  return out;
}

function normalizeDoc(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const id = typeof doc.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(doc.id) ? doc.id : null;
  const title = cleanText(doc.title ?? '', 200);
  const folder = cleanText(doc.folder ?? '我的文档', 120);
  const content = cleanText(doc.content ?? '', MAX_DOC_CHARS);
  if (!id || title === null || folder === null || content === null) return null;
  const createdAt = Number.isFinite(doc.createdAt) ? doc.createdAt : Date.now();
  const updatedAt = Number.isFinite(doc.updatedAt) ? doc.updatedAt : createdAt;
  return { id, title: title || '未命名.md', folder: folder || '我的文档', content, createdAt, updatedAt };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return seedState();
  const docs = Array.isArray(raw.docs) ? raw.docs.map(normalizeDoc).filter(Boolean).slice(0, MAX_DOCS) : [];
  const activeId = docs.some((d) => d.id === raw.activeId) ? raw.activeId : (docs[0]?.id ?? null);
  return {
    docs,
    settings: normalizeSettings(raw.settings, DEFAULT_SETTINGS),
    activeId
  };
}

function json(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  response.end(body);
}

function readBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        rejectBody(Object.assign(new Error('payload_too_large'), { status: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        const parsed = text ? JSON.parse(text) : {};
        resolveBody(parsed);
      } catch {
        rejectBody(Object.assign(new Error('invalid_json'), { status: 400 }));
      }
    });
    request.on('error', () => rejectBody(Object.assign(new Error('request_error'), { status: 400 })));
  });
}

async function atomicWrite(target, text) {
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  await writeFile(tmp, text, 'utf8');
  try {
    await rename(tmp, target);
  } catch (error) {
    if (error && (error.code === 'EEXIST' || error.code === 'EPERM')) {
      try { await unlink(target); } catch { /* target may not exist */ }
      await rename(tmp, target);
    } else {
      try { await unlink(tmp); } catch { /* best effort */ }
      throw error;
    }
  }
}

/* ---------------- Desktop update channel helpers ---------------- */

function semverParts(value) {
  const match = String(value || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compareSemver(a, b) {
  const pa = semverParts(a);
  const pb = semverParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]';
}

function isAllowedUpdateUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

async function fetchUpdateBuffer(url, maxBytes, timeoutMs) {
  if (!isAllowedUpdateUrl(url)) {
    throw Object.assign(new Error('update_url_not_allowed'), { code: 'network_error' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'user-agent': 'MarkText-Replica-Desktop/1.1', accept: '*/*' }
    });
    if (!res.ok) {
      throw Object.assign(new Error(`update_http_${res.status}`), { code: 'network_error' });
    }
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared && declared > maxBytes) {
      throw Object.assign(new Error('update_too_large'), { code: 'invalid_manifest' });
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw Object.assign(new Error('update_too_large'), { code: 'invalid_manifest' });
    }
    return buffer;
  } catch (error) {
    if (error && error.code) throw error;
    if (error && error.name === 'AbortError') {
      throw Object.assign(new Error('update_timeout'), { code: 'network_error' });
    }
    throw Object.assign(new Error('update_fetch_failed'), { code: 'network_error' });
  } finally {
    clearTimeout(timer);
  }
}

function readUpdateNotes(value) {
  let list = [];
  if (Array.isArray(value)) list = value.map((item) => String(item || '').trim());
  else if (typeof value === 'string') list = value.split(/\r?\n/).map((item) => item.trim());
  return list.filter(Boolean).slice(0, 20);
}

function validateUpdateParts(parts) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 80) return null;
  const out = [];
  for (const item of parts) {
    const rel = typeof item === 'string' ? item : (item && typeof item.path === 'string' ? item.path : null);
    if (!rel || rel.length > 240 || rel.startsWith('/') || rel.includes('\\')) return null;
    const segments = rel.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
    out.push(rel);
  }
  return out;
}

function normalizeUpdateManifest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const version = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!semverParts(version)) return null;
  const notes = readUpdateNotes(raw.notes);
  let desktop = null;
  if (raw.desktop && typeof raw.desktop === 'object') {
    const desktopVersion = typeof raw.desktop.version === 'string' ? raw.desktop.version.trim() : version;
    const parts = validateUpdateParts(raw.desktop.parts);
    const sha = typeof raw.desktop.sha256 === 'string' ? raw.desktop.sha256.toLowerCase() : '';
    const size = Number(raw.desktop.size) || 0;
    if (semverParts(desktopVersion) && parts && /^[0-9a-f]{64}$/.test(sha)) {
      desktop = { version: desktopVersion, parts, sha256: sha, size };
    }
  }
  let android = null;
  if (raw.android && typeof raw.android === 'object') {
    const parts = validateUpdateParts(raw.android.parts);
    const sha = typeof raw.android.sha256 === 'string' ? raw.android.sha256.toLowerCase() : '';
    const versionCode = Number(raw.android.versionCode) || 0;
    const versionName = typeof raw.android.versionName === 'string' ? raw.android.versionName.trim() : version;
    const size = Number(raw.android.size) || 0;
    if (versionCode > 0 && parts && /^[0-9a-f]{64}$/.test(sha)) {
      android = { versionCode, versionName, parts, sha256: sha, size };
    }
  }
  return {
    version,
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : '',
    notes,
    desktop,
    android
  };
}

async function fetchUpdateBufferWithRetry(url, maxBytes, timeoutMs) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchUpdateBuffer(url, maxBytes, timeoutMs);
    } catch (error) {
      lastError = error;
      if (error && error.code === 'invalid_manifest') throw error;
      if (attempt === 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, 650));
    }
  }
  throw lastError;
}

async function fetchUpdateManifest(manifestUrl) {
  const buffer = await fetchUpdateBufferWithRetry(manifestUrl, UPDATE_MANIFEST_LIMIT, 12000);
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Object.assign(new Error('update_manifest_invalid'), { code: 'invalid_manifest' });
  }
  const manifest = normalizeUpdateManifest(parsed);
  if (!manifest) throw Object.assign(new Error('update_manifest_invalid'), { code: 'invalid_manifest' });
  return manifest;
}

async function fetchUpdatePartsText(baseUrl, parts) {
  const base = new URL(baseUrl);
  const chunks = [];
  let total = 0;
  for (const rel of parts) {
    const partUrl = new URL(rel, base).toString();
    if (new URL(partUrl).origin !== base.origin) {
      throw Object.assign(new Error('update_part_origin'), { code: 'network_error' });
    }
    const buffer = await fetchUpdateBufferWithRetry(partUrl, UPDATE_PART_LIMIT, 25000);
    total += buffer.length;
    if (total > UPDATE_MAX_TOTAL + 1024 * 1024) {
      throw Object.assign(new Error('update_too_large'), { code: 'invalid_manifest' });
    }
    chunks.push(buffer.toString('utf8').trim());
  }
  return chunks.join('');
}

function validateDesktopBundle(bundle, expectedVersion) {
  if (!bundle || typeof bundle !== 'object' || !bundle.files || typeof bundle.files !== 'object') return null;
  if (bundle.version !== expectedVersion) return null;
  const entries = Object.entries(bundle.files);
  if (!entries.length || entries.length > 60) return null;
  const files = [];
  let total = 0;
  for (const [rel, content] of entries) {
    if (typeof content !== 'string') return null;
    if (rel.length > 160 || rel.startsWith('/') || rel.includes('\\')) return null;
    const segments = rel.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
    if (!/^[A-Za-z0-9_./-]+$/.test(rel)) return null;
    const lower = rel.toLowerCase();
    if (!/\.(html|css|js)$/.test(lower)) return null;
    if (lower.startsWith('node/')) return null;
    total += Buffer.byteLength(content, 'utf8');
    if (total > DESKTOP_BUNDLE_LIMIT) return null;
    files.push([rel, content]);
  }
  if (!files.some(([rel]) => rel === 'index.html')) return null;
  return files;
}

/**
 * @param {import('./miniapp-api.js').MiniAppContext} context
 */
export async function start(context) {
  const dataDir = context.dataDir;
  const stateFile = join(dataDir, 'marktext-state.json');
  const updatesDir = join(dataDir, 'updates');
  const clientRoot = resolve(context.pluginRoot, 'miniapp', 'client');
  const updateManifestUrl = process.env.MARKTEXT_UPDATE_URL || DEFAULT_UPDATE_MANIFEST_URL;
  let baseVersion = '1.1.0';
  let activeUpdate = null;
  let desktopInstallBusy = false;
  await mkdir(dataDir, { recursive: true });
  await mkdir(updatesDir, { recursive: true });
  try {
    const pluginManifest = JSON.parse(await readFile(join(context.pluginRoot, '.minimax-plugin', 'plugin.json'), 'utf8'));
    if (semverParts(pluginManifest.version)) baseVersion = pluginManifest.version;
  } catch { /* keep fallback version */ }

  async function loadActiveUpdate() {
    try {
      const raw = JSON.parse(await readFile(join(updatesDir, 'active.json'), 'utf8'));
      const version = typeof raw.version === 'string' && semverParts(raw.version) ? raw.version : null;
      const dir = typeof raw.dir === 'string' ? raw.dir : null;
      if (!version || !dir || dir.includes('/') || dir.includes('\\') || dir.includes('..')) return;
      if (compareSemver(version, baseVersion) <= 0) return;
      const root = resolve(updatesDir, dir, 'client');
      const parent = resolve(updatesDir) + sep;
      if (!root.startsWith(parent)) return;
      const info = await stat(join(root, 'index.html'));
      if (!info.isFile()) return;
      activeUpdate = { version, root };
    } catch { /* no installed update yet */ }
  }

  function currentDesktopVersion() {
    return activeUpdate ? activeUpdate.version : baseVersion;
  }

  async function installDesktopUpdate(manifest) {
    const desktop = manifest.desktop;
    const text = await fetchUpdatePartsText(updateManifestUrl, desktop.parts);
    const clean = text.replace(/\s+/g, '');
    const bundleBytes = Buffer.from(clean, 'base64');
    if (desktop.size && bundleBytes.length !== desktop.size) {
      throw Object.assign(new Error('size_mismatch'), { code: 'verify_failed' });
    }
    const actualSha = sha256Hex(bundleBytes);
    if (actualSha !== desktop.sha256) {
      throw Object.assign(new Error('sha_mismatch'), { code: 'verify_failed' });
    }
    let bundle;
    try {
      bundle = JSON.parse(bundleBytes.toString('utf8'));
    } catch {
      throw Object.assign(new Error('bundle_json'), { code: 'invalid_manifest' });
    }
    const files = validateDesktopBundle(bundle, desktop.version);
    if (!files) throw Object.assign(new Error('bundle_invalid'), { code: 'invalid_manifest' });
    const safeDir = `client-${desktop.version.replace(/[^A-Za-z0-9._-]/g, '_')}-${actualSha.slice(0, 8)}`;
    const stageRoot = resolve(updatesDir, safeDir);
    const stageClient = resolve(stageRoot, 'client');
    await mkdir(stageClient, { recursive: true });
    for (const [rel, content] of files) {
      const target = resolve(stageClient, rel);
      if (target !== stageClient && !target.startsWith(`${stageClient}${sep}`)) {
        throw Object.assign(new Error('path_escape'), { code: 'invalid_manifest' });
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
    }
    const installedAt = new Date().toISOString();
    await atomicWrite(join(updatesDir, 'active.json'), JSON.stringify({
      version: desktop.version,
      dir: safeDir,
      sha256: actualSha,
      installedAt
    }, null, 2));
    activeUpdate = { version: desktop.version, root: stageClient };
    return { version: desktop.version, files: files.length, installedAt, sha256: actualSha };
  }

  await loadActiveUpdate();

  const ready = (async () => {
    try {
      const text = await readFile(stateFile, 'utf8');
      return normalizeState(JSON.parse(text));
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        const seeded = seedState();
        await atomicWrite(stateFile, JSON.stringify(seeded, null, 2));
        return seeded;
      }
      context.logger.warn('marktext.state_recovered', { reason: 'unreadable_state' });
      try {
        await rename(stateFile, `${stateFile}.corrupt-${Date.now()}.bak`);
      } catch { /* keep original if backup fails */ }
      return seedState();
    }
  })();

  let state = await ready;
  let opChain = Promise.resolve();

  function mutate(mutator) {
    const run = opChain.then(async () => {
      const draft = { ...state, docs: state.docs.slice() };
      // Document strings and settings are immutable between transactions.
      // The editor replaces only the row it modifies.
      const result = mutator(draft);
      await atomicWrite(stateFile, JSON.stringify(draft));
      state = draft;
      return result;
    });
    opChain = run.catch(() => undefined);
    return run;
  }

  async function serveStatic(response, urlPath) {
    const safe = urlPath === '/' || urlPath === '/dashboard' ? '/index.html' : urlPath;
    let decoded;
    try {
      decoded = decodeURIComponent(safe);
    } catch {
      return false;
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return false;
    const roots = activeUpdate ? [activeUpdate.root, clientRoot] : [clientRoot];
    for (const root of roots) {
      const filePath = resolve(root, `.${decoded}`);
      if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) continue;
      try {
        const info = await stat(filePath);
        if (!info.isFile()) continue;
        const etag = 'W/"' + info.size + '-' + info.mtimeMs + '-' + currentDesktopVersion() + '"';
        if (extname(filePath) !== '.html' && response.req?.headers['if-none-match'] === etag) {
          response.writeHead(304, { etag, 'cache-control':'no-cache' });response.end();return true;
        }
        const data = await readFile(filePath);
        const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
        response.writeHead(200, {
          'content-type': type,
          'content-length': data.length, etag,
          'cache-control': extname(filePath) === '.html' ? 'no-store' : 'no-cache',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer'
        });
        response.end(data);
        return true;
      } catch { /* try the next root */ }
    }
    return false;
  }

  async function handleApi(request, response, url) {
    const method = request.method || 'GET';
    const path = url.pathname;

    if (path === '/api/health' && method === 'GET') {
      return json(response, 200, { ok: true, docs: state.docs.length, version: currentDesktopVersion() });
    }

    if (path === '/api/update/check' && method === 'GET') {
      const currentVersion = currentDesktopVersion();
      const checkedAt = new Date().toISOString();
      try {
        const manifest = await fetchUpdateManifest(updateManifestUrl);
        const desktop = manifest.desktop;
        const latestVersion = desktop ? desktop.version : manifest.version;
        const available = !!(desktop && compareSemver(latestVersion, currentVersion) > 0);
        return json(response, 200, {
          ok: true,
          platform: 'desktop',
          currentVersion,
          latestVersion,
          available,
          publishedAt: manifest.publishedAt,
          notes: manifest.notes,
          size: available ? desktop.size : 0,
          checkedAt
        });
      } catch (error) {
        context.logger.warn('marktext.update_check_failed', { reason: (error && error.code) || 'unknown' });
        return json(response, 200, {
          ok: false,
          platform: 'desktop',
          currentVersion,
          error: 'check_failed',
          message: '无法连接更新服务器，请检查网络后重试',
          checkedAt
        });
      }
    }

    if (path === '/api/update/install' && method === 'POST') {
      const body = await readBody(request);
      if (desktopInstallBusy) {
        return json(response, 200, { ok: false, error: 'install_busy', message: '正在安装更新，请稍候' });
      }
      desktopInstallBusy = true;
      try {
        const manifest = await fetchUpdateManifest(updateManifestUrl);
        const desktop = manifest.desktop;
        const currentVersion = currentDesktopVersion();
        if (!desktop) {
          return json(response, 200, { ok: false, error: 'no_desktop_update', message: '更新通道中暂时没有桌面端更新' });
        }
        if (compareSemver(desktop.version, currentVersion) <= 0) {
          return json(response, 200, { ok: false, error: 'already_latest', message: '当前已是最新版本' });
        }
        if (body && typeof body.version === 'string' && body.version !== desktop.version) {
          return json(response, 200, { ok: false, error: 'version_changed', message: '更新版本已变化，请重新检查更新' });
        }
        const result = await installDesktopUpdate(manifest);
        context.logger.info('marktext.update_installed', { version: result.version, files: result.files });
        return json(response, 200, { ok: true, version: result.version, installedAt: result.installedAt, files: result.files, reload: true });
      } catch (error) {
        const code = (error && error.code) || 'install_failed';
        context.logger.warn('marktext.update_install_failed', { reason: code });
        const messages = {
          network_error: '下载更新失败，请检查网络后重试',
          verify_failed: '更新包校验失败，请重新检查更新后再试',
          invalid_manifest: '更新通道数据异常，请稍后重试'
        };
        return json(response, 200, { ok: false, error: code, message: messages[code] || '更新安装失败，请稍后重试' });
      } finally {
        desktopInstallBusy = false;
      }
    }


    // Keep imported binaries separate from the Markdown state and its text limits.
    // Only opaque app-generated IDs become filenames. A short JSON header and
    // the file bytes are written together, so a partial import is never listed.
    if (path === '/api/reader' || path.startsWith('/api/reader/')) {
      if (request.headers['x-mt-reader'] !== '1' ||
          (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
        return json(response, 403, {error:'local_only'});
      }
      const dir = join(dataDir, 'reader');
      await mkdir(dir, {recursive:true});
      const valid = /^(?:file-[a-f0-9]{32}|media-[A-Za-z0-9_-]{1,80})$/;
      if (path === '/api/reader' && method === 'GET') {
        const items = [];
        for (const id of await readdir(dir)) {
          if (!valid.test(id) || !id.startsWith('file-')) continue;
          let handle;
          try {
            handle = await open(join(dir,id),'r');
            const buf = Buffer.alloc(2048);
            await handle.read(buf,0,buf.length,0);
            const info = JSON.parse(buf.toString('utf8',0,buf.indexOf(10)));
            items.push({...info,id});
          } catch { /* An unreadable item must not hide other files. */ }
          finally { await handle?.close(); }
        }
        return json(response,200,{items});
      }
      const id = path.slice('/api/reader/'.length);
      if (!valid.test(id)) return json(response,400,{error:'invalid_id'});
      const target = join(dir,id);
      if (method === 'GET') {
        try {
          const bytes = await readFile(target);
          const start = bytes.indexOf(10)+1;
          if (!start || start>2048) throw new Error('bad_header');
          response.writeHead(200,{'content-type':'application/octet-stream','content-length':bytes.length-start,
            'x-content-type-options':'nosniff','cache-control':'no-store'});
          return response.end(bytes.subarray(start));
        } catch(e) {
          if (e.code==='ENOENT') {response.writeHead(204);return response.end();}
          throw e;
        }
      }
      if (method === 'DELETE') {
        try {await unlink(target);} catch(e) {if(e.code!=='ENOENT')throw e;}
        return json(response,200,{ok:true});
      }
      if (method === 'PUT') {
        const max=128*1024*1024+2048;
        if (Number(request.headers['content-length'])>max) return json(response,413,{error:'size'});
        const chunks=[];
        let total=0;
        for await (const data of request) {
          total+=data.length;
          if(total>max)return json(response,413,{error:'size'});
          chunks.push(data);
        }
        const bytes=Buffer.concat(chunks);
        const end=bytes.indexOf(10);
        if(end<2 || end>2047)return json(response,400,{error:'header'});
        let info;
        try { info=JSON.parse(bytes.toString('utf8',0,end)); } catch {}
        if(!info || info.id!==id || !['pdf','docx','media'].includes(info.kind) ||
           (info.kind==='media')!==id.startsWith('media-') || typeof info.name!=='string' || info.name.length>255) {
          return json(response,400,{error:'metadata'});
        }
        const tmp=join(dir,'.incoming-'+randomUUID());
        try {await writeFile(tmp,bytes,{flag:'wx'}); await rename(tmp,target);}
        catch(e){await unlink(tmp).catch(()=>{});throw e;}
        return json(response,200,{ok:true});
      }
      return json(response,405,{error:'method'});
    }

    if (path === '/api/state' && method === 'GET') {
      return json(response, 200, {...state,readerStorage:true});
    }

    if (path === '/api/docs' && method === 'POST') {
      const body = await readBody(request);
      const doc = body && body.doc;
      if (!doc || typeof doc !== 'object') {
        return json(response, 400, { error: 'invalid_doc' });
      }
      const title = cleanText(doc.title ?? '', 200);
      const folder = cleanText(doc.folder ?? '我的文档', 120);
      const content = cleanText(doc.content ?? '', MAX_DOC_CHARS);
      if (title === null || folder === null || content === null) {
        return json(response, 400, { error: 'invalid_doc_fields' });
      }
      if (state.docs.length >= MAX_DOCS) {
        return json(response, 409, { error: 'library_full' });
      }
      const saved = await mutate((draft) => {
        const now = Date.now();
        const created = {
          id: `doc_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
          title: title || '未命名.md',
          folder: folder || '我的文档',
          content,
          createdAt: now,
          updatedAt: now
        };
        draft.docs.unshift(created);
        draft.activeId = created.id;
        return created;
      });
      return json(response, 201, { doc: saved, activeId: saved.id });
    }

    const docMatch = path.match(/^\/api\/docs\/([A-Za-z0-9_-]{1,80})$/);
    if (docMatch) {
      const id = docMatch[1];
      if (method === 'PUT') {
        const body = await readBody(request);
        const patch = body && body.doc;
        if (!patch || typeof patch !== 'object') {
          return json(response, 400, { error: 'invalid_doc' });
        }
        if (!state.docs.some((d) => d.id === id)) {
          return json(response, 404, { error: 'doc_not_found' });
        }
        const hasTitle = typeof patch.title === 'string';
        const hasFolder = typeof patch.folder === 'string';
        const hasContent = typeof patch.content === 'string';
        const title = hasTitle ? cleanText(patch.title, 200) : undefined;
        const folder = hasFolder ? cleanText(patch.folder, 120) : undefined;
        const content = hasContent ? cleanText(patch.content, MAX_DOC_CHARS) : undefined;
        if ((hasTitle && title === null) || (hasFolder && folder === null) || (hasContent && content === null)) {
          return json(response, 400, { error: 'invalid_doc_fields' });
        }
        const saved = await mutate((draft) => {
          const index = draft.docs.findIndex((d) => d.id === id);
          const target = index < 0 ? null : (draft.docs[index] = { ...draft.docs[index] });
          if (!target) return null;
          if (hasTitle) target.title = title || '未命名.md';
          if (hasFolder) target.folder = folder || '我的文档';
          if (hasContent) target.content = content;
          target.updatedAt = Date.now();
          return target;
        });
        if (!saved) return json(response, 404, { error: 'doc_not_found' });
        return json(response, 200, { doc: saved });
      }
      if (method === 'DELETE') {
        if (!state.docs.some((d) => d.id === id)) {
          return json(response, 404, { error: 'doc_not_found' });
        }
        const result = await mutate((draft) => {
          draft.docs = draft.docs.filter((d) => d.id !== id);
          if (draft.activeId === id) draft.activeId = draft.docs[0]?.id ?? null;
          return { activeId: draft.activeId };
        });
        return json(response, 200, { ok: true, activeId: result.activeId });
      }
      return json(response, 405, { error: 'method_not_allowed' });
    }

    if (path === '/api/settings' && method === 'PUT') {
      const body = await readBody(request);
      const saved = await mutate((draft) => {
        draft.settings = normalizeSettings(body && body.settings, draft.settings);
        return draft.settings;
      });
      return json(response, 200, { settings: saved });
    }

    if (path === '/api/active' && method === 'PUT') {
      const body = await readBody(request);
      const activeId = body && (body.activeId === null || typeof body.activeId === 'string') ? body.activeId : undefined;
      if (activeId === undefined || (activeId !== null && !state.docs.some((d) => d.id === activeId))) {
        return json(response, 400, { error: 'invalid_active_id' });
      }
      await mutate((draft) => {
        draft.activeId = activeId;
      });
      return json(response, 200, { ok: true, activeId });
    }

    return json(response, 404, { error: 'not_found' });
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://miniapp.local');
    if (url.pathname.startsWith('/__mavis/')) {
      response.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'not_found' }));
      return;
    }
    try {
      if (url.pathname === '/favicon.ico' && (request.method === 'GET' || request.method === 'HEAD')) {
        response.writeHead(204, { 'cache-control': 'public, max-age=3600' });
        response.end();
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url);
        return;
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && (url.pathname === '/dashboard' || url.pathname === '/' || !url.pathname.startsWith('/api/'))) {
        if (await serveStatic(response, url.pathname)) return;
      }
      response.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
      response.end(JSON.stringify({ error: 'not_found' }));
    } catch (error) {
      const status = Number.isInteger(error && error.status) ? error.status : 500;
      if (status >= 500) {
        context.logger.error('marktext.request_failed', { status });
      }
      if (!response.headersSent) {
        json(response, status, { error: status === 413 ? 'payload_too_large' : (status === 400 ? 'bad_request' : 'internal_error') });
      } else {
        try { response.end(); } catch { /* already closed */ }
      }
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    const onError = (error) => rejectListen(error);
    server.once('error', onError);
    server.listen(context.listen.port, context.listen.host, () => {
      server.off('error', onError);
      resolveListen(undefined);
    });
  });
  context.logger.info('marktext.runtime.listening');

  let disposed = false;
  let disposal;
  const dispose = () => {
    if (disposal) return disposal;
    disposed = true;
    context.signal.removeEventListener('abort', onAbort);
    disposal = new Promise((resolveClose) => {
      server.close(() => resolveClose(undefined));
      if (typeof server.closeAllConnections === 'function') {
        try { server.closeAllConnections(); } catch { /* best effort */ }
      }
    });
    return disposal;
  };
  const onAbort = () => { void dispose().catch(() => undefined); };
  context.signal.addEventListener('abort', onAbort, { once: true });
  if (context.signal.aborted) await dispose();
  // `disposed` is intentionally read here so the variable is part of the lifecycle closure.
  void disposed;

  return { dispose };
}
