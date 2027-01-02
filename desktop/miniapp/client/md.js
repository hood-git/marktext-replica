/* Markdown parser, renderer and helpers for the MarkText replica. No external dependencies. */
(function (global) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function normalizeMarkdown(md) {
    return String(md == null ? '' : md).replace(/\r\n?/g, '\n');
  }

  function expandTabs(text) {
    return String(text).replace(/\t/g, '  ');
  }

  var LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  var HR_RE = /^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/;
  var HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
  var FENCE_RE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)?\s*$/;
  var QUOTE_RE = /^\s{0,3}>\s?/;
  var HTML_START_RE = /^<(?:!--|\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s|>|\/))/;

  function isTableSeparator(line) {
    if (!line || line.indexOf('-') < 0) return false;
    var trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    if (!trimmed) return false;
    var cells = trimmed.split('|').map(function (c) { return c.trim(); });
    if (!cells.length) return false;
    return cells.every(function (c) { return /^:?-{3,}:?$/.test(c); });
  }

  function isTableStart(lines, i) {
    var line = lines[i];
    var next = lines[i + 1];
    if (!line || line.indexOf('|') < 0 || !next) return false;
    if (!isTableSeparator(next)) return false;
    return true;
  }

  function isEmailLike(text) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
  }

  function isBlockStart(lines, i, forParagraph) {
    var line = lines[i];
    if (line == null || /^\s*$/.test(line)) return true;
    if (FENCE_RE.test(line)) return true;
    if (HEADING_RE.test(line)) return true;
    if (HR_RE.test(line)) return true;
    if (QUOTE_RE.test(line)) return true;
    if (LIST_RE.test(line)) return true;
    if (/^\s*\$\$\s*$/.test(line)) return true;
    if (/^\s*\$\$.+\$\$\s*$/.test(line)) return true;
    if (/^\s*\\\[\s*$/.test(line)) return true;
    if (/^\s*\\\[.+?\\\]\s*$/.test(line)) return true;
    if (HTML_START_RE.test(line.trim())) {
      if (!forParagraph) return true;
      // A paragraph line beginning with an inline tag should not be split off.
      return false;
    }
    if (isTableStart(lines, i)) return true;
    return false;
  }

  function splitTableRow(line) {
    var s = line.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    s = s.replace(/\\\|/g, '\u0000');
    return s.split('|').map(function (cell) { return cell.replace(/\u0000/g, '|').trim(); });
  }

  function parseListItems(rawLines) {
    var items = [];
    for (var idx = 0; idx < rawLines.length; idx += 1) {
      var line = rawLines[idx];
      var m = line.match(LIST_RE);
      if (m) {
        var spaces = expandTabs(m[1]).length;
        var depth = Math.min(4, Math.floor(spaces / 2));
        var text = m[3];
        var checked = null;
        var task = text.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) {
          checked = task[1].toLowerCase() === 'x';
          text = task[2];
        }
        items.push({
          lineOffset: idx,
          depth: depth,
          ordered: /\d/.test(m[2]),
          marker: m[2],
          checked: checked,
          text: text
        });
      } else if (items.length && line.trim()) {
        items[items.length - 1].text += '\n' + line.trim();
      }
    }
    return items;
  }

  function parseMarkdown(markdown) {
    var lines = normalizeMarkdown(markdown).split('\n');
    var blocks = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (/^\s*$/.test(line)) { i += 1; continue; }

      var fence = line.match(FENCE_RE);
      if (fence) {
        var fenceChar = fence[1].charAt(0);
        var fenceLen = fence[1].length;
        var lang = (fence[2] || '').trim();
        var closeRe = new RegExp('^\\s{0,3}' + (fenceChar === '`' ? '`' : '~') + '{' + fenceLen + ',}\\s*$');
        var rawFence = [line];
        var codeLines = [];
        var j = i + 1;
        var closed = false;
        while (j < lines.length) {
          if (closeRe.test(lines[j])) {
            rawFence.push(lines[j]);
            closed = true;
            j += 1;
            break;
          }
          codeLines.push(lines[j]);
          rawFence.push(lines[j]);
          j += 1;
        }
        blocks.push({ type: 'code', lang: lang, code: codeLines.join('\n'), raw: rawFence.join('\n'), closed: closed });
        i = j;
        continue;
      }

      if (/^\s*\$\$\s*$/.test(line)) {
        var endMath = -1;
        for (var k = i + 1; k < lines.length; k += 1) {
          if (/^\s*\$\$\s*$/.test(lines[k])) { endMath = k; break; }
        }
        if (endMath > i) {
          var mathExpr = lines.slice(i + 1, endMath).join('\n');
          blocks.push({ type: 'math', expr: mathExpr, raw: lines.slice(i, endMath + 1).join('\n') });
          i = endMath + 1;
          continue;
        }
      }
      var singleMath = line.match(/^\s*\$\$(.+?)\$\$\s*$/);
      if (singleMath) {
        blocks.push({ type: 'math', expr: singleMath[1].trim(), raw: line });
        i += 1;
        continue;
      }

      // LaTeX display math with \[ ... \] delimiters (common in ChatGPT / Markdown exports).
      if (/^\s*\\\[\s*$/.test(line)) {
        var endBracketMath = -1;
        for (var bk = i + 1; bk < lines.length; bk += 1) {
          if (/^\s*\\\]\s*$/.test(lines[bk])) { endBracketMath = bk; break; }
        }
        if (endBracketMath > i) {
          var bracketExpr = lines.slice(i + 1, endBracketMath).join('\n');
          blocks.push({ type: 'math', expr: bracketExpr, raw: lines.slice(i, endBracketMath + 1).join('\n') });
          i = endBracketMath + 1;
          continue;
        }
      }
      var singleBracketMath = line.match(/^\s*\\\[(.+?)\\\]\s*$/);
      if (singleBracketMath) {
        blocks.push({ type: 'math', expr: singleBracketMath[1].trim(), raw: line });
        i += 1;
        continue;
      }

      var heading = line.match(HEADING_RE);
      if (heading) {
        blocks.push({ type: 'heading', level: heading[1].length, text: heading[2], raw: line });
        i += 1;
        continue;
      }

      if (HR_RE.test(line)) {
        blocks.push({ type: 'hr', raw: line });
        i += 1;
        continue;
      }

      if (isTableStart(lines, i)) {
        var headerCells = splitTableRow(line);
        var sepCells = splitTableRow(lines[i + 1]);
        var aligns = sepCells.map(function (c) {
          var left = c.charAt(0) === ':';
          var right = c.charAt(c.length - 1) === ':';
          if (left && right) return 'center';
          if (right) return 'right';
          return 'left';
        });
        var rawTable = [line, lines[i + 1]];
        var rows = [];
        var t = i + 2;
        while (t < lines.length && lines[t].trim() && lines[t].indexOf('|') >= 0 && !/^\s*$/.test(lines[t])) {
          var cells = splitTableRow(lines[t]);
          while (cells.length < headerCells.length) cells.push('');
          rows.push(cells.slice(0, headerCells.length));
          rawTable.push(lines[t]);
          t += 1;
        }
        blocks.push({ type: 'table', headers: headerCells, aligns: aligns, rows: rows, raw: rawTable.join('\n') });
        i = t;
        continue;
      }

      if (QUOTE_RE.test(line)) {
        var quoteLines = [];
        var q = i;
        while (q < lines.length) {
          if (QUOTE_RE.test(lines[q])) {
            quoteLines.push(lines[q].replace(QUOTE_RE, ''));
            q += 1;
          } else if (/^\s*$/.test(lines[q]) && q + 1 < lines.length && QUOTE_RE.test(lines[q + 1])) {
            quoteLines.push('');
            q += 1;
          } else {
            break;
          }
        }
        blocks.push({ type: 'blockquote', text: quoteLines.join('\n'), raw: lines.slice(i, q).map(function (l) { return l; }).join('\n') });
        i = q;
        continue;
      }

      if (LIST_RE.test(line)) {
        var listLines = [line];
        var firstMarker = line.match(LIST_RE);
        var listOrdered = /\d/.test(firstMarker[2]);
        var listIndent = expandTabs(firstMarker[1]).length;
        var continuesList = function (candidate) {
          var match = candidate.match(LIST_RE);
          if (!match) return false;
          var isOrdered = /\d/.test(match[2]);
          var indent = expandTabs(match[1]).length;
          return isOrdered === listOrdered || indent > listIndent;
        };
        var p = i + 1;
        while (p < lines.length) {
          if (LIST_RE.test(lines[p])) {
            if (!continuesList(lines[p])) break;
            listLines.push(lines[p]);
            p += 1;
            continue;
          }
          if (/^\s{2,}\S/.test(lines[p])) {
            listLines.push(lines[p]);
            p += 1;
            continue;
          }
          if (/^\s*$/.test(lines[p])) {
            var look = p;
            while (look < lines.length && /^\s*$/.test(lines[look])) look += 1;
            if (look < lines.length && LIST_RE.test(lines[look]) && continuesList(lines[look])) {
              while (p < look) { listLines.push(lines[p]); p += 1; }
              continue;
            }
          }
          break;
        }
        var listRaw = listLines.join('\n');
        blocks.push({ type: 'list', raw: listRaw, items: parseListItems(listLines) });
        i = p;
        continue;
      }

      if (HTML_START_RE.test(line.trim())) {
        var htmlLines = [line];
        var h = i + 1;
        while (h < lines.length && !/^\s*$/.test(lines[h])) {
          htmlLines.push(lines[h]);
          h += 1;
        }
        blocks.push({ type: 'html', html: htmlLines.join('\n'), raw: htmlLines.join('\n') });
        i = h;
        continue;
      }

      var paraLines = [line];
      var r = i + 1;
      while (r < lines.length && !isBlockStart(lines, r, true)) {
        paraLines.push(lines[r]);
        r += 1;
      }
      blocks.push({ type: 'paragraph', text: paraLines.join('\n'), raw: paraLines.join('\n') });
      i = r;
    }
    return blocks;
  }

  function serializeBlocks(blocks) {
    return blocks.map(function (b) { return b.raw; }).join('\n\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  }

  /* ---------------- inline rendering ---------------- */

  function safeUrl(raw, forImage) {
    var url = String(raw || '').trim().replace(/^<|>$/g, '');
    if (!url) return '';
    if (/^(https?:|mailto:|tel:)/i.test(url)) return url;
    if (url.charAt(0) === '#' || url.charAt(0) === '/' || url.indexOf('./') === 0 || url.indexOf('../') === 0) return url;
    if (forImage && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(url)) return url;
    if (!forImage && isEmailLike(url)) return 'mailto:' + url;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return '#';
    return url;
  }

  function plainInline(text) {
    return String(text || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_~`=]/g, '')
      .trim();
  }

  function findClosingEmphasis(text, from, marker) {
    var idx = from;
    while (idx < text.length) {
      idx = text.indexOf(marker, idx);
      if (idx < 0) return -1;
      if (text.charAt(idx - 1) === '\\') { idx += marker.length; continue; }
      if (marker.length === 1) {
        var before = text.charAt(idx - 1);
        var after = text.charAt(idx + 1);
        if (before === marker || after === marker) { idx += 1; continue; }
      }
      if (idx > from) return idx;
      idx += marker.length;
    }
    return -1;
  }

  function matchBracketLink(text, openIndex) {
    if (text.charAt(openIndex) !== '[') return null;
    var depth = 0;
    var j = openIndex;
    var closeIdx = -1;
    while (j < text.length) {
      var ch = text.charAt(j);
      if (ch === '\\') { j += 2; continue; }
      if (ch === '[') depth += 1;
      else if (ch === ']') {
        depth -= 1;
        if (depth === 0) { closeIdx = j; break; }
      } else if (ch === '\n') {
        break;
      }
      j += 1;
    }
    if (closeIdx < 0 || text.charAt(closeIdx + 1) !== '(') return null;
    var p = closeIdx + 2;
    var parenDepth = 1;
    var endIdx = -1;
    while (p < text.length) {
      var c = text.charAt(p);
      if (c === '\\') { p += 2; continue; }
      if (c === '(') parenDepth += 1;
      else if (c === ')') {
        parenDepth -= 1;
        if (parenDepth === 0) { endIdx = p; break; }
      } else if (c === '\n') {
        break;
      }
      p += 1;
    }
    if (endIdx < 0) return null;
    var label = text.slice(openIndex + 1, closeIdx);
    var target = text.slice(closeIdx + 2, endIdx).trim();
    var url = target.replace(/\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/, '').trim();
    return { label: label, url: url, end: endIdx + 1 };
  }

  var CODEX_CITATION_PREFIX = ':codex-file-citation{';

  function decodeSafe(value) {
    try { return decodeURIComponent(value); } catch (err) { return value; }
  }

  function fileBasename(path) {
    var clean = String(path || '').split(/[?#]/)[0].replace(/\\/g, '/').replace(/\/+$/g, '');
    var parts = clean.split('/');
    var name = parts.length ? parts[parts.length - 1] : '';
    name = decodeSafe(name).trim();
    return name || '未命名文件';
  }

  function citationChip(label, name, title) {
    var iconSvg = '<svg class="md-citation-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h5"/></svg>';
    return '<span class="md-citation"' + (title ? ' title="' + esc(title) + '"' : '') + '>' +
      iconSvg + '<span class="md-citation-label">' + esc(label) + '</span><span class="md-citation-name">' + esc(name) + '</span></span>';
  }

  function renderLink(label, url) {
    var target = String(url || '').trim();
    if (/^sandbox:/i.test(target)) {
      var sandboxPath = target.replace(/^sandbox:/i, '');
      return citationChip('来源文件', fileBasename(sandboxPath), '来源路径：' + sandboxPath);
    }
    var safe = safeUrl(target, false);
    return '<a class="md-link" href="' + esc(safe || '#') + '" target="_blank" rel="noopener noreferrer">' + renderInline(label) + '</a>';
  }

  function renderImage(alt, url) {
    var safe = safeUrl(url, true);
    var altText = plainInline(alt);
    if (!safe) return '<span class="md-image-wrap broken" data-alt="' + esc(altText) + '">' + esc(altText || '图片') + '</span>';
    return '<span class="md-image-wrap" data-alt="' + esc(altText || '图片加载失败') + '"><img class="md-image" src="' + esc(safe) + '" alt="' + esc(altText) + '" loading="lazy"></span>';
  }

  function renderInline(source) {
    var text = String(source == null ? '' : source);
    var out = '';
    var i = 0;
    while (i < text.length) {
      var ch = text.charAt(i);

      // LaTeX inline math: \( ... \) (and compact display math \[ ... \] inside a line).
      if (ch === '\\' && text.charAt(i + 1) === '(' && global.MTMath) {
        var inlineMathEnd = text.indexOf('\\)', i + 2);
        var inlineMathNewline = text.indexOf('\n', i + 2);
        if (inlineMathEnd > i + 2 && (inlineMathNewline < 0 || inlineMathEnd < inlineMathNewline)) {
          out += '<span class="math-inline">' + global.MTMath.renderTex(text.slice(i + 2, inlineMathEnd)) + '</span>';
          i = inlineMathEnd + 2;
          continue;
        }
      }
      if (ch === '\\' && text.charAt(i + 1) === '[' && global.MTMath) {
        var inlineBracketEnd = text.indexOf('\\]', i + 2);
        if (inlineBracketEnd > i + 2) {
          out += '<span class="math-inline math-display-inline">' + global.MTMath.renderTex(text.slice(i + 2, inlineBracketEnd)) + '</span>';
          i = inlineBracketEnd + 2;
          continue;
        }
      }

      // ChatGPT-style inline file citation directive.
      if (ch === ':' && text.slice(i, i + CODEX_CITATION_PREFIX.length) === CODEX_CITATION_PREFIX) {
        var citationEnd = text.indexOf('}', i + CODEX_CITATION_PREFIX.length);
        if (citationEnd > 0) {
          var citationBody = text.slice(i + CODEX_CITATION_PREFIX.length, citationEnd);
          var pathMatch = citationBody.match(/path\s*=\s*"([^"]*)"/);
          var purposeMatch = citationBody.match(/purpose\s*=\s*"([^"]*)"/);
          var citationPath = pathMatch ? pathMatch[1].replace(/^sandbox:/i, '') : '';
          var citationPurpose = purposeMatch ? purposeMatch[1] : '';
          var citationLabel = citationPurpose === 'source' ? '上传文件' : (citationPurpose === 'output' ? '生成文件' : '参考文件');
          out += citationChip(citationLabel, fileBasename(citationPath), citationPath);
          i = citationEnd + 1;
          continue;
        }
      }

      if (ch === '\\' && i + 1 < text.length && /[\\`*_{}\[\]()#+\-.!~=<>|$]/.test(text.charAt(i + 1))) {
        out += esc(text.charAt(i + 1));
        i += 2;
        continue;
      }

      if (ch === '`') {
        var run = 1;
        while (text.charAt(i + run) === '`') run += 1;
        var fence = '`'.repeat(run);
        var codeEnd = text.indexOf(fence, i + run);
        if (codeEnd > 0) {
          var code = text.slice(i + run, codeEnd);
          if (run > 1 && code.charAt(0) === ' ' && code.charAt(code.length - 1) === ' ' && code.trim()) {
            code = code.slice(1, -1);
          }
          out += '<code class="md-inline-code">' + esc(code.replace(/\n/g, ' ')) + '</code>';
          i = codeEnd + run;
          continue;
        }
      }

      if (ch === '$' && global.MTMath) {
        if (text.charAt(i + 1) === '$') {
          var ddEnd = text.indexOf('$$', i + 2);
          if (ddEnd > 0) {
            out += '<span class="math-inline math-display-inline">' + global.MTMath.renderTex(text.slice(i + 2, ddEnd)) + '</span>';
            i = ddEnd + 2;
            continue;
          }
        }
        var mj = i + 1;
        var mEnd = -1;
        while (mj < text.length && text.charAt(mj) !== '\n') {
          if (text.charAt(mj) === '\\') { mj += 2; continue; }
          if (text.charAt(mj) === '$') {
            if (text.charAt(mj - 1) !== ' ' && text.charAt(mj - 1) !== '$' && mj > i + 1) mEnd = mj;
            break;
          }
          mj += 1;
        }
        if (mEnd > 0) {
          out += '<span class="math-inline">' + global.MTMath.renderTex(text.slice(i + 1, mEnd)) + '</span>';
          i = mEnd + 1;
          continue;
        }
      }

      if (ch === '!' && text.charAt(i + 1) === '[') {
        var imgLink = matchBracketLink(text, i + 1);
        if (imgLink) {
          out += renderImage(imgLink.label, imgLink.url);
          i = imgLink.end;
          continue;
        }
      }

      if (ch === '[') {
        var link = matchBracketLink(text, i);
        if (link) {
          out += renderLink(link.label, link.url);
          i = link.end;
          continue;
        }
      }

      if (ch === '<') {
        var auto = text.slice(i).match(/^<((?:https?:\/\/|mailto:)[^>\s]+)>/);
        if (auto) {
          out += '<a class="md-link" href="' + esc(auto[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(auto[1]) + '</a>';
          i += auto[0].length;
          continue;
        }
      }

      if (ch === '~' && text.charAt(i + 1) === '~') {
        var delEnd = text.indexOf('~~', i + 2);
        if (delEnd > i + 1) {
          out += '<del>' + renderInline(text.slice(i + 2, delEnd)) + '</del>';
          i = delEnd + 2;
          continue;
        }
      }

      if (ch === '=' && text.charAt(i + 1) === '=') {
        var markEnd = text.indexOf('==', i + 2);
        if (markEnd > i + 1) {
          out += '<mark>' + renderInline(text.slice(i + 2, markEnd)) + '</mark>';
          i = markEnd + 2;
          continue;
        }
      }

      if (ch === '*' || ch === '_') {
        var erun = 1;
        if (text.charAt(i + 1) === ch) erun = text.charAt(i + 2) === ch ? 3 : 2;
        if (ch === '_' && erun === 1 && /[A-Za-z0-9]/.test(text.charAt(i - 1) || '')) {
          out += '_';
          i += 1;
          continue;
        }
        if (ch === '_' && erun === 2 && /[A-Za-z0-9]/.test(text.charAt(i - 1) || '')) {
          out += '__';
          i += 2;
          continue;
        }
        var marker = ch.repeat(erun);
        var emEnd = findClosingEmphasis(text, i + erun, marker);
        if (emEnd > 0) {
          var inner = text.slice(i + erun, emEnd);
          if (inner.trim()) {
            var openTag = erun === 3 ? '<strong><em>' : erun === 2 ? '<strong>' : '<em>';
            var closeTag = erun === 3 ? '</em></strong>' : erun === 2 ? '</strong>' : '</em>';
            out += openTag + renderInline(inner) + closeTag;
            i = emEnd + erun;
            continue;
          }
        }
      }

      if (ch === '\n') {
        out += '<br>';
        i += 1;
        continue;
      }

      var next = i + 1;
      while (next < text.length && '\\`$![<~=*_:\n'.indexOf(text.charAt(next)) < 0) next += 1;
      out += esc(text.slice(i, next));
      i = next;
    }
    return out;
  }

  /* ---------------- code highlighting ---------------- */

  function highlightCode(code, lang) {
    var language = String(lang || '').toLowerCase();
    var source = String(code == null ? '' : code);
    var hashComment = ['py', 'python', 'sh', 'bash', 'zsh', 'shell', 'yaml', 'yml', 'toml', 'rb', 'ruby', 'ps1', 'powershell'].indexOf(language) >= 0;
    var keywords = /\b(?:const|let|var|function|return|if|else|for|while|do|class|extends|new|this|super|import|export|from|default|async|await|try|catch|finally|throw|switch|case|break|continue|typeof|instanceof|in|of|void|delete|yield|static|get|set|public|private|protected|interface|type|enum|implements|def|lambda|None|True|False|elif|pass|with|as|not|and|or|is|print|struct|union|typedef|sizeof|int|float|double|char|long|short|unsigned|signed|bool|boolean|string|auto|namespace|using|template|typename|nullptr|true|false|null|undefined|package|func|go|defer|select|chan|map|range)\b/;
    var pattern;
    if (hashComment) {
      pattern = /(#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
    } else if (language === 'html' || language === 'xml' || language === 'svg' || language === 'vue') {
      pattern = /(<!--[\s\S]*?-->)|(<\/?[\w:-]+)|("[^"]*"|'[^']*')|([A-Za-z_][\w:-]*)/g;
    } else if (language === 'css' || language === 'scss' || language === 'less') {
      pattern = /(\/\*[\s\S]*?\*\/)|("[^"]*"|'[^']*')|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|s|ms|vh|vw)?\b)|([A-Za-z-]+)(?=\s*:)/g;
    } else {
      pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
    }
    var out = '';
    var last = 0;
    var m;
    while ((m = pattern.exec(source)) !== null) {
      if (m.index > last) out += esc(source.slice(last, m.index));
      var token = m[0];
      var cls = '';
      if (m[1] !== undefined) cls = 'tok-comment';
      else if (m[2] !== undefined) cls = (language === 'html' || language === 'xml' || language === 'svg' || language === 'vue') ? 'tok-tag' : 'tok-string';
      else if (m[3] !== undefined) {
        if (language === 'html' || language === 'xml' || language === 'svg' || language === 'vue') cls = 'tok-string';
        else if (language === 'css' || language === 'scss' || language === 'less') cls = 'tok-number';
        else cls = 'tok-number';
      } else if (m[4] !== undefined) {
        if (language === 'html' || language === 'xml' || language === 'svg' || language === 'vue') cls = 'tok-attr';
        else if (language === 'css' || language === 'scss' || language === 'less') cls = 'tok-key';
        else cls = keywords.test(token) ? 'tok-keyword' : '';
      }
      out += cls ? '<span class="' + cls + '">' + esc(token) + '</span>' : esc(token);
      last = m.index + token.length;
      if (token.length === 0) pattern.lastIndex += 1;
    }
    if (last < source.length) out += esc(source.slice(last));
    return out;
  }

  /* ---------------- HTML block sanitizer ---------------- */

  var ALLOWED_TAGS = {
    A: ['href', 'title'], P: [], BR: [], STRONG: [], B: [], EM: [], I: [], DEL: [], S: [], CODE: [], PRE: [],
    BLOCKQUOTE: [], UL: [], OL: [], LI: [], H1: [], H2: [], H3: [], H4: [], H5: [], H6: [], HR: [],
    TABLE: [], THEAD: [], TBODY: [], TFOOT: [], TR: [], TH: ['colspan', 'rowspan', 'align'], TD: ['colspan', 'rowspan', 'align'],
    IMG: ['src', 'alt', 'title'], SPAN: ['class'], DIV: [], SUB: [], SUP: [], KBD: [], MARK: [], U: [], DETAILS: [], SUMMARY: []
  };

  function sanitizeHtml(html) {
    if (typeof DOMParser === 'undefined') return '<pre class="md-html-fallback">' + esc(html) + '</pre>';
    var doc = new DOMParser().parseFromString('<div id="md-html-root">' + html + '</div>', 'text/html');
    var root = doc.getElementById('md-html-root');
    if (!root) return '';
    function clean(node) {
      var children = Array.prototype.slice.call(node.childNodes);
      children.forEach(function (child) {
        if (child.nodeType === 3) return;
        if (child.nodeType !== 1) { child.remove(); return; }
        var tag = child.tagName;
        if (!Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, tag)) {
          if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'VIDEO', 'AUDIO', 'CANVAS'].indexOf(tag) >= 0) {
            child.remove();
          } else {
            clean(child);
            while (child.firstChild) node.insertBefore(child.firstChild, child);
            child.remove();
          }
          return;
        }
        var allowed = ALLOWED_TAGS[tag];
        Array.prototype.slice.call(child.attributes).forEach(function (attr) {
          if (allowed.indexOf(attr.name.toLowerCase()) < 0) child.removeAttribute(attr.name);
        });
        if (tag === 'A') {
          var href = child.getAttribute('href') || '';
          if (!/^(https?:|mailto:|tel:|#|\/|\.)/i.test(href)) child.removeAttribute('href');
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
        if (tag === 'IMG') {
          var src = child.getAttribute('src') || '';
          if (!src || safeUrl(src, true) === '#') child.remove();
          else { child.setAttribute('loading', 'lazy'); child.setAttribute('class', 'md-image'); }
        }
        if (tag === 'SPAN') {
          var cls = child.getAttribute('class') || '';
          if (!/^(math-|md-)/.test(cls)) child.removeAttribute('class');
        }
        clean(child);
      });
    }
    clean(root);
    return root.innerHTML;
  }

  /* ---------------- SVG fenced block rendering ---------------- */

  var svgCache = new Map(), svgCost = 0;

  function svgDataFor(code) {
    var source = String(code || '');
    if (svgCache.has(source)) return svgCache.get(source);
    var result = null;
    if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
      try {
        var doc = new DOMParser().parseFromString(source.trim(), 'image/svg+xml');
        var parserErrors = doc.getElementsByTagName('parsererror');
        var svg = doc.documentElement;
        if ((!parserErrors || parserErrors.length === 0) && svg && svg.localName === 'svg') {
          var blockedTags = { script: 1, foreignobject: 1, iframe: 1, object: 1, embed: 1, audio: 1, video: 1, link: 1, meta: 1, animate: 1, set: 1, handler: 1 };
          var nodes = Array.prototype.slice.call(svg.getElementsByTagName('*'));
          for (var n = 0; n < nodes.length; n += 1) {
            var el = nodes[n];
            var tag = String(el.localName || '').toLowerCase();
            if (blockedTags[tag]) {
              if (el.parentNode) el.parentNode.removeChild(el);
              continue;
            }
            if (tag === 'style') {
              var cssText = String(el.textContent || '');
              if (/@import|url\s*\(\s*['"]?\s*(?:https?:|javascript:)|expression\s*\(/i.test(cssText)) {
                if (el.parentNode) el.parentNode.removeChild(el);
                continue;
              }
            }
            var attrs = Array.prototype.slice.call(el.attributes || []);
            for (var a = 0; a < attrs.length; a += 1) {
              var attr = attrs[a];
              var attrName = String(attr.name || '').toLowerCase();
              var attrValue = String(attr.value || '');
              if (attrName.indexOf('on') === 0) {
                el.removeAttribute(attr.name);
              } else if (attrName === 'href' || attrName === 'xlink:href') {
                if (!/^#/.test(attrValue) && !/^data:image\//i.test(attrValue)) el.removeAttribute(attr.name);
              } else if (attrName === 'style' && /url\s*\(\s*['"]?\s*(?:https?:|javascript:)|@import|expression\s*\(/i.test(attrValue)) {
                el.removeAttribute(attr.name);
              }
            }
          }
          var rootAttrs = Array.prototype.slice.call(svg.attributes || []);
          for (var ra = 0; ra < rootAttrs.length; ra += 1) {
            var rootName = String(rootAttrs[ra].name || '').toLowerCase();
            if (rootName.indexOf('on') === 0) svg.removeAttribute(rootAttrs[ra].name);
          }
          var titleEl = svg.getElementsByTagName('title')[0];
          var descEl = svg.getElementsByTagName('desc')[0];
          var title = titleEl ? String(titleEl.textContent || '').trim() : '';
          var desc = descEl ? String(descEl.textContent || '').trim() : '';
          if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          var serialized = new XMLSerializer().serializeToString(svg);
          if (serialized && serialized.indexOf('<svg') === 0) {
            result = {
              src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized),
              title: title,
              desc: desc
            };
          }
        }
      } catch (err) {
        result = null;
      }
    }
    var cost=source.length+(result?.src.length||0);
    if(cost<=500000){
      while(svgCache.size>=180||svgCost+cost>3000000){
        var oldest=svgCache.keys().next().value;
        svgCost-=oldest.length+(svgCache.get(oldest)?.src.length||0);
        svgCache.delete(oldest);
      }
      svgCache.set(source, result);svgCost+=cost;
    }
    return result;
  }

  function renderSvgFigure(code, index, readOnly) {
    var info = svgDataFor(code);
    if (!info) return '';
    var alt = info.desc || info.title || 'SVG 图示';
    return '<figure class="md-svg-figure">' +
      '<div class="md-svg-frame"><img class="md-svg-img" src="' + info.src + '" alt="' + esc(alt) + '" draggable="false"></div>' +
      '<figcaption class="md-svg-caption"><span class="md-svg-title">' + esc(info.title || 'SVG 图示') + '</span>' +
      (readOnly ? '' : '<button type="button" class="md-svg-edit" data-edit-svg="' + index + '" aria-label="编辑 SVG 图示源码" title="编辑 SVG 源码">编辑源码</button>') +
      '</figcaption></figure>';
  }

  /* ---------------- block rendering ---------------- */

  function renderTable(block) {
    var html = '<div class="md-table-wrap" data-block="' + block.index + '"><table class="md-table"><thead><tr>';
    block.headers.forEach(function (cell, idx) {
      var align = block.aligns[idx] || 'left';
      html += '<th style="text-align:' + align + '">' + renderInline(cell) + '</th>';
    });
    html += '</tr></thead><tbody>';
    if (!block.rows.length) {
      html += '<tr><td colspan="' + Math.max(1, block.headers.length) + '" class="md-table-empty">（空表格）</td></tr>';
    } else {
      block.rows.forEach(function (row) {
        html += '<tr>';
        row.forEach(function (cell, idx) {
          var align = block.aligns[idx] || 'left';
          html += '<td style="text-align:' + align + '">' + renderInline(cell) + '</td>';
        });
        html += '</tr>';
      });
    }
    html += '</tbody></table></div>';
    return html;
  }

  function renderList(block, index, readOnly) {
    var html = '<div class="md-list" data-block="' + index + '">';
    block.items.forEach(function (item) {
      var marker;
      if (item.checked !== null) {
        marker = '<button type="button" class="task-box' + (item.checked ? ' is-checked' : '') + '" role="checkbox" aria-checked="' + (item.checked ? 'true' : 'false') + '" aria-label="' + (item.checked ? '已完成任务，点击取消' : '未完成任务，点击完成') + '" data-task-toggle="' + item.lineOffset + '"' + (readOnly ? ' tabindex="-1"' : '') + '>' +
          (item.checked ? '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.2l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</button>';
      } else if (item.ordered) {
        marker = '<span class="md-li-marker md-li-number">' + esc(item.marker) + '</span>';
      } else {
        marker = '<span class="md-li-marker md-li-bullet">' + (item.depth % 3 === 0 ? '•' : item.depth % 3 === 1 ? '◦' : '▪') + '</span>';
      }
      html += '<div class="md-li' + (item.checked !== null ? ' md-li-task' : '') + '" style="--depth:' + item.depth + '">' +
        marker + '<span class="md-li-text">' + renderInline(item.text) + '</span></div>';
    });
    html += '</div>';
    return html;
  }

  function renderBlock(block, index, options) {
    var readOnly = !!(options && options.readOnly);
    var b = Object.assign({ index: index }, block);
    var idx = String(index);
    switch (b.type) {
      case 'heading':
        return '<h' + b.level + ' class="md-h md-h' + b.level + '" id="block-' + idx + '" data-block="' + idx + '">' + renderInline(b.text) + '</h' + b.level + '>';
      case 'paragraph': {
        var content = b.text ? renderInline(b.text) : '<span class="empty-hint">输入 Markdown，或点击这里开始写作…</span>';
        return '<p class="md-p" data-block="' + idx + '">' + content + '</p>';
      }
      case 'blockquote':
        return '<blockquote class="md-quote" data-block="' + idx + '">' + renderInline(b.text) + '</blockquote>';
      case 'list':
        return renderList(b, index, readOnly);
      case 'code': {
        if (String(b.lang || '').toLowerCase() === 'svg') {
          var svgFigure = renderSvgFigure(b.code, index, readOnly);
          if (svgFigure) return svgFigure;
        }
        var langLabel = b.lang ? esc(b.lang) : '代码';
        return '<div class="md-code-wrap" data-block="' + idx + '">' +
          '<div class="md-code-head"><span class="md-code-lang">' + langLabel + '</span>' +
          '<button type="button" class="md-code-copy" data-copy-block="' + idx + '" aria-label="复制代码" title="复制代码">复制</button></div>' +
          '<pre class="md-pre"><code class="md-code">' + highlightCode(b.code, b.lang) + '</code></pre></div>';
      }
      case 'math':
        return '<div class="md-math-block" data-block="' + idx + '"><div class="math-block-inner">' + (global.MTMath ? global.MTMath.renderTex(b.expr) : esc(b.expr)) + '</div></div>';
      case 'table':
        return renderTable(b);
      case 'hr':
        return '<hr class="md-hr" data-block="' + idx + '">';
      case 'html':
        if (/^\s*<svg[\s>]/i.test(b.html)) {
          var rawFigure = renderSvgFigure(b.html, index, readOnly);
          if (rawFigure) return rawFigure;
        }
        return '<div class="md-html" data-block="' + idx + '">' + sanitizeHtml(b.html) + '</div>';
      default:
        return '<p class="md-p" data-block="' + idx + '">' + esc(b.raw || '') + '</p>';
    }
  }

  function renderBlocks(blocks, options) {
    return blocks.map(function (b, idx) { return renderBlock(b, idx, options); }).join('\n');
  }

  function extractHeadings(blocks) {
    var headings = [];
    blocks.forEach(function (b, idx) {
      if (b.type === 'heading') {
        headings.push({ index: idx, level: b.level, text: plainInline(b.text) || '未命名标题' });
      }
    });
    return headings;
  }

  function toggleTaskRaw(raw, lineOffset) {
    var lines = String(raw || '').split('\n');
    var line = lines[lineOffset];
    if (line == null) return raw;
    if (/\[ \]/.test(line)) lines[lineOffset] = line.replace(/\[ \]/, '[x]');
    else if (/\[[xX]\]/.test(line)) lines[lineOffset] = line.replace(/\[[xX]\]/, '[ ]');
    return lines.join('\n');
  }

  function toPlainText(markdown, parsed) {
    var blocks = parsed || parseMarkdown(markdown);
    var parts = [];
    blocks.forEach(function (b) {
      if (b.type === 'heading' || b.type === 'paragraph') parts.push(plainInlineText(b.text));
      else if (b.type === 'blockquote') parts.push(b.text.split('\n').map(plainInlineText).join('\n'));
      else if (b.type === 'list') parts.push(b.items.map(function (it) { return plainInlineText(it.text); }).join('\n'));
      else if (b.type === 'code') parts.push(b.code);
      else if (b.type === 'table') {
        parts.push(b.headers.map(plainInlineText).join(' '));
        b.rows.forEach(function (r) { parts.push(r.map(plainInlineText).join(' ')); });
      } else if (b.type === 'math') parts.push(b.expr.replace(/\\[a-zA-Z]+/g, ' ').replace(/[{}^_&\\]/g, ' '));
      else if (b.type === 'html') parts.push(b.html.replace(/<[^>]+>/g, ' '));
    });
    return parts.join('\n');
  }

  function plainInlineText(text) {
    return String(text || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\$([^$]+)\$/g, function (_, expr) { return expr.replace(/\\[a-zA-Z]+/g, ' ').replace(/[{}^_]/g, ' '); })
      .replace(/[*_~`=#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function countStats(markdown, parsed, preview) {
    var blocks = parsed || parseMarkdown(markdown);
    var plain = toPlainText(markdown, blocks);
    if (preview) preview.search = plain.slice(0, 500).toLowerCase();
    var cjk = plain.length - plain.replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g, '').length;
    var latin = plain.match(/[A-Za-z0-9\u00C0-\u024F]+(?:['’.-][A-Za-z0-9\u00C0-\u024F]+)*/g) || [];
    var chars = plain.replace(/\s+/g, '').length;
    var charsWithSpaces = plain.replace(/\n+/g, ' ').replace(/[ \t]+/g, ' ').trim().length;
    var paragraphs = blocks.filter(function (b) { return b.type !== 'hr'; }).length;
    return {
      words: cjk + latin.length,
      characters: chars,
      charactersWithSpaces: charsWithSpaces,
      paragraphs: paragraphs
    };
  }

  var EXPORT_CSS = [
    ':root{color-scheme:light}',
    'body{margin:0;background:#fff;color:#4d4d4d;font-family:"Open Sans","Segoe UI","Microsoft YaHei","PingFang SC",sans-serif;font-size:16px;line-height:1.7}',
    '.markdown-body{max-width:800px;margin:0 auto;padding:56px 32px 96px;word-wrap:break-word}',
    '.markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4,.markdown-body h5,.markdown-body h6{color:#2b2b2b;font-weight:700;line-height:1.35;margin:1.35em 0 .6em}',
    '.markdown-body h1{font-size:2em;margin-top:0}.markdown-body h2{font-size:1.55em;border-bottom:1px solid #eee;padding-bottom:.25em}.markdown-body h3{font-size:1.28em}.markdown-body h4{font-size:1.1em}',
    '.markdown-body p{margin:0 0 1.05em}.markdown-body blockquote{margin:1.2em 0;padding:2px 0 2px 18px;border-left:4px solid #e5e5e5;color:#808080}',
    '.markdown-body .md-list{margin:.8em 0}.markdown-body .md-li{display:flex;gap:10px;padding-left:calc(var(--depth,0) * 22px);margin:.34em 0}',
    '.markdown-body .md-li-marker{flex:none;min-width:18px;color:#6b737b}.markdown-body .md-li-number{font-variant-numeric:tabular-nums;color:#4d4d4d;padding-right:2px}',
    '.markdown-body .task-box{width:16px;height:16px;margin-top:5px;border:1.5px solid #b3b3b3;border-radius:3px;display:inline-flex;align-items:center;justify-content:center;background:#fff;color:#fff}',
    '.markdown-body .task-box.is-checked{background:#21b56f;border-color:#21b56f}',
    '.markdown-body code.md-inline-code{font-family:"DejaVu Sans Mono",Consolas,monospace;font-size:13px;background:rgba(0,0,0,.055);padding:2px 5px;border-radius:4px}',
    '.markdown-body .md-code-wrap{margin:1.2em 0;border-radius:6px;background:rgba(0,0,0,.035);overflow:hidden}.markdown-body .md-code-head{display:flex;justify-content:space-between;padding:6px 12px;font-size:12px;color:#808080}.markdown-body .md-pre{margin:0;padding:6px 16px 16px;overflow:auto}',
    '.markdown-body .md-code{font-family:"DejaVu Sans Mono",Consolas,monospace;font-size:14px;line-height:1.6;color:#333;white-space:pre;tab-size:2}.tok-keyword{color:#a626a4}.tok-string{color:#50a14f}.tok-comment{color:#a0a1a7;font-style:italic}.tok-number{color:#986801}.tok-tag{color:#e45649}.tok-attr{color:#986801}.tok-key{color:#4078f2}',
    '.markdown-body table{border-collapse:collapse;width:100%;margin:1.2em 0;font-size:15px}.markdown-body th,.markdown-body td{border:1px solid #e5e5e5;padding:8px 14px;text-align:left}.markdown-body th{background:#fafafa;font-weight:600}',
    '.markdown-body hr{border:0;border-top:1px solid #e6e6e6;margin:2em 0}.markdown-body a{color:rgb(20,86,240);text-decoration:none}.markdown-body a:hover{text-decoration:underline}',
    '.markdown-body blockquote{margin-left:0}',
    '.math-inline{font-family:"Cambria Math","STIX Two Math","Latin Modern Math","Times New Roman",serif;font-size:1.08em;white-space:nowrap}',
    '.math-inline .mi{font-style:italic}.math-inline .mo,.math-inline .mn,.math-inline .math-rm,.math-inline .math-fn,.math-inline .math-text{font-style:normal}',
    '.math-inline .mo-op{margin:0 .16em}.math-inline .mo-p{margin:0 .03em}.math-inline .math-fn{margin-right:.14em}.math-inline .msubsup sub,.math-inline .msubsup sup{font-size:.68em;line-height:0}',
    '.math-inline .frac{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;font-size:.9em;line-height:1.15;margin:0 .1em}.math-inline .frac-num{border-bottom:1px solid currentColor;padding:0 .18em .06em}.math-inline .frac-den{padding:.06em .18em 0}',
    '.math-inline .sqrt{display:inline-flex;align-items:flex-start}.math-inline .radicand{border-top:1px solid currentColor;padding:0 .1em;margin-left:.02em}',
    '.math-inline .bigop{display:inline-grid;grid-template-columns:auto auto;grid-template-rows:1fr 1fr;align-items:center;column-gap:.05em;vertical-align:middle;line-height:1;margin:0 .08em}.math-inline .bigop-sym{grid-column:1;grid-row:1/span 2;font-size:1.15em;line-height:1;font-style:normal}.math-inline .bigop-top{grid-column:2;grid-row:1;align-self:end;font-size:.6em;line-height:1}.math-inline .bigop-sub{grid-column:2;grid-row:2;align-self:start;font-size:.6em;line-height:1}.math-inline .bigop-top:empty,.math-inline .bigop-sub:empty{display:none}',
    '.math-inline .intop{display:inline-flex;align-items:center;vertical-align:middle;margin:0 .04em}.math-inline .intop .bigop-sym{font-size:1.25em;line-height:.9;font-style:normal}.math-inline .int-lim{display:inline-flex;flex-direction:column;font-size:.6em;line-height:1.05;text-align:left}.math-inline .limop{display:inline-flex;align-items:flex-end;margin:0 .06em}.math-inline .limop-sym{font-style:normal}.math-inline .limop .bigop-sub,.math-inline .limop .bigop-top{font-size:.62em;line-height:1;margin-left:.04em;margin-bottom:-.08em}',
    '.md-math-block{font-family:"Cambria Math","STIX Two Math","Latin Modern Math","Times New Roman",serif;font-size:22px;line-height:1.5;margin:1.25em 0;padding:6px 0;overflow-x:auto;color:#333;display:flex}.md-math-block .math-block-inner{margin:0 auto;padding:0 10px;flex:0 0 auto;white-space:nowrap}',
    '.md-math-block .mi{font-style:italic}.md-math-block .mo,.md-math-block .mn,.md-math-block .math-rm,.md-math-block .math-fn{font-style:normal}.md-math-block .mo-op{margin:0 .16em}.md-math-block .mo-p{margin:0 .03em}.md-math-block .math-fn{margin-right:.14em}',
    '.md-math-block .msubsup sub,.md-math-block .msubsup sup{font-size:.68em;line-height:0}.md-math-block .frac{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;font-size:.9em;line-height:1.15;margin:0 .1em}.md-math-block .frac-num{border-bottom:1px solid currentColor;padding:0 .2em .06em}.md-math-block .frac-den{padding:.06em .2em 0}',
    '.md-math-block .sqrt{display:inline-flex;align-items:flex-start}.md-math-block .radicand{border-top:1px solid currentColor;padding:0 .12em;margin-left:.02em}',
    '.md-math-block .bigop{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1;margin:0 .14em}.md-math-block .bigop-sym{font-size:1.45em;line-height:.95}.md-math-block .bigop-top,.md-math-block .bigop-sub{font-size:.58em;line-height:1.1}.md-math-block .bigop-top:empty,.md-math-block .bigop-sub:empty{display:none}',
    '.md-math-block .intop{display:inline-flex;align-items:center;vertical-align:middle;margin:0 .08em}.md-math-block .intop .bigop-sym{font-size:1.55em;line-height:.9}.md-math-block .int-lim{display:inline-flex;flex-direction:column;font-size:.58em;line-height:1.1;margin-left:.06em}',
    '.md-math-block .limop{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1;margin:0 .14em}.md-math-block .limop-sym{font-style:normal}.md-math-block .limop .bigop-top,.md-math-block .limop .bigop-sub{font-size:.58em;line-height:1.1}',
    '.md-math-block .math-env{display:inline-flex;align-items:center;vertical-align:middle}.md-math-block .math-matrix{display:inline-grid;grid-template-columns:repeat(var(--cols,1),auto);column-gap:.7em;row-gap:.25em;text-align:center}.md-math-block .math-mrow{display:contents}.md-math-block .math-env-cases .math-mcell{text-align:left;padding-right:.4em}.md-math-block .math-env-aligned .math-mrow .math-mcell:nth-child(odd){text-align:right}.md-math-block .math-env-aligned .math-mrow .math-mcell:nth-child(even){text-align:left;padding-left:.2em}',
    '.md-math-block .env-delim{font-size:2.3em;font-weight:300;line-height:.9;display:inline-block}.md-math-block .math-env-cases .env-delim{font-size:2.6em}.md-math-block .delim-group{display:inline-flex;align-items:center}.md-math-block .math-delim{font-size:1.85em;font-weight:300;line-height:.9;display:inline-block;margin:0 .08em}',
    '.md-math-block .mspace.thin{display:inline-block;width:.17em}.md-math-block .mspace.med{display:inline-block;width:.3em}.md-math-block .mspace.quad{display:inline-block;width:1em}.md-math-block .mspace.qquad{display:inline-block;width:2em}',
    '.md-image{max-width:100%;height:auto}.markdown-body .md-image-wrap{display:inline-block}.markdown-body .md-image-wrap.broken::after{content:attr(data-alt)}',
    '.math-text{white-space:pre}',
    '.math-boxed{display:inline-block;border:1.5px solid currentColor;border-radius:2px;padding:.14em .42em;line-height:1.25}',
    '.underbrace,.overbrace{display:inline-flex;flex-direction:column;align-items:center;vertical-align:bottom;line-height:1.05;margin:0 .12em}.ub-top{display:inline-flex;flex-direction:column;align-items:stretch}.ub-base{padding:0 .1em;text-align:center}.ub-brace{display:block;width:100%;min-width:1.05em;height:.34em;border-left:1.2px solid currentColor;border-right:1.2px solid currentColor;border-bottom:1.2px solid currentColor;border-radius:0 0 50% 50% / 0 0 100% 100%;box-sizing:border-box;margin-top:1px}.overbrace .ub-brace{border-bottom:0;border-top:1.2px solid currentColor;border-radius:50% 50% 0 0 / 100% 100% 0 0;margin-top:0;margin-bottom:1px}.ub-label{font-size:.62em;line-height:1.15;white-space:nowrap;padding-top:1px}',
    '.md-citation{display:inline-flex;align-items:center;gap:5px;padding:2px 9px 2px 7px;border:1px solid #d9e1e8;border-radius:6px;background:#f6f9fb;color:#2b3a46;font-size:.86em;line-height:1.5;vertical-align:baseline;white-space:nowrap;max-width:100%}.md-citation-icon{flex:none;color:#4e7089}.md-citation-label{flex:none;font-size:.86em;color:#6b8295}.md-citation-name{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:600}',
    '.markdown-body .md-svg-figure{margin:1.35em 0;padding:0}.md-svg-frame{border:1px solid #e5e5e5;border-radius:8px;overflow:hidden;background:#fff}.md-svg-img{display:block;width:100%;height:auto}.md-svg-caption{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 2px 0;font-size:12.5px;color:#808080}.md-svg-edit{display:none}'
  ].join('\n');

  function renderHTMLDocument(title, markdown) {
    var blocks = parseMarkdown(markdown);
    var body = blocks.length ? renderBlocks(blocks, { readOnly: true }) : '<p></p>';
    return '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="generator" content="MarkText Replica">\n<title>' + esc(title || 'MarkText') + '</title>\n<style>\n' + EXPORT_CSS + '\n</style>\n</head>\n<body>\n<article class="markdown-body">\n' +
      body + '\n</article>\n</body>\n</html>\n';
  }

  global.MTMD = {
    escape: esc,
    exportStyles: EXPORT_CSS,
    normalizeMarkdown: normalizeMarkdown,
    parseMarkdown: parseMarkdown,
    serializeBlocks: serializeBlocks,
    renderInline: renderInline,
    renderBlock: renderBlock,
    renderBlocks: renderBlocks,
    extractHeadings: extractHeadings,
    toggleTaskRaw: toggleTaskRaw,
    countStats: countStats,
    toPlainText: toPlainText,
    highlightCode: highlightCode,
    sanitizeHtml: sanitizeHtml,
    renderHTMLDocument: renderHTMLDocument,
    plainInline: plainInline
  };
})(typeof window !== 'undefined' ? window : globalThis);
