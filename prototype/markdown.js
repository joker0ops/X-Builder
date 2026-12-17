(() => {
  'use strict';
  const XB = window.XB || (window.XB = {});
  const seed = () => [
    '# 订单业务说明',
    '',
    '本文约定从买家提交订单到交易完成的处理规则，供产品、研发和测试人员核对订单状态与库存变化。',
    '',
    '> **联调提示**　请先在测试环境创建一笔订单，记录订单号，再按下表核对每一步的状态。',
    '',
    '## 下单流程',
    '',
    '1. **确认订单**　核对商品规格、购买数量和收货地址。',
    '2. **提交订单**　系统校验价格与可用库存，生成订单号并锁定库存。',
    '3. **完成支付**　收到支付成功通知后，系统扣减库存并通知仓库发货。',
    '',
    '## 状态流转',
    '',
    '| 订单状态 | 触发条件 | 后续操作 |',
    '| --- | --- | --- |',
    '| 待支付 | 订单创建成功 | 付款或取消订单 |',
    '| 待发货 | 支付成功 | 仓库备货并发货 |',
    '| 待收货 | 物流单号已回填 | 买家确认收货 |',
    '| 已完成 | 买家确认收货 | 查看订单详情 |',
    '',
    '## 异常处理',
    '',
    '- **支付超时**　订单创建 30 分钟后仍未付款，系统关闭订单并释放库存。',
    '- **重复通知**　按支付流水号去重，同一笔支付只扣减一次库存。',
    '',
    '## 验收清单',
    '',
    '- [x] 订单金额与结算页一致',
    '- [ ] 取消订单后可用库存恢复',
    '- [ ] 重复支付通知不会产生多笔出库记录'
  ].join('\n');

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const raster = /^data:image\/(?:png|gif|jpe?g|webp);base64,[A-Za-z0-9+/]+=*$/i;
  const imageHTML = (url, alt, raw) => raster.test(url)
    ? `<img src="${esc(url)}" alt="${esc(alt)}" draggable="false">`
    : `<span class="xm-local" contenteditable="false" data-original="${esc(raw)}" title="离线模式未加载此图片">图片 · ${esc(alt || '未加载')}</span>`;
  const linkHTML = (url, text) => `<a data-url="${esc(url)}" title="${esc(url)}">${text}</a>`;
  // Only markup generated here may enter the preview. Never assign source HTML to the DOM.
  const token = /\\([\\*_[\]~|`<>#+-])|(!?)\[([^\]\n]*)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)\)|(`+)([^\n]*?)\5|(\*\*\*|___|\*\*|__|~~|\*|_)(?=\S)([^\n]*?\S)\7|<u>([^\n]*?)<\/u>|<br\s*\/?>|\n/gi;
  function inline(line, depth = 0) {
    if (depth > 6) return esc(line);
    let pos = 0, html = '';
    for (const m of line.matchAll(token)) {
      html += esc(line.slice(pos, m.index));
      const [raw, slash, bang, label, url, tick, code, mark, body, under] = m;
      if (slash) html += esc(slash);
      else if (bang) html += imageHTML(url, label, raw);
      else if (url) html += linkHTML(url, inline(label, depth+1));
      else if (tick) html += '<code>'+esc(code.replace(/^ (.*) $/,'$1'))+'</code>';
      else if (mark) {
        const inner = inline(body, depth+1);
        const tag = mark === '~~' ? 's' : mark.length === 1 ? 'em' : 'strong';
        html += '<'+tag+'>'+(mark.length === 3 ? '<em>'+inner+'</em>' : inner)+'</'+tag+'>';
      } else if (under !== undefined) html += '<u>'+inline(under, depth+1)+'</u>';
      else html += '<br>';
      pos = m.index + raw.length;
    }
    return html + esc(line.slice(pos));
  }

  const heading = /^ {0,3}(#{1,6})(?:\s+|$)(.*)$/;
  const divider = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
  const fence = /^ {0,3}(`{3,}|~{3,})\s*(.*)$/;
  const bullet = /^ {0,3}([-+*]|\d+[.)])\s+(.*)$/;
  const quote = /^ {0,3}> ?/;
  const rawStart = /^(?: {4}|\t| {0,3}(?:\$\$|:::|<!--|<\/?[a-z][\w-]*(?:\s|>|\/>)|\[[^\]]+\]: ))/i;
  const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(s => s.trim());
  const isTable = (a,b) => a.includes('|') && b?.includes('|') && cells(b).every(s => /^:?-{3,}:?$/.test(s));
  const taskBox = checked => `<span contenteditable="false" role="checkbox" aria-checked="${checked}" class="xm-task" aria-label="切换完成状态"></span>`;
  const preHTML = (text,lang='',raw=false) => `<pre data-lang="${esc(lang)}" data-label="${esc(raw ? '原始文本' : /^mermaid\b/i.test(lang) ? 'Mermaid · 源码，在分栏或阅读模式预览' : lang || '代码')}"${raw?' data-raw="1"':''}><code>${esc(text) || '<br>'}</code></pre>`;

  // The preview accepts a small, bounded grammar. Node names never become DOM IDs,
  // attributes, styles or active HTML. Unsupported input remains ordinary code.
  function parseFlow(raw) {
    if (raw.length>2048) return '此代码块超过 2,048 字符的预览上限';
    const lines=raw.trim().split(/\r?\n/);
    const start=lines.shift().match(fence);
    const last=lines.pop()?.trim();
    if (!start || !/^mermaid$/i.test(start[2].trim()) || !last || last.length<start[1].length ||
        ![...last].every(c=>c===start[1][0])) return '请检查 Mermaid 声明和结束围栏';
    if (lines.length>40) return '此代码块超过 40 行的预览上限';
    const dir=lines.shift()?.trim().match(/^flowchart[ \t]+(LR|TD)$/)?.[1];
    if (!dir) return '仅预览以 flowchart LR 或 flowchart TD 开头的流程图';
    const nodes=new Map(), edges=[];
    function node(text) {
      const m=text.trim().match(/^([a-zA-Z0-9_]{1,24})(?:\[([^\[\]{}|<>\x00-\x1F]{1,24})\]|\{([^\[\]{}|<>\x00-\x1F]{1,24})\})?$/);
      if (!m) return;
      const id=m[1], title=(m[2]??m[3])?.trim(), diamond=!!m[3];
      if (!nodes.has(id)) nodes.set(id,{id,depth:0,parents:0,children:[]});
      const item=nodes.get(id);
      if (title!==undefined) {
        if (!title || item.title && (item.title!==title || item.diamond!==diamond)) return;
        item.title=title;
        item.diamond=diamond;
      }
      return item;
    }
    for (const [i,line] of lines.entries()) {
      if (!line.trim()) continue;
      const pair=line.split('-->');
      if (pair.length!==2) return '第 '+(i+2)+' 行需要一条 A --> B 形式的连线';
      const target=pair[1].trim(), tag=target.match(/^\|(是|否)\|/);
      const a=node(pair[0]), b=node(target.slice(tag?.[0].length || 0));
      if (!a || !b) return '第 '+(i+2)+' 行超出支持范围，请使用 A[步骤]、B{判断} 和 |是| 或 |否|';
      if (nodes.size>8) return '仅预览 2–8 个节点的流程图';
      if (a.children.includes(b)) return '暂不预览起点和终点均相同的重复连线';
      a.children.push(b);
      b.parents++;
      edges.push({a,b,tag:tag?.[1]});
    }
    if (nodes.size<2) return '请用箭头连接至少两个节点';
    const queue=[...nodes.values()].filter(n=>!n.parents), layers=[];
    for (const n of queue) {
      (layers[n.depth]??=[]).push(n);
      for (const child of n.children) {
        child.depth=Math.max(child.depth,n.depth+1);
        if (!--child.parents) queue.push(child);
      }
    }
    if (queue.length!==nodes.size) return '流程包含回路，暂不支持预览';
    return {horizontal:dir==='LR',layers,edges};
  }

  function drawFlow({horizontal,layers,edges}) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    function draw(type,attrs,text) {
      const el=document.createElementNS(svg.namespaceURI,type);
      for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
      if (text!==undefined) el.textContent=text;
      svg.append(el);
    }
    const point=(u,v)=>horizontal?[u,v]:[v,u];
    const gap=horizontal?25:32, pad=20;
    let length=pad, cross=0;
    // Work in the direction of flow and across it. Only the final coordinates
    // are transposed for TD, keeping text horizontal and shapes undistorted.
    for (const layer of layers) {
      layer.extent=0;
      layer.span=-gap;
      for (const n of layer) {
        n.lines=[''];
        let width=0, max=0;
        for (const ch of n.title || n.id) {
          const size=/[^\x20-\x7e]/.test(ch)?15:/[A-ZMW]/.test(ch)?11:8;
          if (width+size>94) { n.lines.push(''); width=0; }
          n.lines[n.lines.length-1]+=ch;
          width+=size;
          max=Math.max(width,max);
        }
        n.w=n.diamond?Math.max(122,max*1.5+26):Math.max(92,max+28);
        n.h=n.diamond?44+n.lines.length*36:24+n.lines.length*18;
        [n.along,n.across]=point(n.w,n.h);
        layer.extent=Math.max(layer.extent,n.along);
        layer.span+=n.across+gap;
      }
      layer.start=length;
      layer.end=length+layer.extent;
      layer.space=edges.some(e=>e.a.depth===layers.indexOf(layer) && e.tag)?72:48;
      length=layer.end+layer.space;
      cross=Math.max(cross,layer.span);
    }
    const bypass=edges.filter(e=>e.b.depth>e.a.depth+1);
    const inset=pad+bypass.length*21;
    const [width,height]=point(layers.at(-1).end+pad,cross+inset+pad);
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.setAttribute('role','img');
    svg.setAttribute('aria-label','Mermaid 流程图');
    svg.style.width=width+'px';
    svg.style.minWidth=Math.ceil(width*.82)+'px';
    for (const layer of layers) {
      let offset=inset+(cross-layer.span)/2;
      for (const n of layer) {
        n.u=layer.start+layer.extent/2;
        n.v=offset+n.across/2;
        offset+=n.across+gap;
      }
    }
    const tags=[];
    for (const edge of edges) {
      const {a,b,tag}=edge, from=layers[a.depth], to=layers[b.depth];
      const start=a.u+a.along/2, end=b.u-b.along/2;
      const mid=from.end+from.space*.43;
      const path=[point(start,a.v)];
      if (b.depth>a.depth+1) {
        const rail=pad+bypass.indexOf(edge)*21;
        const entry=to.start-20;
        path.push(point(mid,a.v),point(mid,rail),point(entry,rail),point(entry,b.v));
        if (tag) tags.push({tag,pos:point((mid+entry)/2,rail)});
      } else {
        if (a.v!==b.v) path.push(point(mid,a.v),point(mid,b.v));
        if (tag) tags.push({tag,pos:point((mid+end-6)/2,b.v)});
      }
      path.push(point(end-6,b.v));
      const color='#778ba8';
      draw('polyline',{points:path.join(' '),stroke:color,fill:'none','stroke-width':1.65,'stroke-linejoin':'round'});
      draw('polygon',{points:[point(end,b.v),point(end-8,b.v-4),point(end-8,b.v+4)].join(' '),fill:color});
    }
    for (const {tag,pos:[x,y]} of tags) {
      draw('rect',{x:x-10,y:y-10,width:20,height:20,fill:'#fff',rx:6});
      draw('text',{x,y:y+4,'text-anchor':'middle','font-size':12,fill:'#52647d'},tag);
    }
    for (const n of layers.flat()) {
      const [x,y]=point(n.u,n.v), w=n.w/2,h=n.h/2;
      if (n.diamond) {
        draw('polygon',{points:[[x-w,y],[x,y-h],[x+w,y],[x,y+h]].join(' '),fill:'#fff7e8',stroke:'#d8a24c','stroke-width':1.45,'stroke-linejoin':'round'});
      } else {
        draw('rect',{x:x-w,y:y-h,width:n.w,height:n.h,rx:8,fill:n.depth?'#f7faff':'#eaf0ff',stroke:n.depth?'#92aee8':'#567eec','stroke-width':1.4});
      }
      n.lines.forEach((line,i)=>draw('text',{x,y:y+5+(i-(n.lines.length-1)/2)*18,'text-anchor':'middle','font-size':14,'font-weight':500,fill:n.diamond?'#815411':'#274268'},line));
    }
    return svg;
  }
  function tableHTML(rows, format) {
    function row(line, tag) {
      const values = cells(line);
      return '<tr>'+format.map((s,i) => {
        const align = !s.endsWith(':') ? 'left' : s.startsWith(':') ? 'center' : 'right';
        return `<${tag} style="text-align:${align}">${inline(values[i] || '') || '<br>'}</${tag}>`;
      }).join('')+'</tr>';
    }
    return '<table><thead>'+row(rows[0],'th')+'</thead><tbody>'+rows.slice(2).map(s=>row(s,'td')).join('')+'</tbody></table>';
  }

  // Offsets and untouched blocks retain the writer's whitespace, delimiters and line endings.
  function parse(source) {
    const lines = source.split(/\r?\n/);
    const offsets = [];
    let cursor = 0;
    for (const line of lines) {
      offsets.push(cursor);
      cursor += line.length;
      cursor += source[cursor] === '\r' ? 2 : 1;
    }
    const parts = [];
    let i = 0, prev = 0;
    const more = () => i < lines.length && !!lines[i].trim();
    while (i < lines.length) {
      if (!more()) { i++; continue; }
      const first = i, line = lines[i++], start = offsets[first];
      let html, m;
      if ((m = line.match(fence))) {
        const endFence = new RegExp('^ {0,3}'+m[1][0]+'{'+m[1].length+',}\\s*$');
        while (i < lines.length && !endFence.test(lines[i])) i++;
        html = preHTML(lines.slice(first+1,i).join('\n'), m[2]);
        if (i < lines.length) i++;
      } else if (first === 0 && line === '---' && lines.indexOf('---',1)>0) {
        i = lines.indexOf('---',1)+1;
        html = preHTML(lines.slice(first,i).join('\n'),'',true);
      } else if ((m = line.match(heading))) {
        const tag = 'h'+m[1].length;
        html = '<'+tag+'>'+(inline(m[2].replace(/\s+#+\s*$/, '')) || '<br>')+'</'+tag+'>';
      } else if (divider.test(line)) html = '<hr>';
      else if (quote.test(line)) {
        while (more() && quote.test(lines[i])) i++;
        html = '<blockquote>'+inline(lines.slice(first,i).map(s=>s.replace(quote,'')).join('\n'))+'</blockquote>';
      } else if ((m = line.match(bullet))) {
        const ordered = /^\d/.test(m[1]), tag = ordered ? 'ol' : 'ul';
        let items = '', nested = false;
        i = first;
        while (more()) {
          const item = lines[i].match(bullet);
          if (!item || /^\d/.test(item[1]) !== ordered) {
            if (!/^\s+/.test(lines[i])) break;
            nested = true;
          } else {
            if (/^\s/.test(lines[i]) !== /^\s/.test(line)) nested = true;
            const task = item[2].match(/^\[([xX ])\]\s+(.*)$/);
            items += task ? '<li class="xm-todo">'+taskBox(task[1]!==' ')+inline(task[2])+'</li>' : '<li>'+(inline(item[2]) || '<br>')+'</li>';
          }
          i++;
        }
        html = nested ? preHTML(lines.slice(first,i).join('\n'),'',true) :
          '<'+tag+(ordered?' start="'+parseInt(m[1],10)+'"':'')+'>'+items+'</'+tag+'>';
      } else if (isTable(line,lines[i])) {
        const format = cells(lines[i++]);
        while (more() && lines[i].includes('|')) i++;
        const rows = lines.slice(first,i);
        html = rows.some(r=>cells(r).length>format.length) ? preHTML(rows.join('\n'),'',true) : tableHTML(rows, format);
      } else if (rawStart.test(line) && !/^<(?:u>|br\s*\/?>)/i.test(line)) {
        while (more()) i++;
        html = preHTML(lines.slice(first,i).join('\n'),'',true);
      } else {
        while (more() && ![fence,heading,bullet,quote,divider,rawStart].some(re=>re.test(lines[i])) && !isTable(lines[i],lines[i+1])) i++;
        html = '<p>'+inline(lines.slice(first,i).join('\n'))+'</p>';
      }
      const end = offsets[i-1]+lines[i-1].length;
      parts.push({html, start, raw:source.slice(start,end), gap:source.slice(prev,start)});
      prev = end;
    }
    return {parts,tail:source.slice(prev)};
  }

  function literal(s) { return s.replace(/\u200b/g,'').replace(/\xa0/g,' ').replace(/([\\*~`[\]<>_])/g,'\\$1'); }
  function codeTicks(text,min) {
    let len = min;
    for (const run of text.matchAll(/`+/g)) len = Math.max(len, run[0].length+1);
    return '`'.repeat(len);
  }
  function serialize(node) {
    if (node.nodeType === 3) return literal(node.data);
    if (node.nodeType !== 1) return '';
    const tag = node.tagName, data = node.dataset;
    if (data.original) return data.original;
    if (node.matches('.xm-task')) return node.getAttribute('aria-checked')==='true' ? '[x] ' : '[ ] ';
    if (tag === 'BR') return '\n';
    if (tag === 'HR') return '---';
    if (tag === 'PRE') {
      const text = node.innerText.replace(/\r\n/g,'\n').replace(/\u200b/g,'');
      if (data.raw) return text;
      const ticks = codeTicks(text,3);
      return ticks+(data.lang || '')+'\n'+text+'\n'+ticks;
    }
    if (tag === 'CODE') {
      const text = node.textContent, ticks = codeTicks(text,1);
      return ticks+(/^`|`$/.test(text)?' '+text+' ':text)+ticks;
    }
    if (tag === 'IMG') return '!['+node.alt.replace(/[\]\n]/g,'')+']('+node.getAttribute('src')+')';
    if (tag === 'TABLE') {
      const rows = [...node.rows].map(row => '| '+[...row.cells].map(c=>serialize(c).trim().replace(/\n/g,'<br>').replace(/\|/g,'\\|')).join(' | ')+' |');
      if (!rows.length) return '';
      const aligns = [...node.rows[0].cells].map(c=>({center:':---:',right:'---:'}[c.style.textAlign] || '---'));
      rows.splice(1,0,'| '+aligns.join(' | ')+' |');
      return rows.join('\n');
    }
    if (tag === 'OL' || tag === 'UL') {
      return [...node.children].map((li,i)=>(tag==='OL'?(i+node.start)+'. ':'- ')+serialize(li).replace(/\n/g,'\n  ')).join('\n');
    }
    let s = [...node.childNodes].map(n=>serialize(n)).join('');
    if (tag==='A') return '['+s+']('+(data.url || '')+')';
    if (/^H[1-6]$/.test(tag)) return '#'.repeat(+tag[1])+' '+s.trimEnd();
    if (tag==='BLOCKQUOTE') return s.trimEnd().split('\n').map(t=>'> '+t).join('\n');
    if (tag==='P' || tag==='DIV') return s.trimEnd().replace(/^(#{1,6}\s|[-+]\s|---$)/,'\\$1')+'\n';
    if (!s.trim()) return s;
    const marks = {STRONG:'**',B:'**',I:'*',EM:'*',S:'~~',STRIKE:'~~',DEL:'~~'};
    if (marks[tag]) return s.replace(/^(\s*)([\s\S]*?)(\s*)$/,(_,a,b,c)=>a+marks[tag]+b+marks[tag]+c);
    if (tag==='U') return '<u>'+s+'</u>';
    return s;
  }
  const style = `
.xb-md{display:flex;flex-direction:column;position:relative;height:100%;width:100%;min-width:0;min-height:0;color:#202b3d;background:#fff;overflow:hidden;font:14px/1.5 "Inter","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;container-type:inline-size;--xm-line:#e6eaf1;--xm-blue:#315fea}
.xb-md [hidden]{display:none!important}
.xb-md button{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;background:none;border-radius:6px;color:inherit;font:inherit;white-space:nowrap;padding:0;cursor:pointer}
.xb-md button:hover:not(:disabled){color:#202b3d;background:#f0f3f8}
.xb-md button.on:not(:disabled){background:#eaf0ff;color:var(--xm-blue)}
.xb-md button:disabled{opacity:.35;cursor:default}
.xb-md button:focus-visible{outline:2px solid #a5b9f9;outline-offset:-2px}
.xb-md svg{flex:none;vertical-align:middle}
.xb-md .xm-top{display:flex;align-items:center;justify-content:space-between;padding:0 15px;height:51px;gap:14px;border-bottom:1px solid var(--xm-line);flex:none;color:#455164}
.xb-md .xm-fmt{display:flex;align-items:center;gap:3px;min-width:0;overflow:auto;scrollbar-width:thin;scrollbar-color:#d5dbe6 transparent}
.xb-md .xm-fmt button{height:31px;min-width:31px;font-size:13px;flex:none}
.xb-md .xm-fmt .xm-format{min-width:84px;padding:0 8px;justify-content:space-between}
.xb-md .xm-line{height:17px;width:1px;flex:none;background:#e2e6ee;margin:0 5px}
.xb-md .xm-modes{display:flex;align-items:center;background:#f2f4f8;border-radius:7px;padding:3px;gap:1px}
.xb-md .xm-modes button{font-size:12px;font-weight:500;color:#5d6a7c;padding:0 11px;min-height:26px;border-radius:5px}
.xb-md .xm-modes button.on:not(:disabled){background:white;color:var(--xm-blue);box-shadow:0 1px 3px #15243e1c}
.xb-md .xm-main{display:flex;flex:1;min-height:0;position:relative}
.xb-md .xm-side{width:198px;padding:20px 13px;flex:none;border-right:1px solid var(--xm-line);overflow:auto;scrollbar-width:thin;background:#fcfdff}
.xb-md .xm-side h4{display:flex;align-items:center;justify-content:space-between;color:#7a8698;margin:0 8px 8px;font-weight:500;font-size:12px;line-height:20px;letter-spacing:.04em}
.xb-md .xm-side h4 small{font-size:11px;font-weight:400;color:#8490a4}
.xb-md .xm-side button{width:100%;height:32px;padding:0 9px;justify-content:flex-start;gap:9px;font-size:13px;color:#465367}
.xb-md .xm-outline button span{text-overflow:ellipsis;overflow:hidden}
.xb-md .xm-outline button.on{font-weight:600}
.xb-md .xm-outline button.xm-sub{font-size:12.5px;color:#617087}
.xb-md .xm-outline button.xm-sub:before{content:"";height:4px;width:4px;border-radius:50%;background:#c4cdda;flex:none}
.xb-md .xm-outline button.xm-sub.on:before{background:currentColor}
.xb-md .xm-outline{padding-bottom:19px;border-bottom:1px solid var(--xm-line);margin-bottom:18px}
.xb-md .xm-outline>small{display:block;padding:6px 8px;font-size:12px;color:#8996a8}
.xb-md .xm-components button{cursor:grab;height:34px}
.xb-md .xm-components svg:first-child{color:#69778b}
.xb-md .xm-components svg:last-child{margin-left:auto;color:#b5becd}
.xb-md .xm-components button:active{cursor:grabbing}
.xb-md .xm-pane,.xb-md .xm-src{min-width:0;flex:1 1 0;overflow:auto;overscroll-behavior:contain;position:relative;scroll-behavior:auto}
.xb-md .xm-pane{padding:0 clamp(32px,6cqw,102px)}
.xb-md .xm-src{outline:none;resize:none;border:0;padding:30px 4cqw;background:#fbfcfe;color:#314157;font:14px/1.92 "Cascadia Code",Consolas,"Microsoft YaHei",monospace;tab-size:2;white-space:pre-wrap;overflow-wrap:anywhere}
.xb-md[data-mode=split] .xm-src{border-right:1px solid var(--xm-line);padding:26px 23px;font-size:13px}
.xb-md[data-mode=split] .xm-pane{padding:0 30px}
.xb-md .xm-page{position:relative;max-width:788px;min-height:100%;padding:36px 0 108px;outline:none;margin:auto;font-size:15px;line-height:1.88;letter-spacing:.01em;color:#344258;overflow-wrap:anywhere;caret-color:var(--xm-blue)}
.xb-md .xm-page:empty:before,.xb-md .xm-page.xm-empty:before{content:"点击此处开始撰写，或从左侧插入内容";position:absolute;pointer-events:none;color:#98a4b6;font-size:15px}
.xb-md .xm-page ::selection,.xb-md .xm-page::selection{background:#dce6ff}
.xb-md .xm-page :is(h1,h2,h3,h4,h5,h6){color:#202b3d;font-weight:650;margin:1.16em 0 .57em;line-height:1.44;letter-spacing:0}
.xb-md .xm-page h1{font-size:31px;letter-spacing:-.025em;font-weight:700;margin-bottom:17px}
.xb-md .xm-page h2{font-size:21px;margin-top:28px}
.xb-md .xm-page h3{font-size:18px}
.xb-md .xm-page p,.xb-md .xm-page>div{margin:0 0 15px}
.xb-md .xm-page>:first-child{margin-top:0!important}
.xb-md .xm-page blockquote{border:0;border-left:3px solid #6688f3;margin:18px 0 24px;padding:12px 17px;background:#f3f6ff;border-radius:0 6px 6px 0;color:#445675;font-size:14px}
.xb-md .xm-page blockquote strong:first-child{color:#2f59c3}
.xb-md .xm-page blockquote p:last-child{margin:0}
.xb-md .xm-page strong,.xb-md .xm-page b{font-weight:650;color:#253247}
.xb-md .xm-page :is(ul,ol){padding-left:1.55em;margin:12px 0 20px}
.xb-md .xm-page li{padding-left:6px;margin:7px 0}
.xb-md .xm-page li::marker{color:#60708a;font-weight:500}
.xb-md .xm-page li.xm-todo{list-style:none;position:relative;padding-left:3px}
.xb-md .xm-task{display:inline-block;width:15px;height:15px;vertical-align:-1px;border:1.5px solid #a5b1c3;border-radius:4px;margin:0 10px 0 -25px;cursor:pointer;position:relative}
.xb-md .xm-task[aria-checked=true]{background:var(--xm-blue);border-color:var(--xm-blue)}
.xb-md .xm-task[aria-checked=true]:before{content:"";position:absolute;left:4px;top:1px;width:3px;height:7px;transform:rotate(43deg);border:solid white;border-width:0 1.6px 1.6px 0}
.xb-md .xm-page table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;border:1px solid #dfe5ed;border-radius:7px;overflow:hidden;font-size:14px;margin:14px 0 22px}
.xb-md .xm-page :is(td,th){padding:8px 15px;line-height:1.76;text-align:left;border-right:1px solid var(--xm-line);border-bottom:1px solid var(--xm-line);vertical-align:top}
.xb-md .xm-page th{font-weight:600;color:#334056;background:#f6f8fb}
.xb-md .xm-page :is(td,th):last-child{border-right:0}
.xb-md .xm-page tbody tr:last-child td{border-bottom:0}
.xb-md .xm-page :is(td,th):first-child{width:23%}
.xb-md .xm-page :is(td,th):only-child{width:auto}
.xb-md .xm-page pre{margin:16px 0 22px;font:13px/1.8 Consolas,"Microsoft YaHei",monospace;background:#f6f8fb;border:1px solid #e6ebf3;border-radius:8px;padding:13px 18px 16px;white-space:pre-wrap;tab-size:2}
.xb-md .xm-page pre:before{content:attr(data-label);display:block;color:#8190a4;font-size:12px;line-height:20px;margin-bottom:6px;user-select:none}
.xb-md .xm-page .xm-flow{margin:17px 0 22px;border:1px solid #dfe6f0;border-radius:9px;overflow:hidden;background:#fff;letter-spacing:0}
.xb-md .xm-flow-head{display:flex;align-items:center;gap:7px;background:#f7f9fc;border-bottom:1px solid #e6ebf3;padding:7px 12px;color:#53647c;font-size:12px;line-height:22px;font-weight:500}
.xb-md .xm-flow-head button{margin-left:auto;color:var(--xm-blue);font-size:12px;padding:2px 6px}
.xb-md .xm-flow-head>svg{color:#647dba}
.xb-md .xm-flow-body{overflow:auto;padding:7px 0}
.xb-md .xm-flow-body svg{display:block;margin:auto;max-width:100%;height:auto}
.xb-md .xm-flow-warning{padding:12px;color:#8b5918;font-size:13px;line-height:1.6;background:#fff9ee}
.xb-md .xm-page .xm-flow pre{margin:0;padding:12px 15px;border:0;border-top:1px solid #e6ebf3;border-radius:0;background:#f8fafd}
.xb-md .xm-page .xm-flow pre:before{display:none}
.xb-md[data-mode=split]:has(.xm-flow) .xm-src{flex-grow:.74}
.xb-md[data-mode=split]:has(.xm-flow) .xm-pane{padding:0 20px}
.xb-md:not([data-mode=split]) .xm-flow-head .xm-locate,.xb-md[data-mode=split] .xm-flow-head .xm-toggle{display:none}
.xb-md .xm-page code{font-family:Consolas,"Microsoft YaHei",monospace}
.xb-md .xm-page :not(pre)>code,.xb-md .xm-local{padding:2px 6px;background:#f1f4f9;color:#3e5779;border-radius:4px;font-size:.93em}
.xb-md .xm-page a{color:var(--xm-blue);text-decoration:underline;text-underline-offset:3px}
.xb-md .xm-page img{display:block;max-width:100%;height:auto;border-radius:5px;margin:10px 0}
.xb-md .xm-page hr{border:0;border-top:1px solid #dfe5ed;margin:22px 0}
.xb-md .xm-target{height:3px;position:absolute;left:28px;right:28px;border-radius:4px;background:#6688f3;pointer-events:none}
.xb-md .xm-foot{min-height:30px;padding:0 16px;display:flex;align-items:center;gap:16px;border-top:1px solid var(--xm-line);font-size:12px;color:#7b8799;flex:none}
.xb-md .xm-foot>button{margin-left:auto;color:#708097;font-size:12px;padding:3px 5px}
.xb-md .xm-foot span{white-space:nowrap}
.xb-md .xm-tab-ops{display:flex;gap:8px;color:var(--xm-blue)}
.xb-md .xm-pop{position:absolute;z-index:30;max-width:95%;max-height:calc(100% - 54px);overflow:auto;background:#fff;border:1px solid #e0e6ef;border-radius:10px;padding:5px;box-shadow:0 6px 24px #24385a21}
.xb-md .xm-pop button{height:34px;width:100%;justify-content:flex-start;color:#465367;padding:0 12px;font-size:13px;gap:9px}
.xb-md .xm-pop form{width:294px;padding:10px}
.xb-md .xm-pop label{display:block;color:#617087;margin:10px 0 5px;font-size:12px}
.xb-md .xm-pop input{display:block;margin-top:5px;font:inherit;border:1px solid #d9e1ec;border-radius:6px;padding:8px;width:100%;outline-color:var(--xm-blue)}
.xb-md .xm-pop form div{display:flex;justify-content:flex-end;gap:6px;padding-top:8px}
.xb-md .xm-pop form button{width:auto;justify-content:center}
.xb-md .xm-pop form button[type=submit]{background:var(--xm-blue);color:white}
.xb-md .xm-help{width:300px;padding:8px 12px;font-size:13px;line-height:1.7;color:#52627a}
.xb-md .xm-help p{margin:6px 0 0}
.xb-md[data-mode=read] .xm-task{cursor:default}
.xb-md[data-mode=split] .xm-page{padding-top:26px;font-size:14px}
.xb-md[data-mode=split] .xm-page h1{font-size:25px}
.xb-md[data-mode=split] .xm-page :is(th,td){padding:6px 9px}
@container (max-width:980px){
 .xb-md .xm-top{padding:0 9px;gap:8px}
 .xb-md .xm-fmt button{min-width:28px}
 .xb-md .xm-fmt{gap:1px}
 .xb-md .xm-modes button{padding:0 8px}
 .xb-md .xm-side{width:172px;padding:16px 9px}
 .xb-md .xm-foot{gap:9px;padding:0 10px}
}
@container (max-width:840px){
 .xb-md .xm-top{flex-direction:column-reverse;align-items:stretch;height:auto;padding:6px 10px;gap:5px}
 .xb-md .xm-modes{align-self:flex-start}
 .xb-md .xm-modes button{min-height:23px;padding:0 11px}
 .xb-md .xm-fmt{padding-bottom:2px}
 .xb-md .xm-pane{padding:0 25px}
 .xb-md .xm-foot>button span{display:none}
 .xb-md[data-mode=split] .xm-main{flex-wrap:wrap}
 .xb-md[data-mode=split] .xm-pane{padding:0 17px}
 .xb-md[data-mode=split] .xm-side{position:absolute;z-index:5;top:0;bottom:0;box-shadow:4px 0 14px #1c335613}
}
@container (max-width:610px){
 .xb-md .xm-side{position:absolute;z-index:5;top:0;bottom:0;box-shadow:4px 0 14px #1c335613}
 .xb-md .xm-page{font-size:14px;padding-top:23px}
 .xb-md .xm-page h1{font-size:25px}
 .xb-md .xm-foot .xm-pos,.xb-md .xm-foot .xm-words{display:none}
 .xb-md[data-mode=split] .xm-main{flex-direction:column}
 .xb-md[data-mode=split] .xm-src{border:0;border-bottom:1px solid var(--xm-line)}
}
`;

  const icons = {
    sidebar:'M3 4h18v16H3z M9 4v16 M5.5 8h1 M5.5 11h1',
    strike:'M18 7c-2-5-12-4-12 1 0 2 3 3 6 4s6 2 6 4c0 5-10 6-12 1M3 12h18',
    quote:'M4 7h6v6l-4 5M4 7v6h6M14 7h6v6l-4 5M14 7v6h6',
    ordered:'M3 5l2-1v6M3 10h4M3 15c0-3 5-3 4 0l-4 5h4M11 6h10M11 12h10M11 18h10',
    task:'M19 12v7H4V4h10m-6 7 4 4 9-10',
    fence:'M3 3h18v18H3zM3 8h18M10 12l-3 2.5 3 2.5M14 12l3 2.5-3 2.5',
    hr:'M3 12h18M7 5h10M7 19h10',
    grip:'M9 5v1M15 5v1M9 11.5v1M15 11.5v1M9 18v1M15 18v1',
    mermaid:'M8 3h8v5H8zM3 16h7v5H3zM14 16h7v5h-7zM12 8v4M6.5 16v-4h11v4',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.5'
  };
  const names = {
    sidebar:'切换侧栏',undo:'撤销',redo:'重做',bold:'加粗',italic:'斜体',underline:'下划线',strike:'删除线',
    code:'行内代码',list:'无序列表',ordered:'有序列表',task:'任务清单',quote:'引用',link:'链接',image:'本地图片',
    fence:'代码块',mermaid:'Mermaid',hr:'分隔线',table:'表格',p:'正文',h1:'一级标题',h2:'二级标题',h3:'三级标题',
    addRow:'加行',addCol:'加列',delRow:'删行',delCol:'删列',exitTable:'退出表格'
  };
  const formats = {bold:['**','**'],italic:['*','*'],underline:['<u>','</u>'],strike:['~~','~~'],code:['`','`']};
  const prefixes = {h1:'# ',h2:'## ',h3:'### ',p:'',quote:'> ',list:'- ',ordered:'1. ',task:'- [ ] '};
  const templates = {
    table:'| 字段 | 类型 | 说明 |\n| --- | --- | --- |\n| order_id | string | 订单编号 |\n| status | string | 订单状态 |',
    fence:'```text\n在此输入代码\n```',
    mermaid:'```mermaid\nflowchart LR\n  A[提交订单] --> B{支付成功?}\n  B -->|是| C[等待发货]\n  B -->|否| D[重新支付]\n```',
    hr:'---',quote:'> 引用内容',list:'- 列表项',ordered:'1. 列表项',task:'- [ ] 待办事项',
    h1:'# 一级标题',h2:'## 二级标题',h3:'### 三级标题',p:'正文'
  };
  const modes = {rich:'编辑',source:'源码',split:'分栏',read:'阅读'};
  const toolbar = ['sidebar','|','undo','redo','|','format','|','bold','italic','underline','strike','code','|','list','ordered','task','quote','|','link','image','table','fence','hr'];
  const components = ['h2','quote','list','ordered','task','table','image','fence','mermaid','hr'];
  const shortcuts = {undo:'Ctrl+Z',redo:'Ctrl+Y',bold:'Ctrl+B',italic:'Ctrl+I',underline:'Ctrl+U',link:'Ctrl+K'};
  function mount(host, doc, api) {
    const icon = (key,size=16) => icons[key] ? `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${key==='grip'?3:1.8}" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[key]}"/></svg>` : api.icon(key,size);
    const tool = key => {
      if (key==='|') return '<i class="xm-line"></i>';
      if (key==='format') return `<button type="button" data-act="format" class="xm-format" title="段落样式"><span>正文</span>${icon('chevron-down',13)}</button>`;
      const title = names[key]+(shortcuts[key]?'  '+shortcuts[key]:'');
      return `<button type="button" data-act="${key}" title="${title}" aria-label="${names[key]}">${icon(key,17)}</button>`;
    };
    const root = document.createElement('div');
    root.className='xb-md';
    root.innerHTML = `<style>${style}</style>
      <div class="xm-top">
        <div class="xm-fmt" role="toolbar" aria-label="文本格式">${toolbar.map(tool).join('')}</div>
        <div class="xm-modes">${Object.entries(modes).map(([id,name])=>`<button type="button" data-mode="${id}">${name}</button>`).join('')}</div>
      </div>
      <div class="xm-main">
        <aside class="xm-side">
          <h4>文档大纲</h4><div class="xm-outline"></div>
          <section class="xm-insert">
            <h4>插入内容<small>点击或拖入</small></h4>
            <div class="xm-components">${components.map(key=>`<button type="button" data-part="${key}" draggable="true" title="插入${names[key]}">${icon(key==='h2'?'type':key)}${names[key]}${icon('grip',14)}</button>`).join('')}</div>
          </section>
        </aside>
        <textarea class="xm-src" spellcheck="false" aria-label="Markdown 源码" placeholder="输入 Markdown 内容…"></textarea>
        <div class="xm-pane"><article class="xm-page" role="textbox" aria-label="Markdown 正文" aria-multiline="true" spellcheck="false"></article><i class="xm-target" hidden></i></div>
      </div>
      <footer class="xm-foot">
        <span class="xm-words"></span><span class="xm-pos"></span>
        <div class="xm-tab-ops" hidden>${['addRow','addCol','delRow','delCol','exitTable'].map(id=>`<button type="button" data-act="${id}">${names[id]}</button>`).join('')}</div>
        <button type="button" data-act="help" title="支持范围与快捷键">${icon('info',14)}<span>离线编辑说明</span></button>
      </footer>
      <div class="xm-pop" hidden></div>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>`;
    host.replaceChildren(root);
    const $ = s => root.querySelector(s);
    const $$ = s => [...root.querySelectorAll(s)];
    const src = $('.xm-src'), page = $('.xm-page'), pane = $('.xm-pane'), side = $('.xm-side');
    const menu = $('.xm-pop'), outline = $('.xm-outline'), file = $('input[type=file]'), marker = $('.xm-target');
    const button = key => $('button[data-act="'+key+'"]');
    const abort = new AbortController();
    const on = (target,event,fn) => target.addEventListener(event,fn,{signal:abort.signal});
    const selection = () => window.getSelection();
    const flows=new WeakMap();
    let mode='rich', focus='rich', saved=null, tail='', pristine=new WeakMap(), offsets=new WeakMap();
    let undoList=[], redoList=[], lastType='', lastTime=0, composing=false;
    let outlineItems=[], current='', startSource=0, endSource=0, disposed=false, dropPoint=null, pendingImage=null;
    const useSource = () => mode==='source'||(mode==='split' && focus==='source');
    const activeNode = () => {
      const node = saved?.startContainer;
      return node && page.contains(node) ? node.nodeType===3?node.parentElement:node : null;
    };
    const closest = selector => activeNode()?.closest(selector);
    function topBlock(node) {
      if (!node || !page.contains(node) || node===page) return null;
      while (node.parentNode!==page) node=node.parentNode;
      return node;
    }
    function setRange(range) {
      if (mode==='read') return;
      page.focus({preventScroll:true});
      const sel=selection();
      sel.removeAllRanges();
      sel.addRange(range);
      saved=range.cloneRange();
      focus='rich';
    }
    function select(el,end=false,all=false) {
      if (!el) return;
      const r=document.createRange();
      r.selectNodeContents(el);
      if (el.matches?.('li.xm-todo') && el.firstChild?.matches?.('.xm-task')) r.setStartAfter(el.firstChild);
      if (!all) r.collapse(!end);
      setRange(r);
    }
    function restore() {
      if (useSource()) src.focus({preventScroll:true});
      else if (activeNode()) setRange(saved);
      else select(page.lastChild || page,true);
    }
    function remember() {
      const sel=selection();
      if (sel.rangeCount && page.contains(sel.anchorNode) && page.contains(sel.focusNode)) saved=sel.getRangeAt(0).cloneRange();
    }
    // A preview is a read-only stand-in for an existing code block. Keep the
    // original node and bytes out of the view, including the exact fence style.
    function syncFlows() {
      const show=mode==='split' || mode==='read';
      let total=0;
      for (const el of page.querySelectorAll(':scope > pre,:scope > .xm-flow')) {
        const entry=flows.get(el);
        if (entry) {
          total++;
          if (!show) {
            offsets.set(entry.pre,offsets.get(el));
            el.replaceWith(entry.pre);
          }
          continue;
        }
        if (!show || !/^mermaid\b/i.test(el.dataset.lang || '')) continue;
        const old=pristine.get(el);
        const raw=old?.html===el.outerHTML ? old.raw : serialize(el).replace(/\n/g,doc.data.includes('\r\n')?'\r\n':'\n');
        const plan=++total>24?'每份文档最多预览 24 个流程图':parseFlow(raw);
        const supported=typeof plan!=='string';
        const fig=document.createElement('figure');
        fig.className='xm-flow';
        fig.contentEditable='false';
        const head=document.createElement('div');
        head.className='xm-flow-head';
        head.innerHTML=icon('mermaid')+(supported?'Mermaid · 流程图':'Mermaid · 源码')+
          '<button type="button" class="xm-locate">定位源码</button>'+
          (supported?'<button type="button" class="xm-toggle" aria-expanded="false">查看源码</button>':'');
        const body=document.createElement('div');
        body.className=supported?'xm-flow-body':'xm-flow-warning';
        if (supported) body.append(drawFlow(plan));
        else body.textContent=plan+'。已保留原始代码。';
        const code=document.createElement('pre');
        code.textContent=raw;
        code.hidden=supported;
        fig.append(head,body,code);
        flows.set(fig,{pre:el,raw});
        offsets.set(fig,offsets.get(el));
        el.replaceWith(fig);
      }
    }
    function render(text) {
      saved=null;
      const model=parse(text);
      tail=model.tail;
      page.innerHTML=model.parts.map(item=>item.html).join('') || '<p><br></p>';
      pristine=new WeakMap();
      offsets=new WeakMap();
      model.parts.forEach((item,i)=>{
        const block=page.children[i];
        if (block) {
          pristine.set(block,{raw:item.raw,gap:item.gap,html:block.outerHTML});
          offsets.set(block,item.start);
        }
      });
    }
    function readRich() {
      const eol=doc.data.includes('\r\n')?'\r\n':'\n';
      let text='',prev=false;
      for (const block of page.childNodes) {
        const flow=flows.get(block), old=pristine.get(flow?.pre || block);
        const raw=flow ? flow.raw : old && old.html===block.outerHTML ? old.raw : serialize(block).replace(/\n+$/,'').replace(/\n/g,eol);
        const gap=prev ? old?.gap || eol+eol : old?.gap && !old.gap.trim() && old.gap===doc.data.slice(0,old.gap.length) ? old.gap : '';
        if (!raw && !prev && block===page.lastChild) continue;
        text+=gap;
        offsets.set(block,text.length);
        text+=raw;
        prev=true;
      }
      return text+(text?tail:'');
    }
    function position() {
      if (useSource()) return src.selectionStart;
      const block=topBlock(activeNode());
      return offsets.get(block) ?? 0;
    }
    function updateScroll(at) {
      let active=0;
      if (at===undefined && mode==='source') at=src.selectionStart;
      const top=pane.getBoundingClientRect().top+65;
      outlineItems.forEach((el,i)=>{
        if (at!==undefined ? offsets.get(el)<=at : el.getBoundingClientRect().top<=top) active=i;
      });
      [...outline.children].forEach((b,i)=>b.classList.toggle('on',b.tagName==='BUTTON' && i===active));
    }
    function refresh() {
      syncFlows();
      const cleaned=doc.data.replace(/!\[[^\]]*\]\(data:image\/[^)]*\)/gi,'');
      $('.xm-words').textContent=cleaned.replace(/[\s#>*~`|_[\]-]/g,'').length.toLocaleString('zh-CN')+' 字';
      page.classList.toggle('xm-empty',!doc.data.trim() && mode!=='read');
      outlineItems=[...page.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6)')];
      const html=outlineItems.map((el,i)=>{
        const level=Number(el.tagName[1]), title=esc(el.textContent.trim()||'未命名标题');
        return `<button type="button" data-jump="${i}" title="${title}" class="${level>1?'xm-sub':''}" style="padding-left:${level===1?9:14+(level-2)*10}px"><span>${title}</span></button>`;
      }).join('') || '<small>添加标题后自动生成</small>';
      if (html!==current) { outline.innerHTML=html; current=html; }
      updateScroll();
      toolsState();
    }
    function toolsState() {
      const srcActive=useSource();
      const tableCell=!srcActive && closest('td,th');
      const head=srcActive ? src.value.slice(0,src.selectionStart).split('\n').pop().match(heading)?.[1].length : Number(closest('h1,h2,h3,h4,h5,h6')?.tagName[1]);
      $('.xm-format span').textContent=head ? names['h'+head] || '标题 '+head : '正文';
      $('.xm-pos').textContent=srcActive ? '第 '+src.value.slice(0,src.selectionStart).split('\n').length+' 行' : mode==='read'?'只读':tableCell?'表格':closest('pre')?'代码块':'';
      $('.xm-tab-ops').hidden=!tableCell || mode==='read';
      for (const b of $$('.xm-fmt button')) {
        const id=b.dataset.act;
        b.disabled=id!=='sidebar' && (mode==='read' || id==='undo'&&!undoList.length || id==='redo'&&!redoList.length);
      }
      for (const [id,selector] of Object.entries({bold:'b,strong',italic:'i,em',underline:'u',strike:'s,strike,del',list:'ul',ordered:'ol',quote:'blockquote',code:'code',task:'.xm-todo'})) {
        button(id).classList.toggle('on',!!(!srcActive && closest(selector)));
      }
      button('sidebar').classList.toggle('on',!side.hidden);
    }
    function commit(value,group='') {
      if (doc.data!==value) {
        const now=Date.now();
        if (!group || group!==lastType || now-lastTime>750) {
          undoList.push({data:doc.data,pos:position()});
          if (undoList.length>100) undoList.shift();
        }
        lastType=group;
        lastTime=now;
        redoList=[];
        doc.data=value;
        api.changed();
      }
      refresh();
    }
    function richChange(group='') {
      remember();
      const value=readRich();
      if (src.value!==value) src.value=value;
      commit(value,group);
    }
    function sourceChange(group='') {
      focus='source';
      const value=doc.data.includes('\r\n')?src.value.replace(/\n/g,'\r\n'):src.value;
      render(value);
      commit(value,group);
    }
    function jump(offset, highlight=false) {
      if (useSource()) {
        src.focus({preventScroll:true});
        src.setSelectionRange(offset,offset);
        const lh=parseFloat(getComputedStyle(src).lineHeight);
        src.scrollTop=(src.value.slice(0,offset).split('\n').length-1)*lh;
      }
      if (mode!=='source') {
        const block=[...page.children].reverse().find(b=>offsets.get(b)<=offset) || page.firstChild;
        if (block) {
          if (highlight && mode!=='read' && !useSource() && !flows.has(block)) select(block);
          pane.scrollTop+=block.getBoundingClientRect().top-pane.getBoundingClientRect().top-26;
        }
      }
      updateScroll(offset);
    }
    function history(from,to) {
      if (mode==='read' || !from.length || disposed) return;
      const snapshot=from.pop();
      to.push({data:doc.data,pos:position()});
      lastType='';
      doc.data=snapshot.data;
      src.value=doc.data;
      render(doc.data);
      refresh();
      jump(snapshot.pos,true);
      api.changed();
    }
    const undo=()=>history(undoList,redoList), redo=()=>history(redoList,undoList);
    function closeMenu() { menu.hidden=true; menu.replaceChildren(); }
    function setMode(next) {
      if (!Object.hasOwn(modes,next)) return;
      closeMenu();
      const ratio=useSource() ? src.scrollTop/Math.max(1,src.scrollHeight-src.clientHeight) : pane.scrollTop/Math.max(1,pane.scrollHeight-pane.clientHeight);
      if (useSource()) { startSource=src.selectionStart; endSource=src.selectionEnd; }
      mode=next;
      root.dataset.mode=mode;
      focus=next==='source'?'source':'rich';
      pane.hidden=mode==='source';
      src.hidden=mode==='read'||mode==='rich';
      page.contentEditable=mode==='read'?'false':'true';
      $('.xm-insert').hidden=mode==='read';
      if (mode==='split' && host.clientWidth<910) side.hidden=true;
      for (const b of $$('.xm-modes button')) {
        b.classList.toggle('on',b.dataset.mode===next);
        b.setAttribute('aria-pressed',b.dataset.mode===next);
      }
      refresh();
      if (!src.hidden) {
        src.setSelectionRange(startSource,endSource);
        src.scrollTop=ratio*(src.scrollHeight-src.clientHeight);
      }
      if (!pane.hidden) pane.scrollTop=ratio*(pane.scrollHeight-pane.clientHeight);
    }

    function sourceInsert(text,block=false,selectFrom=text.length,selectTo=selectFrom) {
      const a=src.selectionStart, b=src.selectionEnd;
      const pre=block && a>0 && !src.value.slice(0,a).endsWith('\n\n') ? '\n\n':'';
      const post=block && b<src.value.length && !src.value.slice(b).startsWith('\n\n') ? '\n\n':'';
      src.focus();
      src.setRangeText(pre+text+post,a,b,'end');
      src.setSelectionRange(a+pre.length+selectFrom,a+pre.length+selectTo);
      sourceChange();
    }
    function sourceFormat(id) {
      const a=src.selectionStart,b=src.selectionEnd,selected=src.value.substring(a,b);
      if (formats[id]) {
        const [l,r]=formats[id], text=selected||names[id];
        if (selected && a>=l.length && src.value.slice(a-l.length,a)===l && src.value.slice(b,b+r.length)===r) {
          src.setSelectionRange(a-l.length,b+r.length);
          sourceInsert(text,false,0,text.length);
        } else sourceInsert(l+text+r,false,l.length,l.length+text.length);
      } else if (Object.hasOwn(prefixes,id)) {
        const start=src.value.lastIndexOf('\n',a-1)+1;
        const lineEnd=src.value.indexOf('\n',b);
        const end=lineEnd===-1?src.value.length:lineEnd;
        const input=src.value.slice(start,end).split('\n'), prefix=prefixes[id];
        const clear=input.every(line=>line.startsWith(prefix));
        const lines=input.map((line,i)=>{
          const cleaned=line.replace(/^(?:#{1,6} |[-*+] (?:\[[ xX]\] )?|\d+[.)] |> )/,'');
          return (clear?'':id==='ordered'?i+1+'. ':prefix)+cleaned;
        });
        const result=lines.join('\n');
        src.setSelectionRange(start,end);
        const caret=Math.max(0,a-start+result.length-(end-start));
        sourceInsert(result,false,a===b?caret:0,a===b?caret:result.length);
      } else if (id==='fence' && selected) {
        const ticks=codeTicks(selected,3);
        sourceInsert(ticks+'\n'+selected+'\n'+ticks,true);
      } else if (templates[id]) sourceInsert(templates[id],true);
    }
    function insertHTML(html) {
      restore();
      const r=saved;
      if (!r) return;
      const fragment=r.createContextualFragment(html);
      const el=fragment.lastChild;
      r.deleteContents();
      r.insertNode(fragment);
      r.setStartAfter(el);
      r.collapse(true);
      setRange(r);
      return el;
    }
    function insertBlock(text,point,choose=true) {
      if (useSource()) { sourceInsert(text,true); return; }
      const tmp=document.createElement('div');
      tmp.innerHTML=parse(text).parts.map(p=>p.html).join('');
      const items=[...tmp.children];
      if (!items.length) return;
      const first=items[0],last=items.at(-1);
      const target=point?.el || topBlock(activeNode());
      if (target && page.contains(target)) {
        if (!target.textContent && !target.querySelector?.('img,.xm-task') && /^(P|DIV)$/.test(target.tagName)) target.replaceWith(...items);
        else if (point?.before) target.before(...items);
        else target.after(...items);
      } else if (!doc.data.trim()) page.replaceChildren(...items);
      else page.append(...items);
      if (last.matches('hr') || last.querySelector('img')) {
        const p=document.createElement('p');
        p.innerHTML='<br>';
        last.after(p);
        select(p);
      } else if (choose) select(first.querySelector('th,li,code')||first,false,true);
      else select(last,true);
      last.scrollIntoView({block:'nearest'});
      richChange();
    }
    function afterBlock(block) {
      const p=document.createElement('p');
      p.innerHTML='<br>';
      block.after(p);
      select(p);
      richChange();
    }
    // Browser list commands can wrap a list in a paragraph or a heading. Build
    // top-level lists explicitly so the exported marker and history stay intact.
    function toggleList(id, parent) {
      const blocks=saved.collapsed?[parent]:[...page.children].filter(el=>saved.intersectsNode(el));
      if (!blocks.length || blocks.some(el=>!el.matches?.('p,div,h1,h2,h3,h4,h5,h6,blockquote,ul,ol'))) {
        return api.toast('请在普通段落或列表中使用此操作');
      }
      const tag=id==='ordered'?'ol':'ul';
      const off=blocks.every(el=>el.matches(tag) && !!el.querySelector('.xm-task')===(id==='task'));
      const items=blocks.flatMap(el=>el.matches('ul,ol')?[...el.children]:[el]);
      const active=items.findIndex(el=>el.contains(saved.startContainer));
      const result=document.createDocumentFragment();
      const list=document.createElement(tag);
      if (!off) result.append(list);
      const lines=items.map(el=>{
        const line=document.createElement(off?'p':'li');
        line.innerHTML=el.innerHTML;
        const old=line.querySelector('.xm-task');
        if (!off && id==='task') {
          line.classList.add('xm-todo');
          if (!old) line.insertAdjacentHTML('afterbegin',taskBox(false));
        } else old?.remove();
        if (!line.childNodes.length) line.innerHTML='<br>';
        (off?result:list).append(line);
        return line;
      });
      blocks[0].before(result);
      blocks.forEach(el=>el.remove());
      const line=lines[Math.max(0,active)];
      if (line) select(line,!!line.textContent || id==='task');
      richChange();
    }
    function richFormat(id) {
      restore();
      const parent=topBlock(activeNode());
      const inner=closest('pre,td,th');
      if (['bold','italic','underline','strike'].includes(id)) {
        if (closest('pre')) return api.toast('代码块内保留纯文本');
        document.execCommand('styleWithCSS',false,false);
        document.execCommand(id==='strike'?'strikeThrough':id);
        remember();
        toolsState();
        return;
      }
      if (id==='code') {
        if (closest('pre')) return;
        const inlineCode=closest('code');
        if (inlineCode) {
          const text=document.createTextNode(inlineCode.textContent);
          inlineCode.replaceWith(text);
          select(text,false,true);
        } else {
          const el=insertHTML('<code>'+esc(saved?.toString()||'代码')+'</code>');
          if (el) select(el,false,true);
        }
        richChange();
        return;
      }
      if (id==='fence' && saved && !saved.collapsed && !inner) {
        const text=saved.toString(), ticks=codeTicks(text,3);
        saved.deleteContents();
        insertBlock(ticks+'\n'+text+'\n'+ticks);
        return;
      }
      if (Object.hasOwn(prefixes,id)) {
        if (inner || !parent) return insertBlock(templates[id]);
        if (['list','ordered','task'].includes(id)) return toggleList(id,parent);
        const tag=id==='quote'?(closest('blockquote')?'p':'blockquote'):id;
        document.execCommand('formatBlock',false,tag);
        richChange();
        return;
      }
      if (templates[id]) insertBlock(templates[id]);
    }
    function tableAction(id) {
      const cell=closest('td,th');
      if (!cell) return;
      const table=cell.closest('table'), row=cell.parentElement;
      const index=cell.cellIndex;
      let next=cell;
      if (id==='exitTable') return afterBlock(table);
      if (id==='addRow') {
        const n=table.tBodies[0].insertRow(Math.max(0,row.rowIndex));
        for (let i=0;i<row.cells.length;i++) n.insertCell().innerHTML='<br>';
        next=n.cells[0];
      } else if (id==='addCol') {
        for (const tr of table.rows) {
          const c=tr.cells[index], n=c.cloneNode(false);
          n.innerHTML='<br>';
          c.after(n);
          if (c===cell) next=n;
        }
      } else if (id==='delRow') {
        if (row.rowIndex===0 || table.rows.length<=2) return api.toast('需保留表头和一行数据');
        next=table.rows[row.rowIndex-1].cells[index];
        row.remove();
      } else if (id==='delCol') {
        if (row.cells.length<=1) return api.toast('需保留一列');
        next=cell.previousElementSibling || cell.nextElementSibling;
        for (const tr of table.rows) tr.deleteCell(index);
      }
      select(next);
      richChange();
    }
    function popup(anchor,html,above=false) {
      menu.innerHTML=html;
      menu.hidden=false;
      const r=anchor.getBoundingClientRect(), box=root.getBoundingClientRect();
      menu.style.left=Math.max(5,Math.min(r.left-box.left,box.width-menu.offsetWidth-8))+'px';
      menu.style.top=Math.max(5,above?r.top-box.top-menu.offsetHeight-6:r.bottom-box.top+7)+'px';
    }
    function linkDialog() {
      const existing=!useSource() && closest('a[data-url]');
      const text=existing?.textContent|| (useSource()?src.value.slice(src.selectionStart,src.selectionEnd):saved?.toString()) || '';
      popup(button('link'),`<form><strong>${existing?'编辑':'插入'}链接</strong>
        <label>显示文字<input name="label" value="${esc(text)}" placeholder="默认显示地址"></label>
        <label>链接地址<input name="url" required placeholder="https:// 或 #章节" value="${esc(existing?.dataset.url || '')}"></label>
        <div>${existing?'<button type="button" data-act="unlink">移除</button>':''}<button type="button" data-act="dismiss">取消</button><button type="submit">确定</button></div></form>`);
      const form=menu.querySelector('form');
      const url=form.elements.url;
      url.focus();
      form.onsubmit=e=>{
        e.preventDefault();
        let href=url.value.trim();
        if (!href || /^(?!https?:|mailto:)[\w+.-]+:/i.test(href) || /[\x00-\x1f]/.test(href)) return api.toast('支持网页、邮件或相对地址');
        href=href.replace(/[\s()<>]/g,c=>'%'+c.charCodeAt(0).toString(16));
        const label=form.elements.label.value.trim()||href;
        closeMenu();
        if (useSource()) sourceInsert('['+label.replace(/[\[\]]/g,'')+']('+href+')');
        else {
          if (existing) select(existing,false,true);
          if (existing) {
            existing.dataset.url=href;
            existing.title=href;
            existing.textContent=label;
            select(existing,true);
          } else insertHTML(linkHTML(href,esc(label)));
          richChange();
        }
      };
    }
    function addImage(blob,point=null) {
      if (!blob || !/^image\/(?:png|jpeg|gif|webp)$/i.test(blob.type)) return api.toast('支持 PNG、JPEG、GIF 和 WebP 图片');
      const reader=new FileReader();
      reader.onload=()=>{
        if (disposed || mode==='read') return;
        const alt=(blob.name||'本地图片').replace(/[\[\]\r\n]/g,'');
        insertBlock('!['+alt+']('+reader.result+')',point);
      };
      reader.onerror=()=>api.toast('图片读取失败');
      reader.readAsDataURL(blob);
    }
    function command(id,part=false,point=null) {
      closeMenu();
      if (Object.hasOwn(modes,id)) return setMode(id);
      if (id==='sidebar') { side.hidden=!side.hidden; toolsState(); return; }
      if (id==='help') return popup(button('help'),`<div class="xm-help"><strong>离线编辑说明</strong>
        <p>直接编辑正文，或在分栏中对照 Markdown 源码。输入 # 和空格可创建标题。表格中按 Tab 移至下一格，在表格和代码块中按 Ctrl + Enter 可另起一段。</p>
        <p>可插入本地图片，图片数据会写入文档。外部图片不加载，链接仅显示文字与悬停地址。</p>
        <p>分栏和阅读模式可预览 Mermaid 的 flowchart LR 或 TD。支持 2–8 个节点的无环流程，每行一条箭头，可用方框、判断菱形和「是」「否」分支。修改源码即可更新预览。</p>
        <p>其他图表、嵌套列表和部分扩展语法显示源码。仅识别下划线与换行标签，其他 HTML 按文本处理。</p></div>`,true);
      if (mode==='read') return;
      if (id==='undo') return undo();
      if (id==='redo') return redo();
      if (id==='format') return popup(button('format'),['p','h1','h2','h3','quote'].map(key=>`<button type="button" data-act="${key}">${key[0]==='h'?key.toUpperCase():icon(key==='p'?'type':'quote')}　${names[key]}</button>`).join(''));
      if (id==='dismiss') return restore();
      if (id==='unlink') {
        const a=closest('a');
        if (a) { const text=document.createTextNode(a.textContent); a.replaceWith(text); select(text,true); richChange(); }
        return;
      }
      if (id==='link') return linkDialog();
      if (id==='image') { pendingImage=point; file.value=''; file.click(); return; }
      if (/^(add|del|exit)/.test(id)) return tableAction(id);
      if (part && Object.hasOwn(templates,id)) return insertBlock(templates[id],point);
      if (useSource()) sourceFormat(id);
      else richFormat(id);
    }

    on(root,'mousedown',e=>{
      if (e.target.closest('.xm-fmt button,.xm-tab-ops button,.xm-pop button')) e.preventDefault();
    });
    on(document,'pointerdown',e=>{
      if (!host.offsetWidth || menu.hidden || menu.contains(e.target)) return;
      closeMenu();
    });
    on(root,'click',e=>{
      const b=e.target.closest('button');
      if (!b || b.disabled) return;
      const fig=b.closest('.xm-flow');
      if (fig && flows.has(fig)) {
        if (b.matches('.xm-toggle')) {
          const code=fig.querySelector('pre');
          code.hidden=!code.hidden;
          b.textContent=code.hidden?'查看源码':'收起源码';
          b.setAttribute('aria-expanded',!code.hidden);
        } else if (b.matches('.xm-locate')) {
          const offset=offsets.get(fig) || 0;
          const start=doc.data.slice(0,offset).replace(/\r\n/g,'\n').length;
          const line=src.value.indexOf('\n',start);
          src.focus({preventScroll:true});
          src.setSelectionRange(line===-1?start:line+1,line===-1?start:line+1);
          src.scrollTop=src.value.slice(0,start).split('\n').length*parseFloat(getComputedStyle(src).lineHeight);
        }
        return;
      }
      if (b.dataset.mode) setMode(b.dataset.mode);
      if (b.dataset.act) command(b.dataset.act);
      if (b.dataset.part) command(b.dataset.part,true);
      if (b.dataset.jump!==undefined) {
        const heading=outlineItems[+b.dataset.jump];
        if (heading) jump(offsets.get(heading)||0,true);
      }
      if ((b.dataset.part||b.dataset.jump!==undefined) && (host.clientWidth<610 || mode==='split' && host.clientWidth<840)) {
        side.hidden=true;
        toolsState();
      }
    });
    on(file,'change',()=>{ if (file.files[0]) addImage(file.files[0],pendingImage); });
    on(document,'selectionchange',()=>{
      if (!host.offsetWidth || mode==='read' || !menu.hidden || composing) return;
      if (document.activeElement===src) {
        focus='source';
        startSource=src.selectionStart;
        endSource=src.selectionEnd;
        updateScroll(startSource);
      } else if (page.contains(selection()?.anchorNode)) {
        focus='rich';
        remember();
      } else return;
      toolsState();
    });
    on(src,'focus',()=>{ focus='source'; toolsState(); });
    on(page,'focus',()=>{ focus='rich'; toolsState(); });
    on(src,'input',()=>sourceChange('source'));
    on(page,'input',e=>{
      if (!composing && !e.isComposing) richChange(/insertText|deleteContent/.test(e.inputType)?'typing':'');
    });
    on(page,'compositionstart',()=>{composing=true;});
    on(page,'compositionend',()=>{composing=false;richChange('typing');});
    on(page,'click',e=>{
      if (mode==='read') return;
      const task=e.target.closest('.xm-task');
      if (task) {
        task.setAttribute('aria-checked',task.getAttribute('aria-checked')!=='true');
        richChange();
      }
      if (e.target===page && page.lastElementChild?.matches('pre,table,hr,blockquote,.xm-flow') &&
          e.clientY>page.lastElementChild.getBoundingClientRect().bottom) afterBlock(page.lastElementChild);
    });
    on(root,'beforeinput',e=>{
      if (menu.contains(e.target)) return;
      if (/^history(Undo|Redo)$/.test(e.inputType)) {
        e.preventDefault();
        command(e.inputType==='historyUndo'?'undo':'redo');
      }
    });
    on(root,'keydown',e=>{
      if (e.isComposing || composing || !host.offsetWidth) return;
      if (e.key==='Escape' && !menu.hidden) { closeMenu(); restore(); return; }
      if (menu.contains(e.target) || mode==='read') return;
      const ctrl=e.ctrlKey||e.metaKey, k=e.key.toLowerCase();
      if (ctrl && !e.altKey) {
        const id={b:'bold',i:'italic',u:'underline',k:'link',z:e.shiftKey?'redo':'undo',y:'redo'}[k];
        if (id) {
          e.preventDefault();e.stopPropagation();command(id);return;
        }
      }
      if (e.target===src) {
        if (k==='tab' && !e.shiftKey) { e.preventDefault(); sourceInsert('  '); }
        return;
      }
      if (!page.contains(e.target)) return;
      remember();
      const block=topBlock(activeNode()), pre=closest('pre'), cell=closest('td,th');
      if (k==='enter' && ctrl && block) { e.preventDefault(); afterBlock(block); return; }
      if (cell && k==='tab') {
        e.preventDefault();
        const t=cell.closest('table'), cells=[...t.querySelectorAll('th,td')];
        const next=cells[cells.indexOf(cell)+(e.shiftKey?-1:1)];
        if (next) select(next,false,true);
        else if (!e.shiftKey) tableAction('addRow');
        return;
      }
      if (pre && (k==='tab' || k==='enter')) {
        e.preventDefault();
        document.execCommand('insertText',false,k==='tab'?'  ':'\n');
        return;
      }
      if (k==='enter' && block?.tagName==='BLOCKQUOTE' && !e.shiftKey && saved?.collapsed) {
        const end=saved.cloneRange();
        end.selectNodeContents(block);
        end.setStart(saved.startContainer,saved.startOffset);
        if (!end.toString()) { e.preventDefault(); afterBlock(block); return; }
      }
      if (k==='enter' && closest('li.xm-todo') && closest('li').textContent.trim()) {
        const li=closest('li');
        setTimeout(()=>{
          if (disposed || !li.nextElementSibling || !page.contains(li)) return;
          const next=li.nextElementSibling;
          if (!next.querySelector('.xm-task')) {
            next.classList.add('xm-todo');
            next.insertAdjacentHTML('afterbegin',taskBox(false));
            select(next,true);
            richChange();
          }
        },0);
      }
      if (block && /^(P|DIV)$/.test(block.tagName) && saved?.collapsed) {
        const raw=block.textContent.replace(/\xa0/g,' ');
        if (k===' ' && ['#','##','###','>','-','*','1.'].includes(raw)) {
          e.preventDefault();
          block.innerHTML='<br>';
          select(block);
          richFormat({'#':'h1','##':'h2','###':'h3','>':'quote','-':'list','*':'list','1.':'ordered'}[raw]);
        } else if (k==='enter' && /^```[\w-]*$/.test(raw)) {
          e.preventDefault();
          const marker=raw.slice(3);
          block.innerHTML='<br>';
          insertBlock('```'+marker+'\n\n```');
        }
      }
    });
    on(page,'paste',e=>{
      e.preventDefault();
      if (mode==='read') return;
      const clipboard=e.clipboardData;
      const pic=[...clipboard.files].find(f=>f.type.startsWith('image/'));
      if (pic) return addImage(pic);
      const text=clipboard.getData('text/plain');
      if (!text) return;
      remember();
      if (closest('pre,td,th') || !text.includes('\n')) document.execCommand('insertText',false,text);
      else {
        if (!saved?.collapsed) saved?.deleteContents();
        insertBlock(text,null,false);
      }
    });
    const dragKey='application/x-xb-markdown';
    on(root,'dragstart',e=>{
      const b=e.target.closest('[data-part]');
      if (!b || mode==='read') { if (page.contains(e.target)) e.preventDefault(); return; }
      e.dataTransfer.setData(dragKey,b.dataset.part);
      e.dataTransfer.effectAllowed='copy';
    });
    function targetPoint(e) {
      const el=[...page.children].find(el=>el.getBoundingClientRect().bottom>=e.clientY) || page.lastElementChild;
      if (!el) return null;
      const rect=el.getBoundingClientRect();
      const before=e.clientY<(rect.top+rect.bottom)/2;
      marker.style.top=pane.scrollTop+(before?rect.top:rect.bottom)-pane.getBoundingClientRect().top+'px';
      marker.hidden=false;
      return {el,before};
    }
    on(root,'dragover',e=>{
      e.preventDefault();
      const dt=e.dataTransfer;
      if (mode==='read' || !(dt.types.includes(dragKey)||dt.types.includes('Files'))) {
        dt.dropEffect='none';return;
      }
      dt.dropEffect='copy';
      if (pane.contains(e.target)) dropPoint=targetPoint(e);
      else marker.hidden=true;
    });
    on(pane,'dragleave',e=>{ if (!pane.contains(e.relatedTarget)) marker.hidden=true; });
    on(root,'dragend',()=>{marker.hidden=true;dropPoint=null;});
    on(root,'drop',e=>{
      e.preventDefault();
      marker.hidden=true;
      if (mode==='read' || !(pane.contains(e.target)||e.target===src)) return;
      focus=e.target===src?'source':'rich';
      const part=e.dataTransfer.getData(dragKey);
      if (components.includes(part)) command(part,true,dropPoint);
      else if (e.dataTransfer.files[0]) addImage(e.dataTransfer.files[0],dropPoint);
      dropPoint=null;
    });
    let syncFrame=0, scrollTarget;
    function syncScroll(from,to) {
      if (mode!=='split' || scrollTarget===from) return;
      scrollTarget=to;
      const ratio=from.scrollTop/Math.max(1,from.scrollHeight-from.clientHeight);
      to.scrollTop=ratio*Math.max(0,to.scrollHeight-to.clientHeight);
      cancelAnimationFrame(syncFrame);
      syncFrame=requestAnimationFrame(()=>{scrollTarget=null;});
    }
    on(pane,'scroll',()=>{ if (mode!=='source') {updateScroll();syncScroll(pane,src);} });
    on(src,'scroll',()=>syncScroll(src,pane));
    side.hidden=host.clientWidth>0 && host.clientWidth<610;
    src.value=doc.data;
    render(doc.data);
    setMode('rich');
    return {
      dispose(){ disposed=true; abort.abort(); cancelAnimationFrame(syncFrame); root.remove(); },
      undo,redo,command,saved(){lastType='';lastTime=0;}
    };
  }
  XB.markdown={seed,blank:()=>'',mount};
})();

