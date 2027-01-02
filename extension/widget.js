// The small bar above Claude's message box: open what is typed there in the library, to have Claude optimize it or to save it.
// This file decides where the bar is and when it shows, and puts a message back. The library itself is in library.js, which hands over what is needed here as `lib`.
//
// Until a button is pressed it only looks at whether anything is typed. The text is read at that press, and nothing is kept or sent before it.

// A press that moves is a drag: of the bar here, and of the library in library.js. `begin` gives back what to do while it moves and once it is over, or nothing when this press isn't for dragging.
const PLDrag = (el, begin) => {
  let from = null, moved = false;
  const over = (ok) => { const was = from; from = null; if (was && moved) was.end(ok); setTimeout(() => { moved = false; }, 0); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary) return;
    const on = begin(e);
    moved = false; from = on && { x: e.clientX, y: e.clientY, ...on };
    if (from) el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('mousedown', (e) => { if (from) e.preventDefault(); });      // leaves the cursor where it is, and selects nothing
  el.addEventListener('pointermove', (e) => {
    if (!from || !e.isPrimary) return;
    if (!e.buttons) return over(true);      // let go where nobody saw it
    const x = e.clientX - from.x, y = e.clientY - from.y;
    if (!moved && Math.hypot(x, y) < 5) return;      // a hand that shakes a little is still pressing, not dragging
    moved = true; from.move(x, y);
  });
  el.addEventListener('pointerup', () => over(true)); el.addEventListener('pointercancel', () => over(false));
  el.addEventListener('click', (e) => { if (moved) { moved = false; e.stopImmediatePropagation(); } }, true);      // letting go is not a click
};

