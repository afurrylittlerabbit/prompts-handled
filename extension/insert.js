// Runs in the page itself so it can talk to Claude's own text editor.
(() => {
  const focused = new WeakSet();
  let lastBox = null;
  const isBox = (el) => el?.matches?.('[contenteditable="true"], textarea');
  addEventListener('focusin', (e) => {
    if (isBox(e.target)) { focused.add(e.target); lastBox = e.target; }
  }, true);

  function findBox() {
    const usable = [...document.querySelectorAll('[contenteditable="true"], textarea')].filter((el) => {
      if (el.disabled || el.readOnly || el.closest('[aria-hidden="true"], [inert]')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });
    const score = (el) => {
      const label = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''}`.toLowerCase();
      let s = 0;
      if (label.includes('prompt to claude')) s += 10;
      if (el.dataset.testid === 'chat-input') s += 8;
      if (/\b(prompt|message|reply)\b/.test(label)) s += 4;
      if (el === lastBox) s += 3;
      return s;
    };
    const ranked = usable.map((el) => [score(el), el]).sort((a, b) => b[0] - a[0]);
    if (!ranked.length) return null;
    return ranked[0][0] > 0 || ranked.length === 1 ? ranked[0][1] : null;
  }

  // 1. The editor's own insert: one paragraph per line, one undo step, any length.
  function viaEditor(el, text) {
    const view = el.editor?.view;
    const para = view?.state?.schema?.nodes?.paragraph;
    if (!para) return false;
    const { doc, schema, selection } = view.state;
    const Slice = doc.slice(0, 0).constructor;
    const nodes = text.split('\n').map((line) => para.create(null, line ? schema.text(line) : null));
    const slice = new Slice(doc.content.constructor.from(nodes), 1, 1);
    const atEnd = !focused.has(el);
    const from = atEnd ? doc.content.size - 1 : selection.from;
    const to = atEnd ? doc.content.size - 1 : selection.to;
    const tr = view.state.tr.replaceRange(from, to, slice);
    const end = tr.mapping.map(to, 1);
    tr.setSelection(selection.constructor.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1));
    view.dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }

  // 2. The browser's own typing commands, if Claude ever changes editor.
  async function viaTyping(el, text) {
    const first = !focused.has(el);
    el.focus();
    await pause(50);                             // let the editor put its cursor back
    const spot = getSelection();
    if (el.isContentEditable && (first || !el.contains(spot.anchorNode) || spot.anchorNode === el)) {
      spot.selectAllChildren(el.lastElementChild ?? el);
      spot.collapseToEnd();
      await pause(20);
    }
    if (!el.isContentEditable) return document.execCommand('insertText', false, text);
    text.split('\n').forEach((line, i) => {
      if (i) document.execCommand('insertParagraph');
      if (line) document.execCommand('insertText', false, line);
    });
    return true;
  }

  const squash = (s) => s.replace(/[\s\u200b\ufeff]+/g, '');
  const read = (el) => squash(el.value ?? el.textContent);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  async function insert(text) {
    const el = findBox();
    if (!el) return 'no-box';
    const want = squash(text);
    const before = read(el);
    const landed = async () => { await pause(60); return el.isConnected && read(el).includes(want); };
    try { if (viaEditor(el, text) && await landed()) return 'ok'; } catch (e) { console.warn('[Prompts Handled]', e); }
    // Only try again if the first way changed nothing, so text is never doubled.
    if (read(el) !== before) return 'failed';
    try { if (await viaTyping(el, text) && await landed()) return 'ok'; } catch (e) { console.warn('[Prompts Handled]', e); }
    return 'failed';
  }

  document.addEventListener('prompt-library:insert', async (e) => {
    const { id, text } = JSON.parse(e.detail);
    const result = await insert(text);
    document.dispatchEvent(new CustomEvent('prompt-library:result', { detail: JSON.stringify({ id, result }) }));
  });
})();
