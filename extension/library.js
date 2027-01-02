(() => {
  const isMac = /mac/i.test(navigator.platform);
  const MOD = isMac ? 'Cmd' : 'Ctrl';
  const uid = () => crypto.randomUUID().slice(0, 8);
  const NEW_FOLDER = 'new-folder';
  const MENU_KEY = 'Alt+KeyV';    // opens the profile menu while the library is open
  const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

  const starter = () => ({ version: 2, openKey: 'Alt+KeyQ', folders: [{ id: uid(), name: 'Getting started', prompts: [PLData.EXAMPLE, ...PLData.MORE].map((p) => ({ id: uid(), key: null, ...p })) }] });

  // A "voice" in the code is called a profile on screen: a business, a persona, a brand voice, a mix, or a custom one with only sections of its own.
  let lib = null, voices = [], voiceId = null, used = {};
  let view = 'closed';            // closed | home | desk | business | past | organize
  let folderId = null;            // null: all prompts
  let query = '', selected = null;
  let desk = null;                // the prompt on screen: filling it in, changing it and using it all happen there
  const desks = new Map();        // every prompt opened in this tab, with what was typed, so going back and forth never loses anything
  let voiceEdit = null;           // the profile being edited
  let past = null;                // { id, list, at } earlier versions being looked at
  let talk = null;                // the chat that organizes the library
  let aiReady = null;             // { ready, model, modelId, models, level, levels, agreed }: whether a key is saved, which Claude is used and which there are, how hard it thinks, and whether the person said yes to sending things to it
  let menu = null;                // the open menu
  let capture = null;             // { target, done } while waiting for a new shortcut
  let safe = null;                // how the automatic backup is doing, from background.js: { on, at, name, problem }. Nothing until the person was asked
  let theme = null;               // 'light' or 'dark' once the person has chosen. Until then the panel matches the page

  // ---------- storage ----------
  const tab = uid();
  let saves = 0, changes = 0;     // changes also counts what other tabs saved
  const NOT_SAVED = 'Not saved. Copy anything you typed, then refresh this page and try again.';
  const pastKey = (id) => `versions:${id}`;
  async function write(items, gone = []) {
    if ('library' in items || 'voices' in items) changes++;
    try {
      await chrome.storage.local.set({ ...items, savedBy: `${tab}:${++saves}` });
      if (gone.length) await chrome.storage.local.remove(gone);
      return true;
    } catch (e) { console.warn('[Prompts Handled]', e); toast(NOT_SAVED); return false; }
  }
  // Changes the library and saves it. If saving fails, the library goes back to how it was.
  async function commit(run, more = {}, gone = []) {
    const was = lib, mine = structuredClone(lib);
    run(mine);
    lib = mine;
    if (await write({ library: mine, ...more }, gone)) return true;
    if (lib === mine) lib = was;
    return false;
  }
  function take(got) {
    if (got.library || got.voices) changes++;
    const had = voiceNow();
    voices = got.voices ?? voices;
    if (Array.isArray(got.library?.folders)) lib = PLData.modernize(PLData.cleanLibrary(got.library), voices.length > 0);
    if (had && !voiceNow() && view !== 'closed') toast(`${had.name} was deleted in another tab. Pick another profile.`);      // voiceId stays, so it comes back with an Undo there
  }
  // Unfinished prompts are kept too, so a refresh or a closed tab loses nothing. The chat about them isn't.
  const draftKey = (at) => `draft:${at}`, DRAFT = ['at', 'id', 'type', 'title', 'body', 'key', 'folder', 'newFolder', 'business', 'attach', 'saved', 'values', 'input', 'left', 'gone', 'problem', 'was', 'way'];
  // A message Claude hasn't answered yet is kept as typed, because the chat isn't.
  // In an interview without a prompt yet, that is everything the person said, because it is written down nowhere else.
  const kindOf = (d, k) => (k === 'input' && (d.run || d.asked || noneYet(d)) ? [...(noneYet(d) ? saidBy(d) : [d.asked?.wish || saidBy(d, 1)[0]]), d.input].filter((x) => x?.trim()).join('\n') : d[k]);
  const kept = new Map();
  const worth = (d) => unfinished(d) || Object.values(d.values).some((x) => x?.trim());      // answers typed into a saved prompt are kept too
  const wake = (x) => { const d = Object.assign(makeDesk(x.id ? promptOf(x.id) : null, x.folder), x, { values: Object.assign(Object.create(null), x.values) }); d.tab = d.body.trim() ? 'fill' : 'chat'; d.doc = d.id ? 'read' : 'edit'; d.away = true; desks.set(d.at, d); kept.set(d.at, JSON.stringify(x)); };
  function keepDrafts() {
    const put = {}, gone = [];
    for (const d of desks.values()) if (worth(d)) { const x = Object.fromEntries(DRAFT.map((k) => [k, kindOf(d, k)])), s = JSON.stringify(x); if (kept.get(d.at) !== s) { kept.set(d.at, s); put[draftKey(d.at)] = x; } }
    for (const at of kept.keys()) if (!desks.has(at) || !worth(desks.get(at))) { kept.delete(at); gone.push(draftKey(at)); }
    try { if (Object.keys(put).length) chrome.storage.local.set(put).catch(() => {}); if (gone.length) chrome.storage.local.remove(gone).catch(() => {}); } catch { /* The extension was updated. */ }
  }
  setInterval(() => { if (view !== 'closed' || kept.size) keepDrafts(); }, 1500);
  addEventListener('pagehide', keepDrafts);
  const themeIn = (x) => (x === 'light' || x === 'dark' ? x : null);
  // Only the colors change, so nothing being typed is touched.
  function wear(next) { if (next === theme) return; theme = next; if (host.isConnected) look(); }
  async function setDark(dark) { const was = theme, next = dark ? 'dark' : 'light'; wear(next); if (!await write({ theme: next }) && theme === next) wear(was); }
  const ready = chrome.storage.local.get(null).then(async (got) => {
    take(got);
    // The profile picked last is where a new tab starts. After that, each tab keeps its own, so another tab can't swap it.
    voiceId = voiceOf(got.voiceId)?.id ?? (!('voiceId' in got) && voices.length === 1 ? voices[0].id : null);
    used = got.used ?? {};
    theme = themeIn(got.theme); panelAt = placeIn(got.panel);
    safe = got.backup ?? null;
    for (const [k, x] of Object.entries(got)) if (k.startsWith('draft:') && typeof x?.body === 'string' && lib) { const d = Object.assign(makeDesk(x.id ? promptOf(x.id) : null, x.folder), x, { values: Object.assign(Object.create(null), x.values) }); d.tab = d.body.trim() ? 'fill' : 'chat'; d.doc = d.id ? 'read' : 'edit'; d.away = true; desks.set(d.at, d); kept.set(d.at, JSON.stringify(x)); }
    // Once, and saved at once with the earlier versions, so nothing made later is ever taken for an old prompt.
    if (got.library && (got.library.version ?? 1) < 2) await write({ library: lib, news: true, ...Object.fromEntries(Object.entries(got).filter(([k]) => k.startsWith('versions:')).map(([k, v]) => [k, PLData.cleanVersions(v).map((x) => ({ ...x, body: PLData.modernBody(x.body, voices.length > 0) }))])) });
    if (!lib) { lib = starter(); await write({ library: lib, welcome: true }); }      // `welcome` stays until the person has agreed that what they write is kept here
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.used?.newValue) used = c.used.newValue;
    if (area === 'local' && c.panel) { panelAt = placeIn(c.panel.newValue); putPanel(); }      // moved in another tab
    // An unfinished prompt that was carried on, saved or discarded in another tab.
    if (area === 'local' && lib) for (const [k, { newValue: x }] of Object.entries(c)) {
      const at = k.startsWith('draft:') && k.slice(6), d = at && desks.get(at);
      if (at && !d && x && typeof x.body === 'string') { wake(x); if (view === 'home' && !root.querySelector('.rename')) drawList(); continue; }
      if (!d || !kept.has(at) || (d === desk && view === 'desk') || d.run || d.asked || noneYet(d) || kept.get(at) === JSON.stringify(x)) continue;
      if (x) { Object.assign(d, x, { values: Object.assign(Object.create(null), x.values) }); kept.set(at, JSON.stringify(x)); } else { desks.delete(at); kept.delete(at); }
      if (view === 'home' && !root.querySelector('.rename')) drawList();
    }
    if (area === 'local' && c.backup) { safe = c.backup.newValue ?? null; if (view === 'home' && !capture && !root.querySelector('.rename')) { drawRail(); drawList(); } }
    if (area !== 'local' || c.savedBy?.newValue?.startsWith(`${tab}:`)) return;    // our own save coming back
    if (c.theme) wear(themeIn(c.theme.newValue));
    const got = {};
    for (const k of ['library', 'voices']) if (c[k] && 'newValue' in c[k]) got[k] = c[k].newValue;
    if (!Object.keys(got).length || !lib) return;
    take(got);
    refresh();
  });
  // Chrome's storage gives fields back in alphabetical order, so the same library would look changed. The order of lists does count.
  const inOrder = (all) => JSON.stringify(all, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  // A tab that was asleep or came back with the Back button may have missed changes from another tab.
  async function catchUp() {
    await ready;
    const before = saves;
    try {
      const got = await chrome.storage.local.get(['library', 'voices', 'theme']);
      if (saves === before) wear(themeIn(got.theme));
      if (saves !== before || inOrder([got.library ? PLData.modernize(PLData.cleanLibrary(got.library), (got.voices ?? voices).length > 0) : lib, got.voices ?? voices]) === inOrder([lib, voices])) return;
      take(got);
      refresh();
    } catch { /* The extension was updated. Saving will say so. */ }
  }
  addEventListener('pageshow', (e) => e.persisted && catchUp());
  addEventListener('focus', () => view !== 'closed' && checkReady());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { catchUp(); if (view !== 'closed') checkReady(); } });
  let missed = false;
  // Redraws what another tab may have changed, and leaves alone anything being typed.
  function refresh() {
    if (capture || answer || root.querySelector('.rename')) { missed = true; return; }
    missed = false;
    for (const d of desks.values()) meetSaved(d);
    if (view === 'home') drawList(); else if (view === 'desk' || view === 'organize') keepPlace(render);
    if (view === 'home') { drawRail(); drawChip(); }
  }
  // Warns before a refresh or a closed tab loses unsaved typing.
  addEventListener('beforeunload', (e) => { if ([...desks.values()].some((d) => d.run) || (view === 'business' && voiceDirty()) || talk?.run || talk?.offer || talk?.input.trim()) e.preventDefault(); });

  const voiceOf = (id) => voices.find((v) => v.id === id) ?? null;
  const voiceNow = () => voiceOf(voiceId);
  const folderOf = (id) => lib.folders.find((f) => f.prompts.some((p) => p.id === id));
  const promptOf = (id) => folderOf(id)?.prompts.find((p) => p.id === id);
  const allPrompts = () => lib.folders.flatMap((f) => f.prompts);
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const listed = (names, max = 4) => { const some = names.slice(0, max), rest = names.length - some.length; return rest ? `${some.join(', ')} and ${rest} more` : some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0] ?? ''; };

  // ---------- shortcuts ----------
  function comboOf(e) {
    if (/^(Alt|Control|Shift|Meta)/.test(e.code) || !e.code) return null;
    return [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift', e.code].filter(Boolean).join('+');
  }
  function comboLabel(combo) {
    if (!combo) return '';
    const names = isMac ? { Ctrl: 'Control', Meta: 'Cmd', Alt: 'Option' } : { Meta: 'Win' };
    return combo.split('+').map((k) => names[k] ?? k.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')).join('+');
  }
  function comboProblem(combo, owner) {
    const parts = combo.split('+');
    const code = parts.at(-1), mods = parts.slice(0, -1);
    if (!/^F\d+$/.test(code) && !mods.some((m) => m !== 'Shift')) return `Add ${isMac ? 'Option or Control' : 'Alt or Ctrl'} to that key.`;
    const main = isMac ? 'Meta' : 'Ctrl';
    if (mods.includes(main) && !mods.includes('Alt') && /^(Key[ACVXZYTNWRFPSLQ]|Digit\d|Enter|Tab)$/.test(code)) return `${comboLabel(combo)} is already used by the browser.`;
    if (!isMac && combo === 'Alt+F4') return 'Alt+F4 closes the window.';
    if (combo === lib.openKey && owner !== 'open') return `${comboLabel(combo)} opens the library.`;
    if (combo === MENU_KEY) return `${comboLabel(combo)} opens the profile menu.`;
    const other = allPrompts().find((p) => p.key === combo && p.id !== owner) ?? voices.find((v) => v.key === combo && v.id !== owner);
    return other ? `${comboLabel(combo)} is already on "${other.title ?? other.name}".` : null;
  }

  // ---------- DOM ----------
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [n, f] of Object.entries(v)) el.addEventListener(n, f);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
    return el;
  }
  const ICONS = {
    search: 'M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM11 11l3.5 3.5', back: 'M10 3 5 8l5 5', down: 'm4 6 4 4 4-4', plus: 'M8 3v10M3 8h10', dots: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
    undo: 'M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6M3 6.5l3-3M3 6.5l3 3', check: 'm3 8.5 3.5 3.5L13 4.5', copy: 'M6 6h7.5v7.5H6ZM10 6V2.5H2.5V10H6',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'dots' ? 2.4 : 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    path.setAttribute('d', ICONS[name]); svg.append(path);
    return svg;
  }
  // The icon redrawn on a 23px grid, so its lines land on whole pixels, and the name beside it. In dark the tile turns off-white, or it would vanish into the footer.
  function logo() {
    const draw = (tag, props, ...kids) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...kids); return el; };
    return h('span', { className: 'push logo', role: 'img', 'aria-label': 'Prompts Handled' },
      draw('svg', { viewBox: '0 0 23 23', width: 23, height: 23, 'aria-hidden': 'true' },
        draw('rect', { class: 'tile', width: 23, height: 23, rx: 5.2 }), draw('path', { class: 'lines', d: 'M5.5 6.5h12M5.5 11.5h3.4M5.5 16.5h8' }),
        draw('rect', { x: 11.8, y: 9.2, width: 7.2, height: 4.6, rx: 1.5, fill: '#ff2d3f' })),
      h('span', {}, h('b', {}, 'Prompts'), ' Handled'));
  }
  const cap = (t) => h('kbd', {}, t);
  // A key hint that also works as a button. It never steals focus from the box being typed in.
  const hint = (key, label, run) => h('button', { type: 'button', className: 'hint', on: { mousedown: (e) => e.preventDefault(), click: run } }, cap(key), label);
  const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', className: cls, on: { click: onclick }, ...extra }, label);

  const host = document.createElement('div');
  host.id = 'prompt-library-host';
  const root = host.attachShadow({ mode: 'open' });
  const frame = h('div', { className: 'frame' });
  const grip = h('button', { type: 'button', id: 'pl-grip', className: 'grip', 'aria-label': 'Move this window. Use the arrow keys, or press twice to put it back in the middle', title: 'Drag to move. Double-click to put it back' });
  const dialog = h('dialog', { 'aria-label': 'Prompts Handled' }, grip, frame);
  const toastEl = h('div', { className: 'toast', role: 'status', popover: 'manual' });
  const askBox = h('dialog', { className: 'ask', role: 'alertdialog', 'aria-labelledby': 'pl-ask', 'aria-describedby': 'pl-ask-more' });
  root.append(dialog, askBox, toastEl);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host{all:initial}
    *{box-sizing:border-box;min-width:0}
    [hidden]{display:none!important}
    dialog,.toast,.widget{--bg:#fff;--rail:#f7f5f1;--ink:#1a1917;--soft:#5f5d57;--line:rgba(26,25,23,.14);--hover:#ebe8e1;--main:#0e0e0e;--lift:#33322f;--on:#f4f2ed;--mark:#ffe3a1;--markink:#3d2a00;--bad:#a92f1e;--danger:#b3321f;--ondanger:#fff;--tint:#f1eee8;--edge:#827f78;--add:#e6e1d6;--cutbg:#fbe3df;--cut:#8f2415;color-scheme:light;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink)}
    .dark{--bg:#0e0e0e;--rail:#131313;--ink:#e8e6e1;--soft:#a19f99;--line:rgba(232,230,225,.12);--hover:#262522;--main:#f4f2ed;--lift:#fff;--on:#0e0e0e;--mark:#6b5115;--markink:#ffedc2;--bad:#ff9d8c;--danger:#ff9d8c;--ondanger:#3a0d05;--tint:#1c1b19;--edge:#7a7872;--add:#34322d;--cutbg:#4a2621;--cut:#ffb4a6;color-scheme:dark}
    ::selection{background:var(--main);color:var(--on)}
    /* A shadow doesn't show on black, so what floats gets a clear edge there. */
    .dark .menu,.ask.dark{border-color:var(--edge)}
    dialog{width:min(1080px,calc(100vw - 32px));height:min(740px,calc(100vh - 40px));max-width:none;max-height:none;padding:0;border:1px solid var(--line);border-radius:14px;background:var(--bg);box-shadow:0 24px 70px #0006;overflow:hidden;accent-color:var(--main);caret-color:var(--main);scrollbar-color:var(--edge) transparent}
    dialog::backdrop{background:#0e0e0e66}
    .frame{display:flex;flex-direction:column;height:100%}.frame>*{flex:none}.frame>.area{flex:1 1 0;min-height:0;overflow:hidden}
    button,input,textarea,select{font:inherit;color:inherit}
    button{cursor:pointer;border:1px solid var(--edge);background:var(--bg);border-radius:8px;min-height:36px;padding:6px 13px;white-space:nowrap;display:inline-flex;gap:7px;align-items:center;justify-content:center}
    button>svg{flex:none}
    button:hover{background:var(--hover)}button:disabled{opacity:.5;cursor:default}
    button.main{background:var(--main);border-color:var(--main);color:var(--on);font-weight:600}button.main:hover:not(:disabled){background:var(--lift);border-color:var(--lift)}
    button.quiet{border-color:transparent;background:transparent;color:var(--soft)}button.quiet:hover{background:var(--hover);color:var(--ink)}
    button.small{min-height:30px;padding:3px 10px;font-size:13px}
    button.link{border:0;background:none;min-height:0;padding:0;color:var(--main);text-decoration:underline;text-underline-offset:3px;font-weight:600}
    button.icon{padding:0;width:36px}
    button.bad{color:var(--bad)}
    /* The ring is the color of a filled button, so there it needs a wider gap. In a message it takes the color of the words. */
    :focus-visible{outline:2px solid var(--main);outline-offset:1px}button.main:focus-visible{outline-offset:2px}.toast :focus-visible{outline-color:currentColor}
    label,.lbl{display:block;font-weight:600}label small,.sub{font-weight:400;color:var(--soft);font-size:13px}
    input,textarea,select{width:100%;font-weight:400;font-size:15px;margin-top:5px;padding:8px 11px;border:1px solid var(--edge);border-radius:8px;background:var(--bg);color:var(--ink)}
    input[type=checkbox]{width:18px;height:18px;flex:none;margin:1px 0 0;padding:0}
    ::placeholder{color:var(--soft);opacity:1}
    h2,h3,p{margin:0}h2{font-size:18px;line-height:1.3;font-weight:650;overflow-wrap:anywhere;text-wrap:balance}h3{font-size:15px;font-weight:650}
    kbd{font:600 12px/1 ui-monospace,SFMono-Regular,Consolas,monospace;display:inline-grid;place-items:center;min-width:24px;height:22px;padding:0 6px;border:1px solid var(--line);border-radius:5px;background:var(--bg);color:var(--ink);white-space:nowrap}
    .main kbd{background:transparent;border-color:currentColor;color:inherit;opacity:.85}
    .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
    .push{margin-left:auto}.grow{flex:1}

    .top{position:relative;display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}
    /* "loose": there is room to move the panel. The grip stays when a screen is drawn again, so it isn't part of any of them. */
    .grip{position:absolute;z-index:1;top:12px;left:4px;width:28px;min-height:39px;padding:0;border-color:transparent;background:transparent;touch-action:none}dialog:not(.loose)>.grip{display:none}
    .grip::before{content:"";width:9px;height:15px;background:radial-gradient(circle,var(--soft) 1.4px,transparent 1.9px) 0 0/5px 5px}
    .loose>.grip,.loose .top{cursor:grab}.loose .top{padding-left:36px;touch-action:none;user-select:none;-webkit-user-select:none}.top .menu{cursor:default}.moving,.moving *{cursor:grabbing!important}
    .find{position:relative;flex:1}.find svg{position:absolute;left:13px;top:13px;color:var(--soft);pointer-events:none}.find input{margin:0;height:42px;padding-left:38px;font-size:16px}
    .chip{max-width:300px}.chip strong{overflow:hidden;text-overflow:ellipsis;font-weight:600}.chip span{color:var(--soft);flex:none}
    .top>.chip,.top>.main{min-height:42px}
    .menu{position:absolute;z-index:5;top:calc(100% - 6px);right:16px;width:min(340px,calc(100% - 32px));max-height:min(440px,64vh);overflow:auto;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--bg);box-shadow:0 16px 44px #0005;display:flex;flex-direction:column;gap:2px}
    .menu>p{padding:10px;color:var(--soft)}.menu hr{width:100%;border:0;border-top:1px solid var(--line);margin:4px 0}
    .menu .item{width:100%;justify-content:flex-start;border-color:transparent;background:transparent;text-align:left;white-space:normal;padding:8px 10px}.menu .item:hover{background:var(--hover)}.menu .item .grow{overflow-wrap:anywhere}
    .vrow{display:flex;align-items:center;gap:4px}.vrow[data-on] .grow{font-weight:650}

    .home{display:grid;grid-template-columns:216px minmax(0,1fr)}
    .rail{background:var(--rail);border-right:1px solid var(--line);padding:12px 10px;overflow:auto;display:flex;flex-direction:column;gap:2px}
    .rail button{justify-content:flex-start;border-color:transparent;background:transparent;text-align:left;padding:6px 10px;flex:none}.rail button:hover{background:var(--hover)}
    .rail .name{flex:1;overflow:hidden;text-overflow:ellipsis}.rail .count{font-size:13px;color:var(--soft)}
    .rail [aria-current]{background:var(--tint);border-color:var(--edge);font-weight:650}.rail [aria-current]:hover{background:var(--tint)}
    .folders{flex:0 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:2px;margin:-3px -9px -3px -3px;padding:3px;scrollbar-gutter:stable;scrollbar-color:auto}
    /* Drawn here because a Mac hides its own, and then nothing shows that there are more folders. */
    .folders::-webkit-scrollbar{width:6px}.folders::-webkit-scrollbar-thumb{border-radius:3px;background:var(--edge)}
    .rail .tools{margin-top:auto;padding-top:8px;border-top:1px solid var(--line);display:flex;flex-direction:column;flex:none}.rail .tools button{color:var(--soft);font-size:13px;min-height:30px}.rail .tools .bad{color:var(--bad)}.tools u{font-weight:600;text-underline-offset:3px}
    .track{flex:none;width:30px;height:18px;margin-left:auto;padding:2px;border:1px solid var(--edge);border-radius:9px;background:var(--bg)}.track::before{content:"";display:block;width:0;border:6px solid var(--edge);border-radius:50%}
    [aria-checked=true]>.track{background:var(--main);border-color:var(--main)}[aria-checked=true]>.track::before{border-color:var(--on);transform:translateX(12px)}
    @media(prefers-reduced-motion:no-preference){.track::before{transition:transform .12s}}
    @media(max-height:560px){.folders{min-height:78px}.rail .tools button{min-height:26px;padding-block:2px}}
    .drop{box-shadow:inset 0 0 0 2px var(--main)}
    .pane{display:flex;flex-direction:column;min-height:0;overflow:auto;padding:6px 14px 18px;scrollbar-gutter:stable}
    .bar{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:10px 6px 6px 10px}.bar h2{flex:1 1 140px}
    .group{padding:14px 10px 4px;color:var(--soft);font-size:13px;font-weight:600}
    .row{display:flex;align-items:center;gap:6px;border-radius:10px;padding-right:8px}.row:hover{background:var(--rail)}.row.sel{background:var(--hover);outline:1px solid var(--edge);outline-offset:-1px}
    .row .use{flex:1;min-height:54px;justify-content:flex-start;border-color:transparent;background:transparent;text-align:left;padding:8px 10px;white-space:normal;gap:12px}
    .row .title{display:block;font-weight:600;overflow-wrap:anywhere}.row .sub{display:block;margin-top:1px;overflow-wrap:anywhere}
    .row .tag{font-size:13px;color:var(--main);font-weight:600;white-space:nowrap;text-decoration:underline;text-underline-offset:3px}
    .above{box-shadow:0 -2px 0 var(--main)}.below{box-shadow:0 2px 0 var(--main)}
    .empty{padding:44px 20px;color:var(--soft);text-align:center;display:grid;gap:14px;justify-items:center}
    .setup{border-radius:12px;background:var(--tint);padding:18px 20px;margin:10px 4px 8px;display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center}.setup div{flex:1 1 300px;display:grid;gap:3px}

    .desk{display:grid;grid-template-columns:minmax(0,42fr) minmax(0,58fr)}
    .top .name{margin:0;flex:1 1 160px;font-size:18px;font-weight:650;border-color:transparent;height:42px;padding:6px 9px;text-overflow:ellipsis}.top .name:hover{border-color:var(--edge)}.top .name:focus{border-color:var(--edge)}
    .top select{width:auto;max-width:170px;margin:0;height:42px;text-overflow:ellipsis}
    .left{display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--line)}
    .tabs{display:flex;gap:4px;padding:12px 16px 0;border-bottom:1px solid var(--line)}
    .tabs button{border:0;border-radius:8px 8px 0 0;background:transparent;color:var(--soft);padding:6px 12px 9px;position:relative}.tabs button[aria-selected=true]{color:var(--ink);font-weight:650}.tabs button[aria-selected=true]::after{content:"";position:absolute;inset:auto 10px -1px;height:3px;border-radius:3px 3px 0 0;background:var(--main)}
    .tabs .dot{width:8px;height:8px}
    .form{flex:1;padding:18px 20px;overflow:auto;display:flex;flex-direction:column;gap:15px}.form>*{flex:none}
    .form textarea,.biz textarea{field-sizing:content;min-height:40px;max-height:190px;resize:none;display:block}
.form textarea.big{min-height:130px;max-height:300px;margin:0}
    .form .miss{border-color:var(--bad);box-shadow:0 0 0 1px var(--bad)}
    .say{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:flex-end;padding:12px 16px 7px;border-top:1px solid var(--line)}.say textarea{flex:1 1 0;margin:0;field-sizing:content;min-height:42px;max-height:150px;resize:none}.say>button{min-height:42px;flex:none}
    .which{display:flex}.say .which{flex:1 0 100%}.which>button{gap:5px;padding-inline:11px 8px}.price{letter-spacing:.04em}
    /* A low window has no room for another row. */
    @media(max-height:560px){.say{padding-bottom:12px}.say .which{flex:none;flex-direction:column}.say .which>button{min-height:24px;padding-block:0;justify-content:space-between}}
    .which .menu{width:210px}.which .menu:has(.sub){width:270px}.which .item{min-height:34px;padding-block:4px}.which .end{display:flex;gap:8px;white-space:nowrap;color:var(--soft)}.which .on{width:16px;color:var(--ink);display:grid;place-items:center}
    .type{position:relative;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.type>button{min-width:176px;text-align:left}.type>.sub{flex:1 1 150px}
    .type .menu,.which .menu{position:fixed;inset:auto;margin:0;max-height:calc(100vh - 24px);color:inherit}.type .menu{width:min(340px,calc(100vw - 24px))}.type .item{padding-block:6px}.type .item .grow{font-weight:600}.type .vrow[data-on] .grow{font-weight:700}.type .item .sub{display:block}.type .on{width:16px;flex:none}
    .go{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    .log{flex:1;min-height:0;overflow:auto;padding:18px 20px;display:flex;flex-direction:column;gap:12px}.log>*{flex:none}
    .turn{max-width:92%;white-space:pre-wrap;overflow-wrap:anywhere}.turn.person{align-self:flex-end;background:var(--hover);border-radius:12px;padding:8px 13px}.turn.note{color:var(--soft);font-size:13px}
    .ideas{display:flex;flex-wrap:wrap;gap:6px}
    .state{display:flex;align-items:center;gap:10px;font-weight:600}
    .dot{width:12px;height:12px;border-radius:50%;background:var(--main);flex:none}@media(prefers-reduced-motion:no-preference){.dot{animation:beat 1.4s ease-in-out infinite}@keyframes beat{50%{opacity:.55;transform:scale(.7)}}}
    .right{display:flex;flex-direction:column;min-height:0;background:var(--rail)}
    .dochead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:12px 16px 10px 20px;min-height:57px}.dochead h3{flex:1 1 120px}
    .changed{background:var(--add);padding:8px 16px 8px 20px;margin-bottom:10px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}.changed.calm{background:transparent;padding-block:0}.changed.calm b{font-weight:400;color:var(--soft);font-size:13px}.changed b{flex:1 1 150px;font-weight:600}.changed button{background:var(--bg);border-color:var(--soft)}
    .with{position:relative;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:0 20px 12px}.with .menu{top:calc(100% - 8px);right:auto;left:20px;max-height:min(300px,40vh)}.with .vpick .sub{flex:none}
    .include{display:flex;gap:9px;align-items:flex-start;font-weight:400;cursor:pointer;margin-right:4px}.include b,.att b{font-weight:600;overflow-wrap:anywhere}
    .att{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--edge);border-radius:8px;background:var(--bg);padding-left:10px;max-width:100%}.att button{min-height:28px;min-width:28px;padding:0;font-size:16px}
    .nobiz{padding:0 20px 10px;color:var(--soft)}
    .doc{flex:1;min-height:0;overflow:auto;padding:6px 20px 24px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;max-width:72ch}
    .doc details{white-space:normal;border:1px solid var(--line);border-radius:9px;background:var(--bg);margin:0 0 12px}.doc .lead{margin:0 0 16px}.doc summary{cursor:pointer;padding:7px 12px;font-weight:600}.doc details pre{font:inherit;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:2px 12px 12px;max-height:240px;overflow:auto}
    .write{flex:1;min-height:120px;resize:none;margin:0;border:0;border-top:1px solid var(--line);border-radius:0;padding:14px 20px;line-height:1.6;background:var(--bg)}.write:focus{outline-offset:-2px}
    .blankbar{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:0 20px 12px}.blankbar label{flex:1 1 210px}.blankbar .acts{flex:1 0 100%;display:flex;gap:8px}.blankbar label.all{flex:1 0 100%;display:flex;gap:8px;font-weight:400}
    mark{background:var(--mark);color:var(--markink);border-radius:4px;padding:1px 3px;cursor:pointer}
    mark.start{background:var(--hover);color:inherit}mark.blank{background:transparent;color:var(--soft);outline:1px dashed var(--soft);outline-offset:-1px}mark.now{outline:2px solid var(--main);outline-offset:0}
    ins{background:var(--add);color:inherit;text-decoration:underline 2px;text-underline-offset:3px;border-radius:3px;box-decoration-break:clone}del{background:var(--cutbg);color:var(--cut);border-radius:3px}
    .foot{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:10px 16px;border-top:1px solid var(--line);color:var(--soft);font-size:13px;min-height:58px}
    .foot .push{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-end}.foot .push button{font-size:15px}.foot .push .main{white-space:normal}.foot .push button:not(.main):not(.quiet){color:var(--ink)}
    .foot .hint{border-color:transparent;background:transparent;padding:4px 6px;min-height:30px;font-size:13px}.foot .hint:hover{background:var(--hover);color:var(--ink)}
    .foot .logo{flex-wrap:nowrap;white-space:nowrap;font-size:15px;line-height:1;letter-spacing:-.03em}.logo svg{flex:none}.logo b{font-weight:700;color:var(--ink)}.logo .tile{fill:var(--main)}.logo .lines{stroke:var(--on);stroke-width:3;stroke-linecap:round}
    .foot .warn{color:var(--bad);font-weight:600;font-size:15px}
    .notice{border:1px solid var(--line);background:var(--tint);border-radius:10px;padding:11px 14px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.notice p{flex:1 1 220px;overflow-wrap:anywhere}.notice.wrong{background:var(--cutbg)}.notice.wrong button{border-color:var(--soft)}.notice small{display:block;color:var(--soft);font-size:13px}.notice .warn{color:var(--bad);flex-basis:100%}
    .right>.notice{margin:0 20px 12px}

    .form2{display:flex;flex-direction:column;min-height:0}.form2 .changed{margin:0}.form2 .biz{flex:1;min-height:0}.sources a{color:var(--main)}
    .biz{overflow:auto;padding:20px 24px 28px;display:flex;flex-direction:column;gap:18px}.biz>*{flex:none;width:100%;max-width:820px;margin-inline:auto}.biz .lead{color:var(--soft);margin-top:4px}
    .biz textarea.tall{min-height:110px;max-height:260px}.biz .fresh{background:var(--add);border-color:var(--main)}
    .pick[aria-pressed=true]{background:var(--tint);border-color:var(--main);font-weight:650}.pick:not([aria-pressed=true]){color:var(--soft)}
    .hows{display:grid;gap:8px}.how{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;justify-content:stretch;text-align:left;white-space:normal;padding:10px 14px}.how b{color:var(--ink);font-weight:650}
    .modes{display:flex;flex-wrap:wrap;gap:6px;padding:12px 16px;border-bottom:1px solid var(--line)}
    /* On a prompt the strip comes on top of the tabs or the type picker, so a low or narrow window gives it less room. */
    @media(max-height:560px){.tabs+.modes,.modes:has(+.form){padding-block:5px}.modes+.form{padding-top:12px;gap:11px}.modes+.form textarea.big{min-height:96px}}
    .suggest{border:1px solid var(--line);background:var(--tint);border-radius:10px;padding:11px 14px;display:grid;gap:9px}.suggest p{overflow-wrap:anywhere;white-space:pre-wrap}
    .kinds{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
    .ownhead{display:flex;gap:8px;align-items:center}.owntitle{flex:1;margin:0;font-weight:600;border-color:transparent;padding-left:0}.owntitle:hover,.owntitle:focus,.owntitle:placeholder-shown{border-color:var(--edge);padding-left:11px}
    .md{font:13px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
    .two{display:grid;grid-template-columns:1fr 1fr;gap:16px}.three{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px}
    .from{border-radius:12px;background:var(--tint);padding:16px 18px;display:grid;gap:10px}.from .line{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}
    .err{color:var(--bad);font-weight:600}
    .listen{border-color:var(--main);box-shadow:0 0 0 1px var(--main)}

    .talk{display:flex;flex-direction:column}.talk .log{padding-inline:max(20px,calc(50% - 340px))}.talk .say,.talk>.acts{padding-inline:max(16px,calc(50% - 344px))}
    .offer{border:1px solid var(--main);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}.offer label{display:flex;gap:10px;align-items:flex-start;font-weight:400;overflow-wrap:anywhere}.offer .why{color:var(--soft);font-size:13px;margin:0 0 0 28px}.offer .del b{color:var(--bad)}.offer details{margin-left:28px}.offer summary{cursor:pointer;color:var(--main);text-decoration:underline;text-underline-offset:3px}.offer pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:var(--rail);border-radius:8px;padding:10px 12px;margin:6px 0 0;max-height:220px;overflow:auto}
    .talk>.acts{display:flex;flex-wrap:wrap;gap:8px;padding-block:10px;border-top:1px solid var(--line);background:var(--tint)}
    .oldtext{flex:1;padding:4px 10px 18px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;max-width:72ch}

    .ask{width:min(460px,calc(100vw - 32px));height:fit-content;padding:24px 24px 20px;box-shadow:0 18px 60px #0007}.ask::backdrop{background:#0e0e0e99}
    .ask p{margin:10px 0 20px;color:var(--soft);overflow-wrap:anywhere;white-space:pre-line;max-height:min(60vh,calc(100vh - 220px));overflow:auto}.ask p:focus{outline:none}
    .ask .hows{margin:-8px -4px 18px;padding:4px;max-height:min(46vh,340px);overflow:auto}
    .ask .acts{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
    .ask .danger{background:var(--danger);border-color:var(--danger);color:var(--ondanger);font-weight:600}.ask .danger:hover{filter:brightness(1.1)}
    .ask .acts button:focus{outline:2px solid var(--main);outline-offset:2px}.ask .acts .danger:focus{outline-color:var(--danger)}
    @media(prefers-reduced-motion:no-preference){.ask[open]{animation:pop .14s cubic-bezier(.2,.8,.2,1)}@keyframes pop{from{opacity:0;transform:scale(.97)}}}
    .toast{position:fixed;inset:auto auto 76px 50%;transform:translateX(-50%);margin:0;padding:10px 16px;border:1px solid var(--line);border-radius:10px;background:var(--ink);color:var(--bg);box-shadow:0 8px 30px #0005;max-width:min(560px,90vw)}
    .toast:popover-open{display:flex;gap:14px;align-items:center}
    .toast button{color:inherit;background:transparent;border-color:currentColor;min-height:30px;padding:2px 10px}.toast button:hover{background:transparent;text-decoration:underline}
    @media(max-width:760px){
      .home{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.rail{flex-direction:row;border-right:0;border-bottom:1px solid var(--line);padding:8px;max-width:100%}.rail button{min-width:max-content}.rail{flex-wrap:wrap;max-height:30vh}.rail .tools{flex-direction:row;flex-wrap:wrap;margin:0;padding:0;border:0}
      .rail:has(.folders){display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;row-gap:8px;max-height:none}.rail .tools button{padding-inline:7px}.folders{flex-direction:row;flex-wrap:wrap;max-height:max(80px,16vh);margin-right:-6px}
      .form textarea.big{min-height:80px}.form:has(.type){gap:12px}.modes:has(+.form){padding-block:6px}.modes+.form{padding-top:12px}
      .desk{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1.15fr) minmax(0,1fr)}.left{border-right:0;border-bottom:1px solid var(--line)}
      .top{flex-wrap:wrap}.top .name{flex:1 1 calc(100% - 100px)}.top:has(.name)>:is(select,.chip){order:1}.find{flex-basis:100%}.two,.three{grid-template-columns:minmax(0,1fr)}.typing{display:none!important}.top select{max-width:130px}.chip{max-width:190px}}
    /* Halves of a stacked window are low: beside the tabs when there is room, and otherwise the chat gets a bigger half. */
    @media(min-width:580px) and (max-width:760px){.tabs+.modes{align-self:flex-end;margin:-37px 0 7px;padding-block:0;border:0}}
    @media(max-width:579px){.tabs+.modes{padding-block:6px}.desk:has(.tabs+.modes,.modes+.form){grid-template-rows:minmax(0,1.8fr) minmax(0,1fr)}}
  `);
  root.adoptedStyleSheets = [sheet];

  let toastTimer;
  function toast(message, action, ms) {
    mount();
    toastEl.replaceChildren(message, ...(action ? [btn(action.label, () => { toastEl.hidePopover(); action.run(); })] : []));
    if (toastEl.matches(':popover-open')) toastEl.hidePopover();
    // Inside the library while it is open, because everything outside it can't be clicked then.
    (dialog.open ? dialog : root).append(toastEl);
    toastEl.showPopover();
    placeToast();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.matches(':popover-open') && toastEl.hidePopover(), ms ?? (action ? 10000 : 4500));
  }

  // In the middle of the panel, wherever that is, and just above its buttons, never over them. Always inside the window, also when part of the panel isn't.
  function placeToast() {
    const r = dialog.open && dialog.getBoundingClientRect(), foot = r && root.querySelector('.talk>.acts, .say, .foot')?.getBoundingClientRect().top;
    toastEl.style.width = panelAt ? 'max-content' : '';      // near the side of the window it would be squeezed
    const half = toastEl.offsetWidth / 2 + 12;
    toastEl.style.left = r ? `${Math.round(Math.max(half, Math.min(innerWidth - half, r.left + r.width / 2)))}px` : ''; toastEl.style.bottom = foot ? `${Math.round(Math.max(12, innerHeight - foot + 12))}px` : '';
  }

  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
    look();
  }
  // Light or dark: what the person chose, or else the same as the page underneath.
  function look() {
    let dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    if (!theme) for (const el of [document.body, document.documentElement]) {
      const c = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (getComputedStyle(el).backgroundColor.startsWith('rgb') && c && (c[3] ?? 1) > 0.5) { dark = c[0] * .3 + c[1] * .59 + c[2] * .11 < 128; break; }
    }
    for (const el of [dialog, toastEl, askBox, widget.el]) el.classList.toggle('dark', dark);
    root.getElementById('pl-dark')?.setAttribute('aria-checked', String(dark));
  }

  // ---------- confirm ----------
  // Starts on the safe button, so a stray Enter never deletes anything.
  let answer = null;
  function ask({ title, more, yes, no = 'Cancel', also = null, look = 'danger', first = 'no', body = null }) {
    return new Promise((done) => {
      const back = root.activeElement;
      answer = (ok) => { answer = null; askBox.close(); if (!ok) back?.focus?.(); done(ok); if (missed) setTimeout(refresh, 0); };
      const safe = btn(no, () => answer?.(false)), go = btn(yes, () => answer?.(true), look);
      safe.append(cap('Esc'));
      askBox.replaceChildren(h('h2', { id: 'pl-ask' }, title), h('p', { id: 'pl-ask-more', tabIndex: more.length > 500 ? 0 : -1 }, more), ...(body ? [body] : []), h('div', { className: 'acts' }, safe, also && btn(also, () => answer?.('also')), go));
      askBox.showModal();
      (first === 'text' ? askBox.querySelector('p') : safe).focus();      // 'text': so that typing meant for something else can't press a button
    });
  }
  askBox.addEventListener('close', () => { if (!askBox.open) answer?.(false); });
  askBox.addEventListener('mousedown', (e) => {
    const b = askBox.getBoundingClientRect();
    if (e.target === askBox && !second(e) && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) answer?.(false);
  });

  // ---------- open, close ----------
  const FRESH = 20 * 60000;       // a prompt left half filled in is shown again within this time
  async function open(next = null) {
    await ready;
    mount();
    if (next) view = next;
    else if (desk && desks.has(desk.at) && !desk.parked && (unfinished(desk) || Object.keys(desk.values).length) && Date.now() - desk.left < FRESH) { view = 'desk'; desk.warned = null; meetSaved(desk); }
    else { view = 'home'; query = ''; selected = null; folderId = lib.folders.some((f) => f.id === folderId) ? folderId : null; }
    if (!dialog.open) { widget.letGo(); dialog.showModal(); putPanel(); catchUp(); }
    widget.update();
    render();
    checkReady();
    if (!answer) welcome().then(news);
  }
  // Once, after the update that made the picked profile part of every prompt.
  async function news() {
    const got = await chrome.storage.local.get('news').catch(() => ({}));
    if (!got.news || view === 'closed' || answer) return;
    chrome.storage.local.remove('news').catch(() => {});
    if (voices.length) toast('New: your profile now goes in front of every prompt. Open a prompt and untick it to leave it out.', { label: 'OK', run() {} }, 60000);
  }
  // The first time, before anything the person writes is kept. Someone who already had a library is never asked.
  // `saving`: the bar above Claude's message box wants to keep something. Gives back whether that is fine.
  async function welcome(saving = false) {
    let asked;
    try { asked = (await chrome.storage.local.get('welcome')).welcome; } catch { return saving && toast(NOT_SAVED); }
    if (!asked || answer || (view === 'closed' && !saving)) return !asked;
    const ok = await ask({ title: 'Your prompts, with your profiles in them', look: 'main', first: 'text', yes: 'I agree, start', no: 'Not now', more: `Pick a prompt, fill in what's different today, and it goes into Claude's message box. You press send.\n\nWhat you save stays in this browser, on this computer: your prompts, what you type into them and their earlier versions, and what you put in your profiles, such as names, websites and writing samples. We never receive it.\n\nThe buttons that use Claude are optional. They send some of it to Anthropic, and show you what before the first time.\n\nRemoving the extension erases everything, so ${CAN_BACK_UP ? 'after your first prompt we offer to keep a backup file for you.' : 'so click Back up now and then.'}` });
    if (!ok) { close(); return toast(`Nothing was saved. Press ${comboLabel(lib.openKey)} when you want to start.`); }
    if (view !== 'closed') render();      // puts the cursor back where it belongs
    try { await chrome.storage.local.remove('welcome'); } catch { toast('Refresh this page and try again.'); }
    return true;
  }
  const held = new Set();         // keys pressed in the library and not let go yet
  let closedBy = null, closedAt = -1e9;
  let drawn = 'closed', carried = new Set();       // keys still down from the screen before this one
  function close(by = [...held].at(-1) ?? null) {
    answer?.(false);
    if (view !== 'closed') { closedBy = by; closedAt = performance.now(); }
    if (view === 'business') voiceEdit?.run?.stop();
    leaveDesk();
    view = drawn = 'closed'; capture = null; voiceEdit = null; past = null; menu = null;
    if (dialog.open) dialog.close();
    widget.update();
  }
  // This arrives a moment late, so ignore it when the library has already been opened again.
  dialog.addEventListener('close', () => { if (!dialog.open && view !== 'closed') close(); });
  dialog.addEventListener('mousedown', (e) => {
    const r = dialog.getBoundingClientRect();
    const outside = e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside) { if (!second(e)) leave(close); }
    else if (menu && !e.composedPath().some((n) => n === menu || n === menu.opener)) closeMenu(false);
  });

  // ---------- moving the panel ----------
  let panelAt = null;             // where the person dragged it: { x, y }, counted from the middle of the window. Nothing when it was never moved
  const placeIn = (p) => (Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: p.x, y: p.y } : null);
  // How far it can go from the middle: [least, most]. To the left and up it stays inside, so the grip is always in sight. To the right and down half of it may leave the window, because on a laptop it nearly fills that and could hardly move otherwise.
  // The 16 and 20 are the margins its largest size leaves. Where the two halves of a screen are stacked (760), it stays put.
  const panelRoom = () => { const loose = innerWidth > 760; return { loose, x: loose ? [Math.min(0, 16 - (innerWidth - dialog.offsetWidth) / 2), innerWidth / 2] : [0, 0], y: loose ? [Math.min(0, 20 - (innerHeight - dialog.offsetHeight) / 2), innerHeight / 2] : [0, 0] }; };
  // Keeps it in sight. `panelAt` stays as it was, so the panel goes back there when the window gets bigger again.
  function putPanel() {
    if (!dialog.open) return { x: 0, y: 0 };
    const room = panelRoom(), [x, y] = ['x', 'y'].map((k) => Math.round(Math.max(room[k][0], Math.min(room[k][1], panelAt?.[k] ?? 0))));
    dialog.classList.toggle('loose', room.loose);
    dialog.style.inset = x || y ? `${y}px ${-x}px ${-y}px ${x}px` : '';      // moves the middle it is centered on
    if (toastEl.matches(':popover-open')) placeToast();
    return { x, y };
  }
  function movePanel(x, y) { panelAt = { x, y }; panelAt = putPanel(); }
  let panelSaving;
  function keepPanel() { clearTimeout(panelSaving); panelSaving = setTimeout(() => { try { (panelAt ? chrome.storage.local.set({ panel: panelAt }) : chrome.storage.local.remove('panel')).catch(() => {}); } catch { /* The extension was updated. */ } }, 200); }
  function dragPanel() {
    if (!dialog.classList.contains('loose')) return null;
    const was = panelAt, from = putPanel();
    return { move(x, y) { dialog.classList.add('moving'); movePanel(from.x + x, from.y + y); }, end(ok) { dialog.classList.remove('moving'); if (ok) return keepPanel(); panelAt = was; putPanel(); } };
  }
  PLDrag(grip, dragPanel);
  // The empty part of the top bar works too, but never anything in it that can be pressed or typed in. While a folder is being named, a press there finishes that.
  PLDrag(dialog, (e) => (e.target.closest?.('.top') && !e.target.closest('input,select,button,textarea,a,label,.menu') && !root.querySelector('.rename') ? dragPanel() : null));
  let gripAt = -1e9;
  grip.addEventListener('click', (e) => { const twice = e.timeStamp - gripAt < 500; gripAt = twice ? -1e9 : e.timeStamp; if (twice) { panelAt = null; putPanel(); keepPanel(); } });
  addEventListener('resize', putPanel);

  const waiting = new Map();
  document.addEventListener('prompt-library:result', (e) => {
    const { id, result } = JSON.parse(e.detail);
    waiting.get(id)?.(result);
    waiting.delete(id);
  });
  async function send(text, how = {}) {
    text = text.replace(/\r\n?/g, '\n');
    const id = uid();
    const result = await new Promise((done) => {
      waiting.set(id, done);
      setTimeout(() => { waiting.delete(id); done('failed'); }, 4000);
      document.dispatchEvent(new CustomEvent('prompt-library:insert', { detail: JSON.stringify({ id, text, ...how }) }));
    });
    closedAt = performance.now();      // a second tap is counted from when the text is in
    if (result === 'ok') return true;
    const paste = `${MOD}+V`;
    try {
      await navigator.clipboard.writeText(text);
      toast(result === 'no-box' ? `There's no message box on this page, so your prompt was copied. Open a chat and press ${paste}.` : `Claude's message box didn't take the prompt, so it was copied. Clear the box and press ${paste}.`, { label: 'OK', run() {} }, 60000);
    } catch { toast("The prompt couldn't be put in the message box or copied. Refresh this page and try again."); }
    return false;
  }

  // ---------- drawing ----------
  function render() {
    const draw = { home: drawHome, desk: drawDesk, business: drawBusiness, past: drawPast, organize: drawOrganize }[view];
    menu = null;
    if (view !== drawn) { drawn = view; carried = new Set(held); }
    if (capture && { open: 'home', prompt: 'desk', voice: 'business' }[capture.target] !== view) capture = null;
    if (!draw) return;
    frame.replaceChildren(...draw().flat(Infinity).filter(Boolean));
    if (view === 'home') { drawRail(); drawList(); root.getElementById('pl-find').focus(); root.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' }); }
    if (view === 'desk') { paint(); deskFocus(); }
    if (view === 'business') (root.getElementById('pl-voice-name') ?? root.getElementById('pl-md')).focus();
    if (view === 'past') root.querySelector('.rail [aria-current]')?.focus();
    if (view === 'organize') root.getElementById('pl-say')?.focus();
  }
  // Redraws without losing the cursor.
  function keepPlace(draw) {
    const was = root.activeElement, from = ['pl-model', 'pl-level', 'pl-type'].includes(menu?.opener.id) ? menu.opener.id : null, row = from && [...menu.querySelectorAll('button')].indexOf(was), id = was?.id, at = was?.selectionStart, to = was?.selectionEnd, tops = ['.form', '.log', '.doc', '.biz'].map((s) => [s, root.querySelector(s)?.scrollTop]);
    draw();
    for (const [s, top] of tops) { const el = root.querySelector(s); if (el && top && s !== '.log') el.scrollTop = top; }
    const now = id && root.getElementById(id);
    if (now) { now.focus({ preventScroll: true }); if (at != null) try { now.setSelectionRange(at, to); } catch { /* a menu has no cursor */ } }
    // Nobody pressed anything, so the models, levels or types stay open. Otherwise the Enter meant for one would send the message.
    const b = from && root.getElementById(from);
    if (b && !b.disabled) { if (from === 'pl-type') typeMenu(desk, b); else whichMenu(b); menu.querySelectorAll('button')[row]?.focus(); }
  }
  const toHome = () => { if (desk) { selected = desk.at; desk.parked = true; } const via = view === 'desk' && desk?.via; leaveDesk(); past = null; if (via === 'organize' && talk) return showOrganize(); view = 'home'; render(); root.getElementById('pl-find').select(); };

  // ---------- menus ----------
  let chosenAt = -1e9;            // when Enter was last pressed in a menu
  function openMenu(opener, items, place = root.querySelector('.top')) {
    if (menu) { const same = menu.opener === opener; closeMenu(); if (same) return; }
    menu = h('div', { className: 'menu', role: 'group' }, items);
    menu.opener = opener;
    place.append(menu);
    opener.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[data-on] .item') ?? menu.querySelector('button'))?.focus();
  }
  function closeMenu(focus = true) {
    const { opener } = menu ?? {};
    menu?.remove(); menu = null;
    opener?.setAttribute('aria-expanded', 'false');
    if (focus) opener?.focus();
  }
  // Moving on with Tab closes it, because an open menu takes the keys.
  dialog.addEventListener('focusin', (e) => { if (menu && !menu.contains(e.target) && e.target !== menu.opener) closeMenu(false); });
  const item = (label, run, cls = '', more = null) => { const b = btn('', () => { closeMenu(false); run(); }, `item ${cls}`); b.append(h('span', { className: 'grow' }, label), more ?? ''); return b; };

  // ---------- which profile ----------
  function chip() {
    const v = voiceNow(), b = btn('', () => businessMenu(), 'chip', { id: 'pl-chip', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: `Switch profile (${comboLabel(MENU_KEY)})` });
    if (!voices.length) { b.append(icon('plus'), 'Add a profile'); b.removeAttribute('aria-haspopup'); return b; }
    b.append(h('span', {}, 'For'), h('strong', {}, v?.name ?? 'no profile'), icon('down'));
    return b;
  }
  const drawChip = () => root.getElementById('pl-chip')?.replaceWith(chip());
  function businessMenu() {
    if (!voices.length) return startVoice(null);
    const v = voiceNow();
    openMenu(root.getElementById('pl-chip'), [voices.map((x, i) => h('div', { className: 'vrow', 'data-on': x.id === v?.id },
      item(x.name, () => pickVoice(x.id), 'vpick', [x.id === v?.id && icon('check'), voices.length > 1 && LETTERS[i] && cap(LETTERS[i].toUpperCase())].filter(Boolean)[0] ?? null), btn('Edit', () => startVoice(x), 'quiet small', { 'aria-label': `Edit ${x.name}` }))),
    h('hr'), v && item('No profile', () => pickVoice(null)), item('Add a profile', () => startVoice(null))]);
  }
  function pickVoice(id) {
    if (id && !voiceOf(id)) { toast('That profile was deleted in another tab.'); return refresh(); }
    voiceId = id;
    write({ voiceId });
    if (view === 'closed') return toast(id ? `Your prompts are for ${voiceOf(id).name} now` : 'No profile selected');
    if (view === 'desk') { desk.warned = null; keepPlace(render); deskFocus(); } else render();
  }

  // A button that waits for a new shortcut. Clicking anywhere else stops the waiting.
  function listenBtn(target, idle, label, cls, done, extra = {}) {
    const on = capture?.target === target;
    const b = btn(on ? 'Press the keys' : idle, () => (capture?.target === target ? stopCapture() : startCapture(target, done)), `${cls}${on ? ' listen' : ''}`, { ...extra, 'aria-label': on ? 'Shortcut: press the keys' : label });
    b.dataset.idle = idle; b.dataset.label = label;
    return b;
  }
  dialog.addEventListener('mousedown', (e) => {
    const b = capture && root.querySelector('.listen');
    if (!b || e.composedPath().includes(b)) return;
    capture = null;
    b.textContent = b.dataset.idle; b.classList.remove('listen'); b.setAttribute('aria-label', b.dataset.label);
  }, true);
  function startCapture(target, done) { capture = { target, done }; keepPlace(render); root.querySelector('.listen')?.focus(); }
  function stopCapture() { capture = null; keepPlace(render); }

  // ---------- home ----------
  function drawHome() {
    const find = h('input', { id: 'pl-find', type: 'text', autocomplete: 'off', spellcheck: false, value: query, 'aria-label': 'Find a prompt', placeholder: 'Find a prompt, or say what you need', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pl-list', on: { input: () => { query = find.value; selected = null; drawRail(); drawList(); } } });
    const picker = h('input', { type: 'file', id: 'pl-file', accept: '.json,application/json', hidden: true, on: { change: (e) => { const f = e.target.files[0]; e.target.value = ''; restore(f); } } });
    const make = btn('', () => newDesk(), 'main'); make.append(icon('plus'), 'New prompt');
    return [h('div', { className: 'top' }, h('div', { className: 'find' }, icon('search'), find), chip(), make),
      h('div', { className: 'home area' }, h('nav', { className: 'rail', 'aria-label': 'Folders' }), h('section', { className: 'pane', id: 'pl-list', 'aria-label': 'Prompts' })),
      h('div', { className: 'foot typing' }, hint('Esc', 'Close', escHome), h('span', {}, cap('Up'), ' ', cap('Down'), ' choose'), hint('Enter', 'Use', () => useSelected()), logo(), h('span', { id: 'pl-live', className: 'vh', role: 'status' }), picker)];
  }
  let railTop = 0, railAt = null;      // how far the folders are scrolled, and the folder that was last brought into view
  function escHome() { if (!query) return close(); query = ''; selected = null; render(); }
  function drawRail() {
    const rail = root.querySelector('.home .rail');
    if (!rail) return;
    const pick = (id) => { folderId = id; query = ''; selected = null; render(); };
    const b = (id, name, n) => { const on = !query && folderId === id, x = btn('', () => pick(id), '', { title: name, 'aria-current': on ? 'true' : null }); x.append(h('span', { className: 'name' }, name), h('span', { className: 'count' }, String(n))); return x; };
    const opens = `Opens with ${comboLabel(lib.openKey)}`, plus = btn('', addFolder, 'quiet newfolder'); plus.append(icon('plus'), 'New folder');
    const isDark = () => dialog.classList.contains('dark');
    // Like the key hints, a click leaves the cursor where it was.
    const dark = h('button', { type: 'button', id: 'pl-dark', role: 'switch', 'aria-checked': String(isDark()), on: { mousedown: (e) => e.preventDefault(), click: () => setDark(!isDark()) } }, 'Dark mode', h('span', { className: 'track' }));
    // Only the folders scroll. Everything else in this column stays where it is, however many there are.
    const list = h('div', { className: 'folders', on: { scroll: () => { if (list.clientHeight) railTop = list.scrollTop; } } }, lib.folders.map((f) => {
      const x = b(f.id, f.name, f.prompts.length);
      x.draggable = true;
      dragSource(x, 'folder', f.id);
      dropTarget(x, (kind) => (kind === 'prompt' ? 'drop' : null), (kind, id, after) => (kind === 'prompt' ? movePrompt(id, f.id, null) : moveFolder(id, f.id, after)));
      return x;
    }));
    rail.replaceChildren(b(null, 'All prompts', allPrompts().length), list, plus, h('div', { className: 'tools' }, btn('Organize with Claude', () => showOrganize()), btn(CAN_BACK_UP ? 'Back up now' : 'Back up', () => backup()), btn('Restore', () => root.getElementById('pl-file').click()), backupNote(),
      listenBtn('open', opens, `${opens}. Change it`, '', (combo) => { commit((l) => { l.openKey = combo; }); render(); }, { title: 'Change the shortcut that opens this' }), dark, btn('Settings', () => openSettings())));
    list.scrollTop = railTop;
    if (!query && folderId !== railAt) { railAt = folderId; list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }
  }
  const ASK = 'ask-claude';
  let allOpen = false;
  function drawList() {
    const pane = root.querySelector('.home .pane');
    if (!pane) return;
    const q = query.trim(), folder = q ? null : lib.folders.find((f) => f.id === folderId) ?? null;
    if (!folder && !q) folderId = null;
    const found = folder ? folder.prompts.map((prompt) => ({ prompt, folder })) : PLData.search(lib, q, used);
    const open = [...desks.values()].filter((d) => unfinished(d) && (!folder || d.folder === folder.id) && (!q || q.toLowerCase().split(/\s+/).every((w) => `${titleOf(d)} ${d.body}`.toLowerCase().includes(w)))).sort((a, b) => b.left - a.left);
    const shown = found.filter(({ prompt }) => !open.some((d) => d.id === prompt.id)), many = open.length > 4 && !allOpen ? open.splice(3).length : 0;
    const keys = [...open.map((d) => d.at), ...shown.map(({ prompt }) => prompt.id), ...(q ? [ASK] : [])];
    if (!keys.includes(selected)) selected = keys[0] ?? null;
    const row = (key, use, act, extra = {}) => { const r = h('div', { className: `row${key === selected ? ' sel' : ''}`, on: { mousemove: () => { if (selected !== key) select(key); } } }, use, act); r.dataset.key = key; Object.assign(r, extra); return r; };
    const rows = shown.map(({ prompt: p, folder: f }) => {
      const b = btn('', () => use(p), 'use');
      b.append(h('span', { className: 'grow' }, h('span', { className: 'title' }, p.title), h('span', { className: 'sub' }, [!folder && f.name, about(p)].filter(Boolean).join('. '))), p.key ? cap(comboLabel(p.key)) : '');
      const r = row(p.id, b, btn('Change', () => openDesk(p, 'chat'), 'quiet small act', { 'aria-label': `Change ${p.title}` }));
      r.draggable = true;
      dragSource(r, 'prompt', p.id);
      if (folder) dropTarget(r, (kind, after) => (kind === 'prompt' ? (after ? 'below' : 'above') : null), (kind, id, after) => kind === 'prompt' && movePrompt(id, f.id, after ? f.prompts[f.prompts.findIndex((x) => x.id === p.id) + 1]?.id ?? null : p.id));
      return r;
    });
    const waits = open.map((d) => {
      const b = btn('', () => showDesk(d), 'use');
      b.append(h('span', { className: 'grow' }, h('span', { className: 'title' }, titleOf(d)), h('span', { className: 'sub' }, d.run ? 'Claude is working on it' : d.asked ? 'Claude asked you something' : d.error ? "Claude couldn't finish. Your text is still here" : noneYet(d) ? 'Claude asked you something' : !dirty(d) ? 'You started a message to Claude' : d.id ? 'You changed it and haven\'t saved it' : 'You haven\'t saved it yet')), h('span', { className: 'tag' }, 'Continue'));
      return row(d.at, b, btn('Discard', () => discard(d), 'quiet small act', { 'aria-label': `Discard the changes to ${titleOf(d)}` }));
    });
    const offer = !q && CAN_BACK_UP && !safe && ownPrompts();
    const makeB = btn('', () => askNew(q), 'use');
    makeB.append(icon('plus'), h('span', { className: 'grow' }, h('span', { className: 'title' }, `Ask Claude to write this prompt: "${q}"`), h('span', { className: 'sub' }, rows.length ? 'If none of these fit' : 'Nothing saved matches that')));
    pane.replaceChildren(...[
      folder && h('div', { className: 'bar' }, h('h2', {}, folder.name), btn('Rename', () => renameFolder(folder), 'quiet small'), btn('Delete folder', () => deleteFolder(folder), 'quiet small')),
      offer && h('div', { className: 'setup' }, h('div', {}, h('h2', {}, 'Keep your prompts and profiles safe'), h('p', {}, 'They are stored only in this browser. Set up a backup file once, and it updates by itself.')), h('span', { className: 'go' }, btn('Not now', noBackup, 'quiet'), btn('Set up backup', () => openSettings(true), 'main'))),
      !q && !offer && !voices.length && h('div', { className: 'setup' }, h('div', {}, h('h2', {}, 'Start with a profile'), h('p', {}, 'Describe your business, a persona or a brand voice once. Chat about it or let Claude interview you, and your prompts carry it from then on.')), btn('Add a profile', () => startVoice(null), 'main')),
      waits.length > 0 && [h('div', { className: 'group' }, 'Not finished'), waits, many > 0 && btn(`Show ${many} more`, () => { allOpen = true; drawList(); }, 'quiet small'), rows.length > 0 && h('div', { className: 'group' }, 'Saved')],
      rows, q && row(ASK, makeB, null),
      !rows.length && !q && !waits.length && h('div', { className: 'empty' }, folder ? 'This folder is empty. Make a prompt for it, or drag one onto its name.' : 'You have no prompts yet.', btn('New prompt', () => newDesk(), 'main')),
    ].flat(Infinity).filter(Boolean));
  }
  function about(p) {
    const own = PLVars.list(p.body).filter((v) => !PLData.fromVoice(v)).map((v) => v.name);
    return [own.length ? `Asks for ${listed(own, 3)}` : 'Ready to use', p.business === false && voices.length > 0 && 'Your profile is left out', p.attach?.some(voiceOf) && `With ${listed(p.attach.map(voiceOf).filter(Boolean).map((v) => v.name), 2)}`].filter(Boolean).join('. ');
  }
  function select(key) { selected = key; for (const r of root.querySelectorAll('.pane .row')) r.classList.toggle('sel', r.dataset.key === key); }
  function useSelected() { root.querySelector('.pane .row.sel .use')?.click(); }
  function moveSelection(step) {
    const rows = [...root.querySelectorAll('.pane .row')], i = rows.findIndex((r) => r.dataset.key === selected);
    if (!rows.length) return;
    const to = rows[Math.max(0, Math.min(rows.length - 1, i + step))];
    select(to.dataset.key); to.scrollIntoView({ block: 'nearest' });
    const live = root.getElementById('pl-live'); if (live) live.textContent = `${to.querySelector('.title')?.textContent}, ${rows.indexOf(to) + 1} of ${rows.length}`;
  }

  // ---------- one prompt ----------
  // What is in `d`: the prompt (id, title, body, key, folder, business, attach) as it stands now, `saved` as it was saved, `values` typed into its blanks, and the chat about it.
  // For the chat: `how` is the way picked, `asker` the way whose question or ending is the last thing Claude said, `suggest` and `finished` came with that, and `scratch` says there was no prompt when the interview began.
  const shape = (d) => JSON.stringify([d.title, d.body, d.key, d.folder, d.business, ...(d.attach?.length ? [d.attach] : [])]);
  // The profiles attached to a prompt. One that was deleted stays in the list, so it comes back with an Undo.
  const attachedTo = (d) => (d.attach ?? []).map(voiceOf).filter(Boolean);
  const inFrontOf = (d) => PLData.inFront(d, voiceNow(), attachedTo(d));
  const dirty = (d) => d.saved !== shape(d);
  // An interview that hasn't led to a prompt yet. What the person said in it is all there is, so it is kept like a prompt.
  const noneYet = (d) => d.scratch && !d.body.trim() && d.talk.length > 0;
  // What the person said themselves, newest last, without what our buttons said for them.
  const saidBy = (d, last = 0) => d.talk.filter((t) => t.from === 'person').slice(-last).filter((t) => !t.auto).map((t) => t.text);
  const unfinished = (d) => !!(d.run || d.asked || noneYet(d) || d.input.trim() || (dirty(d) && (d.id || d.body.trim() || d.title.trim() || d.talk.length)) || (d.error && !d.id));
  // The first words, with blanks shown by their names, cut at a word.
  const firstWords = (text) => { const line = PLVars.pieces(text.trim().split('\n')[0].replace(/^#+\s*/, '')).map((p) => p.text ?? p.name.toLowerCase()).join(''); return line.length <= 60 ? line.replace(/[.:,;]$/, '') : `${line.slice(0, 60).replace(/\s+\S*$/, '')}\u2026`; };
  const titleOf = (d) => d.title.trim() || firstWords(d.body) || (noneYet(d) && firstWords(saidBy(d)[0] ?? '')) || firstWords(d.input) || firstWords(saidBy(d)[0] ?? '') || 'New prompt';
  function makeDesk(p, folder) {
    const d = { at: p?.id ?? uid(), id: p?.id ?? null, title: p?.title ?? '', body: p?.body ?? '', key: p?.key ?? null, folder: folder ?? lib.folders[0]?.id ?? NEW_FOLDER, newFolder: lib.folders.length ? null : 'My prompts', business: p?.business !== false, attach: [...(p?.attach ?? [])],
      values: Object.create(null), typed: 0, tab: p ? 'fill' : 'chat', doc: p ? 'read' : 'edit', type: 'auto', how: 'chat', asker: null, suggest: '', finished: false, scratch: false, talk: [], input: '', run: null, text: '', since: 0, error: null, asked: null, undo: [], redo: [], before: null, cuts: false, naming: null, warned: null, problem: '', past: 0, was: null, way: null, left: Date.now() };
    d.saved = shape(d);
    return d;
  }
  function openDesk(p, tab = 'fill') {
    const d = desks.get(p.id) ?? makeDesk(p, folderOf(p.id).id);
    desks.set(d.at, d);
    d.tab = tab;
    showDesk(d);
  }
  function showDesk(d) {
    desk = d; d.away = false; d.parked = false; d.checked = false; if (d.id && !dirty(d)) d.doc = 'read'; d.via = view === 'organize' ? 'organize' : view === 'past' || view === 'business' ? d.via : null; d.warned = null; d.back = Object.values(d.values).some(Boolean);
    if (d.id) meetSaved(d);
    view = 'desk';
    if (dialog.open) render(); else open('desk');
    checkReady();
    if (d.id) pastOf(d.id).then((list) => { d.past = list.length; }, () => {});
  }
  function newDesk(body = '') {
    query = '';
    const d = makeDesk(null, folderId);
    body = PLData.withoutBusiness(body); d.body = body; if (body) { d.tab = 'fill'; d.doc = 'edit'; }
    desks.set(d.at, d);
    showDesk(d);
    return d;
  }
  // Text that starts with a "Title:" line, and maybe a "Folder:" line, fills those in.
  function readInto(d, text) {
    const m = text.match(/^[#*_ ]{0,4}title:[*_]*[ \t]*(.+?)[*_]*[ \t]*(?:\n\s*[#*_ ]{0,4}folder:[*_]*[ \t]*(.+?)[*_]*[ \t]*)?(?:\n|$)/i), rest = PLData.withoutBusiness(m?.[2] ? text.slice(m[0].length) : text);
    d.body = rest;
    if (m && rest) {
      d.title = m[1].trim();
      const match = m[2] && lib.folders.find((f) => f.name.toLowerCase() === m[2].trim().toLowerCase());
      if (match) d.folder = match.id; else if (m[2]) { d.newFolder = m[2].trim(); d.folder = NEW_FOLDER; }
    } else if (m) d.body = text;
    return !!d.body;
  }
  function askNew(text) { const d = newDesk(); d.input = text; d.filledAt = performance.now(); query = ''; render(); const box = root.getElementById('pl-say'); box?.setSelectionRange(text.length, text.length); }
  // Optimize and Add to library, in the bar above Claude's message box: the usual screen, with the message in it. Nothing is sent or saved by this.
  // The prompt remembers the whole message (`was`) and which button it was (`way`), so it can take the message's place later, and pressing again goes back to it.
  let cameAt = -1e9, coming = false;
  const came = () => { cameAt = pickedAt = performance.now(); };
  // The second half of a double press on the bar. It must not land on whatever opened there.
  const second = (e) => e.detail > 1 && performance.now() - cameAt < 500;
  async function fromBar(way, text, was) {
    if (coming || view !== 'closed') return;
    coming = true; came();
    const ok = await welcome(true).finally(() => { coming = false; });
    if (!ok || view !== 'closed') return;
    came();
    const old = [...desks.values()].find((d) => d.way === way && d.was === was && unfinished(d)), twin = !old && way === 'add' && allPrompts().find((p) => p.body.trim() === text);
    if (old) showDesk(old); else if (twin) openDesk(twin); else if (way === 'add') newDesk(text); else askNew(text);
    Object.assign(desk, { was, way });
    if (!twin) return;
    await ready;      // the panel is open then, and the message belongs in it
    toast(`You already have this prompt. It's in ${folderOf(twin.id).name}.`);
  }
  // Whether the message a prompt came from is still all there is in Claude's box.
  const replaces = (d) => d.was != null && widget.read() === d.was;
  // Nothing is asked when leaving: unfinished prompts wait on the first screen.
  function leaveDesk() { if (view === 'desk' && desk) { desk.left = Date.now(); if (!desk.id && !unfinished(desk)) desks.delete(desk.at); } }
  async function discard(d) {
    if (!await ask({ title: d.id ? `Discard your changes to "${titleOf(d)}"?` : `Discard "${titleOf(d)}"?`, more: d.id ? 'It goes back to how it was last saved.' : "It was never saved, so it will be gone.", yes: 'Discard', no: 'Keep it' })) return;
    d.run?.stop(); desks.delete(d.at); if (desk === d) desk = null;
    if (view === 'desk') view = 'home';
    render();
  }
  // The saved prompt may have been changed or deleted elsewhere. Without changes here, the newer one is shown.
  function meetSaved(d) {
    const back = !d.id && promptOf(d.gone ?? d.at);      // deleted, and then brought back with Undo
    if (back && !d.gone && (d.away || d.body === back.body)) Object.assign(d, { title: back.title, body: back.body, key: back.key ?? null, folder: folderOf(back.id).id, business: back.business !== false, attach: [...(back.attach ?? [])] }, d.away && { values: Object.create(null), input: '' });      // saved in another tab: nothing here is newer
    if (back) { Object.assign(d, { id: back.id, gone: null, problem: '' }); d.saved = shape({ ...back, key: back.key ?? null, folder: folderOf(back.id).id, business: back.business !== false }); }
    if (!d.id) return;
    const now = promptOf(d.id);
    if (!now && !dirty(d) && !(desk === d && view === 'desk')) return;      // nothing of the person's is in it, so it goes too
    if (!now) { Object.assign(d, { id: null, gone: d.id, past: 0, saved: '', problem: 'This prompt was deleted somewhere else. Save it if you want to keep it.' }); return; }
    if (dirty(d)) return;
    Object.assign(d, { title: now.title, body: now.body, key: now.key ?? null, folder: folderOf(d.id).id, business: now.business !== false, attach: [...(now.attach ?? [])] });
    d.saved = shape(d);
  }
  async function use(p) {
    const d = desks.get(p.id);
    if (d && unfinished(d)) return openDesk(p);
    if (PLVars.list(p.body).some((v) => !PLData.fromVoice(v) || !PLData.valueFrom(v, voiceNow()))) return openDesk(p);
    const voice = voiceNow(), pieces = PLData.assemble(p, valuesOf(p.body, {}), voice, attachedTo(p)), whose = pieces.filter((x) => x.business).map((x) => x.who);
    close(); wasUsed(p.id);
    if (await send(PLData.finished(pieces)) && whose.length) toast(`Added, with the ${whose.length === 1 ? 'profile' : 'profiles'} ${listed(whose)}.`);
  }
  function wasUsed(id) { if (!id) return; used = { ...used, [id]: Date.now() }; write({ used }); }

  const valueOf = (v, values) => values[v.key] ?? PLData.valueFrom(v, voiceNow()) ?? v.start;
  const valuesOf = (body, values) => Object.fromEntries(PLVars.list(body).map((v) => [v.key, PLData.fromVoice(v) ? PLData.valueFrom(v, voiceNow()) ?? values[v.key] ?? v.start : v.options && !v.options.includes(values[v.key]) ? v.start : valueOf(v, values)]));
  // The blanks the person fills in. Details the profile already gives aren't asked for again.
  const blanksOf = (d) => PLVars.list(d.body).filter((v) => (v.key !== 'voice' || v.options) && !(PLData.fromVoice(v) && PLData.valueFrom(v, voiceNow())));
  const emptyOf = (d) => { const all = valuesOf(d.body, d.values); return blanksOf(d).filter((v) => !String(all[v.key] ?? '').trim()); };

  function drawDesk() {
    const d = desk, blank = !d.body.trim() && !d.talk.length, none = noneYet(d), back = btn('', () => toHome(), 'quiet icon', { 'aria-label': 'Back to your prompts', title: 'Back (Esc)' });
    back.append(icon('back'));
    const more = btn('', () => deskMenu(more), 'quiet icon', { 'aria-label': 'More', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Shortcut, earlier versions, delete' });
    more.append(icon('dots'));
    const name = h('input', { id: 'pl-title', className: 'name', value: d.title, placeholder: d.body.trim() ? titleOf(d) : 'New prompt', 'aria-label': 'Title', on: { input: () => { d.title = name.value; drawFoot(); } } });
    const place = h('select', { 'aria-label': 'Folder', title: 'Folder', on: { change: () => { d.folder = place.value; drawFoot(); } } }, lib.folders.map((f) => h('option', { value: f.id, selected: f.id === d.folder }, f.name)), d.newFolder && h('option', { value: NEW_FOLDER, selected: d.folder === NEW_FOLDER }, `${d.newFolder} (new)`));
    const tabB = (id, label, extra) => { const b = btn('', () => { d.tab = id; render(); }, '', { role: 'tab', id: `pl-tab-${id}`, 'aria-selected': String(d.tab === id) }); b.append(label, extra || ''); return b; };
    return [h('div', { className: 'top' }, back, name, place, chip(), more),
      h('div', { className: 'desk area' },
        h('section', { className: 'left', 'aria-label': d.tab === 'fill' ? 'Fill in' : 'Change with Claude' },
          !blank && !none && h('div', { className: 'tabs', role: 'tablist' }, tabB('fill', 'Fill in'), tabB('chat', 'Change with Claude', d.run && d.tab !== 'chat' && h('span', { className: 'dot' }))),
          d.tab === 'fill' && !blank && !none ? drawFill(d) : drawTalk(d, blank)),
        h('section', { className: 'right', 'aria-label': 'The prompt' })),
      h('div', { className: 'foot' })];
  }
  function deskFocus() {
    const d = desk;
    if (!d) return;
    if (d.tab === 'chat' || !d.body.trim()) return (aiReady && !aiReady.ready && !d.body.trim() && root.getElementById('pl-body') || root.getElementById('pl-say'))?.focus();
    if (d.doc === 'edit' && !d.id) { const b = root.getElementById('pl-body'); b?.focus(); b?.setSelectionRange(0, 0); return; }
    const empty = emptyOf(d)[0], f = empty ? fieldFor(empty.key) : fieldsNow()[0];
    (f ?? root.querySelector('.foot .main'))?.focus(); if (!empty) f?.select?.();
  }
  function deskMenu(opener) {
    const d = desk;
    openMenu(opener, [item(d.key ? `Shortcut: ${comboLabel(d.key)}` : 'Give it a shortcut', () => { d.keying = true; keepPlace(render); startCapture('prompt', (combo) => { d.key = combo; d.keying = false; render(); toast(`${comboLabel(combo)} will open this prompt once you save.`); }); }),
      d.key && item('Remove the shortcut', () => { d.key = null; render(); }),
      d.past > 0 && item('Earlier versions', () => showPast(d.id), '', h('span', { className: 'sub' }, String(d.past))),
      d.id && item('Make a copy', () => { const c = newDesk(d.body); Object.assign(c, { title: `${titleOf(d)} copy`, folder: d.folder, business: d.business, attach: [...d.attach], doc: 'read' }); render(); }),
      dirty(d) && (d.id || d.body.trim()) && item('Discard changes', () => discard(d)),
      d.id && [h('hr'), item('Delete this prompt', () => deletePrompt(d.id), 'bad')]]);
  }

  // Left side: the blanks.
  const fieldsNow = () => [...root.querySelectorAll('.form .field')];
  const fieldFor = (key) => fieldsNow().find((f) => f.dataset.key === key);
  function drawFill(d) {
    const all = blanksOf(d), values = valuesOf(d.body, d.values), voice = voiceNow(), auto = PLVars.list(d.body).filter((v) => v.key !== 'voice' && PLData.fromVoice(v) && PLData.valueFrom(v, voice));
    const missing = new Set(d.warned ? emptyOf(d).map((v) => v.key) : []);
    const fields = all.map((v) => {
      const on = { input: (e) => { d.values[v.key] = e.target.value; d.warned = null; e.target.classList.remove('miss'); paint(v.key); }, focus: () => paintDoc(v.key) }, id = `pl-fill-${v.key}`;
      const f = v.options ? h('select', { id, on }, v.options.map((o) => h('option', { value: o, selected: o === values[v.key] }, o))) : h('textarea', { id, rows: 1, value: values[v.key] ?? '', spellcheck: true, on });
      f.className = `field${missing.has(v.key) ? ' miss' : ''}`; if (missing.has(v.key)) f.setAttribute('aria-invalid', 'true'); f.dataset.key = v.key;
      return h('label', {}, v.name, f);
    });
    return h('div', { className: 'form', role: 'tabpanel' },
      d.back && h('p', { className: 'sub' }, 'These are your answers from before. ', btn('Start fresh', () => { d.values = Object.create(null); d.back = false; render(); }, 'link')),
      !d.back && d.last && Object.values(d.last).some((x) => x.trim()) && !Object.values(d.values).some(Boolean) && h('p', { className: 'sub' }, btn('Use your last answers', () => { d.values = Object.assign(Object.create(null), d.last); d.back = true; render(); }, 'link'), ` ${listed(Object.values(d.last).filter((x) => x.trim()).map((x) => x.trim().split('\n')[0].slice(0, 24)), 3)}`),
      fields.length ? fields : d.doc === 'edit' ? [h('h3', {}, 'Does anything change each time?'), h('p', {}, 'Those parts are variables, such as a name or a price. Select one in the text and press Create a variable. You fill it in here each time.')] : h('p', {}, 'Nothing to fill in. This prompt is ready to use.'),
      auto.length > 0 && h('p', { className: 'sub' }, `${listed(auto.map((v) => v.name))} ${auto.length === 1 ? 'comes' : 'come'} from ${voice.name}.`),
      d.doc !== 'edit' && h('p', { className: 'sub' }, 'Something not right? ', btn('Change it with Claude', () => { d.tab = 'chat'; render(); }, 'link'), ' or ', btn('edit the text', () => { d.doc = 'edit'; paint(); root.getElementById('pl-body').focus(); }, 'link'), '. Your answers stay.'));
  }
  function nextField() {
    const all = fieldsNow(), i = all.indexOf(root.activeElement), next = desk.checked ? [...all.slice(i + 1), ...all.slice(0, Math.max(0, i))].find((f) => !f.value.trim()) : all[i + 1];
    if (next) { next.focus(); next.select?.(); next.scrollIntoView({ block: 'nearest' }); } else if (i >= 0) putIn();
  }

  // Right side: the prompt, as it goes into the chat.
  function paint(now) { if (view !== 'desk') return; paintDoc(now); drawFoot(); }
  function paintDoc(now) {
    const d = desk, side = root.querySelector('.right');
    if (!side) return;
    const keep = side.querySelector('.doc')?.scrollTop ?? 0, showBiz = side.querySelector('.doc details')?.open, editing = d.doc === 'edit';
    if (editing && side.querySelector('#pl-body') && now !== 'again') { drawBlankbar(d); return; }
    const voice = voiceNow(), places = PLData.needsVoice(d.body), swap = btn(editing ? 'Done' : 'Edit the text', () => { d.doc = editing ? 'read' : 'edit'; d.naming = null; d.before = null; render(); if (!editing) root.getElementById('pl-body')?.focus(); }, 'small');
    const also = attachedTo(d).filter((v) => v !== voice || (!d.business && !places)), again = (id) => { d.warned = null; paint(); const uses = d.tab === 'chat' && d.body.trim() && root.querySelector('.uses'); if (uses) uses.replaceWith(h('p', { className: 'sub uses' }, usesDesk(d, 'this prompt', 'this chat'))); root.getElementById(id)?.focus(); };
    const include = h('input', { type: 'checkbox', id: 'pl-include', checked: d.business, on: { change: (e) => { d.business = e.target.checked; again('pl-include'); } } });
    const attach = btn('', () => attachMenu(d, attach, again), 'small', { id: 'pl-attach', 'aria-haspopup': 'true', 'aria-expanded': 'false' }); attach.append(icon('plus'), 'Attach a profile');
    const off = (v) => { const b = btn('\u00d7', () => { d.attach = d.attach.filter((id) => id !== v.id); again('pl-attach'); }, 'quiet small', { 'aria-label': `Take off ${v.name}`, title: 'Take it off this prompt' }); return b; };
    const head = [h('div', { className: 'dochead' }, h('h3', {}, editing ? (d.body.trim() ? 'The text' : noneYet(d) ? 'Your prompt' : 'Or paste a prompt you already have') : 'What goes into the chat'), d.body.trim() ? swap : btn("Use what's in Claude's message box", fromBox, 'small')),
      (d.before != null || d.undo.length > 0 || d.redo.length > 0) && !editing && !d.run && h('div', { className: `changed${d.before == null ? ' calm' : ''}`, role: 'status' }, h('b', {}, d.before == null ? (d.undo.length ? 'Changed with Claude earlier' : 'You undid the changes') : d.cuts ? 'What was added and removed' : freshLines(d) ? 'Claude changed the highlighted lines' : 'Claude took something out'), d.before != null && btn(d.cuts ? 'Show the result' : 'Show what was removed', () => { d.cuts = !d.cuts; d.look = true; paint(); }, 'small'), d.undo.length > 0 && btn('Undo', () => undo(), 'small'), d.redo.length > 0 && btn('Redo', () => undo(true), 'small')),
      d.problem && h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, d.problem)),
      !editing && (voices.length ? h('div', { className: 'with' }, voice && !places && h('label', { className: 'include' }, include, h('span', {}, 'Include ', h('b', {}, voice.name), !d.business && h('span', { className: 'sub' }, ' (left out of this prompt)'))), also.map((v) => h('span', { className: 'att' }, h('b', {}, v.name), off(v))), attach)
        : h('p', { className: 'nobiz sub' }, btn('Add a profile', () => startVoice(null), 'link'), ' and Claude will know who this is for.'))];
    if (editing) {
      const body = h('textarea', { id: 'pl-body', className: 'write', value: d.body, 'aria-label': 'Prompt text', placeholder: noneYet(d) ? 'Claude writes it here as soon as it is clear what it is for, and works in every answer.\n\nYou can also paste or write one yourself.' : 'Paste or write it here.\n\nYou can turn the parts that change into variables afterwards.', on: { input: () => { const was = !d.body.trim(); d.body = body.value; d.before = null; d.warned = null; if (d.naming) { d.naming = null; delete root.querySelector('.blankbar').dataset.sig; } if (was !== !d.body.trim()) { if (d.body.trim() && !d.talk.length) d.tab = 'fill'; keepPlace(render); } else { redrawForm(); drawFoot(); drawBlankbar(d); root.getElementById('pl-title').placeholder = d.body.trim() ? titleOf(d) : 'New prompt'; } }, select: () => drawBlankbar(d), keyup: () => drawBlankbar(d), mouseup: () => setTimeout(() => drawBlankbar(d)) } });
      side.replaceChildren(...[...head, d.body.trim() && h('div', { className: 'blankbar' }), body].flat().filter(Boolean));
      d.naming = null; drawBlankbar(d);
      return;
    }
    const values = valuesOf(d.body, d.values), doc = h('div', { className: 'doc', tabIndex: 0, 'aria-label': 'What goes into the chat' });
    const mark = (p) => { const m = h('mark', { className: `${p.blank ? 'blank' : d.values[p.key] == null && !PLData.fromVoice({ key: p.key }) ? 'start' : ''}${p.key === now ? ' now' : ''}`, title: `Change ${p.name}`, on: { click: () => { if (d.tab !== 'fill') { d.tab = 'fill'; render(); } const f = fieldFor(p.key); f?.focus(); f?.select?.(); } } }, p.text || p.name); return m; };
    const biz = (p) => h('details', { open: !!showBiz }, h('summary', {}, `What Claude is told about ${p.who}`), h('pre', {}, p.business.replace(/<\/?(profile|writing_samples)>\n?/g, '').trim()));
    const put = (pieces) => pieces.filter((p) => !p.lead || p.text.trim()).map((p) => (p.business ? biz(p) : p.lead ? h('p', { className: 'sub lead' }, p.text.trim()) : p.key ? (p.drop ? '' : mark(p)) : p.text));
    if (d.before != null && d.cuts) doc.append(...PLData.changes(named(d.before), named(d.body)).map((p) => (p.kind === 'same' ? p.text : h(p.kind === 'new' ? 'ins' : 'del', {}, p.text))));
    else if (d.before != null) {
      const old = new Set(d.before.split('\n').map((x) => x.trim())), lead = PLData.assemble({ body: '', business: places ? false : d.business }, {}, voice, also);
      doc.append(...put(lead), ...d.body.split('\n').flatMap((line, i) => { const parts = put(PLData.assemble({ body: line, business: false }, values, voice)); return [i ? '\n' : '', ...(line.trim() && !old.has(line.trim()) ? [h('ins', {}, parts)] : parts)]; }));
    } else doc.append(...put(PLData.assemble(d, values, voice, also)));
    side.replaceChildren(...head.filter(Boolean), doc);
    doc.scrollTop = keep;
    if (d.look) { d.look = false; const at = doc.querySelector('ins,del'); if (at) doc.scrollTop = at.offsetTop - doc.offsetTop - doc.clientHeight / 4; }
    const at = now && doc.querySelector('.now');
    if (at && (at.offsetTop - doc.offsetTop < doc.scrollTop || at.offsetTop - doc.offsetTop > doc.scrollTop + doc.clientHeight - 30)) doc.scrollTop = at.offsetTop - doc.offsetTop - doc.clientHeight / 3;
  }
  // One press attaches a profile to this prompt. It stays with the prompt once that is saved.
  function attachMenu(d, opener, again) {
    const free = voices.filter((v) => !inFrontOf(d).includes(v) && !(v === voiceNow() && PLData.needsVoice(d.body))), make = () => startVoice(null, d);
    if (!free.length) return make();
    const put = (v) => { if (!voiceOf(v.id)) { toast('That profile was deleted in another tab.'); return paint(); } if (v === voiceNow()) d.business = true; else d.attach = [...d.attach.filter((id) => id !== v.id), v.id]; again('pl-attach'); };
    openMenu(opener, [free.map((v, i) => item(v.name, () => put(v), 'vpick', h('span', { className: 'sub' }, PLData.kindName(v), ' ', LETTERS[i] && cap(LETTERS[i].toUpperCase())))), h('hr'), item('Make a new profile', make)], root.querySelector('.with'));
  }
  // The text with each blank shown by its name, for the places where nothing can be typed.
  const labels = (text) => { const by = new Map(PLVars.list(text).map((v) => [v.key, v])); return (p) => { const v = by.get(p.key); return `${p.name}${v?.options ? `: ${v.options.join(', ')}` : v?.start ? `, starts as ${v.start}` : ''}`; }; };
  const named = (text) => { const label = labels(text); return PLVars.pieces(text).map((p) => p.text ?? `[${label(p)}]`).join(''); };
  const reading = (text) => { const label = labels(text); return PLVars.pieces(text.replace(/\{\{?[^{}]*$/, '')).map((p) => p.text ?? h('mark', { className: 'blank' }, label(p))); };
  const freshLines = (d) => { const old = new Set(d.before.split('\n').map((x) => x.trim())); return d.body.split('\n').some((x) => x.trim() && !old.has(x.trim())); };
  function redrawForm() { const f = desk.body.trim() && root.querySelector('.left .form'); if (f) { const top = f.scrollTop, next = drawFill(desk); f.replaceWith(next); next.scrollTop = top; } }
  // Reads Claude's message box, only when this button is pressed. The bar knows which box that is and how to read it. Where it finds none, the one with the most text.
  function fromBox() {
    const box = [...document.querySelectorAll('[contenteditable="true"], textarea')].filter((el) => el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]')).sort((a, b) => b.textContent.length - a.textContent.length)[0];
    let text = widget.findBox() ? widget.read() : (box?.value ?? [...(box?.children ?? [])].map((p) => p.innerText.replace(/\n$/, '')).join('\n')).trim();
    text = PLData.withoutBusiness(text);
    if (!text) return toast("Claude's message box is empty. Type or paste your prompt here instead.");
    Object.assign(desk, { body: text, tab: 'fill', doc: 'edit' });
    render();
  }

  // Turning words into blanks, without knowing about {{ }}.
  const BRACKETS = /\[([\p{L}][^\[\]{}\n|:=]{1,38})\](?!\()|(?<![{\w])\{([\p{L}][^{}\n|:=]{1,38})\}(?!\})/gu;
  const cleanName = (v) => v.replace(/[{}|=:\\\n]/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const insideCode = (text, from, to) => [...text.matchAll(/\{\{[^{}]*\}\}/g)].some((m) => from < m.index + m[0].length && to > m.index);
  const loose = (text) => text.split(/(\{\{[^{}]*\}\})/);      // every second piece is a blank
  // Typed in the way a person would, so Ctrl+Z takes it back.
  function typeIn(body, from, to, text) { body.focus(); body.setSelectionRange(from, to); if (!document.execCommand('insertText', false, text)) { body.setRangeText(text, from, to, 'end'); body.dispatchEvent(new Event('input')); } }
  function drawBlankbar(d) {
    const bar = root.querySelector('.blankbar'), body = root.getElementById('pl-body');
    if (!bar || !body || d.naming) return;
    const from = body.selectionStart, to = body.selectionEnd, picked = body.value.slice(from, to), found = [...new Set([...loose(d.body).filter((_, i) => !(i % 2)).join('\n').matchAll(BRACKETS)].map((m) => m[0]))];
    const sig = JSON.stringify([!!picked.trim(), found]);
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    bar.replaceChildren(...[
      btn('Create a variable', () => nameBlank(d), 'small', { title: 'Select the words that change each time, then press this', on: { mousedown: (e) => e.preventDefault(), click: () => nameBlank(d) } }),
      found.length > 0 && btn(`Turn ${listed(found, 2)} into ${found.length === 1 ? 'a variable' : 'variables'}`, () => { typeIn(body, 0, body.value.length, loose(body.value).map((part, i) => (i % 2 ? part : part.replace(BRACKETS, (m, a, b) => `{{${cleanName(a ?? b).replace(/^./u, (c) => c.toUpperCase())}}}`))).join('')); if (d.tab !== 'fill') { d.tab = 'fill'; keepPlace(render); } }, 'small'),
      h('span', { className: 'sub' }, picked.trim() ? 'The selected words become the variable.' : 'Select the words that change, or add an empty one where the cursor is.'),
    ].filter(Boolean));
  }
  function nameBlank(d) {
    const body = root.getElementById('pl-body'), bar = root.querySelector('.blankbar'), text = body.value;
    let from = body.selectionStart, to = body.selectionEnd;
    while (from < to && /\s/.test(text[from])) from++; while (to > from && /\s/.test(text[to - 1])) to--;      // spaces around the words stay
    if (insideCode(text, from, to)) return toast('Those words are already in a variable.');
    const words = text.slice(from, to), whole = new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'), edge = /^[\p{L}\p{N}]{2}$/u, cut = !words || edge.test((text[from - 1] ?? ' ') + words[0]) || edge.test(words.at(-1) + (text[to] ?? ' '));
    const times = words.length > 1 && !cut ? loose(text).filter((_, i) => !(i % 2)).join('\n').match(whole)?.length ?? 1 : 1;      // whole words only
    if (words.length > 300) return toast('Select fewer words for a variable. A name, a place or a short phrase works best.');
    d.naming = true;
    const plain = words && !words.includes('\n') && !/[{}|]/.test(words), many = h('input', { type: 'checkbox', checked: true });
    const name = h('input', { id: 'pl-blank-name', value: '', placeholder: 'Customer name', on: { keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } } } });
    const choices = h('input', { id: 'pl-blank-choices', value: '', placeholder: 'short, medium, long' });
    const stop = () => { d.naming = null; delete bar.dataset.sig; body.focus(); body.setSelectionRange(from, to); drawBlankbar(d); };
    const done = () => {
      const label = cleanName(name.value), list = choices.value.split(/,(?!\d{3}(?!\d))/).map((x) => x.replace(/[{}|]/g, '').trim()).filter(Boolean);
      const code = list.length > 1 ? `{{${label}: ${list.join(' | ')}}}` : `{{${label}}}`;
      if (!label || !PLVars.list(code).length) { name.classList.add('miss'); name.focus(); return toast('Give the variable a short name, such as City or Customer name.'); }
      const { key } = PLVars.list(code)[0], twin = PLVars.list(text).find((v) => v.key === key);
      if (key === 'voice' || (twin && (list.length > 1 || (plain && (d.values[key] ?? twin.start ?? '') !== words && (d.values[key] || twin.start || twin.options))))) { name.classList.add('miss'); name.focus(); return toast(`"${label}" is already used for something else here. Give this variable another name.`); }
      if (plain && list.length < 2) d.values[key] = words;      // today's answer, never the next customer's
      d.naming = null; delete bar.dataset.sig;
      if (times > 1 && many.checked) {
        let first = true;
        const swap = (part) => part.split(whole).reduce((out, x, i) => (i ? `${out}${first ? ((first = false), code) : `{{${label}}}`}${x}` : x), '');
        typeIn(body, 0, text.length, text.split(/(\{\{[^{}]*\}\})/).map((part, i) => (i % 2 ? part : swap(part))).join(''));
      } else typeIn(body, from, to, code);
      if (d.tab !== 'fill') { d.tab = 'fill'; keepPlace(render); } root.getElementById('pl-body')?.focus();
    };
    const add = btn('Create the variable', done, 'make');
    bar.replaceChildren(...[h('label', {}, 'Name of the variable', name), h('label', {}, 'Choices ', h('small', {}, 'if any'), choices), times > 1 && h('label', { className: 'all' }, many, `Use it in all ${times} places that say "${words.slice(0, 30)}"`), h('div', { className: 'acts' }, add, btn('Cancel', stop, 'quiet'))].filter(Boolean));
    name.focus();
  }

  // The line at the bottom: one main button, always the next step.
  function drawFoot() {
    const d = desk, foot = root.querySelector('.foot');
    if (!foot || view !== 'desk') return;
    const has = !!d.body.trim(), changed = dirty(d), voice = voiceNow(), named = voices.length > 1 && voice && (PLData.addsBusiness(d) || PLData.usesVoice(d.body)) ? ` for ${voice.name}` : '';
    const toFill = d.tab === 'chat' && has && emptyOf(d).length > 0;
    d.swap = has && replaces(d);      // putIn() only replaces the message when the button said so
    const put = btn(toFill ? 'Fill in the variables' : d.warned ? (d.swap ? 'Replace it anyway' : 'Put it in anyway') : d.swap ? `${changed ? 'Save and replace' : 'Replace'} my message` : `${changed ? 'Save and put' : 'Put'} in chat${named}`, () => (toFill ? toBlanks() : putIn()), 'main', { disabled: !has || (d.run && d.tab === 'chat'), title: `${MOD}+Enter` });
    const copy = btn('', copyIt, 'quiet icon', { disabled: put.disabled, 'aria-label': 'Copy the prompt', title: 'Copy the prompt' }); copy.append(icon('copy'));
    const onField = d.tab === 'fill' && has && blanksOf(d).length > 0;
    foot.replaceChildren(...[hint('Esc', 'Your prompts', () => toHome()),
      d.warned ? h('span', { className: 'warn', role: 'alert' }, d.warned) : capture?.target === 'prompt' ? listenBtn('prompt', 'No new shortcut', 'Shortcut for this prompt', 'small', capture.done) : h('span', { className: 'typing' }, onField ? hint('Enter', 'Next', nextField) : d.tab === 'chat' && aiReady?.ready && hint('Enter', 'Send', () => say(d)), ' ', onField && hint('Shift+Enter', 'New line', () => newLine())),
      h('span', { className: 'push' }, changed && has && btn('Save', () => saveDesk(d), '', { title: `${MOD}+S` }), has && !toFill && copy, has && put)].filter(Boolean));
  }
  function toBlanks() { desk.tab = 'fill'; render(); }
  function newLine() {
    const f = root.activeElement;
    if (f?.tagName === 'TEXTAREA') typeIn(f, f.selectionStart, f.selectionEnd, '\n');
  }
  async function putIn() {
    const d = desk, by = [...held].at(-1) ?? null;
    if (view !== 'desk' || !d?.body.trim() || d.busy) return;
    if (d.warned && performance.now() - d.warnedAt < 600) return;      // the second half of a double press
    const empty = emptyOf(d), voice = voiceNow();
    if (!d.warned) {
      // Stops once, so a sentence with a hole in it never goes in by accident.
      const typed = voice && blanksOf(d).map((v) => d.values[v.key] ?? '').join('\n').toLowerCase().replaceAll(voice.name.trim().toLowerCase(), ''), other = voice && voices.filter((v) => v !== voice && !d.attach.includes(v.id) && PLData.kindsOf(v).includes('business') && v.name.trim().length > 3 && typed.includes(v.name.trim().toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
      d.warned = [other && `This is for ${voice.name}, but you typed "${other.name}"`, empty.length && `Still empty: ${listed(empty.map((v) => v.name), 3)}`, !voice && PLData.needsVoice(d.body) && !d.values.voice && 'This prompt uses your profile, and none is picked'].filter(Boolean).join('. ') || null;
      if (d.warned) { d.warnedAt = performance.now(); d.checked = true; d.tab = 'fill'; render(); const f = empty[0] && fieldFor(empty[0].key); (f ?? root.querySelector('.foot .main'))?.focus(); return; }
    }
    if (dirty(d)) { if (!await saveDesk(d, false)) return; if (view !== 'desk' || desk !== d) return; }
    const text = PLData.finished(PLData.assemble(d, valuesOf(d.body, d.values), voice, attachedTo(d)));
    const swap = d.swap && replaces(d), late = d.swap && !swap && widget.read();      // read and replaced in one go, so nothing can be typed in between
    close(by); wasUsed(d.id);
    if (await send(text, swap ? { swap } : {})) { if (swap) widget.replaced(d.was); else if (late) toast('The message in the chat had changed, so it is still there, above your prompt.'); if (Object.values(d.values).some(Boolean)) d.last = d.values; if (view !== 'desk' || desk !== d) { d.values = Object.create(null); d.back = false; } d.before = null; }
  }

  // The same text putIn() sends, for pasting anywhere. Nothing is saved or cleared.
  async function copyIt() {
    const d = desk;
    try {
      await navigator.clipboard.writeText(PLData.finished(PLData.assemble(d, valuesOf(d.body, d.values), voiceNow(), attachedTo(d))).replace(/\r\n?/g, '\n'));
      toast('Copied', null, 2000);
    } catch { toast("The prompt couldn't be copied. Select the text by hand and copy it.", { label: 'OK', run() {} }); }
  }

  // The prompt may have been changed or deleted in another tab since it was opened here.
  // Parts not touched here take the newer value. Text changed in both places is asked about.
  async function meetNewer(d) {
    const now = d.id && promptOf(d.id);
    if (!now || !d.saved) return true;
    const [title, body, key, folder, business, attach = []] = JSON.parse(d.saved);
    if (now.body !== body && now.body !== d.body && d.body !== body && !await ask({ title: 'Replace the newer text?', more: 'This prompt was changed after you opened it here. Saving puts your text in its place. The newer text will be kept in Earlier versions.', yes: 'Save mine', no: 'Keep editing' })) return false;
    if (d.body === body) d.body = now.body;
    if (d.title === title) d.title = now.title;
    if (d.key === key) d.key = now.key ?? null;
    if (d.folder === folder) d.folder = folderOf(d.id)?.id ?? folder;
    if (d.business === business) d.business = now.business !== false;
    if (JSON.stringify(d.attach) === JSON.stringify(attach)) d.attach = [...(now.attach ?? [])];
    return true;
  }
  async function saveDesk(d, tell = true) {
    if (d.busy || !d.body.trim()) return false;
    const wrong = (message) => { d.busy = false; d.problem = message; if (view === 'desk' && desk === d) { keepPlace(render); paintDoc('again'); } return false; };
    d.busy = true; d.problem = '';
    if (!await meetNewer(d)) { d.busy = false; return false; }
    if (d.folder !== NEW_FOLDER && lib.folders.length && !lib.folders.some((f) => f.id === d.folder)) { d.folder = lib.folders[0].id; return wrong(`The folder you chose was deleted. It's set to "${lib.folders[0].name}" now. Pick the right one, then save.`); }      // never guess whose folder it should be
    const clash = d.key && d.key !== promptOf(d.id)?.key && comboProblem(d.key, d.id);
    if (clash) return wrong(`${clash} Pick another shortcut.`);
    const saved = { id: d.id ?? d.gone ?? d.at, title: titleOf(d), body: d.body, key: d.key, ...(!d.business && { business: false }), ...(d.attach.length && { attach: d.attach }) }, now = promptOf(d.id), more = {};
    try { if (now && (now.title !== saved.title || now.body !== saved.body)) more[pastKey(now.id)] = PLData.addVersion(await pastOf(now.id), now, saved, Date.now()); }
    catch { d.busy = false; toast(NOT_SAVED); return false; }
    const fresh = d.folder === NEW_FOLDER || !lib.folders.length;
    let to = fresh ? uid() : d.folder;
    const ok = await commit((l) => {
      if (fresh) { const same = l.folders.find((f) => f.name.toLowerCase() === (d.newFolder ?? '').toLowerCase()); if (same) to = same.id; else l.folders.push({ id: to, name: d.newFolder || 'My prompts', prompts: [] }); }
      const dest = l.folders.find((f) => f.id === to), from = l.folders.find((f) => f.prompts.some((p) => p.id === saved.id));
      if (from === dest) dest.prompts[dest.prompts.findIndex((p) => p.id === saved.id)] = saved;
      else { if (from) from.prompts = from.prompts.filter((p) => p.id !== saved.id); dest.prompts.push(saved); }
    }, more);
    d.busy = false;
    if (!ok) return false;
    desks.delete(d.at);
    Object.assign(d, { at: saved.id, id: saved.id, gone: null, title: saved.title, folder: to, newFolder: null, before: null, past: more[pastKey(saved.id)]?.length ?? d.past });
    d.saved = shape(d); desks.set(d.at, d); selected = d.id;
    if (tell && view === 'desk' && desk === d) { if (d.doc === 'edit') { d.doc = 'read'; } keepPlace(render); toast(`Saved in ${lib.folders.find((f) => f.id === to).name}`); }
    return true;
  }
  // Leaves a screen. A prompt never needs a question, because it waits on the first screen. A profile does.
  async function leave(then = toHome) {
    if (view === 'business' && voiceDirty() && !await ask({ title: 'Leave without saving?', more: voiceEdit.run ? 'Claude is still working. Its answer and your changes to this profile will be lost.' : 'Your changes to this profile will be lost.', yes: 'Discard changes', no: 'Keep editing' })) return;
    then();
  }

  // ---------- changing a prompt by talking to Claude ----------
  // The page never sees the API key. It opens a connection to the background script, which does the asking.
  const AI_MAX = 60000;
  const tooLong = (text) => `That's ${text.length.toLocaleString()} characters. Claude can take up to ${AI_MAX.toLocaleString()} here.`;
  const doingText = (x) => { const n = Math.floor((Date.now() - x.since) / 1000); return `${x.text ? 'Claude is writing' : x.step === 'search' ? 'Claude is searching the web' : x.step === 'read' ? 'Claude is reading a web page' : 'Claude is thinking'}${n > 2 ? `, ${n} seconds so far` : ''}`; };
  const showDoing = (x) => { const d = root.querySelector('.doing'); if (d) d.textContent = doingText(x); };
  const IDEAS = [['Make it better', 'improve'], ['Make it shorter'], ['Add variables for what changes each time'], ['Make it easier to follow']];
  function drawTalk(d, blank) {
    const needKey = aiReady && !aiReady.ready, none = noneYet(d), asks = d.how !== 'chat', waits = asks && d.asker === d.how && !d.finished;      // waits: for an answer to its question
    const input = h('textarea', { id: 'pl-say', rows: blank ? 4 : 1, value: d.input, 'aria-label': 'Your message to Claude', placeholder: blank ? 'For example: an email to a lead who went quiet. It changes with their name, the job and the price.' : waits ? 'Your answer' : none ? 'What should the prompt do?' : 'What should change?', on: { input: () => { d.input = input.value; const i = root.querySelector('.ideas.free'); if (i) i.hidden = !!d.input.trim(); } } });
    const idea = ([text, mode]) => btn(text, () => { d.input = text; say(d, mode); }, 'small', { disabled: !!d.run || needKey });
    const ideas = !d.run && !d.asked && !blank && !asks && h('div', { className: 'ideas free', hidden: !!d.input.trim() }, none ? saidBy(d).length > 0 && btn('Write it from what I said so far', () => { pickedAt = performance.now(); say(d, null, 'Write it from what I said so far.'); }, 'small', { disabled: needKey }) : IDEAS.slice(0, d.talk.length > 2 ? 2 : 4).map(idea));
    const go = btn('', () => (blank && asks ? pickWay(d, d.how) : say(d)), blank ? 'main' : '', { disabled: !!d.run || needKey }); go.append(blank ? (asks ? 'Start' : 'Write it for me') : 'Send');
    const ways = !needKey && waysStrip(d.how, (how) => pickWay(d, how), !!d.run, 'Say what you want in your own words. Claude writes the prompt.');
    if (blank) {
      input.className = 'big';
      return [ways, h('div', { className: 'form' }, h('div', {}, h('h2', {}, 'Tell Claude what you need'), h('p', { className: 'sub' }, 'Claude writes the prompt and adds variables. Then you check it, fill it in and use it.')), trouble(d.error), !needKey && [typeButton(d), input, h('div', { className: 'go' }, go, modelButton(d.run))], h('p', { className: 'sub uses' }, usesDesk(d, 'what you type')))];
    }
    const edit = () => { d.filledAt = performance.now(); d.input = [d.input.trim(), d.suggest].filter(Boolean).join('\n'); d.suggest = ''; keepPlace(render); const box = root.getElementById('pl-say'); box?.focus(); box?.setSelectionRange(d.input.length, d.input.length); }, press = (text) => { pickedAt = performance.now(); say(d, null, text); };
    const log = h('div', { className: 'log', role: 'tabpanel' },
      !d.talk.length && h('p', { className: 'sub' }, 'Say what should be different, in your own words. You see the change straight away, and nothing is saved until you say so.'),
      d.talk.map((t) => h('div', { className: `turn ${t.from}` }, t.text)),
      d.run && [h('div', { className: 'turn claude live', hidden: !d.text || d.writing }, d.text), h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(d)), btn('Stop', () => stop(d), 'small')), h('p', { className: 'sub' }, "You can carry on with something else. It'll be waiting here.")],
      trouble(d.error), ideas,
      waits && !d.run && !needKey && [d.suggest && suggestion(d.suggest, () => press(d.suggest), edit), skipIt(() => press(SKIP))],
      h('p', { className: 'sub uses' }, none ? usesDesk(d, 'what you type', 'this chat') : usesDesk(d, 'this prompt', 'this chat')));
    setTimeout(() => toEnd(), 0);
    return [ways, log, h('div', { className: 'say' }, input, go, modelButton(d.run))];
  }
  // Just chat waits for the person. The other two begin at once, with what is in the message box or else a sentence of ours.
  function pickWay(d, how) {
    if (d.run || performance.now() - d.filledAt < 600) return;
    pickedAt = chosenAt = performance.now();      // the cursor goes to the message box, where the second half of a double press would send what is half written
    d.how = how;
    keepPlace(render); root.getElementById('pl-say')?.focus();
    if (how === 'chat' || d.asker === how) return;      // its question is still there, or it is finished
    say(d, null, d.input.trim() ? null : how === 'grill' ? 'Grill me about this prompt.' : d.body.trim() ? 'Interview me about this prompt.' : 'Interview me for this prompt.');
  }
  // What type of prompt Claude should write. Only on a new prompt, and every new one starts on Auto.
  const typeOf = (d) => PLData.PROMPT_TYPES.find(([id]) => id === d.type) ?? PLData.PROMPT_TYPES[0];
  function typeButton(d) {
    const [, name, hint] = typeOf(d), b = btn('', () => typeMenu(d, b), '', { id: 'pl-type', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': `Type of prompt: ${name}`, 'aria-describedby': 'pl-type-hint' });
    b.append(h('span', { className: 'grow' }, name), icon('down'));
    return h('div', { className: 'type' }, h('span', { className: 'lbl', 'aria-hidden': 'true' }, 'Type of prompt'), b, h('span', { className: 'sub', id: 'pl-type-hint' }, hint));
  }
  function typeMenu(d, opener) {
    openMenu(opener, PLData.PROMPT_TYPES.map(([id, name, hint]) => {
      const on = id === typeOf(d)[0], row = item(name, () => pickType(d, id), '', h('span', { className: 'on' }, on && icon('check')));
      row.querySelector('.grow').append(h('span', { className: 'sub' }, hint));
      if (on) row.setAttribute('aria-current', 'true');
      return h('div', { className: 'vrow', 'data-on': on }, row);
    }), opener.parentElement);
    floatMenu(opener);
  }
  // Above everything, because half a narrow screen is too low for all the types, and too narrow for the thinking levels.
  function floatMenu(opener, up = false) {
    if (!menu) return;      // a second press closed it
    menu.popover = 'manual'; menu.showPopover();
    const at = opener.getBoundingClientRect();
    menu.style.left = `${Math.min(at.left, innerWidth - menu.offsetWidth - 12)}px`;
    menu.style.top = `${Math.max(12, Math.min(up ? at.top - menu.offsetHeight - 4 : at.bottom + 4, innerHeight - menu.offsetHeight - 12))}px`;
  }
  // Changes only the picker, so what was typed and the cursor stay as they are.
  function pickType(d, id) {
    pickedAt = performance.now();
    d.type = id;
    root.querySelector('.type')?.replaceWith(typeButton(d));
    root.getElementById('pl-say')?.focus();
  }
  const usesText = (what, more) => (aiReady && !aiReady.ready ? '' : [`Sends ${what} to Claude, using your API key`, aiReady?.model && [' and ', h('span', { className: 'using' }, running()?.model ?? aiReady.model)], `. ${more}`]);
  const NOT_BUSINESS = "No profile is sent.";
  // Claude knows the profiles that go with a prompt while it works on it, and no others.
  const whoFor = (d) => [...new Set([d.business && voiceNow(), ...attachedTo(d)].filter(Boolean))];
  const usesDesk = (d, ...what) => { const about = whoFor(d).length > 0, all = about ? [...what, `what you told it about ${listed(whoFor(d).map((v) => v.name))}`] : what; return usesText(listed(all), about ? 'Who signs and your writing samples stay here.' : NOT_BUSINESS); };
  // Shows the end of the chat, but never scrolls past the newest question and the start of its answer.
  let stay = null;
  const toEnd = () => {
    const log = root.querySelector('.log'), asked = [...root.querySelectorAll('.turn.person')].at(-1);
    const bad = log?.querySelector('.notice');
    if (log && bad && stay == null) { log.scrollTop = bad.offsetTop - log.offsetTop - 12; return; }
    if (log) log.scrollTop = stay ?? Math.min(log.scrollHeight, asked ? asked.offsetTop - log.offsetTop - 12 : 0);
    stay = null;
  };
  // Claude hears about what the person did with its changes as part of the conversation.
  const sentTalk = (c) => c.talk.map((t) => (t.from === 'claude' ? { from: 'you', text: t.sent ?? t.text } : { from: t.from === 'note' ? 'app' : 'person', text: t.text }));

  // What a new prompt is written from: everything the person said. After an interview that led to nothing yet, the questions go along, because "yes" means little without one.
  // When that is too long for one request, the oldest messages stay out. What the person said last never does.
  const toldSoFar = (d) => {
    const all = d.scratch ? d.talk.filter((t) => t.from !== 'note' && !t.auto).map((t) => (t.from === 'claude' ? `Claude asked: ${t.text}` : t.text)) : saidBy(d), last = saidBy(d).at(-1), whole = all.length;
    while (all.length > 1 && all.join('\n\n').length > AI_MAX) all.splice(all.includes(last, 1) ? 0 : 1, 1);
    return { text: all.join('\n\n'), cut: all.length < whole };
  };

  // `ready` is a message from a button. What is being typed stays in the box then.
  function say(d, mode = null, ready = null) {
    const text = ready ?? PLData.withoutBusiness(d.input), making = !d.body.trim(), asks = d.how !== 'chat';
    if (!text || d.run || performance.now() - d.filledAt < 600) return;      // the second half of a double press
    const seen = () => view === 'desk' && desk === d, wrong = (message) => { d.error = { message }; if (seen()) keepPlace(render); };
    if (asks && text.length > 20000) return wrong('That message is too long. Keep it under 20,000 characters.');
    if (!asks && text.length > (making ? AI_MAX : 4000)) return wrong(making ? tooLong(text) : 'That message is too long. Keep it under 4,000 characters.');
    if (d.body.length > AI_MAX) return wrong(tooLong(d.body));
    if (!agreedFirst(() => say(d, mode, ready))) return;
    mode ??= d.retry?.text === text ? d.retry.mode : null;
    d.body = /<(business|profile)>/.test(d.body) ? PLData.withoutBusiness(d.body) : d.body;      // never sent, as the screen says
    const asked = d.asked, was = { title: d.title, body: d.body }, { asker, suggest, finished, scratch } = d;
    d.talk.push({ from: 'person', text, auto: ready != null && ready !== suggest });      // auto: not the person's own words
    Object.assign(d, { asker: null, suggest: '', finished: false, scratch: scratch || (asks && making), input: ready == null ? '' : d.input, error: null, text: '', since: Date.now(), asked: null, tab: 'chat' });
    const told = !asks && making && toldSoFar(d);
    const job = asks ? { mode: 'chat', how: d.how, ...(d.scratch && { fresh: true, kind: typeOf(d)[0] }), title: d.title, text: d.body, talk: sentTalk(d) }
      : making ? { mode: 'create', kind: typeOf(d)[0], text: told.text }
      : asked ? { mode: 'improve', kind: 'auto', text: d.body, wish: asked.wish, mayAsk: false, answers: [{ question: asked.questions.join(' ').slice(0, 500), answer: text }] }
        : mode === 'improve' ? { mode: 'improve', kind: 'auto', text: d.body, wish: '', mayAsk: true }
          : { mode: 'chat', title: d.title, text: d.body, talk: sentTalk(d) };
    const about = whoFor(d).map(PLData.aboutBusiness);
    if (about.length) job.profiles = about;
    d.writing = job.mode !== 'chat';
    // A message that got no answer goes back in the box.
    const giveBack = () => { const at = d.talk.findLastIndex((t) => t.from === 'person'); const [t] = d.talk.splice(at, 1); Object.assign(d, { asked, asker, suggest, finished, scratch }); if (ready != null) return false; d.input = d.input.trim() ? `${t.text}\n${d.input}` : t.text; d.retry = { text: t.text, mode }; return true; };
    d.stop = giveBack;
    const over = (message) => { if (seen()) keepPlace(render); else if (desks.get(d.at) === d) { if (root.querySelector('.rename')) missed = true; else if (view === 'home') drawList(); toast(message, { label: 'Show it', run: () => desks.get(d.at) === d && leave(() => showDesk(d)) }, 60000); } };
    d.run = askClaude(job, {
      tick() { if (seen()) showDoing(d); },
      text(t) {
        d.text = t;
        if (!seen()) return;
        showDoing(d);
        if (d.writing && !(d.body.trim() && root.getElementById('pl-body'))) { const doc = root.querySelector('.right .doc') ?? liveDoc(); if (doc) { const low = doc.scrollHeight - doc.scrollTop - doc.clientHeight < 40; doc.replaceChildren(...reading(t)); if (low) doc.scrollTop = doc.scrollHeight; } }
        else if (!d.writing) { const live = root.querySelector('.turn.live'); if (live) { live.textContent = t; live.hidden = !t; } }
      },
      again: () => say(d, mode, ready),
      failed(error) { d.run = null; d.error = error; giveBack(); if (error) over("Claude couldn't finish your prompt."); else if (seen()) keepPlace(render); },
      done(a) {
        d.run = null;
        if (a.questions) { d.asked = { questions: a.questions, wish: '' }; d.talk.push({ from: 'claude', text: `${a.questions.length === 1 ? 'One question first' : 'Some questions first'}. Answer what you can, and I'll choose the rest.\n\n${a.questions.map((q) => `\u2022 ${q}`).join('\n')}` }); return over('Claude has a question about your prompt.'); }
        if (asks && a.title && (d.title !== was.title || (making && d.title.trim()))) a.title = '';      // the person's own title stays
        const body = a.prompt ?? was.body, changed = body !== was.body, lost = making ? [] : PLData.lostCodes(was.body, body);
        if (d.body !== was.body && changed) d.talk.push({ from: 'note', text: 'You edited the text while Claude was working. Undo brings your text back.' });
        if (changed || (a.title && a.title !== was.title)) { if (d.body.trim()) d.undo.push({ title: d.title, body: d.body }); d.redo = []; }
        if (changed) { d.before = making ? null : d.body; d.body = body; d.doc = 'read'; d.cuts = false; d.warned = null; d.look = true; }
        if (asks) {
          d.title = a.title || d.title;
          if (making && changed) { d.business &&= a.business; d.talk.push({ from: 'note', text: 'This is the first version. Every answer goes into it, and you can use it at any time.' }); }
        } else if (making) {
          d.scratch = false; d.title ||= a.title; d.business = a.business;      // the folder is the person's to pick
          if (told.cut) d.talk.push({ from: 'note', text: 'The oldest part of this chat was too long to send along.' });
        } else if (job.mode === 'chat' && a.title) d.title = a.title;
        const names = making && !asks ? blanksOf(d).map((v) => v.name) : [];
        const reply = { from: 'claude', text: [making && !asks ? `Here it is${names.length ? `, with variables for ${listed(names, 6)}` : ''}.` : null, a.reply || a.note || (making && !asks ? null : 'Done.')].filter(Boolean).join(' ') };
        if (!asks) d.talk.push(reply);
        if (lost.length) d.talk.push({ from: 'note', text: `These variables were removed or changed: ${lost.map((x) => x.replace(/^\\?\{\{|\}\}$/g, '').split(/[:=]/)[0].trim()).join(', ')}` });
        if (asks) { d.talk.push(reply); Object.assign(d, { asker: d.how, suggest: a.suggest, finished: a.finished }); }      // the question comes last
        over(asks && !a.finished ? 'Claude has a question about your prompt.' : 'Your prompt is ready.');
      },
    });
    if (seen()) render();
  }
  function liveDoc() { const side = root.querySelector('.right'), doc = h('div', { className: 'doc', tabIndex: 0, 'aria-label': 'The prompt so far' }); side?.replaceChildren(h('div', { className: 'dochead' }, h('h3', {}, 'Claude is writing this')), doc); return doc; }
  function stop(d) {
    if (!d.run?.stop()) return;
    d.run = null; const back = d.stop();
    render();
    toast(back ? 'Stopped. Your message is back in the box.' : 'Stopped. Nothing was changed.');
  }
  function undo(again = false) {
    const d = desk, [from, to] = again ? [d.redo, d.undo] : [d.undo, d.redo];
    if (d.run || !from.length) return;
    to.push({ title: d.title, body: d.body });
    Object.assign(d, { ...from.pop(), before: null, warned: null });
    d.talk.push({ from: 'note', text: again ? 'You put that change back.' : 'You undid that change.' });
    keepPlace(render);
  }

  function checkReady() {
    const at = picks;
    if (saving) return saving;      // the answer to the switch says the same
    return Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'ai-ready' })).then((got) => {
      if (!got?.ok || at !== picks) return;      // an answer from before the last switch is old
      const same = aiReady?.ready === got.ready && aiReady?.model === got.model && aiReady?.level === got.level, quiet = !aiReady && got.ready, switched = aiReady?.ready && got.ready;
      aiReady = savedAI = got;
      if (same) return;
      if (switched) return showWhich();      // picked in Settings or another tab. Nothing else is redrawn, because someone may be typing
      for (const x of [...desks.values(), talk, voiceEdit]) { if (got.ready && x?.error?.code === 'no-key') x.error = null; if (got.ready && x?.trouble?.code === 'no-key') x.trouble = null; }
      if (quiet) { const el = root.querySelector('.uses'); if (el && !desk?.run && !talk?.run && !voiceEdit?.run) keepPlace(render); return; }
      if (view === 'desk' && !desk.run && !desk.body.trim()) { render(); return; }      // the box for asking Claude has just appeared
      if (view === 'desk' ? !desk.run : view === 'organize' ? !talk.run : view === 'business' && !voiceEdit.run) keepPlace(render);
    }, () => {});
  }

  // ---------- which Claude ----------
  // One model and one thinking level for every chat. They are kept beside the key, so the background script saves them. Settings shows the model too.
  let savedAI = null, saving = null, picks = 0;      // the last answer from the background script, and a switch on its way there
  let pickedAt = -1e9;
  // The two buttons under a message box. `at` is where aiReady keeps the picked one, and `all` where it keeps the list.
  const priceOf = (m) => h('span', { className: 'price' }, m.price);
  const WHICH = {
    'pl-model': { at: 'modelId', all: 'models', title: 'Switch model', says: (m) => `Claude model: ${m.name}, ${m.cost}`, mark: priceOf, row: (m) => `${m.name}, ${m.cost}`, save: (m) => ({ type: 'ai-model', model: m.id }) },
    'pl-level': { at: 'level', all: 'levels', title: 'How hard Claude thinks before it answers', says: (l) => `Thinking level: ${l.name}`, mark: () => '', row: (l) => `${l.name}. ${l.hint}`, save: (l) => ({ type: 'ai-level', level: l.id }) },
  };
  const pickedIn = (id, from) => aiReady[WHICH[id].all]?.find((x) => x.id === (from?.[WHICH[id].at] ?? aiReady[WHICH[id].at]));
  // What is running keeps its model and level, so those are the ones to show until it is done.
  const running = () => ({ desk, business: voiceEdit, organize: talk }[view]?.run);
  function modelButton(busy) {
    if (!aiReady?.ready || !aiReady.models) return null;      // no key, or the old background script is still running
    return h('div', { className: 'which' }, Object.keys(WHICH).map((id) => {
      const now = pickedIn(id, running());
      if (!now) return null;
      const b = btn('', () => whichMenu(b), 'quiet small', { id, disabled: !!busy, 'aria-haspopup': 'true', 'aria-expanded': 'false', title: WHICH[id].title });
      nameWhich(b, now);
      return b;
    }));
  }
  const nameWhich = (b, x) => { b.replaceChildren(x.name, WHICH[b.id].mark(x), icon('down')); b.setAttribute('aria-label', WHICH[b.id].says(x)); };
  function whichMenu(opener) {
    const w = WHICH[opener.id];
    openMenu(opener, aiReady[w.all].map((x) => {
      const on = x.id === aiReady[w.at], row = item(x.name, () => pickWhich(opener.id, x), '', h('span', { className: 'end' }, x.hint ? h('span', { className: 'sub' }, x.hint) : w.mark(x), h('span', { className: 'on' }, on && icon('check'))));
      row.setAttribute('aria-label', w.row(x));
      if (on) row.setAttribute('aria-current', 'true');
      return h('div', { className: 'vrow', 'data-on': on }, row);
    }), opener.parentElement);
    floatMenu(opener, true);
  }
  // Changes only the buttons and the line that says what is used, so nothing typed or scrolled moves.
  function showWhich() {
    if (running()) return;      // it shows what is running now. The new one appears when that is done
    const uses = root.querySelector('.using'), open = menu?.opener;
    for (const id of Object.keys(WHICH)) { const b = root.getElementById(id), now = pickedIn(id); if (b && now) nameWhich(b, now); }
    if (uses) uses.textContent = aiReady.model;
    if (WHICH[open?.id]) { closeMenu(); whichMenu(open); }
  }
  function pickWhich(id, x) {
    pickedAt = performance.now();
    root.getElementById('pl-say')?.focus();
    if (x.id === aiReady[WHICH[id].at]) return;
    const mine = ++picks, before = saving, want = aiReady = { ...aiReady, [WHICH[id].at]: x.id, ...(id === 'pl-model' && { model: x.name }) };
    showWhich();
    // Sending waits for this, so a message never goes to the model or level that was just switched away from.
    saving = Promise.resolve(before).then(() => chrome.runtime.sendMessage(WHICH[id].save(x))).catch(() => null).then((got) => {
      if (got?.ok) savedAI = got;
      // Both are looked at: a model that couldn't be saved must not be forgotten because a level was saved right after it.
      const lost = Object.keys(WHICH).filter((k) => savedAI[WHICH[k].at] !== want[WHICH[k].at]), ok = !!got?.ok && !lost.length;
      if (mine !== picks) return ok;
      saving = null;
      aiReady = { ...aiReady, modelId: savedAI.modelId, model: savedAI.model, level: savedAI.level };
      showWhich();
      if (!ok) toast(`Couldn't switch to ${(pickedIn(lost[0] ?? id, want) ?? x).name}. ${pickedIn(lost[0] ?? id).name} is still used. Try again, or refresh this page first.`);
      return ok;
    });
  }
  // The second half of a double click on a model or level must not press what was under the menu, because that could send something.
  dialog.addEventListener('click', (e) => { if (e.detail > 1 && performance.now() - pickedAt < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  // What went wrong, or that a key is needed, with the way to fix it.
  function trouble(error) {
    const needKey = aiReady && !aiReady.ready, swap = !needKey && aiReady?.models && ['not-allowed', 'no-model'].includes(error?.code);
    const fix = needKey || ['no-key', 'bad-key', 'no-credit', 'workspace', 'not-allowed', !swap && 'no-model', 'limit', 'blocked'].includes(error?.code);
    if (error) return h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, error.code && h('b', {}, "Claude couldn't do this. "), error.message, error.ref && h('small', {}, `Reference for Claude support: ${error.ref}`)), swap && btn('Switch model', () => root.getElementById('pl-model')?.click()), fix && btn('Open Settings', openSettings, needKey ? 'main' : ''));
    return needKey && h('div', { className: 'notice' }, h('p', {}, h('b', {}, 'This part needs your own Claude API key. '), 'Add one in Settings, then come back to this tab. Everything else works without it.'), btn('Open Settings', openSettings, 'main'));
  }
  const OLD = 'To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Copy what you typed here first, then refresh this page.';
  // Nothing goes to Claude until the person has seen what gets sent and said yes, once. The background script checks this too.
  function agreedFirst(again) {
    if (!aiReady?.ready || aiReady.agreed) return true;
    if (aiReady.agreed === undefined) { toast(OLD); return false; }      // the old background script is still running
    ask({ title: 'Before you use Claude', look: 'main', yes: 'I agree, send it', no: 'Not now', more: "When you ask Claude for something, this is sent to Anthropic, the company that makes Claude, using your API key:\n\n\u2022 What you type or paste\n\u2022 The prompt you're working on\n\u2022 What is in the profiles that go with the prompt: the one you picked, unless you untick it, and any you attached. Who signs and the writing samples are left out\n\u2022 When you press Optimize or Add to library above Claude's message box, what is typed there opens here. It's only sent if you then ask Claude for something, and the profiles that go with that prompt are sent along\n\u2022 When you build a profile with Claude, everything in that profile and the chat about it. Claude may also search the web, using things like the business's name, town and website, and read pages it finds. Each search costs 1 cent (checked January 2027)\n\u2022 When you organize with Claude, your folder names, and the title, length, names of the variables and first 400 characters of each prompt\n\nClaude uses it to answer you. Digital Beacon never sees it. Any private details in it, such as a customer's, are sent too.\n\nYou're asked again only if this list changes. Removing your key in Settings takes back your OK." }).then(async (ok) => {
      if (!ok) return;
      const got = await Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'ai-agree' })).catch(() => null);
      if (!got?.ok) return toast("Chrome couldn't save your answer, so nothing was sent. Refresh this page and try again.");
      aiReady = { ...aiReady, agreed: true };
      again();
    });
    return false;
  }
  // Sends one request to Claude through the background script. `on` has text(), tick(), done() and failed(), and only one of the last two is called, once.
  function askClaude(job, on) {
    const run = { since: Date.now(), modelId: aiReady?.modelId, model: aiReady?.model, level: aiReady?.level };
    let port, open = true;
    run.stop = () => { if (!open) return false; open = false; clearInterval(run.clock); try { port?.disconnect(); } catch { /* already closed */ } return true; };
    run.clock = setInterval(() => on.tick?.(), 1000);
    const failed = (error) => { if (error.code === 'ask-first') { aiReady = { ...aiReady, ready: true, agreed: false }; if (run.stop()) { on.failed(null); agreedFirst(on.again); } return; } if (run.stop()) on.failed(error); };
    const begin = () => {
      if (!open) return;      // stopped before it began
      try { port = chrome.runtime.connect({ name: 'ai' }); } catch { setTimeout(() => failed({ message: 'The extension was updated. Copy anything you typed, then refresh this page and try again.' })); return; }
      port.onMessage.addListener((m) => {
        if (!open) return;
        if (m.type === 'progress') on.text?.(m.text);
        if (m.type === 'step') on.step?.(m.step);
        if (m.type === 'failed') failed(m);
        if (m.type === 'done' && run.stop()) on.done(m.answer);
      });
      port.onDisconnect.addListener(() => {
        const old = /Receiving end does not exist/.test(chrome.runtime.lastError?.message);
        failed({ message: old ? OLD : 'That was interrupted. Nothing you typed was lost. Try again.' });
      });
      port.postMessage(job);
    };
    // A model or level picked a moment ago is saved first. If that fails nothing is sent, because it would not go out the way the person picked.
    if (saving) saving.then((ok) => (ok ? begin() : failed({ message: "The model or thinking level couldn't be switched, so nothing was sent. Look at which ones are picked, then send it again." }))); else begin();
    return run;
  }

  // ---------- a profile ----------
  const HOW = [['chat', 'Just chat', 'Say what you want in your own words. Claude writes it into the profile.'], ['interview', 'Quick interview', 'About six easy questions, one at a time.'], ['grill', 'Grill me', "A deep dive. Claude asks until nothing is vague, and doesn't let you off easy."]];
  // The parts a profile and a prompt share: the three ways above the chat, Claude's suggested answer, and skipping a question.
  const SKIP = 'Skip this question.';
  const waysStrip = (now, pick, busy, chat) => h('div', { className: 'modes', role: 'group', 'aria-label': 'How to build it' }, HOW.map(([id, label, more]) => btn(label, () => pick(id), 'pick small', { id: `pl-way-${id}`, 'aria-pressed': String(now === id), title: id === 'chat' ? chat : more, disabled: busy })));
  const suggestion = (text, take, edit) => h('div', { className: 'suggest' }, h('p', {}, h('span', { className: 'sub' }, "Claude's suggestion: "), text), h('div', { className: 'ideas' }, btn('Use this answer', take, 'small'), btn('Change it first', edit, 'small')));
  const skipIt = (run) => h('div', { className: 'ideas' }, btn('Skip this question', run, 'quiet small'));
  // `forDesk`: the prompt this profile gets attached to once it is saved.
  function startVoice(v, forDesk = null) {
    const data = PLData.formOf(v, uid);
    voiceEdit = { id: v?.id ?? null, data, before: JSON.stringify(data), back: view === 'desk' ? 'desk' : 'home', forDesk, picked: !!v, how: null, md: false, error: '', talk: [], input: '', undo: [] };      // talk, input and undo belong to the chat beside the profile. picked: whether the person chose the kinds
    if (view === 'desk') desk.left = Date.now();
    view = 'business';
    render();
    checkReady();
  }
  const voiceDirty = () => voiceEdit && (voiceEdit.before !== JSON.stringify(voiceEdit.data) || !!voiceEdit.input.trim() || !!voiceEdit.run);
  const fromVoiceForm = () => { voiceEdit?.run?.stop(); view = voiceEdit?.back === 'desk' && desk ? 'desk' : 'home'; voiceEdit = null; render(); };
  const LONG_SAMPLES = 1500;      // samples go into every prompt, so long ones can be cut down to the best pieces
  const labelOf = (k) => PLData.VOICE_FIELDS.find(([x]) => x === k)[1];
  const EG = { signer: 'For example: Ana Rivera, owner', why: 'For example: we answer the phone ourselves, and we finish in one day', facts: 'For example: prices start at $95, open Saturdays, 10-year guarantee', who: 'For example: a homeowner in her forties whose water heater just failed',
    worries: 'For example: surprise charges, and waiting all day for someone to show up', role: 'For example: write to her, as a customer. Or: answer as if you were her', tone: 'For example: friendly, plain, a little dry' };
  const NOTE = { signer: 'on your emails', why: 'over everyone else' };
  // The chat and the profile stand side by side. Both change the same boxes, and either can be used alone.
  function drawBusiness() {
    const { data, undo: steps } = voiceEdit, last = steps.at(-1), custom = PLData.isCustom(data);
    const fresh = (k, now) => (last?.was[k]?.[1] === now && now ? 'fresh' : ''), shown = (k) => { const kind = PLData.VOICE_FIELDS.find(([x]) => x === k)[2]; return !kind || data.kinds.includes(kind) || data[k].trim(); };
    const typed = (e, put) => { put(e.target.value); e.target.classList.remove('fresh'); };
    const box = (k, line = false) => shown(k) && h('label', {}, labelOf(k), NOTE[k] && h('small', {}, ` ${NOTE[k]}`),
      h(line ? 'input' : 'textarea', { id: `pl-voice-${k}`, className: fresh(k, data[k]), rows: line ? null : 1, value: data[k], placeholder: EG[k] ?? '', on: { input: (e) => typed(e, (v) => { data[k] = v; }) } }));
    const two = (...some) => { const all = some.filter(Boolean); return all.length > 1 ? h('div', { className: 'two' }, all) : all; };
    const kind = ([k, label]) => btn(label, () => { const next = data.kinds.includes(k) ? data.kinds.filter((x) => x !== k) : k === 'custom' ? [k] : [...data.kinds, k]; if (!next.length) return toast('A profile is at least one of these.'); data.kinds = PLData.kindsOf({ kinds: next }); voiceEdit.picked = true; keepPlace(render); root.getElementById(`pl-kind-${k}`)?.focus(); }, 'pick', { id: `pl-kind-${k}`, 'aria-pressed': String(data.kinds.includes(k)) });
    const own = (x) => h('div', { className: 'own' }, h('div', { className: 'ownhead' }, h('input', { id: `pl-more-title-${x.id}`, className: 'owntitle', value: x.title, placeholder: 'Name this section', 'aria-label': 'Name of this section', on: { input: (e) => { x.title = e.target.value; } } }), btn('Remove', () => dropSection(x), 'quiet small', { 'aria-label': `Remove ${x.title.trim() || 'this section'}` })),
      h('textarea', { id: `pl-more-${x.id}`, className: fresh(`more:${x.id}`, x.text), rows: 1, value: x.text, 'aria-label': x.title.trim() || 'Text of this section', on: { input: (e) => typed(e, (v) => { x.text = v; }) } }));
    const back = btn('', () => leave(fromVoiceForm), 'quiet icon', { 'aria-label': 'Back', title: 'Back (Esc)' }); back.append(icon('back'));
    const long = data.samples.length > LONG_SAMPLES && voiceEdit.best?.length > 0;
    return [h('div', { className: 'top' }, back, h('h2', { className: 'grow' }, voiceEdit.id ? JSON.parse(voiceEdit.before).name : 'New profile')),
      h('div', { className: 'desk area' }, h('div', { className: 'left' }, drawBusinessTalk()),
        h('div', { className: 'form2' },
          h('div', { className: 'dochead' }, h('h3', {}, voiceEdit.md ? 'The Markdown that goes with your prompts' : 'The profile'), btn(voiceEdit.md ? 'Back to the boxes' : 'See the Markdown', () => { voiceEdit.md = !voiceEdit.md; keepPlace(render); root.querySelector('.biz').scrollTop = 0; root.getElementById('pl-md').focus(); }, 'small', { id: 'pl-md' })),
          last && h('div', { className: 'changed', role: 'status' }, h('b', {}, `Claude changed: ${last.names.join(', ')}. Check it, then save.`), btn('Undo', undoBoxes, 'small', { disabled: !!voiceEdit.run })),
          voiceEdit.md ? h('div', { className: 'biz' }, voiceEdit.error && h('p', { className: 'err', role: 'alert' }, voiceEdit.error), h('pre', { className: 'md', tabIndex: 0, 'aria-label': 'The profile as Markdown' }, PLData.markdown(data))) : h('div', { className: 'biz' },
            voiceEdit.error && h('p', { className: 'err', role: 'alert' }, voiceEdit.error),
            h('div', { role: 'group', 'aria-labelledby': 'pl-kinds' }, h('span', { className: 'lbl', id: 'pl-kinds' }, 'What is it? ', h('small', { className: 'sub' }, 'Pick one or more, or Custom by itself')), h('div', { className: 'kinds' }, Object.entries(PLData.KIND_NAMES).map(kind))),
            two(box('name', true), box('site', true)), box('signer', true), box('does'), box('sells'), box('why'), box('facts'),
            box('who'), box('wants'), box('worries'), box('talks'), box('role'),
            box('tone'), two(box('use'), box('avoid')),
            custom && !data.more.length && h('p', { className: 'sub' }, 'Tell Claude what this profile is for, or add sections yourself.'),
            data.more.map(own), h('div', {}, btn('Add a section', () => { const x = { id: uid(), title: '', text: '' }; data.more.push(x); keepPlace(render); root.getElementById(`pl-more-title-${x.id}`).focus(); }, 'small')),
            shown('samples') && h('div', { className: 'from' }, h('label', { htmlFor: 'pl-voice-samples' }, data.kinds.includes('business') ? 'Writing that sounds like you' : 'Writing in this voice'), h('p', { className: 'sub' }, 'Paste an email, a post, or an About page. Claude copies how it sounds.'),
              h('textarea', { id: 'pl-voice-samples', className: `tall ${fresh('samples', data.samples)}`, style: 'margin:0', value: data.samples, on: { input: (e) => typed(e, (v) => { data.samples = v; }) } }),
              h('div', { className: 'line' }, btn('Fill in the empty boxes from this', fromSamples, 'small', { disabled: !!voiceEdit.run })),
              voiceEdit.cut ? h('p', { className: 'samplenote' }, 'Only the best pieces of your samples are in the box now. ', btn('Put all my samples back', allSamples, 'small'))
                : long && h('p', { className: 'samplenote' }, `Your samples are long (${data.samples.length.toLocaleString()} characters), and they go along with your prompts. `, btn(voiceEdit.best.length === 1 ? 'Keep only the best piece' : `Keep only the ${voiceEdit.best.length} best pieces`, shortenSamples, 'small'))),
            voices.length > 1 || data.key ? h('p', { className: 'sub' }, 'Switch to this profile with ', listenBtn('voice', data.key ? comboLabel(data.key) : 'a shortcut you choose', 'Shortcut for this profile', 'small', (combo) => { data.key = combo; keepPlace(render); }), data.key && [' ', btn('Remove', () => { data.key = null; keepPlace(render); }, 'link')]) : ''))),
      h('div', { className: 'foot' }, hint('Esc', 'Back', () => leave(fromVoiceForm)),
        h('span', { className: 'push' }, voiceEdit.id && btn('Delete', deleteVoice, 'quiet bad'), btn('Save', saveVoice, 'main', { title: `${MOD}+S` })))];
  }
  function dropSection(x) {
    const c = voiceEdit, at = c.data.more.indexOf(x);
    c.data.more.splice(at, 1); keepPlace(render);
    if (x.text.trim()) toast(`Removed ${x.title.trim() || 'the section'}`, { label: 'Undo', run: () => { if (voiceEdit !== c || c.data.more.some((y) => y.id === x.id)) return; c.data.more.splice(at, 0, x); keepPlace(render); } });
  }
  // The cursor goes to the message box, where the second half of a double press would send what is in it. After a mouse click there is no second Enter to stop, so Enter sends at once.
  const pressedOnce = () => { pickedAt = performance.now(); if (held.has('Enter') || held.has('NumpadEnter')) chosenAt = pickedAt; };
  // Just chat waits for the person. The other two start with a question from Claude.
  function pickHow(how) {
    const c = voiceEdit;
    if (c.run) return;
    pressedOnce();
    const same = c.how === how && c.talk.length > 0; c.how = how;
    if (how === 'chat' || same) { keepPlace(render); return root.getElementById('pl-say')?.focus(); }
    sayBusiness(how === 'grill' ? 'Grill me about this profile.' : 'Interview me for this profile.');
  }
  function drawBusinessTalk() {
    const c = voiceEdit, needKey = aiReady && !aiReady.ready, { other, data } = c, custom = PLData.isCustom(data), begun = c.talk.length > 0, asks = c.how === 'interview' || c.how === 'grill';
    const input = h('textarea', { id: 'pl-say', rows: 1, value: c.input, 'aria-label': 'Your message to Claude', placeholder: !begun ? (custom ? 'For example: how we answer reviews. Say thanks, keep it short, never argue.' : "For example: we're Rivera Plumbing in Dayton. Look us up.") : asks && !c.finished ? 'Your answer' : 'What should be added or changed?', on: { input: () => { c.input = input.value; const i = root.querySelector('.ideas.free'); if (i) i.hidden = !!c.input.trim(); } } });
    // Claude can only look up what it can name, so without a name or website the person finishes the sentence.
    const lookUp = () => { if (data.name.trim() || data.site.trim()) return sayBusiness('Look up my business and fill in the empty boxes.'); pressedOnce(); c.input = 'Look up my business and fill in the boxes. We are called '; keepPlace(render); const say = root.getElementById('pl-say'); say.focus(); say.setSelectionRange(c.input.length, c.input.length); };
    const link = (url) => { let name = url; try { name = new URL(url).hostname.replace(/^www\./, ''); } catch { /* shown as it is */ } return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: url }, name); };
    const edit = () => { pressedOnce(); c.input = c.suggest; c.suggest = ''; keepPlace(render); const say = root.getElementById('pl-say'); say.focus(); say.setSelectionRange(c.input.length, c.input.length); };
    const log = h('div', { className: 'log', tabIndex: -1 },
      !begun && !c.run && h('div', {}, h('h3', {}, 'Build it with Claude'), h('p', { className: 'sub' }, 'Pick how. You can switch at any time, type in the profile yourself, and nothing is saved until you press Save.')),
      !begun && !c.run && !needKey && h('div', { className: 'hows' }, HOW.map(([id, label, more]) => { const b = btn('', () => pickHow(id), 'how pick', { 'aria-pressed': String(c.how === id) }); b.append(h('b', {}, label), h('span', { className: 'sub' }, more)); return b; })),
      c.talk.map((t) => [h('div', { className: `turn ${t.from}` }, t.text), t.links?.length > 0 && h('p', { className: 'sub sources' }, 'Found on: ', t.links.map(([url, names], i) => [i ? '; ' : '', link(url), ` (${names.join(', ')})`]))]),
      other && h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, h('b', {}, 'Check which business this is. Nothing was filled in. '), `What Claude used seems to be about ${[other.a.name && `"${other.a.name}"`, other.a.site].filter(Boolean).join(', ')}, but this profile is for ${[data.name.trim() && `"${data.name.trim()}"`, data.site.trim()].filter(Boolean).join(', ')}.`),
        btn('Fill in anyway', () => { c.other = null; fillBoxes(c, other.a, other.sent); keepPlace(render); }), btn("Don't", () => { c.other = null; c.talk.push({ from: 'note', text: 'Nothing was filled in, because that is a different business.' }); keepPlace(render); })),
      c.run && [h('div', { className: 'turn claude live', hidden: !c.text }, c.text), h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(c)), btn('Stop', stopBusiness, 'small')), h('p', { className: 'sub' }, 'You can keep typing in the profile. Claude leaves what you write alone.')],
      trouble(c.trouble),
      !c.run && !needKey && begun && !other && c.suggest && suggestion(c.suggest, () => sayBusiness(c.suggest), edit),
      !c.run && !needKey && begun && !other && asks && !c.finished && skipIt(() => sayBusiness(SKIP)),
      !c.run && !needKey && !begun && data.kinds.includes('business') && h('div', { className: 'ideas free', hidden: !!c.input.trim() }, btn('Look up my business', lookUp, 'small')),
      h('p', { className: 'sub uses' }, usesText('this chat and everything in this profile', `It can search the web${custom ? '' : ' for a business'}, at 1 cent a search.`)));
    setTimeout(toEnd, 0);
    return [begun && !needKey && waysStrip(c.how ?? 'chat', pickHow, !!c.run, HOW[0][2]),
      log, !needKey && h('div', { className: 'say' }, input, btn('Send', () => sayBusiness(), '', { disabled: !!c.run }), modelButton(c.run))];
  }
  function fromSamples() {
    const c = voiceEdit;
    if (c.data.samples.trim().length < 80) { c.trouble = { message: 'Paste some of your writing in the box first. A few paragraphs work best.' }; return keepPlace(render); }
    sayBusiness('Fill in the empty boxes from my writing samples.');
  }
  // `ready` is a message from a button. What is being typed stays in the box then.
  function sayBusiness(ready = null) {
    const c = voiceEdit, text = (ready ?? c.input).trim(), seen = () => view === 'business' && voiceEdit === c;
    if (!text || c.run) return;
    const wrong = (message) => { c.trouble = { message }; keepPlace(render); };
    if (text.length > 20000) return wrong('That message is too long. Keep it under 20,000 characters.');
    if (c.data.samples.length > AI_MAX) return wrong(tooLong(c.data.samples));
    if (!agreedFirst(() => { if (seen()) sayBusiness(ready); })) return;
    c.talk.push({ from: 'person', text });
    if (ready == null) c.input = '';
    const asked = { suggest: c.suggest, finished: c.finished };
    Object.assign(c, { trouble: null, other: null, text: '', step: null, since: Date.now(), suggest: '', finished: false });
    const { key: _, ...sent } = structuredClone(c.data);
    c.giveBack = () => { const at = c.talk.findLastIndex((t) => t.from === 'person'); const [t] = c.talk.splice(at, 1); if (ready == null) c.input = c.input.trim() ? `${t.text}\n${c.input}` : t.text; Object.assign(c, asked); };
    c.run = askClaude({ mode: 'business', how: c.how ?? 'chat', form: { ...sent, kinds_chosen: c.picked }, talk: sentTalk(c) }, {
      tick() { if (seen()) showDoing(c); },
      step(x) { c.step = x; if (seen()) showDoing(c); },
      text(t) { c.text = t; const live = seen() && root.querySelector('.turn.live'); if (live) { live.textContent = t; live.hidden = !t; showDoing(c); } },
      again: () => { if (seen()) sayBusiness(ready); },
      failed(error) { c.run = null; c.trouble = error; c.giveBack(); if (seen()) keepPlace(render); },
      done(a) {
        c.run = null;
        c.talk.push({ from: 'claude', text: a.reply || 'Done.' });
        Object.assign(c, { suggest: a.suggest, finished: a.finished });
        if (a.best.length) c.best = a.best;
        // Another business's details are never put in by themselves. Changing the name or website because the person asked is fine.
        const renamed = a.boxes.some((x) => x.replace && ['name', 'site'].includes(x.box));
        if (a.boxes.some((x) => !x.long) && !renamed && c.data.kinds.join() !== 'persona' && PLData.compareBusiness(c.data.name, c.data.site, a.name, a.site) === 'other') c.other = { a, sent }; else fillBoxes(c, a, sent);
        if (seen()) { keepPlace(render); root.querySelector('.biz .fresh')?.scrollIntoView({ block: 'nearest' }); }
      },
    });
    keepPlace(render);
    if (ready != null) root.getElementById('pl-say')?.focus();      // the button is gone, and the next answer is typed here
  }
  // Fills in empty boxes, and changes a full one only when the person's message did. What was typed while Claude worked always stays.
  // Each step remembers what it changed, by box, as [before, after], so Undo takes back exactly that.
  function fillBoxes(c, a, sent) {
    const was = {}, links = new Map(), put = [], out = [], left = [], long = [], { data } = c, same = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
    const kinds = a.kinds.length && a.kinds.join() !== data.kinds.join() && sent.kinds.join() === data.kinds.join(), custom = PLData.isCustom(kinds ? a : data);
    // A custom profile has sections instead of boxes. Who signs and the writing samples keep their box even there, because a section is sent when Claude works on a prompt, and those two never are.
    const boxed = (k) => !custom || ['name', 'signer', 'samples'].includes(k) || data[k].trim(), known = (title) => PLData.VOICE_FIELDS.find(([k, label]) => same(label, title) && boxed(k))?.[0];
    for (let x of a.boxes) {
      if (x.box === 'other' && known(x.title) && !data.more.some((s) => same(s.title, x.title))) x = { ...x, box: known(x.title) }; else if (x.box !== 'other' && !boxed(x.box)) x = { ...x, box: 'other', title: labelOf(x.box) };
      // Claude only got the first 100 characters of a heading (readJob), so a longer one is found by those, after a whole heading that matches.
      const near = x.box === 'other' ? sent.more.filter((y) => same(y.title.slice(0, 100), x.title)) : [], one = near.length === 1 ? near[0] : null;
      const own = x.box === 'other' ? data.more.find((s) => same(s.title, x.title)) ?? data.more.find((s) => s.id === (sent.more.find((y) => same(y.title, x.title)) ?? one)?.id) : null, name = x.box === 'other' ? own?.title ?? x.title : labelOf(x.box);
      if (x.long) { long.push(`${name} (limit ${x.long.toLocaleString()} characters)`); continue; }
      if (!own && near.length > 1 && near.some((y) => y.title.length > 100)) { left.push(name); continue; }      // two begin the same, and Claude can't say which one it means
      const old = x.box === 'other' ? own?.text ?? '' : data[x.box], then = x.box === 'other' ? (own && sent.more.find((s) => s.id === own.id)?.text) ?? '' : sent[x.box];
      if (old === x.text && (x.text || !own)) continue;
      if (old.trim() && (!x.replace || old !== then)) { left.push(name); continue; }
      if (x.box !== 'other') { was[x.box] = [old, x.text]; data[x.box] = x.text; }
      else if (!own) { const made = { id: uid(), title: x.title, text: x.text }; data.more.push(made); was[`more:${made.id}`] = ['', x.text, { made: true }]; }
      else if (x.text) { was[`more:${own.id}`] = [old, x.text]; own.text = x.text; }
      else { was[`more:${own.id}`] = [old, '', { gone: own, at: data.more.indexOf(own) }]; data.more = data.more.filter((s) => s !== own); }
      (x.text ? put : out).push(name);
      if (x.from) links.set(x.from, [...(links.get(x.from) ?? []), name]);
    }
    if (kinds) { was.kinds = [data.kinds, a.kinds]; data.kinds = a.kinds; c.picked = true; }
    const names = [...put, ...out, ...(kinds ? ['What it is'] : [])], maybe = PLData.compareBusiness(data.name, data.site, a.name, a.site) === 'maybe' ? a.name : '';
    c.talk.at(-1).links = [...links];
    if (names.length) c.undo.push({ was, names });
    const note = [kinds && `This is now: ${PLData.kindName(data)}.`, put.length && `Filled in: ${put.join(', ')}.`, out.length && `Taken out: ${out.join(', ')}.`, left.length && `Left as you wrote it: ${left.join(', ')}.`, long.length && `Claude's version was too long, so nothing was changed in: ${long.join(', ')}. Ask for a shorter one, or type it in yourself.`, maybe && put.length && `Check the name: what Claude used calls it "${maybe}".`].filter(Boolean).join(' ');
    if (note) c.talk.push({ from: 'note', text: note });
  }
  function undoBoxes() {
    const c = voiceEdit, step = !c.run && c.undo.pop();
    if (!step) return;
    const { data } = c;
    // Boxes edited since then stay.
    for (const [k, [old, put, more]] of Object.entries(step.was)) {
      if (k === 'kinds') { if (data.kinds.join() === put.join()) data.kinds = old; continue; }
      if (!k.startsWith('more:')) { if (data[k] === put) data[k] = old; continue; }
      const own = data.more.find((s) => s.id === k.slice(5));
      if (more?.gone) { if (!own) data.more.splice(more.at, 0, more.gone); }
      else if (own?.text === put) { if (more?.made) data.more = data.more.filter((s) => s !== own); else own.text = old; }
    }
    c.talk.push({ from: 'note', text: `You undid: ${step.names.join(', ')}.` });
    keepPlace(render);
  }
  function stopBusiness() { const c = voiceEdit; if (!c.run?.stop()) return; c.run = null; c.giveBack(); keepPlace(render); toast('Stopped. Nothing was filled in.'); }
  // Long samples are only cut down when the person asks for it, and all of them can be put back.
  function shortenSamples() { const c = voiceEdit, short = c.best.join('\n\n'); c.cut = { all: c.data.samples, short }; c.data.samples = short; keepPlace(render); }
  async function allSamples() {
    const c = voiceEdit, { cut } = c;
    if (c.data.samples.trim() !== cut.short.trim() && !await ask({ title: 'Put all your samples back?', more: 'They will replace what is in the samples box now, including anything you added since.', yes: 'Put them back', no: 'Keep the box' })) return;
    if (voiceEdit !== c || c.cut !== cut) return;
    c.data.samples = cut.all; c.cut = null; keepPlace(render);
  }
  async function saveVoice() {
    const { data } = voiceEdit;
    data.name = data.name.trim();
    data.site = data.site.trim();
    data.more = data.more.filter((x) => x.title.trim() || x.text.trim()).map((x) => ({ ...x, title: x.title.trim() || 'Notes' }));
    const twin = voices.find((v) => v.id !== voiceEdit.id && v.name.toLowerCase() === data.name.toLowerCase());
    voiceEdit.error = !data.name ? 'Give it a name before saving.' : twin ? `You already have a profile called "${twin.name}". Use a different name so you can tell them apart.` : '';
    if (voiceEdit.error) { voiceEdit.md = false; return render(); }
    if (voiceEdit.saving) return;
    const mineNow = voiceEdit;
    if (mineNow.run || mineNow.input.trim()) {
      if (!await ask({ title: mineNow.run ? 'Save before Claude is done?' : 'Save without sending your message?', look: 'main', more: mineNow.run ? "Claude stops, and what it was working on isn't filled in." : 'You typed a message to Claude and never sent it. Saving closes this screen, and the message is gone.', yes: 'Save now', no: 'Go back' })) return;
      if (voiceEdit !== mineNow) return;
      mineNow.run?.stop(); mineNow.run = null; mineNow.input = '';
    }
    // Saves only the boxes changed here, so a change made to this voice in another tab isn't lost.
    const base = JSON.parse(voiceEdit.before), other = voiceOf(voiceEdit.id), there = other && PLData.formOf(other, uid), differ = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    const mine = Object.keys(data).filter((k) => differ(data[k], base[k]));
    const clash = other ? mine.filter((k) => differ(there[k], base[k]) && differ(there[k], data[k])) : [];
    voiceEdit.saving = true;
    if (clash.length) {
      const names = clash.map((k) => ({ key: 'Shortcut', kinds: 'What it is', more: 'Your own sections' })[k] ?? labelOf(k)).join(', ');
      if (!await ask({ title: 'Replace the newer change?', more: `This profile was also changed in another tab: ${names}. Saving puts yours in its place.`, yes: 'Save mine', no: 'Keep editing' })) { if (voiceEdit) voiceEdit.saving = false; return; }
    }
    const saved = { ...(other ?? data), ...Object.fromEntries(mine.map((k) => [k, data[k]])), id: voiceEdit.id ?? uid() }, isNew = !voiceOf(saved.id), made = !voiceEdit.id;
    const was = [voices, voiceId];
    voices = isNew ? [...voices, saved] : voices.map((v) => (v.id === saved.id ? saved : v));
    // A new persona, brand voice or custom profile never takes the place of the business that goes into every prompt.
    const { back, forDesk } = voiceEdit, toDesk = made && forDesk && was[0].length > 0, picks = made && !toDesk && (!voiceNow() || PLData.kindsOf(saved).includes('business'));
    if (picks) voiceId = saved.id;
    if (!await write({ voices, voiceId })) { [voices, voiceId] = was; if (voiceEdit) voiceEdit.saving = false; return; }
    if (toDesk) forDesk.attach = [...forDesk.attach, saved.id];
    if (view !== 'business') return;
    fromVoiceForm();
    const thin = PLData.isCustom(saved) && !PLData.markdown(saved).includes('\n') ? ' It has no sections yet, so Claude only gets its name.' : '';      // one line is only the heading
    toast((toDesk ? `Saved, and attached to this prompt.` : picks ? (back === 'desk' ? `Saved. ${saved.name} goes into this prompt now.` : `Saved. ${saved.name} goes into your prompts from now on.`) : made ? `Saved. Open a prompt and press Attach a profile to use ${saved.name}.` : `Saved ${saved.name}${thin && '.'}`) + thin);
  }
  async function deleteVoice() {
    const { id } = voiceEdit, name = voiceOf(id)?.name ?? voiceEdit.data.name;
    if (!await ask({ title: `Delete "${name}"?`, more: 'Everything in this profile goes. Your prompts stay.', yes: 'Delete' })) return;
    const was = [voices, voiceId];
    voices = voices.filter((v) => v.id !== id);
    if (voiceId === id) voiceId = voices.length === 1 ? voices[0].id : null;
    if (!await write({ voices, voiceId })) { [voices, voiceId] = was; return; }
    const mark = changes;
    if (view === 'business') fromVoiceForm();
    toast(`Deleted ${name}`, { label: 'Undo', run: async () => {
      if (changes !== mark) { voices = [...voices.filter((v) => v.id !== id), was[0].find((v) => v.id === id)]; } else [voices, voiceId] = was;
      await write({ voices, voiceId }); render();
    } });
  }

  // ---------- organizing with Claude ----------
  function showOrganize() {
    talk ??= { talk: [], input: '', run: null, text: '', since: 0, error: null, offer: null };
    view = 'organize';
    if (dialog.open) render(); else open('organize');
    checkReady();
  }
  // The steps as they stand now: the ticked ones checked against the library as it is this moment.
  function offerNow(o) {
    const chosen = o.actions.filter((_, i) => o.on[i]), now = PLData.plan(lib, chosen, o.refs, uid);
    let n = 0;
    // An unticked step is shown as it would be if it were ticked too.
    const few = o.on.filter((x) => !x).length <= 20, alone = (i) => PLData.plan(lib, o.actions.filter((_, k) => o.on[k] || k === i), o.refs, uid).steps.find((x) => x.a === o.actions[i]);
    return { ...now, all: o.actions.map((_, i) => (o.on[i] ? now.steps[n++] : few ? alone(i) : o.first[i])) };
  }
  const told = (plan) => JSON.stringify(plan.steps.map((x) => [x.say, x.why]));
  function deleteQuestion(cuts, prompts, rest) {
    return {
      title: cuts.length === 1 && prompts <= 1 ? `Delete this ${cuts[0].a.do === 'delete_folder' ? 'folder' : 'prompt'}?` : prompts > 1 ? `Delete ${prompts} prompts?` : `Delete these ${cuts.length} things?`,
      more: `${rest ? 'Cancel does none of the steps.' : 'You can undo it right after.'}\n\n${cuts.map((x) => `${x.say}.`).join('\n')}`,
      yes: rest ? `Delete and do the other ${rest === 1 ? 'step' : rest}` : 'Delete',
    };
  }
  async function doOffer() {
    const c = talk, o = c.offer;
    if (!o || o.busy) return;
    const moved = () => { o.busy = false; c.error = { message: 'Your library changed, so some of these steps are different now. Nothing was done. Look again, then go on.' }; keepPlace(render); };
    const plan = offerNow(o), says = told(plan), todo = plan.steps.filter((x) => x.ok);
    if (!todo.length) return;
    if (says !== o.shown) return moved();
    o.busy = true;
    const cuts = todo.filter((x) => x.deletes);
    if (cuts.length && !await ask(deleteQuestion(cuts, plan.gone.length, todo.length - cuts.length))) { o.busy = false; return; }
    const more = {}, back = {}, lost = {};
    try {
      for (const id of new Set(plan.renamed)) {
        const p = promptOf(id), old = await pastOf(id);
        if (!p || plan.gone.includes(id)) continue;
        const title = plan.lib.folders.flatMap((f) => f.prompts).find((x) => x.id === id).title;
        back[pastKey(id)] = old; more[pastKey(id)] = PLData.addVersion(old, p, { ...p, title }, Date.now());
      }
      for (const id of plan.gone) lost[pastKey(id)] = await pastOf(id);
    } catch { o.busy = false; return toast(NOT_SAVED); }
    const last = offerNow(o);      // the library may have changed while the question was open
    if (told(last) !== says) return moved();
    const before = lib;
    if (!await commit((l) => { l.folders = last.lib.folders; }, more, last.gone.map(pastKey))) { o.busy = false; return; }
    const mark = changes;
    c.offer = null; c.error = null;
    c.talk.push({ from: 'note', text: `Done: ${todo.map((x) => x.say).join('; ')}.` });
    if (view === 'organize') keepPlace(render); else refresh();
    toast(`Done. ${plural(todo.length, 'step')} finished.`, { label: 'Undo', run: async () => {
      if (changes !== mark) return toast("Can't undo this now, because something was saved after it.");
      const empty = Object.keys(back).filter((k) => !back[k].length);
      if (!await commit((l) => { l.folders = before.folders; }, Object.fromEntries(Object.entries({ ...back, ...lost }).filter(([, v]) => v.length)), empty)) return;
      c.talk.push({ from: 'note', text: 'You undid those steps.' });
      if (view === 'organize') keepPlace(render); else refresh();
    } });
  }
  function dropOffer() { const c = talk; if (!c.offer || c.offer.busy) return; c.offer = null; c.error = null; c.talk.push({ from: 'note', text: 'Those steps were skipped. Nothing changed.' }); render(); }

  function drawOffer(c) {
    const o = c.offer, now = offerNow(o);
    o.shown = told(now);
    return h('div', { className: 'offer', role: 'group', 'aria-label': 'Suggested steps' }, h('b', {}, o.actions.length === 1 ? 'Claude suggests this step. Nothing has changed yet.' : 'Claude suggests these steps. Nothing has changed yet.'),
      now.all.map((x, i) => [h('label', { className: x.deletes ? 'del' : '' }, h('input', { type: 'checkbox', checked: o.on[i], disabled: !o.on[i] && !x.ok, on: { change: (e) => { o.on[i] = e.target.checked; c.error = null; stay = root.querySelector('.log').scrollTop; keepPlace(render); } }, id: `pl-step-${i}` }), h('span', {}, x.deletes ? h('b', {}, x.say) : x.say)),
        x.why && h('p', { className: 'why' }, `Can't be done: ${x.why}`), o.actions[i].do === 'make_prompt' && o.actions[i].text && h('details', { open: o.open?.[i] ?? o.actions.filter((a) => a.do === 'make_prompt').length <= 2, on: { toggle: (e) => { (o.open ??= {})[i] = e.target.open; } } }, h('summary', {}, 'Show the text'), h('pre', {}, reading(o.actions[i].text)))]));
  }
  function offerButtons(c) {
    const able = offerNow(c.offer).steps.filter((x) => x.ok).length;
    return h('div', { className: 'acts' }, btn(able === 1 ? 'Do this step' : `Do these ${able} steps`, doOffer, 'main', { disabled: !able }), btn("Don't do any", dropOffer));
  }
  function foundRow(id) {
    const p = promptOf(id), f = folderOf(id);
    if (!p) return null;
    const b = btn('', () => use(p), 'use');
    b.append(h('span', { className: 'grow' }, h('span', { className: 'title' }, p.title), h('span', { className: 'sub' }, f.name)));
    return h('div', { className: 'row' }, b, btn('Change', () => openDesk(p, 'chat'), 'quiet small', { 'aria-label': `Change ${p.title}` }));
  }
  function sayOrganize() {
    const c = talk, text = PLData.withoutBusiness(c.input), seen = () => view === 'organize' && talk === c;
    if (!text || c.run) return;
    if (text.length > 4000) { c.error = { message: 'That message is too long. Keep it under 4,000 characters.' }; return keepPlace(render); }
    if (!agreedFirst(() => { if (seen()) sayOrganize(); })) return;
    const held = c.offer, skipped = held && { from: 'note', text: 'Those steps were skipped. Nothing changed.' };
    if (held) { c.offer = null; c.talk.push(skipped); }
    c.talk.push({ from: 'person', text });
    Object.assign(c, { input: '', error: null, text: '', since: Date.now() });
    const known = PLData.catalog(lib);
    c.giveBack = () => { const at = c.talk.findLastIndex((t) => t.from === 'person'); const [t] = c.talk.splice(at, 1); c.input = c.input.trim() ? `${t.text}\n${c.input}` : t.text; if (held) { c.offer = held; c.talk = c.talk.filter((x) => x !== skipped); } };
    const over = (message) => { if (seen()) keepPlace(render); else toast(message, { label: 'Show it', run: () => talk && leave(showOrganize) }, 60000); };
    c.run = askClaude({ mode: 'library', catalog: { folders: known.folders, prompts: known.prompts }, talk: sentTalk(c) }, {
      tick() { if (seen()) showDoing(c); },
      text(t) { c.text = t; const live = seen() && root.querySelector('.turn.live'); if (live) { live.textContent = t; live.hidden = !t; showDoing(c); toEnd(); } },
      again: () => { if (seen()) sayOrganize(); },
      failed(error) { c.run = null; c.error = error; c.giveBack(); if (error) over("Claude couldn't answer."); else if (seen()) keepPlace(render); },
      done(a) {
        c.run = null;
        const found = a.found.map((x) => known.refs[x]).filter((id) => promptOf(id));
        const first = a.actions.length ? PLData.plan(lib, a.actions, known.refs, uid) : null;
        if (first) c.offer = { refs: known.refs, actions: a.actions, first: first.steps, on: first.steps.map((x) => x.ok) };
        c.talk.push({ from: 'claude', text: a.reply || (first ? 'Here is what I suggest.' : found.length ? 'Here is what I found.' : 'Done.'), found, sent: [a.reply, first && `Suggested steps: ${first.steps.map((x) => x.say).join('; ')}`].filter(Boolean).join('\n').slice(0, 4000) });
        over('Claude answered.');
      },
    });
    render();
  }
  function stopOrganize() { const c = talk; if (!c.run?.stop()) return; c.run = null; c.giveBack(); render(); toast('Stopped. Your message is back in the box.'); }
  async function startOver() {
    const c = talk;
    if ((c.offer || c.input.trim()) && !await ask({ title: 'Start over?', more: c.offer ? "Claude's suggested steps haven't been done, and they will be gone." : 'The message you typed will be lost.', yes: 'Start over', no: 'Keep this chat' })) return;
    if (talk !== c || c.run) return;
    talk = null; showOrganize();
  }
  function drawOrganize() {
    const c = talk, back = btn('', () => toHome(), 'quiet icon', { 'aria-label': 'Back to your prompts', title: 'Back (Esc)' }); back.append(icon('back'));
    const input = h('textarea', { id: 'pl-say', rows: 1, value: c.input, 'aria-label': 'Your message', placeholder: 'What should be tidied, moved or found?', on: { input: () => { c.input = input.value; const i = root.querySelector('.ideas'); if (i) i.hidden = !!c.input.trim(); } } });
    const log = h('div', { className: 'log', tabIndex: -1 },
      !c.talk.length && [h('p', { className: 'sub' }, 'Ask Claude to find, rename, move or tidy up your prompts and folders. You see every step, and nothing changes until you agree. To change what a prompt says, open it.'),
        h('div', { className: 'ideas', hidden: !!c.input.trim() }, ['Tidy up my folders', 'Find my email prompts', 'Give my prompts clearer names'].map((t) => btn(t, () => { c.input = t; render(); }, 'small')))],
      c.talk.map((t) => [h('div', { className: `turn ${t.from}` }, t.text), t.found?.length > 0 && h('div', {}, t.found.map(foundRow))]),
      c.offer && drawOffer(c),
      c.run && [h('div', { className: 'turn claude live', hidden: !c.text }, c.text), h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(c)), btn('Stop', stopOrganize, 'small'))],
      trouble(c.error), h('p', { className: 'sub uses' }, usesText('this chat, your folder names, and the title, length, names of the variables and first 400 characters of each prompt', NOT_BUSINESS)));
    setTimeout(toEnd, 0);
    return [h('div', { className: 'top' }, back, h('h2', { className: 'grow' }, 'Organize with Claude')),
      h('div', { className: 'talk area' }, log, c.offer && offerButtons(c), h('div', { className: 'say' }, input, btn('Send', sayOrganize, c.offer ? '' : 'main', { disabled: !!c.run }), modelButton(c.run))),
      h('div', { className: 'foot' }, hint('Esc', 'Your prompts', () => toHome()), h('span', { className: 'typing' }, hint('Enter', 'Send', sayOrganize), ' ', hint('Shift+Enter', 'New line', newLine)), h('span', { className: 'push' }, c.talk.length > 0 && !c.run && btn('Start over', startOver, 'quiet')))];
  }

  // ---------- earlier versions ----------
  async function pastOf(id) { return PLData.cleanVersions((await chrome.storage.local.get(pastKey(id)))[pastKey(id)]); }
  async function showPast(id) {
    let list;
    try { list = await pastOf(id); } catch { return toast('Refresh this page and try again.'); }
    if (!promptOf(id) || !list.length) return toHome();
    if (desk) desk.left = Date.now();
    past = { id, list, at: 0 };
    view = 'past';
    render();
  }
  const dateOf = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  function drawPast() {
    const now = promptOf(past.id), shown = past.list[past.at] ?? now, back = btn('', () => backToPrompt(), 'quiet icon', { 'aria-label': 'Back to the prompt', title: 'Back (Esc)' }); back.append(icon('back'));
    const item = (i, label) => btn(label, () => { past.at = i; render(); }, '', { tabIndex: i === past.at ? 0 : -1, 'aria-current': i === past.at ? 'true' : null });
    return [h('div', { className: 'top' }, back, h('h2', { className: 'grow' }, `Earlier versions of "${now?.title ?? shown.title}"`)),
      h('div', { className: 'home area' }, h('nav', { className: 'rail', 'aria-label': 'Versions' }, now && item(-1, 'Now'), past.list.map((v, i) => item(i, dateOf(v.at)))),
        h('section', { className: 'pane' }, h('div', { className: 'bar' }, h('h2', {}, shown.title)), h('div', { className: 'oldtext', tabIndex: 0, 'aria-label': 'Prompt text' }, reading(shown.body)))),
      h('div', { className: 'foot' }, hint('Esc', 'Back to the prompt', () => backToPrompt()), h('span', {}, cap('Up'), ' ', cap('Down'), ' look through'), h('span', { className: 'push' }, past.at >= 0 && btn('Go back to this version', goBack, 'main')))];
  }
  const backToPrompt = () => { const p = promptOf(past.id); past = null; if (p) openDesk(p, desk?.id === p.id ? desk.tab : 'fill'); else toHome(); };
  // The version in use now joins the earlier versions, so going back never loses anything.
  async function goBack() {
    const { id, list, at } = past, chosen = list[at], now = promptOf(id);
    if (!now) { toast('That prompt was deleted in another tab.'); return toHome(); }
    if (!chosen || past.saving) return;
    past.saving = true;
    let latest;
    try { latest = await pastOf(id); } catch { past.saving = false; return toast(NOT_SAVED); }
    const mine = desks.get(id), older = PLData.addVersion(latest, now, chosen, Date.now());      // what wasn't saved yet joins the earlier versions too
    const ok = await commit((l) => { Object.assign(l.folders.flatMap((f) => f.prompts).find((p) => p.id === id), { title: chosen.title, body: chosen.body }); },
      { [pastKey(id)]: mine && dirty(mine) ? PLData.addVersion(older, { title: titleOf(mine), body: mine.body }, chosen, Date.now()) : older });
    if (past) past.saving = false;
    if (!ok) return;
    const d = desks.get(id);
    if (d) {
      const p = promptOf(id);      // what is stored now. Another tab may have changed or deleted it in the meantime
      if (p) { Object.assign(d, { title: p.title, body: p.body }); await meetNewer(d); }      // only the profiles, folder and shortcut are left to compare, so nothing is asked
      Object.assign(d, { title: chosen.title, body: chosen.body, before: null, undo: [], redo: [], warned: null }); d.talk.push({ from: 'note', text: 'You went back to an earlier version.' });
      d.saved = p ? shape({ ...p, key: p.key ?? null, folder: folderOf(id).id, business: p.business !== false }) : '';      // what else was changed here still counts as not saved
    }
    if (view === 'past') backToPrompt();
    toast('Done. The version you replaced is in Earlier versions.');
  }

  // ---------- changes ----------
  // Does it, says so, and offers to take it back.
  async function change(say, run, gone = [], open = []) {
    const was = lib, keep = gone.length ? await chrome.storage.local.get(gone).catch(() => ({})) : {};
    if (!await commit(run, {}, gone)) return;
    const mark = changes;
    if (view === 'home') { drawRail(); drawList(); } else if (view !== 'closed') toHome();
    toast(say, { label: 'Undo', run: async () => {
      if (changes !== mark && !gone.length) return toast("Can't undo this now, because something was saved after it.");
      const here = new Set(allPrompts().map((p) => p.id)), cut = was.folders.map((f) => ({ ...f, prompts: f.prompts.filter((p) => gone.includes(pastKey(p.id)) && !here.has(p.id)) })).filter((f) => f.prompts.length);
      const later = changes !== mark;      // something was saved since: only what was deleted comes back
      await commit((l) => { if (!later) l.folders = was.folders; else for (const f of cut) { const to = l.folders.find((x) => x.id === f.id); if (to) to.prompts.push(...f.prompts); else l.folders.push(f); } }, keep);
      for (const d of open) desks.set(d.at, d);
      if (view === 'home') render();
    } });
  }
  async function deletePrompt(id) {
    const p = promptOf(id);
    if (!p) return toHome();
    if (!await ask({ title: `Delete "${p.title}"?`, more: 'You can undo it for a few seconds afterwards.', yes: 'Delete prompt' })) return;
    const d = desks.get(id);
    if (d?.run?.stop()) { d.run = null; d.stop(); } desks.delete(id); if (desk?.id === id) desk = null;
    view = 'home';
    change(`Deleted "${p.title}"`, (l) => { for (const f of l.folders) f.prompts = f.prompts.filter((x) => x.id !== id); }, [pastKey(id)], d ? [d] : []).then(() => view === 'home' && render());
  }
  async function deleteFolder({ id, name, prompts }) {
    const n = prompts.length;
    if (!await ask({ title: `Delete the "${name}" folder?`, more: n ? `The ${plural(n, 'prompt')} inside will be deleted too. You can undo it for a few seconds afterwards.` : 'This folder is empty.', yes: 'Delete folder' })) return;
    const open = prompts.map((p) => desks.get(p.id)).filter(Boolean);
    for (const d of open) { if (d.run?.stop()) { d.run = null; d.stop(); } desks.delete(d.at); }
    folderId = null;
    change(`Deleted the "${name}" folder`, (l) => { l.folders = l.folders.filter((x) => x.id !== id); }, prompts.map((p) => pastKey(p.id)), open);
  }
  function movePrompt(id, toFolder, beforeId) {
    const p = promptOf(id), to = lib.folders.find((f) => f.id === toFolder), from = folderOf(id);
    if (id === beforeId || !p || !to) return;
    selected = id;
    change(from === to ? `Moved "${p.title}"` : `Moved "${p.title}" to ${to.name}`, (l) => {
      const a = l.folders.find((f) => f.prompts.some((x) => x.id === id)), b = l.folders.find((f) => f.id === toFolder), x = a.prompts.find((y) => y.id === id);
      a.prompts = a.prompts.filter((y) => y !== x);
      const at = b.prompts.findIndex((y) => y.id === beforeId);
      b.prompts.splice(at < 0 ? b.prompts.length : at, 0, x);
    }).then(() => { for (const d of desks.values()) if (d.id === id && d.folder === from.id) { const clean = !dirty(d); d.folder = toFolder; if (clean) d.saved = shape(d); } });
  }
  function moveFolder(id, besideId, after) {
    const f = lib.folders.find((x) => x.id === id);
    if (id === besideId || !f || !lib.folders.some((x) => x.id === besideId)) return;
    change(`Moved the "${f.name}" folder`, (l) => {
      const x = l.folders.find((y) => y.id === id);
      l.folders = l.folders.filter((y) => y !== x);
      l.folders.splice(l.folders.findIndex((y) => y.id === besideId) + (after ? 1 : 0), 0, x);
    });
  }
  // A new folder is only made once it has a name.
  function nameBox(value, label, done) {
    const input = h('input', { value, 'aria-label': label, placeholder: 'Folder name', className: 'rename', style: 'margin:0' });
    const end = (ok) => { if (input.done) return; input.done = true; const name = input.value.trim(); done(ok && name ? name : null); };
    input.addEventListener('blur', () => end(true));
    input.finish = end;
    return input;
  }
  function addFolder() {
    const old = root.querySelector('.newfolder');
    const input = nameBox('', 'Name of the new folder', (name) => {
      if (name) { const same = lib.folders.find((f) => f.name.toLowerCase() === name.toLowerCase()), f = same ?? { id: uid(), name, prompts: [] }; if (!same) commit((l) => { l.folders.push(f); }); folderId = f.id; query = ''; }
      settle();
    });
    old?.replaceWith(input); input.focus();
  }
  function renameFolder(f) {
    const input = nameBox(f.name, 'Folder name', (name) => { if (name && lib.folders.some((x) => x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) toast(`You already have a folder called "${name}".`); else if (name && name !== f.name) commit((l) => { l.folders.find((x) => x.id === f.id).name = name; }); settle(); });
    input.style.flex = '1';
    root.querySelector('.pane .bar h2')?.replaceWith(input); input.focus(); input.select();
  }
  // After naming, waits for the mouse button to come up, so the click that ended it still lands on what was clicked.
  let pressing = false;
  addEventListener('pointerdown', () => { pressing = true; }, true);
  addEventListener('pointerup', () => { pressing = false; }, true);
  function settle() {
    const go = () => { const f = root.querySelector('.rename:focus'); if (view === 'home' && !menu && (!f || f.done)) { render(); } if (missed) refresh(); };
    if (pressing) addEventListener('pointerup', () => setTimeout(go, 30), { once: true, capture: true }); else setTimeout(go, 0);
  }

  let dragging = null;
  function dragSource(el, kind, id) {
    el.addEventListener('dragstart', (e) => { dragging = { kind, id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
    el.addEventListener('dragend', () => { dragging = null; });
  }
  // `look` gives the style to show for what is being dragged, or nothing when it can't be dropped here.
  function dropTarget(el, look, run) {
    const half = (e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; }, clear = () => el.classList.remove('drop', 'above', 'below');
    el.addEventListener('dragover', (e) => { if (!dragging || dragging.id === el.dataset.key) return; e.preventDefault(); clear(); const cls = dragging.kind === 'folder' ? (half(e) ? 'below' : 'above') : look(dragging.kind, half(e)); if (cls) el.classList.add(cls); });
    el.addEventListener('dragleave', clear);
    el.addEventListener('drop', (e) => { e.preventDefault(); clear(); if (dragging) run(dragging.kind, dragging.id, half(e)); });
  }
  // A text file dropped anywhere becomes a new prompt.
  dialog.addEventListener('dragover', (e) => { if (!dragging && e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  dialog.addEventListener('drop', async (e) => {
    const f = !dragging && e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    if (view !== 'home' && view !== 'desk') return;
    if (/\.json$/i.test(f.name)) return restore(f);
    if (f.size > 500000 || !/^text\/|^$/.test(f.type) || /\.(docx?|pdf|pages|odt)$/i.test(f.name)) return toast('Only plain text files can be dropped here. Open the file and copy the text instead.');
    const d = newDesk((await f.text()).replace(/\r\n?/g, '\n').trim());
    d.title = f.name.replace(/\.\w+$/, ''); render();
  });

  // ---------- backups ----------
  // The file is picked and written by the extension's own pages. Here it is offered, brought up to date, and shown.
  // There is one backup file. Back up now updates that same file, and leads to setting it up when there isn't one yet.
  const CAN_BACK_UP = 'showSaveFilePicker' in window;
  // Something of the person's own: the examples that come with the extension aren't worth a question.
  const ownPrompts = () => allPrompts().some((p) => ![PLData.EXAMPLE, ...PLData.MORE].some((x) => x.body === p.body));
  async function noBackup() { safe = { on: false }; drawRail(); drawList(); root.getElementById('pl-find').focus(); await write({ backup: safe }); }
  function backupNote() {
    if (!CAN_BACK_UP || !safe) return null;
    if (safe.on && !safe.problem) return btn('Automatic backup is on', () => openSettings(true), '', { id: 'pl-safe' });
    const [said, act] = !safe.on ? ['Backups are off', 'Turn on'] : safe.problem === 'access' ? ['Backup paused', 'Continue'] : ['Backups stopped', 'Fix'];
    const b = btn(said, () => openSettings(true), safe.on ? 'bad' : '', { id: 'pl-safe' }); b.append(h('u', {}, act));
    return b;
  }
  // `backup` is only ever true: a button hands over its click.
  function openSettings(backup) {
    try { chrome.runtime.sendMessage({ type: 'open-settings', backup: backup === true }).catch(() => toast('To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Then refresh this page.')); }
    catch { toast('The extension was updated. Refresh this page and try again.'); }
  }
  async function backup(before = false) {
    if (!CAN_BACK_UP || (before && !safe?.on)) return download();
    if (!safe?.on || (safe.problem && !before)) return openSettings(true);
    const got = await Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'backup-now', before })).catch(() => null);
    toast(got?.ok ? `Backed up. ${got.name} is up to date.` : got ? "The backup didn't work. Your prompts and profiles are still here. Press Fix on the left to see why." : 'Refresh this page and try again.');
    return !!got?.ok;
  }
  // A separate file: for a browser that can't keep one up to date, and right before everything gets replaced when no backup was set up.
  async function download() {
    let file;
    try { file = PLData.backupOf(await chrome.storage.local.get(null), Date.now()); } catch { return toast('Refresh this page and try again.'); }
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const d = new Date(), name = `Prompts Handled Backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(`Backed up to your downloads: ${name}`);
    return true;
  }
  async function restore(file) {
    if (!file) return;
    let found = [];
    try { found = PLData.copies(JSON.parse(await file.text()), file.lastModified, uid, lib.openKey); } catch { /* not a backup */ }
    if (!found.length) return toast("That file isn't a Prompts Handled backup, so nothing was changed.");
    const inIt = (got) => `${plural(got.folders.flatMap((f) => f.prompts).length, 'prompt')}${got.voices?.length ? ` and ${plural(got.voices.length, 'profile')}` : ''}`;
    let at = 0;
    if (found.length > 1) {
      const pick = (i) => { at = i; list.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); };
      const list = h('div', { className: 'hows' }, found.map((x, i) => { const b = btn('', () => pick(i), 'how pick', { 'aria-pressed': String(!i) }), said = PLData.when(x.at); b.append(h('b', {}, i ? said[0].toUpperCase() + said.slice(1) : `Newest: ${said}`), h('span', { className: 'sub' }, inIt(x.got))); return b; }));
      if (!await ask({ title: 'Which copy do you want?', more: 'This backup holds copies from different days.', yes: 'Next', look: 'main', body: list })) return;
    }
    const { got } = found[at];
    const all = got.folders.flatMap((f) => f.prompts), here = `${plural(allPrompts().length, 'prompt')}${voices.length ? ` and ${plural(voices.length, 'profile')}` : ''}`;
    if (!all.length && !got.voices?.length) return toast(`That ${found.length > 1 ? 'copy' : 'file'} has no prompts or profiles in it, so nothing was changed.`);
    let how = await ask({ title: 'Use this backup?', more: `It has ${inIt(got)}.\n\nAdd puts in what you don't have yet and leaves everything here as it is.\nReplace swaps out the ${here} you have now.`, yes: 'Replace mine', also: 'Add to mine' });
    if (!how) return;
    if (how === true && allPrompts().length) { how = await ask({ title: 'Replace everything here?', more: `The ${here} you have now will be swapped for what's in the file.`, yes: 'Back up mine, then replace', look: 'main', also: 'Replace without a backup' }); if (!how) return; if (how !== 'also' && !await backup(true)) return; how = true; }
    try {
      // What is on screen counts, in case the storage was emptied while this tab was open.
      const before = { ...await chrome.storage.local.get(null), library: lib, voices, voiceId };
      let items, gone = [], n = 0;
      if (how === 'also') {
        const more = PLData.addBackup(got, { library: lib, voices, voiceId }, uid);
        if (!more.prompts && !more.profiles) return toast('You already have everything in that backup.');
        ({ items } = more); n = more.prompts;
      } else {
        const pastIn = Object.keys(before).filter((k) => k.startsWith('versions:')), kept = Object.fromEntries(pastIn.map((k) => [k.slice(9), PLData.cleanVersions(before[k])]));
        const next = Object.fromEntries(Object.entries(PLData.mergeVersions(got, lib, kept, Date.now())).map(([id, v]) => [pastKey(id), v]));
        const library = { version: 2, openKey: got.openKey ?? lib.openKey, folders: got.folders }, taken = new Set([library.openKey, ...all.map((p) => p.key)]);
        const nextVoices = got.voices ?? voices.map((v) => (taken.has(v.key) ? { ...v, key: null } : v));
        items = { library, voices: nextVoices, voiceId: nextVoices.some((v) => v.id === voiceId) ? voiceId : nextVoices.length === 1 ? nextVoices[0].id : null, ...next };
        gone = pastIn.filter((k) => !(k in next));
      }
      const swap = async (put, drop) => {
        if (!await write(put, drop)) return false;
        take(put); voiceId = voiceOf(put.voiceId)?.id ?? null;
        for (const d of [...desks.values()]) if (d.id && !unfinished(d)) desks.delete(d.at);
        desk = null; folderId = null; query = '';
        if (view !== 'closed') { voiceEdit = null; view = 'home'; render(); }
        return true;
      };
      if (!await swap(items, gone)) return;
      const mark = changes;
      toast(how === 'also' ? `Added ${plural(n, 'prompt')}` : 'Backup restored', { label: 'Undo', run: () => {
        if (changes !== mark) return toast("Can't undo the restore now, because something was saved after it.");
        const put = Object.fromEntries(Object.entries(before).filter(([k]) => ['library', 'voices', 'voiceId'].includes(k) || k.startsWith('versions:')));
        leave(() => swap(put, Object.keys(items).filter((k) => !(k in before))));
      } }, 30000);
    } catch (e) { console.warn('[Prompts Handled]', e); toast('The backup could not be restored. Refresh this page and try again.'); }
  }

  // ---------- keyboard ----------
  function onKey(e) {
    const inside = view !== 'closed' || !!answer;
    // The bar above the message box and the buttons in our messages. Their keys are never Claude's, and Enter must not run on into its box when it is held or pressed twice.
    if (!inside && e.composedPath().includes(host) && (e.isComposing || comboOf(e) !== lib?.openKey)) {
      e.stopImmediatePropagation();
      if (e.isComposing) return;
      if (/Enter|Space/.test(e.code)) { held.add(e.code); closedBy = e.code; closedAt = performance.now(); if (e.repeat && e.key === 'Enter') e.preventDefault(); }
      return widget.key(e);
    }
    if (inside) { held.delete(e.code); held.add(e.code); }      // last in line, so close() knows which key it was
    if (!lib || e.isComposing) { if (inside) e.stopImmediatePropagation(); return; }
    const combo = comboOf(e);

    if (!inside) {
      // The key that closed the library must not run on into Claude's box when it is held or tapped twice. There, Enter sends.
      const quick = e.code === closedBy && (waiting.size > 0 || e.timeStamp - closedAt < 500);
      const swallow = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.repeat) { if (held.has(e.code)) swallow(); return; }
      held.delete(e.code);
      if (!combo) return;
      const hit = combo === lib.openKey ? () => open() : (() => {
        const p = allPrompts().find((x) => x.key === combo), v = voices.find((x) => x.key === combo);
        return p ? () => use(p) : v && (() => pickVoice(v.id));
      })();
      if (hit) { swallow(); held.add(e.code); if (!waiting.size || combo === lib.openKey) hit(); } else if (quick) { swallow(); held.add(e.code); closedAt = e.timeStamp; }
      return;
    }

    // While the library is open, its keys never reach Claude's page.
    e.stopImmediatePropagation();
    if (!e.repeat) carried.delete(e.code);
    else if (carried.has(e.code)) return e.preventDefault();
    const stop = () => e.preventDefault(), active = root.activeElement, mainMod = isMac ? e.metaKey : e.ctrlKey, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName ?? '');

    if (answer) {
      if (view === 'closed') { closedBy = e.code; closedAt = performance.now(); }      // asked from the bar above the message box
      if (e.key === 'Escape') { stop(); if (!e.repeat) answer(false); }
      else if (/^(ArrowUp|ArrowDown|Page|Home|End)/.test(e.key) && active?.id === 'pl-ask-more') return;      // scrolls a long list
      else if (/^Arrow/.test(e.key)) { stop(); const all = [...askBox.querySelectorAll('button')], i = all.indexOf(active); all[(i + (/Right|Down/.test(e.key) ? 1 : all.length - 1) + (i < 0 ? 1 : 0)) % all.length]?.focus(); }
      else if (!['Tab', 'Enter', ' '].includes(e.key) || e.repeat) stop();
      return;
    }
    if (capture) {
      stop();
      if (e.key === 'Escape') return stopCapture();
      if (!combo) return;
      const problem = comboProblem(combo, { open: 'open', voice: voiceEdit?.id, prompt: desk?.id }[capture.target]);
      if (problem) return toast(problem);
      if (toastEl.matches(':popover-open')) toastEl.hidePopover();
      const { done } = capture; capture = null;
      return done(combo);
    }
    if (active?.classList.contains('rename')) {
      if (e.key === 'Enter' || e.key === 'Escape') { stop(); active.finish(e.key === 'Enter'); }
      return;
    }
    if (combo === lib.openKey) { stop(); return leave(close); }
    if (/^(Enter| )$/.test(e.key) && performance.now() - cameAt < 500) return stop();      // pressed twice on the bar. Here it would use a prompt, or end up in its text
    const by = active === grip && { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[combo];
    if (by) { stop(); const at = putPanel(); movePanel(at.x + by[0], at.y + by[1]); return keepPanel(); }

    if (menu) {
      const all = [...menu.querySelectorAll('button')], i = all.indexOf(active);
      if (e.key === 'Escape' || combo === MENU_KEY) { stop(); return closeMenu(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); return all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1 + (i < 0))) % all.length]?.focus(); }
      if (e.key === 'Enter') chosenAt = performance.now();
      if (['Tab', 'Enter', ' '].includes(e.key)) return;
      stop();
      if (/^[a-z]$/i.test(e.key) && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) menu.querySelectorAll('.vpick')[LETTERS.indexOf(e.key.toLowerCase())]?.click();
      return;
    }
    // Enter pressed twice in a menu: the second one lands in the message box, and must not send what is half written there.
    if (e.key === 'Enter' && performance.now() - chosenAt < 500) return stop();
    if (view === 'home' || view === 'desk') {
      if (combo === MENU_KEY) { stop(); return businessMenu(); }
      const v = combo && voices.find((x) => x.key === combo);
      if (v) { stop(); if (!e.repeat) pickVoice(v.id); return; }
      const p = combo && allPrompts().find((x) => x.key === combo);
      if (p) { stop(); if (!e.repeat) { leaveDesk(); use(p); } return; }
    }

    if (view === 'home') {
      const find = root.getElementById('pl-find');
      if (e.key === 'Escape') { stop(); if (!e.repeat) escHome(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); moveSelection(e.key === 'ArrowDown' ? 1 : -1); return find.focus(); }
      if (active === find && (e.key === 'PageDown' || e.key === 'PageUp')) { stop(); return moveSelection(e.key === 'PageDown' ? 8 : -8); }
      if (active === find && e.key === 'Enter') { stop(); if (!e.repeat) useSelected(); return; }
      if (active?.id === 'pl-dark' && e.key === 'Enter' && e.repeat) return stop();      // held down, it would flicker
      // Typing anywhere looks for a prompt. It never runs one.
      if (active !== find && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) find.focus();
      return;
    }
    if (view === 'desk') {
      if (e.key === 'Escape') {
        stop(); if (e.repeat) return;
        if (desk.naming) { desk.naming = null; const bar = root.querySelector('.blankbar'); if (bar) delete bar.dataset.sig; root.getElementById('pl-body')?.focus(); return drawBlankbar(desk); }
        return toHome();
      }
      if (mainMod && e.code === 'KeyS') { stop(); if (!e.repeat && dirty(desk)) saveDesk(desk); return; }
      if (e.key !== 'Enter') return;
      if (e.repeat) return stop();
      if (active?.id === 'pl-blank-name' || active?.id === 'pl-blank-choices') { stop(); return root.querySelector('.blankbar .make')?.click(); }
      if (mainMod) { stop(); if (active?.id === 'pl-say' && desk.input.trim()) return say(desk); return root.querySelector('.foot .main:not(:disabled)')?.click(); }
      if (e.shiftKey || !typing) return;
      if (active.id === 'pl-say') { stop(); return say(desk); }
      if (active.classList.contains('field')) { stop(); return nextField(); }
      if (active.id === 'pl-title') { stop(); return deskFocus(); }
      return;
    }
    if (view === 'business') {
      if (e.key === 'Escape') { stop(); if (!e.repeat) leave(fromVoiceForm); }
      else if (e.key === 'Enter' && !e.shiftKey && active?.id === 'pl-say') { stop(); if (!e.repeat) sayBusiness(); }
      else if (mainMod && (e.code === 'KeyS' || e.key === 'Enter')) { stop(); if (!e.repeat) saveVoice(); }
      return;
    }
    if (view === 'organize') {
      if (e.key === 'Escape') { stop(); if (!e.repeat) toHome(); }
      else if (e.key === 'Enter' && e.repeat) stop();
      else if (e.key === 'Enter' && !e.shiftKey && active?.id === 'pl-say') { stop(); sayOrganize(); }
      return;
    }
    if (view === 'past') {
      if (e.key === 'Escape') { stop(); backToPrompt(); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !active?.classList.contains('oldtext')) {
        stop();
        past.at = Math.max(promptOf(past.id) ? -1 : 0, Math.min(past.list.length - 1, past.at + (e.key === 'ArrowDown' ? 1 : -1)));
        render();
      }
    }
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', (e) => { held.delete(e.code); carried.delete(e.code); }, true);
  addEventListener('blur', () => held.clear());
  // A whole prompt pasted on the first screen becomes a new prompt. A few words are looked for.
  addEventListener('paste', (e) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').trim();
    if (view === 'desk' && root.activeElement?.id === 'pl-body' && !desk.body.trim() && /^[#*_ ]{0,4}title:/i.test(text)) { e.preventDefault(); e.stopImmediatePropagation(); if (readInto(desk, text)) desk.tab = 'fill'; return render(); }
    if (view !== 'home' || capture || menu || answer || root.activeElement?.classList.contains('rename')) return;
    if (!text.includes('\n') && text.length < 90) return root.getElementById('pl-find').focus();
    e.preventDefault(); e.stopImmediatePropagation();
    const d = newDesk(); if (readInto(d, text)) { d.tab = 'fill'; d.doc = 'edit'; } render();
  }, true);
  // Typing and pasting inside the library stays inside the library.
  for (const type of ['keyup', 'keypress', 'paste', 'copy', 'cut', 'beforeinput']) {
    addEventListener(type, (e) => { if (e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);
  }
  for (const type of ['input', 'change', 'click', 'mousedown', 'pointerdown', 'dragstart', 'dragover', 'dragenter', 'drop', 'focusin', 'focusout']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  // ---------- the bar above Claude's message box ----------
  // widget.js draws it. This is all it gets to know and do.
  const widget = PLWidget({
    h, btn, root, ready, mount, look, mod: MOD, clean: PLData.withoutBusiness, mark: () => logo().querySelector('svg'),
    closed: () => view === 'closed', put: send, from: fromBar,
    open() { if (view === 'closed') { came(); open(); } },
  });

  // The bar may be asking the first question while the library is closed. That one is answered first.
  chrome.runtime.onMessage.addListener((m) => { if (m.type === 'open-library') { if (view === 'closed') { if (!answer) open(); } else if (!m.stay) leave(close); } });
  // The toolbar button was pressed while this page was still loading.
  Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'loaded' })).then((got) => { if (got?.open && view === 'closed') { const go = () => open(); document.body ? go() : addEventListener('DOMContentLoaded', go, { once: true }); } }, () => {});
})();
