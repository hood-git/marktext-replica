/* Lightweight TeX-to-HTML renderer for the MarkText replica. No external dependencies. */
(function (global) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  var GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
    theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
    rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
  };

  var RELATIONS = {
    times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '•',
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃',
    propto: '∝', ll: '≪', gg: '≫', prec: '≺', succ: '≻', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
    in: '∈', notin: '∉', ni: '∋', cup: '∪', cap: '∩', setminus: '∖', forall: '∀', exists: '∃', neg: '¬', lnot: '¬',
    land: '∧', lor: '∨', wedge: '∧', vee: '∨', oplus: '⊕', otimes: '⊗', perp: '⊥', parallel: '∥', angle: '∠',
    triangle: '△', to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒',
    Leftarrow: '⇐', Leftrightarrow: '⇔', implies: '⟹', iff: '⟺', mapsto: '↦', longrightarrow: '⟶',
    infty: '∞', partial: '∂', nabla: '∇', emptyset: '∅', varnothing: '∅', ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ',
    ldots: '…', cdots: '⋯', dots: '…', vdots: '⋮', ddots: '⋱', prime: '′', degree: '°', langle: '⟨', rangle: '⟩',
    lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', lbrace: '{', rbrace: '}', vert: '|', Vert: '‖', mid: '|',
    therefore: '∴', because: '∵', checkmark: '✓'
  };

  var BIG_OPS = {
    sum: '∑', prod: '∏', coprod: '∐', bigcup: '⋃', bigcap: '⋂', bigoplus: '⊕', bigotimes: '⊗',
    bigvee: '⋁', bigwedge: '⋀', bigsqcup: '⨆'
  };

  var INT_OPS = { int: '∫', iint: '∬', iiint: '∭', oint: '∮', oiint: '∯' };

  var FUNCTIONS = {
    sin: 1, cos: 1, tan: 1, cot: 1, sec: 1, csc: 1, arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1,
    log: 1, ln: 1, lg: 1, exp: 1, lim: 1, limsup: 1, liminf: 1, max: 1, min: 1, sup: 1, inf: 1, det: 1, dim: 1,
    ker: 1, deg: 1, gcd: 1, hom: 1, arg: 1, Pr: 1, mod: 1, bmod: 1
  };

  var UPRIGHT_SYMBOLS = { sum: 1, prod: 1 };

  var OPEN_DELIMS = '([{⟨⌊⌈|‖';
  var CLOSE_DELIMS = ')]}⟩⌋⌉|‖';
  var BIN_OPS = '+-=<>±∓×÷·≤≥≠≈≡∼≃∝≪≫→←↔⇒⇐⇔⟹⟺∈∉⊂⊆⊃⊇∪∩';
  var PUNCT = ',;:!?.';

  function Parser(source) {
    this.s = String(source == null ? '' : source).replace(/\r/g, '');
    this.i = 0;
    this.n = this.s.length;
  }

  Parser.prototype.skipSpace = function () {
    while (this.i < this.n && /\s/.test(this.s.charAt(this.i))) this.i += 1;
  };

  Parser.prototype.startsWithCommand = function (name, at) {
    var pos = at == null ? this.i : at;
    if (this.s.charAt(pos) !== '\\') return false;
    var after = this.s.charAt(pos + 1 + name.length);
    return this.s.slice(pos + 1, pos + 1 + name.length) === name && !/[a-zA-Z]/.test(after || '');
  };

  Parser.prototype.readCommand = function () {
    this.i += 1;
    if (this.i >= this.n) return '';
    if (/[a-zA-Z]/.test(this.s.charAt(this.i))) {
      var start = this.i;
      while (this.i < this.n && /[a-zA-Z]/.test(this.s.charAt(this.i))) this.i += 1;
      return this.s.slice(start, this.i);
    }
    var ch = this.s.charAt(this.i);
    this.i += 1;
    return ch;
  };

  Parser.prototype.readRawGroup = function () {
    this.skipSpace();
    if (this.s.charAt(this.i) !== '{') {
      if (this.i < this.n) {
        var single = this.s.charAt(this.i);
        this.i += 1;
        return single;
      }
      return '';
    }
    this.i += 1;
    var start = this.i;
    var depth = 0;
    while (this.i < this.n) {
      var ch = this.s.charAt(this.i);
      if (ch === '\\') { this.i += 2; continue; }
      if (ch === '{') { depth += 1; this.i += 1; continue; }
      if (ch === '}') {
        if (depth === 0) {
          var out = this.s.slice(start, this.i);
          this.i += 1;
          return out;
        }
        depth -= 1;
      }
      this.i += 1;
    }
    return this.s.slice(start);
  };

  Parser.prototype.readOptionalRaw = function () {
    this.skipSpace();
    if (this.s.charAt(this.i) !== '[') return null;
    var end = this.s.indexOf(']', this.i + 1);
    if (end < 0) return null;
    var out = this.s.slice(this.i + 1, end);
    this.i = end + 1;
    return out;
  };

  Parser.prototype.readScript = function () {
    this.skipSpace();
    if (this.i >= this.n) return '';
    if (this.s.charAt(this.i) === '{') {
      this.i += 1;
      var out = this.parseExpr(false);
      if (this.s.charAt(this.i) === '}') this.i += 1;
      return out;
    }
    return this.parseAtom();
  };

  Parser.prototype.parseGroup = function () {
    this.skipSpace();
    if (this.i >= this.n) return '';
    if (this.s.charAt(this.i) === '{') {
      this.i += 1;
      var out = this.parseExpr(false);
      if (this.s.charAt(this.i) === '}') this.i += 1;
      return out;
    }
    return this.parseAtom();
  };

  Parser.prototype.parseAll = function () {
    return this.parseExpr(false);
  };

  Parser.prototype.parseExpr = function (stopOnRight) {
    var out = '';
    while (this.i < this.n) {
      this.skipSpace();
      if (this.i >= this.n) break;
      var ch = this.s.charAt(this.i);
      if (ch === '}') break;
      if (stopOnRight && this.startsWithCommand('right')) break;
      if (ch === '^' || ch === '_') {
        this.i += 1;
        var orphan = this.readScript();
        out += ch === '^' ? '<sup>' + orphan + '</sup>' : '<sub>' + orphan + '</sub>';
        continue;
      }
      if (ch === '&') { this.i += 1; out += '<span class="mspace med"></span>'; continue; }
      out += this.parseAtomWithScripts();
    }
    return out;
  };

  Parser.prototype.parseAtomWithScripts = function () {
    var base = this.parseAtom();
    if (base === '') return base;
    if (/^<span class="(bigop|intop|limop)/.test(base)) return base;
    var sup = null;
    var sub = null;
    for (var guard = 0; guard < 4; guard += 1) {
      this.skipSpace();
      var ch = this.s.charAt(this.i);
      if (ch === '^' && sup === null) {
        this.i += 1;
        sup = this.readScript();
      } else if (ch === '_' && sub === null) {
        this.i += 1;
        sub = this.readScript();
      } else {
        break;
      }
    }
    if (sup === null && sub === null) return base;
    var html = '<span class="msubsup">' + base;
    if (sub !== null) html += '<sub>' + sub + '</sub>';
    if (sup !== null) html += '<sup>' + sup + '</sup>';
    html += '</span>';
    return html;
  };

  Parser.prototype.parseAtom = function () {
    this.skipSpace();
    if (this.i >= this.n) return '';
    var ch = this.s.charAt(this.i);
    if (ch === '{') {
      this.i += 1;
      var inner = this.parseExpr(false);
      if (this.s.charAt(this.i) === '}') this.i += 1;
      return inner;
    }
    if (ch === '\\') return this.parseCommand();
    if (ch === '}') { this.i += 1; return ''; }
    this.i += 1;
    return this.renderChar(ch);
  };

  Parser.prototype.renderChar = function (ch) {
    if (/[a-zA-Z]/.test(ch)) return '<span class="mi">' + esc(ch) + '</span>';
    if (/[0-9.]/.test(ch)) return '<span class="mn">' + esc(ch) + '</span>';
    if (ch === "'") return '<span class="mo">′</span>';
    if (ch === '-') return '<span class="mo mo-op">−</span>';
    if (BIN_OPS.indexOf(ch) >= 0) return '<span class="mo mo-op">' + esc(ch) + '</span>';
    if (OPEN_DELIMS.indexOf(ch) >= 0 || CLOSE_DELIMS.indexOf(ch) >= 0) return '<span class="mo mo-p">' + esc(ch) + '</span>';
    if (PUNCT.indexOf(ch) >= 0) return '<span class="mo mo-p">' + esc(ch) + '</span>';
    if (ch === '%') return '<span class="mo">%</span>';
    return '<span class="mo">' + esc(ch) + '</span>';
  };

  Parser.prototype.parseCommand = function () {
    var cmd = this.readCommand();
    if (!cmd) return '';

    if (cmd === 'bar' || cmd === 'overline') {
      return '<span style="display:inline-block;text-decoration:overline">' + this.parseGroup() + '</span>';
    }

    if (cmd === 'boxed' || cmd === 'fbox') {
      var boxed = this.parseGroup();
      return '<span class="math-boxed">' + boxed + '</span>';
    }

    if (cmd === 'underbrace' || cmd === 'overbrace') {
      var bracedBase = this.parseGroup();
      var bracedLabel = '';
      var isOver = cmd === 'overbrace';
      for (var bg = 0; bg < 3; bg += 1) {
        this.skipSpace();
        var bc = this.s.charAt(this.i);
        if (!isOver && bc === '_') { this.i += 1; bracedLabel = this.readScript(); }
        else if (isOver && bc === '^') { this.i += 1; bracedLabel = this.readScript(); }
        else break;
      }
      var labelHtml = bracedLabel ? '<span class="ub-label">' + bracedLabel + '</span>' : '';
      if (isOver) {
        return '<span class="overbrace">' + labelHtml + '<span class="ub-top"><span class="ub-brace"></span><span class="ub-base">' + bracedBase + '</span></span></span>';
      }
      return '<span class="underbrace"><span class="ub-top"><span class="ub-base">' + bracedBase + '</span><span class="ub-brace"></span></span>' + labelHtml + '</span>';
    }

    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
      var num = this.parseGroup();
      var den = this.parseGroup();
      return '<span class="frac"><span class="frac-num">' + num + '</span><span class="frac-den">' + den + '</span></span>';
    }

    if (cmd === 'sqrt') {
      var index = this.readOptionalRaw();
      var body = this.parseGroup();
      return '<span class="sqrt">' +
        (index ? '<span class="sqrt-index">' + Parser.render(index) + '</span>' : '') +
        '<span class="sqrt-sign">√</span><span class="radicand">' + body + '</span></span>';
    }

    if (cmd === 'text' || cmd === 'textrm' || cmd === 'textnormal' || cmd === 'mbox' || cmd === 'textbf' || cmd === 'textit' || cmd === 'emph') {
      var rawText = this.readRawGroup();
      var tag = cmd === 'textbf' ? 'strong' : (cmd === 'textit' || cmd === 'emph' ? 'em' : 'span');
      return '<' + tag + ' class="math-text">' + esc(rawText) + '</' + tag + '>';
    }

    if (cmd === 'mathrm' || cmd === 'mathbf' || cmd === 'mathit' || cmd === 'mathsf' || cmd === 'mathtt' || cmd === 'mathcal' || cmd === 'mathscr' || cmd === 'mathbb' || cmd === 'mathfrak' || cmd === 'boldsymbol' || cmd === 'bm' || cmd === 'operatorname') {
      var styled = this.parseGroup();
      var cls = cmd === 'operatorname' ? 'math-rm' : ('math-' + cmd);
      return '<span class="' + cls + '">' + styled + '</span>';
    }

    if (cmd === 'left') {
      var leftDelim = this.readDelimiter();
      var content = this.parseExpr(true);
      var rightDelim = '';
      if (this.startsWithCommand('right')) {
        this.i += 6;
        rightDelim = this.readDelimiter();
      }
      var l = leftDelim === '.' ? '' : '<span class="math-delim">' + esc(leftDelim) + '</span>';
      var r = (rightDelim === '.' || !rightDelim) ? '' : '<span class="math-delim">' + esc(rightDelim) + '</span>';
      return '<span class="delim-group">' + l + content + r + '</span>';
    }

    if (cmd === 'right') {
      var stray = this.readDelimiter();
      return stray === '.' ? '' : '<span class="math-delim">' + esc(stray) + '</span>';
    }

    if (cmd === 'begin') return this.parseEnvironment();
    if (cmd === 'end') { this.readRawGroup(); return ''; }

    if (Object.prototype.hasOwnProperty.call(BIG_OPS, cmd)) return this.parseBigOp(cmd, false);
    if (Object.prototype.hasOwnProperty.call(INT_OPS, cmd)) return this.parseBigOp(cmd, true);
    if (cmd === 'lim' || cmd === 'limsup' || cmd === 'liminf' || cmd === 'max' || cmd === 'min' || cmd === 'sup' || cmd === 'inf') {
      return this.parseLimitOp(cmd);
    }

    if (Object.prototype.hasOwnProperty.call(GREEK, cmd)) {
      var greekCls = /^[A-Z]/.test(cmd) ? 'mo' : 'mi';
      return '<span class="' + greekCls + '">' + GREEK[cmd] + '</span>';
    }

    if (Object.prototype.hasOwnProperty.call(RELATIONS, cmd)) {
      var rel = RELATIONS[cmd];
      var relCls = (cmd === 'ldots' || cmd === 'cdots' || cmd === 'dots' || cmd === 'vdots' || cmd === 'ddots') ? 'mo mo-p' : 'mo mo-op';
      return '<span class="' + relCls + '">' + rel + '</span>';
    }

    if (Object.prototype.hasOwnProperty.call(FUNCTIONS, cmd)) {
      return '<span class="math-fn">' + esc(cmd) + '</span>';
    }

    if (cmd === 'quad') return '<span class="mspace quad"></span>';
    if (cmd === 'qquad') return '<span class="mspace qquad"></span>';
    if (cmd === ',' || cmd === ':' || cmd === ';' || cmd === ' ') return '<span class="mspace ' + (cmd === ';' ? 'med' : 'thin') + '"></span>';
    if (cmd === '!' || cmd === 'negthinspace') return '';
    if (cmd === '\\') return '<span class="math-newline"></span>';
    if (cmd === '{' || cmd === '}' || cmd === '%' || cmd === '#' || cmd === '&' || cmd === '_' || cmd === '$' || cmd === '|') {
      return '<span class="mo mo-p">' + esc(cmd === '|' ? '‖' : cmd) + '</span>';
    }
    if (cmd === 'limits' || cmd === 'nolimits' || cmd === 'displaystyle' || cmd === 'textstyle' || cmd === 'scriptstyle' || cmd === 'big' || cmd === 'Big' || cmd === 'bigg' || cmd === 'Bigg') {
      return '';
    }
    if (cmd === 'color' || cmd === 'textcolor') {
      this.readRawGroup();
      if (cmd === 'textcolor') return this.parseGroup();
      return '';
    }
    return '<span class="math-rm">' + esc(cmd) + '</span>';
  };

  Parser.prototype.readDelimiter = function () {
    this.skipSpace();
    if (this.i >= this.n) return '';
    if (this.s.charAt(this.i) === '\\') {
      var c = this.readCommand();
      if (c === '{') return '{';
      if (c === '}') return '}';
      if (c === '|') return '‖';
      if (c === 'langle') return '⟨';
      if (c === 'rangle') return '⟩';
      if (c === 'vert' || c === 'lvert' || c === 'rvert') return '|';
      if (c === 'Vert' || c === 'lVert' || c === 'rVert') return '‖';
      if (c === 'lfloor') return '⌊';
      if (c === 'rfloor') return '⌋';
      if (c === 'lceil') return '⌈';
      if (c === 'rceil') return '⌉';
      return RELATIONS[c] || c;
    }
    var ch = this.s.charAt(this.i);
    this.i += 1;
    return ch;
  };

  Parser.prototype.parseBigOp = function (cmd, isIntegral) {
    var sym = isIntegral ? INT_OPS[cmd] : BIG_OPS[cmd];
    var sup = null;
    var sub = null;
    for (var guard = 0; guard < 4; guard += 1) {
      this.skipSpace();
      var ch = this.s.charAt(this.i);
      if (ch === '^' && sup === null) { this.i += 1; sup = this.readScript(); }
      else if (ch === '_' && sub === null) { this.i += 1; sub = this.readScript(); }
      else break;
    }
    if (isIntegral) {
      var limits = (sub !== null || sup !== null)
        ? '<span class="int-lim">' + (sub !== null ? '<sub>' + sub + '</sub>' : '') + (sup !== null ? '<sup>' + sup + '</sup>' : '') + '</span>'
        : '';
      return '<span class="intop"><span class="bigop-sym">' + sym + '</span>' + limits + '</span>';
    }
    var top = sup !== null ? '<span class="bigop-top">' + sup + '</span>' : '<span class="bigop-top"></span>';
    var bot = sub !== null ? '<span class="bigop-sub">' + sub + '</span>' : '<span class="bigop-sub"></span>';
    return '<span class="bigop">' + top + '<span class="bigop-sym">' + sym + '</span>' + bot + '</span>';
  };

  Parser.prototype.parseLimitOp = function (cmd) {
    var sub = null;
    var sup = null;
    for (var guard = 0; guard < 4; guard += 1) {
      this.skipSpace();
      var ch = this.s.charAt(this.i);
      if (ch === '_' && sub === null) { this.i += 1; sub = this.readScript(); }
      else if (ch === '^' && sup === null) { this.i += 1; sup = this.readScript(); }
      else break;
    }
    var html = '<span class="limop">';
    if (sup !== null) html += '<span class="bigop-top">' + sup + '</span>';
    html += '<span class="limop-sym">' + esc(cmd) + '</span>';
    if (sub !== null) html += '<span class="bigop-sub">' + sub + '</span>';
    html += '</span>';
    return html;
  };

  Parser.prototype.parseEnvironment = function () {
    var env = this.readRawGroup().trim();
    if (env === 'array' || env === 'alignat' || env === 'alignedat') {
      this.readRawGroup();
    }
    var endToken = '\\end{' + env + '}';
    var endIndex = this.s.indexOf(endToken, this.i);
    var raw;
    if (endIndex < 0) {
      raw = this.s.slice(this.i);
      this.i = this.n;
    } else {
      raw = this.s.slice(this.i, endIndex);
      this.i = endIndex + endToken.length;
    }

    var rows = raw.split(/\\\\/).map(function (row) { return row.replace(/^\s+|\s+$/g, ''); });
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    if (!rows.length) rows = [''];

    var cellsByRow = rows.map(function (row) {
      var cells = [];
      var current = '';
      for (var ci = 0; ci < row.length; ci += 1) {
        var ch = row.charAt(ci);
        if (ch === '\\' && row.charAt(ci + 1) === '&') {
          current += '\\&';
          ci += 1;
        } else if (ch === '&') {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current.trim());
      return cells;
    });
    var colCount = 1;
    cellsByRow.forEach(function (cells) { if (cells.length > colCount) colCount = cells.length; });

    var isAligned = env === 'aligned' || env === 'align' || env === 'align*' || env === 'split' || env === 'eqnarray';
    var gridClass = 'math-matrix' + (isAligned ? ' aligned' : '');
    var grid = '<span class="' + gridClass + '" style="--cols:' + colCount + '">';
    cellsByRow.forEach(function (cells) {
      grid += '<span class="math-mrow">';
      for (var c = 0; c < colCount; c += 1) {
        var cell = c < cells.length ? cells[c] : '';
        grid += '<span class="math-mcell">' + (cell ? Parser.render(cell) : '') + '</span>';
      }
      grid += '</span>';
    });
    grid += '</span>';

    var wrappers = {
      pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'],
      cases: ['{', ''], dcases: ['{', ''], rcases: ['', '}']
    };
    var wrap = wrappers[env] || ['', ''];
    var html = '<span class="math-env math-env-' + esc(env) + '">';
    if (wrap[0]) html += '<span class="env-delim env-open">' + wrap[0] + '</span>';
    html += grid;
    if (wrap[1]) html += '<span class="env-delim env-close">' + wrap[1] + '</span>';
    html += '</span>';
    return html;
  };

  Parser.render = function (source) {
    try {
      return new Parser(source).parseAll();
    } catch (error) {
      return '<span class="math-fallback">' + esc(source) + '</span>';
    }
  };

  // Cache final fragments, never parser instances. Bound retained markup for
  // documents with thousands of different expressions.
  var expressions=new Map(), retained=0;
  function renderTex(source) {
    if(typeof source!=='string'||source.length>4096)return Parser.render(source);
    if(expressions.has(source))return expressions.get(source);
    var html=Parser.render(source);
    if(html.length<40000){
      while(retained+html.length>700000||expressions.size>=512){
        var first=expressions.keys().next().value;
        retained-=expressions.get(first).length;expressions.delete(first);
      }
      expressions.set(source,html);retained+=html.length;
    }
    return html;
  }
  global.MTMath = {
    renderTex: renderTex,
    escape: esc
  };
})(typeof window !== 'undefined' ? window : globalThis);
