// The small bar above Claude's message box: add what is typed there to the library, or let Claude optimize it first.
// This file decides where the bar is, when it shows and what its card says. Prompts, saving and Claude stay in library.js, which hands over what is needed here as `lib`.
//
// Until a button is pressed it only looks at whether anything is typed. The text is read at that press, and nothing is kept or sent before it.
const PLWidget = (lib) => {
  const { h, btn, root } = lib, host = root.host;
  const GAP = 8, EDGE = 8;        // room between the bar and the message box, and to the sides of the window
  let box = null, frame = null;   // Claude's message box, and the border people see around it
  let place = null;               // where the person dragged the bar: { x, y, below }, counted from the message box. Nothing when it was never moved
  let spot = { right: 0, top: 0 };      // where the bar is now
  let card = null;                // what the card shows: { kind: add | run | done | wrong | said, ... }
  let back = null;                // what had the focus before the card opened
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
    .w-card{width:min(464px,calc(100vw - 16px));display:flex;flex-direction:column;gap:11px;padding:14px 16px;border-radius:14px;box-shadow:0 12px 40px #0004;overflow:auto;overscroll-behavior:contain}.w-card:focus{outline:none}.w-card>*{flex:none}
    .w-card.w-said{width:max-content;max-width:min(400px,calc(100vw - 16px));padding:8px 14px;border-radius:10px;flex-direction:row;align-items:center;gap:10px}.w-said p{flex:0 1 auto;padding-block:4px}.w-said button{min-height:32px;padding-block:3px;margin-right:-6px}
    .w-card .w-text{flex:0 1 auto;min-height:72px;overflow:auto;padding:10px 12px;border-radius:8px;background:var(--rail);line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
    .w-state{display:flex;align-items:center;gap:10px}.w-state b{flex:1;font-weight:600}
    .w-acts{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}.w-card .notice{padding:0;border:0;background:none}.w-card .notice p{flex-basis:100%}
    @media(prefers-reduced-motion:no-preference){.w-card{animation:w-in .12s ease-out}@keyframes w-in{from{opacity:0}}}
  `);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];

  // ---------- the bar ----------
  const keepFocus = { mousedown: (e) => e.preventDefault() };      // a click on the bar leaves the cursor in the message box
  const grip = h('button', { type: 'button', className: 'w-grip', 'aria-label': 'Move this bar. Use the arrow keys, or press twice to put it back', title: 'Drag to move. Double-click to put it back' });
  const mark = h('button', { type: 'button', className: 'w-mark w-drag', 'aria-label': 'Prompts Handled: add or optimize what you type', title: 'Prompts Handled' }, lib.mark());
  const logo = h('span', { className: 'w-mark', 'aria-hidden': 'true' }, lib.mark());
  const addB = btn('Add to library', () => add(), '', { 'aria-haspopup': 'dialog' }), bestB = btn('Optimize', () => optimize(), '', { 'aria-haspopup': 'dialog', title: 'Claude writes a better version. You decide whether to use it' });
  const bar = h('div', { className: 'w-bar', role: 'group', 'aria-label': 'Your message', on: keepFocus }, grip, mark, logo, addB, bestB);
  const cardEl = h('div', { className: 'w-card', role: 'dialog', tabIndex: -1, hidden: true }), live = h('div', { className: 'vh', role: 'status' });
  const el = h('div', { className: 'widget', hidden: true }, bar, cardEl, live);
  root.append(el);
  // Nothing typed: only our mark. With a card open: no buttons, so there is never a second Add to library beside the card's own.
  function drawBar() {
    const open = !!card && card.kind !== 'said';
    grip.hidden = !open && !typed; mark.hidden = open || typed; logo.hidden = !open; addB.hidden = bestB.hidden = open || !typed;
  }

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
    if (has !== typed) { typed = has; drawBar(); if (card?.hint) close(); }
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
  function draggable(handle) {
    let from = null, moved = false;
    handle.addEventListener('pointerdown', (e) => { if (e.button || !e.isPrimary || !frame) return; moved = false; from = { x: e.clientX, y: e.clientY, ...spot, place }; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener('pointermove', (e) => {
      if (!from || !e.isPrimary) return;
      const x = e.clientX - from.x, y = e.clientY - from.y;
      if (!moved && Math.hypot(x, y) < 5) return;      // a hand that shakes a little is still pressing, not dragging
      moved = true; el.classList.add('w-moving'); moveTo(from.right + x, from.top + y);
    });
    const end = (e) => { if (!from) return; if (e.type === 'pointercancel' && moved) { place = from.place; arrange(); } else if (moved) keepPlace(); from = null; el.classList.remove('w-moving'); };
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
    handle.addEventListener('click', (e) => { if (moved) { moved = false; e.stopImmediatePropagation(); } }, true);      // letting go is not a click
  }
  draggable(grip); draggable(mark);
  let gripAt = -1e9;
  grip.addEventListener('click', (e) => { const twice = e.timeStamp - gripAt < 500; gripAt = twice ? -1e9 : e.timeStamp; if (twice) { place = null; arrange(); keepPlace(); } });
  mark.addEventListener('click', () => nothing());

  // ---------- the text ----------
  // With its lines as they are on screen. A list keeps its dashes or numbers, which the editor only draws.
  const linesOf = (x) => (/^[UO]L$/.test(x.tagName) ? [...x.children].map((li, i) => `${x.tagName === 'OL' ? `${(x.start || 1) + i}.` : '-'} ${(li.children.length ? [...li.children].map(linesOf).join('\n') : li.innerText).replace(/\n/g, '\n  ')}`).join('\n') : x.innerText.replace(/\n$/, ''));
  function read() {
    check();
    if (!box || lost) return '';
    return (box.value ?? (box.children.length ? [...box.children].map(linesOf).join('\n') : box.innerText)).replace(/\r\n?/g, '\n').trim();
  }
  const nothing = () => { say('Type your prompt in the chat first. Then add it to your library or optimize it here.'); card.hint = true; };      // goes away as soon as something is typed

  // ---------- the card ----------
  let hiding;
  function open(next) {
    clearTimeout(hiding);
    if (!card || card.kind === 'said') { const now = root.activeElement; back = now && el.contains(now) && !cardEl.contains(now) ? now : document.activeElement === host ? back : document.activeElement; }
    card = next; draw(true); kick();
  }
  function close() {
    const had = cardEl.contains(root.activeElement);
    clearTimeout(hiding); card = null; draw();
    if (had && back?.isConnected) back.focus({ preventScroll: true });
  }
  // A short message by the bar. It never takes the focus, and stays while the mouse or the keyboard is on it.
  function say(text, action, ms = action ? 10000 : 5000) {
    if (cardEl.contains(root.activeElement)) close();
    clearTimeout(hiding);
    const mine = card = { kind: 'said', text, action };
    draw(); kick(); live.textContent = text;
    const over = () => { if (card !== mine) return; if (cardEl.matches(':hover') || cardEl.contains(root.activeElement)) hiding = setTimeout(over, 1000); else close(); };
    hiding = setTimeout(over, ms);
  }
  function draw(focus = false) {
    const c = card, had = cardEl.contains(root.activeElement);
    drawBar(); live.textContent = '';
    cardEl.hidden = !c; if (!c) return cardEl.replaceChildren();
    const title = (text) => h('h3', { id: 'w-title' }, text), acts = (...all) => h('div', { className: 'w-acts' }, all), text = (words, label) => h('div', { className: 'w-text', tabIndex: 0, role: 'region', 'aria-label': label }, words);
    cardEl.className = `w-card${c.kind === 'said' ? ' w-said' : ''}`;
    cardEl.replaceChildren(...{
      said: () => [h('p', {}, c.text), c.action && btn(c.action.label, () => { close(); c.action.run(); })],
      add: () => (c.twin ? [title('You already have this prompt'), h('p', {}, `It's saved as "${c.twin.title}" in ${c.twin.folder}.`), acts(btn('OK', leave, 'main'))] : [title('Add to your library'),
        h('label', {}, 'Name', h('input', { id: 'w-name', value: c.name, autocomplete: 'off', on: { input: (e) => { c.name = e.target.value; } } })),
        lib.folders().length ? h('label', {}, 'Folder', h('select', { id: 'w-folder', on: { change: (e) => { c.folder = e.target.value; } } }, lib.folders().map((f) => h('option', { value: f.id, selected: f.id === c.folder }, f.name)))) : h('p', { className: 'sub' }, 'It goes in a new folder called "My prompts".'),
        c.problem && h('p', { className: 'err', role: 'alert' }, c.problem),
        acts(btn('Cancel', leave, 'quiet'), btn('Save', () => save(c), 'main'))]),
      run: () => [h('div', { className: 'w-state' }, h('span', { className: 'dot' }), h('b', { id: 'w-title' }, lib.doing(c)), btn('Stop', stop)), c.text && text(c.text, 'The new version so far'), h('p', { className: 'sub' }, lib.uses())],
      done: () => [title('Optimized by Claude'), c.warn && h('p', { className: 'err', role: 'alert' }, 'You changed your message after you pressed Optimize. Replacing it puts this in place of what is there now.'),
        text(c.text, 'The new version'), (c.note || c.front) && h('p', { className: 'sub' }, [c.note, c.front && 'The profile that is in your message stays in front of it.'].filter(Boolean).join(' ')),
        acts(btn('Keep mine', close, 'quiet'), c.added ? h('span', { className: 'sub w-added' }, `Added to ${c.added}`) : btn('Add to library', () => openAdd(c.text, c.title, c)), btn(c.warn ? 'Replace it anyway' : 'Replace my message', () => use(c), 'main'))],
      wrong: () => [title(c.title), c.notice, acts(btn('Close', close, 'quiet'), btn('Try again', () => { close(); optimize(); }))],
    }[c.kind]().filter(Boolean));
    cardEl.setAttribute('role', c.kind === 'said' ? 'group' : 'dialog'); cardEl.setAttribute('aria-labelledby', c.kind === 'said' ? '' : 'w-title');
    if (!focus && !had) return;
    const name = root.getElementById('w-name');
    (name ?? cardEl).focus({ preventScroll: true }); if (focus) name?.select();
  }
  // Escape, Cancel and OK. Adding Claude's version goes back to that version.
  function leave() { if (card?.kind === 'run') return stop(); if (card?.from) return open(card.from); close(); }

  // ---------- add to library ----------
  function add() { const text = lib.clean(read()); if (!text) return nothing(); openAdd(text, lib.firstWords(text)); }
  const openAdd = (text, name, from = null) => open({ kind: 'add', text, name: name || lib.firstWords(text), folder: lib.folder(), twin: lib.saved(text), from });
  async function save(c) {
    if (c.busy) return;
    c.busy = true;
    const got = await lib.save(c.name, c.text, c.folder);
    c.busy = false;
    if (card !== c) return;
    if (!got.ok) { Object.assign(c, { problem: got.problem, twin: got.twin, folder: got.folder ?? c.folder }); if (c.problem || c.twin) draw(true); return; }
    if (c.from) { c.from.added = got.place; open(c.from); live.textContent = `Added to ${got.place}`; } else { close(); say(`Added to ${got.place}`); }
  }

  // ---------- optimize ----------
  let asking = false;
  async function optimize() {
    const was = read(), text = lib.clean(was);
    if (!text) return nothing();
    if (asking || card?.run) return;
    asking = true;
    // A profile in the message stays here. It goes back in front of what Claude wrote.
    const front = text === was ? '' : was.endsWith(text) ? was.slice(0, -text.length) : `${(was.match(/<(business|profile)>[\s\S]*?<\/\1>/g) ?? []).join('\n\n')}\n\n`;
    const c = { kind: 'run', was, front, text: '', since: Date.now() };
    const got = await lib.optimize(text, {
      tick() { const line = card === c && root.getElementById('w-title'); if (line) line.textContent = lib.doing(c); },
      text(t) { c.text = t; if (card !== c) return; const now = cardEl.querySelector('.w-text'); if (!t) return; if (!now) return draw(); const low = now.scrollHeight - now.scrollTop - now.clientHeight < 40; now.textContent = t; if (low) now.scrollTop = now.scrollHeight; },
      failed(notice) { c.run = null; if (card !== c) return; if (notice) open({ kind: 'wrong', title: "Your message wasn't changed", notice }); else close(); },
      done(a) {
        Object.assign(c, { run: null, kind: 'done', text: a.prompt, title: a.title, note: a.note, seen: was });
        changed(c);
        if (card === c) { draw(); live.textContent = 'Claude wrote a new version. Read it, then choose what to do with it.'; }
      },
    }, optimize);
    asking = false;
    if (got?.notice) open({ kind: 'wrong', title: 'Nothing was sent', notice: got.notice });
    if (got?.run) { c.run = got.run; open(c); live.textContent = 'Claude is working on it'; }
  }
  function stop() { card.run?.stop(); close(); say('Stopped. Your message is as it was.'); }
  // What was typed in the meantime is never replaced without saying so first. An empty box has nothing to lose.
  function changed(c) { const now = read(); if (!now || now === c.seen) return false; Object.assign(c, { seen: now, warn: true, warnedAt: performance.now() }); return true; }
  async function use(c) {
    if (c.busy || performance.now() - c.warnedAt < 600) return;      // the second half of a double press
    if (changed(c)) return draw();
    c.busy = true;
    const before = read(), ok = await lib.put(c.front + c.text, { swap: true });      // read and put in one go, so nothing can be typed in between
    c.busy = false;
    if (!ok) return;      // library.js copied it and said so. The card stays, so nothing is lost
    const after = read();
    if (card === c) close();
    say('Your message was replaced.', { label: 'Undo', run: () => undo(before, after) });
  }
  async function undo(before, after) {
    if (read() !== after) return say(`You changed the message after that, so it was left alone. To go back further, click in it and press ${lib.mod}+Z.`);
    if (await lib.put(before, { swap: true, back: true })) say('Your own message is back.');
  }

  // Keys pressed in here. library.js has already made sure that Claude's page doesn't get them.
  function key(e) {
    const on = root.activeElement;
    if (e.key === 'Escape') { if (!card) return; e.preventDefault(); if (!e.repeat) leave(); }
    else if (on === grip && /^Arrow/.test(e.key) && frame) { e.preventDefault(); const by = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; moveTo(spot.right + by[0], spot.top + by[1]); keepPlace(); }
    else if (on?.id === 'w-name' && e.key === 'Enter') { e.preventDefault(); if (!e.repeat) save(card); }
  }

  drawBar();
  Promise.all([lib.ready, chrome.storage.local.get('widget').then((got) => { place = placeIn(got.widget); })]).then(kick, () => {});
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.widget) { place = placeIn(c.widget.newValue); kick(); } });      // moved in another tab
  // `update` is for when the library opens or closes.
  return { el, key, update() { checked = -1e9; kick(); } };
};