const PLWidget = (lib) => {
  const { h, btn, root } = lib, host = root.host;
  const GAP = 8, EDGE = 8;        // room between the bar and the message box, and to the sides of the window
  let box = null, frame = null;   // Claude's message box, and the border people see around it
  let place = null;               // where the person dragged the bar: { x, y, below }, counted from the message box. Nothing when it was never moved
  let spot = { right: 0, top: 0 };      // where the bar is now
  let card = null;                // the short message by the bar: { text, action }
  let typed = false, shown = false;

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    /* No size of its own, so nothing outside the bar and the card ever catches a click. Low enough to stay under Claude's own windows and menus. */
    .widget{position:fixed;top:0;left:0;width:0;height:0;z-index:30}
    .w-bar,.w-card{position:absolute;background:var(--bg);border:1px solid var(--edge);box-shadow:0 4px 16px #0003}
    .w-bar{display:flex;gap:2px;width:max-content;padding:2px;border-radius:10px;user-select:none;-webkit-user-select:none}
    .w-bar button{min-height:32px;padding:4px 10px;border-color:transparent;background:transparent;font-weight:600;font-size:13px}.w-bar button:hover{background:var(--hover)}
    .w-bar .w-mark{width:32px;padding:0;display:grid;place-items:center}.w-mark .tile{fill:var(--main)}.w-mark .lines{stroke:var(--on);stroke-width:3;stroke-linecap:round}
    .w-bar .w-grip{width:32px;padding:0;cursor:grab;touch-action:none}.w-bar .w-drag{touch-action:none}.w-moving .w-bar button{cursor:grabbing}
    .w-grip::before{content:"";width:9px;height:15px;background:radial-gradient(circle,var(--soft) 1.4px,transparent 1.9px) 0 0/5px 5px}
    .w-card{width:max-content;max-width:min(400px,calc(100vw - 16px));display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:10px;box-shadow:0 12px 40px #0004;overflow:auto}
    .w-card p{flex:0 1 auto;padding-block:4px}.w-card button{flex:none;min-height:32px;padding-block:3px;margin-right:-6px}
    @media(prefers-reduced-motion:no-preference){.w-card{animation:w-in .12s ease-out}@keyframes w-in{from{opacity:0}}}
  `);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];

  // ---------- the bar ----------
  const keepFocus = { mousedown: (e) => e.preventDefault() };      // a click on the bar leaves the cursor in the message box
  const grip = h('button', { type: 'button', className: 'w-grip', 'aria-label': 'Move this bar. Use the arrow keys, or press twice to put it back', title: 'Drag to move. Double-click to put it back' });
  const mark = h('button', { type: 'button', className: 'w-mark w-drag', 'aria-label': 'Open your prompts', 'aria-haspopup': 'dialog', title: 'Open your prompts' }, lib.mark());
  const addB = btn('Add to library', () => take('add'), '', { 'aria-haspopup': 'dialog' }), bestB = btn('Optimize', () => take('optimize'), '', { 'aria-haspopup': 'dialog', title: 'Have Claude turn this into a better prompt. Nothing is sent yet' });
  const bar = h('div', { className: 'w-bar', role: 'group', 'aria-label': 'Your message', on: keepFocus }, grip, mark, addB, bestB);
  const cardEl = h('div', { className: 'w-card', role: 'group', hidden: true }), live = h('div', { className: 'vh', role: 'status' });
  const el = h('div', { className: 'widget', hidden: true }, bar, cardEl, live);
  root.append(el);
  // Nothing typed: only our mark.
  function drawBar() { mark.hidden = typed; grip.hidden = addB.hidden = bestB.hidden = !typed; }

  // ---------- finding the message box ----------
  // insert.js decides which box it is, because that is where a prompt would go. Page events run at once, so the answer is there right after asking.
  let answer = null;
  document.addEventListener('prompt-library:box', (e) => { answer = e.target; }, true);
  function findBox() { answer = null; document.dispatchEvent(new CustomEvent('prompt-library:find')); return answer; }
  // The rounded border Claude draws around its editor and the buttons under it. Without one, the editor itself.
  function frameOf(inner) {
    const b = inner.getBoundingClientRect();
    let best = inner;
    for (let up = inner.parentElement; up && up !== document.body; up = up.parentElement) {
      const r = up.getBoundingClientRect(), s = getComputedStyle(up);
      if (r.width > b.width + 200 || r.height > b.height + 300) break;
      const seen = parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none' || !/^transparent$|[,/] ?0\)$/.test(s.backgroundColor);
      if (seen && parseFloat(s.borderTopLeftRadius) >= 6) best = up;
    }
    return best;
  }
  // Something of Claude's own is over the message box, or opened where the bar is.
  const LAYER = '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]';
  function covered() {
    if (document.querySelector('dialog:modal')) return true;
    const r = box.getBoundingClientRect(), top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    if (bottom - top < 8 || r.right < 8 || r.left > innerWidth - 8) return true;      // scrolled out of sight
    const at = (x, y) => document.elementsFromPoint(x, y).find((x) => x !== host), over = (x) => x && !frame.contains(x) && !x.contains(box);
    if ([.1, .5, .9].every((n) => over(at(r.left + r.width * n, (top + bottom) / 2)))) return true;
    const layer = shown && at(spot.right - bar.offsetWidth / 2, spot.top + bar.offsetHeight / 2)?.closest(LAYER);
    return !!layer && !layer.contains(box);
  }

  // ---------- following it ----------
  // Nothing runs while the page is still. Any sign of change looks at every frame for a moment, and goes on for as long as the box keeps moving.
  const LOOK = 250;
  let until = 0, ticking = false, checked = -1e9, lost = null, free = false;
  function kick() { until = performance.now() + LOOK; if (!ticking) { ticking = true; requestAnimationFrame(tick); } }
  function tick() {
    const now = performance.now();
    if (now - checked > LOOK * .8) check(now);
    if (arrange()) until = now + LOOK;
    if (now < until) requestAnimationFrame(tick); else ticking = false;
  }
  const around = new ResizeObserver(kick);
  function check(now = performance.now()) {
    checked = now;
    const next = findBox();
    // Claude swaps its box for a new one now and then. Waiting a moment stops the bar from blinking.
    if (!next) { lost ??= now; if (now - lost < LOOK * .6) return kick(); } else lost = null;
    if (next !== box) {
      box = next; around.disconnect();
      for (let up = box; up; up = up.parentElement) around.observe(up);      // also notices a sidebar that opens beside it
      if (box) page.observe(document.body, { attributes: true });
    }
    frame = box && frameOf(box);
    free = !!box && lib.closed() && !covered();
    const has = !!box && /[^\s\u200b\ufeff]/.test(box.value ?? box.textContent);
    if (has !== typed) { typed = has; drawBar(); }
    if (free) { if (host.isConnected) lib.look(); else lib.mount(); }      // mount() also puts it back when the page threw it out
  }
  // Puts the bar and the card where they belong. Gives back whether the bar moved.
  function arrange() {
    if (box && !frame.isConnected) return false;      // the next check finds the new one
    if (shown !== free) { shown = free; el.hidden = !free; }
    if (!shown) return false;
    const r = frame.getBoundingClientRect(), w = bar.offsetWidth, tall = bar.offsetHeight, wide = document.documentElement.clientWidth || innerWidth;
    let right = r.right + (place?.x ?? 0), top = place?.below ? r.bottom + GAP + place.y : r.top - GAP - tall + (place?.y ?? 0);
    if (!place && top < EDGE && r.bottom + GAP + tall <= innerHeight - EDGE) top = r.bottom + GAP;      // no room above
    right = Math.round(Math.max(Math.min(right, wide - EDGE), w + EDGE)); top = Math.round(Math.max(Math.min(top, innerHeight - tall - EDGE), EDGE));
    const moved = right !== spot.right || top !== spot.top;
    spot = { right, top };
    // Held by its right side, so it grows to the left.
    set(bar, { right: -right, top });
    if (!cardEl.hidden) {
      const above = top - GAP - EDGE, below = innerHeight - top - tall - GAP - EDGE, up = above >= 260 || above >= below, room = Math.max(up ? above : below, 120);
      set(cardEl, { right: -Math.min(Math.max(right, cardEl.offsetWidth + EDGE), wide - EDGE), ...(up ? { bottom: -Math.max(top - GAP, room + EDGE), top: null } : { top: Math.min(top + tall + GAP, innerHeight - EDGE - room), bottom: null }), maxHeight: Math.min(room, 520) });
    }
    return moved;
  }
  const set = (x, all) => { for (const [k, v] of Object.entries(all)) { const now = v == null ? 'auto' : `${Math.round(v)}px`; if (x.style[k] !== now) x.style[k] = now; } };

  const page = new MutationObserver(kick);
  page.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'aria-hidden', 'inert', 'hidden', 'open', 'disabled', 'readonly', 'contenteditable'] });
  for (const type of ['scroll', 'input', 'focusin', 'transitionrun', 'transitionend', 'animationend']) addEventListener(type, kick, { capture: true, passive: true });
  for (const type of ['resize', 'pageshow']) addEventListener(type, kick);
  document.addEventListener('visibilitychange', kick);
  for (const type of ['resize', 'scroll']) visualViewport?.addEventListener(type, kick);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', kick);

  // ---------- moving it ----------
  const placeIn = (p) => (Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: p.x, y: p.y, below: p.below === true } : null);
  // Counted from the side of the message box it is closest to, so it stays there while the box grows.
  function moveTo(right, top) {
    const r = frame.getBoundingClientRect(), tall = bar.offsetHeight, below = top + tall / 2 > (r.top + r.bottom) / 2;
    right = Math.max(Math.min(right, innerWidth - EDGE), bar.offsetWidth + EDGE); top = Math.max(Math.min(top, innerHeight - tall - EDGE), EDGE);
    place = { x: Math.round(right - r.right), y: Math.round(below ? top - r.bottom - GAP : top - r.top + GAP + tall), below };
    arrange();
  }
  let saving;
  function keepPlace() { clearTimeout(saving); saving = setTimeout(() => { try { (place ? chrome.storage.local.set({ widget: place }) : chrome.storage.local.remove('widget')).catch(() => {}); } catch { /* The extension was updated. */ } }, 200); }
  const dragBar = () => {
    if (!frame) return null;
    const from = { ...spot }, was = place;
    return { move(x, y) { el.classList.add('w-moving'); moveTo(from.right + x, from.top + y); }, end(ok) { el.classList.remove('w-moving'); if (ok) return keepPlace(); place = was; arrange(); } };
  };
  PLDrag(grip, dragBar); PLDrag(mark, dragBar);
  let gripAt = -1e9;
  grip.addEventListener('click', (e) => { const twice = e.timeStamp - gripAt < 500; gripAt = twice ? -1e9 : e.timeStamp; if (twice) { place = null; arrange(); keepPlace(); } });
  mark.addEventListener('click', () => lib.open());

  // ---------- the text ----------
  // With its lines as they are on screen. A list keeps its dashes or numbers, which the editor only draws.
  const linesOf = (x) => (/^[UO]L$/.test(x.tagName) ? [...x.children].map((li, i) => `${x.tagName === 'OL' ? `${(x.start || 1) + i}.` : '-'} ${(li.children.length ? [...li.children].map(linesOf).join('\n') : li.innerText).replace(/\n/g, '\n  ')}`).join('\n') : x.innerText.replace(/\n$/, ''));
  function read() {
    check();
    if (!box || lost) return '';
    return (box.value ?? (box.children.length ? [...box.children].map(linesOf).join('\n') : box.innerText)).replace(/\r\n?/g, '\n').trim();
  }
  // The library opens with it. Only a profile in the box is as good as nothing.
  function take(way) { const was = read(), text = lib.clean(was); if (text) lib.from(way, text, was); else say('Type your prompt in the chat first.'); }

  // ---------- what happened ----------
  // A short message by the bar. It never takes the focus, and stays while the mouse or the keyboard is on it.
  let hiding;
  function close() {
    const had = cardEl.contains(root.activeElement);
    clearTimeout(hiding); card = null; cardEl.hidden = true; live.textContent = '';
    if (had) box?.focus({ preventScroll: true });
  }
  function say(text, action, ms = action ? 10000 : 5000) {
    close();
    const mine = card = { text, action };
    cardEl.replaceChildren(h('p', {}, text), ...(action ? [btn(action.label, () => { close(); action.run(); })] : []));
    cardEl.hidden = false; kick(); live.textContent = text;
    const over = () => { if (card !== mine) return; if (cardEl.matches(':hover') || cardEl.contains(root.activeElement)) hiding = setTimeout(over, 1000); else close(); };
    hiding = setTimeout(over, ms);
  }
  // library.js has just put a prompt in place of the message.
  function replaced(before) { const after = read(); say('Your message was replaced.', { label: 'Undo', run: () => undo(before, after) }); }
  async function undo(before, after) {
    if (read() !== after) return say(`You changed the message after that, so it was left alone. To go back further, click in it and press ${lib.mod}+Z.`);
    if (await lib.put(before, { swap: true, back: true })) say('Your own message is back.');
  }

  // Keys pressed in here. library.js has already made sure that Claude's page doesn't get them.
  function key(e) {
    if (e.key === 'Escape') { if (!card) return; e.preventDefault(); if (!e.repeat) close(); }
    else if (root.activeElement === grip && /^Arrow/.test(e.key) && frame) { e.preventDefault(); const by = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; moveTo(spot.right + by[0], spot.top + by[1]); keepPlace(); }
  }

  drawBar();
  Promise.all([lib.ready, chrome.storage.local.get('widget').then((got) => { place = placeIn(got.widget); })]).then(kick, () => {});
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.widget) { place = placeIn(c.widget.newValue); kick(); } });      // moved in another tab
  return {
    el, key, findBox, read, replaced,
    update() { checked = -1e9; kick(); },      // the library opened or closed
    letGo() { if (el.contains(root.activeElement)) box?.focus({ preventScroll: true }); },      // the library is about to open. It gives the cursor back to what had it, and the bar is hidden by then
  };
};
