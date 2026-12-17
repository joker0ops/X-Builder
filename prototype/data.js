(() => {
  'use strict';
  const XB = window.XB || (window.XB = {});
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const paths = {
    format: 'M4 5h16M8 10h12M8 15h8M4 20h16M3 10l2 2.5L3 15',
    compact: 'M4 4h16M4 20h16M4 12h4M16 12h4M6 9l3 3-3 3M18 9l-3 3 3 3',
    tree: 'M4 3h6v5H4zM14 10h6v4h-6zM14 17h6v4h-6zM7 8v11h7M7 12h7',
    expand: 'M7 8l5-5 5 5M7 16l5 5 5-5', collapse: 'M7 3l5 5 5-5M7 21l5-5 5 5',
    ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
    error: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v6M12 16v.4',
    row: 'M4 4h16v6H4zM4 15v5h6M14 17h7M17.5 13.5v7',
    col: 'M4 4h6v16H4zM15 4h5v6M14 17h7M17.5 13.5v7',
    check: 'M4 12l5 5L20 6', comment: 'M5 20L11 4M13 20L19 4',
    path: 'M8 4H5v16h3M16 4h3v16h-3M10 12h4'
  };
  const style = document.createElement('style');
  style.textContent = `
    .xb-data{--blue:#315fea;--muted:#738097;--rule:#e3e8ef;--tint:#edf3ff;--mono:Consolas,"SFMono-Regular","Microsoft YaHei UI",monospace;
      color:#202b3d;background:white;display:flex;flex-direction:column;height:100%;width:100%;min-height:0;min-width:0;position:relative;overflow:hidden;
      font-size:13px;line-height:1.5;container-type:inline-size;isolation:isolate;font-variant-numeric:tabular-nums}
    .xb-data *{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:#cdd6e3 transparent}
    .xb-data [hidden]{display:none!important}
    .xb-data button{font:inherit;border:none;padding:0;background:transparent;cursor:pointer;color:inherit;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;gap:6px;border-radius:5px;height:29px;flex-shrink:0}
    .xb-data button:hover{background:#f0f3f8;color:#19283e}
    .xb-data button:focus-visible{outline:2px solid #8facfc;outline-offset:-1px}
    .xb-data button:disabled{opacity:.4;pointer-events:none}
    .xb-data button.is-on{color:var(--blue);background:var(--tint)}
    .xb-data input,.xb-data textarea{color:inherit;font:inherit;margin:0;border:none;outline:none;padding:0;background:transparent;min-width:0}
    .xb-data input::placeholder{color:#95a1b4}
    .xb-data svg{flex:none;vertical-align:middle;pointer-events:none}
    .xb-data .xd-bar,.xb-data .xd-line,.xb-data .xd-status{display:flex;align-items:center;gap:4px;flex:none;white-space:nowrap;overflow:auto hidden;border-bottom:1px solid var(--rule);scrollbar-width:none}
    .xb-data .xd-bar{height:46px;padding:0 14px;color:#344258;gap:2px}
    .xb-data .xd-bar button{padding:0 9px}
    .xb-data .xd-bar button.xd-icon,.xb-data .xd-icon{width:29px;padding:0}
    .xb-data .xd-line{height:36px;padding:0 16px;font-size:12px;color:#526076}
    .xb-data .xd-grow{flex:1;min-width:6px}
    .xb-data .xd-sep{height:17px;width:1px;background:var(--rule);margin:0 7px;flex:none}
    .xb-data .xd-status{height:30px;padding:0 16px;gap:14px;color:#62718a;font-size:12px;background:#fbfcfe;border-top:1px solid var(--rule);border-bottom:none}
    .xb-data .xd-status button{height:24px;padding:0 5px}
    .xb-data .xd-field{display:flex;align-items:center;gap:6px;height:29px;padding:0 8px;color:#78869e;background:white;border:1px solid #dce2eb;border-radius:5px}
    .xb-data .xd-field:focus-within{border-color:#7898f6;box-shadow:0 0 0 2px #315fea10}
    .xb-data .xd-field input{flex:1;color:#223149;font-size:12px;line-height:26px;width:100%}
    .xb-data .xd-field .xd-icon{width:18px;height:21px}
    .xb-data .xd-menu{position:absolute;z-index:40;background:white;padding:5px;min-width:178px;border:1px solid var(--rule);border-radius:8px;box-shadow:0 8px 26px #13264c1c,0 1px 3px #13264c0d;overflow:auto;max-height:95%;font-size:13px}
    .xb-data .xd-menu button{height:32px;display:flex;justify-content:flex-start;gap:9px;width:100%;padding:0 10px}
    .xb-data .xd-menu hr{border:none;border-top:1px solid var(--rule);margin:5px 3px}
    .xb-data .xd-danger{color:#c94042}
    .xb-data .xd-muted{color:var(--muted)}
    .xb-data .xd-blue{color:var(--blue)}
    @container(max-width:750px){.xb-data .xd-optional{display:none}.xb-data .xd-bar{padding:0 6px}.xb-data .xd-bar button{padding:0 6px}.xb-data .xd-sep{margin:0 3px}}
  `;
  document.head.append(style);

  function workspace(host, api, kind) {
    const root = document.createElement('div');
    root.className = 'xb-data xd-' + kind;
    host.replaceChildren(root);
    const abort = new AbortController();
    const on = (target, event, fn, options = {}) => target.addEventListener(event, fn, { ...options, signal: abort.signal });
    const q = selector => root.querySelector(selector);
    const icon = (name, size = 16) => paths[name]
      ? '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[name] + '"/></svg>'
      : api.icon(name, size);
    const btn = (action, glyph, label, title = label, cls = '') =>
      '<button type="button" class="' + (label ? '' : 'xd-icon ') + cls + '" data-act="' + action + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + (glyph ? icon(glyph) : '') + (label || '') + '</button>';
    const action = key => q('[data-act="' + key + '"]');
    function hide() { q('.xd-menu')?.remove(); }
    function menu(anchor, html) {
      hide();
      const el = document.createElement('div');
      el.className = 'xd-menu';
      el.innerHTML = html;
      root.append(el);
      const rect = root.getBoundingClientRect();
      const p = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left:anchor.clientX, top:anchor.clientY, bottom:anchor.clientY };
      const max = root.clientHeight - el.offsetHeight - 4;
      el.style.left = clamp(p.left - rect.left, 4, root.clientWidth - el.offsetWidth - 4) + 'px';
      const below = p.bottom - rect.top + 4;
      el.style.top = clamp(below < max ? below : p.top - rect.top - el.offsetHeight - 3, 4, max) + 'px';
      return el;
    }
    on(document, 'pointerdown', e => { if (host.offsetWidth && !q('.xd-menu')?.contains(e.target)) hide(); }, {capture:true});
    on(root, 'keydown', e => { if(e.key === 'Escape') hide(); });
    const dispose = () => { abort.abort(); root.remove(); };
    return {root, on, q, icon, btn, action, menu, hide, dispose};
  }
  const sep = '<i class="xd-sep"></i>';
  const grow = '<div class="xd-grow"></div>';
  function history(action, capture, restore) {
    const past = [], future = [];
    let grouping = '', at = 0;
    function sync() {
      action('undo').disabled = !past.length;
      action('redo').disabled = !future.length;
    }
    function push(before, group = '') {
      const now = Date.now();
      if (!group || grouping !== group || now - at > 800) past.push(before);
      grouping = group; at = now;
      if (past.length > 100) past.shift();
      future.length = 0;
      sync();
    }
    function move(from, to) {
      if (!from.length) return;
      grouping = '';
      to.push(capture());
      restore(from.pop());
      sync();
    }
    sync();
    return { push, stop: () => {grouping = '';}, undo: () => move(past, future), redo: () => move(future, past) };
  }

  const order = {
    code: 200,
    message: '查询成功',
    data: {
      orderId: 'SO202612160018',
      status: 'SHIPPED',
      createdAt: '2026-12-16T09:24:00+08:00',
      customer: { id: 'U10086', name: '林晓', level: 'GOLD' },
      items: [
        { sku: 'KB-082-W', name: '无线机械键盘', price: 399, quantity: 1 },
        { sku: 'MS-032-B', name: '静音鼠标', price: 129, quantity: 2 }
      ],
      currency: 'CNY',
      totalAmount: 657,
      discountAmount: 30,
      paidAmount: 627,
      invoiceRequired: false,
      delivery: { carrier: '顺丰速运', city: '杭州市', trackingNo: 'SF100238760015' },
      remark: null
    }
  };

  // Keep source offsets and original literals so navigation, comments and large numbers survive formatting.
  function analyze(text, allowComments) {
    const tokens = [], nodes = [], lines = [0], duplicates = [];
    for (let i = 0; i < text.length; ++i) if (text[i] === '\n') lines.push(i + 1);
    const lex = /[ \t\r\n]+|"(?:\\[^\r\n]|[^"\\\r\n])*"?|\/\/[^\n\r]*|\/\*[\s\S]*?(?:\*\/|$)|[{}\[\]:,]|[^\s"{}\[\]:,/]+|[\s\S]/g;
    let match;
    while ((match = lex.exec(text))) {
      const raw = match[0], ch = raw[0];
      if (' \t\r\n'.includes(ch)) continue;
      const kind = ch === '"' ? 'str' : '{}[]:,'.includes(ch) ? 'p' :
        raw.startsWith('//') || raw.startsWith('/*') ? 'comment' :
        /^(true|false|null)$/.test(raw) ? 'literal' :
        /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(raw) ? 'num' : 'invalid';
      tokens.push({raw, kind, start:match.index, end:lex.lastIndex});
    }
    const end = {raw:'', kind:'end', start:text.length, end:text.length};
    let index = 0, error = null;
    function fail(message, token) {
      error = {message, start:token.start, end:token.end};
      throw error;
    }
    function peek() {
      while (tokens[index]?.kind === 'comment') {
        const t = tokens[index++];
        if (!allowComments) fail('JSON 不支持注释，请另存为 JSONC', t);
        if (t.raw.startsWith('/*') && (t.raw.length < 4 || !t.raw.endsWith('*/'))) fail('块注释缺少结束符 */', t);
      }
      return tokens[index] || end;
    }
    function decode(t) {
      try { return JSON.parse(t.raw); }
      catch { fail(t.raw.length === 1 || !t.raw.endsWith('"') ? '字符串缺少结束引号' : '字符串中有无效转义或控制字符', t); }
    }
    function parse(parent, key, prefix, depth) {
      const t = peek();
      if (depth > 256) fail('嵌套层级超过 256 层', t);
      const obj = t.raw === '{', list = t.raw === '[';
      const suffix = !parent ? '$' : parent.list ? '[' + key + ']' :
        /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']';
      const node = {key, parent, list, path:(parent?.path || '') + suffix, id:nodes.length, depth,
        start:prefix?.start ?? t.start, valueStart:t.start, end:t.end, kind:t.kind, raw:t.raw};
      nodes.push(node);
      if (parent) parent.children.push(node);
      index++;
      if (obj || list) {
        node.children = [];
        const stop = obj ? '}' : ']', seen = new Map();
        while (peek().raw !== stop) {
          let label, k = node.children.length;
          if (obj) {
            label = peek();
            if (label.kind !== 'str') fail(label === end ? '对象缺少结束符 }' : '属性名需要使用双引号', label);
            k = decode(label);
            if (seen.has(k)) {
              for (const t of [seen.get(k),label]) {
                if (t.duplicate) continue;
                t.duplicate = true;
                duplicates.push({message:'重复的属性名 ' + t.raw, start:t.start, end:t.end});
              }
            } else seen.set(k,label);
            label.kind = 'key';
            index++;
            if (peek().raw !== ':') fail('属性名后缺少冒号', peek());
            index++;
          }
          parse(node, k, label, depth + 1);
          if (peek().raw === stop) break;
          const comma = peek();
          if (comma.raw !== ',') fail(comma === end ? '缺少结束符 ' + stop : '缺少逗号或结束符 ' + stop, comma);
          index++;
          if (peek().raw === stop) fail('最后一项后不能有逗号', comma);
        }
        node.end = peek().end;
        index++;
      } else if (t.kind === 'str') decode(t);
      else if (t.kind !== 'num' && t.kind !== 'literal') {
        fail(t === end ? '缺少 JSON 值' : /^[-+.\d]/.test(t.raw) ? '数字格式无效' : '需要对象、数组、字符串、数字、布尔值或 null', t);
      }
      return node;
    }
    try {
      parse(null, '$', null, 0);
      if (peek() !== end) fail('根节点后有多余的内容', peek());
    } catch (reason) { if (reason !== error) throw reason; }
    return {tokens, nodes, lines, error, duplicates};
  }
  function serialize(parsed, compact, spaces, strict) {
    const tokens = strict ? parsed.tokens.filter(t => t.kind !== 'comment') : parsed.tokens;
    let out = '', depth = 0, pending = false, prev = '';
    const nl = () => { pending = true; };
    const space = () => { if (!compact && !pending) out += ' '; };
    const write = s => {
      if (pending) out += '\n' + (compact ? '' : ' '.repeat(depth * spaces));
      out += s; pending = false;
    };
    tokens.forEach((token, i) => {
      const v = token.raw, next = tokens[i + 1]?.raw;
      if (v === '{' || v === '[') {
        write(v);
        depth++;
        if (!compact && next !== '}' && next !== ']') nl();
      } else if (v === '}' || v === ']') {
        depth--;
        if (!compact && prev !== '{' && prev !== '[') nl();
        write(v);
      } else if (v === ',') {
        if (!strict || (next !== '}' && next !== ']')) write(',');
        if (!compact) nl();
      } else if (v === ':') {
        write(':'); space();
      } else if (token.kind === 'comment') {
        if (out && !pending && !out.endsWith(' ')) space();
        write(v);
        if (v.startsWith('//') || !compact) nl();
      } else write(v);
      prev = v;
    });
    return out;
  }

  style.textContent += `
    .xb-data .xj-stage{display:flex;min-height:0;flex:1}
    .xb-data .xj-panel{display:flex;flex:1;min-width:0;flex-direction:column}
    .xb-data .xj-path{flex:1;overflow:auto hidden;display:flex;align-items:center;gap:3px;scrollbar-width:none}
    .xb-data .xj-path button{padding:0 4px;font-family:var(--mono);height:23px}
    .xb-data .xj-path button:last-child{color:#345dbe}
    .xb-data .xj-path svg{color:#98a3b6}
    .xb-data .xj-code{position:relative;flex:1;overflow:hidden;--gutter:54px;--lh:23px}
    .xb-data .xj-code textarea,.xb-data .xj-pre,.xb-data .xj-nums{font:14px/var(--lh) var(--mono);font-variant-ligatures:none;letter-spacing:0;white-space:pre;overflow-wrap:normal;word-break:normal;tab-size:2;text-align:left;margin:0}
    .xb-data .xj-code textarea,.xb-data .xj-pre{padding:13px 20px 60px 15px}
    .xb-data .xj-code textarea{position:absolute;top:0;left:var(--gutter);height:100%;width:calc(100% - var(--gutter));background:transparent;color:transparent;caret-color:#163997;resize:none;overflow:auto;border-radius:0;-webkit-text-fill-color:transparent}
    .xb-data .xj-code textarea::selection{background:#78abff5e;color:transparent}
    .xb-data .xj-clip{position:absolute;inset:0 0 0 var(--gutter);overflow:hidden;pointer-events:none}
    .xb-data .xj-pre{color:#445369;width:max-content}
    .xb-data .xj-nums{position:absolute;left:0;top:0;width:var(--gutter);padding:13px 0;background:#fcfdff;border-right:1px solid #edf0f5;min-height:100%;color:#97a3b6;text-align:right;font-size:12px;user-select:none}
    .xb-data .xj-num{height:var(--lh);padding-right:13px;cursor:pointer}
    .xb-data .xj-num.current{color:var(--blue);background:#edf3ff}
    .xb-data .xj-num.invalid{color:#c7383d;background:#fff0ed}
    .xb-data .xj-num.invalid::before{content:"";float:left;margin:8px 0 0 7px;border-radius:50%;height:6px;width:6px;background:#df4747}
    .xb-data .xj-current{position:absolute;left:0;right:0;height:var(--lh);background:#f5f8fe;pointer-events:none}
    .xb-data .xj-key{color:#2558b6}.xb-data .xj-str{color:#12805c}.xb-data .xj-numval{color:#a55413}
    .xb-data .xj-literal{color:#8444ba}.xb-data .xj-invalid{color:#c73f42}.xb-data .xj-comment{color:#8492a8;font-style:italic}
    .xb-data .xj-hit{background:#ffecaa;color:inherit}.xb-data .xj-hit.active{background:#ffcc72}
    .xb-data .xj-error{text-decoration:underline wavy #d54a4a 1px;text-underline-offset:3px}
    .xb-data .xj-errorbar{color:#bd3037;background:#fff6f5;border-top:1px solid #f2d8d4;padding:4px 14px;display:flex;align-items:center;gap:10px;font-size:12px;overflow:auto;flex-shrink:0}
    .xb-data .xj-errorbar button{height:26px;padding:0 4px}
    .xb-data .xj-side{display:flex;flex-direction:column;width:29%;max-width:60%;min-width:min(235px,55%);border-left:1px solid var(--rule);position:relative}
    .xb-data .xj-split{position:absolute;top:0;bottom:0;left:-3px;width:5px;cursor:col-resize;z-index:3}
    .xb-data .xj-split:hover{background:#315fea4d}
    .xb-data .xj-side .xd-line{padding:0 10px 0 15px;gap:0}
    .xb-data .xj-heading{font-weight:600;font-size:13px;color:#27354e}
    .xb-data .xj-tree{overflow:auto;flex:1;padding:7px 8px;user-select:none}
    .xb-data .xj-row{width:100%;justify-content:flex-start;gap:2px;font:13px/1.6 var(--mono);text-align:left;height:28px;display:flex}
    .xb-data .xj-row.active{background:var(--tint);color:var(--blue)}
    .xb-data .xj-caret{flex:none;width:17px;display:inline-flex;align-items:center;color:#68768e;height:24px;justify-content:center}
    .xb-data .xj-name,.xb-data .xj-value{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .xb-data .xj-name{flex:0 1 auto;color:#344763;max-width:76%}
    .xb-data .xj-value{flex:1;min-width:24px;margin-left:4px}
    .xb-data .xj-tree-info{padding:24px 10px;text-align:center;color:var(--muted);font-size:12px}
    .xb-data .xj-search{padding:5px 12px;display:flex;gap:5px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--rule);background:#fbfcfe}
    .xb-data .xj-search label{width:min(215px,52%);min-width:100px}
    .xb-data .xj-search .xd-muted{font-size:12px}
    .xb-data .xj-replace{width:100%;display:flex;align-items:center;gap:8px;padding-left:34px}
    .xb-data .xj-replace button{padding:0 7px;border:1px solid var(--rule);background:white;font-size:12px}
    .xb-data .xj-status-ok{color:#19815c}
    .xb-data .xj-status-ok svg{color:#149369}
    .xb-data .xj-lang{display:inline-flex;align-items:center;gap:5px}
    .xb-data .xj-mode{color:#344f79;font-weight:500}
    .xb-data .xj-mode svg:last-child{width:13px}
    .xb-data .xj-p.matched{color:#2149df;background:#dce9ff;outline:1px solid #a1bdff}
    .xb-data .xj-num{position:relative;padding-right:18px}
    .xb-data .xj-fold{position:absolute;right:0;top:0;height:23px;width:16px;color:#8292aa}
    .xb-data .xj-preview{position:absolute;inset:0;background:white;overflow:auto;white-space:pre;font:14px/23px var(--mono);padding:13px 0 60px}
    .xb-data .xj-preview-line{display:flex;min-width:max-content;cursor:text;align-items:center}
    .xb-data .xj-preview-line:hover{background:#f5f8fe}
    .xb-data .xj-preview .xj-num{font-size:12px;flex:none;width:var(--gutter);text-align:right;color:#8592a7;margin-right:15px;cursor:pointer}
    .xb-data .xj-preview-line .xd-blue{font:12px/18px var(--mono);height:18px;background:#edf3ff;padding:0 6px;margin:0 3px}
  `;
  function mountJSON(host, doc, api) {
    const { root, on, q, icon, btn, action, menu, hide, dispose } = workspace(host, api, 'json');
    const isC = () => /\.jsonc$/i.test(doc.name);
    let spaces = 2, parsed, current, line = 0, matches = [], chosen = -1, exact = false, before = null;
    let mode = isC(), collapsed = new Set(), initial = true;
    const folded = new Set(), foldable = new Map();
    root.innerHTML = `
      <div class="xd-bar">
        ${btn('undo','undo','','撤销  Ctrl+Z')}${btn('redo','redo','','重做  Ctrl+Y')}${sep}
        ${btn('format','format','格式化','格式化  Shift+Alt+F')}${btn('compact','compact','压缩')}
        ${btn('comment','comment','注释','切换行注释  Ctrl+/')}${sep}
        ${btn('find','search','查找','查找  Ctrl+F')}
        ${grow}${btn('mode','code','JSON','文件格式','xj-mode')}${sep}
        ${btn('tree','tree','结构树','显示或隐藏结构树','is-on')}
      </div>
      <div class="xj-stage">
        <div class="xj-panel">
          <div class="xd-line">${icon('path',15)}<div class="xj-path"></div>${btn('copyPath','copy','','复制 JSON Pointer')}</div>
          <div class="xj-search" hidden>
            ${btn('toggleReplace','chevron-right','','展开替换')}
            <label class="xd-field">${icon('search',14)}<input aria-label="查找内容" placeholder="查找内容" spellcheck="false"></label>
            ${btn('case','','Aa','区分大小写','xd-icon')}<span class="xd-muted"></span>
            ${btn('prev','arrow-up','','上一个  Shift+Enter')}${btn('next','arrow-down','','下一个  Enter')}
            ${grow}${btn('closeSearch','x','','关闭  Esc')}
            <div class="xj-replace" hidden><label class="xd-field"><input aria-label="替换内容" placeholder="替换为" spellcheck="false"></label>${btn('replace','','替换')}${btn('replaceAll','','全部替换')}</div>
          </div>
          <div class="xj-code">
            <div class="xj-current"></div>
            <div class="xj-nums" aria-hidden="true"></div>
            <div class="xj-clip"><pre class="xj-pre" aria-hidden="true"></pre></div>
            <textarea aria-label="JSON 源码" wrap="off" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
            <div class="xj-preview" hidden></div>
          </div>
          <div class="xj-errorbar" hidden>${btn('locate','error','定位错误')}${grow}${btn('asJSONC','','另存为 JSONC')}</div>
        </div>
        <aside class="xj-side">
          <div class="xj-split"></div>
          <div class="xd-line"><span class="xj-heading">结构树</span>${grow}${btn('expand','expand','','全部展开')}${btn('collapse','collapse','','全部折叠')}${btn('treeClose','x','','关闭结构树')}</div>
          <div class="xj-tree"></div>
        </aside>
      </div>
      <div class="xd-status">
        <span class="xj-valid xj-lang"></span>${grow}<span class="xj-pos"></span>
        <span class="xj-count xd-optional"></span>${btn('indent','','空格  2','设置缩进')}<span class="xd-optional">UTF-8</span>
      </div>`;
    const input = q('textarea'), pre = q('.xj-pre'), gutter = q('.xj-nums'), active = q('.xj-current');
    const tree = q('.xj-tree'), side = q('.xj-side'), trail = q('.xj-path'), errBar = q('.xj-errorbar');
    const search = q('.xj-search'), needle = q('.xj-search input'), replaceBox = q('.xj-replace'), replacement = q('.xj-replace input');
    const preview = q('.xj-preview');
    const capture = () => ({value:input.value, a:input.selectionStart, b:input.selectionEnd});
    function restore(s) {
      input.value = s.value;
      input.setSelectionRange(s.a, s.b);
      sync(true);
      go(s.a, s.b);
    }
    const hist = history(action, capture, restore);
    function lineOf(offset) {
      let left = 0, right = parsed.lines.length;
      while (right - left > 1) {
        const mid = (left + right) >> 1;
        if (parsed.lines[mid] <= offset) left = mid; else right = mid;
      }
      return left;
    }
    const where = p => '行 ' + (lineOf(p) + 1) + '，列 ' + (p - parsed.lines[lineOf(p)] + 1);
    function paint() {
      const text = input.value, pieces = [], error = parsed.error;
      let pos = 0, mi = 0;
      function segment(end) {
        while (pos < end) {
          while (mi < matches.length && pos >= matches[mi] + needle.value.length) mi++;
          const hit = matches[mi] ?? Infinity, inside = pos >= hit;
          const stop = Math.min(end, inside ? hit + needle.value.length : hit);
          const str = esc(text.slice(pos, stop));
          pieces.push(inside ? '<mark class="xj-hit' + (mi === chosen ? ' active' : '') + '">' + str + '</mark>' : str);
          pos = stop;
        }
      }
      for (const t of parsed.tokens) {
        segment(t.start);
        pieces.push('<span data-start="' + t.start + '" class="xj-' + (t.kind === 'num' ? 'numval' : t.kind) + (error?.start === t.start || t.duplicate ? ' xj-error' : '') + '">');
        segment(t.end);
        pieces.push('</span>');
      }
      segment(text.length);
      pre.innerHTML = pieces.join('') + '\n';
    }
    function alignScroll() {
      const dy = -input.scrollTop;
      pre.style.transform = 'translate(' + (-input.scrollLeft) + 'px,' + dy + 'px)';
      gutter.style.transform = 'translateY(' + dy + 'px)';
      active.style.transform = 'translateY(' + (13 + line * 23 + dy) + 'px)';
      q('.xj-clip').style.width = input.clientWidth + 'px';
    }
    function highlight() {
      tree.querySelector('.active')?.classList.remove('active');
      const row = current && tree.querySelector('[data-id="' + current.id + '"]');
      if (row) {
        row.classList.add('active');
        const y = row.getBoundingClientRect().top - tree.getBoundingClientRect().top;
        if (y < 0 || y + 28 > tree.clientHeight) tree.scrollTop += y - tree.clientHeight / 2;
      }
    }
    function drawTree() {
      if (side.hidden) return;
      const y = tree.scrollTop;
      if (parsed.error) {
        tree.innerHTML = '<div class="xj-tree-info">修正语法错误后可查看结构树</div>';
        return;
      }
      const rows = [];
      function add(node) {
        const arr = node.list, kids = node.children, folded = collapsed.has(node.path);
        const glyph = kids?.length ? icon(folded ? 'chevron-right' : 'chevron-down', 14) : '';
        const label = !node.parent ? '$' : node.parent.list ? '[' + node.key + ']' : node.key || '""';
        const hint = kids ? (arr ? '[' + kids.length + ']' : '{' + kids.length + '}') : node.raw;
        rows.push(`<button class="xj-row" data-id="${node.id}" style="padding:0 5px 0 ${Math.min(node.depth, 10) * 15 + 2}px" title="${esc(node.path + '  ' + hint)}" ${kids?.length ? 'aria-expanded="' + !folded + '"' : ''}>
           <span class="xj-caret">${glyph}</span><span class="xj-name">${esc(label)}</span>
           <span class="xj-value ${kids ? 'xd-muted' : 'xj-' + (node.kind === 'num' ? 'numval' : node.kind)}">${esc(hint)}</span></button>`);
        if (kids && !folded) kids.forEach(add);
      }
      add(parsed.nodes[0]);
      tree.innerHTML = rows.join('');
      tree.scrollTop = y;
      highlight();
    }
    function cursor(force = false) {
      const p = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
      const size = input.selectionEnd - input.selectionStart;
      q('.xj-pos').textContent = where(p) + (size ? '  （已选 ' + size + ' 个字符）' : '');
      gutter.children[line]?.classList.remove('current');
      line = lineOf(p);
      gutter.children[line]?.classList.add('current');
      active.hidden = size > 0;
      alignScroll();
      let next = parsed.error ? null : parsed.nodes[0];
      if (next) for (const n of parsed.nodes) {
        if (n.start > p) break;
        if (n.end >= p) next = n;
      }
      pre.querySelectorAll('.matched').forEach(el => el.classList.remove('matched'));
      if (next?.children) for (const pos of [next.valueStart, next.end - 1])
        pre.querySelector('[data-start="' + pos + '"]')?.classList.add('matched');
      if (!force && current === next) return;
      current = next;
      const chain = [];
      let expand = false;
      for (let n = current; n; n = n.parent) {
        chain.unshift('<button data-id="' + n.id + '">' + esc(n.parent?.list ? '[' + n.key + ']' : n.key || '""') + '</button>');
        if (n !== current && collapsed.delete(n.path)) expand = true;
      }
      trail.innerHTML = chain.join(icon('chevron-right', 12)) || '<span class="xd-muted">路径不可用</span>';
      trail.scrollLeft = trail.scrollWidth;
      action('copyPath').disabled = !current;
      if (force || expand) drawTree(); else highlight();
    }
    function go(a, b = a, focus = true) {
      unfold();
      if (focus) input.focus({preventScroll:true});
      input.setSelectionRange(a, b);
      const y = lineOf(a) * 23 + 13;
      if (y < input.scrollTop || y + 23 > input.scrollTop + input.clientHeight) input.scrollTop = y - input.clientHeight / 3;
      const range = document.createRange(), walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      let offset = a, node;
      while ((node = walk.nextNode())) {
        if (offset <= node.length) {
          range.setStart(node, offset); range.collapse(true);
          const x = range.getBoundingClientRect().left - input.getBoundingClientRect().left;
          if (x < 0 || x > input.clientWidth - 18) input.scrollLeft += x - input.clientWidth / 3;
          break;
        }
        offset -= node.length;
      }
      cursor();
    }
    function updateSearch() {
      const phrase = needle.value;
      matches = [];
      if (!search.hidden && phrase) {
        const source = input.value;
        const pattern = new RegExp(phrase.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&'), exact ? 'g' : 'gi');
        for (const hit of source.matchAll(pattern)) matches.push(hit.index);
      }
      chosen = matches.findIndex(v => v >= input.selectionStart);
      if (matches.length && chosen < 0) chosen = 0;
      countHits();
      paint();
    }
    function countHits() {
      q('.xj-search .xd-muted').textContent = (chosen + 1) + ' / ' + matches.length;
      for (const key of ['prev','next','replace','replaceAll']) action(key).disabled = !matches.length;
    }
    function jump(step) {
      if (!matches.length) return;
      chosen = (chosen + step + matches.length) % matches.length;
      go(matches[chosen], matches[chosen] + needle.value.length, false);
      countHits();
      paint();
    }
    function sync(changed = false) {
      unfold();
      mode = isC();
      parsed = analyze(input.value, mode);
      if (initial) {
        collapsed = new Set(parsed.nodes.filter(n => n.depth >= 3 && n.children).map(n => n.path));
        initial = false;
      }
      const err = parsed.error || parsed.duplicates[0];
      const issueCount = parsed.duplicates.length + Number(!!parsed.error);
      const problemLine = err && lineOf(err.start);
      action('comment').title = mode ? '切换行注释  Ctrl+/' : '另存为 JSONC 后注释  Ctrl+/';
      action('mode').innerHTML = icon('code') + (mode ? 'JSONC' : 'JSON') + icon('chevron-down', 13);
      q('.xj-code').style.setProperty('--gutter', Math.max(54, 30 + String(parsed.lines.length).length * 8) + 'px');
      foldable.clear();
      if (!parsed.error) for (const n of parsed.nodes) if (n.children && lineOf(n.end) > lineOf(n.valueStart)) foldable.set(lineOf(n.valueStart), n);
      gutter.innerHTML = parsed.lines.map((_, i) => lineNumber(i, i === problemLine)).join('');
      q('.xj-count').textContent = parsed.lines.length + ' 行  ·  ' + input.value.length + ' 个字符';
      errBar.hidden = !err;
      for(const key of ['format','compact']){
        const button=action(key);
        button.disabled=!!err;
        button.title=err?'请先修正语法错误与重复键':key==='format'?'格式化 JSON':'压缩 JSON';
      }
      action('asJSONC').hidden = !err?.message.includes('JSONC');
      if (err) action('locate').innerHTML = icon('error',15) + esc(where(err.start) + '  ' + err.message);
      const valid = q('.xj-valid');
      valid.className = 'xj-valid xj-lang ' + (err ? 'xd-danger' : 'xj-status-ok');
      valid.innerHTML = err ? icon('error',14) + issueCount + ' 处问题 ' + icon('chevron-down',12) : icon('ok',14) + '校验通过';
      valid.style.cursor = err ? 'pointer' : '';
      updateSearch();
      cursor(true);
      if (changed) { doc.data = input.value; api.changed(); }
    }


    function lineNumber(i, bad = false) {
      const fold = foldable.has(i) ? '<button class="xj-fold" title="切换折叠" data-fold="' + i + '">' + icon(folded.has(i) ? 'chevron-right' : 'chevron-down',13) + '</button>' : '';
      return '<div class="xj-num' + (bad ? ' invalid' : '') + '" data-line="' + i + '">' + (i + 1) + fold + '</div>';
    }
    function unfold() {
      if (!folded.size) return;
      folded.clear();
      preview.hidden = false;
      const y = preview.scrollTop;
      preview.hidden = true;
      preview.replaceChildren();
      input.scrollTop = y;
      alignScroll();
    }
    function fold(i) {
      if (folded.has(i) && folded.size === 1) return unfold();
      const top = folded.size ? preview.scrollTop : input.scrollTop;
      if (folded.has(i)) folded.delete(i); else folded.add(i);
      const rows = [], text = input.value;
      for (let j = 0; j < parsed.lines.length; j++) {
        const start = parsed.lines[j];
        const end = parsed.lines[j + 1] ?? text.length + 1;
        let body = esc(text.slice(start, end - 1));
        const number = lineNumber(j);
        if (folded.has(j)) {
          const n = foldable.get(j);
          const last = lineOf(n.end);
          body = esc(text.slice(start, n.valueStart + 1)) + '<button class="xd-blue" data-fold="' + j + '">… ' + (last - j) + ' 行</button>' +
            esc(text.slice(n.end - 1, (parsed.lines[last + 1] ?? text.length + 1) - 1));
          j = last;
        }
        rows.push('<div class="xj-preview-line" data-offset="' + start + '">' + number + '<span>' + body + '</span></div>');
      }
      preview.innerHTML = rows.join('');
      preview.hidden = false;
      preview.scrollTop = top;
    }
    function change(a, b, value, x = a + value.length, y = x) {
      const saved = capture();
      if (input.value.slice(a, b) !== value) {
        hist.push(saved);
        input.setRangeText(value, a, b, 'end');
        input.setSelectionRange(x, y);
        sync(true);
      }
      go(x,y);
    }
    function indent(out, comment = false) {
      const {a,b,value} = capture();
      if (a === b && !out && !comment) {
        if (value[a] && '}]")'.includes(value[a])) return go(a + 1);
        return change(a,b,' '.repeat(spaces));
      }
      const begin = parsed.lines[lineOf(a)], last = lineOf(Math.max(a,b - 1));
      const end = (parsed.lines[last + 1] || value.length + 1) - 1;
      const rows = value.slice(begin,end).split('\n');
      const remove = comment && rows.every(s => !s.trim() || /^\s*\/\//.test(s)) && rows.some(s => s.trim());
      const result = rows.map(s => comment
        ? remove ? s.replace(/^(\s*)\/\/ ?/, '$1') : !s.trim() || /^\s*\/\//.test(s) ? s : s.replace(/^(\s*)/, '$1// ')
        : out ? s.replace(new RegExp('^( {1,' + spaces + '}|\\t)'), '') : ' '.repeat(spaces) + s);
      const str = result.join('\n');
      change(begin,end,str, Math.max(begin, a + result[0].length - rows[0].length), Math.max(begin,b + str.length - (end - begin)));
    }
    const issues = () => parsed.error ? [parsed.error, ...parsed.duplicates] : parsed.duplicates;
    const locate = t => t && go(t.start, t.end);
    const copyPath = () => {
      if (!current || parsed.error || parsed.duplicates.length) return api.toast('请先修正 JSON 诊断');
      const parts = [];
      for (let n = current; n?.parent; n = n.parent) parts.unshift(String(n.key).replaceAll('~','~0').replaceAll('/','~1'));
      const ptr = parts.length ? '/'+parts.join('/') : '';
      return copyText(root, api, ptr, ptr ? '已复制 JSON Pointer · '+ptr : '根节点的 JSON Pointer 为空字符串');
    };
    function command(key, anchor = action(key)) {
      hide();
      switch (key) {
        case 'undo': case 'redo': hist[key](); break;
        case 'format': case 'compact': case 'minify':
          if (parsed.error || parsed.duplicates.length) return locate(issues()[0]);
          change(0,input.value.length,serialize(parsed, key !== 'format', spaces, false), 0);
          break;
        case 'locate': locate(issues()[0]); break;
        case 'copyPath': copyPath(); break;
        case 'tree': case 'treeClose':
          side.hidden = !side.hidden;
          action('tree').classList.toggle('is-on',!side.hidden);
          drawTree(); alignScroll(); break;
        case 'expand': collapsed.clear(); drawTree(); break;
        case 'collapse': collapsed = new Set(parsed.nodes.filter(n => n.depth && n.children).map(n => n.path)); drawTree(); break;
        case 'indent':
          menu(anchor, [2,4].map(n => btn('spaces' + n, n === spaces ? 'check' : '', n + ' 个空格')).join('')); break;
        case 'spaces2': case 'spaces4':
          spaces = Number(key.at(-1)); action('indent').textContent = '空格  ' + spaces; input.focus(); break;
        case 'comment':
          if (mode) { indent(false,true); break; }
          menu(action('comment'), '<div style="padding:6px 10px" class="xd-muted">严格 JSON 不支持注释</div>' + btn('asJSONC','copy','另存为 JSONC','','xd-blue'));
          break;
        case 'mode':
          menu(anchor, mode ? btn('asJSON','copy','另存为 JSON（去除注释）') : btn('asJSONC','copy','另存为 JSONC')); break;
        case 'asJSONC': api.duplicate(doc.name.replace(/\.jsonc?$/i,'') + '.jsonc','json',input.value); break;
        case 'asJSON':
          if (parsed.error) return locate(parsed.error);
          api.duplicate(doc.name.replace(/\.jsonc?$/i,'') + '.json','json',serialize(parsed,false,spaces,true)); break;
        case 'find': case 'findReplace': {
          unfold();
          const selection = input.value.slice(input.selectionStart,input.selectionEnd);
          if (selection && !selection.includes('\n')) needle.value = selection;
          search.hidden = false;
          if (key === 'findReplace' && replaceBox.hidden) command('toggleReplace');
          needle.focus(); needle.select(); updateSearch(); jump(0); break;
        }
        case 'case': exact = !exact; action(key).classList.toggle('is-on',exact); updateSearch(); jump(0); break;
        case 'next': case 'prev': jump(key === 'next' ? 1 : -1); break;
        case 'toggleReplace':
          replaceBox.hidden = !replaceBox.hidden;
          action(key).innerHTML = icon(replaceBox.hidden ? 'chevron-right' : 'chevron-down');
          break;
        case 'replace': case 'replaceAll': {
          if (!matches.length) return;
          const val = replacement.value, len = needle.value.length;
          if (key === 'replace') change(matches[chosen],matches[chosen] + len,val);
          else {
            const chunks = [];
            let p = 0;
            for (const i of matches) { chunks.push(input.value.slice(p,i), val); p = i + len; }
            chunks.push(input.value.slice(p)); change(0,input.value.length,chunks.join(''),0);
          }
          replacement.focus(); jump(0); break;
        }
        case 'closeSearch': search.hidden = true; input.focus(); updateSearch(); break;
        default: if (key.startsWith('issue-')) locate(issues()[Number(key.slice(6))]);
      }
    }
    on(root,'click',e => {
      const el = e.target.closest('[data-act]');
      if (el) return command(el.dataset.act,el);
      if (e.target.closest('.xj-valid') && issues().length) {
        return menu(q('.xj-valid'), issues().map((problem,i) => btn('issue-' + i,'error',esc(where(problem.start) + '  ' + problem.message),'定位')).join(''));
      }
      const foldButton = e.target.closest('[data-fold]');
      if (foldButton) return fold(Number(foldButton.dataset.fold));
      const number = e.target.closest('[data-line]');
      if (number) {
        const i = Number(number.dataset.line);
        return go(parsed.lines[i], (parsed.lines[i + 1] ?? input.value.length + 1) - 1);
      }
      const code = e.target.closest('[data-offset]');
      if (code) return go(Number(code.dataset.offset));
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const n = parsed.nodes[Number(row.dataset.id)];
      if (e.target.closest('.xj-caret') && n.children?.length) {
        if (collapsed.has(n.path)) collapsed.delete(n.path); else collapsed.add(n.path);
        drawTree();
      } else go(n.valueStart, n.children ? n.valueStart : n.end);
    });
    const split = q('.xj-split');
    on(split,'pointerdown',e => { e.preventDefault(); split.setPointerCapture(e.pointerId); });
    on(split,'pointermove',e => {
      if (split.hasPointerCapture(e.pointerId)) side.style.width = (root.getBoundingClientRect().right - e.clientX) + 'px';
    });
    on(needle,'input',() => { updateSearch(); jump(0); });
    on(input,'scroll',alignScroll);
    on(input,'selectionchange',() => { if (host.offsetWidth && parsed) cursor(); });
    on(input,'pointerdown',hist.stop);
    on(input,'beforeinput',e => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault(); hist[e.inputType === 'historyUndo' ? 'undo' : 'redo'](); return;
      }
      before = capture();
    });
    on(input,'input',e => {
      if (!before || before.value !== doc.data) before = {value:doc.data, a:0, b:0};
      hist.push(before, ['insertText','deleteContentBackward','deleteContentForward','insertCompositionText'].includes(e.inputType) ? e.inputType : '');
      before = null;
      sync(true);
    });
    function jsonShortcuts(e) {
      if (e.defaultPrevented || !host.offsetWidth || e.isComposing || e.keyCode === 229) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      const stop = () => {e.preventDefault(); e.stopPropagation();};
      if (mod && ['f','h'].includes(k)) { stop(); return command(k === 'h' ? 'findReplace' : 'find'); }
      if (k === 'escape' && !search.hidden) { stop(); return command('closeSearch'); }
      if (search.contains(e.target)) {
        if (k === 'enter') { stop(); command(e.target === replacement ? 'replace' : e.shiftKey ? 'prev' : 'next'); }
        return;
      }
      if (mod && (k === 'z' || k === 'y')) { stop(); return command(k === 'y' || e.shiftKey ? 'redo' : 'undo'); }
      if (mod && (k === '/' || e.code === 'Slash')) { stop(); return command('comment'); }
      if (e.altKey && e.shiftKey && k === 'f') { stop(); return command('format'); }
      if (e.target !== input || mod || e.altKey) return;
      if (folded.size) unfold();
      const {a,b,value} = capture();
      if (k.startsWith('arrow') || k === 'home' || k === 'end') hist.stop();
      if (k === 'tab') { stop(); return indent(e.shiftKey); }
      const prev = value[a-1], next = value[b], pairs = {'{':'}','[':']','"':'"'};
      if (k === 'enter') {
        stop();
        const prefix = value.slice(parsed.lines[lineOf(a)],a).match(/^[ \t]*/)[0];
        const open = prev === '{' || prev === '[';
        const left = '\n' + prefix + (open ? ' '.repeat(spaces) : '');
        return change(a,b,left + (open && next === pairs[prev] ? '\n' + prefix : ''),a + left.length);
      }
      if (k === 'backspace' && prev && a === b && pairs[prev] && pairs[prev] === next) {
        stop(); return change(a - 1,b + 1,'');
      }
      if (a === b && next === k && '}]"'.includes(k) && prev !== '\\') { stop(); return go(a + 1); }
      if (pairs[k] && prev !== '\\') {
        if (a === b && parsed.tokens.some(t => t.start < a && (t.end > a || (t.kind === 'comment' && t.end === a)) && ['str','key','comment'].includes(t.kind))) return;
        stop(); change(a,b,k + value.slice(a,b) + pairs[k], a + 1,b + 1);
      }
    }
    on(root,'keydown',jsonShortcuts);
    on(document,'keydown',e => {
      if (e.target === document.body && (e.ctrlKey || e.metaKey || e.altKey)) jsonShortcuts(e);
    });
    const resize = new ResizeObserver(() => { if (host.offsetWidth) { if (mode !== isC()) sync(); alignScroll(); } });
    resize.observe(input);
    const rename = new MutationObserver(() => { if (mode !== isC()) sync(); });
    rename.observe(document, {subtree:true,childList:true});
    input.value = doc.data;
    input.setSelectionRange(0,0);
    if (host.offsetWidth && host.offsetWidth < 640) { side.hidden = true; action('tree').classList.remove('is-on'); }
    sync();
    return {saved:hist.stop, undo:hist.undo, redo:hist.redo, command, dispose() { resize.disconnect(); rename.disconnect(); dispose(); }};
  }

  async function copyText(root, api, text, msg) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const tmp = document.createElement('textarea');
      tmp.value = text; tmp.style.cssText = 'position:absolute;opacity:0;';
      const active = document.activeElement;
      root.append(tmp); tmp.select();
      const success = document.execCommand('copy');
      tmp.remove(); active?.focus({preventScroll:true});
      if (!success) return api.toast('复制失败，请检查剪贴板权限');
    }
    api.toast(msg);
  }

  XB.json = {
    seed: () => JSON.stringify(order, null, 2),
    blank: () => '{}',
    inspect(text, jsonc = false) {
      const result = analyze(text, jsonc);
      return result.error?.message || result.duplicates[0]?.message || null;
    },
    mount: mountJSON
  };


  const tableSeed = () => ({
    columns: ['字段名','中文名称','数据类型','必填','示例值','约束与说明'],
    rows: [
      ['orderId','订单编号','string','是','SO202612160018','订单唯一标识，创建后不可变更'],
      ['status','订单状态','enum','是','SHIPPED','待付款、已付款、已发货、已完成、已取消'],
      ['createdAt','创建时间','datetime','是','2026-12-16T09:24:00+08:00','ISO 8601 格式，包含时区偏移'],
      ['customer.id','客户编号','string','是','U10086','关联客户信息表'],
      ['customer.name','客户姓名','string','是','林晓','1 ～ 50 个字符'],
      ['customer.level','会员等级','enum','否','GOLD','普通、银卡、金卡或铂金卡'],
      ['items','商品明细','array','是','［共 2 项］','至少包含 1 件商品'],
      ['items[].sku','商品编码','string','是','KB-082-W','同一订单内不重复'],
      ['items[].name','商品名称','string','是','无线机械键盘','下单时的商品名称'],
      ['items[].price','商品单价','decimal','是','399.00','非负数，保留两位小数'],
      ['items[].quantity','购买数量','integer','是','1','正整数，上限 999'],
      ['currency','结算币种','string','是','CNY','ISO 4217 三位货币代码'],
      ['totalAmount','商品总额','decimal','是','657.00','所有商品单价与数量乘积之和'],
      ['discountAmount','优惠金额','decimal','否','30.00','默认为 0，不超过商品总额'],
      ['paidAmount','实付金额','decimal','是','627.00','商品总额减去优惠金额'],
      ['invoiceRequired','需要发票','boolean','否','false','默认不开票'],
      ['delivery.carrier','承运商','string','否','顺丰速运','已发货的订单必填'],
      ['delivery.city','收货城市','string','是','杭州市','城市全称'],
      ['delivery.trackingNo','物流单号','string','否','SF100238760015','按文本保存，允许前导零'],
      ['remark','订单备注','string','否','null','最多 200 个字符']
    ],
    types:['文本','文本','枚举','枚举','文本','文本'],
    choices:[[],[],['string','enum','datetime','array','decimal','integer','boolean','object'],['是','否'],[],[]],
    widths:[170,112,112,84,196,240]
  });
  const blankTable = () => ({columns:['字段 1','字段 2','字段 3','字段 4','字段 5'],rows:Array.from({length:10},()=>Array(5).fill(''))});
  const typeNames = ['文本','整数','小数','布尔','日期','枚举','文档引用'];
  const letter = n => (n >= 26 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
  const stringTSV = rows => rows.map(row => row.map(v => /[\t\n"\r]/.test(v) ? '"' + v.replaceAll('"','""') + '"' : v).join('\t')).join('\r\n');
  function parseTSV(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    text = text.replace(/\r\n?/g,'\n');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"' && inQuotes && text[i+1] === '"') { field += '"'; i++; }
      else if (c === '"' && (inQuotes || !field && text.indexOf('"',i+1) >= 0)) inQuotes = !inQuotes;
      else if (!inQuotes && (c === '\t' || c === '\n')) {
        row.push(field); field = '';
        if (c === '\n') { rows.push(row); row = []; }
      } else field += c;
    }
    if (field || row.length || !text.endsWith('\n')) rows.push(row.concat(field));
    return rows;
  }
  function conforms(value, type, items) {
    if (!value) return true;
    switch (type) {
      case '整数': return /^[+-]?\d+$/.test(value);
      case '小数': return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value);
      case '布尔': return /^(true|false|是|否|0|1)$/i.test(value);
      case '日期': {
        const t = new Date(value + 'T00:00:00Z');
        return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(t) && t.toISOString().slice(0,10) === value;
      }
      case '枚举': return !items?.length || items.includes(value);
      case '文档引用': return /^(?:xbuilder:\/\/.+|.+\.[a-z0-9]+(?:#.+)?)$/i.test(value);
      default: return true;
    }
  }

  style.textContent += `
    .xb-data .xt-filter{width:min(182px,21cqw);min-width:105px;font-size:12px}
    .xb-data .xt-valuebar{height:36px;display:flex;gap:8px;align-items:center;border-bottom:1px solid var(--rule);flex:none;color:#67768a;padding:0 16px 0 0;font-size:13px}
    .xb-data .xt-valuebar .xt-addr{width:84px;text-align:center;color:#253955;font:13px/28px var(--mono);flex:none}
    .xb-data .xt-valuebar .xt-addr:focus{box-shadow:inset 0 0 0 1px var(--blue)}
    .xb-data .xt-valuebar .xd-sep{margin-left:0}
    .xb-data .xt-valuebar .xt-val{flex:1;line-height:30px;color:#26364b;padding:0 7px;resize:none;white-space:pre;overflow:hidden;height:30px}
    .xb-data .xt-valuebar .xt-val:focus{box-shadow:inset 0 0 0 1px #93aff3;border-radius:3px}
    .xb-data .xt-wrap{position:relative;overflow:auto;flex:1;outline:none;user-select:none;background:#fff}
    .xb-data .xt-grid{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;text-align:left;line-height:1.45;font-size:13px;color:#2d3a51}
    .xb-data .xt-grid th,.xb-data .xt-grid td{position:relative;height:35px;padding:0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:#fff;border:none;border-bottom:1px solid #e8ecf2;border-right:1px solid #e8ecf2;cursor:cell}
    .xb-data .xt-grid th{position:sticky;top:0;height:43px;padding:0 8px 0 11px;color:#34425a;font-weight:600;background:#f7f9fc;z-index:4;border-color:#dae1eb;cursor:pointer}
    .xb-data .xt-grid .xt-idx{position:sticky;left:0;padding:0;text-align:center;color:#7e8ba0;background:#fafbfd;z-index:2;font-size:12px;font-weight:400;cursor:pointer}
    .xb-data .xt-grid th.xt-idx{z-index:6;background:#f7f9fc}
    .xb-data .xt-grid th.xt-idx:before{content:"";position:absolute;bottom:8px;right:9px;border:6px solid transparent;border-right-color:#b2bece;border-bottom-color:#b2bece}
    .xb-data .xt-grid .xt-head{display:flex;align-items:center;gap:8px}
    .xb-data .xt-grid .xt-letter{font:12px/1 var(--mono);color:#8795a9}
    .xb-data .xt-grid .xt-hname{flex:1;text-overflow:ellipsis;overflow:hidden}
    .xb-data .xt-grid button{height:22px;width:18px;color:#8491a6}
    .xb-data .xt-grid button:hover{background:#dfe7f4;color:#254578}
    .xb-data .xt-grid button.is-sorted{color:var(--blue)}
    .xb-data .xt-grid .xt-drag{position:absolute;right:0;top:0;height:100%;width:5px;cursor:col-resize}
    .xb-data .xt-grid .xt-drag:hover{background:#8dacf5}
    .xb-data .xt-grid td:hover{background-color:#f7faff}
    .xb-data .xt-grid td.xt-selected{background:#eef4ff}
    .xb-data .xt-grid td.xt-current{background:#fff;box-shadow:inset 0 0 0 2px var(--blue)}
    .xb-data .xt-grid td.xt-current::after{content:"";position:absolute;bottom:0;right:0;height:5px;width:5px;background:var(--blue)}
    .xb-data .xt-grid .xt-idx.xt-selected,.xb-data .xt-grid th.xt-selected{color:#274ba4;background:#e9effc}
    .xb-data .xt-grid .xt-selected .xt-letter{color:var(--blue)}
    .xb-data .xt-grid .xt-id{font-family:var(--mono);font-size:13px;color:#2e4e78}
    .xb-data .xt-grid .xt-chip{font-size:12px;color:#345eb5;padding:2px 7px;border-radius:4px;background:#edf3ff}
    .xb-data .xt-grid .xt-chip.no{color:#6a798f;background:#f0f3f7}
    .xb-data .xt-grid .xt-bad::before{content:"";position:absolute;right:0;top:0;border:4px solid transparent;border-right-color:#d14949;border-top-color:#d14949}
    .xb-data .xt-grid .xt-bad{background-color:#fff6f5}
    .xb-data .xt-grid textarea,.xb-data .xt-grid input{position:absolute;z-index:3;inset:0;width:100%;height:100%;border:2px solid var(--blue);background:white;color:#202b3d;outline:none;margin:0;white-space:pre;resize:none;padding:5px 10px;font-size:13px;line-height:21px;user-select:text}
    .xb-data .xt-grid td:has(textarea){overflow:visible;z-index:3}
    .xb-data .xt-grid textarea{min-height:35px;height:auto;bottom:auto}
    .xb-data .xt-foot{display:flex;align-items:center;padding:7px 15px;color:#708096;font-size:12px}
    .xb-data .xt-foot button{padding:0 6px}
    .xb-data .xt-empty{padding:30px 0;text-align:center;color:#7a879d}
    .xb-data .xt-form{width:245px;padding:8px;display:grid;gap:8px}
    .xb-data .xt-form button{justify-content:center;background:var(--blue);color:white}
    .xb-data .xt-form button:hover{background:#254cce;color:white}
    .xb-data .xt-search{height:40px;padding:0 14px;background:#fbfcfe}
    .xb-data .xt-search .xd-field{width:170px;flex:none}
    .xb-data .xt-search button:not(.xd-icon){padding:0 7px}
    .xb-data .xt-search button:hover{background:#e9effc}
    .xb-data .xt-grid td.xt-found{background-color:#fff3c6}
    .xb-data .xt-grid .xt-head:has(.xt-hname:empty) .xt-letter{color:#4568b9}
    @container(max-width:900px){.xb-data .xt-bar .xt-label{display:none}.xb-data .xt-bar .xt-filter{width:142px}}
  `;
  function mountTable(host, doc, api) {
    const {root,on,q,icon,btn,action,menu,hide,dispose} = workspace(host,api,'table');
    root.innerHTML = `
      <div class="xd-bar xt-bar">
        ${btn('undo','undo','','撤销  Ctrl+Z')}${btn('redo','redo','','重做  Ctrl+Y')}${sep}
        ${btn('addRow','row','插入行','在下方插入行')}${btn('addCol','col','插入列','在右侧插入列')}
        ${btn('delete','trash','删除' + icon('chevron-down',12),'删除行、列或内容')}${sep}
        ${btn('sort','arrow-down','排序','按当前列排序')}${btn('fill','arrow-down','<span class="xt-label">填充</span>','向下填充  Ctrl+D')}
        ${btn('find','search','<span class="xt-label">查找</span>','查找与替换  Ctrl+F')}
        ${grow}
        <label class="xd-field xt-filter">${icon('filter',14)}<input placeholder="筛选所有列" aria-label="筛选所有列">${btn('clearFilter','x','','清除筛选')}</label>
        ${sep}${btn('export','download','导出','导出表格')}
      </div>
      <div class="xd-line xt-search" hidden>
        <label class="xd-field">${icon('search',14)}<input placeholder="查找内容" aria-label="查找内容"></label>
        <label class="xd-field"><input placeholder="替换为" aria-label="替换为"></label>
        <span class="xd-muted"></span>${btn('prev','arrow-up','','上一个')}${btn('next','arrow-down','','下一个')}
        ${btn('replace','','替换')}${btn('replaceAll','','全部替换')}${grow}${btn('closeSearch','x','','关闭')}
      </div>
      <div class="xt-valuebar">
        <input class="xt-addr" aria-label="单元格地址" title="输入单元格地址，按 Enter 跳转">${sep}${icon('pencil',14)}
        <textarea rows="1" class="xt-val" aria-label="单元格内容" spellcheck="false"></textarea>
        <span class="xt-type xd-muted"></span>${btn('type','chevron-down','','设置列类型')}
      </div>
      <div class="xt-wrap" tabindex="0" aria-label="表格编辑区">
        <table class="xt-grid"><colgroup></colgroup><thead></thead><tbody></tbody></table>
        <div class="xt-empty" hidden>没有匹配的数据</div>
        <div class="xt-foot">${btn('append','plus','添加行')}</div>
      </div>
      <div class="xd-status"><span class="xt-total"></span><span class="xt-bad-count xd-danger"></span>${grow}
        <span class="xt-count"></span>${btn('freeze','lock','冻结表头','固定或取消固定表头','is-on')}
      </div>`;
    const wrap = q('.xt-wrap'), grid = q('table'), head = q('thead'), body = q('tbody');
    const addr = q('.xt-addr'), val = q('.xt-val'), filter = q('.xt-filter input'), finder = q('.xt-search');
    const [find,replace] = finder.querySelectorAll('input');
    const collator = new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
    let data = doc.data, at = {r:0,c:0}, start = {...at}, visible = [], targetCol = 0;
    let sort = null, pinned = true, editing = null, dragging = false, sizing = null, hits = [], match = 0, bad = [];
    const row = r => data.rows[visible[r]];
    const pos = (r,c) => letter(c) + ((visible[r] ?? r) + 1);
    const cell = (r,c) => body.rows[r]?.cells[c+1];
    const cols = () => data.columns.length;
    const focus = () => wrap.focus({preventScroll:true});
    function normalize() {
      if (!data.columns.length) data.columns.push('字段 1');
      for (const r of data.rows) while (r.length < cols()) r.push('');
      if (data.choices) data.choices = data.columns.map((_,i)=>Array.isArray(data.choices[i]) ? data.choices[i].map(String) : []);
    }
    normalize();
    function props() {
      data.types = data.columns.map((_,i)=>data.types?.[i] || '文本');
      data.choices = data.columns.map((_,i)=>data.choices?.[i] || []);
      data.widths = data.columns.map((_,i)=>data.widths?.[i] || 150);
    }
    const capture = () => JSON.stringify({data,at,start,sort,filter:filter.value});
    const hist = history(action,capture,s => {
      const saved = JSON.parse(s);
      doc.data = data = saved.data;
      at = saved.at; start = saved.start; sort = saved.sort;
      filter.value = saved.filter;
      draw(); focus(); api.changed();
    });
    function change(fn, preserveSort = false) {
      const before = capture();
      const previousCols=cols();
      fn();
      if (!preserveSort && previousCols!==cols()) sort = null;
      normalize();
      hist.push(before);
      draw();
      api.changed();
    }
    const clampPos = p => ({r:clamp(p.r,0,visible.length - 1), c:clamp(p.c,0,cols() - 1)});
    function selection() {
      return [Math.min(start.r,at.r),Math.min(start.c,at.c),Math.max(start.r,at.r),Math.max(start.c,at.c)];
    }
    function select(r,c,extend = false, intoView = true) {
      at = clampPos({r,c});
      if (!extend) start = {...at};
      mark(intoView);
    }
    function mark(intoView = false) {
      const [r1,c1,r2,c2] = selection();
      grid.querySelectorAll('.xt-selected,.xt-current').forEach(el=>el.classList.remove('xt-selected','xt-current'));
      for (let c = c1; c <= c2; c++) head.rows[0]?.cells[c+1]?.classList.add('xt-selected');
      for (let r = r1; r <= r2; r++) {
        body.rows[r]?.cells[0].classList.add('xt-selected');
        for (let c = c1; c <= c2; c++) cell(r,c)?.classList.add('xt-selected');
      }
      const el = cell(at.r,at.c);
      el?.classList.add('xt-current');
      const n = el ? (r2-r1+1)*(c2-c1+1) : 0;
      addr.value = !n ? '' : n === 1 ? pos(at.r,at.c) : pos(r1,c1) + ':' + pos(r2,c2);
      val.value = row(at.r)?.[at.c] ?? '';
      val.disabled = !n;
      q('.xt-type').textContent = data.types?.[at.c] || '文本';
      q('.xt-count').textContent = n > 1 ? '已选 ' + n + ' 个单元格' : n ? '当前单元格  ' + addr.value : '';
      if (el && intoView) {
        const v = wrap.getBoundingClientRect(), p = el.getBoundingClientRect();
        const x = p.left - v.left - 46, y = p.top - v.top - (pinned ? head.offsetHeight : 0);
        if (x < 0) wrap.scrollLeft += x; else if (p.right > v.left + wrap.clientWidth) wrap.scrollLeft += p.right - v.left - wrap.clientWidth;
        if (y < 0) wrap.scrollTop += y; else if (p.bottom > v.top + wrap.clientHeight) wrap.scrollTop += p.bottom - v.top - wrap.clientHeight;
      }
    }
    function draw() {
      const query = filter.value.trim().toLowerCase();
      action('clearFilter').hidden = !filter.value;
      visible = data.rows.map((_,i)=>i).filter(i=>!query || data.rows[i].some(s=>String(s).toLowerCase().includes(query)));
      if(sort)visible.sort((a,b)=>{
        const av=String(data.rows[a][sort.col]??''),bv=String(data.rows[b][sort.col]??'');
        if(!av||!bv)return Number(!av)-Number(!bv);
        const number=/^[+-]?\d+(\.\d+)?$/;
        return sort.dir*(number.test(av)&&number.test(bv)?Number(av)-Number(bv):collator.compare(av,bv));
      });
      at = clampPos(at); start = clampPos(start);
      q('colgroup').innerHTML = '<col style="width:46px">' + data.columns.map((_,i)=>'<col style="width:' + clamp(Number(data.widths?.[i]) || 150,74,650) + 'px">').join('');
      head.innerHTML = '<tr><th class="xt-idx" title="全选"></th>' + data.columns.map((name,i) => {
        const ordered = sort?.col === i;
        const glyph = ordered ? sort.dir === 1 ? 'arrow-up' : 'arrow-down' : 'chevron-down';
        return `<th data-c="${i}" title="${esc(name)} · ${esc(data.types?.[i] || '文本')} · 双击改名" style="top:${pinned ? '0' : 'auto'}">
          <div class="xt-head"><span class="xt-letter">${letter(i)}</span><span class="xt-hname">${esc(name)}</span>
          <button class="${ordered ? 'is-sorted' : ''}" data-column="${i}" title="列操作">${icon(glyph,14)}</button></div>
          <span class="xt-drag" title="拖动调整列宽，双击自动适应"></span></th>`;
      }).join('') + '</tr>';
      bad = [];
      body.innerHTML = visible.map((index,r) => {
        const cells = data.columns.map((name,c)=>{
          const value = String(data.rows[index][c] ?? ''), type = data.types?.[c], choices = data.choices?.[c];
          const invalid = !conforms(value,type,choices);
          if (invalid) bad.push({r,c});
          const title = invalid ? '需要' + type + (type === '枚举' ? '（' + choices.join('、') + '）' : '') + ' · ' + value : value;
          const text = name === '必填' && ['是','否'].includes(value) ? '<span class="xt-chip' + (value === '否' ? ' no' : '') + '">' + value + '</span>' : esc(value);
          const cls = (invalid ? 'xt-bad ' : '') + (name === '字段名' ? 'xt-id' : '');
          return `<td data-r="${r}" data-c="${c}" class="${cls}" title="${esc(title)}">${text}</td>`;
        }).join('');
        return '<tr><td class="xt-idx" data-r="' + r + '">' + (index + 1) + '</td>' + cells + '</tr>';
      }).join('');
      q('.xt-empty').hidden = !!visible.length;
      q('.xt-empty').textContent = query ? '没有匹配的数据' : '暂无数据，点击下方按钮添加行';
      q('.xt-total').textContent = (query ? '筛选结果 ' + visible.length + ' / ' : '') + data.rows.length + ' 行  ×  ' + cols() + ' 列';
      q('.xt-bad-count').innerHTML = bad.length ? btn('bad','error',bad.length + ' 处类型错误','定位到类型不符的单元格') : '';
      mark();
      refreshHits();
    }


    function finish(cancel = false) {
      if (!editing) return;
      const {el,r,c,header} = editing;
      editing = null;
      const next = header ? el.value.trim() : el.value;
      el.remove();
      if (cancel || (header ? data.columns[c] : row(r)?.[c]) === next) return mark();
      if (header && (!next || data.columns.some((s,i)=>i !== c && s === next))) {
        api.toast('列名不能为空或重复'); return mark();
      }
      if (header || row(r)) change(() => {
        if (header) data.columns[c] = next; else row(r)[c] = next;
      },header);
    }
    function edit(header = false, initial) {
      finish();
      const {r,c} = at;
      const target = header ? head.rows[0].cells[c+1] : cell(r,c);
      if (!target) return;
      const el = document.createElement(header ? 'input' : 'textarea');
      el.setAttribute('aria-label',header ? '修改列名' : '编辑 ' + pos(r,c));
      el.spellcheck = false;
      el.value = initial ?? (header ? data.columns[c] : row(r)[c]);
      if (!header) {
        el.rows = Math.min(el.value.split('\n').length,6);
        el.oninput = () => { val.value = el.value; el.rows = Math.min(el.value.split('\n').length,6); };
      }
      editing = {el,r,c,header};
      target.append(el); el.focus({preventScroll:true});
      if (initial === undefined) el.select(); else el.setSelectionRange(initial.length,initial.length);
      el.onblur = () => { if (editing?.el === el) finish(); };
    }
    function commitValue() {
      if (!val.disabled && row(at.r) && val.value !== row(at.r)[at.c]) change(()=>{row(at.r)[at.c] = val.value;});
    }
    function move(dr,dc,extend = false) {
      let r = at.r + dr, c = at.c + dc;
      if (dc && dr === 0 && c >= cols() && r + 1 < visible.length) {c = 0; r++;}
      else if (dc && c < 0 && r > 0) {c = cols()-1; r--;}
      focus(); select(r,c,extend);
    }
    function addRow(index) {
      if(data.rows.length>=2000)return api.toast('演示最多支持 2000 行，当前内容没有改变');
      const target = index > 0 && index < visible.length ? visible[index-1]+1 : visible[index] ?? data.rows.length;
      change(()=>{
        filter.value = '';sort=null;
        data.rows.splice(target,0,Array(cols()).fill(''));
        start = at = {r:target,c:at.c};
      });
      focus(); mark(true);
    }
    function insertCol(c) {
      let i = c + 1;
      while (data.columns.includes('字段 ' + i)) i++;
      props();
      data.columns.splice(c,0,'字段 ' + i);
      data.types.splice(c,0,'文本'); data.choices.splice(c,0,[]); data.widths.splice(c,0,150);
      for (const r of data.rows) r.splice(c,0,'');
    }
    function addColumn(c) {
      if(cols()>=100)return api.toast('演示最多支持 100 列，当前内容没有改变');
      change(()=>{ insertCol(c); start = at = {r:at.r,c}; });
      mark(true); edit(true);
    }
    function selectedRows() {
      const [r1,c1,r2,c2] = selection();
      return visible.slice(r1,r2+1).map(i=>data.rows[i].slice(c1,c2+1));
    }
    function clear() {
      if (!visible.length) return;
      const [r1,c1,r2,c2] = selection();
      change(()=>{for(let r = r1; r <= r2; r++) row(r).fill('',c1,c2+1);});
      focus();
    }
    function paste(text) {
      const vals = parseTSV(text);
      if (!vals.length) return;
      const [r1,c1,r2,c2] = selection();
      const width = vals.reduce((m,v)=>Math.max(m,v.length),0);
      const one = vals.length === 1 && width === 1 && visible.length;
      if(c1+width>100||r1+vals.length>2000)return api.toast('大于演示限制（100 列、2000 行），本次粘贴已取消');
      if (filter.value && !one && r1 + vals.length > visible.length) {
        api.toast('筛选结果中的可用行不足，请清除筛选后再粘贴'); return;
      }
      change(()=>{
        if (one) {
          for (let r = r1; r <= r2; ++r) row(r).fill(vals[0][0],c1,c2+1);
          return;
        }
        while (cols() < c1 + width) insertCol(cols());
        vals.forEach((values,i)=>{
          if (!row(r1+i)) visible.push(data.rows.push(Array(cols()).fill('')) - 1);
          values.forEach((v,j)=>{ row(r1+i)[c1+j] = v; });
        });
        start = {r:r1,c:c1}; at = {r:r1+vals.length-1,c:c1+width-1};
      });
    }
    function setWidth(c,width) {
      change(()=>{props(); data.widths[c] = Math.round(clamp(width,74,650));},true);
    }
    function sortRows(c,dir) {
      const saved = row(at.r);
      change(()=>{
        sort = dir ? {col:c,dir} : null;
        if (saved) start = at = {r:0,c};
      },true);
      focus();
      if (saved) select(visible.indexOf(data.rows.indexOf(saved)),c);
    }
    function refreshHits() {
      body.querySelectorAll('.xt-found').forEach(el=>el.classList.remove('xt-found'));
      hits = []; match = 0;
      if (!finder.hidden && find.value) {
        for (let r = 0; r < visible.length; r++) for (let c = 0; c < cols(); c++) {
          if (String(row(r)[c]).includes(find.value)) {
            cell(r,c).classList.add('xt-found');
            hits.push({r,c});
          }
        }
        const i = hits.findIndex(p=>p.r > at.r || p.r === at.r && p.c >= at.c);
        match = Math.max(i,0);
      }
      countHits();
    }
    function countHits() {
      q('.xt-search .xd-muted').textContent = (hits.length ? match+1 : 0) + ' / ' + hits.length;
      for (const k of ['prev','next','replace','replaceAll']) action(k).disabled = !hits.length;
    }
    function jump(step) {
      if (!hits.length) return;
      match = (match + step + hits.length) % hits.length;
      select(hits[match].r,hits[match].c);
      countHits();
    }
    const sortItems = () => btn('asc','arrow-up','升序排列') + btn('desc','arrow-down','降序排列')+btn('original','list','恢复原始顺序');
    function showColumn(anchor,c) {
      targetCol = c;
      menu(anchor,btn('renameCol','pencil','重命名列') + btn('type','type','列类型  ·  ' + esc(data.types?.[c] || '文本'),'设置列类型') +
        '<hr>' + sortItems() + '<hr>' + btn('beforeCol','arrow-left','在左侧插入列') + btn('afterCol','arrow-right','在右侧插入列') +
        btn('removeCol','trash','删除选中列','删除选中列','xd-danger'));
    }
    function setType(i,anchor) {
      const c = targetCol;
      function apply(choices = []) {
        change(()=>{props(); data.types[c] = typeNames[i]; data.choices[c] = choices;},true);
        hide(); focus();
      }
      if (typeNames[i] !== '枚举') return apply();
      const el = menu(anchor,'<form class="xt-form"><strong>枚举选项</strong><label class="xd-field"><input autofocus placeholder="使用逗号分隔多个选项"></label><button>应用</button></form>');
      const field = el.querySelector('input');
      field.value = data.choices?.[c]?.join('，') || '';
      field.focus();
      el.querySelector('form').onsubmit = e=>{
        e.preventDefault();
        const options = [...new Set(field.value.split(/[，,]/).map(s=>s.trim()).filter(Boolean))];
        if (!options.length) return api.toast('请至少填写一个选项');
        apply(options);
      };
    }
    function command(key, anchor = action(key)) {
      const [r1,c1,r2,c2] = selection();
      const fromMenu = !!anchor?.closest('.xd-menu');
      if (!fromMenu) targetCol = at.c;
      hide();
      switch (key) {
        case 'undo': case 'redo': hist[key](); break;
        case 'addRow': addRow(r2 + 1); break;
        case 'beforeRow': addRow(r1); break;
        case 'append': addRow(visible.length); break;
        case 'addCol': case 'afterCol': addColumn(c2 + 1); break;
        case 'beforeCol': addColumn(c1); break;
        case 'delete':
          menu(anchor,btn('removeRow','trash','删除选中行') + btn('removeCol','trash','删除选中列') + '<hr>' + btn('clear','x','清空内容')); break;
        case 'removeRow':
          if (!visible.length) return;
          change(()=>{
            const indexes = new Set(visible.slice(r1,r2+1));
            data.rows = data.rows.filter((_,i)=>!indexes.has(i)); start = at = {r:r1,c:c1};
          }); focus(); break;
        case 'removeCol':
          if (c2 - c1 + 1 >= cols()) return api.toast('表格至少需要一列');
          change(()=>{
            props();
            [data.columns,data.widths,data.types,data.choices,...data.rows].forEach(a=>a.splice(c1,c2-c1+1));
            start = at = {r:r1,c:c1};
          }); focus(); break;
        case 'renameCol': edit(true); break;
        case 'type': {
          const type = data.types?.[targetCol] || '文本';
          menu(fromMenu ? head.rows[0].cells[targetCol+1] : anchor,typeNames.map((s,i)=>btn('kind'+i,s === type ? 'check' : '',s)).join(''));
          break;
        }
        case 'bad': {
          const p = bad.find(p=>p.r > at.r || p.r === at.r && p.c > at.c) || bad[0];
          if (p) { select(p.r,p.c); focus(); api.toast(cell(p.r,p.c).title); }
          break;
        }
        case 'sort': menu(anchor,sortItems()); break;
        case 'asc': case 'desc': case 'original': sortRows(targetCol,key === 'asc' ? 1 : key === 'desc' ? -1 : 0); break;
        case 'fill': {
          if (!visible.length || r1 === r2 && r1 === 0) return api.toast('选择多行可将首行内容向下填充');
          const src = r1 === r2 ? r1 - 1 : r1;
          change(()=>{ for (let r = src+1; r <= r2; r++) for (let c = c1; c <= c2; c++) row(r)[c] = row(src)[c]; });
          focus(); break;
        }
        case 'freeze':
          pinned = !pinned; action(key).classList.toggle('is-on',pinned);
          action(key).innerHTML = icon(pinned ? 'lock' : 'unlock',14) + '冻结表头';
          draw(); break;
        case 'clear': clear(); break;
        case 'clearFilter': filter.value = ''; draw(); focus(); break;
        case 'find': finder.hidden = false; find.focus(); find.select(); refreshHits(); break;
        case 'closeSearch': finder.hidden = true; refreshHits(); focus(); break;
        case 'prev': case 'next': jump(key === 'prev' ? -1 : 1); break;
        case 'replace': case 'replaceAll': {
          if (!hits.length) return;
          const targets = key === 'replace' ? [hits[match]] : hits;
          change(()=>{
            for (const p of targets) row(p.r)[p.c] = String(row(p.r)[p.c]).split(find.value).join(replace.value);
          });
          jump(0); break;
        }
        case 'export': api.exportFile(); break;
        case 'copy': copyText(root,api,stringTSV(selectedRows()),'选区已复制'); break;
        case 'paste':
          focus();
          if (navigator.clipboard?.readText) navigator.clipboard.readText().then(paste).catch(()=>api.toast('请使用 Ctrl+V 粘贴'));
          else api.toast('请使用 Ctrl+V 粘贴');
          break;
        default: if (key.startsWith('kind')) setType(Number(key.slice(4)), head.rows[0].cells[targetCol+1]);
      }
    }
    on(root,'click',e=>{
      const target = e.target.closest('[data-act]');
      if (target) return command(target.dataset.act,target);
      const arrow = e.target.closest('[data-column]');
      if (arrow) {
        const c = Number(arrow.dataset.column);
        select(at.r,c);
        showColumn(arrow,c);
      }
    });
    on(grid,'pointerdown',e=>{
      if (e.button !== 0 || e.target.closest('button,input,textarea')) return;
      const target = e.target.closest('td,th');
      if (!target) return;
      const {r,c} = target.dataset;
      if (e.target.closest('.xt-drag')) {
        e.preventDefault();
        sizing = {x:e.clientX,c:+c,width:target.offsetWidth};
        grid.setPointerCapture(e.pointerId);
        return;
      }
      e.preventDefault();
      finish(); focus();
      if (r === undefined || c === undefined) {
        start = {r:r === undefined ? 0 : +r,c:c === undefined ? 0 : +c};
        select(r === undefined ? visible.length-1 : +r, c === undefined ? cols()-1 : +c,true,false);
      } else {
        select(+r,+c,e.shiftKey,false);
        dragging = true;
      }
    });
    on(grid,'pointermove',e=>{
      if (sizing) {
        grid.querySelector('colgroup').children[sizing.c+1].style.width = clamp(sizing.width + e.clientX - sizing.x,74,650) + 'px';
      } else if (dragging && e.buttons === 1) {
        const t = e.target.closest('td[data-c]');
        if (t && (at.r !== +t.dataset.r || at.c !== +t.dataset.c)) select(+t.dataset.r,+t.dataset.c,true,false);
      }
    });
    on(document,'pointerup',e=>{
      dragging = false;
      if (!host.offsetWidth || !sizing) return;
      const {c,width,x} = sizing;
      sizing = null;
      if (x !== e.clientX) setWidth(c,width + e.clientX - x);
    });
    on(grid,'dblclick',e=>{
      if (e.target.closest('button,input,textarea')) return;
      const t = e.target.closest('[data-c]');
      if (!t) return;
      const c = +t.dataset.c;
      if (e.target.closest('.xt-drag')) {
        const size = s => Array.from(String(s)).reduce((n,ch)=>n + (ch.codePointAt(0)>255 ? 14 : 8),0);
        return setWidth(c, data.rows.reduce((w,r)=>Math.max(w,size(r[c])+32),size(data.columns[c])+70));
      }
      select(Number(t.dataset.r ?? 0),c,false,false);
      edit(t.tagName === 'TH');
    });
    on(grid,'contextmenu',e=>{
      if (e.target.closest('input,textarea')) return;
      const t = e.target.closest('td,th');
      if (!t) return;
      e.preventDefault(); finish(); focus();
      const r = Number(t.dataset.r ?? 0), c = Number(t.dataset.c ?? 0);
      const [r1,c1,r2,c2] = selection();
      if (r < r1 || r > r2 || c < c1 || c > c2) select(r,c,false,false);
      targetCol = c;
      if (t.tagName === 'TH') return showColumn(e,c);
      menu(e,btn('copy','copy','复制') + btn('paste','list','粘贴') + btn('clear','x','清空内容') + '<hr>' +
        btn('beforeRow','arrow-up','在上方插入行') + btn('addRow','arrow-down','在下方插入行') +
        btn('beforeCol','arrow-left','在左侧插入列') + btn('afterCol','arrow-right','在右侧插入列') + '<hr>' +
        btn('removeRow','trash','删除选中行') + btn('removeCol','trash','删除选中列'));
    });
    for (const name of ['copy','cut','paste']) on(wrap,name,e=>{
      if (editing || !e.clipboardData || e.target !== wrap) return;
      e.preventDefault();
      if (name === 'paste') paste(e.clipboardData.getData('text/plain'));
      else { e.clipboardData.setData('text/plain',stringTSV(selectedRows())); if (name === 'cut') clear(); }
    });
    on(filter,'input',()=>{start = at = {r:0,c:0}; wrap.scrollTop = 0; draw();});
    on(find,'input',()=>{refreshHits(); jump(0);});
    on(addr,'focus',()=>addr.select());
    on(addr,'keydown',e=>{
      if (e.key === 'Escape') {mark(); focus();}
      if (e.key !== 'Enter') return;
      const result = /^([A-Z]+)(\d+)$/.exec(addr.value.trim().toUpperCase());
      const c = result ? [...result[1]].reduce((n,s)=>n*26 + s.charCodeAt(0)-64,0)-1 : -1;
      const r = result ? visible.indexOf(Number(result[2])-1) : -1;
      if (c >= 0 && c < cols() && r >= 0) {select(r,c); focus();}
      else {api.toast('请输入可见的单元格地址，如 A1'); mark();}
    });
    on(val,'blur',commitValue);
    on(document,'keydown',e=>{
      if (!host.offsetWidth || e.isComposing || (!e.ctrlKey && !e.metaKey)) return;
      if (e.key.toLowerCase() === 's') {
        if (editing) { finish(); focus(); }
        else if (document.activeElement === val) {commitValue(); focus();}
      }
      if (e.target === document.body && ['f','h'].includes(e.key.toLowerCase())) {
        e.preventDefault(); command('find');
      }
    },{capture:true});
    on(val,'keydown',e=>{
      if (e.isComposing) return;
      if (e.key === 'Escape') {mark(); focus();}
      if (e.key === 'Enter' && !e.altKey) {e.preventDefault(); commitValue(); move(e.shiftKey ? -1 : 1,0);}
    });
    on(root,'keydown',e=>{
      if (!host.offsetWidth) return;
      if (e.isComposing || e.keyCode === 229) {
        if (e.target === wrap && !editing) edit(false,'');
        return;
      }
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const stop = ()=>{e.preventDefault();e.stopPropagation();};
      if (mod && ['f','h'].includes(k)) { stop(); finish(); return command('find'); }
      if (editing) {
        if (k === 'escape') {stop(); finish(true); focus();}
        if ((k === 'enter' && !e.altKey) || k === 'tab') {
          stop();
          const header = editing.header;
          finish(); focus();
          if (!header) move(k === 'enter' ? e.shiftKey ? -1 : 1 : 0,k === 'tab' ? e.shiftKey ? -1 : 1 : 0);
        }
        return;
      }
      if (finder.contains(e.target) && k === 'enter') {stop();return command(e.target === replace ? 'replace' : e.shiftKey ? 'prev' : 'next');}
      if (k === 'escape') {
        if (!finder.hidden) return command('closeSearch');
        if (e.target === filter) return command('clearFilter');
      }
      if (e.target.closest('input,textarea')) return;
      if (mod && ['z','y'].includes(k)) {stop();return command(k === 'y' || e.shiftKey ? 'redo' : 'undo');}
      if (e.target !== wrap) return;
      if (mod && k === 'a') {stop(); start = {r:0,c:0}; return select(visible.length-1,cols()-1,true,false);}
      if (mod && k === 'd') {stop(); return command('fill');}
      if (k === 'f2') {stop();return edit();}
      if (k === 'backspace' || k === 'delete') {stop();return clear();}
      if (k === 'tab' || k === 'enter') {
        stop(); const n = e.shiftKey ? -1 : 1;
        return move(k === 'enter' ? n : 0,k === 'tab' ? n : 0);
      }
      if (k.startsWith('arrow')) {
        stop();
        const d = mod ? Math.max(cols(),visible.length) : 1;
        return select(at.r + (k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0),at.c + (k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0),e.shiftKey);
      }
      if (!mod && !e.altKey && e.key.length === 1) {stop();edit(false,e.key);}
    });
    draw();
    return {dispose,saved:hist.stop,undo:hist.undo,redo:hist.redo,command,viewData:()=>({columns:data.columns,rows:visible.map(i=>data.rows[i])})};
  }
  XB.table = {seed:tableSeed,blank:blankTable,mount:mountTable};
})();

