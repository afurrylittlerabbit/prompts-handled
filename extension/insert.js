// Runs in the page itself so it can talk to Claude's own text editor.
(() => {
  const focused = new WeakSet();
  let lastBox = null;
  let put = null;                 // { el, texts } prompts that were all there was in this box. While one of them still is, the next prompt replaces it
  let swapped = null;             // { el, doc, text } what a better version took the place of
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
    return ranked[0][0] > 0 || (ranked.length === 1 && ranked[0][1].isContentEditable) ? ranked[0][1] : null;
  }

  // 1. The editor's own insert: one paragraph per line, one undo step, any length.
  function viaEditor(el, text) {
    const view = el.editor?.view;
    const para = view?.state?.schema?.nodes?.paragraph;
    if (!para) return false;
    const { doc, schema, selection } = view.state;
    const Slice = doc.slice(0, 0).constructor;
    const nodes = text.split('\n').map((line) => para.create(null, line ? schema.text(line) : null));
    // Something is already typed: it stays, and the prompt starts on its own line below it. Selected words are replaced.
    const again = mine(el) && (selection.empty || read(el) === squash(doc.textBetween(selection.from, selection.to, ' '))), below = !again && selection.empty && doc.textContent.trim() !== '';
    if (below) {      // after the last block, never inside a list, quote or code block
      const last = doc.lastChild, size = doc.content.size, tr = view.state.tr;
      tr.replaceWith(last.type === para && !last.content.size ? size - last.nodeSize : size, size, [para.create(), ...nodes]);
      return show(view, tr.setSelection(selection.constructor.near(tr.doc.resolve(tr.doc.content.size), -1)));
    }
    const atEnd = !focused.has(el);
    const from = again ? 1 : atEnd ? doc.content.size - 1 : selection.from;
    const to = again ? doc.content.size - 1 : atEnd ? doc.content.size - 1 : selection.to;
    const slice = new Slice(doc.content.constructor.from(nodes), 1, 1);
    const tr = view.state.tr.replaceRange(from, to, slice);
    const end = tr.mapping.map(to, 1);
    tr.setSelection(selection.constructor.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1));
    return show(view, tr);
  }
  // For Optimize, where the new text takes the place of everything in the box, in one undo step. `back` brings the old text back with its lists and all.
  function swapAll(el, text, back) {
    const view = el.editor?.view, para = view?.state?.schema?.nodes?.paragraph;
    if (!para) return false;
    const { doc, schema, selection, tr } = view.state, old = back && swapped?.el === el && swapped.doc.type.schema === schema ? swapped.doc : null;
    if (!back) swapped = { el, doc, text: read(el) };
    tr.replaceWith(0, doc.content.size, old ? old.content : text.split('\n').map((line) => para.create(null, line ? schema.text(line) : null)));
    return show(view, tr.setSelection(selection.constructor.near(tr.doc.resolve(tr.doc.content.size), -1)));
  }
  // The box only scrolls to the cursor once it has the focus.
  function show(view, tr) { view.dispatch(tr); view.focus(); view.dispatch(view.state.tr.scrollIntoView()); return true; }

  // 2. The browser's own typing commands, if Claude ever changes editor.
  async function viaTyping(el, text, swap = false) {
    if (swap && el.isContentEditable && ![...el.children].every((c) => c.tagName === 'P')) return false;      // it couldn't be emptied safely
    const picked = squash(String(getSelection())), again = swap || mine(el) && (!picked || picked === read(el)) && [...el.children].every((c) => c.tagName === 'P'), typed = !again && read(el) !== '' && getSelection().isCollapsed, first = typed || !focused.has(el);
    el.focus();
    await pause(50);                             // let the editor put its cursor back
    if (again) { if (el.select) el.select(); else getSelection().selectAllChildren(el); document.execCommand('delete'); await pause(20); }
    if (swap && !text) return true;              // back to an empty box
    const spot = getSelection();
    if (el.isContentEditable && (first || !el.contains(spot.anchorNode) || spot.anchorNode === el)) {
      spot.selectAllChildren(el.lastElementChild ?? el);
      spot.collapseToEnd();
      await pause(20);
    }
    if (!el.isContentEditable) { if (typed) { el.setSelectionRange(el.value.length, el.value.length); text = `\n\n${text}`; } return document.execCommand('insertText', false, text); }
    if (typed) { document.execCommand('insertParagraph'); document.execCommand('insertParagraph'); }
    text.split('\n').forEach((line, i) => {
      if (i) document.execCommand('insertParagraph');
      if (line) document.execCommand('insertText', false, line);
    });
    return true;
  }

  const mine = (el) => put?.el === el && put.texts.has(read(el));
  const squash = (s) => s.replace(/[\s\u200b\ufeff]+/g, '');
  const read = (el) => squash(el.value ?? el.textContent);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  // `swap` puts the text in place of everything in the box, and `back` takes that back. widget.js has just read the box and made sure the person wants that.
  async function insert(text, { swap = false, back = false } = {}) {
    const el = findBox();
    if (!el) return 'no-box';
    const want = back && swapped?.el === el ? swapped.text : squash(text);
    const before = read(el);
    const landed = async () => { await pause(60); return el.isConnected && (swap ? read(el) === want : read(el).includes(want)); };
    const whole = before === '' || mine(el);
    const remember = () => {
      if (read(el) !== want) return;
      if (back) { if (put?.el === el && put.theirs) put.texts.delete(want); return; }      // the person's own message again, never ours, even when the prompt had the same words
      if (!whole && !swap) return;
      if (put?.el !== el) put = { el, texts: new Set() };
      put.texts.add(want);
      if (swap) put.theirs = !whole;      // whose text the swap took the place of
    };
    try { if ((swap ? swapAll(el, text, back) : viaEditor(el, text)) && await landed()) { remember(); return 'ok'; } } catch (e) { console.warn('[Prompts Handled]', e); }
    // Only try again if the first way changed nothing, so text is never doubled.
    if (read(el) !== before) return 'failed';
    try { if (await viaTyping(el, text, swap) && await landed()) { remember(); return 'ok'; } } catch (e) { console.warn('[Prompts Handled]', e); }
    return 'failed';
  }

  // widget.js asks which box this is, so there is only one opinion about it.
  document.addEventListener('prompt-library:find', () => findBox()?.dispatchEvent(new CustomEvent('prompt-library:box')));
  document.addEventListener('prompt-library:insert', async (e) => {
    const { id, text, ...how } = JSON.parse(e.detail);
    const result = await insert(text, how);
    document.dispatchEvent(new CustomEvent('prompt-library:result', { detail: JSON.stringify({ id, result }) }));
  });
})();
