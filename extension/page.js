// A profile is one page of Markdown. This file shows it as ordinary headings and text, and turns what is on screen back into Markdown.
// blocks() and write() need no screen, so Node can test them. draw() and read() work on a page that can be typed in.
// The one rule: no word is ever lost. Whatever isn't understood, such as a table, stays as the text it is.
const PLPage = (() => {
  const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\S.*)$/;

  // ---------- Markdown to blocks ----------
  // { kind: 'head' | 'text' | 'item' | 'quote' | 'code', text, level, depth, number, lang }. A line break inside a block is \n.
  function blocks(md) {
    const out = [], lines = md.replace(/\r\n?/g, '\n').split('\n');
    let open = null, steps = [];      // the block the next line may still belong to, and how far each level of the list is indented
    const add = (b) => { out.push(b); open = b; if (b.kind !== 'item') steps = []; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m = line.match(/^ {0,3}(`{3,}|~{3,})([^`]*)$/);
      if (m) {
        const end = lines.findIndex((x, n) => n > i && x.trim().startsWith(m[1]) && !x.trim().slice(m[1].length).replaceAll(m[1][0], ''));
        if (end > i && lines.slice(i + 1, end).some((x) => x.trim())) { add({ kind: 'code', lang: m[2].trim(), text: lines.slice(i + 1, end).join('\n') }); open = null; i = end; continue; }
      }
      if (!line.trim()) { open = null; continue; }
      if ((m = line.match(/^(#{1,6})\s+(\S.*)$/))) { add({ kind: 'head', level: m[1].length, text: m[2].trimEnd() }); open = null; continue; }
      if ((m = line.match(LIST))) {
        const far = m[1].replace(/\t/g, '    ').length;
        while (steps.length && far < steps.at(-1)) steps.pop();
        if (!steps.length || far > steps.at(-1) + 1) steps.push(far);
        add({ kind: 'item', depth: Math.min(steps.length - 1, 3), number: /\d/.test(m[2]) ? parseInt(m[2], 10) : null, text: m[3].trimEnd() });
        continue;
      }
      if (open?.kind === 'item' && /^\s{2,}/.test(line)) { open.text += `\n${line.trim()}`; continue; }
      if ((m = line.match(/^ {0,3}> ?(.*)$/))) { if (open?.kind === 'quote') open.text += `\n${m[1]}`; else add({ kind: 'quote', text: m[1] }); continue; }
      if (open?.kind === 'text') open.text += `\n${line.trimEnd()}`; else add({ kind: 'text', text: line.trimEnd() });
    }
    return out;
  }

  // ---------- blocks to Markdown ----------
  function write(list) {
    let out = '', last = null, next = [];      // next: the number that follows, for each level of a numbered list
    for (const b of list) {
      const text = b.kind === 'code' ? b.text : b.text.replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, '');
      if (!text.trim()) continue;
      let s = text;
      if (b.kind !== 'item') next = [];
      if (b.kind === 'head') s = `${'#'.repeat(b.level)} ${text.replace(/\s*\n\s*/g, ' ').trim()}`;
      if (b.kind === 'quote') s = text.split('\n').map((x) => `> ${x}`.trimEnd()).join('\n');
      if (b.kind === 'code') { const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1))); s = `${fence}${b.lang ?? ''}\n${text}\n${fence}`; }
      if (b.kind === 'item') {
        next.length = Math.min(next.length, b.depth + 1);
        const n = b.number == null ? null : next[b.depth] ?? b.number, pad = '   '.repeat(b.depth);
        next[b.depth] = n == null ? undefined : n + 1;
        s = `${pad}${n == null ? '-' : `${n}.`} ${text.trim().split('\n').filter((x) => x.trim()).map((x) => x.trim()).join(`\n${pad}   `)}`;
      }
      out += (out ? (b.kind === 'item' && last === 'item' ? '\n' : '\n\n') : '') + s;
      last = b.kind;
    }
    return out;
  }

  // ---------- words in bold, in italics and in code ----------
  const STYLED = /(`+)([^`\n]+)\1(?!`)|\*\*(?=\S)([^\n]+?)(?<=\S)\*\*(?!\*)|(?<![\w*])\*(?=[^\s*])([^\n]+?)(?<=[^\s*])\*(?![\w*])/g;
  function inline(text) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(STYLED)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      out.push(m[1] ? { tag: 'code', inner: [m[2]] } : { tag: m[3] != null ? 'b' : 'i', inner: inline(m[3] ?? m[4]) });
      at = m.index + m[0].length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  }
  // Pieces of text with their styles, back to one line of Markdown. Spaces go outside the marks, or the marks wouldn't count.
  function marked(runs) {
    const same = (a, b) => a && a.b === b.b && a.i === b.i && a.c === b.c, joined = [];
    for (const r of runs.flatMap((r) => r.text.split(/(\n)/).filter(Boolean).map((text) => (text === '\n' ? { text } : { ...r, text })))) if (same(joined.at(-1), r) && r.text !== '\n' && joined.at(-1).text !== '\n') joined.at(-1).text += r.text; else joined.push({ ...r });
    return joined.map(({ text, b, i, c }) => {
      const [, before, core, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/), sign = c ? '`' : `${b ? '**' : ''}${i ? '*' : ''}`;
      return core && sign ? before + sign + core + [...sign].reverse().join('') + after : text;
    }).join('');
  }

  // ---------- on screen ----------
  const el = (tag, kids = []) => { const e = document.createElement(tag); e.append(...kids); return e; };
  const nodes = (parts) => parts.flatMap((p) => (typeof p !== 'string' ? [el(p.tag, nodes(p.inner))] : p.split(/(\n)/).filter(Boolean).map((x) => (x === '\n' ? el('br') : x))));
  const styled = (text) => nodes(inline(text));
  // `isNew(text)` says which blocks to mark as just changed by Claude.
  function draw(md, isNew = null) {
    const out = [];
    for (const b of blocks(md)) {
      let e;
      if (b.kind === 'item') {
        const tag = b.number == null ? 'UL' : 'OL', was = out.at(-1);
        e = el('li', styled(b.text));
        if (b.depth) e.dataset.depth = b.depth;
        if (was?.tagName === tag && Number(was.lastChild.dataset.depth ?? 0) === b.depth) was.append(e);
        else { const list = el(tag, [e]); if (tag === 'OL') list.start = b.number; out.push(list); }
      } else {
        e = b.kind === 'code' ? el('pre', [b.text]) : el({ head: `h${b.level}`, text: 'p', quote: 'blockquote' }[b.kind], styled(b.text));
        if (b.lang) e.dataset.lang = b.lang;
        out.push(e);
      }
      if (isNew?.(write([b]))) e.classList.add('fresh');
    }
    return out;
  }

  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|SECTION|ARTICLE|TABLE|TBODY|THEAD|TR|TD|TH|HR|DL|DT|DD|FIGURE|HEADER|FOOTER|MAIN|DETAILS|SUMMARY)$/;
  // Reads whatever the browser made of the typing. Anything unknown counts as plain text.
  function read(root) {
    const out = [];
    let runs = [], as = null;
    const clean = (s) => s.replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '');
    const flush = () => {
      if (runs.at(-1)?.text === '\n') runs.pop();      // the break a browser keeps at the end of a line that is empty
      const text = as?.kind === 'code' ? runs.map((r) => r.text).join('') : marked(runs);
      if (text.trim()) out.push({ kind: 'text', ...as, text });
      runs = [];
    };
    const walk = (node, style) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { if (n.data) runs.push({ ...style, text: clean(n.data) }); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName;
        if (tag === 'BR') { runs.push({ text: '\n' }); continue; }
        if (!BLOCK.test(tag)) { walk(n, as?.kind === 'code' || as?.kind === 'head' ? style : { ...style, ...(/^(B|STRONG)$/.test(tag) && { b: true }), ...(/^(I|EM)$/.test(tag) && { i: true }), ...(tag === 'CODE' && { c: true }) }); continue; }
        flush();
        const was = as;
        if (/^H[1-6]$/.test(tag)) as = { kind: 'head', level: Number(tag[1]) };
        else if (tag === 'BLOCKQUOTE') as = { kind: 'quote', box: n };
        else if (tag === 'PRE') as = { kind: 'code', lang: n.dataset.lang ?? '', box: n };
        else if (tag === 'LI') {
          let deep = Number(n.dataset.depth ?? 0), up = n.parentElement;
          const list = up, nth = [...list.children].filter((x) => x.tagName === 'LI').indexOf(n);
          for (up = up?.parentElement; up && up !== root; up = up.parentElement) if (/^(UL|OL)$/.test(up.tagName)) deep++;
          as = { kind: 'item', box: n, depth: Math.min(deep, 3), number: list?.tagName === 'OL' ? (list.start || 1) + nth : null };
        } else if (!/^(quote|code|item)$/.test(as?.kind)) as = null;
        walk(n, style);
        flush();
        as = was;
      }
    };
    walk(root, {});
    flush();
    // Lines inside one quote, one list item or one piece of code stay together.
    const joined = [];
    for (const b of out) { const a = joined.at(-1); if (b.box && a?.box === b.box) a.text += `\n${b.text}`; else joined.push(b); }
    return write(joined);
  }

  return { blocks, write, inline, marked, draw, read };
})();
if (typeof module !== 'undefined') module.exports = PLPage;
