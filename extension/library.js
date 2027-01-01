(() => {
  const isMac = /mac/i.test(navigator.platform);
  const MOD = isMac ? 'Cmd' : 'Ctrl';
  const uid = () => crypto.randomUUID().slice(0, 8);
  const NEW_FOLDER = 'new-folder';
  const MENU_KEY = 'Alt+KeyV';    // opens the profile menu while the library is open

  const starter = () => ({ version: 2, openKey: 'Alt+KeyQ', folders: [{ id: uid(), name: 'Getting started', prompts: [PLData.EXAMPLE, ...PLData.MORE].map((p) => ({ id: uid(), key: null, ...p })) }] });

  // A "voice" in the code is called a profile on screen.
  let lib = null, voices = [], voiceFolders = [], voiceId = null, used = {}, voiceUsed = {};
  let view = 'closed';            // closed | home | desk | profiles | profile | past | organize
  let folderId = null;            // null: all prompts
  let query = '', selected = null;
  let desk = null;                // the prompt on screen: filling it in, changing it and using it all happen there
  const desks = new Map();        // every prompt opened in this tab, with what was typed, so going back and forth never loses anything
  let voiceEdit = null;           // the profile being made or changed
  const edits = new Map();        // every profile that isn't finished, so leaving one loses nothing
  let past = null;                // { id, list, at } earlier versions being looked at
  let talk = null;                // the chat that organizes the library
  let aiReady = null;             // { ready, model, agreed }: whether a key is saved, which Claude is used, and whether the person said yes to sending things to it
  let menu = null;                // the open menu
  let capture = null;             // { target, done } while waiting for a new shortcut

  // ---------- storage ----------
  const tab = uid();
  let saves = 0, changes = 0;     // changes also counts what other tabs saved
  const NOT_SAVED = 'Not saved. Copy anything you typed, then refresh this page and try again.';
  const pastKey = (id) => `versions:${id}`;
  async function write(items, gone = []) {
    if (['library', 'voices', 'voiceFolders'].some((k) => k in items)) changes++;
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
    if (got.library || got.voices || got.voiceFolders) changes++;
    const had = voiceNow();
    if (got.voices) voices = PLData.modernVoices(got.voices);
    if (Array.isArray(got.voiceFolders)) voiceFolders = got.voiceFolders;
    if (Array.isArray(got.library?.folders)) lib = PLData.modernize(PLData.cleanLibrary(got.library), voices.length > 0);
    if (had && !voiceNow() && view !== 'closed') toast(`${had.name} was deleted in another tab. Pick another profile.`);      // voiceId stays, so it comes back with an Undo there
  }
  // Unfinished prompts are kept too, so a refresh or a closed tab loses nothing. The chat about them isn't.
  const draftKey = (at) => `draft:${at}`, DRAFT = ['at', 'id', 'title', 'body', 'key', 'folder', 'newFolder', 'business', 'saved', 'values', 'input', 'left', 'gone', 'problem'];
  // A message Claude hasn't answered yet is kept as typed, because the chat isn't.
  const kindOf = (d, k) => (k === 'input' && (d.run || d.asked) ? [d.asked?.wish || d.talk.findLast((t) => t.from === 'person')?.text, d.input].filter((x) => x?.trim()).join('\n') : d[k]);
  const kept = new Map();
  const worth = (d) => unfinished(d) || Object.values(d.values).some((x) => x?.trim());      // answers typed into a saved prompt are kept too
  const wake = (x) => { const d = Object.assign(makeDesk(x.id ? promptOf(x.id) : null, x.folder), x, { values: Object.assign(Object.create(null), x.values) }); d.tab = d.body.trim() ? 'fill' : 'chat'; d.doc = d.id ? 'read' : 'edit'; d.away = true; desks.set(d.at, d); kept.set(d.at, JSON.stringify(x)); };
  // A profile that isn't saved yet, with the whole chat about it. Kept the same way, and never used in a prompt.
  const halfKey = (at) => `half:${at}`, HALF = ['at', 'id', 'step', 'from', 'name', 'page', 'folder', 'key', 'before', 'chat', 'input', 'undo', 'need', 'result', 'generic', 'off', 'learned', 'opened', 'left'];
  const wakeHalf = (x) => { const c = { ...makeVoice(null), ...PLData.oneChat(x), away: true }; edits.set(c.at, c); kept.set(halfKey(c.at), JSON.stringify(x)); };
  function keepDrafts() {
    const put = {}, gone = [];
    for (const d of desks.values()) if (worth(d)) { const x = Object.fromEntries(DRAFT.map((k) => [k, kindOf(d, k)])), s = JSON.stringify(x); if (kept.get(d.at) !== s) { kept.set(d.at, s); put[draftKey(d.at)] = x; } }
    for (const at of kept.keys()) if (!at.startsWith('half:') && (!desks.has(at) || !worth(desks.get(at)))) { kept.delete(at); gone.push(draftKey(at)); }
    for (const c of edits.values()) if (halfDone(c)) { const x = Object.fromEntries(HALF.map((k) => [k, c[k]])), s = JSON.stringify(x), k = halfKey(c.at); if (kept.get(k) !== s) { kept.set(k, s); put[k] = x; } }
    for (const k of kept.keys()) if (k.startsWith('half:') && !(edits.has(k.slice(5)) && halfDone(edits.get(k.slice(5))))) { kept.delete(k); gone.push(k); }
    try { if (Object.keys(put).length) chrome.storage.local.set(put).catch(() => {}); if (gone.length) chrome.storage.local.remove(gone).catch(() => {}); } catch { /* The extension was updated. */ }
  }
  setInterval(() => { if (view !== 'closed' || kept.size) keepDrafts(); }, 1500);
  addEventListener('pagehide', keepDrafts);
  const ready = chrome.storage.local.get(null).then(async (got) => {
    take(got);
    // The profile picked last is where a new tab starts. After that, each tab keeps its own, so another tab can't swap it.
    voiceId = voiceOf(got.voiceId)?.id ?? (!('voiceId' in got) && voices.length === 1 ? voices[0].id : null);
    used = got.used ?? {}; voiceUsed = got.voiceUsed ?? {};
    for (const [k, x] of Object.entries(got)) if (k.startsWith('half:') && typeof x?.page === 'string') wakeHalf(x);
    for (const [k, x] of Object.entries(got)) if (k.startsWith('draft:') && typeof x?.body === 'string' && lib) { const d = Object.assign(makeDesk(x.id ? promptOf(x.id) : null, x.folder), x, { values: Object.assign(Object.create(null), x.values) }); d.tab = d.body.trim() ? 'fill' : 'chat'; d.doc = d.id ? 'read' : 'edit'; d.away = true; desks.set(d.at, d); kept.set(d.at, JSON.stringify(x)); }
    // Once, and saved at once with the earlier versions, so nothing made later is ever taken for an old prompt.
    if (got.library && (got.library.version ?? 1) < 2) await write({ library: lib, news: true, ...Object.fromEntries(Object.entries(got).filter(([k]) => k.startsWith('versions:')).map(([k, v]) => [k, PLData.cleanVersions(v).map((x) => ({ ...x, body: PLData.modernBody(x.body, voices.length > 0) }))])) });
    // Businesses from before 2.1.0 became pages when they were read above. Saved once, so a page is never made from the old boxes again.
    if (got.voices?.some((v) => typeof v?.page !== 'string')) await write({ voices, news: true });
    if (!lib) { lib = starter(); await write({ library: lib, welcome: true }); }      // `welcome` stays until the person has agreed that what they write is kept here
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.used?.newValue) used = c.used.newValue;
    if (area === 'local' && c.voiceUsed?.newValue) voiceUsed = c.voiceUsed.newValue;
    if (area === 'local') for (const [k, { newValue: x }] of Object.entries(c)) if (k.startsWith('half:')) meetHalf(k.slice(5), x);
    // An unfinished prompt that was carried on, saved or discarded in another tab.
    if (area === 'local' && lib) for (const [k, { newValue: x }] of Object.entries(c)) {
      const at = k.startsWith('draft:') && k.slice(6), d = at && desks.get(at);
      if (at && !d && x && typeof x.body === 'string') { wake(x); if (view === 'home' && !root.querySelector('.rename')) drawList(); continue; }
      if (!d || !kept.has(at) || (d === desk && view === 'desk') || d.run || d.asked || kept.get(at) === JSON.stringify(x)) continue;
      if (x) { Object.assign(d, x, { values: Object.assign(Object.create(null), x.values) }); kept.set(at, JSON.stringify(x)); } else { desks.delete(at); kept.delete(at); }
      if (view === 'home' && !root.querySelector('.rename')) drawList();
    }
    if (area !== 'local' || c.savedBy?.newValue?.startsWith(`${tab}:`)) return;    // our own save coming back
    const got = {};
    for (const k of ['library', 'voices', 'voiceFolders']) if (c[k] && 'newValue' in c[k]) got[k] = c[k].newValue;
    if (!Object.keys(got).length || !lib) return;
    take(got);
    refresh();
  });
  // A tab that was asleep or came back with the Back button may have missed changes from another tab.
  async function catchUp() {
    await ready;
    const before = saves;
    try {
      const got = await chrome.storage.local.get(['library', 'voices', 'voiceFolders']);
      if (saves !== before || JSON.stringify([got.library ? PLData.modernize(PLData.cleanLibrary(got.library), (got.voices ?? voices).length > 0) : lib, got.voices ? PLData.modernVoices(got.voices) : voices, got.voiceFolders ?? voiceFolders]) === JSON.stringify([lib, voices, voiceFolders])) return;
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
    if (view === 'profiles') { drawVoiceRail(); drawVoiceList(); }
  }
  // Warns before a refresh or a closed tab loses unsaved typing.
  addEventListener('beforeunload', (e) => { if ([...desks.values()].some((d) => d.run) || [...edits.values()].some((c) => c.run) || talk?.run || talk?.offer || talk?.input.trim()) e.preventDefault(); });

  const withoutProfile = (text) => PLData.withoutBusiness(text, voices);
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
  const cap = (t) => h('kbd', {}, t);
  // A key hint that also works as a button. It never steals focus from the box being typed in.
  const hint = (key, label, run) => h('button', { type: 'button', className: 'hint', on: { mousedown: (e) => e.preventDefault(), click: run } }, cap(key), label);
  const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', className: cls, on: { click: onclick }, ...extra }, label);

  const host = document.createElement('div');
  host.id = 'prompt-library-host';
  const root = host.attachShadow({ mode: 'open' });
  const frame = h('div', { className: 'frame' });
  const dialog = h('dialog', { 'aria-label': 'Prompts Handled' }, frame);
  const toastEl = h('div', { className: 'toast', role: 'status', popover: 'manual' });
  const askBox = h('dialog', { className: 'ask', role: 'alertdialog', 'aria-labelledby': 'pl-ask', 'aria-describedby': 'pl-ask-more' });
  root.append(dialog, askBox, toastEl);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host{all:initial}
    *{box-sizing:border-box;min-width:0}
    [hidden]{display:none!important}
    dialog,.toast{--bg:#fff;--rail:#f7f5f1;--ink:#1a1917;--soft:#5f5d57;--line:rgba(26,25,23,.14);--hover:#ebe8e1;--main:#0e0e0e;--lift:#33322f;--on:#f4f2ed;--mark:#ffe3a1;--markink:#3d2a00;--bad:#a92f1e;--danger:#b3321f;--ondanger:#fff;--tint:#f1eee8;--edge:#827f78;--add:#e6e1d6;--cutbg:#fbe3df;--cut:#8f2415;color-scheme:light;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink)}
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
    .rail .tools{margin-top:auto;padding-top:8px;border-top:1px solid var(--line);display:flex;flex-direction:column;flex:none}.rail .tools button{color:var(--soft);font-size:13px;min-height:30px}
    @media(max-height:560px){.folders{min-height:78px}}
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
    .form textarea{field-sizing:content;min-height:40px;max-height:190px;resize:none;display:block}
.form textarea.big{min-height:130px;max-height:300px;margin:0}.form .ideas .sub{flex:1 0 100%}
    .form .miss{border-color:var(--bad);box-shadow:0 0 0 1px var(--bad)}
    .say{display:flex;gap:8px;align-items:flex-end;padding:12px 16px;border-top:1px solid var(--line)}.say textarea{margin:0;field-sizing:content;min-height:42px;max-height:150px;resize:none}.say button{min-height:42px;flex:none}
    .log{flex:1;min-height:0;overflow:auto;padding:18px 20px;display:flex;flex-direction:column;gap:12px}.log>*{flex:none}
    .turn{max-width:92%;white-space:pre-wrap;overflow-wrap:anywhere}.turn.person{align-self:flex-end;background:var(--hover);border-radius:12px;padding:8px 13px}.turn.note{color:var(--soft);font-size:13px}
    .ideas{display:flex;flex-wrap:wrap;gap:6px}
    .state{display:flex;align-items:center;gap:10px;font-weight:600}
    .dot{width:12px;height:12px;border-radius:50%;background:var(--main);flex:none}@media(prefers-reduced-motion:no-preference){.dot{animation:beat 1.4s ease-in-out infinite}@keyframes beat{50%{opacity:.55;transform:scale(.7)}}}
    .right{display:flex;flex-direction:column;min-height:0;background:var(--rail)}
    .dochead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:12px 16px 10px 20px;min-height:57px}.dochead h3{flex:1 1 120px}
    .changed{background:var(--add);padding:8px 16px 8px 20px;margin-bottom:10px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}.changed.calm{background:transparent;padding-block:0}.changed.calm b{font-weight:400;color:var(--soft);font-size:13px}.changed b{flex:1 1 150px;font-weight:600}.changed button{background:var(--bg);border-color:var(--soft)}
    .include{display:flex;gap:9px;align-items:flex-start;padding:0 20px 10px;font-weight:400;cursor:pointer}.include b{font-weight:600}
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
    .foot .warn{color:var(--bad);font-weight:600;font-size:15px}
    .notice{border:1px solid var(--line);background:var(--tint);border-radius:10px;padding:11px 14px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.notice p{flex:1 1 220px;overflow-wrap:anywhere}.notice.wrong{background:var(--cutbg)}.notice.wrong button{border-color:var(--soft)}.notice small{display:block;color:var(--soft);font-size:13px}.notice .warn{color:var(--bad);flex-basis:100%}
    .right>.notice{margin:0 20px 12px}

    .log a{color:var(--main);text-underline-offset:3px;overflow-wrap:anywhere}.log .read{overflow-wrap:anywhere;margin-top:-6px}.found{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;overflow-wrap:anywhere}.offer .acts{display:flex;flex-wrap:wrap;gap:8px}
    .top .gap{margin-right:10px}
    .vlist{display:flex;flex-direction:column;gap:2px}.vlist .group{padding:6px 10px 2px}.vlist p{padding:8px 10px;color:var(--soft)}.menu>input{margin:0 0 4px;flex:none}
    .form q{display:block;font-weight:400;margin-bottom:6px;overflow-wrap:anywhere}.form h3{margin-top:6px}

    /* A profile as people read it: headings and text, with no signs around them. */
    .paper{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}.paper>*{margin:0 0 12px}.paper>:is(h1,h2){font-size:18px;line-height:1.3;font-weight:650;margin-top:20px;margin-bottom:6px;text-wrap:wrap}.paper>:is(h3,h4,h5,h6){font-size:15px;font-weight:650;margin-top:16px;margin-bottom:4px}.paper>:first-child{margin-top:0}
    .paper :is(ul,ol){padding-left:24px}.paper>:is(ul,ol):has(+:is(ul,ol)){margin-bottom:0}.paper li{margin:0 0 4px}.paper li[data-depth="1"]{margin-left:22px}.paper li[data-depth="2"]{margin-left:44px}.paper li[data-depth="3"]{margin-left:66px}
    .paper blockquote{padding:2px 0 2px 14px;border-left:1px solid var(--edge)}.paper :is(pre,code){font:13px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--tint);border-radius:5px}.paper pre{padding:10px 12px;border-radius:8px}.paper code{padding:1px 4px}
    .paper .fresh{background:var(--add);text-decoration:underline 2px;text-underline-offset:3px;border-radius:3px}
    .page{position:relative;flex:1;min-height:120px;overflow:auto;padding:16px 20px 28px;background:var(--bg);border-top:1px solid var(--line);cursor:text}.page:focus-visible{outline-offset:-2px}.page.blank::before{content:attr(data-hint);position:absolute;inset:16px 20px auto;color:var(--soft);pointer-events:none}
    .longpage,.keyline{padding:10px 20px;border-top:1px solid var(--line)}.doc details .paper{font-size:13px;padding:2px 12px 4px;max-height:240px;overflow:auto}.doc details .paper>*{font-size:13px;margin-bottom:8px}
    .err{color:var(--bad);font-weight:600}
    .listen{border-color:var(--main);box-shadow:0 0 0 1px var(--main)}

    .talk{display:flex;flex-direction:column}.talk .log{padding-inline:max(20px,calc(50% - 340px))}.talk .say,.talk>.acts{padding-inline:max(16px,calc(50% - 344px))}
    .offer{border:1px solid var(--main);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}.offer label{display:flex;gap:10px;align-items:flex-start;font-weight:400;overflow-wrap:anywhere}.offer .why{color:var(--soft);font-size:13px;margin:0 0 0 28px}.offer .del b{color:var(--bad)}.offer details{margin-left:28px}.offer summary{cursor:pointer;color:var(--main);text-decoration:underline;text-underline-offset:3px}.offer pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:var(--rail);border-radius:8px;padding:10px 12px;margin:6px 0 0;max-height:220px;overflow:auto}
    .talk>.acts{display:flex;flex-wrap:wrap;gap:8px;padding-block:10px;border-top:1px solid var(--line);background:var(--tint)}
    .oldtext{flex:1;padding:4px 10px 18px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;max-width:72ch}

    .ask{width:min(460px,calc(100vw - 32px));height:fit-content;padding:24px 24px 20px;box-shadow:0 18px 60px #0007}.ask::backdrop{background:#0e0e0e99}
    .ask p{margin:10px 0 20px;color:var(--soft);overflow-wrap:anywhere;white-space:pre-line;max-height:min(60vh,calc(100vh - 220px));overflow:auto}.ask p:focus{outline:none}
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
      .desk{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1.15fr) minmax(0,1fr)}.desk.paged{grid-template-rows:minmax(0,2fr) minmax(0,3fr)}.desk.chatty{grid-template-rows:minmax(0,3fr) minmax(0,2fr)}.left{border-right:0;border-bottom:1px solid var(--line)}
      .top{flex-wrap:wrap}.top .name{flex:1 1 calc(100% - 100px)}.top:has(.name)>:is(select,.chip){order:1}.find{flex-basis:100%}.typing{display:none!important}.top select{max-width:130px}.chip{max-width:190px}}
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
    const foot = dialog.open && root.querySelector('.talk>.acts, .say, .foot')?.getBoundingClientRect().top;      // just above the buttons, never over them
    toastEl.style.bottom = foot ? `${Math.round(innerHeight - foot + 12)}px` : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.matches(':popover-open') && toastEl.hidePopover(), ms ?? (action ? 10000 : 4500));
  }

  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
    let dark = matchMedia('(prefers-color-scheme: dark)').matches;
    for (const el of [document.body, document.documentElement]) {
      const c = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (getComputedStyle(el).backgroundColor.startsWith('rgb') && c && (c[3] ?? 1) > 0.5) { dark = c[0] * .3 + c[1] * .59 + c[2] * .11 < 128; break; }
    }
    dialog.classList.toggle('dark', dark);
    toastEl.classList.toggle('dark', dark);
    askBox.classList.toggle('dark', dark);
  }

  // ---------- confirm ----------
  // Starts on the safe button, so a stray Enter never deletes anything.
  let answer = null;
  function ask({ title, more, yes, no = 'Cancel', also = null, look = 'danger', first = 'no' }) {
    return new Promise((done) => {
      const back = root.activeElement;
      answer = (ok) => { answer = null; askBox.close(); if (!ok) back?.focus?.(); done(ok); if (missed) setTimeout(refresh, 0); };
      const safe = btn(no, () => answer?.(false)), go = btn(yes, () => answer?.(true), look);
      safe.append(cap('Esc'));
      askBox.replaceChildren(h('h2', { id: 'pl-ask' }, title), h('p', { id: 'pl-ask-more', tabIndex: more.length > 500 ? 0 : -1 }, more), h('div', { className: 'acts' }, safe, also && btn(also, () => answer?.('also')), go));
      askBox.showModal();
      (first === 'text' ? askBox.querySelector('p') : safe).focus();      // 'text': so that typing meant for something else can't press a button
    });
  }
  askBox.addEventListener('close', () => { if (!askBox.open) answer?.(false); });
  askBox.addEventListener('mousedown', (e) => {
    const b = askBox.getBoundingClientRect();
    if (e.target === askBox && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) answer?.(false);
  });

  // ---------- open, close ----------
  const FRESH = 20 * 60000;       // a prompt left half filled in is shown again within this time
  async function open(next = null) {
    await ready;
    mount();
    if (next) view = next;
    else if (desk && desks.has(desk.at) && !desk.parked && (unfinished(desk) || Object.keys(desk.values).length) && Date.now() - desk.left < FRESH) { view = 'desk'; desk.warned = null; meetSaved(desk); }
    else if (voiceEdit && edits.has(voiceEdit.at) && !voiceEdit.parked && halfDone(voiceEdit) && Date.now() - voiceEdit.left < FRESH) view = 'profile';
    else { view = 'home'; query = ''; selected = null; folderId = lib.folders.some((f) => f.id === folderId) ? folderId : null; }
    if (!dialog.open) { dialog.showModal(); catchUp(); }
    render();
    checkReady();
    if (!answer) welcome().then(news);
  }
  // Once, after the update that made the profile part of every prompt.
  async function news() {
    const got = await chrome.storage.local.get('news').catch(() => ({}));
    if (!got.news || view === 'closed' || answer) return;
    chrome.storage.local.remove('news').catch(() => {});
    if (voices.length) toast('New: your business is a profile now, one page you can read and change. It goes in front of every prompt. Open a prompt and untick it to leave it out.', { label: 'OK', run() {} }, 60000);
  }
  // The first time, before anything the person writes is kept. Someone who already had a library is never asked.
  async function welcome() {
    let asked;
    try { asked = (await chrome.storage.local.get('welcome')).welcome; } catch { return; }
    if (!asked || answer || view === 'closed') return;
    const ok = await ask({ title: 'Your prompts, done your way', look: 'main', first: 'text', yes: 'I agree, start', no: 'Not now', more: "Pick a prompt, fill in what's different today, and it goes into Claude's message box. You press send.\n\nWhat you save stays in this browser, on this computer: your prompts, what you type into them and their earlier versions, and your profiles, which say how you do things, with any names and examples you put in them. We never receive it.\n\nThe buttons that use Claude are optional. They send some of it to Anthropic, and show you what before the first time.\n\nRemoving the extension erases everything, so click Back up now and then." });
    if (!ok) { close(); return toast(`Nothing was saved. Press ${comboLabel(lib.openKey)} when you want to start.`); }
    if (view !== 'closed') render();      // puts the cursor back where it belongs
    try { await chrome.storage.local.remove('welcome'); } catch { toast('Refresh this page and try again.'); }
  }
  const held = new Set();         // keys pressed in the library and not let go yet
  let closedBy = null, closedAt = -1e9;
  let drawn = 'closed', carried = new Set();       // keys still down from the screen before this one
  function close(by = [...held].at(-1) ?? null) {
    answer?.(false);
    if (view !== 'closed') { closedBy = by; closedAt = performance.now(); }
    leaveDesk(); leaveVoice();
    view = drawn = 'closed'; capture = null; past = null; menu = null;
    if (dialog.open) dialog.close();
  }
  // This arrives a moment late, so ignore it when the library has already been opened again.
  dialog.addEventListener('close', () => { if (!dialog.open && view !== 'closed') close(); });
  dialog.addEventListener('mousedown', (e) => {
    const r = dialog.getBoundingClientRect();
    const outside = e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside) leave(close);
    else if (menu && !e.composedPath().some((n) => n === menu || n === menu.opener)) closeMenu(false);
  });

  const waiting = new Map();
  document.addEventListener('prompt-library:result', (e) => {
    const { id, result } = JSON.parse(e.detail);
    waiting.get(id)?.(result);
    waiting.delete(id);
  });
  async function send(text) {
    text = text.replace(/\r\n?/g, '\n');
    const id = uid();
    const result = await new Promise((done) => {
      waiting.set(id, done);
      setTimeout(() => { waiting.delete(id); done('failed'); }, 4000);
      document.dispatchEvent(new CustomEvent('prompt-library:insert', { detail: JSON.stringify({ id, text }) }));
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
    const draw = { home: drawHome, desk: drawDesk, profiles: drawVoices, profile: drawVoice, past: drawPast, organize: drawOrganize }[view];
    menu = null;
    if (view !== drawn) { drawn = view; carried = new Set(held); }
    if (capture && { open: 'home', prompt: 'desk', voice: 'profile' }[capture.target] !== view) capture = null;
    if (!draw) return;
    frame.replaceChildren(...draw().flat(Infinity).filter(Boolean));
    if (view === 'home') { drawRail(); drawList(); root.getElementById('pl-find').focus(); root.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' }); }
    if (view === 'desk') { paint(); deskFocus(); }
    if (view === 'profiles') { drawVoiceRail(); drawVoiceList(); root.getElementById('pl-pfind').focus(); root.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' }); }
    if (view === 'profile') voiceFocus();
    if (view === 'past') root.querySelector('.rail [aria-current]')?.focus();
    if (view === 'organize') root.getElementById('pl-say')?.focus();
  }
  // Redraws without losing the cursor.
  function keepPlace(draw) {
    const was = root.activeElement, id = was?.id, at = was?.selectionStart, to = was?.selectionEnd, typed = was?.isContentEditable && root.getSelection?.(), spot = typed && typed.rangeCount ? [typed.anchorNode, typed.anchorOffset, typed.focusNode, typed.focusOffset] : null, tops = ['.form', '.log', '.doc', '.page'].map((s) => [s, root.querySelector(s)?.scrollTop]);
    draw();
    for (const [s, top] of tops) { const el = root.querySelector(s); if (el && top && s !== '.log') el.scrollTop = top; }
    const now = id && root.getElementById(id);
    if (now) { now.focus({ preventScroll: true }); if (spot && now.contains(spot[0]) && now.contains(spot[2])) root.getSelection().setBaseAndExtent(...spot); if (at != null) try { now.setSelectionRange(at, to); } catch { /* a menu has no cursor */ } }
  }
  const toHome = () => { if (desk) { selected = desk.at; desk.parked = true; } const via = view === 'desk' && desk?.via; leaveDesk(); past = null; if (via === 'organize' && talk) return showOrganize(); view = 'home'; render(); root.getElementById('pl-find').select(); };

  // ---------- menus ----------
  function openMenu(opener, items) {
    if (menu) { const same = menu.opener === opener; closeMenu(); if (same) return; }
    menu = h('div', { className: 'menu', role: 'group' }, items);
    menu.opener = opener;
    root.querySelector('.top').append(menu);
    opener.setAttribute('aria-expanded', 'true');
    (menu.querySelector('input') ?? menu.querySelector('button'))?.focus();
  }
  function closeMenu(focus = true) {
    const { opener } = menu ?? {};
    menu?.remove(); menu = null;
    opener?.setAttribute('aria-expanded', 'false');
    if (focus) opener?.focus();
  }
  const item = (label, run, cls = '', more = null) => { const b = btn('', () => { closeMenu(false); run(); }, `item ${cls}`); b.append(h('span', { className: 'grow' }, label), more ?? ''); return b; };

  // ---------- which profile ----------
  function chip() {
    const v = voiceNow(), b = btn('', () => voiceMenu(), 'chip', { id: 'pl-chip', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: `Switch profile (${comboLabel(MENU_KEY)})` });
    if (!voices.length && !edits.size) { b.append(icon('plus'), 'New profile'); b.removeAttribute('aria-haspopup'); return b; }
    b.append(...(v ? [h('span', {}, 'For'), h('strong', {}, v.name)] : [h('strong', {}, 'No profile')]), icon('down'));
    return b;
  }
  const drawChip = () => root.getElementById('pl-chip')?.replaceWith(chip());
  const RECENT = 5;
  function voiceMenu() {
    if (!voices.length && !edits.size) return startVoice();
    const now = voiceNow(), list = h('div', { className: 'vlist' }), waiting = [...edits.values()].filter(halfDone).length;
    const find = h('input', { id: 'pl-mfind', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Find a profile', 'aria-label': 'Find a profile', on: { input: () => fill() } });
    const fill = () => {
      const q = find.value.trim(), all = PLData.findVoices(voices, voiceFolders, q, voiceUsed), some = all.slice(0, q ? 30 : RECENT);
      list.replaceChildren(...[!q && voices.length > RECENT && h('div', { className: 'group' }, 'Recent'),
        some.map((x) => h('div', { className: 'vrow', 'data-on': x.id === now?.id }, item(x.name, () => pickVoice(x.id), 'vpick', x.id === now?.id ? icon('check') : null), btn('Edit', () => { closeMenu(false); editVoice(x); }, 'quiet small', { 'aria-label': `Edit ${x.name}` }))),
        q && !some.length && h('p', {}, 'No profile matches that.')].flat().filter(Boolean));
    };
    fill();
    openMenu(root.getElementById('pl-chip'), [voices.length > 0 && find, list, voices.length > 0 && h('hr'), item(waiting ? `All profiles (${waiting} not finished)` : 'All profiles', () => showVoices()), now && item('No profile', () => pickVoice(null)), item('New profile', () => startVoice())]);
  }
  function pickVoice(id) {
    if (id && !voiceOf(id)) { toast('That profile was deleted in another tab.'); return refresh(); }
    voiceId = id;
    if (id) voiceUsed = { ...voiceUsed, [id]: Date.now() };
    write({ voiceId, voiceUsed });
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
      h('div', { className: 'foot typing' }, hint('Esc', 'Close', escHome), h('span', {}, cap('Up'), ' ', cap('Down'), ' choose'), hint('Enter', 'Use', () => useSelected()), h('span', { className: 'push' }, 'Prompts Handled'), h('span', { id: 'pl-live', className: 'vh', role: 'status' }), picker)];
  }
  let railTop = 0, railAt = null;      // how far the folders are scrolled, and the folder that was last brought into view
  function escHome() { if (!query) return close(); query = ''; selected = null; render(); }
  function drawRail() {
    const rail = root.querySelector('.home .rail');
    if (!rail) return;
    const pick = (id) => { folderId = id; query = ''; selected = null; render(); };
    const b = (id, name, n) => { const on = !query && folderId === id, x = btn('', () => pick(id), '', { title: name, 'aria-current': on ? 'true' : null }); x.append(h('span', { className: 'name' }, name), h('span', { className: 'count' }, String(n))); return x; };
    const opens = `Opens with ${comboLabel(lib.openKey)}`, plus = btn('', addFolder, 'quiet newfolder'); plus.append(icon('plus'), 'New folder');
    // Only the folders scroll. Everything else in this column stays where it is, however many there are.
    const list = h('div', { className: 'folders', on: { scroll: () => { if (list.clientHeight) railTop = list.scrollTop; } } }, lib.folders.map((f) => {
      const x = b(f.id, f.name, f.prompts.length);
      x.draggable = true;
      dragSource(x, 'folder', f.id);
      dropTarget(x, (kind) => (kind === 'prompt' ? 'drop' : null), (kind, id, after) => (kind === 'prompt' ? movePrompt(id, f.id, null) : moveFolder(id, f.id, after)));
      return x;
    }));
    rail.replaceChildren(b(null, 'All prompts', allPrompts().length), list, plus, h('div', { className: 'tools' }, btn('Organize with Claude', () => showOrganize()), btn('Back up', backup), btn('Restore', () => root.getElementById('pl-file').click()),
      listenBtn('open', opens, `${opens}. Change it`, '', (combo) => { commit((l) => { l.openKey = combo; }); render(); }, { title: 'Change the shortcut that opens this' }), btn('Settings', openSettings)));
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
      b.append(h('span', { className: 'grow' }, h('span', { className: 'title' }, titleOf(d)), h('span', { className: 'sub' }, d.run ? 'Claude is working on it' : d.asked ? 'Claude asked you something' : d.error ? "Claude couldn't finish. Your text is still here" : !dirty(d) ? 'You started a message to Claude' : d.id ? 'You changed it and haven\'t saved it' : 'You haven\'t saved it yet')), h('span', { className: 'tag' }, 'Continue'));
      return row(d.at, b, btn('Discard', () => discard(d), 'quiet small act', { 'aria-label': `Discard the changes to ${titleOf(d)}` }));
    });
    const makeB = btn('', () => askNew(q), 'use');
    makeB.append(icon('plus'), h('span', { className: 'grow' }, h('span', { className: 'title' }, `Ask Claude to write this prompt: "${q}"`), h('span', { className: 'sub' }, rows.length ? 'If none of these fit' : 'Nothing saved matches that')));
    pane.replaceChildren(...[
      folder && h('div', { className: 'bar' }, h('h2', {}, folder.name), btn('Rename', () => renameFolder(folder), 'quiet small'), btn('Delete folder', () => deleteFolder(folder), 'quiet small')),
      !q && !voices.length && (edits.size ? h('div', { className: 'setup' }, h('div', {}, h('h2', {}, 'Your profile is waiting'), h('p', {}, 'You started one and haven\'t saved it yet.')), btn('Carry on', () => openHalf([...edits.values()].sort((a, b) => b.left - a.left)[0]), 'main'))
        : h('div', { className: 'setup' }, h('div', {}, h('h2', {}, 'Show Claude your way'), h('p', {}, 'Tell it once how you do things: your business, your emails, your code, anything. Your prompts then carry that into Claude.')), btn('New profile', () => startVoice(), 'main'))),
      waits.length > 0 && [h('div', { className: 'group' }, 'Not finished'), waits, many > 0 && btn(`Show ${many} more`, () => { allOpen = true; drawList(); }, 'quiet small'), rows.length > 0 && h('div', { className: 'group' }, 'Saved')],
      rows, q && row(ASK, makeB, null),
      !rows.length && !q && !waits.length && h('div', { className: 'empty' }, folder ? 'This folder is empty. Make a prompt for it, or drag one onto its name.' : 'You have no prompts yet.', btn('New prompt', () => newDesk(), 'main')),
    ].flat(Infinity).filter(Boolean));
  }
  function about(p) {
    const own = PLVars.list(p.body).filter((v) => !PLData.fromVoice(v)).map((v) => v.name);
    // A prompt without blanks goes straight into the chat, so its row says which profile goes along.
    return [own.length ? `Asks for ${listed(own, 3)}` : voiceNow() && PLData.addsBusiness(p) ? `Ready to use for ${voiceNow().name}` : 'Ready to use', p.business === false && voices.length > 0 && 'Profile left out'].filter(Boolean).join('. ');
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
  // What is in `d`: the prompt (id, title, body, key, folder, business) as it stands now, `saved` as it was saved, `values` typed into its blanks, and the chat about it.
  const shape = (d) => JSON.stringify([d.title, d.body, d.key, d.folder, d.business]);
  const dirty = (d) => d.saved !== shape(d);
  const unfinished = (d) => !!(d.run || d.asked || d.input.trim() || (dirty(d) && (d.id || d.body.trim() || d.title.trim() || d.talk.length)) || (d.error && !d.id));
  // The first words, with blanks shown by their names, cut at a word.
  const firstWords = (text) => { const line = PLVars.pieces(text.trim().split('\n')[0].replace(/^#+\s*/, '')).map((p) => p.text ?? p.name.toLowerCase()).join(''); return line.length <= 60 ? line.replace(/[.:,;]$/, '') : `${line.slice(0, 60).replace(/\s+\S*$/, '')}\u2026`; };
  const titleOf = (d) => d.title.trim() || firstWords(d.body) || firstWords(d.input) || firstWords(d.talk.find((t) => t.from === 'person')?.text ?? '') || 'New prompt';
  function makeDesk(p, folder) {
    const d = { at: p?.id ?? uid(), id: p?.id ?? null, title: p?.title ?? '', body: p?.body ?? '', key: p?.key ?? null, folder: folder ?? lib.folders[0]?.id ?? NEW_FOLDER, newFolder: lib.folders.length ? null : 'My prompts', business: p?.business !== false,
      values: Object.create(null), typed: 0, tab: p ? 'fill' : 'chat', doc: p ? 'read' : 'edit', talk: [], input: '', run: null, text: '', since: 0, error: null, asked: null, undo: [], redo: [], before: null, cuts: false, naming: null, warned: null, problem: '', past: 0, left: Date.now() };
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
    desk = d; d.away = false; d.parked = false; d.checked = false; if (d.id && !dirty(d)) d.doc = 'read'; d.via = view === 'organize' ? 'organize' : view === 'past' || view === 'profile' || view === 'profiles' ? d.via : null; d.warned = null; d.back = Object.values(d.values).some(Boolean);
    if (d.id) meetSaved(d);
    view = 'desk';
    if (dialog.open) render(); else open('desk');
    checkReady();
    if (d.id) pastOf(d.id).then((list) => { d.past = list.length; }, () => {});
  }
  function newDesk(body = '') {
    query = '';
    const d = makeDesk(null, folderId);
    body = withoutProfile(body); d.body = body; if (body) { d.tab = 'fill'; d.doc = 'edit'; }
    desks.set(d.at, d);
    showDesk(d);
    return d;
  }
  // Text that starts with a "Title:" line, and maybe a "Folder:" line, fills those in.
  function readInto(d, text) {
    const m = text.match(/^[#*_ ]{0,4}title:[*_]*[ \t]*(.+?)[*_]*[ \t]*(?:\n\s*[#*_ ]{0,4}folder:[*_]*[ \t]*(.+?)[*_]*[ \t]*)?(?:\n|$)/i), rest = withoutProfile(m?.[2] ? text.slice(m[0].length) : text);
    d.body = rest;
    if (m && rest) {
      d.title = m[1].trim();
      const match = m[2] && lib.folders.find((f) => f.name.toLowerCase() === m[2].trim().toLowerCase());
      if (match) d.folder = match.id; else if (m[2]) { d.newFolder = m[2].trim(); d.folder = NEW_FOLDER; }
    } else if (m) d.body = text;
    return !!d.body;
  }
  function askNew(text) { const d = newDesk(); d.input = text; d.filledAt = performance.now(); query = ''; render(); const box = root.getElementById('pl-say'); box?.setSelectionRange(text.length, text.length); }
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
    if (back && !d.gone && (d.away || d.body === back.body)) Object.assign(d, { title: back.title, body: back.body, key: back.key ?? null, folder: folderOf(back.id).id, business: back.business !== false }, d.away && { values: Object.create(null), input: '' });      // saved in another tab: nothing here is newer
    if (back) { Object.assign(d, { id: back.id, gone: null, problem: '' }); d.saved = shape({ ...back, key: back.key ?? null, folder: folderOf(back.id).id, business: back.business !== false }); }
    if (!d.id) return;
    const now = promptOf(d.id);
    if (!now && !dirty(d) && !(desk === d && view === 'desk')) return;      // nothing of the person's is in it, so it goes too
    if (!now) { Object.assign(d, { id: null, gone: d.id, past: 0, saved: '', problem: 'This prompt was deleted somewhere else. Save it if you want to keep it.' }); return; }
    if (dirty(d)) return;
    Object.assign(d, { title: now.title, body: now.body, key: now.key ?? null, folder: folderOf(d.id).id, business: now.business !== false });
    d.saved = shape(d);
  }
  async function use(p) {
    const d = desks.get(p.id);
    if (d && unfinished(d)) return openDesk(p);
    if (PLVars.list(p.body).some((v) => !PLData.fromVoice(v) || !PLData.valueFrom(v, voiceNow()))) return openDesk(p);
    const voice = voiceNow(), pieces = PLData.assemble(p, valuesOf(p.body, {}), voice);
    close(); wasUsed(p.id, pieces.some((x) => x.business) && voice.id);
    if (await send(PLData.finished(pieces)) && pieces.some((x) => x.business)) toast(`Added, with your profile ${voice.name}.`);
  }
  function wasUsed(id, voice) { const at = Date.now(); if (id) used = { ...used, [id]: at }; if (voice) voiceUsed = { ...voiceUsed, [voice]: at }; if (id || voice) write({ used, voiceUsed }); }

  const valueOf = (v, values) => values[v.key] ?? PLData.valueFrom(v, voiceNow()) ?? v.start;
  const valuesOf = (body, values) => Object.fromEntries(PLVars.list(body).map((v) => [v.key, PLData.fromVoice(v) ? PLData.valueFrom(v, voiceNow()) ?? values[v.key] ?? v.start : v.options && !v.options.includes(values[v.key]) ? v.start : valueOf(v, values)]));
  // The blanks the person fills in. Details the profile already gives aren't asked for again.
  const blanksOf = (d) => PLVars.list(d.body).filter((v) => (v.key !== 'voice' || v.options) && !(PLData.fromVoice(v) && PLData.valueFrom(v, voiceNow())));
  const emptyOf = (d) => { const all = valuesOf(d.body, d.values); return blanksOf(d).filter((v) => !String(all[v.key] ?? '').trim()); };

  function drawDesk() {
    const d = desk, blank = !d.body.trim() && !d.talk.length, back = btn('', () => toHome(), 'quiet icon', { 'aria-label': 'Back to your prompts', title: 'Back (Esc)' });
    back.append(icon('back'));
    const more = btn('', () => deskMenu(more), 'quiet icon', { 'aria-label': 'More', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Shortcut, earlier versions, delete' });
    more.append(icon('dots'));
    const name = h('input', { id: 'pl-title', className: 'name', value: d.title, placeholder: d.body.trim() ? titleOf(d) : 'New prompt', 'aria-label': 'Title', on: { input: () => { d.title = name.value; drawFoot(); } } });
    const place = h('select', { 'aria-label': 'Folder', title: 'Folder', on: { change: () => { d.folder = place.value; drawFoot(); } } }, lib.folders.map((f) => h('option', { value: f.id, selected: f.id === d.folder }, f.name)), d.newFolder && h('option', { value: NEW_FOLDER, selected: d.folder === NEW_FOLDER }, `${d.newFolder} (new)`));
    const tabB = (id, label, extra) => { const b = btn('', () => { d.tab = id; render(); }, '', { role: 'tab', id: `pl-tab-${id}`, 'aria-selected': String(d.tab === id) }); b.append(label, extra || ''); return b; };
    return [h('div', { className: 'top' }, back, name, place, chip(), more),
      h('div', { className: 'desk area' },
        h('section', { className: 'left', 'aria-label': d.tab === 'fill' ? 'Fill in' : 'Change with Claude' },
          !blank && h('div', { className: 'tabs', role: 'tablist' }, tabB('fill', 'Fill in'), tabB('chat', 'Change with Claude', d.run && d.tab !== 'chat' && h('span', { className: 'dot' }))),
          d.tab === 'fill' && !blank ? drawFill(d) : drawTalk(d, blank)),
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
      d.id && item('Make a copy', () => { const c = newDesk(d.body); Object.assign(c, { title: `${titleOf(d)} copy`, folder: d.folder, business: d.business, doc: 'read' }); render(); }),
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
      fields.length ? fields : d.doc === 'edit' ? [h('h3', {}, 'Does anything change each time?'), h('p', {}, 'Select those words in the text, such as a name or a price, and press Make a blank. You fill them in here whenever you use the prompt.')] : h('p', {}, 'Nothing to fill in. This prompt is ready to use.'),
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
    const include = h('input', { type: 'checkbox', id: 'pl-include', checked: d.business, on: { change: (e) => { d.business = e.target.checked; paint(); const uses = d.tab === 'chat' && d.body.trim() && root.querySelector('.uses'); if (uses) uses.textContent = usesDesk(d, 'this prompt', 'this chat', 'your folder names'); root.getElementById('pl-include')?.focus(); } } });
    const head = [h('div', { className: 'dochead' }, h('h3', {}, editing ? (d.body.trim() ? 'The text' : 'Or paste a prompt you already have') : 'What goes into the chat'), d.body.trim() ? swap : btn("Use what's in Claude's message box", fromBox, 'small')),
      (d.before != null || d.undo.length > 0 || d.redo.length > 0) && !editing && !d.run && h('div', { className: `changed${d.before == null ? ' calm' : ''}`, role: 'status' }, h('b', {}, d.before == null ? (d.undo.length ? 'Changed with Claude earlier' : 'You undid the changes') : d.cuts ? 'What was added and removed' : freshLines(d) ? 'Claude changed the highlighted lines' : 'Claude took something out'), d.before != null && btn(d.cuts ? 'Show the result' : 'Show what was removed', () => { d.cuts = !d.cuts; d.look = true; paint(); }, 'small'), d.undo.length > 0 && btn('Undo', () => undo(), 'small'), d.redo.length > 0 && btn('Redo', () => undo(true), 'small')),
      d.problem && h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, d.problem)),
      !editing && (!places || !voice) && (voice ? h('label', { className: 'include' }, include, h('span', {}, 'Include ', h('b', {}, voice.name), h('span', { className: 'sub' }, d.business ? ' in this prompt' : ' is left out of this prompt'))) : h('p', { className: 'nobiz sub' }, voices.length ? btn('Pick a profile', voiceMenu, 'link') : btn('Make a profile', () => startVoice(), 'link'), ' and Claude will do this your way.'))];
    if (editing) {
      const body = h('textarea', { id: 'pl-body', className: 'write', value: d.body, 'aria-label': 'Prompt text', placeholder: 'Paste or write it here.\n\nYou can turn the parts that change into blanks afterwards.', on: { input: () => { const was = !d.body.trim(); d.body = body.value; d.before = null; d.warned = null; if (d.naming) { d.naming = null; delete root.querySelector('.blankbar').dataset.sig; } if (was !== !d.body.trim()) { if (d.body.trim() && !d.talk.length) d.tab = 'fill'; keepPlace(render); } else { redrawForm(); drawFoot(); drawBlankbar(d); root.getElementById('pl-title').placeholder = d.body.trim() ? titleOf(d) : 'New prompt'; } }, select: () => drawBlankbar(d), keyup: () => drawBlankbar(d), mouseup: () => setTimeout(() => drawBlankbar(d)) } });
      side.replaceChildren(...[...head, d.body.trim() && h('div', { className: 'blankbar' }), body].flat().filter(Boolean));
      d.naming = null; drawBlankbar(d);
      return;
    }
    const values = valuesOf(d.body, d.values), doc = h('div', { className: 'doc', tabIndex: 0, 'aria-label': 'What goes into the chat' });
    const mark = (p) => { const m = h('mark', { className: `${p.blank ? 'blank' : d.values[p.key] == null && !PLData.fromVoice({ key: p.key }) ? 'start' : ''}${p.key === now ? ' now' : ''}`, title: `Change ${p.name}`, on: { click: () => { if (d.tab !== 'fill') { d.tab = 'fill'; render(); } const f = fieldFor(p.key); f?.focus(); f?.select?.(); } } }, p.text || p.name); return m; };
    const biz = () => h('details', { open: !!showBiz }, h('summary', {}, `Your profile: ${voice.name}`), h('div', { className: 'paper' }, PLPage.draw(voice.page)));
    const put = (pieces) => pieces.map((p) => (p.business ? biz(p) : p.lead ? h('p', { className: 'sub lead' }, p.text.trim()) : p.key ? (p.drop ? '' : mark(p)) : p.text));
    if (d.before != null && d.cuts) doc.append(...PLData.changes(named(d.before), named(d.body)).map((p) => (p.kind === 'same' ? p.text : h(p.kind === 'new' ? 'ins' : 'del', {}, p.text))));
    else if (d.before != null) {
      const old = new Set(d.before.split('\n').map((x) => x.trim())), lead = PLData.assemble({ body: '', business: places ? false : d.business }, {}, voice);
      doc.append(...put(lead), ...d.body.split('\n').flatMap((line, i) => { const parts = put(PLData.assemble({ body: line, business: false }, values, voice)); return [i ? '\n' : '', ...(line.trim() && !old.has(line.trim()) ? [h('ins', {}, parts)] : parts)]; }));
    } else doc.append(...put(PLData.assemble(d, values, voice)));
    side.replaceChildren(...head.filter(Boolean), doc);
    doc.scrollTop = keep;
    if (d.look) { d.look = false; const at = doc.querySelector('ins,del'); if (at) doc.scrollTop = at.offsetTop - doc.offsetTop - doc.clientHeight / 4; }
    const at = now && doc.querySelector('.now');
    if (at && (at.offsetTop - doc.offsetTop < doc.scrollTop || at.offsetTop - doc.offsetTop > doc.scrollTop + doc.clientHeight - 30)) doc.scrollTop = at.offsetTop - doc.offsetTop - doc.clientHeight / 3;
  }
  // The text with each blank shown by its name, for the places where nothing can be typed.
  const labels = (text) => { const by = new Map(PLVars.list(text).map((v) => [v.key, v])); return (p) => { const v = by.get(p.key); return `${p.name}${v?.options ? `: ${v.options.join(', ')}` : v?.start ? `, starts as ${v.start}` : ''}`; }; };
  const named = (text) => { const label = labels(text); return PLVars.pieces(text).map((p) => p.text ?? `[${label(p)}]`).join(''); };
  const reading = (text) => { const label = labels(text); return PLVars.pieces(text.replace(/\{\{?[^{}]*$/, '')).map((p) => p.text ?? h('mark', { className: 'blank' }, label(p))); };
  const freshLines = (d) => { const old = new Set(d.before.split('\n').map((x) => x.trim())); return d.body.split('\n').some((x) => x.trim() && !old.has(x.trim())); };
  function redrawForm() { const f = desk.body.trim() && root.querySelector('.left .form'); if (f) { const top = f.scrollTop, next = drawFill(desk); f.replaceWith(next); next.scrollTop = top; } }
  // Reads Claude's message box, only when this button is pressed.
  function fromBox() {
    const box = [...document.querySelectorAll('[contenteditable="true"], textarea')].filter((el) => el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]')).sort((a, b) => b.textContent.length - a.textContent.length)[0];
    let text = (box?.value ?? [...(box?.children ?? [])].map((p) => p.innerText.replace(/\n$/, '')).join('\n')).trim();
    text = withoutProfile(text);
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
      btn('Make a blank', () => nameBlank(d), 'small', { title: 'Select the words that change each time, then press this', on: { mousedown: (e) => e.preventDefault(), click: () => nameBlank(d) } }),
      found.length > 0 && btn(`Turn ${listed(found, 2)} into ${found.length === 1 ? 'a blank' : 'blanks'}`, () => { typeIn(body, 0, body.value.length, loose(body.value).map((part, i) => (i % 2 ? part : part.replace(BRACKETS, (m, a, b) => `{{${cleanName(a ?? b).replace(/^./u, (c) => c.toUpperCase())}}}`))).join('')); if (d.tab !== 'fill') { d.tab = 'fill'; keepPlace(render); } }, 'small'),
      h('span', { className: 'sub' }, picked.trim() ? 'The selected words become the blank.' : 'Select words to turn into a blank, or add an empty one where the cursor is.'),
    ].filter(Boolean));
  }
  function nameBlank(d) {
    const body = root.getElementById('pl-body'), bar = root.querySelector('.blankbar'), text = body.value;
    let from = body.selectionStart, to = body.selectionEnd;
    while (from < to && /\s/.test(text[from])) from++; while (to > from && /\s/.test(text[to - 1])) to--;      // spaces around the words stay
    if (insideCode(text, from, to)) return toast('Those words are already in a blank.');
    const words = text.slice(from, to), whole = new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'), edge = /^[\p{L}\p{N}]{2}$/u, cut = !words || edge.test((text[from - 1] ?? ' ') + words[0]) || edge.test(words.at(-1) + (text[to] ?? ' '));
    const times = words.length > 1 && !cut ? loose(text).filter((_, i) => !(i % 2)).join('\n').match(whole)?.length ?? 1 : 1;      // whole words only
    if (words.length > 300) return toast('Select fewer words for a blank. A name, a place or a short phrase works best.');
    d.naming = true;
    const plain = words && !words.includes('\n') && !/[{}|]/.test(words), many = h('input', { type: 'checkbox', checked: true });
    const name = h('input', { id: 'pl-blank-name', value: '', placeholder: 'Customer name', on: { keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } } } });
    const choices = h('input', { id: 'pl-blank-choices', value: '', placeholder: 'short, medium, long' });
    const stop = () => { d.naming = null; delete bar.dataset.sig; body.focus(); body.setSelectionRange(from, to); drawBlankbar(d); };
    const done = () => {
      const label = cleanName(name.value), list = choices.value.split(/,(?!\d{3}(?!\d))/).map((x) => x.replace(/[{}|]/g, '').trim()).filter(Boolean);
      const code = list.length > 1 ? `{{${label}: ${list.join(' | ')}}}` : `{{${label}}}`;
      if (!label || !PLVars.list(code).length) { name.classList.add('miss'); name.focus(); return toast('Give the blank a short name, such as City or Customer name.'); }
      const { key } = PLVars.list(code)[0], twin = PLVars.list(text).find((v) => v.key === key);
      if (key === 'voice' || (twin && (list.length > 1 || (plain && (d.values[key] ?? twin.start ?? '') !== words && (d.values[key] || twin.start || twin.options))))) { name.classList.add('miss'); name.focus(); return toast(`"${label}" is already used for something else here. Give this blank another name.`); }
      if (plain && list.length < 2) d.values[key] = words;      // today's answer, never the next customer's
      d.naming = null; delete bar.dataset.sig;
      if (times > 1 && many.checked) {
        let first = true;
        const swap = (part) => part.split(whole).reduce((out, x, i) => (i ? `${out}${first ? ((first = false), code) : `{{${label}}}`}${x}` : x), '');
        typeIn(body, 0, text.length, text.split(/(\{\{[^{}]*\}\})/).map((part, i) => (i % 2 ? part : swap(part))).join(''));
      } else typeIn(body, from, to, code);
      if (d.tab !== 'fill') { d.tab = 'fill'; keepPlace(render); } root.getElementById('pl-body')?.focus();
    };
    const add = btn('Make the blank', done, 'make');
    bar.replaceChildren(...[h('label', {}, 'Name of the blank', name), h('label', {}, 'Choices ', h('small', {}, 'if any'), choices), times > 1 && h('label', { className: 'all' }, many, `Use it in all ${times} places that say "${words.slice(0, 30)}"`), h('div', { className: 'acts' }, add, btn('Cancel', stop, 'quiet'))].filter(Boolean));
    name.focus();
  }

  // The line at the bottom: one main button, always the next step.
  function drawFoot() {
    const d = desk, foot = root.querySelector('.foot');
    if (!foot || view !== 'desk') return;
    const has = !!d.body.trim(), changed = dirty(d), voice = voiceNow(), named = voices.length > 1 && voice && (PLData.addsBusiness(d) || PLData.usesVoice(d.body)) ? ` for ${voice.name}` : '';
    const toFill = d.tab === 'chat' && has && emptyOf(d).length > 0;
    const put = btn(toFill ? 'Fill in the blanks' : d.warned ? 'Put it in anyway' : `${changed ? 'Save and put' : 'Put'} in chat${named}`, () => (toFill ? toBlanks() : putIn()), 'main', { disabled: !has || (d.run && d.tab === 'chat'), title: `${MOD}+Enter` });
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
      // Only names of real businesses count. A profile called "Emails" would otherwise stop half of all prompts.
      const firm = (v) => PLData.lineOf(v.page, 'Business name'), mine = voice && firm(voice).toLowerCase(), typed = mine && blanksOf(d).map((v) => d.values[v.key] ?? '').join('\n').toLowerCase().replaceAll(mine, ''), other = typed && voices.map(firm).filter((n) => n.length > 3 && n.toLowerCase() !== mine && typed.includes(n.toLowerCase())).sort((a, b) => b.length - a.length)[0];
      d.warned = [other && `This is for ${voice.name}, but you typed "${other}"`, empty.length && `Still empty: ${listed(empty.map((v) => v.name), 3)}`, !voice && PLData.needsVoice(d.body) && !d.values.voice && 'This prompt uses a profile, and none is picked'].filter(Boolean).join('. ') || null;
      if (d.warned) { d.warnedAt = performance.now(); d.checked = true; d.tab = 'fill'; render(); const f = empty[0] && fieldFor(empty[0].key); (f ?? root.querySelector('.foot .main'))?.focus(); return; }
    }
    if (dirty(d)) { if (!await saveDesk(d, false)) return; if (view !== 'desk' || desk !== d) return; }
    const text = PLData.finished(PLData.assemble(d, valuesOf(d.body, d.values), voice));
    close(by); wasUsed(d.id, voice && text.includes(PLData.voiceText(voice)) && voice.id);
    if (await send(text)) { if (Object.values(d.values).some(Boolean)) d.last = d.values; if (view !== 'desk' || desk !== d) { d.values = Object.create(null); d.back = false; } d.before = null; }
  }

  // The same text putIn() sends, for pasting anywhere. Nothing is saved or cleared.
  async function copyIt() {
    const d = desk;
    try {
      await navigator.clipboard.writeText(PLData.finished(PLData.assemble(d, valuesOf(d.body, d.values), voiceNow())).replace(/\r\n?/g, '\n'));
      toast('Copied', null, 2000);
    } catch { toast("The prompt couldn't be copied. Select the text by hand and copy it.", { label: 'OK', run() {} }); }
  }

  // The prompt may have been changed or deleted in another tab since it was opened here.
  // Parts not touched here take the newer value. Text changed in both places is asked about.
  async function meetNewer(d) {
    const now = d.id && promptOf(d.id);
    if (!now || !d.saved) return true;
    const [title, body, key, folder, business] = JSON.parse(d.saved);
    if (now.body !== body && now.body !== d.body && d.body !== body && !await ask({ title: 'Replace the newer text?', more: 'This prompt was changed after you opened it here. Saving puts your text in its place. The newer text will be kept in Earlier versions.', yes: 'Save mine', no: 'Keep editing' })) return false;
    if (d.body === body) d.body = now.body;
    if (d.title === title) d.title = now.title;
    if (d.key === key) d.key = now.key ?? null;
    if (d.folder === folder) d.folder = folderOf(d.id)?.id ?? folder;
    if (d.business === business) d.business = now.business !== false;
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
    const saved = { id: d.id ?? d.gone ?? d.at, title: titleOf(d), body: d.body, key: d.key, ...(!d.business && { business: false }) }, now = promptOf(d.id), more = {};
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
  // Leaves a screen. Nothing needs a question, because unfinished prompts and profiles are kept.
  function leave(then = toHome) { leaveVoice(); then(); }

  // ---------- changing a prompt by talking to Claude ----------
  // The page never sees the API key. It opens a connection to the background script, which does the asking.
  const AI_MAX = 60000;
  const tooLong = (text) => `That's ${text.length.toLocaleString()} characters. Claude can take up to ${AI_MAX.toLocaleString()} here.`;
  const doingText = (x) => { const n = Math.floor((Date.now() - x.since) / 1000); return `${x.reading === 'search' ? 'Claude is searching the web' : x.reading ? 'Claude is reading a web page' : x.doing ? x.doing : x.text ? 'Claude is writing' : 'Claude is thinking'}${n > 2 ? `, ${n} seconds so far` : ''}`; };
  const showDoing = (x) => { const d = root.querySelector('.doing'); if (d) d.textContent = doingText(x); };
  const IDEAS = [['Make it better', 'improve'], ['Make it shorter'], ['Add blanks for what changes each time'], ['Make it easier to follow']];
  const STARTS = ['A reply to a bad review', 'A follow-up after a sales call', 'A job post that attracts the right people'];
  function drawTalk(d, blank) {
    const needKey = aiReady && !aiReady.ready, input = h('textarea', { id: 'pl-say', rows: blank ? 4 : 1, value: d.input, 'aria-label': 'Your message to Claude', placeholder: blank ? 'For example: an email to a lead who went quiet. It changes with their name, the job and the price.' : 'What should change?', on: { input: () => { d.input = input.value; const i = root.querySelector('.ideas'); if (i) i.hidden = !!d.input.trim(); } } });
    const idea = ([text, mode]) => btn(text, () => { if (blank) { d.input = text; render(); return; } d.input = text; say(d, mode); }, 'small', { disabled: !!d.run || needKey });
    const ideas = !d.run && !d.asked && h('div', { className: 'ideas', hidden: !!d.input.trim() }, blank ? [h('span', { className: 'sub' }, 'Or start from one of these:'), ...STARTS.map((x) => idea([x]))] : IDEAS.slice(0, d.talk.length > 2 ? 2 : 4).map(idea));
    const go = btn('', () => say(d), blank ? 'main' : '', { disabled: !!d.run || needKey }); go.append(blank ? 'Write it for me' : 'Send');
    if (blank) {
      input.className = 'big';
      return h('div', { className: 'form' }, h('div', {}, h('h2', {}, 'Tell Claude what you need'), h('p', { className: 'sub' }, 'Claude writes the prompt and adds the blanks. Then you check it, fill it in and use it.')), trouble(d.error), !needKey && [input, h('div', {}, go), ideas], h('p', { className: 'sub uses' }, usesDesk(d, 'what you type', 'your folder names')));
    }
    const log = h('div', { className: 'log', role: 'tabpanel' },
      !d.talk.length && h('p', { className: 'sub' }, 'Say what should be different, in your own words. You see the change straight away, and nothing is saved until you say so.'),
      d.talk.map((t) => h('div', { className: `turn ${t.from}` }, t.text)),
      d.run && [h('div', { className: 'turn claude live', hidden: !d.text || d.writing }, d.text), h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(d)), btn('Stop', () => stop(d), 'small')), h('p', { className: 'sub' }, "You can carry on with something else. It'll be waiting here.")],
      trouble(d.error), ideas,
      h('p', { className: 'sub uses' }, usesDesk(d, 'this prompt', 'this chat', 'your folder names')));
    setTimeout(() => toEnd(), 0);
    return [log, h('div', { className: 'say' }, input, go)];
  }
  const usesText = (what, more) => (aiReady && !aiReady.ready ? '' : `Sends ${what} to Claude, using your API key${aiReady?.model ? ` and ${aiReady.model}` : ''}. ${more}`);
  const NOT_PROFILE = "Your profile isn't sent.";
  // Claude knows the profile while it works on a prompt, unless the profile is left out of that prompt.
  const aboutFor = (d) => (voiceNow() && d.business ? PLData.aboutProfile(voiceNow()) : null);
  const usesDesk = (d, ...what) => { const about = aboutFor(d), all = about ? [...what, `your profile ${voiceNow().name}`] : what; return usesText(`${all.slice(0, -1).join(', ')} and ${all.at(-1)}`, about ? '' : NOT_PROFILE); };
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
  const sentTalk = (c) => c.talk.map((t) => ({ from: { claude: 'you', note: 'app' }[t.from] ?? 'person', text: t.sent ?? t.text }));

  function say(d, mode = null) {
    const text = withoutProfile(d.input), making = !d.body.trim();
    if (!text || d.run || performance.now() - d.filledAt < 600) return;      // the second half of a double press
    const seen = () => view === 'desk' && desk === d, wrong = (message) => { d.error = { message }; if (seen()) keepPlace(render); };
    if (text.length > (making ? AI_MAX : 4000)) return wrong(making ? tooLong(text) : 'That message is too long. Keep it under 4,000 characters.');
    if (d.body.length > AI_MAX) return wrong(tooLong(d.body));
    if (!agreedFirst(() => say(d, mode))) return;
    mode ??= d.retry?.text === text ? d.retry.mode : null;
    d.body = /<(business|profile)>/.test(d.body) ? withoutProfile(d.body) : d.body;      // never sent, as the screen says
    const asked = d.asked, was = { title: d.title, body: d.body };
    d.talk.push({ from: 'person', text });
    Object.assign(d, { input: '', error: null, text: '', since: Date.now(), asked: null, tab: 'chat' });
    const folders = lib.folders.map((f) => f.name);
    const job = making ? { mode: 'create', kind: 'auto', text: [...d.talk].filter((t) => t.from === 'person').map((t) => t.text).join('\n\n'), folders }
      : asked ? { mode: 'improve', kind: 'auto', text: d.body, wish: asked.wish, folders, mayAsk: false, answers: [{ question: asked.questions.join(' ').slice(0, 500), answer: text }] }
        : mode === 'improve' ? { mode: 'improve', kind: 'auto', text: d.body, wish: '', folders, mayAsk: true }
          : { mode: 'chat', title: d.title, text: d.body, talk: sentTalk(d) };
    const about = aboutFor(d);
    if (about) job.business = about;
    d.writing = job.mode !== 'chat';
    // A message that got no answer goes back in the box.
    const giveBack = () => { const at = d.talk.findLastIndex((t) => t.from === 'person'); const [t] = d.talk.splice(at, 1); d.input = d.input.trim() ? `${t.text}\n${d.input}` : t.text; d.asked = asked; d.retry = { text: t.text, mode }; };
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
      again: () => say(d, mode),
      failed(error) { d.run = null; d.error = error; giveBack(); if (error) over("Claude couldn't finish your prompt."); else if (seen()) keepPlace(render); },
      done(a) {
        d.run = null;
        if (a.questions) { d.asked = { questions: a.questions, wish: '' }; d.talk.push({ from: 'claude', text: `${a.questions.length === 1 ? 'One question first' : 'Some questions first'}. Answer what you can, and I'll choose the rest.\n\n${a.questions.map((q) => `\u2022 ${q}`).join('\n')}` }); return over('Claude has a question about your prompt.'); }
        const body = a.prompt ?? was.body, changed = body !== was.body, lost = making ? [] : PLData.lostCodes(was.body, body);
        if (d.body !== was.body && changed) d.talk.push({ from: 'note', text: 'You edited the text while Claude was working. Undo brings your text back.' });
        if (changed || (a.title && a.title !== was.title)) { if (d.body.trim()) d.undo.push({ title: d.title, body: d.body }); d.redo = []; }
        if (changed) { d.before = making ? null : d.body; d.body = body; d.doc = 'read'; d.cuts = false; d.warned = null; d.look = true; }
        if (making) {
          d.title ||= a.title; d.business = a.business;
          const match = lib.folders.find((f) => f.name.toLowerCase() === (a.folder ?? '').toLowerCase());
          if (match) d.folder = match.id; else if (a.folder) { d.newFolder = a.folder; d.folder = NEW_FOLDER; }
        } else if (job.mode === 'chat' && a.title) d.title = a.title;
        const names = making ? blanksOf(d).map((v) => v.name) : [];
        d.talk.push({ from: 'claude', text: [making ? `Here it is${names.length ? `, with blanks for ${listed(names, 6)}` : ''}.` : null, a.reply || a.note || (making ? null : 'Done.')].filter(Boolean).join(' ') });
        if (lost.length) d.talk.push({ from: 'note', text: `These blanks were removed or changed: ${lost.map((x) => x.replace(/^\\?\{\{|\}\}$/g, '').split(/[:=]/)[0].trim()).join(', ')}` });
        over('Your prompt is ready.');
      },
    });
    if (seen()) render();
  }
  function liveDoc() { const side = root.querySelector('.right'), doc = h('div', { className: 'doc', tabIndex: 0, 'aria-label': 'The prompt so far' }); side?.replaceChildren(h('div', { className: 'dochead' }, h('h3', {}, 'Claude is writing this')), doc); return doc; }
  function stop(d) {
    if (!d.run?.stop()) return;
    d.run = null; d.stop();
    render();
    toast('Stopped. Your message is back in the box.');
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
    Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'ai-ready' })).then((got) => {
      if (!got?.ok) return;
      const same = aiReady?.ready === got.ready && aiReady?.model === got.model, quiet = !aiReady && got.ready;
      aiReady = got;
      if (same) return;
      for (const x of [...desks.values(), ...edits.values(), talk]) if (got.ready && x?.error?.code === 'no-key') x.error = null;
      if (quiet) { const el = root.querySelector('.uses'); if (el && !desk?.run && !talk?.run && !voiceEdit?.run) keepPlace(render); return; }
      if (view === 'desk' && !desk.run && !desk.body.trim()) { render(); return; }      // the box for asking Claude has just appeared
      if (view === 'desk' ? !desk.run : view === 'organize' ? !talk.run : view === 'profile' && !voiceEdit.run) keepPlace(render);
    }, () => {});
  }
  // What went wrong, or that a key is needed, with the way to fix it.
  function trouble(error) {
    const needKey = aiReady && !aiReady.ready, fix = needKey || ['no-key', 'bad-key', 'no-credit', 'workspace', 'not-allowed', 'no-model', 'limit', 'blocked'].includes(error?.code);
    if (error) return h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, error.code && h('b', {}, "Claude couldn't do this. "), error.message, error.ref && h('small', {}, `Reference for Claude support: ${error.ref}`)), fix && btn('Open Settings', openSettings, needKey ? 'main' : ''));
    return needKey && h('div', { className: 'notice' }, h('p', {}, h('b', {}, 'This part needs your own Claude API key. '), 'Add one in Settings, then come back to this tab. Everything else works without it.'), btn('Open Settings', openSettings, 'main'));
  }
  const OLD = 'To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Copy what you typed here first, then refresh this page.';
  // Nothing goes to Claude until the person has seen what gets sent and said yes, once. The background script checks this too.
  function agreedFirst(again) {
    if (!aiReady?.ready || aiReady.agreed) return true;
    if (aiReady.agreed === undefined) { toast(OLD); return false; }      // the old background script is still running
    ask({ title: 'Before you use Claude', look: 'main', yes: 'I agree, send it', no: 'Not now', more: "When you ask Claude for something, this is sent to Anthropic, the company that makes Claude, using your API key:\n\n\u2022 What you type, paste or answer\n\u2022 The prompt you're working on, and your folder names\n\u2022 The whole profile you picked, including names and examples on it. It stays out when you untick it on a prompt\n\u2022 When you make, change or try a profile, everything on its page and in that conversation. If you give a web address, Claude may open pages on that site\n\u2022 When you ask Claude there to look something up, it also searches the web and opens pages it finds. Anthropic does that, and charges your API key for each search\n\u2022 When you organize with Claude, the title, length, names of the blanks and first 400 characters of each prompt\n\nClaude uses it to answer you. Digital Beacon never sees it. Any private details in it, such as a customer's, are sent too.\n\nYou're asked again only if this list changes. Removing your key in Settings takes back your OK." }).then(async (ok) => {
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
    const run = { since: Date.now() };
    let port, open = true;
    try { port = chrome.runtime.connect({ name: 'ai' }); } catch { setTimeout(() => on.failed({ message: 'The extension was updated. Copy anything you typed, then refresh this page and try again.' })); return null; }
    run.stop = () => { if (!open) return false; open = false; clearInterval(run.clock); try { port.disconnect(); } catch { /* already closed */ } return true; };
    run.clock = setInterval(() => on.tick?.(), 1000);
    const failed = (error) => { if (error.code === 'ask-first') { aiReady = { ...aiReady, ready: true, agreed: false }; if (run.stop()) { on.failed(null); agreedFirst(on.again); } return; } if (run.stop()) on.failed(error); };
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
    return run;
  }

  // ---------- profiles ----------
  // What is in `c`: the profile (name, page, folder, key) as it stands now, `before` as it was saved, and everything said while making it.
  // `step` is the screen it is on: page | try. `chat` has turns from person, claude and note. `sent` is what Claude is told when that is more than `text`.
  // `from` is where Back goes.
  const shapeOf = (c) => JSON.stringify([c.name, c.page, c.folder, c.key]);
  function makeVoice(v) {
    const c = { at: v?.id ?? uid(), id: v?.id ?? null, step: 'page', from: 'home', name: v?.name ?? '', page: v?.page ?? '', folder: v?.folder ?? null, key: v?.key ?? null,
      chat: [], input: '', undo: [], need: '', result: '', generic: null, off: '', learned: '', opened: [],
      run: null, text: '', doing: '', since: 0, error: null, offer: null, changedFrom: null, el: null, parked: false, left: Date.now() };
    c.before = shapeOf(c);
    return c;
  }
  const voiceDirty = (c) => c.before !== shapeOf(c);
  const halfDone = (c) => !!(c.run || voiceDirty(c) || c.input.trim() || c.need.trim() || c.chat.some((t) => t.open || (!c.id && t.from === 'person')));
  const finishedHere = new Set();      // saved or discarded in this tab, so a late message about the draft doesn't bring it back
  // A profile that was carried on, saved or discarded in another tab.
  function meetHalf(at, x) {
    const c = edits.get(at), k = halfKey(at);
    if (!lib || kept.get(k) === JSON.stringify(x) || finishedHere.has(at) || (c && (!kept.has(k) || c.run || (c === voiceEdit && view === 'profile')))) return;
    if (!c && typeof x?.page === 'string') wakeHalf(x);
    else if (c && x) { Object.assign(c, PLData.oneChat(x), { el: null, changedFrom: null }); kept.set(k, JSON.stringify(x)); }
    else if (c) { edits.delete(at); kept.delete(k); }
    if (root.querySelector('.rename')) return;
    if (view === 'profiles') { drawVoiceRail(); drawVoiceList(); } else if (view === 'home') { drawList(); drawChip(); }
  }
  function openHalf(c) {
    if (view !== 'profile') c.from = view === 'desk' ? 'desk' : view === 'profiles' ? 'profiles' : 'home';
    if (view === 'desk') desk.left = Date.now();
    Object.assign(c, { parked: false, away: false, left: Date.now() });
    edits.set(c.at, c); voiceEdit = c;
    view = 'profile';
    if (dialog.open) render(); else open('profile');
    checkReady();
  }
  const startVoice = () => openHalf(makeVoice(null));
  const editVoice = (v) => openHalf(edits.get(v.id) ?? makeVoice(v));
  function leaveVoice() { if (view === 'profile' && voiceEdit) { voiceEdit.left = Date.now(); if (!halfDone(voiceEdit)) edits.delete(voiceEdit.at); } }
  function backFromVoice() {
    const c = voiceEdit;
    leaveVoice(); c.parked = true; voiceEdit = null; capture = null;
    view = c.from === 'desk' && desk ? 'desk' : c.from === 'profiles' ? 'profiles' : 'home';
    render();
    if (edits.has(c.at) && view !== 'profiles') toast('Not saved yet. You can carry on with it under All profiles.');
  }
  // The draft is gone from here and from storage.
  function dropHalf(c) { c.run?.stop(); c.run = null; edits.delete(c.at); finishedHere.add(c.at); keepDrafts(); }
  const nameOf = (c) => c.name.trim() || firstWords(c.chat.find((t) => t.from === 'person')?.text ?? c.input) || 'New profile';
  async function discardHalf(c) {
    if (halfDone(c) && !await ask({ title: c.id ? `Discard your changes to "${nameOf(c)}"?` : `Discard "${nameOf(c)}"?`, more: c.id ? 'It goes back to how it was last saved.' : 'It was never saved, so it will be gone, with everything you told Claude about it.', yes: 'Discard', no: 'Keep it' })) return;
    dropHalf(c);
    if (c.id) finishedHere.delete(c.at);      // the saved one can be opened and changed again
    if (voiceEdit === c) { view = c.from === 'profiles' ? 'profiles' : c.from === 'desk' && desk ? 'desk' : 'home'; voiceEdit = null; }
    render();
  }

  // ---------- making one ----------
  const backBtn = (run, label) => { const b = btn('', run, 'quiet icon', { 'aria-label': label, title: `${label} (Esc)` }); b.append(icon('back')); return b; };
  function drawVoice() {
    const c = voiceEdit;
    return c.step === 'try' ? drawTry(c) : drawPage(c);
  }
  function voiceFocus() {
    const c = voiceEdit, at = c.step === 'try' ? 'pl-need' : aiReady?.ready && (c.chat.length || (!c.id && !c.page.trim())) ? 'pl-say' : c.page.trim() || !c.name ? 'pl-page' : 'pl-voice-name';
    const el = root.getElementById(at);
    (el ?? root.querySelector('.area button:not(:disabled), .foot .main'))?.focus({ preventScroll: true });
  }
  // One step back. From the page that is out.
  function voiceBack() {
    const c = voiceEdit;
    if (c.step === 'try') { c.step = 'page'; return render(); }
    backFromVoice();
  }
  // Every request about a profile goes through here. Leaving the screen doesn't stop it.
  function askAbout(c, job, doing, { again, done, failed }) {
    const seen = () => view === 'profile' && voiceEdit === c;
    if (c.run) return;
    if (!agreedFirst(() => { if (seen()) again(); })) return;
    Object.assign(c, { error: null, text: '', reading: null, since: Date.now(), doing });
    const over = (message) => { if (seen()) keepPlace(render); else if (edits.get(c.at) === c) { if (view === 'profiles') drawVoiceList(); toast(message, { label: 'Show it', run: () => edits.get(c.at) === c && leave(() => openHalf(c)) }, 60000); } };
    c.stop = () => { if (!c.run?.stop()) return; c.run = null; failed?.(); if (seen()) render(); toast('Stopped. Nothing you typed was lost.'); };
    c.run = askClaude({ learned: c.learned, opened: c.opened, ...job }, {
      tick() { if (seen()) showDoing(c); },
      step(x) { c.reading = x; if (seen()) showDoing(c); },
      text(t) {
        c.text = t;
        const live = seen() && root.querySelector('.live');
        if (!live) return;
        showDoing(c); live.hidden = !t;
        if (!live.classList.contains('paper')) live.textContent = t;
        else { const box = live.parentElement, low = box.scrollHeight - box.scrollTop - box.clientHeight < 40; live.replaceChildren(...PLPage.draw(t)); if (low) box.scrollTop = box.scrollHeight; }
      },
      again: () => { if (seen()) again(); },
      failed(error) { c.run = null; c.error = error; failed?.(); if (error) over("Claude couldn't finish with your profile."); else if (seen()) keepPlace(render); },
      done(a) {
        c.run = null;
        if (a.opened?.length) c.opened = [...new Set([...c.opened, ...a.opened])];
        if (a.learned) c.learned = [c.learned, a.learned].filter(Boolean).join('\n\n');
        const news = done(a);
        if (news) over(news); else if (seen()) keepPlace(render);
      },
    });
    if (seen()) keepPlace(render);
  }
  const working = (c, more) => c.run && [h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(c)), btn('Stop', () => c.stop(), 'small')), more && h('p', { className: 'sub' }, more)];

  // ---------- the page ----------
  const LONG_PAGE = 5000;      // it goes along with every prompt, so a very long one is worth a word
  const TOLD = 'What should Claude know that it couldn\u2019t guess?\n\nHow do you do it, and why that way?\n\nWhen do you do it differently?\n\nPaste something you made that you\u2019re proud of.';
  // The page is typed in directly. It is made once and then moved from drawing to drawing, so the cursor and the browser's own Undo stay.
  function editorOf(c) {
    if (c.el) return c.el;
    const plainOf = (x) => x.replace(/^\s*(\d+\.|-) /, ''), old = !c.changedFrom?.trim() ? null : new Set(PLPage.blocks(c.changedFrom).map((b) => plainOf(PLPage.write([b]))));
    const el = h('div', { id: 'pl-page', className: 'page paper', contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'The page', spellcheck: true, 'data-hint': TOLD, on: {
      focus: () => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* lines still work */ } },
      input: () => { c.page = PLPage.read(el); el.classList.toggle('blank', !el.textContent.trim()); if (c.changedFrom != null) { c.changedFrom = null; for (const x of el.querySelectorAll('.fresh')) x.classList.remove('fresh'); root.querySelector('.changed b')?.replaceChildren('Changed with Claude earlier'); root.querySelector('.changed')?.classList.add('calm'); } const long = root.querySelector('.longpage'); if (long) long.hidden = c.page.length <= LONG_PAGE; leads(c); },
    } }, PLPage.draw(c.page, old && ((x) => !old.has(plainOf(x)))));
    if (!c.page.trim()) { el.replaceChildren(h('p', {}, h('br'))); el.classList.add('blank'); }
    return (c.el = el);
  }
  // One button stands out: Send while there is no page yet, the one under a question with buttons, and otherwise Save.
  const choosing = (c) => !!(c.chat.at(-1)?.open || c.chat.at(-1)?.wants);
  const leading = (c) => !c.id && !c.page.trim() && !!aiReady?.ready && !choosing(c);
  const saving = (c) => !leading(c) && !choosing(c);
  function leads(c) { root.getElementById('pl-send')?.classList.toggle('main', leading(c)); root.getElementById('pl-save')?.classList.toggle('main', saving(c)); }
  // The buttons above the page. They leave the selection alone.
  function format(what) {
    const el = root.getElementById('pl-page');
    if (!el) return;
    if (root.activeElement !== el) el.focus();
    let at = root.getSelection?.()?.anchorNode;
    while (at && at !== el && !/^(H[1-6]|LI|P|DIV|BLOCKQUOTE|PRE)$/.test(at.tagName ?? '')) at = at.parentNode;
    if (what === 'head') document.execCommand('formatBlock', false, /^H/.test(at?.tagName ?? '') ? 'p' : 'h2');
    else document.execCommand(what === 'bold' ? 'bold' : 'insertUnorderedList');
  }
  // Pasted text is read as Markdown, so pasted headings and lists look like headings and lists.
  function pasteInto(text) {
    if (!/\n/.test(text.trim())) return document.execCommand('insertText', false, text);
    document.execCommand('insertHTML', false, h('div', {}, PLPage.draw(text)).innerHTML);
  }
  function setPage(c, page, name = '') {
    c.undo.push({ name: c.name, page: c.page });
    Object.assign(c, { changedFrom: c.page, page, name: name || c.name, el: null, look: true });
  }
  // What Claude sends back never lands on top of something typed in the meantime.
  function takePage(c, page, name, sent) { if (page === c.page) return; if (c.page !== sent) c.offer = { page, name }; else setPage(c, page, name); }
  function undoPage(c) {
    const step = !c.run && c.undo.pop(), was = { name: c.name, page: c.page };
    if (!step) return;
    Object.assign(c, step, { changedFrom: null, el: null });
    c.chat.push({ from: 'note', text: 'You undid that change.' });
    keepPlace(render);
    toast('Undone', { label: 'Put it back', run: () => { if (edits.get(c.at) !== c) return; c.undo.push({ name: c.name, page: c.page }); Object.assign(c, was, { changedFrom: null, el: null }); c.chat.push({ from: 'note', text: 'You put that change back.' }); if (view === 'profile' && voiceEdit === c) keepPlace(render); } });
  }
  function drawPage(c) {
    const needKey = aiReady && !aiReady.ready, name = h('input', { id: 'pl-voice-name', className: 'name', value: c.name, placeholder: 'Name', 'aria-label': 'Name', on: { input: () => { c.name = name.value; } } });
    const place = voiceFolders.length > 0 && h('select', { 'aria-label': 'Folder', title: 'Folder', on: { change: () => { c.folder = place.value || null; } } }, h('option', { value: '', selected: !c.folder }, 'No folder'), voiceFolders.map((f) => h('option', { value: f.id, selected: f.id === c.folder }, f.name)));
    const input = h('textarea', { id: 'pl-say', rows: 1, value: c.input, 'aria-label': 'Your message to Claude', placeholder: c.id ? 'What should change?' : c.chat.length ? 'Answer, or tell Claude what to do' : 'For example: everything about us is on riveraplumbing.com', on: { input: () => { c.input = input.value; const i = root.querySelector('.ideas'); if (i) i.hidden = !!c.input.trim(); } } });
    const fill = (label, text) => btn(label, () => { c.input = text; render(); const box = root.getElementById('pl-say'); box?.focus(); box?.setSelectionRange(text.length, text.length); }, 'small'), write = btn('Write it yourself', () => root.getElementById('pl-page')?.focus(), 'small');
    const last = c.chat.at(-1), say = (label, text) => btn(label, () => sayPage(c, text), 'small');
    const ideas = c.run || last?.open || last?.wants ? [] : !c.id && !c.chat.length && !c.page.trim() ? (needKey ? [write] : [fill('Read my website', 'Read my website: '), fill('Read a GitHub project', 'Read this GitHub project: '), fill('Look it up on the web', 'Look this up on the web: '), write])
      : needKey ? [] : [(last?.from === 'person' || last?.sent) && last.from !== 'claude' && btn('Carry on', () => sayPage(c, last), 'small'), last?.from === 'claude' && /[?\uff1f]\s*$/.test(last.text) && say('Skip this question', { from: 'note', text: 'You skipped this question.', sent: 'The person skipped this question.' }), c.page.trim() && say("What's missing?", "What's missing from this page?"), c.page.trim() && say('Make it shorter', 'Make the page shorter.')].filter(Boolean);
    const tool = (label, what, title) => btn(label, () => format(what), 'small', { title, on: { mousedown: (e) => e.preventDefault(), click: () => format(what) } });
    const log = h('div', { className: 'log', tabIndex: -1 },
      !c.chat.length && (c.id ? h('div', {}, h('h3', {}, 'Change it with Claude'), h('p', { className: 'sub' }, 'Say what to add, cut or correct. Claude can also read a website for it, or look something up when you ask. You can also click on the page and type.'))
        : h('div', {}, h('h2', {}, 'What do you want Claude to do your way?'), h('p', { className: 'sub' }, 'Your business, your emails, your videos, your code: anything. Say it in your own words, paste what you have, drop in a text file, or tell Claude where to find it. Claude does the reading, fills in the page, and asks about what it couldn\u2019t find.'))),
      c.chat.map((t) => drawTurn(c, t)),
      c.offer && h('div', { className: 'notice', role: 'alert' }, h('p', {}, h('b', {}, 'You changed the page while Claude was working. '), 'Your page is as you left it.'), btn("Use Claude's page", () => { const { page, name: n } = c.offer; c.offer = null; setPage(c, page, n); keepPlace(render); }), btn('Keep mine', () => { c.offer = null; c.chat.push({ from: 'note', text: "You kept your own page, without Claude's change." }); keepPlace(render); })),
      c.run && [h('div', { className: 'turn claude live', hidden: !c.text }, c.text), working(c)], trouble(c.error),
      ideas.length > 0 && h('div', { className: 'ideas', hidden: !!c.input.trim() }, ideas),
      h('p', { className: 'sub uses' }, usesText('the page and this chat', 'It opens pages on sites you name, and searches the web only when you ask.')));
    setTimeout(() => { const fresh = stay == null, card = last?.open && root.querySelector('.log .offer'); toEnd(); if (fresh && card && card.offsetHeight < card.parentElement.clientHeight) card.scrollIntoView({ block: 'nearest' }); }, 0);
    // The first thing Claude changed is brought into view.
    if (c.look) { c.look = false; setTimeout(() => { const at = c.el?.querySelector('.fresh'); if (at) c.el.scrollTop = at.offsetTop - c.el.clientHeight / 4; }, 0); }
    return [h('div', { className: 'top' }, backBtn(voiceBack, 'Back'), name, place),
      h('div', { className: `desk area paged${!c.id || c.chat.length ? ' chatty' : ''}` }, h('section', { className: 'left', 'aria-label': c.id ? 'Change it with Claude' : 'Make it with Claude' }, log, (!needKey || c.input) && h('div', { className: 'say' }, input, btn('Send', () => sayPage(c), leading(c) ? 'main' : '', { id: 'pl-send', disabled: !!c.run || needKey }))),
        h('section', { className: 'right', 'aria-label': 'The page' }, h('div', { className: 'dochead' }, h('h3', {}, 'The page'), tool('Heading', 'head', 'Make this line a heading, or ordinary again'), tool('Bold', 'bold', `Bold (${MOD}+B)`), tool('List', 'list', 'Make these lines a list, or ordinary again')),
          c.problem && h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, c.problem)),
          c.undo.length > 0 && h('div', { className: `changed${c.changedFrom == null ? ' calm' : ''}`, role: 'status' }, h('b', {}, c.changedFrom == null ? 'Changed with Claude earlier' : 'Claude changed the page. Check it, then save.'), btn('Undo', () => undoPage(c), 'small', { disabled: !!c.run })),
          editorOf(c),
          h('p', { className: 'sub longpage', hidden: c.page.length <= LONG_PAGE }, 'This page is long, and all of it goes along with every prompt. ', !needKey && btn('Ask Claude to shorten it', () => sayPage(c, 'Make the page shorter.'), 'link')),
          (voices.length > 1 || c.key) && h('p', { className: 'sub keyline' }, 'Switch to this profile with ', listenBtn('voice', c.key ? comboLabel(c.key) : 'a shortcut you choose', 'Shortcut for this profile', 'small', (combo) => { c.key = combo; keepPlace(render); }), c.key && [' ', btn('Remove', () => { c.key = null; keepPlace(render); }, 'link')]))),
      h('div', { className: 'foot' }, hint('Esc', 'Back', voiceBack),
        h('span', { className: 'push' }, c.id ? btn('Delete', () => deleteVoice(c), 'quiet bad') : btn('Discard', () => discardHalf(c), 'quiet'), btn('Try it', () => toTry(c)), btn('Save', () => saveVoice(c), saving(c) ? 'main' : '', { id: 'pl-save', title: `${MOD}+S` })))];
  }
  // One turn of the chat, with the pages Claude read for it and what it found on the web.
  const LONG_TURN = 700;
  const link = (url, label) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: url }, label);
  const shortUrl = (url) => { const x = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''); return x.length > 60 ? `${x.slice(0, 60)}\u2026` : x; };
  function drawTurn(c, t) {
    const last = t === c.chat.at(-1), long = t.from === 'person' && t.text.length > LONG_TURN && !t.all;
    return [t.text && h('div', { className: `turn ${t.from}` }, long ? [`${t.text.slice(0, LONG_TURN).trimEnd()}\u2026 `, btn('Show all', () => { t.all = true; stay = root.querySelector('.log').scrollTop; keepPlace(render); }, 'link')] : t.text),
      t.unsure && h('div', { className: 'turn note' }, t.unsure),
      t.read?.length > 0 && h('p', { className: 'sub read' }, 'Claude read ', t.read.map((url, i) => [i > 0 && ', ', link(url, shortUrl(url))])),
      t.found?.length > 0 && drawFound(c, t, last),
      t.wants && !c.run && h('div', { className: 'offer' }, h('p', {}, h('b', {}, 'Search the web for this? '), t.wants), h('div', { className: 'acts' }, btn('Search the web', () => lookUp(c, t), last ? 'main' : ''), btn("Don't search", () => { delete t.wants; c.chat.push({ from: 'note', text: 'Nothing was looked up.' }); keepPlace(render); })))];
  }
  // What a search gave, each with the page it came from. It goes on the page only after the person says it is right.
  function drawFound(c, t, last) {
    const from = (x) => h('span', { className: 'sub' }, 'From ', link(x.url, x.title || shortUrl(x.url)), x.title && ` (${shortUrl(x.url).split('/')[0]})`);
    if (!t.open) return h('ul', { className: 'found' }, t.found.map((x) => h('li', {}, x.fact, ' ', from(x))));
    const n = t.on.filter(Boolean).length, use = btn(n === 1 ? 'Use the one I ticked' : `Use the ${n} I ticked`, () => useFound(c, t), last ? 'main' : '', { disabled: !n || !!c.run });
    return h('div', { className: 'offer', role: 'group', 'aria-label': 'Found on the web' }, h('b', {}, 'Is this right, and is it about you? Nothing here is on your page yet.'),
      t.found.map((x, i) => h('div', {}, h('label', {}, h('input', { type: 'checkbox', id: `pl-f-${c.chat.indexOf(t)}-${i}`, checked: t.on[i], on: { change: (e) => { t.on[i] = e.target.checked; stay = root.querySelector('.log').scrollTop; keepPlace(render); } } }), h('span', {}, x.fact)), h('p', { className: 'why' }, from(x)))),
      h('div', { className: 'acts' }, use, btn('Use none', () => { t.open = false; c.chat.push({ from: 'note', text: 'You used none of it.', sent: 'The person checked what was found on the web and wants none of it on the page.' }); keepPlace(render); }, '', { disabled: !!c.run })));
  }
  function useFound(c, t) {
    const list = (yes) => t.found.filter((_, i) => t.on[i] === yes).map((x) => `- ${x.fact} (${x.url})`).join('\n'), n = t.on.filter(Boolean).length, no = list(false);
    sayPage(c, { from: 'note', text: n === t.found.length ? `You said ${n === 1 ? 'it is' : `all ${n} are`} right.` : `You said ${n} of ${t.found.length} ${n === 1 ? 'is' : 'are'} right.`, sent: `The person checked what was found on the web. They say this is right, so it may go on the page:\n${list(true)}${no ? `\n\nThey didn't confirm this, so never use it:\n${no}` : ''}` }, t);
  }
  // `ready` is a message from a button: words, a note with what Claude is told, or a turn that never got an answer because the tab was closed. What is being typed stays in the box then. `card` is the search result it is about.
  function sayPage(c, ready = null, card = null) {
    const text = (ready?.sent ?? ready?.text ?? ready ?? c.input).trim(), wrong = (message) => { c.error = { message }; keepPlace(render); };
    if (!text || c.run || (aiReady && !aiReady.ready)) return;
    if (text.length > AI_MAX) return wrong(tooLong(text));
    if (c.page.length > AI_MAX) return wrong(tooLong(c.page));
    const sent = c.page, name = c.name, mine = ready?.from ? ready : { from: 'person', text }, before = c.chat.filter((t) => t !== mine);
    askAbout(c, { mode: 'talk', name, page: sent, talk: sentTalk({ talk: [...before, mine] }) }, 'Claude is thinking', { again: () => sayPage(c, ready, card),
      // A message that got no answer goes back in the box.
      failed() { const at = c.chat.indexOf(mine); if (at >= 0) c.chat.splice(at, 1); if (card) card.open = true; if (ready == null || ready.from === 'person') c.input = c.input.trim() ? `${text}\n${c.input}` : text; },
      done(a) {
        const note = (text) => c.chat.push({ from: 'note', text }), turn = { from: 'claude', text: a.reply || (a.look ? '' : 'Done.'), read: a.opened, ...(a.look && { wants: a.look }) };
        if (a.missed.length) note(`Claude couldn't open ${a.missed.map(shortUrl).join(', ')}. If it's private or needs a sign-in, paste the text here instead.`);
        if (a.off) note('Opening web pages is switched off for your Claude organization, so nothing was read. Paste the text here instead.');
        c.chat.push(turn);
        const called = c.name === name ? a.name : '';      // a name typed in the meantime stays
        if (a.page) takePage(c, a.page, called, sent); else if (called) c.name = called;
        // Examples go to work as the person's own words, so one that Claude reworded has to be seen.
        if (a.unsure.length) turn.unsure = `Not word for word what you gave, so check: ${a.unsure.slice(0, 4).map((x) => `"${x.length > 90 ? `${x.slice(0, 90)}\u2026` : x}"`).join(', ')}`;
        if (a.look && a.lookNow) { setTimeout(() => lookUp(c, turn)); return null; }
        return 'Claude answered about your profile.';
      } });
    if (c.run) { c.chat = [...before, mine]; if (card) card.open = false; if (ready == null) c.input = ''; keepPlace(render); }
  }
  // Searches the web for what the person asked. Until it worked, the turn keeps its Search button, so it can be tried again.
  function lookUp(c, turn) {
    if (!turn.wants || c.run) return;
    askAbout(c, { mode: 'research', look: turn.wants, name: c.name, page: c.page, talk: sentTalk({ talk: c.chat }) }, 'Claude is looking it up', { again: () => lookUp(c, turn), done(a) {
      delete turn.wants;
      const some = a.found.length > 0, text = [a.reply, a.dropped > 0 && `${a.dropped === 1 ? 'One thing was' : `${a.dropped} things were`} left out, because the page it came from couldn't be confirmed.`].filter(Boolean).join('\n\n') || (some ? 'This is what Claude found.' : 'Claude found nothing.');
      c.chat.push({ from: 'claude', text, ...(some && { found: a.found, on: a.found.map(() => true), open: true, sent: `${text}\n\nFound on the web. The person hasn't said yet whether it is right:\n${a.found.map((x) => `- ${x.fact} (${x.url})`).join('\n')}` }) });
      return some ? 'Claude found something for your profile. Check it first.' : 'Claude looked it up for your profile.';
    } });
  }
  async function saveVoice(c) {
    c.name = c.name.trim();
    const other = voiceOf(c.id), twin = voices.find((v) => v.id !== c.id && v.name.toLowerCase() === c.name.toLowerCase());
    const wrong = !c.name ? 'Give it a name before saving.' : !c.page.trim() ? 'Write something on the page before saving.' : twin ? `You already have a profile called "${twin.name}". Use a different name so you can tell them apart.` : '';
    c.problem = wrong;
    if (wrong) { c.step = 'page'; render(); return root.getElementById(c.page.trim() ? 'pl-voice-name' : 'pl-page')?.focus(); }
    if (c.saving) return;
    c.saving = true;
    const free = () => { c.saving = false; };
    if ((c.run || c.input.trim()) && !await ask({ title: c.run ? 'Save before Claude is done?' : 'Save without sending your message?', look: 'main', more: c.run ? "Claude stops, and what it was working on isn't used." : 'You typed a message to Claude and never sent it. Saving closes this screen, and the message is gone.', yes: 'Save now', no: 'Go back' })) return free();
    // Only what was changed here is saved, so a change made in another tab isn't lost.
    const now = voiceOf(c.id), [name, page, folder, key] = JSON.parse(c.before), pick = (mine, was, theirs) => (now && mine === was ? theirs : mine);
    if (now && c.page !== page && now.page !== page && now.page !== c.page && !await ask({ title: 'Replace the newer page?', more: 'This profile was also changed in another tab. Saving puts your page in its place, and the other one is gone.', yes: 'Save mine', no: 'Keep editing' })) return free();
    const saved = { id: c.id ?? c.at, name: pick(c.name, name, now?.name), page: pick(c.page, page, now?.page), folder: pick(c.folder, folder, now?.folder), key: pick(c.key, key, now?.key) }, made = !c.id, was = [voices, voiceId, voiceUsed];
    if (!voiceFolders.some((f) => f.id === saved.folder)) saved.folder = null;
    voices = now ? voices.map((v) => (v.id === saved.id ? saved : v)) : [...voices, saved];
    if (made) { voiceId = saved.id; voiceUsed = { ...voiceUsed, [saved.id]: Date.now() }; }
    if (!await write({ voices, voiceId, voiceUsed })) { [voices, voiceId, voiceUsed] = was; return free(); }
    const { from } = c;
    dropHalf(c); finishedHere.delete(made ? null : c.at);
    if (view !== 'profile' || voiceEdit !== c) return;
    voiceEdit = null; capture = null; view = from === 'desk' && desk ? 'desk' : from === 'profiles' ? 'profiles' : 'home';
    if (view === 'profiles') selected = saved.id;
    render();
    toast(made ? (view === 'desk' ? `Saved. ${saved.name} goes into this prompt now.` : `Saved. ${saved.name} goes into your prompts from now on.`) : `Saved ${saved.name}`);
  }
  async function deleteVoice(c) {
    const { id } = c, name = voiceOf(id)?.name ?? c.name;
    if (!await ask({ title: `Delete "${name}"?`, more: 'The page goes, and your prompts stay. You can undo it for a few seconds afterwards.', yes: 'Delete' })) return;
    const was = [voices, voiceId], old = voiceOf(id);
    voices = voices.filter((v) => v.id !== id);
    if (voiceId === id) voiceId = voices.length === 1 ? voices[0].id : null;
    if (!await write({ voices, voiceId })) { [voices, voiceId] = was; return; }
    const mark = changes;
    dropHalf(c); finishedHere.delete(id);
    if (voiceEdit === c) { voiceEdit = null; view = c.from === 'profiles' ? 'profiles' : c.from === 'desk' && desk ? 'desk' : 'home'; }
    if (view !== 'closed') render();
    toast(`Deleted ${name}`, old && { label: 'Undo', run: async () => {
      if (changes !== mark) { voices = [...voices.filter((v) => v.id !== id), old]; } else [voices, voiceId] = was;
      await write({ voices, voiceId }); render();
    } });
  }

  // ---------- trying it out ----------
  function toTry(c) {
    c.problem = c.page.trim() ? '' : 'Write something on the page first, so there is something to try.';
    if (!c.problem) c.step = 'try';
    c.error = null;
    render();
  }
  // Exactly what a prompt would carry.
  const tryText = (c) => `${PLData.voiceText({ name: c.name.trim() || 'My way', page: c.page })}\n\n${PLData.LEAD}\n\n${c.need.trim()}`;
  function drawTry(c) {
    const needKey = aiReady && !aiReady.ready, need = h('textarea', { id: 'pl-need', className: 'big', value: c.need, 'aria-label': "Something you'd really use", placeholder: 'For example: a reply to the message I got this morning, with the message pasted in', on: { input: () => { c.need = need.value; } } });
    const off = h('textarea', { id: 'pl-off', rows: 2, value: c.off, on: { input: () => { c.off = off.value; } } });
    const checked = c.result && c.generic && !c.run;
    return [h('div', { className: 'top' }, backBtn(voiceBack, 'Back to the page'), h('h2', { className: 'grow' }, `Try ${c.name.trim() || 'your profile'}`)),
      h('div', { className: 'desk area' }, h('section', { className: 'left', 'aria-label': 'Try it' }, h('div', { className: 'form' },
        h('div', {}, h('h2', {}, 'Try it on something real'), h('p', { className: 'sub' }, needKey ? "Ask for something you'd really use. It goes into Claude's message box with your page, and you press send. Your page waits here." : "Ask for something you'd really use, and see if the result sounds like you.")),
        need, h('div', {}, needKey ? btn('Try it in chat', () => tryInChat(c), 'main') : btn(c.result ? 'Try again' : 'Try it', () => tryIt(c), c.result ? '' : 'main', { disabled: !!c.run })),
        working(c), c.error && trouble(c.error),
        checked && [c.generic.length ? [h('h3', {}, 'These parts could have come from anyone'), c.generic.map((g, i) => { const box = h('textarea', { id: `pl-g-${i}`, rows: 2, value: g.answer, on: { input: () => { g.answer = box.value; } } }); return h('label', {}, h('q', {}, g.words), h('span', {}, g.question), box); })] : h('p', {}, "Claude found nothing that could have come from anyone. You know better than Claude what sounds like you, so read it yourself too."),
          h('label', {}, "Anything else that doesn't sound like you?", off)],
        !needKey && h('p', { className: 'sub uses' }, usesText('your page, what you ask for and what you answer', ''))),
      ), h('section', { className: 'right', 'aria-label': 'What Claude made' }, h('div', { className: 'dochead' }, h('h3', {}, 'What Claude makes with it')),
        h('div', { className: 'doc' }, h('div', { className: `paper${c.run && c.trying ? ' live' : ''}` }, PLPage.draw(c.run && c.trying ? c.text : c.result)), !c.result && !c.run && h('p', { className: 'sub' }, needKey ? 'The answer shows up in your chat.' : 'The result shows up here.')))),
      h('div', { className: 'foot' }, hint('Esc', 'Back to the page', voiceBack), h('span', { className: 'push' }, checked && btn('Fix my page', () => fixPage(c), 'main'), btn('Save', () => saveVoice(c), '', { title: `${MOD}+S`, disabled: !!c.run })))];
  }
  function tryIt(c) {
    const wrong = !c.need.trim() ? "Type something you'd really ask Claude for first." : c.need.length > 20000 ? 'That is too long. Keep it under 20,000 characters.' : c.page.length > AI_MAX ? tooLong(c.page) : '';
    if (wrong) { c.error = { message: wrong }; keepPlace(render); return root.getElementById('pl-need')?.focus(); }
    const was = { result: c.result, generic: c.generic }, { need } = c, page = c.page;
    c.trying = true;
    askAbout(c, { mode: 'try', page, need, text: tryText(c) }, 'Claude is working on it', { again: () => tryIt(c), failed() { Object.assign(c, was, { trying: false }); }, done(a) {
      Object.assign(c, { trying: false, result: a.result, generic: null, off: '' });
      // The same Claude, asked separately, so that it judges a finished piece and not its own plan.
      setTimeout(() => askAbout(c, { mode: 'check', page, need, result: a.result }, 'Claude is looking for parts that could have come from anyone', { again() {}, failed() { c.generic = []; }, done(x) { c.generic = x.generic.map((g) => ({ ...g, answer: '' })); return 'The result of trying your profile is ready.'; } }));
      return 'The result of trying your profile is ready.';
    } });
  }
  function fixPage(c) {
    const answers = (c.generic ?? []).filter((g) => g.answer.trim());
    if (!answers.length && !c.off.trim()) { c.error = { message: "Answer one of the questions, or say what doesn't sound like you. Claude fixes the page with your words." }; return keepPlace(render); }
    const sent = c.page;
    askAbout(c, { mode: 'fix', name: c.name, page: sent, need: c.need, result: c.result, answers, off: c.off }, 'Claude is changing your page', { again: () => fixPage(c), done(a) {
      takePage(c, a.page, '', sent);
      c.chat.push({ from: 'claude', text: a.reply || 'I changed the page.' });
      Object.assign(c, { step: 'page', result: '', generic: null, off: '' });
      return 'Your page is changed.';
    } });
  }
  async function tryInChat(c) {
    if (!c.need.trim()) { c.error = { message: "Type something you'd really ask Claude for first." }; keepPlace(render); return root.getElementById('pl-need')?.focus(); }
    const text = tryText(c);
    close();
    if (await send(text)) toast(`Added, with your page. Press ${comboLabel(lib.openKey)} to come back to it.`, null, 8000);
  }

  // ---------- all profiles ----------
  let voiceQuery = '', voiceFolder = null, voicesFrom = 'home';
  function showVoices() {
    if (view === 'desk') { voicesFrom = 'desk'; desk.left = Date.now(); } else voicesFrom = 'home';
    voiceQuery = ''; voiceFolder = null; selected = voiceId;
    if (toastEl.matches(':popover-open') && /under All profiles/.test(toastEl.textContent)) toastEl.hidePopover();      // it's in view now, and the message would cover it
    view = 'profiles'; render();
  }
  function backFromVoices() { if (voicesFrom === 'desk' && desk) { view = 'desk'; return render(); } selected = null; view = 'home'; render(); }
  function useVoice(id) { if (!voiceOf(id)) return pickVoice(id); voiceId = id; view = voicesFrom === 'desk' && desk ? 'desk' : 'home'; selected = null; pickVoice(id); toast(`Your prompts are for ${voiceOf(id).name} now`); }
  function drawVoices() {
    const find = h('input', { id: 'pl-pfind', type: 'text', autocomplete: 'off', spellcheck: false, value: voiceQuery, 'aria-label': 'Find a profile', placeholder: 'Find a profile', on: { input: () => { voiceQuery = find.value; selected = null; drawVoiceRail(); drawVoiceList(); } } });
    const make = btn('', startVoice, 'main'); make.append(icon('plus'), 'New profile');
    return [h('div', { className: 'top' }, backBtn(backFromVoices, 'Back'), h('h2', { className: 'gap' }, 'Profiles'), h('div', { className: 'find' }, icon('search'), find), make),
      h('div', { className: 'home area' }, h('nav', { className: 'rail', 'aria-label': 'Folders' }), h('section', { className: 'pane', id: 'pl-list', 'aria-label': 'Profiles' })),
      h('div', { className: 'foot typing' }, hint('Esc', 'Back', backFromVoices), h('span', {}, cap('Up'), ' ', cap('Down'), ' choose'), hint('Enter', 'Use', () => useSelected()), h('span', { id: 'pl-live', className: 'vh', role: 'status' }))];
  }
  let voiceRailTop = 0;
  function drawVoiceRail() {
    const rail = root.querySelector('.home .rail');
    if (!rail) return;
    const b = (id, name, n) => { const on = !voiceQuery && voiceFolder === id, x = btn('', () => { voiceFolder = id; voiceQuery = ''; selected = null; render(); }, '', { title: name, 'aria-current': on ? 'true' : null }); x.append(h('span', { className: 'name' }, name), h('span', { className: 'count' }, String(n))); return x; };
    const plus = btn('', addVoiceFolder, 'quiet newfolder'); plus.append(icon('plus'), 'New folder');
    const list = h('div', { className: 'folders', on: { scroll: () => { if (list.clientHeight) voiceRailTop = list.scrollTop; } } }, [...voiceFolders].sort((x, y) => x.name.localeCompare(y.name)).map((f) => { const x = b(f.id, f.name, voices.filter((v) => v.folder === f.id).length); dropTarget(x, (kind) => (kind === 'profile' ? 'drop' : null), (kind, id) => kind === 'profile' && moveVoice(id, f)); return x; }));
    rail.replaceChildren(b(null, 'All profiles', voices.length), list, plus);
    list.scrollTop = voiceRailTop;
  }
  // The first line that says something: not a heading, and not the name or website again.
  const firstLines = new WeakMap();
  function firstLine(v) {
    if (!firstLines.has(v)) { const b = PLPage.blocks(v.page).find((x) => ['text', 'item'].includes(x.kind) && !/^(Business name|Website|Who signs):/i.test(x.text)); firstLines.set(v, b ? firstWords(b.text.replace(/\*\*/g, '')) : ''); }
    return firstLines.get(v);
  }
  function drawVoiceList() {
    const pane = root.querySelector('.home .pane');
    if (!pane) return;
    const q = voiceQuery.trim(), folder = q ? null : voiceFolders.find((f) => f.id === voiceFolder) ?? null;
    if (!folder && !q) voiceFolder = null;
    const has = (text) => q.toLowerCase().split(/\s+/).every((w) => text.toLowerCase().includes(w));
    const halves = [...edits.values()].filter((c) => halfDone(c) && (!folder || c.folder === folder.id) && (!q || has(`${nameOf(c)} ${c.page}`))).sort((a, b) => b.left - a.left), busy = new Set(halves.map((c) => c.at));
    const shown = PLData.findVoices(voices, voiceFolders, q, voiceUsed).filter((v) => !busy.has(v.id) && (!folder || v.folder === folder.id)), keys = [...halves.map((c) => c.at), ...shown.map((v) => v.id)];
    if (!keys.includes(selected)) selected = keys[0] ?? null;
    const row = (key, title, sub, run, tag, act) => { const use = btn('', run, 'use'); use.append(h('span', { className: 'grow' }, h('span', { className: 'title' }, title), sub && h('span', { className: 'sub' }, sub)), tag ?? ''); const r = h('div', { className: `row${key === selected ? ' sel' : ''}`, on: { mousemove: () => { if (selected !== key) select(key); } } }, use, act); r.dataset.key = key; return r; };
    const waits = halves.map((c) => row(c.at, nameOf(c), c.run ? 'Claude is working on it' : c.chat.at(-1)?.open ? 'Claude found something for you to check' : !c.id && c.chat.at(-1)?.from === 'claude' && /\?\s*$/.test(c.chat.at(-1).text) ? 'Claude asked you something' : c.id ? "You changed it and haven't saved it" : "You haven't saved it yet", () => openHalf(c), h('span', { className: 'tag' }, 'Continue'), btn('Discard', () => discardHalf(c), 'quiet small act', { 'aria-label': `Discard ${nameOf(c)}` })));
    const rows = shown.map((v) => {
      const r = row(v.id, v.name, [!folder && voiceFolders.find((f) => f.id === v.folder)?.name, firstLine(v)].filter(Boolean).join('. '), () => useVoice(v.id), v.id === voiceId ? h('span', { className: 'sub' }, 'In use') : v.key ? cap(comboLabel(v.key)) : null, btn('Edit', () => editVoice(v), 'quiet small act', { 'aria-label': `Edit ${v.name}` }));
      r.draggable = true; dragSource(r, 'profile', v.id);
      return r;
    });
    pane.replaceChildren(...[
      folder && h('div', { className: 'bar' }, h('h2', {}, folder.name), btn('Rename', () => renameVoiceFolder(folder), 'quiet small'), btn('Delete folder', () => deleteVoiceFolder(folder), 'quiet small')),
      waits.length > 0 && [h('div', { className: 'group' }, 'Not finished'), waits, rows.length > 0 && h('div', { className: 'group' }, 'Saved')], rows,
      !rows.length && !waits.length && h('div', { className: 'empty' }, q ? 'No profile matches that.' : folder ? 'This folder is empty. Drag a profile onto its name, or pick the folder while you edit one.' : 'You have no profiles yet.'),
    ].flat(Infinity).filter(Boolean));
  }
  // Changes the profiles or their folders and saves them. If saving fails, everything goes back.
  async function commitVoices(run) {
    const was = [voices, voiceFolders];
    run();
    if (!await write({ voices, voiceFolders })) { [voices, voiceFolders] = was; }
    if (view === 'profiles' && !root.querySelector('.rename')) { drawVoiceRail(); drawVoiceList(); }
  }
  async function moveVoice(id, folder) {
    const v = voiceOf(id);
    if (!v || v.folder === folder.id) return;
    const was = v.folder, put = (to) => commitVoices(() => { voices = voices.map((x) => (x.id === id ? { ...x, folder: to } : x)); });
    await put(folder.id);
    toast(`Moved "${v.name}" to ${folder.name}`, { label: 'Undo', run: () => put(voiceFolders.some((f) => f.id === was) ? was : null) });
  }
  function addVoiceFolder() {
    const input = nameBox('', 'Name of the new folder', (name) => {
      if (name) { const same = voiceFolders.find((f) => f.name.toLowerCase() === name.toLowerCase()), f = same ?? { id: uid(), name }; if (!same) commitVoices(() => { voiceFolders = [...voiceFolders, f]; }); voiceFolder = f.id; voiceQuery = ''; }
      settle();
    });
    root.querySelector('.newfolder')?.replaceWith(input); input.focus();
  }
  function renameVoiceFolder(f) {
    const input = nameBox(f.name, 'Folder name', (name) => { if (name && voiceFolders.some((x) => x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) toast(`You already have a folder called "${name}".`); else if (name && name !== f.name) commitVoices(() => { voiceFolders = voiceFolders.map((x) => (x.id === f.id ? { ...x, name } : x)); }); settle(); });
    input.style.flex = '1';
    root.querySelector('.pane .bar h2')?.replaceWith(input); input.focus(); input.select();
  }
  async function deleteVoiceFolder(f) {
    const n = voices.filter((v) => v.folder === f.id).length;
    if (!await ask({ title: `Delete the "${f.name}" folder?`, more: n ? `${n === 1 ? 'The profile' : `The ${n} profiles`} inside ${n === 1 ? 'stays' : 'stay'}, under All profiles.` : 'This folder is empty.', yes: 'Delete folder' })) return;
    voiceFolder = null;
    commitVoices(() => { voiceFolders = voiceFolders.filter((x) => x.id !== f.id); voices = voices.map((v) => (v.folder === f.id ? { ...v, folder: null } : v)); });
  }

  function voiceKey(e, stop, mainMod, active) {
    const c = voiceEdit;
    if (e.key === 'Escape') { stop(); if (!e.repeat) voiceBack(); return; }
    if (mainMod && e.code === 'KeyS') { stop(); if (!e.repeat ) saveVoice(c); return; }
    if (e.key !== 'Enter') return;
    if (mainMod) { stop(); if (e.repeat) return; if (active?.id === 'pl-say' && c.input.trim()) return sayPage(c); return root.querySelector('.area .main:not(:disabled), .foot .main:not(:disabled)')?.click(); }
    if (active?.id === 'pl-say' && !e.shiftKey) { stop(); if (!e.repeat) sayPage(c); return; }
    if (active?.id === 'pl-voice-name') { stop(); root.getElementById('pl-page')?.focus(); }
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
    const c = talk, text = withoutProfile(c.input), seen = () => view === 'organize' && talk === c;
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
      trouble(c.error), h('p', { className: 'sub uses' }, usesText('this chat, your folder names, and the title, length, names of the blanks and first 400 characters of each prompt', NOT_PROFILE)));
    setTimeout(toEnd, 0);
    return [h('div', { className: 'top' }, back, h('h2', { className: 'grow' }, 'Organize with Claude')),
      h('div', { className: 'talk area' }, log, c.offer && offerButtons(c), h('div', { className: 'say' }, input, btn('Send', sayOrganize, c.offer ? '' : 'main', { disabled: !!c.run }))),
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
    if (d) { Object.assign(d, { title: chosen.title, body: chosen.body, before: null, undo: [], redo: [], warned: null }); d.talk.push({ from: 'note', text: 'You went back to an earlier version.' }); d.saved = shape(d); }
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
    const go = () => { const f = root.querySelector('.rename:focus'); if ((view === 'home' || view === 'profiles') && !menu && (!f || f.done)) { render(); } if (missed) refresh(); };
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
    const starting = view === 'profile' && voiceEdit.step === 'page';
    if (view !== 'home' && view !== 'desk' && !starting) return;
    if (!starting && /\.json$/i.test(f.name)) return restore(f);
    if (f.size > 500000 || !/^text\/|^$|^application\/(json|javascript|x-)/.test(f.type) || /\.(docx?|pdf|pages|odt)$/i.test(f.name)) return toast('Only plain text files can be dropped here. Open the file and copy the text instead.');
    // On a profile the text goes in the chat box, to be sent or not. Without a key there is no chat, so it goes on the page.
    if (starting) {
      const c = voiceEdit, text = (await f.text()).replace(/\r\n?/g, '\n').trim();
      if (!text) return toast('That file is empty.');
      if (aiReady && !aiReady.ready) setPage(c, [c.page.trim(), text].filter(Boolean).join('\n\n')); else c.input = [c.input.trim(), `From ${f.name}:\n${text}`].filter(Boolean).join('\n\n');
      c.error = null;
      if (voiceEdit === c && view === 'profile') render();
      return;
    }
    const d = newDesk((await f.text()).replace(/\r\n?/g, '\n').trim());
    d.title = f.name.replace(/\.\w+$/, ''); render();
  });

  function openSettings() {
    try { chrome.runtime.sendMessage({ type: 'open-settings' }).catch(() => toast('To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Then refresh this page.')); }
    catch { toast('The extension was updated. Refresh this page and try again.'); }
  }
  async function backup() {
    let all;
    try { all = await chrome.storage.local.get(null); all.library = PLData.modernize(PLData.cleanLibrary(all.library), (all.voices ?? []).length > 0); } catch { return toast('Refresh this page and try again.'); }
    const versions = {};
    for (const p of all.library.folders.flatMap((f) => f.prompts)) { const v = PLData.cleanVersions(all[pastKey(p.id)]); if (v.length) versions[p.id] = v; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(PLData.makeBackup(all.library, PLData.modernVoices(all.voices), versions, all.voiceFolders ?? []), null, 2)], { type: 'application/json' }));
    const d = new Date(), name = `Prompts Handled Backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(`Backed up to your downloads: ${name}`);
    return true;
  }
  async function restore(file) {
    if (!file) return;
    let got;
    try { got = PLData.readBackup(JSON.parse(await file.text()), uid, lib.openKey); } catch { return toast("That file isn't a Prompts Handled backup, so nothing was changed."); }
    const all = got.folders.flatMap((f) => f.prompts), here = `${plural(allPrompts().length, 'prompt')}${voices.length ? ` and ${plural(voices.length, 'profile')}` : ''}`;
    if (!all.length && !got.voices?.length) return toast('That file has no prompts in it, so nothing was changed.');
    let how = await ask({ title: 'Use this backup?', more: `It has ${plural(all.length, 'prompt')}${got.voices?.length ? ` and ${plural(got.voices.length, 'profile')}` : ''}.\n\nAdd puts in what you don't have yet and leaves everything here as it is.\nReplace swaps out the ${here} you have now.`, yes: 'Replace mine', also: 'Add to mine' });
    if (!how) return;
    if (how === true && allPrompts().length) { how = await ask({ title: 'Replace everything here?', more: `The ${here} you have now will be swapped for what's in the file.`, yes: 'Back up mine, then replace', look: 'main', also: 'Replace without a backup' }); if (!how) return; if (how !== 'also' && !await backup()) return; how = true; }
    try {
      // What is on screen counts, in case the storage was emptied while this tab was open.
      const before = { ...await chrome.storage.local.get(null), library: lib, voices, voiceFolders, voiceId };
      let items, gone = [], n = 0;
      if (how === 'also') {
        const library = structuredClone(lib), ids = new Set(allPrompts().map((p) => p.id)), keys = new Set([lib.openKey, ...allPrompts().map((p) => p.key), ...voices.map((v) => v.key)]), have = new Set(allPrompts().map((p) => p.body)), more = {};
        const free = (k) => (k && !keys.has(k) ? (keys.add(k), k) : null);
        for (const f of got.folders) {
          const fresh = f.prompts.filter((p) => !have.has(p.body));
          if (!fresh.length) continue;
          let to = library.folders.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
          if (!to) library.folders.push(to = { id: library.folders.some((x) => x.id === f.id) ? uid() : f.id, name: f.name, prompts: [] });
          for (const p of fresh) { const id = ids.has(p.id) ? uid() : p.id; if (got.versions[p.id]) more[pastKey(id)] = got.versions[p.id]; to.prompts.push({ ...p, id, key: free(p.key) }); n++; }
        }
        const folders = [...voiceFolders], placed = {};      // a folder with the same name is the same folder
        for (const f of got.voiceFolders) { let to = folders.find((x) => x.name.toLowerCase() === f.name.toLowerCase()); if (!to) folders.push(to = { ...f, id: folders.some((x) => x.id === f.id) ? uid() : f.id }); placed[f.id] = to.id; }
        // The same page isn't added twice. Another page under a name that's taken comes in next to it, so you can compare them.
        const names = new Set(voices.map((v) => v.name.trim().toLowerCase()));
        const name = (x) => { let to = x, i = 1; while (names.has(to.trim().toLowerCase())) to = `${x} (from backup${i++ > 1 ? ` ${i - 1}` : ''})`; names.add(to.trim().toLowerCase()); return to; };
        const fresh = (got.voices ?? []).filter((v) => !voices.some((x) => x.page.trim() === v.page.trim())).map((v) => ({ ...v, name: name(v.name), id: voiceOf(v.id) ? uid() : v.id, folder: placed[v.folder] ?? null, key: free(v.key) }));
        if (!n && !fresh.length) return toast('You already have everything in that backup.');
        items = { library, voices: [...voices, ...fresh], voiceFolders: fresh.length ? folders : voiceFolders, voiceId: voiceId ?? (!voices.length && fresh.length === 1 ? fresh[0].id : null), ...more };
      } else {
        const pastIn = Object.keys(before).filter((k) => k.startsWith('versions:')), kept = Object.fromEntries(pastIn.map((k) => [k.slice(9), PLData.cleanVersions(before[k])]));
        const next = Object.fromEntries(Object.entries(PLData.mergeVersions(got, lib, kept, Date.now())).map(([id, v]) => [pastKey(id), v]));
        const library = { version: 2, openKey: got.openKey ?? lib.openKey, folders: got.folders }, taken = new Set([library.openKey, ...all.map((p) => p.key)]);
        const nextVoices = got.voices ?? voices.map((v) => (taken.has(v.key) ? { ...v, key: null } : v));
        items = { library, voices: nextVoices, voiceFolders: got.voices ? got.voiceFolders : voiceFolders, voiceId: nextVoices.some((v) => v.id === voiceId) ? voiceId : nextVoices.length === 1 ? nextVoices[0].id : null, ...next };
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
      toast(how === 'also' ? `Added ${[n && plural(n, 'prompt'), items.voices.length > before.voices.length && plural(items.voices.length - before.voices.length, 'profile')].filter(Boolean).join(' and ')}` : 'Backup restored', { label: 'Undo', run: () => {
        if (changes !== mark) return toast("Can't undo the restore now, because something was saved after it.");
        const put = Object.fromEntries(Object.entries(before).filter(([k]) => ['library', 'voices', 'voiceFolders', 'voiceId'].includes(k) || k.startsWith('versions:')));
        leave(() => swap(put, Object.keys(items).filter((k) => !(k in before))));
      } }, 30000);
    } catch (e) { console.warn('[Prompts Handled]', e); toast('The backup could not be restored. Refresh this page and try again.'); }
  }

  // ---------- keyboard ----------
  function onKey(e) {
    const inside = view !== 'closed';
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

    if (menu) {
      const all = [...menu.querySelectorAll('button')], i = all.indexOf(active), find = menu.querySelector('input');
      if (e.key === 'Escape' || combo === MENU_KEY) { stop(); return closeMenu(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); if (e.key === 'ArrowUp' && i === 0 && find) return find.focus(); const picks = [...all].filter((b) => !b.classList.contains('small')), k = picks.indexOf(active); return picks[(k + (e.key === 'ArrowDown' ? 1 : picks.length - 1 + (k < 0))) % picks.length]?.focus(); }
      if (find && active === find) { if (e.key === 'Enter') { stop(); if (!e.repeat) menu.querySelector('.vpick')?.click(); } return; }
      if (['Tab', 'Enter', ' '].includes(e.key)) return;
      // Typing looks for a profile. It never picks one by itself.
      if (find && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return find.focus();
      return stop();
    }
    if (view === 'home' || view === 'desk') {
      if (combo === MENU_KEY) { stop(); return voiceMenu(); }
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
    if (view === 'profiles') {
      const find = root.getElementById('pl-pfind');
      if (e.key === 'Escape') { stop(); if (!e.repeat) { if (!voiceQuery) return backFromVoices(); voiceQuery = ''; selected = null; render(); } return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); moveSelection(e.key === 'ArrowDown' ? 1 : -1); return find.focus(); }
      if (active === find && e.key === 'Enter') { stop(); if (!e.repeat) useSelected(); return; }
      if (active !== find && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) find.focus();
      return;
    }
    if (view === 'profile') return voiceKey(e, stop, mainMod, active);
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
    if (view === 'profile' && root.activeElement?.id === 'pl-page') { e.preventDefault(); e.stopImmediatePropagation(); return pasteInto(e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')); }
    if (view === 'desk' && root.activeElement?.id === 'pl-body' && !desk.body.trim() && /^[#*_ ]{0,4}title:/i.test(text)) { e.preventDefault(); e.stopImmediatePropagation(); if (readInto(desk, text)) desk.tab = 'fill'; return render(); }
    if (view !== 'home' || capture || menu || answer || root.activeElement?.classList.contains('rename')) return;
    if (!text.includes('\n') && text.length < 90) return root.getElementById('pl-find').focus();
    e.preventDefault(); e.stopImmediatePropagation();
    const d = newDesk(); if (readInto(d, text)) { d.tab = 'fill'; d.doc = 'edit'; } render();
  }, true);
  // Typing and pasting inside the library stays inside the library.
  for (const type of ['keyup', 'keypress', 'paste', 'copy', 'cut', 'beforeinput']) {
    addEventListener(type, (e) => { if (view !== 'closed' && e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);
  }
  for (const type of ['input', 'change', 'click', 'mousedown', 'pointerdown', 'dragstart', 'dragover', 'dragenter', 'drop', 'focusin', 'focusout']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  chrome.runtime.onMessage.addListener((m) => { if (m.type === 'open-library') { if (view === 'closed') open(); else if (!m.stay) leave(close); } });
  // The toolbar button was pressed while this page was still loading.
  Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'loaded' })).then((got) => { if (got?.open && view === 'closed') { const go = () => open(); document.body ? go() : addEventListener('DOMContentLoaded', go, { once: true }); } }, () => {});
})();
